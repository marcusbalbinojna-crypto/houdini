// Sessões que o app roda nos próprios terminais (Decisões 13 a 22): abre o agente, recebe os ganchos pelo canal,
// calcula o estado, transmite a tela à janela, atende os comandos de worker e entrega os avisos fixos.
// O motor junta estas sessões às do Orca e cuida do retrato.
import { randomBytes, randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { lerConversa, lerEventos, pastaTask, registrarConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { type EsperaDeSubagente, type EventoDeGancho, doSubagente, efeitoDoGancho, esperaDoSubagente } from '@shared/estadoPorGancho'
import { type EscolhaDoOrquestrador, GASTO_INICIAL, MENSAGEM_DO_GASTO, ehGasto, escolhaDoGasto } from '@shared/gasto'
import { REGUA, menuAberto } from '@shared/menu'
import type { EstadoSessao, Projeto, Sessao } from '@shared/protocolo'
import { type EstadoDosSubagentes, type SubagenteDaSessao, aplicarAosSubagentes, daTranscricao, interromper, mesclarMeta, vazioDeSubagentes } from '@shared/subagentes'
import { criarCanal } from '../canal/servidor'
import { RecusaDeWorker, type VinculoDoOrquestrador, type WorkerDoApp, criarWorkers } from '../canal/workers'
import { criarWorktree, removerWorktree } from '../canal/worktrees'
import { gravarPedido, pedidoDeAbertura, validarPedido } from '../orca/envio'
import { type Catalogo, type PapelNoApp, type RegistroDeSessao, type WorktreeDoWorker } from './catalogo'
import { apagarPastaVaziaAoEncerrar, camposDoRegistro, criarConversaNaBranch, mudancaParaReabrir, pastaDaConversa } from './conversaNaBranch'
import { type Gerente, type Spawn, criarGerente, localizarAgente } from './gerente'
import { lerMeta, lerTodosOsMetas, pastaDosSubagentes } from './subagentes'
import { type ExecutarProcesso, criarTitulos, tituloProvisorio } from './titulos'

export class RecusaDoApp extends Error {}

/** Sem gancho nenhum até aqui depois de abrir, o estado passa a ser lido da tela. */
const ESPERA_DO_PRIMEIRO_GANCHO_MS = 20_000
const AGRUPAMENTO_DA_TELA_MS = 12
const COLUNAS = 120
const LINHAS = 32

export type DepsDasSessoesDoApp = {
  spawn: Spawn
  catalogo: Catalogo
  /** Arquivo do --settings com os ganchos. Nulo: sem node para rodar o gancho; o estado vem da tela. */
  settings: string | null
  /** Dados da tela, só da sessão anexada à janela. */
  emitirDados(sessao: string, dados: string): void
  /** Algo mudou nas sessões do app: o motor refaz o retrato. */
  aoMudar(): void
  projeto(id: string): Projeto | undefined
  /** Vínculo do terminal como orquestrador da task, pelo retrato atual do motor. */
  vinculoDoTerminal(terminal: string, task: string): VinculoDoOrquestrador | null
  /** Terminal do app que é o orquestrador da task agora (pela sessão do Claude Code da conversa), ou nulo. */
  orquestradorDaTask(projetoId: string, task: string): string | null
  registrarEvento(projetoCaminho: string, task: string, evento: Record<string, string>): void
  argumentosExtras(): string[]
  limiteDeWorkers(): number
  /** Processo do título curto pelo Haiku. Ausente: as conversas ficam com o nome provisório. */
  executarTitulo?: ExecutarProcesso
  canal?: string
  /** Statusline de uma sessão do app, com a sessão do Claude Code do terminal (tracker de uso, Decisão 55). */
  aoStatusline?(terminal: string, claudeSessionId: string | null, conta: string, dados: Record<string, unknown>): void
  /** Stop ou SubagentStop de uma sessão do app: o consumo dela é relido em até 1 s (S3). */
  aoParar?(claudeSessionId: string | null): void
  agora?: () => number
  log?: (mensagem: string) => void
}

type Vivo = {
  estado: EstadoSessao
  desde: number
  ganchos: boolean
  abertoEm: number
  ultimaSaida: number
  /** Desde quando a tela contradiz o estado dos ganchos, e mostrando o quê (reserva da Decisão 14). */
  divergenteDesde: number | null
  divergente: EstadoSessao | null
}

/** A tela contradiz "esperando você" (pedido sumiu) ou "trabalhando" (tela quieta) por este tempo: vale a tela. */
const DIVERGENCIA_TOLERADA_MS = 2_500
/** Saída mais recente que isto conta como agente trabalhando (o spinner do Claude Code redesenha a tela). */
const SAIDA_RECENTE_MS = 3_000
/** Sem ganchos (settings ausente), o terminal recém-aberto só recebe aviso depois deste tempo. */
const ABERTURA_SEM_GANCHOS_MS = 8_000

/**
 * Depois do SubagentStart, o .meta.json do subagente é procurado algumas vezes (descrição e pai certos, Decisão 43).
 * No passo 0 ele apareceu entre 0,2 e 1,7 s depois do início: 8 tentativas de 300 ms cobrem 2,4 s.
 */
const TENTATIVAS_DO_META = 8
const INTERVALO_DO_META_MS = 300
/** Reserva do fim (M11): subagente trabalhando há mais que isto tem o .meta.json conferido, no máximo a cada 5 s. */
const RESERVA_DO_FIM_APOS_MS = 10_000
const RESERVA_DO_FIM_CADA_MS = 5_000

/** O rodapé do Claude Code mostra "esc to interrupt" enquanto o agente trabalha. */
const TRABALHANDO_NA_TELA = /esc to interrupt/i

/** Rodapé de trabalho nas últimas linhas com texto da tela. */
export const trabalhandoNaTela = (linhas: string[]): boolean =>
  linhas
    .filter((l) => l.trim())
    .slice(-8)
    .some((l) => TRABALHANDO_NA_TELA.test(l))

/**
 * O campo de entrada do Claude Code: a última linha que começa com ❯, ou com > logo abaixo da régua da caixa.
 * Sem TERM (o app aberto fora de um terminal), o Claude Code 2.1 troca o ❯ por > (visto na sonda); um > solto,
 * sem a régua em cima, é texto da conversa (citação, saída de comando) e não conta. Null quando não está na tela.
 */
function campoDeEntrada(linhas: string[]): string | null {
  for (let i = linhas.length - 1; i >= 0; i -= 1) {
    const m = /^\s*❯(.*)$/.exec(linhas[i]) ?? (i > 0 && REGUA.test(linhas[i - 1]) ? /^\s*>(.*)$/.exec(linhas[i]) : null)
    if (m) return m[1].trim()
  }
  return null
}

/** Texto no campo de entrada: o Marcus está digitando. */
export const rascunhoNaTela = (linhas: string[]): boolean => Boolean(campoDeEntrada(linhas))

/**
 * Por que o app não pode digitar agora neste terminal, pela tela: pedido aberto, agente trabalhando, rascunho do
 * Marcus, ou campo de entrada ainda não desenhado (o claude.exe abrindo ou carregando a conversa). Nulo: pode.
 * O Codex não usa ❯: sem ganchos, o campo não é exigido.
 */
export function impedimentoNaTela(linhas: string[], exigeCampo: boolean): string | null {
  if (menuAberto(linhas)) return 'a tela mostra um pedido aberto'
  if (trabalhandoNaTela(linhas)) return 'a tela mostra o agente trabalhando'
  const campo = campoDeEntrada(linhas)
  if (campo) return 'há texto sendo digitado no terminal'
  if (exigeCampo && campo === null) return 'o campo de entrada ainda não apareceu na tela'
  return null
}

const novoId = (): string => `T-${randomBytes(4).toString('hex')}`

export async function criarSessoesDoApp(deps: DepsDasSessoesDoApp) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const catalogo = deps.catalogo
  const vivos = new Map<string, Vivo>()
  /**
   * Avisos de "worker parou", pela task e não pelo terminal: na entrega, vai para quem for o orquestrador da task
   * naquele momento. Depois de um /clear ninguém recebe; depois de retomar, o terminal retomado recebe (C1).
   */
  const filaDeAvisos: { projetoId: string; task: string; texto: string }[] = []
  const fichas = new Map<string, string>()
  let anexado: string | null = null
  /** Bytes do terminal anexado ainda não mandados à janela; `inicioDoBuffer` é a posição do primeiro na saída dele. */
  let buffer = ''
  let inicioDoBuffer = 0
  let envio: ReturnType<typeof setTimeout> | null = null
  /** Terminal cujo retrato está sendo tirado: nada dele vai à janela até o corte (sem perder nem repetir bytes). */
  let retratando: string | null = null
  /** Terminais em que um aviso está sendo digitado agora: um segundo aviso espera. */
  const digitando = new Set<string>()
  /** Workers que o orquestrador mandou encerrar: a saída do processo não gera aviso, foi ele mesmo quem pediu. */
  const encerradosPeloOrquestrador = new Set<string>()
  /** O app está saindo e leva todos os terminais junto: nenhuma saída gera aviso. */
  let saindo = false
  /** Subagentes de cada terminal, em memória (Decisão 45): nada é gravado. */
  const subagentes = new Map<string, EstadoDosSubagentes>()
  /** Sessões encerradas sem nada em memória (app reaberto): lidas uma vez da transcrição, por sessão do Claude Code. */
  const subagentesLidos = new Map<string, SubagenteDaSessao[]>()
  /** Última conferência da reserva do fim, por terminal. */
  const conferidoEm = new Map<string, number>()
  /** Pedido aberto por um subagente, por terminal: a próxima ferramenta dele encerra a espera (Decisão 44). */
  const esperasDeSubagente = new Map<string, EsperaDeSubagente>()
  const esperasDoMeta = new Set<ReturnType<typeof setTimeout>>()

  function agendarEnvio(): void {
    envio ??= setTimeout(() => {
      envio = null
      if (!anexado || retratando === anexado || !buffer) return
      const pedaco = buffer
      inicioDoBuffer += pedaco.length
      buffer = ''
      deps.emitirDados(anexado, pedaco)
    }, AGRUPAMENTO_DA_TELA_MS)
  }

  const canal = criarCanal(
    {
      aoGancho: (terminal, evento) => aplicarGancho(terminal, evento as EventoDeGancho),
      aoComando: (terminal, mensagem, sinal) => workers.executar(terminal, mensagem, sinal),
      aoStatusline: (terminal, conta, dados) => {
        const registro = catalogo.obter(terminal)
        if (registro && vivos.has(terminal)) deps.aoStatusline?.(terminal, registro.claudeSessionId, conta, dados)
      },
      log
    },
    deps.canal
  )
  await canal.iniciar()

  const titulos = deps.executarTitulo ? criarTitulos({ catalogo, executar: deps.executarTitulo, aoMudar: () => deps.aoMudar(), log }) : null
  // Conversas de antes do título curto ganham o delas uma vez, em segundo plano.
  void titulos?.revisarTodas()

  const gerente: Gerente = criarGerente({
    spawn: deps.spawn,
    aoProduzir(id, dados) {
      const vivo = vivos.get(id)
      if (vivo) vivo.ultimaSaida = agora()
      if (id !== anexado) return
      buffer += dados
      agendarEnvio()
    },
    aoEncerrar(id, codigo) {
      const antes = vivos.get(id)?.estado
      const pedidoPeloOrquestrador = encerradosPeloOrquestrador.delete(id)
      vivos.delete(id)
      // O que ainda trabalhava morreu com o processo (Decisão 46).
      const sub = subagentes.get(id)
      if (sub) subagentes.set(id, { ...sub, lista: interromper(sub.lista, agora()), chamadas: [] })
      conferidoEm.delete(id)
      esperasDeSubagente.delete(id)
      canal.esquecer(id)
      fichas.delete(id)
      catalogo.mudar(id, { encerradaEm: new Date(agora()).toISOString(), codigoSaida: codigo, estado: 'done' }, true)
      const encerrado = catalogo.obter(id)
      if (encerrado?.papel === 'orquestrador') apagarPastaVaziaAoEncerrar(encerrado.worktree, deps.projeto(encerrado.projetoId)?.caminho, log)
      // Worker que sai sem ter parado antes (crash, /exit, o Marcus fechando o terminal) é uma parada: avisa. Já
      // parado, o aviso daquela parada já saiu ou está na fila; o orquestrador encerrando, ou o app saindo, não avisa.
      if (antes && antes !== 'done' && !pedidoPeloOrquestrador && !saindo && catalogo.obter(id)?.papel === 'worker') aoWorkerParar(id)
      deps.aoMudar()
    }
  })

  // ---- ganchos ----

  /** Único caminho de mudança de estado: ganchos, tela e digitação passam por aqui. */
  /** `voltaDeSubagente`: volta ao estado de antes de um pedido de subagente; se é parado, já tinha parado (sem aviso novo). */
  function mudarEstado(id: string, estado: EstadoSessao, voltaDeSubagente = false): void {
    const vivo = vivos.get(id)
    if (!vivo || vivo.estado === estado) return
    const antes = vivo.estado
    vivo.estado = estado
    vivo.desde = agora()
    vivo.divergenteDesde = null
    vivo.divergente = null
    catalogo.mudar(id, { estado })
    // Parou vindo de trabalhando ou de um pedido aberto (permissão recusada com Esc não tem gancho: a tela leva
    // de waiting direto para done).
    if (antes !== 'done' && estado === 'done' && !voltaDeSubagente && catalogo.obter(id)?.papel === 'worker') aoWorkerParar(id)
    deps.aoMudar()
  }

  /**
   * Id de sessão do Claude Code que um gancho informa. Só o SessionStart troca o id (/clear, /resume dentro do
   * terminal), e nunca para o id que outro terminal vivo está usando: um processo dentro de um terminal não toma a
   * sessão de outro (I1). Worker que anuncie o id do orquestrador também não vira orquestrador: isso é o papelNoApp.
   */
  function idAceito(registro: RegistroDeSessao, evento: EventoDeGancho, novo: string | null): string | null {
    if (!novo || novo === registro.claudeSessionId) return null
    if (evento.hook_event_name !== 'SessionStart') {
      log(`terminal ${registro.id}: gancho ${String(evento.hook_event_name)} com outra sessão do Claude Code ignorado`)
      return null
    }
    const emUso = catalogo.lista().some((r) => r.id !== registro.id && r.claudeSessionId === novo && vivos.has(r.id))
    if (emUso) {
      log(`terminal ${registro.id}: SessionStart com a sessão de outro terminal aberto ignorado`)
      return null
    }
    return novo
  }

  function aplicarGancho(id: string, evento: EventoDeGancho): void {
    const vivo = vivos.get(id)
    const registro = catalogo.obter(id)
    if (!vivo || !registro) return
    vivo.ganchos = true
    const efeito = efeitoDoGancho(evento, vivo.estado)
    const mudanca: Partial<RegistroDeSessao> = {}
    const idNovo = idAceito(registro, evento, efeito.claudeSessionId)
    if (idNovo) mudanca.claudeSessionId = idNovo
    if (efeito.transcricao && efeito.transcricao !== registro.transcricao && (idNovo || efeito.claudeSessionId === registro.claudeSessionId)) {
      mudanca.transcricao = efeito.transcricao
    }
    if (efeito.ultimaMensagem !== null) mudanca.ultimaMensagem = efeito.ultimaMensagem
    if (Object.keys(mudanca).length) catalogo.mudar(id, mudanca, Boolean(mudanca.claudeSessionId))
    if (idNovo) log(`terminal ${id}: o terminal passou para outra sessão do Claude Code; o vínculo com a task anterior caiu`)
    const espera = esperaDoSubagente(esperasDeSubagente.get(id) ?? null, evento, vivo.estado, efeito)
    if (espera.espera) esperasDeSubagente.set(id, espera.espera)
    else esperasDeSubagente.delete(id)
    if (efeito.estado) mudarEstado(id, efeito.estado)
    else if (espera.estado) mudarEstado(id, espera.estado, true)
    aplicarAosSubagentesDe(id, evento, catalogo.obter(id) ?? registro)
    if (evento.hook_event_name === 'Stop' || evento.hook_event_name === 'SubagentStop') deps.aoParar?.((catalogo.obter(id) ?? registro).claudeSessionId)
    // Gancho novo da própria sessão confirma o estado: a contagem da reserva pela tela recomeça. Gancho de dentro de
    // um subagente não diz nada do estado da sessão (Decisão 44).
    if (!doSubagente(evento) && evento.hook_event_name !== 'SubagentStart' && evento.hook_event_name !== 'SubagentStop') {
      vivo.divergenteDesde = null
      vivo.divergente = null
    }
    deps.aoMudar()
  }

  // ---- subagentes ----

  const pastaDe = (r: RegistroDeSessao): string | null => pastaDosSubagentes(r.transcricao, r.claudeSessionId)

  /** Lista da transcrição: sem fim e sem processo vivo que o rode, interrompido (M6). */
  const lerDaTranscricao = (r: RegistroDeSessao): SubagenteDaSessao[] => daTranscricao(lerTodosOsMetas(pastaDe(r)), false)

  function aplicarAosSubagentesDe(id: string, evento: EventoDeGancho, r: RegistroDeSessao): void {
    let antes = subagentes.get(id) ?? vazioDeSubagentes()
    // Retomada: a lista parte do que a transcrição já tem; os ganchos novos somam a ela (M6).
    if (evento.hook_event_name === 'SessionStart' && evento.source === 'resume' && !antes.lista.length) antes = { ...antes, lista: lerDaTranscricao(r) }
    const depois = aplicarAosSubagentes(antes, evento, agora())
    subagentes.set(id, depois)
    const agentId = evento.agent_id
    if (evento.hook_event_name === 'SubagentStart' && agentId && !antes.lista.some((x) => x.id === agentId) && depois.lista.some((x) => x.id === agentId)) {
      completarPelaTranscricao(id, agentId, 0)
    }
  }

  /** Descrição, pai e workflow pelo .meta.json, que aparece pouco depois do SubagentStart (Decisão 43). */
  function completarPelaTranscricao(id: string, agentId: string, tentativa: number): void {
    const espera = setTimeout(() => {
      esperasDoMeta.delete(espera)
      const r = catalogo.obter(id)
      if (!r || !subagentes.get(id)?.lista.some((x) => x.id === agentId)) return
      const lido = lerMeta(pastaDe(r), agentId)
      if (!lido) {
        if (tentativa + 1 < TENTATIVAS_DO_META) completarPelaTranscricao(id, agentId, tentativa + 1)
        return
      }
      const atual = subagentes.get(id) as EstadoDosSubagentes
      subagentes.set(id, { ...atual, lista: atual.lista.map((x) => (x.id === agentId ? mesclarMeta(x, lido.meta, lido.workflow) : x)) })
      deps.aoMudar()
    }, INTERVALO_DO_META_MS)
    espera.unref?.()
    esperasDoMeta.add(espera)
  }

  /**
   * Reserva do fim (M11, Decisão 47): um SubagentStop que não chegou (canal, gancho lento) não deixa o subagente
   * trabalhando para sempre. Trabalhando há mais de 10 s, com "finished" no .meta.json (ou resultado no journal do
   * workflow): terminou. Cada terminal é conferido no máximo a cada 5 s.
   */
  function atualizarSubagentes(): boolean {
    const tempo = agora()
    let mudou = false
    for (const [id, s] of subagentes) {
      if (!vivos.has(id) || tempo - (conferidoEm.get(id) ?? 0) < RESERVA_DO_FIM_CADA_MS) continue
      const velhos = s.lista.filter((x) => x.estado === 'trabalhando' && tempo - x.inicio > RESERVA_DO_FIM_APOS_MS)
      if (!velhos.length) continue
      conferidoEm.set(id, tempo)
      const r = catalogo.obter(id)
      if (!r) continue
      const pasta = pastaDe(r)
      const terminados = new Set(velhos.filter((x) => lerMeta(pasta, x.id)?.terminou).map((x) => x.id))
      if (!terminados.size) continue
      subagentes.set(id, { ...s, lista: s.lista.map((x) => (terminados.has(x.id) && x.estado === 'trabalhando' ? { ...x, estado: 'terminou', fim: tempo } : x)) })
      mudou = true
    }
    return mudou
  }

  /** Subagentes para o retrato: os da memória; encerrada sem memória (app reaberto), os da transcrição, lidos uma vez. */
  function subagentesDe(r: RegistroDeSessao, viva: boolean): SubagenteDaSessao[] {
    const s = subagentes.get(r.id)
    if (s) return s.lista
    if (viva || !r.claudeSessionId) return []
    const chave = [r.claudeSessionId, r.transcricao ?? ''].join('|')
    let lidos = subagentesLidos.get(chave)
    if (!lidos) {
      lidos = lerDaTranscricao(r)
      subagentesLidos.set(chave, lidos)
    }
    return lidos
  }

  function aoWorkerParar(id: string): void {
    const r = catalogo.obter(id)
    if (!r?.task || !r.orquestrador || workers.esperado(id)) return
    const projeto = deps.projeto(r.projetoId)
    if (projeto) {
      try {
        deps.registrarEvento(projeto.caminho, r.task, { tipo: 'worker-terminou', ator: 'app', workerApp: id, resumo: r.titulo })
      } catch (erro) {
        log(`worker-terminou de ${id}: ${(erro as Error).message}`)
      }
    }
    const texto = workers.avisoDeWorkerParado(id, r.task)
    // O mesmo worker parado duas vezes antes da entrega gera um aviso só.
    if (!filaDeAvisos.some((a) => a.texto === texto)) filaDeAvisos.push({ projetoId: r.projetoId, task: r.task, texto })
  }

  /**
   * O estado que a tela mostra agora: pedido aberto (menu ou permissão), trabalhando ou parado. O Claude Code 2.1
   * mostra "esc to interrupt" no rodapé só enquanto trabalha (visto na sonda), e o spinner redesenha a tela sem
   * parar: rodapé de trabalho ou saída recente contam como trabalhando. Parado é tela quieta e sem esse rodapé.
   */
  async function estadoDaTela(id: string, vivo: Vivo, tempo: number): Promise<EstadoSessao> {
    const linhas = (await gerente.espelho(id)?.linhas()) ?? []
    if (menuAberto(linhas)) return 'waiting'
    if (trabalhandoNaTela(linhas) || tempo - vivo.ultimaSaida < SAIDA_RECENTE_MS) return 'working'
    return 'done'
  }

  /**
   * Reserva da Decisão 14. Há turnos que terminam sem gancho: recusar uma permissão com Esc, interromper com Esc
   * (o Stop não dispara), um Stop maior que o limite do canal. Quando a tela contradiz o estado dos ganchos por
   * mais de 2,5 s, vale a tela. Sem ganchos (Codex, ou ganchos que não chegaram), o estado é sempre o da tela.
   */
  async function atualizarAproximados(): Promise<boolean> {
    let mudou = false
    const tempo = agora()
    for (const [id, vivo] of [...vivos]) {
      if (!vivo.ganchos && tempo - vivo.abertoEm < ESPERA_DO_PRIMEIRO_GANCHO_MS) continue
      if (vivo.estado === 'done' && vivo.ganchos) continue
      const tela = await estadoDaTela(id, vivo, tempo)
      if (tela === vivo.estado) {
        vivo.divergenteDesde = null
        continue
      }
      // Com ganchos, "parado" pela tela só vale depois do tempo de tolerância; sem ganchos, vale na hora.
      if (vivo.ganchos) {
        if (vivo.divergenteDesde === null || vivo.divergente !== tela) {
          vivo.divergenteDesde = tempo
          vivo.divergente = tela
          continue
        }
        if (tempo - vivo.divergenteDesde < DIVERGENCIA_TOLERADA_MS) continue
      }
      mudarEstado(id, tela)
      mudou = true
    }
    return mudou
  }

  // ---- abrir terminais ----

  /**
   * Modelo e effort pedidos para a linha do `claude`; nulos: o padrão. Conversas usam o padrão; orquestradores, o perfil
   * do modo de gasto da conversa (`escolhaDoOrquestrador`), que é o padrão na conversa sem modo.
   */
  type EscolhaDaLinha = { modelo: string | null; effort: string | null }

  /**
   * Decisões 75 e 76: modo, modelo e effort de toda retomada de orquestrador. Vale o modo atual da conversa (o
   * `C-xxxxxx.json`); o do catálogo só quando o arquivo sumiu ou está ilegível; sem nenhum, sem flags (M12).
   */
  function escolhaDoOrquestrador(projetoCaminho: string | undefined, conversa: string | null, r: RegistroDeSessao | null): EscolhaDoOrquestrador {
    let doArquivo: { gasto?: unknown } | null = null
    if (projetoCaminho && conversa) {
      try {
        doArquivo = lerConversa(projetoCaminho, conversa) as { gasto?: unknown } | null
      } catch (erro) {
        log(`conversa ${conversa}: não consegui ler o modo de gasto (${(erro as Error).message}); vale o do catálogo`)
      }
    }
    const gasto = doArquivo ? (ehGasto(doArquivo.gasto) ? doArquivo.gasto : null) : ehGasto(r?.gasto) ? r.gasto : null
    return escolhaDoGasto(gasto)
  }

  /** O processo do orquestrador vai abrir com esta escolha: o catálogo guarda como ele abriu (M7). */
  const comoAbriu = (e: EscolhaDoOrquestrador): Pick<RegistroDeSessao, 'gasto' | 'modelo' | 'effort'> => ({ gasto: e.gasto, modelo: e.modelo, effort: e.effort })

  /**
   * Linha do `claude`. O `--model` e o `--effort` do worker vêm depois dos argumentos extras da preferência: com dois na
   * linha, vale o último (Decisões 34 e 40). Só saem de listas fixas (`@shared/modelos`); o motivo nunca vem aqui.
   */
  function argumentosDoClaude(sessao: { nova?: string; retomar?: string }, pedido: string | null, escolha: EscolhaDaLinha): string[] {
    const args = sessao.retomar ? ['--resume', sessao.retomar] : ['--session-id', sessao.nova as string]
    if (deps.settings) args.push('--settings', deps.settings)
    args.push(...deps.argumentosExtras())
    if (escolha.modelo) args.push('--model', escolha.modelo)
    // --effort não persiste no --resume (A-M9): a retomada sempre repassa o gravado.
    if (escolha.effort) args.push('--effort', escolha.effort)
    if (pedido) args.push(pedido)
    return args
  }

  /** comPedido: o agente abre já com um pedido (trabalhando); sem ele, numa retomada, abre parado esperando o Marcus. */
  function iniciarProcesso(registro: RegistroDeSessao, argumentos: string[], comPedido: boolean): void {
    const comando = localizarAgente(registro.agente)
    if (!comando) throw new RecusaDoApp(`não achei o ${registro.agente} (procurei em ~/.local/bin e no PATH)`)
    // Um pedido de encerrar de antes (processo que não saiu) não cala as paradas do processo novo.
    encerradosPeloOrquestrador.delete(registro.id)
    const ficha = canal.novaFicha(registro.id)
    fichas.set(registro.id, ficha)
    try {
      gerente.abrir({
        id: registro.id,
        comando,
        argumentos,
        pasta: registro.pasta,
        cols: COLUNAS,
        rows: LINHAS,
        variaveis: { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: registro.id, ORQ_APP_FICHA: ficha }
      })
    } catch (erro) {
      canal.esquecer(registro.id)
      throw erro
    }
    if (!subagentes.has(registro.id)) subagentes.set(registro.id, vazioDeSubagentes())
    const tempo = agora()
    const estado: EstadoSessao = comPedido ? 'working' : 'done'
    vivos.set(registro.id, { estado, desde: tempo, ganchos: false, abertoEm: tempo, ultimaSaida: tempo, divergenteDesde: null, divergente: null })
    catalogo.mudar(registro.id, { encerradaEm: null, codigoSaida: null, estado }, true)
    deps.aoMudar()
  }

  type NovoTerminal = {
    agente: 'claude' | 'codex'
    papel: PapelNoApp
    projeto: Projeto
    pasta: string
    titulo: string
    task: string | null
    conversa: string | null
    orquestrador: string | null
    worktree: WorktreeDoWorker | null
    pedido: string
    /** Worker: modelo e effort já validados (`@shared/modelos`); nulos abrem no padrão do Claude Code. */
    modelo: string | null
    effort: string | null
  }

  function abrirNovo(novo: NovoTerminal): RegistroDeSessao {
    const id = novoId()
    const claudeSessionId = novo.agente === 'claude' ? randomUUID() : null
    const registro = catalogo.criar({
      id,
      agente: novo.agente,
      papel: novo.papel,
      projetoId: novo.projeto.id,
      projeto: novo.projeto.nome,
      pasta: novo.pasta,
      claudeSessionId,
      titulo: novo.titulo,
      task: novo.task,
      conversa: novo.conversa,
      orquestrador: novo.orquestrador,
      worktree: novo.worktree,
      modelo: novo.modelo,
      effort: novo.effort
    })
    const escolha = { modelo: novo.modelo, effort: novo.effort }
    const argumentos = novo.agente === 'claude' ? argumentosDoClaude({ nova: claudeSessionId as string }, novo.pedido, escolha) : [novo.pedido]
    iniciarProcesso(registro, argumentos, true)
    return registro
  }

  // ---- workers ----

  const paraWorker = (r: RegistroDeSessao): WorkerDoApp => {
    const vivo = vivos.get(r.id)
    return {
      id: r.id,
      task: r.task,
      projetoId: r.projetoId,
      orquestrador: r.orquestrador,
      estado: vivo?.estado ?? 'done',
      encerrada: !vivo,
      ultimaMensagem: r.ultimaMensagem,
      titulo: r.titulo,
      pasta: r.pasta,
      agente: r.agente,
      worktree: r.worktree,
      // Sessões gravadas antes desta frente não têm os campos: padrão (M9, M16).
      modelo: r.modelo ?? null,
      effort: r.effort ?? null
    }
  }

  const workers = criarWorkers({
    vinculoDoTerminal: (terminal, task) => deps.vinculoDoTerminal(terminal, task),
    async abrirTerminal(p) {
      const projeto = deps.projeto(p.projetoId)
      if (!projeto) throw new RecusaDeWorker('projeto desconhecido')
      return abrirNovo({ agente: p.agente, papel: 'worker', projeto, pasta: p.pasta, titulo: p.titulo, task: p.task, conversa: null, orquestrador: p.orquestrador, worktree: p.worktree, pedido: p.pedidoInicial, modelo: p.modelo, effort: p.effort }).id
    },
    worker: (id) => {
      const r = catalogo.obter(id)
      return r && r.papel === 'worker' ? paraWorker(r) : null
    },
    workersDaTask: (projetoId, task) => catalogo.lista().filter((r) => r.papel === 'worker' && r.projetoId === projetoId && r.task === task).map(paraWorker),
    digitar: (id, texto) => digitar(id, texto),
    // Pedido aberto, agente trabalhando, rascunho do Marcus, terminal abrindo ou outro texto sendo digitado: o
    // orquestrador não escreve.
    telaComPedido: async (id) => {
      const linhas = (await gerente.espelho(id)?.linhas()) ?? []
      const vivo = vivos.get(id)
      return !vivo || !pronto(vivo) || digitando.has(id) || impedimentoNaTela(linhas, vivo.ganchos) !== null
    },
    async encerrar(id) {
      if (gerente.vivo(id)) encerradosPeloOrquestrador.add(id)
      gerente.encerrar(id)
      for (let i = 0; i < 50 && gerente.vivo(id); i += 1) await new Promise((r) => setTimeout(r, 100))
    },
    registrarEvento: deps.registrarEvento,
    eventosDaTask: (caminho, task) => lerEventos(pastaTask(caminho, task), 100_000) as Record<string, unknown>[],
    mudarTask(id, task) {
      catalogo.mudar(id, { task }, true)
      deps.aoMudar()
    },
    criarWorktree,
    removerWorktree,
    limitePorTask: deps.limiteDeWorkers()
  })

  // ---- escrever ----

  /**
   * O agente terminou de abrir: um gancho já chegou, ou passou o tempo de abertura sem nenhum (Codex, ou ganchos que
   * não chegam). Antes disso o texto iria para um agente que ainda desenha a tela e se perderia (I4).
   */
  const pronto = (vivo: Vivo): boolean => vivo.ganchos || agora() - vivo.abertoEm > ABERTURA_SEM_GANCHOS_MS

  /**
   * Digita uma linha e Enter, como o Marcus faria. O Enter vai separado: colado junto, vira parte do texto.
   * Antes da primeira tecla o terminal fica travado e passa a contar como trabalhando: outro aviso, de outro
   * caminho (IPC, tick, canal), não entra antes do UserPromptSubmit (I3).
   */
  async function digitar(id: string, texto: string): Promise<void> {
    if (digitando.has(id)) throw new RecusaDoApp('outro texto está sendo digitado neste terminal')
    digitando.add(id)
    try {
      mudarEstado(id, 'working')
      gerente.escrever(id, texto)
      await new Promise((r) => setTimeout(r, 300))
      gerente.escrever(id, '\r')
      const vivo = vivos.get(id)
      if (vivo) vivo.ultimaSaida = agora()
    } finally {
      digitando.delete(id)
    }
  }

  /**
   * Aviso fixo: só com o terminal pronto, parado, sem pedido aberto, sem o agente trabalhando na tela, sem rascunho
   * do Marcus e com o campo de entrada desenhado. Lança quando não pode; quem chama decide se fica na fila.
   */
  async function digitarAviso(id: string, texto: string): Promise<void> {
    const vivo = vivos.get(id)
    if (!vivo) throw new RecusaDoApp('o terminal do orquestrador não está aberto no app')
    if (!pronto(vivo)) throw new RecusaDoApp('o terminal do orquestrador ainda está abrindo')
    if (vivo.estado !== 'done' || digitando.has(id)) throw new RecusaDoApp('o orquestrador não está parado; o aviso sai quando ele parar')
    const linhas = (await gerente.espelho(id)?.linhas()) ?? []
    const impedimento = impedimentoNaTela(linhas, vivo.ganchos)
    if (impedimento) throw new RecusaDoApp(`${impedimento}; o aviso sai quando ele parar`)
    // A leitura da tela esperou: confere de novo, sem pausa até a trava do digitar.
    if (vivos.get(id)?.estado !== 'done' || digitando.has(id)) throw new RecusaDoApp('o orquestrador não está parado; o aviso sai quando ele parar')
    await digitar(id, texto)
  }

  /** Entrega os avisos de "worker parou" ao orquestrador atual de cada task. Um por vez; o resto espera. */
  async function entregarAvisosPendentes(): Promise<void> {
    for (const aviso of [...filaDeAvisos]) {
      const orquestrador = deps.orquestradorDaTask(aviso.projetoId, aviso.task)
      if (!orquestrador) continue
      try {
        await digitarAviso(orquestrador, aviso.texto)
        // Tira este aviso pela identidade: outro pode ter entrado na fila durante a digitação (I5).
        const i = filaDeAvisos.indexOf(aviso)
        if (i >= 0) filaDeAvisos.splice(i, 1)
      } catch {
        // continua na fila até o orquestrador parar
      }
    }
  }

  // ---- sessões para o retrato ----

  function paraSessao(r: RegistroDeSessao): Sessao {
    const vivo = vivos.get(r.id)
    // Como o processo do orquestrador abriu (Decisão 78); registro de antes da feature: tudo nulo, padrão do Claude Code.
    const abertura = r.papel === 'orquestrador' ? { gasto: ehGasto(r.gasto) ? r.gasto : null, modelo: r.modelo ?? null, effort: r.effort ?? null } : null
    const estado: EstadoSessao = vivo?.estado ?? 'done'
    return {
      id: r.id,
      origem: 'app',
      papelNoApp: r.papel,
      encerrada: !vivo,
      claudeSessionId: r.claudeSessionId,
      estadoAproximado: Boolean(vivo && !vivo.ganchos && agora() - vivo.abertoEm >= ESPERA_DO_PRIMEIRO_GANCHO_MS),
      agente: r.agente,
      tipo: 'terminal',
      estado,
      projetoId: r.projetoId,
      projeto: r.projeto,
      workspace: r.worktree ? r.worktree.branch : basename(r.pasta),
      worktreeId: `${r.projetoId}::${r.pasta}`,
      painel: null,
      titulo: r.titulo,
      conversa: r.conversa,
      ultimaMensagem: r.ultimaMensagem,
      atualizadaEm: Date.parse(r.atualizadaEm) || 0,
      desde: vivo?.desde ?? (Date.parse(r.encerradaEm ?? r.atualizadaEm) || 0),
      terminal: null,
      aceitaEscrita: false,
      adormecida: false,
      fechada: false,
      vinculo: null,
      marca: null,
      pedido: null,
      subagentes: subagentesDe(r, Boolean(vivo)),
      abertura
    }
  }

  function exigirRegistro(id: string): RegistroDeSessao {
    const r = catalogo.obter(id)
    if (!r) throw new RecusaDoApp('esta sessão não é do app')
    return r
  }

  return {
    canal: canal.caminho,
    sessoes: (): Sessao[] => catalogo.lista().map(paraSessao),
    vivo: (id: string): boolean => gerente.vivo(id),
    trabalhando: (): number => [...vivos.values()].filter((v) => v.estado === 'working').length,
    atualizarAproximados,
    atualizarSubagentes,
    entregarAvisosPendentes,
    digitarAviso,

    /**
     * Nova conversa no app (M2): o pedido vai para o arquivo da conversa; o orquestrador abre com a skill orq, no
     * modelo e effort do modo de gasto escolhido (M3 a M7). Sem `gasto`, vale o Padrão.
     */
    novaConversa(projeto: Projeto, pedido: string, anexos: string[] = [], gasto: unknown = GASTO_INICIAL): { conversa: string; sessao: string } {
      // Pedido, anexos e modo conferidos antes de tudo: com qualquer recusa, nada é gravado (M4).
      const validado = validarPedido(pedido, anexos)
      if (!ehGasto(gasto)) throw new RecusaDoApp(MENSAGEM_DO_GASTO)
      const { texto } = validado
      // Sem o claude.exe, nada é gravado: nem conversa, nem catálogo.
      if (!localizarAgente('claude')) throw new RecusaDoApp('não achei o claude (procurei em ~/.local/bin e no PATH)')
      const conversa = `C-${randomBytes(3).toString('hex')}`
      gravarPedido(projeto.caminho, conversa, validado)
      const id = novoId()
      const claudeSessionId = randomUUID()
      const naBranch = criarConversaNaBranch(projeto.caminho, conversa, log)
      // O modo entra já avisado: a linha de abertura diz qual é (Decisão 81).
      registrarConversa(projeto.caminho, conversa, { agente: 'claude', origem: 'app', sessionId: null, claudeSessionId, terminalApp: id, gasto, gastoAvisado: gasto, ...camposDoRegistro(naBranch) })
      const escolha = escolhaDoGasto(gasto)
      const registro = catalogo.criar({
        id,
        agente: 'claude',
        papel: 'orquestrador',
        projetoId: projeto.id,
        projeto: projeto.nome,
        pasta: naBranch?.worktree ?? projeto.caminho,
        claudeSessionId,
        titulo: texto ? tituloProvisorio(conversa, texto) : `Conversa ${conversa}`,
        task: null,
        conversa,
        orquestrador: null,
        worktree: naBranch?.catalogo ?? null,
        ...comoAbriu(escolha)
      })
      iniciarProcesso(registro, argumentosDoClaude({ nova: claudeSessionId }, pedidoDeAbertura(conversa, projeto, camposDoRegistro(naBranch), gasto), escolha), true)
      // O terminal já abriu com o nome provisório; o título curto chega depois.
      // Pedido só com anexo: não há texto para o título; fica o nome provisório.
      if (texto) void titulos?.gerar(id, texto)
      return { conversa, sessao: id }
    },

    /** Sessão encerrada: novo processo no mesmo terminal do app, retomando a sessão do Claude Code (M5). */
    retomar(id: string): void {
      const r = exigirRegistro(id)
      if (gerente.vivo(id)) throw new RecusaDoApp('esta sessão já está aberta')
      if (r.agente !== 'claude' || !r.claudeSessionId) throw new RecusaDoApp('só sessões do Claude Code podem ser retomadas')
      const caminho = deps.projeto(r.projetoId)?.caminho
      const volta = mudancaParaReabrir(r, caminho, log)
      if (volta) catalogo.mudar(id, volta, true)
      // Orquestrador: o modo atual da conversa (M8). Worker e conversa: o modelo e o effort gravados (Decisões 36 e 40).
      if (r.papel === 'orquestrador' && r.conversa) {
        const escolha = escolhaDoOrquestrador(caminho, r.conversa, r)
        // O catálogo só passa ao perfil novo depois que o processo abriu: guarda aquele com que o atual abriu (M7).
        iniciarProcesso(catalogo.obter(id) as RegistroDeSessao, argumentosDoClaude({ retomar: r.claudeSessionId }, null, escolha), false)
        catalogo.mudar(id, comoAbriu(escolha), true)
        return
      }
      iniciarProcesso(catalogo.obter(id) as RegistroDeSessao, argumentosDoClaude({ retomar: r.claudeSessionId }, null, { modelo: r.modelo ?? null, effort: r.effort ?? null }), false)
    },

    /**
     * A conversa de uma task não está em terminal vivo (o app saiu, ou um /clear trocou a sessão): retoma a sessão
     * do Claude Code dela. Usa o terminal que a tinha, se estiver livre; senão, um terminal novo.
     */
    retomarConversa(projeto: Projeto, conversa: string, claudeSessionId: string): string {
      const dono = catalogo.lista().find((r) => r.conversa === conversa && r.projetoId === projeto.id && (r.claudeSessionId === claudeSessionId || r.sessoesAnteriores.includes(claudeSessionId)))
      const escolha = escolhaDoOrquestrador(projeto.caminho, conversa, dono ?? null)
      if (dono && !gerente.vivo(dono.id)) {
        catalogo.mudar(dono.id, { claudeSessionId, ...mudancaParaReabrir(dono, projeto.caminho, log) }, true)
        iniciarProcesso(catalogo.obter(dono.id) as RegistroDeSessao, argumentosDoClaude({ retomar: claudeSessionId }, null, escolha), false)
        // Só depois que o processo abriu (M7), como em `retomar`.
        catalogo.mudar(dono.id, comoAbriu(escolha), true)
        return dono.id
      }
      const id = novoId()
      const destino = pastaDaConversa(projeto.caminho, conversa, dono?.worktree ?? null, log)
      const registro = catalogo.criar({
        id,
        agente: 'claude',
        papel: 'orquestrador',
        projetoId: projeto.id,
        projeto: projeto.nome,
        pasta: destino.pasta,
        claudeSessionId,
        titulo: dono?.titulo ?? `Conversa ${conversa}`,
        task: null,
        conversa,
        orquestrador: null,
        worktree: destino.worktree,
        ...comoAbriu(escolha)
      })
      iniciarProcesso(registro, argumentosDoClaude({ retomar: claudeSessionId }, null, escolha), false)
      void titulos?.daConversa(id)
      return id
    },

    /** Algum terminal do app vivo já roda esta sessão do Claude Code? Antes de trazer do Orca, não pode haver (M6). */
    vivoComSessao(claudeSessionId: string): boolean {
      return catalogo.lista().some((r) => r.claudeSessionId === claudeSessionId && gerente.vivo(r.id))
    },

    /** O claude.exe que o app abre existe? Conferido antes de fechar a sessão no Orca. */
    claudeDisponivel: (): boolean => Boolean(localizarAgente('claude')),

    /**
     * Sessão que estava no Orca (Decisão 27, passo 7): registro novo e o processo retomando a mesma conversa, com a
     * configuração normal do app, sem herdar o modo de permissão do Orca (Decisão 31). Orquestrador de uma conversa
     * `orq` entra como orquestrador dela (Decisão 29).
     */
    trazerDoOrca(t: { projeto: Projeto; pasta: string; claudeSessionId: string; titulo: string; papel: 'conversa' | 'orquestrador'; conversa: string | null }): string {
      if (catalogo.lista().some((r) => r.claudeSessionId === t.claudeSessionId && gerente.vivo(r.id))) throw new RecusaDoApp('esta conversa já está aberta no app')
      if (!localizarAgente('claude')) throw new RecusaDoApp('não achei o claude (procurei em ~/.local/bin e no PATH)')
      const id = novoId()
      // Orquestrador de uma conversa `orq`: o modo dela, se tiver (quase nunca: pelo Orca a conversa abre sem modo).
      const escolha = t.papel === 'orquestrador' ? escolhaDoOrquestrador(t.projeto.caminho, t.conversa, null) : escolhaDoGasto(null)
      const registro = catalogo.criar({
        id,
        agente: 'claude',
        papel: t.papel,
        projetoId: t.projeto.id,
        projeto: t.projeto.nome,
        pasta: t.pasta,
        claudeSessionId: t.claudeSessionId,
        titulo: t.titulo || 'Sessão trazida do Orca',
        task: null,
        conversa: t.conversa,
        orquestrador: null,
        worktree: null,
        ...(t.papel === 'orquestrador' ? comoAbriu(escolha) : {})
      })
      iniciarProcesso(registro, argumentosDoClaude({ retomar: t.claudeSessionId }, null, escolha), false)
      return id
    },

    // ---- a janela ----

    async anexar(id: string, cols: number, rows: number): Promise<string> {
      exigirRegistro(id)
      const espelho = gerente.espelho(id)
      anexado = id
      retratando = id
      buffer = ''
      inicioDoBuffer = espelho?.recebidos() ?? 0
      try {
        if (gerente.vivo(id)) gerente.redimensionar(id, cols, rows)
        const { texto, ate } = (await espelho?.retratoComPosicao()) ?? { texto: '', ate: 0 }
        // Outra conversa foi anexada enquanto isso: o acumulado já é dela.
        if (anexado !== id) return texto
        // O que o retrato já tem sai do acumulado; o resto vai à janela depois da resposta.
        const corte = Math.min(buffer.length, Math.max(0, ate - inicioDoBuffer))
        buffer = buffer.slice(corte)
        inicioDoBuffer += corte
        return texto
      } finally {
        if (retratando === id) {
          retratando = null
          if (buffer) agendarEnvio()
        }
      }
    },
    desanexar(id: string): void {
      if (anexado === id) anexado = null
    },
    escrever(id: string, texto: string): void {
      exigirRegistro(id)
      if (!gerente.vivo(id)) throw new RecusaDoApp('a sessão está encerrada; use Retomar')
      gerente.escrever(id, texto)
    },
    redimensionar(id: string, cols: number, rows: number): void {
      if (gerente.vivo(id)) gerente.redimensionar(id, cols, rows)
    },
    async encerrar(id: string): Promise<void> {
      exigirRegistro(id)
      gerente.encerrar(id)
    },
    /**
     * As variáveis do canal que o terminal recebeu. Só para o aceite, no processo de fundo: rodar o orq.mjs como se
     * fosse de dentro daquele terminal. Nunca passa pela ponte.
     */
    ambienteDoTerminal(id: string): Record<string, string> | null {
      const ficha = fichas.get(id)
      return ficha && gerente.vivo(id) ? { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: id, ORQ_APP_FICHA: ficha } : null
    },
    async textoDaTela(id: string): Promise<string[]> {
      return (await gerente.espelho(id)?.linhas()) ?? []
    },
    encerrarTodos(): void {
      saindo = true
      gerente.encerrarTodos()
      catalogo.gravarAgora()
    },
    fechar(): void {
      for (const espera of esperasDoMeta) clearTimeout(espera)
      esperasDoMeta.clear()
      titulos?.parar()
      canal.fechar()
    }
  }
}

export type SessoesDoApp = Awaited<ReturnType<typeof criarSessoesDoApp>>
