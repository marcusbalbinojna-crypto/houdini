// O motor: consulta o Orca em ciclo (Decisão 3), lê o registro dos projetos, junta tudo num retrato
// e empurra às telas só quando muda. Também é por aqui que passam as ações do Marcus.
import { type FSWatcher, existsSync, watch } from 'node:fs'
import { resolve } from 'node:path'
import { ESTRATEGIAS, acrescentarEvento, criarAviso, pastaOrq, pastaTask, registrarConversa } from '../../../plugin/skill/orq/scripts/registro.mjs'
import type { VinculoDoOrquestrador } from './canal/workers'
import type { SessoesDoApp } from './terminais/sessoesDoApp'
import type { OrigemDaProgramada, RetratoDasTarefas, SalvamentoDaTarefa } from '@shared/tarefas'
import type { ServicoDeUso } from './uso/servico'
import { precisaDoMarcus } from '@shared/andamento'
import { GASTO_INICIAL, MENSAGEM_DO_GASTO, ehGasto } from '@shared/gasto'
import { mensagemDeAgenteAusente } from '@shared/ferramentas'
import { menuAberto } from '@shared/menu'
import type { ResultadoDoRecarregar } from '@shared/uso'
import { type Escritorio, type EstadoDoEscritorio, type ResultadoDaPessoa, VARREDURA_NO_ESCRITORIO_MS } from '@shared/escritorio'
import type { EstadoDoComputer } from '@shared/computer'
import { motivoParaRecusarNome } from '@shared/nomeDaPessoa'
import { type EstadoNaTela, type MudancaDoEstado, criarEnvioPorPartes } from '@shared/partesDoEstado'
import type {
  AlvoDeDecisao,
  CancelamentoNaFila,
  Conversa,
  ConversaSemTask,
  Entrega,
  Estado,
  EstadoDaAtualizacao,
  EstadoDoServico,
  HistoricoDaTask,
  PedidoDoAgente,
  PodeTrazer,
  PreparoDoTrazer,
  Projeto,
  ProjetoNaTela,
  Recibo,
  RespostaDePedido,
  Resultado,
  ResultadoDeProjeto,
  Sessao,
  TaskCartao
} from '@shared/protocolo'
import { type Aviso, avisosEntre, chaveDaDecisao, curto, marcarSessoes } from './avisos'
import { type Cli, orcaIndisponivel } from './orca/cli'
import { lerConversa } from './orca/conversa'
import type { EntradaDoDiarioDosAvisos } from './terminais/diarioDosAvisos'
import { criarLeitorDoChat } from './terminais/transcricaoDoApp'
import * as envio from './orca/envio'
import { identificar, pastaDaSessao } from './orca/identificar'
import { lerTela, pedidoIlegivel } from './orca/pedidos'
import {
  type AgenteDoCli,
  type RepoDoCli,
  type TerminalConhecido,
  type TerminalDoCli,
  VALIDADE_DO_CONHECIDO_MS,
  juntarSessoes,
  paineisSemTerminal
} from './orca/sessoes'
import { MOTIVOS, type RelogioDoFechamento, fecharNoOrca, podeTrazer } from './orca/trazer'
import { pastaDasTranscricoes } from './orca/transcricao'
import type { Trazida } from './preferencias'
import {
  type ProjetoGuardado,
  RecusaDeLista,
  type Removido,
  type SistemaDeArquivos,
  adicionarPasta,
  definirLogo,
  liberarSkill as liberarNaLista,
  mesclarComOrca,
  migrarProjetosAntigos,
  normalizarCaminho,
  renomearProjeto as renomearNaLista,
  sistemaReal,
  situacaoDaPasta,
  removerProjeto as tirarDaLista
} from './projetos/lista'
import { type DiscoDoLogo, type LogoResolvido, criarResolvedorDeLogo, enderecoDoLogo, motivoParaRecusarLogo } from './projetos/logo'
import {
  type DiscoDoEscritorio,
  RecusaDoEscritorio,
  criarPastaDaPessoa,
  criarPastaDeProjeto,
  discoReal as discoRealDoEscritorio,
  motivoParaRecusarPastaBase,
  pastaBaseLimpa,
  pastaDaPessoa
} from './escritorio/pasta'
import { type AvisoNovo, criarDecisoes, descartarAvisoPendente } from './registro/decisoes'
import { RecusaDaFila, criarFila } from './registro/fila'
import { criarAvisosDeGasto } from './registro/gasto'
import { type LeituraDoProjeto, historicoDaTask, lerProjeto, montarTasks, relerProjeto } from './registro/projetos'
import { AVISO_DA_SKILL, estadoDaSkill, instalarSkill, origemDaSkill } from './registro/skill'
import { alvoDoVigia } from './registro/vigia'
import { trabalhandoNaTela } from './terminais/sessoesDoApp'
import * as kanban from './kanban'
import type { Kanban, LeituraDoKanban, OperacaoDoKanban } from '@shared/kanban'
import type { Desempenho, Parte } from './desempenho'
import { emCurso } from './paradas/marcador'

/** Ritmos da Decisão 3, em ms: [janela visível, janela em segundo plano]. */
export const RITMOS = {
  agentes: [2_000, 8_000],
  terminais: [6_000, 24_000],
  conversa: [1_500, Number.POSITIVE_INFINITY],
  repos: [60_000, 60_000],
  varredura: [10_000, 10_000]
} as const

const TICK_MS = 250
const DISPATCHES_POR_CICLO = 3
const REVALIDAR_DISPATCH_MS = 60_000
const FALHAS_PARA_FAIXA = 3
const LIMITE_DE_FECHADAS = 20
const TENTATIVAS_DE_DISPATCH = 3
const RELEITURA_DO_PEDIDO_MS = 3_000
/**
 * Com o Orca fechado, o `agent list` recua: o ritmo, o dobro, o quádruplo, até este teto (P3 do mapa dos travamentos).
 * Mostrar a janela e as ações do Marcus perguntam de novo na hora, como antes.
 */
const RECUO_MAXIMO_DO_ORCA_MS = 30_000
const LIMITE_DE_TRAZIDAS = 200

const NAO_GRAVOU = 'A mudança vale agora, mas não foi gravada no disco: pode não sobreviver a reiniciar o app.'

/** Guardado na pasta de dados do app. `gravar` devolve `false` quando não conseguiu gravar no disco; o resto conta como gravado. */
type Guardado<T> = { ler(): T; gravar(valor: T): unknown }

export type DepsDoMotor = {
  orca: Cli
  raizDoRepo: string
  janelaVisivel(): boolean
  janelaEmFoco(): boolean
  /**
   * O estado mudou: `estado` é o retrato inteiro; `mudanca`, só o que mudou desde o último envio (S2 b), que é o que
   * vai à tela.
   */
  emitirEstado(estado: Estado, mudanca: MudancaDoEstado): void
  emitirConversa(conversa: Conversa): void
  notificar(aviso: Aviso): void
  /** Troca as mensagens que o Orca cortou pelo texto inteiro da transcrição do agente. Sem ela, ficam cortadas. */
  completarConversa?: (conversa: Conversa, caminhoDoWorkspace: string) => Conversa
  /**
   * A lista de projetos do app (Decisão 23): a fonte da lista, com ou sem o Orca. O `repo list` só acrescenta.
   * Projetos no formato antigo (só id, nome e caminho) contam como vindos do Orca.
   */
  projetosGuardados: Guardado<Projeto[]>
  /** Projetos do Orca que o Marcus removeu da lista: o `repo list` não os traz de volta (Decisão 25). */
  removidosGuardados?: Guardado<Removido[]>
  /** Sessões do Orca que vieram para o app: saem da lista do Orca enquanto não tiverem terminal vivo (Decisão 28). */
  trazidasGuardadas?: Guardado<Trazida[]>
  /** Seletor de pasta do Windows (Decisão 24), aberto em `pastaInicial` quando vem (M3). Nulo: cancelado. */
  escolherPasta?: (pastaInicial?: string) => Promise<string | null>
  /** Seletor de imagem do Windows para o logo do projeto, aberto na pasta dele. Nulo: cancelado. */
  escolherImagem?: (pastaInicial: string) => Promise<string | null>
  /** Disco onde se procura e se lê o logo dos projetos. Trocável nos testes. */
  discoDoLogo?: DiscoDoLogo
  /** Trocáveis nos testes: disco (situação das pastas), pasta de casa do Claude Code e relógio do fechamento no Orca. */
  sistema?: SistemaDeArquivos
  casaDoClaude?: string
  relogioDoFechamento?: RelogioDoFechamento
  /** Sessões que o app roda nos próprios terminais. Sem elas, o motor só mostra o Orca (testes da etapa anterior). */
  app?: () => SessoesDoApp | null
  /** Tracker de uso (frente 6). Sem ele, o retrato não leva `uso` (testes da etapa anterior). */
  uso?: ServicoDeUso | null
  /** Serviço de terminais para a tela (Decisão 102). Sem ele, o retrato não leva `servico`. */
  servico?: () => EstadoDoServico | null
  /** Versão e atualização para a tela (Decisão 109). Sem ela, o retrato não leva `atualizacao`. */
  atualizacao?: () => EstadoDaAtualizacao | null
  /**
   * Modo escritório (DESIGN_HOUDINI_NO_ESCRITORIO, Decisão 140): o retrato do escritório montado no `index.ts`, nulo com
   * o modo desligado. Sem ela, o retrato não leva `escritorio` (testes da etapa anterior).
   */
  escritorio?: () => EstadoDoEscritorio | null
  /** A chave `escritorio` das preferências. Sem ela, o modo conta como desligado: nenhuma pasta é criada. */
  guardaDoEscritorio?: { escritorio(): Escritorio; salvarEscritorio(m: Partial<Escritorio>): boolean }
  /** Onde o modo escritório cria pastas (M2, M4). Trocável nos testes. */
  discoDoEscritorio?: DiscoDoEscritorio
  /** O `opencode` está instalado? Sem ela, o retrato não leva `opencodeInstalado` e a janela não mostra o Modo OpenCode. */
  opencodeInstalado?: () => boolean
  /** Tarefas programadas (U3): a lista, o próximo horário e o "Abrir com o Windows". Sem ela, o retrato não leva `tarefas`. */
  tarefas?: () => RetratoDasTarefas | null
  /** Cria a Tarefa confirmada no cartão "Confirmar a Tarefa" (T14). Sem ela, o "Confirmar" é recusado sem gravar. */
  criarTarefa?: (dados: Record<string, unknown>, origem: OrigemDaProgramada) => SalvamentoDaTarefa
  /** Computer use (DESIGN_COMPUTER_USE_NO_APP): o retrato da central. Sem ela, o retrato não leva `computer`. */
  computer?: () => EstadoDoComputer | null
  agora?: () => number
  log?: (mensagem: string) => void
  /** Diário em disco das esperas dos avisos ao orquestrador (`avisos-recusados.jsonl` em userData). */
  diarioDosAvisos?: (entrada: EntradaDoDiarioDosAvisos) => void
  /** Contadores de desempenho (`desempenho.jsonl` em userData): o tempo do retrato, da leitura do registro e da emissão. */
  desempenho?: Pick<Desempenho, 'medir' | 'estadoEmitido'>
  /**
   * Ritmo da emissão do estado (S2 do mapa dos travamentos). O que muda no ciclo (ganchos, lista do Orca, registro)
   * sai no máximo uma vez a cada `intervaloMs`; uma ação do Marcus sai na hora. Com a janela escondida ou minimizada,
   * nada sai; o último estado vai quando ela volta (`aoMudarVisibilidade`). Sem ele, cada retrato que mudou sai na hora.
   */
  emissao?: { intervaloMs: number }
}

/** O Orca pode listar a mesma sessão duas vezes por um instante: fica uma entrada por id. */
export function semRepetidos<T extends { orcaSessionId: string }>(lista: T[]): T[] {
  const vistos = new Set<string>()
  return lista.filter((a) => (vistos.has(a.orcaSessionId) ? false : (vistos.add(a.orcaSessionId), true)))
}

type Proximos = Record<keyof typeof RITMOS, number>

export function criarMotor(deps: DepsDoMotor) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const orca = deps.orca
  const origem = origemDaSkill(deps.raizDoRepo)
  const medir = <T,>(parte: Parte, fn: () => T): T => (deps.desempenho ? deps.desempenho.medir(parte, fn) : fn())

  const sistema = deps.sistema ?? sistemaReal
  let projetos: ProjetoGuardado[] = migrarProjetosAntigos(deps.projetosGuardados.ler())
  let removidos: Removido[] = deps.removidosGuardados?.ler() ?? []
  let trazidas: Trazida[] = deps.trazidasGuardadas?.ler() ?? []
  /** Situação da pasta de cada projeto, conferida no ciclo de 60 s e quando a lista muda (S1, S3). */
  const situacoes = new Map<string, { pastaExiste: boolean; git: boolean }>()
  /** Logo de cada projeto, resolvido junto da situação da pasta: no ciclo de 60 s e quando a lista muda. */
  const resolvedorDeLogo = criarResolvedorDeLogo(deps.discoDoLogo)
  let logos = new Map<string, LogoResolvido | null>()
  /** O endereço do logo de cada projeto na tela, refeito só quando a imagem muda (o hash custa o tamanho dela). */
  const enderecos = new Map<string, { dados: string; endereco: string }>()
  /** Sessões do Orca sendo trazidas agora: um segundo clique não começa outro fechamento. */
  const emTrazer = new Set<string>()
  /** Trazidas que reapareceram com terminal no Orca: o log registra uma vez. */
  const reapareceram = new Set<string>()
  let agentes: AgenteDoCli[] = []
  let terminais: TerminalDoCli[] = []
  const conhecidos = new Map<string, TerminalConhecido>()
  const paineisPedidos = new Set<string>()
  const pedidos = new Map<string, PedidoDoAgente>()
  const dispatches = new Map<string, { terminal: string | null; em: number; tentativas: number }>()
  const decisoesVistas = new Set<string>()
  const projetosLidos = new Set<string>()
  let listaCortada = false
  const concluidasNaoVistas = new Set<string>()
  const conversasLidas = new Map<string, Conversa>()
  /** Chat das sessões do app: lembra até onde leu cada transcrição, para ler só o que entrou desde a última vez. */
  const leitorDoChat = criarLeitorDoChat()
  /** Sessões que saíram da lista enquanto o app estava aberto (AT-019). */
  const fechadas = new Map<string, Sessao>()

  let leituras: LeituraDoProjeto[] = []
  /** Todos os projetos, inteiros: na abertura, quando a lista muda e nas ações do Marcus que gravam no registro. */
  let registroSujo = true
  /**
   * O que o vigia e os terminais do app marcaram para reler, por projeto (S1 do mapa dos travamentos): o projeto
   * inteiro, as pastas das tasks tocadas e as conversas. O resto do projeto vem da leitura anterior.
   */
  const sujos = new Map<string, { tudo: boolean; tasks: Set<string>; conversas: boolean }>()
  /** Varredura de segurança em fatias: o que falta reler nesta volta, o crédito que o relógio já deu e quando andou. */
  let filaDaVarredura: { projetoId: string; pasta: string | null }[] = []
  let creditoDaVarredura = 0
  let varridoEm: number | null = null
  /** Um gancho ou um terminal do app mudou: o próximo ciclo refaz o retrato. */
  let appSujo = false
  let sessoesPorId = new Map<string, Sessao>()
  let retrato: { sessoes: Sessao[]; tasks: TaskCartao[]; conversas: ConversaSemTask[] } | null = null
  /** Sem retrato confiável para comparar: na abertura e depois que o Orca caiu. Não notifica nem fecha sessões. */
  let semBase = true
  let estadoAtual: Estado = vazio()
  /** O que a tela tem, parte por parte: cada envio leva só o que mudou (S2 b do mapa dos travamentos). */
  const partes = criarEnvioPorPartes()
  /** O retrato mudou desde a última emissão e ainda não saiu (ritmo da emissão ou janela escondida). */
  let emissaoPendente = false
  let emitidoEm = Number.NEGATIVE_INFINITY
  let ultimaConversaEnviada = ''

  let situacaoDoOrca: Estado['orca'] = { aberto: false, versao: null, motivo: 'Consultando o Orca…' }
  let falhasSeguidas = 0
  let conversaAberta: string | null = null
  let proximos: Proximos = { agentes: 0, terminais: 0, conversa: 0, repos: 0, varredura: 0 }
  let precisaTerminais = false
  let tickEmCurso = false
  let relogio: ReturnType<typeof setInterval> | null = null
  const vigias = new Map<string, FSWatcher>()

  function vazio(): Estado {
    return {
      agora: agora(),
      terminaisDoApp: false,
      orca: { aberto: false, versao: null, motivo: 'Consultando o Orca…' },
      skill: { estado: 'ok', aviso: null },
      projetos: [],
      sessoes: [],
      tasks: [],
      conversas: [],
      estrategias: Object.entries(ESTRATEGIAS as Record<string, string>).map(([nome, rotulo]) => ({ nome, rotulo }))
    }
  }

  /** Preferências do modo escritório, ou nulo com o modo desligado (Decisão 131): uma condição só, aqui. */
  const escritorioLigado = (): Escritorio | null => {
    const e = deps.guardaDoEscritorio?.escritorio()
    return e?.ligado ? e : null
  }
  const discoDoEscritorio = deps.discoDoEscritorio ?? discoRealDoEscritorio

  // Com o modo escritório ligado, a revarredura do registro segue a constante dele (U0: T4, R2); hoje é o mesmo valor.
  const ritmo = (chave: keyof typeof RITMOS): number =>
    chave === 'varredura' && escritorioLigado() ? VARREDURA_NO_ESCRITORIO_MS : RITMOS[chave][deps.janelaVisivel() ? 0 : 1]

  // ---- leitura do Orca ----

  function registrarFalha(erro: unknown): void {
    falhasSeguidas += 1
    if (orcaIndisponivel(erro) || falhasSeguidas >= FALHAS_PARA_FAIXA) {
      if (situacaoDoOrca.aberto) log(`Orca indisponível: ${(erro as Error).message}`)
      situacaoDoOrca = { aberto: false, versao: situacaoDoOrca.versao, motivo: 'O Orca não está aberto ou não respondeu.' }
      agentes = []
      terminais = []
      // Quando o Orca voltar, o primeiro retrato não notifica o que já estava esperando.
      semBase = true
    }
  }

  async function atualizarVersao(): Promise<void> {
    try {
      const status = await orca<{ runtime?: { appVersion?: string } }>(['status'], 10_000)
      situacaoDoOrca = { ...situacaoDoOrca, versao: status.runtime?.appVersion ?? null }
    } catch {
      // a versão é só informativa
    }
  }

  /** Troca a lista e grava; falso quando não gravou no disco (a lista nova vale na memória). */
  function gravarLista(lista: ProjetoGuardado[], novosRemovidos: Removido[] = removidos): boolean {
    const mudouRemovidos = JSON.stringify(novosRemovidos) !== JSON.stringify(removidos)
    projetos = lista
    removidos = novosRemovidos
    let gravou = deps.projetosGuardados.gravar(projetos) !== false
    if (mudouRemovidos && deps.removidosGuardados) gravou = deps.removidosGuardados.gravar(removidos) !== false && gravou
    if (!gravou) log('a lista de projetos não foi gravada no disco')
    registroSujo = true
    atualizarSituacoes()
    vigiar()
    return gravou
  }

  function atualizarSituacoes(): void {
    for (const id of [...situacoes.keys()]) if (!projetos.some((p) => p.id === id)) situacoes.delete(id)
    for (const id of [...enderecos.keys()]) if (!projetos.some((p) => p.id === id)) enderecos.delete(id)
    for (const p of projetos) situacoes.set(p.id, situacaoDaPasta(p.caminho, sistema))
    logos = resolvedorDeLogo.logosDe(projetos)
  }

  /** O Orca só acrescenta à lista do app (Decisão 23); grava só quando mudou. */
  async function atualizarRepos(): Promise<void> {
    try {
      const { repos } = await orca<{ repos: RepoDoCli[] }>(['repo', 'list'])
      const nova = mesclarComOrca(projetos, repos ?? [], removidos, new Date(agora()).toISOString())
      if (JSON.stringify(nova) !== JSON.stringify(projetos)) gravarLista(nova)
      else vigiar()
    } catch (erro) {
      registrarFalha(erro)
    }
  }

  async function atualizarAgentes(): Promise<void> {
    try {
      const { agents, truncated } = await orca<{ agents: AgenteDoCli[]; truncated?: boolean }>(['agent', 'list'])
      agentes = semRepetidos(agents ?? [])
      listaCortada = truncated === true
      const voltou = !situacaoDoOrca.aberto
      falhasSeguidas = 0
      situacaoDoOrca = { aberto: true, versao: situacaoDoOrca.versao, motivo: null }
      if (voltou) {
        await atualizarVersao()
        precisaTerminais = true
        // O Orca voltou: projetos registrados nele enquanto estava fechado entram já, sem esperar o ritmo de 60 s.
        await atualizarRepos()
      }
      if (paineisSemTerminal(agentes, terminais, paineisPedidos).length) precisaTerminais = true
    } catch (erro) {
      registrarFalha(erro)
    }
  }

  async function atualizarTerminais(): Promise<void> {
    try {
      const { terminals } = await orca<{ terminals: TerminalDoCli[] }>(['terminal', 'list'])
      terminais = terminals ?? []
      for (const painel of paineisSemTerminal(agentes, terminais, new Set())) paineisPedidos.add(painel)
      const tempo = agora()
      for (const [painel, conhecido] of conhecidos) if (tempo - conhecido.em > VALIDADE_DO_CONHECIDO_MS * 10) conhecidos.delete(painel)
    } catch (erro) {
      registrarFalha(erro)
    }
  }

  /** Terminal de cada dispatch de worker ainda não resolvido (pista 2 da Decisão 8). */
  async function resolverDispatches(tasks: TaskCartao[]): Promise<boolean> {
    const tempo = agora()
    const faltam = new Set<string>()
    for (const t of tasks) {
      if (t.estado === 'concluida' || t.estado === 'cancelada') continue
      for (const w of t.workers) {
        if (!w.dispatch || !/^[A-Za-z0-9_:-]{4,80}$/.test(w.dispatch)) continue
        const cache = dispatches.get(w.dispatch)
        const desistiu = cache && cache.terminal === null && cache.tentativas >= TENTATIVAS_DE_DISPATCH
        if (!cache || (!w.sessao && !desistiu && tempo - cache.em > REVALIDAR_DISPATCH_MS)) faltam.add(w.dispatch)
      }
    }
    let mudou = false
    for (const dispatch of [...faltam].slice(0, DISPATCHES_POR_CICLO)) {
      try {
        const r = await orca<{ terminal?: string }>(['orchestration', 'worker-show', '--dispatch', dispatch])
        const terminal = typeof r.terminal === 'string' ? r.terminal : null
        const anterior = dispatches.get(dispatch)
        mudou ||= anterior?.terminal !== terminal
        dispatches.set(dispatch, { terminal, em: tempo, tentativas: (anterior?.tentativas ?? 0) + 1 })
      } catch (erro) {
        if (orcaIndisponivel(erro)) return mudou
        dispatches.set(dispatch, { terminal: null, em: tempo, tentativas: (dispatches.get(dispatch)?.tentativas ?? 0) + 1 })
      }
    }
    return mudou
  }

  /**
   * Lê a tela de quem entrou num pedido. A da conversa aberta é relida a cada 3 s: se um pedido novo abriu
   * sem a sessão sair de `waiting`, o cartão não fica mostrando o anterior.
   */
  async function lerPedidosNovos(sessoes: Sessao[]): Promise<boolean> {
    let leu = false
    const tempo = agora()
    for (const s of sessoes) {
      if (!precisaDoMarcus(s.estado) || !s.terminal) continue
      const lido = pedidos.get(s.id)
      const reler = s.id === conversaAberta && deps.janelaVisivel() && lido && tempo - lido.lidoEm > RELEITURA_DO_PEDIDO_MS
      if (lido && !reler) continue
      try {
        const novo = await lerTela(orca, s.terminal)
        leu ||= !lido || novo.assinatura !== lido.assinatura
        pedidos.set(s.id, novo)
      } catch (erro) {
        pedidos.set(s.id, pedidoIlegivel((erro as Error).message, tempo))
        leu = true
      }
    }
    return leu
  }

  // ---- registro dos projetos ----

  /** Marca o que reler de um projeto no próximo ciclo (ou no próximo retrato, que relê antes de montar). */
  function marcar(projetoId: string, o: { tudo?: boolean; task?: string; conversas?: boolean }): void {
    const s = sujos.get(projetoId) ?? { tudo: false, tasks: new Set<string>(), conversas: false }
    if (o.tudo) s.tudo = true
    if (o.task) s.tasks.add(o.task)
    if (o.conversas) s.conversas = true
    sujos.set(projetoId, s)
  }

  /** Uma task de um projeto pelo caminho (os terminais do app gravam pelo caminho). Caminho fora da lista: nada a reler. */
  function marcarTask(projetoCaminho: string, task: string): void {
    const caminho = normalizarCaminho(projetoCaminho)
    for (const p of projetos) if (normalizarCaminho(p.caminho) === caminho) marcar(p.id, { task })
  }

  /**
   * Relê o que foi marcado: tudo com `registroSujo`, senão só o marcado em cada projeto. Diz se a leitura mudou de
   * fato. Pasta do projeto que sumiu (renomeada, disco desligado): as tasks já lidas ficam como estavam (S1).
   */
  function lerRegistro(): boolean {
    if (!registroSujo && !sujos.size) return false
    const todos = registroSujo
    const anteriores = new Map(leituras.map((l) => [l.projeto.id, l]))
    let mudou = todos
    leituras = projetos.map((p) => {
      const anterior = anteriores.get(p.id)
      const s = sujos.get(p.id)
      if (anterior && !todos && !s) return anterior.projeto === p ? anterior : { ...anterior, projeto: p }
      if (anterior && !sistema.ehPasta(p.caminho)) return { ...anterior, projeto: p }
      if (todos || !anterior || !s || s.tudo) {
        mudou = true
        return medir('lerProjeto', () => emCurso(`lerProjeto ${p.nome}`, () => lerProjeto(p)))
      }
      const r = medir('lerProjeto', () => emCurso(`relerProjeto ${p.nome}`, () => relerProjeto(p, anterior, { tasks: s.tasks, conversas: s.conversas })))
      mudou ||= r.mudou
      return r.leitura
    })
    registroSujo = false
    sujos.clear()
    return mudou
  }

  /**
   * Varredura de segurança (evento que o vigia perdeu, a fase do SDD fora da pasta vigiada, pasta `.claude/orq` sem
   * vigia): todo o registro relido a cada `ritmo('varredura')`, como antes, mas em fatias a cada ciclo, na proporção do
   * tempo que passou. Nenhum ciclo segura o main pela releitura inteira (360 a 665 ms antes). Um salto do relógio do
   * tamanho do ritmo (o PC voltou da suspensão, o main ficou preso) relê tudo de uma vez.
   */
  function varrer(tempo: number): void {
    const periodo = ritmo('varredura')
    const passou = varridoEm === null ? 0 : Math.max(0, tempo - varridoEm)
    varridoEm = tempo
    if (passou >= periodo) {
      registroSujo = true
      filaDaVarredura = []
      creditoDaVarredura = 0
      return
    }
    const total = leituras.reduce((n, l) => n + (l.pastas?.length ?? 0) + 1, 0)
    if (!total) return
    creditoDaVarredura = Math.min(total, creditoDaVarredura + (total * passou) / periodo)
    while (creditoDaVarredura >= 1) {
      // Uma volta nova parte da leitura de agora: as tasks que apareceram entram, as apagadas saem.
      if (!filaDaVarredura.length) filaDaVarredura = leituras.flatMap((l) => [{ projetoId: l.projeto.id, pasta: null }, ...(l.pastas ?? []).map((pasta) => ({ projetoId: l.projeto.id, pasta }))])
      const item = filaDaVarredura.shift()
      if (!item) break
      creditoDaVarredura -= 1
      // A vez do projeto relê as conversas e a lista das pastas das tasks: é aí que entra (ou sai) a task que o vigia perdeu.
      marcar(item.projetoId, item.pasta === null ? { conversas: true } : { task: item.pasta })
    }
  }

  function vigiar(): void {
    const pastas = new Set(projetos.map((p) => pastaOrq(p.caminho)).filter((pasta) => existsSync(pasta)))
    for (const [pasta, vigia] of vigias) {
      if (pastas.has(pasta)) continue
      vigia.close()
      vigias.delete(pasta)
    }
    for (const pasta of pastas) {
      if (vigias.has(pasta)) continue
      try {
        // Só o que `lerProjeto` lê faz reler (S1 do mapa dos travamentos): o kanban (Decisão 124) e os artefatos dos
        // workers dentro das tasks (logs, imagens, benches, `historico/**/.git`) não.
        const vigia = watch(pasta, { recursive: true }, (evento, nome) => {
          const alvo = alvoDoVigia(evento, nome)
          if (alvo.tipo === 'nada') return
          for (const p of projetos) {
            if (pastaOrq(p.caminho) !== pasta) continue
            marcar(p.id, alvo.tipo === 'task' ? { task: alvo.id } : alvo.tipo === 'conversas' ? { conversas: true } : { tudo: true })
          }
        })
        vigia.on('error', () => {
          vigia.close()
          vigias.delete(pasta)
        })
        vigias.set(pasta, vigia)
      } catch {
        // sem vigia nesta pasta: a revarredura a cada 10 s cobre
      }
    }
  }

  // ---- retrato ----

  /** Cada aviso ainda não entregue leva o motivo da espera (decisão respondida e aviso guardado), para o painel. */
  function comEsperas(tasks: TaskCartao[]): TaskCartao[] {
    return tasks.map((t) => {
      const espera = (id: string) => decisoes.esperaDe(t.projetoId, t.id, id)
      const pendentes = t.avisosPendentes ?? []
      const comAvisoPendente = t.decisoes.some((d) => d.resposta && !d.avisadaEm)
      if (!pendentes.length && !comAvisoPendente) return t
      return {
        ...t,
        decisoes: t.decisoes.map((d) => (d.resposta && !d.avisadaEm ? { ...d, esperaDoAviso: espera(d.id) } : d)),
        avisosPendentes: pendentes.map((a) => ({ ...a, espera: espera(a.id) }))
      }
    })
  }

  /**
   * Refaz o retrato e o emite. `doCiclo`: a mudança veio do ciclo (ganchos, Orca, registro, uso) e segue o ritmo da
   * emissão; sem ele, é uma ação do Marcus, que sai na hora.
   */
  function recalcular(doCiclo = false): void {
    medir('recalcular', refazerRetrato)
    emitir(doCiclo)
  }

  function emitir(doCiclo: boolean): void {
    emissaoPendente = true
    const ritmoDaEmissao = deps.emissao
    if (!ritmoDaEmissao) return enviarEstado()
    if (!deps.janelaVisivel()) return
    if (doCiclo && agora() - emitidoEm < ritmoDaEmissao.intervaloMs) return
    enviarEstado()
  }

  /**
   * Manda à tela o que mudou desde o último envio, parte por parte (S2 b). A comparação só é feita aqui, uma vez por
   * envio; só o relógio andando não manda nada.
   */
  function enviarEstado(): void {
    emissaoPendente = false
    medir('emitirEstado', () => {
      const saida = partes.mudanca(estadoAtual)
      if (saida) mandar(saida)
    })
  }

  function mandar(saida: { mudanca: MudancaDoEstado; bytes: number }): void {
    emitidoEm = agora()
    deps.desempenho?.estadoEmitido(saida.bytes)
    deps.emitirEstado(estadoAtual, saida.mudanca)
  }

  function refazerRetrato(): void {
    const tempo = agora()
    lerRegistro()
    const doOrca = juntarSessoes(agentes, terminais, projetos, conhecidos, sessoesPorId, tempo).filter(semAsTrazidas)
    const base = [...doOrca, ...(deps.app?.()?.sessoes() ?? [])]
    appSujo = false
    for (const id of [...pedidos.keys()]) {
      const s = base.find((x) => x.id === id)
      if (!s || !precisaDoMarcus(s.estado)) pedidos.delete(id)
    }
    const comPedido = base.map((s) => (precisaDoMarcus(s.estado) ? { ...s, pedido: pedidos.get(s.id) ?? null } : s))
    const montagem = montarTasks(leituras, comPedido, (d) => dispatches.get(d)?.terminal ?? null)
    const { conversas, vinculos, orquestradores } = montagem
    const tasks = comEsperas(montagem.tasks)
    gravarPistas(orquestradores)

    const vivas = comPedido.map((s) => ({ ...s, vinculo: vinculos.get(s.id) ?? null }))
    const ids = new Set(vivas.map((s) => s.id))
    for (const id of [...fechadas.keys()]) if (ids.has(id)) fechadas.delete(id)
    // Só conta como fechada a sessão do Orca que sumiu com o Orca respondendo e a lista inteira; se o Orca caiu,
    // nada fecha. As sessões do app não dependem do Orca: comparam sempre, desde o segundo retrato.
    const orcaComparavel = situacaoDoOrca.aberto && !semBase
    if (situacaoDoOrca.aberto) semBase = false
    const doApp = (s: Sessao) => s.origem === 'app'
    const comparar = retrato ? { sessoes: orcaComparavel ? retrato.sessoes : retrato.sessoes.filter(doApp), tasks: retrato.tasks } : null
    const trazidasIds = new Set(trazidas.map((t) => t.orcaSessionId))
    for (const id of trazidasIds) fechadas.delete(id)
    if (comparar && orcaComparavel && !listaCortada) {
      for (const anterior of comparar.sessoes) {
        // A sessão que veio para o app sai da lista do Orca sem virar "fechada": ela aparece uma vez, do app (M9).
        if (ids.has(anterior.id) || anterior.fechada || doApp(anterior) || trazidasIds.has(anterior.id)) continue
        fechadas.set(anterior.id, { ...anterior, fechada: true, estado: 'done', terminal: null, aceitaEscrita: false, adormecida: false, pedido: null, marca: null, desde: tempo })
      }
      while (fechadas.size > LIMITE_DE_FECHADAS) fechadas.delete(fechadas.keys().next().value as string)
    }
    const comVinculo = [...vivas, ...fechadas.values()]
    // Decisões de um projeto lido pela primeira vez já existiam: entram como vistas, sem notificar.
    // Um projeto sem leitura válida ainda não conta como lido: a primeira leitura boa é a que semeia.
    const novos = new Set(leituras.filter((l) => !l.erro && !projetosLidos.has(l.projeto.id)).map((l) => l.projeto.id))
    for (const t of tasks) {
      if (!novos.has(t.projetoId)) continue
      for (const d of t.decisoes) if (!d.erro) decisoesVistas.add(chaveDaDecisao(t, d.id))
    }
    const avisos = avisosEntre(comparar, { sessoes: orcaComparavel ? comVinculo : comVinculo.filter(doApp), tasks }, decisoesVistas)
    for (const id of novos) projetosLidos.add(id)
    for (const t of tasks) for (const d of t.decisoes) if (!d.erro) decisoesVistas.add(chaveDaDecisao(t, d.id))
    for (const aviso of avisos) if (aviso.tipo === 'concluida' && aviso.sessao) concluidasNaoVistas.add(aviso.sessao)
    const sessoes = comBotaoDeTrazer(marcarSessoes(comVinculo, tasks, concluidasNaoVistas), tasks)
    retrato = { sessoes, tasks, conversas }
    sessoesPorId = new Map(sessoes.map((s) => [s.id, s]))

    const skill = estadoDaSkillSeguro()
    estadoAtual = {
      agora: tempo,
      terminaisDoApp: Boolean(deps.app?.()),
      ...(deps.opencodeInstalado ? { opencodeInstalado: deps.opencodeInstalado() } : {}),
      orca: situacaoDoOrca,
      skill: { estado: skill, aviso: skill === 'ok' ? null : AVISO_DA_SKILL[skill] },
      projetos: projetos.map(naTela),
      sessoes,
      tasks,
      conversas,
      estrategias: estadoAtual.estrategias,
      ...(deps.uso ? { uso: deps.uso.retrato() } : {}),
      ...(deps.servico ? { servico: deps.servico() } : {}),
      ...(deps.atualizacao ? { atualizacao: deps.atualizacao() } : {}),
      ...(deps.escritorio ? { escritorio: deps.escritorio() } : {}),
      ...(deps.tarefas ? { tarefas: deps.tarefas() } : {}),
      ...(deps.computer ? { computer: deps.computer() } : {})
    }
    if (!deps.janelaEmFoco()) for (const aviso of avisos) deps.notificar(aviso)
  }

  function naTela(p: ProjetoGuardado): ProjetoNaTela {
    const situacao = situacoes.get(p.id) ?? situacaoDaPasta(p.caminho, sistema)
    const logo = logoResolvido(p)
    return {
      id: p.id,
      nome: p.nome,
      caminho: p.caminho,
      origem: p.origem,
      pastaExiste: situacao.pastaExiste,
      git: situacao.git,
      skillsLiberadas: p.skillsLiberadas,
      logo: logo ? enderecoDe(p.id, logo.dados) : null,
      origemDoLogo: logo?.origem ?? null,
      logoEscolhido: Boolean(p.logo)
    }
  }

  function logoResolvido(p: ProjetoGuardado): LogoResolvido | null | undefined {
    return logos.has(p.id) ? logos.get(p.id) : resolvedorDeLogo.logoDe(p)
  }

  function enderecoDe(id: string, dados: string): string {
    const guardado = enderecos.get(id)
    if (guardado?.dados === dados) return guardado.endereco
    const endereco = enderecoDoLogo(id, dados)
    enderecos.set(id, { dados, endereco })
    return endereco
  }

  /**
   * Sessão do Orca que veio para o app sai da lista enquanto não tiver terminal vivo lá (Decisão 28). Se reaparecer
   * com terminal (o workspace foi acordado no Orca), volta como está: esconder um processo vivo seria pior.
   */
  function semAsTrazidas(s: Sessao): boolean {
    if (!trazidas.some((t) => t.orcaSessionId === s.id)) return true
    if (!s.terminal) return false
    if (!reapareceram.has(s.id)) {
      reapareceram.add(s.id)
      log(`a sessão ${s.id}, trazida para o app, reapareceu com terminal vivo no Orca; ela volta à lista`)
    }
    return true
  }

  /** Workers da task deste orquestrador que continuam em sessões do Orca abertas (P4). */
  function workersNoOrca(sessao: Sessao, tasks: TaskCartao[], porId: Map<string, Sessao>): number {
    const vinculo = sessao.vinculo
    if (vinculo?.papel !== 'orquestrador') return 0
    const chaves = new Set(vinculo.tasks.map((t) => `${vinculo.projetoId}/${t.id}`))
    const vistas = new Set<string>()
    for (const t of tasks) {
      if (!chaves.has(t.chave)) continue
      for (const w of t.workers) {
        const s = w.sessao ? porId.get(w.sessao) : undefined
        if (s && s.origem === 'orca' && !s.fechada) vistas.add(s.id)
      }
    }
    return vistas.size
  }

  function podeTrazerAgora(sessao: Sessao, tasks: TaskCartao[], porId: Map<string, Sessao>): PodeTrazer {
    return podeTrazer(sessao, {
      orcaAberto: situacaoDoOrca.aberto,
      projetoNaLista: projetos.some((p) => p.id === sessao.projetoId),
      workersNoOrca: workersNoOrca(sessao, tasks, porId)
    })
  }

  /** O botão "Trazer para o app" de cada sessão do Orca, pela mesma regra que o motor repete antes de agir. */
  function comBotaoDeTrazer(sessoes: Sessao[], tasks: TaskCartao[]): Sessao[] {
    const porId = new Map(sessoes.map((s) => [s.id, s]))
    return sessoes.map((s) => ({ ...s, trazer: s.origem === 'app' ? null : podeTrazerAgora(s, tasks, porId) }))
  }

  /** A pista do plugin: o `sessionId` gravado na conversa `orq` de que a sessão é orquestrador (Decisão 26). */
  function pistaDe(sessao: Sessao): string | null {
    const v = sessao.vinculo
    if (v?.papel !== 'orquestrador' || !v.conversa) return null
    return leituras.find((l) => l.projeto.id === v.projetoId)?.conversas.find((c) => c.id === v.conversa)?.sessionId ?? null
  }

  /** Sessão fresca do Orca que pode vir agora; senão, a recusa com o motivo. Não fecha nada. */
  async function exigirTrazivel(id: string): Promise<Sessao> {
    const sessao = await sessaoFresca(id)
    if (!sessao) throw new envio.Recusa('A sessão não está mais na lista do Orca.')
    const pode = sessao.trazer ?? podeTrazerAgora(sessao, retrato?.tasks ?? [], sessoesPorId)
    if (!pode.visivel || !pode.pode) throw new envio.Recusa(pode.motivo ?? 'esta sessão não pode vir para o app')
    return sessao
  }

  async function candidatasDe(sessao: Sessao) {
    const candidatas = await identificar(orca, sessao, pistaDe(sessao), { casa: deps.casaDoClaude })
    if (!candidatas.length) {
      const pasta = pastaDasTranscricoes(pastaDaSessao(sessao), deps.casaDoClaude)
      throw new envio.Recusa(`não achei a transcrição desta sessão do Claude Code em ${pasta}; ela continua no Orca`)
    }
    return candidatas
  }

  function estadoDaSkillSeguro() {
    try {
      return estadoDaSkill(origem)
    } catch {
      return 'ausente' as const
    }
  }

  /** Grava na conversa o id do Orca do orquestrador: a pista mais forte para as próximas leituras. */
  function gravarPistas(orquestradores: Map<string, string>): void {
    for (const leitura of leituras) {
      for (const c of leitura.conversas) {
        const id = orquestradores.get(`${leitura.projeto.id}/${c.id}`)
        // Nunca troca uma pista já gravada: a sessão de uma conversa não muda depois de ligada.
        if (!id || c.orcaSessionId) continue
        try {
          registrarConversa(leitura.projeto.caminho, c.id, { orcaSessionId: id })
          c.orcaSessionId = id
        } catch (erro) {
          log(`não gravou a pista da conversa ${c.id}: ${(erro as Error).message}`)
        }
      }
    }
  }

  function comTextoInteiro(conversa: Conversa): Conversa {
    const sessao = sessoesPorId.get(conversa.sessao)
    const caminho = sessao?.worktreeId.split('::')[1]
    if (!deps.completarConversa || sessao?.agente !== 'claude' || !caminho) return conversa
    try {
      return deps.completarConversa(conversa, caminho)
    } catch (erro) {
      log(`não completou a conversa ${conversa.sessao}: ${(erro as Error).message}`)
      return conversa
    }
  }

  /**
   * A conversa de uma sessão do app, da transcrição do Claude Code dela (lida incremental, só os bytes novos). Sem
   * transcrição (outro agente), vazia e com o motivo; a transcrição que ainda não existe é só uma conversa vazia.
   */
  function conversaDoApp(id: string): Conversa {
    const app = deps.app?.()
    const caminho = app?.transcricaoDe(id) ?? null
    if (!caminho) return { sessao: id, entradas: [], estado: null, lidaEm: agora(), erro: 'esta sessão não tem transcrição do Claude Code para o chat; use o terminal' }
    // A memória do que o app digitou separa aviso de mensagem do Marcus (linha de evento no chat).
    const origemDe = app?.origemDigitada ? (texto: string) => app.origemDigitada(id, texto) : undefined
    return { sessao: id, entradas: leitorDoChat.ler(caminho, origemDe).entradas, estado: null, lidaEm: agora(), erro: null }
  }

  async function atualizarConversa(): Promise<void> {
    const id = conversaAberta
    if (!id) return
    let conversa: Conversa
    try {
      conversa = sessoesPorId.get(id)?.origem === 'app' ? conversaDoApp(id) : comTextoInteiro(await lerConversa(orca, id, agora))
      conversasLidas.set(id, conversa)
    } catch (erro) {
      const anterior = conversasLidas.get(id)
      conversa = { ...(anterior ?? { sessao: id, entradas: [], estado: null, lidaEm: agora() }), erro: (erro as Error).message }
    }
    if (conversaAberta !== id) return
    const texto = JSON.stringify({ ...conversa, lidaEm: 0 })
    if (texto !== ultimaConversaEnviada) {
      ultimaConversaEnviada = texto
      deps.emitirConversa(conversa)
    }
  }

  // ---- ciclo ----

  async function tick(): Promise<void> {
    if (tickEmCurso) return
    tickEmCurso = true
    try {
      const tempo = agora()
      let mudou = false
      if (tempo >= proximos.repos) {
        emCurso('ciclo: situações', atualizarSituacoes)
        await emCurso('ciclo: repos', atualizarRepos)
        proximos.repos = tempo + ritmo('repos')
        mudou = true
      }
      if (tempo >= proximos.agentes) {
        const situacaoAntes = JSON.stringify(situacaoDoOrca)
        await emCurso('ciclo: agentes do Orca', atualizarAgentes)
        // P3: com o Orca fechado, cada `agent list` abre um processo que só confirma que ele segue fechado; o retrato
        // só é refeito quando a situação muda, e a próxima pergunta recua até 30 s.
        const fechado = !situacaoDoOrca.aberto
        const recuo = fechado ? Math.min(RECUO_MAXIMO_DO_ORCA_MS, ritmo('agentes') * 2 ** Math.max(0, falhasSeguidas - 1)) : ritmo('agentes')
        proximos.agentes = tempo + recuo
        if (!fechado || JSON.stringify(situacaoDoOrca) !== situacaoAntes) mudou = true
      }
      if (situacaoDoOrca.aberto && (precisaTerminais || tempo >= proximos.terminais)) {
        precisaTerminais = false
        await emCurso('ciclo: terminais do Orca', atualizarTerminais)
        proximos.terminais = tempo + ritmo('terminais')
        mudou = true
      }
      emCurso('ciclo: varrer', () => varrer(tempo))
      // O que o vigia, os terminais do app e a varredura marcaram: o retrato só é refeito se a leitura mudou de fato.
      const registroMudou = emCurso('ciclo: ler registro', lerRegistro)
      // Tracker de uso (Decisão 59): o serviço só trabalha no ritmo dele, e a leitura vai à thread.
      emCurso('ciclo: uso', () => deps.uso?.passo(deps.janelaVisivel()))
      if (deps.uso?.mudou()) appSujo = true
      const app = deps.app?.() ?? null
      if (app && (await emCurso('ciclo: aproximados', () => app.atualizarAproximados()))) appSujo = true
      // A frase do que cada worker está fazendo (S2): os ganchos que não mudam nada não refazem mais o retrato.
      if (emCurso('ciclo: fazendo agora', () => app?.atualizarFazendoAgora?.())) appSujo = true
      // Reserva do fim dos subagentes (M11): SubagentStop que não chegou fecha pelo .meta.json.
      if (emCurso('ciclo: subagentes', () => app?.atualizarSubagentes())) appSujo = true
      if (mudou || registroMudou || registroSujo || sujos.size || appSujo) emCurso('ciclo: recalcular', () => recalcular(true))
      if (retrato && situacaoDoOrca.aberto) {
        const sessoes = retrato.sessoes
        const tasks = retrato.tasks
        const leuPedidos = await emCurso('ciclo: pedidos novos', () => lerPedidosNovos(sessoes))
        const resolveu = await emCurso('ciclo: dispatches', () => resolverDispatches(tasks))
        if (leuPedidos || resolveu) recalcular(true)
      }
      // Avisos fixos não dependem do Orca: os orquestradores do app recebem com ele fechado. Decisões respondidas e os
      // avisos guardados na pasta da task (worker parou, interrompido, estratégia) saem pelo mesmo laço, do disco.
      const tasksDoRetrato = retrato?.tasks
      if (tasksDoRetrato) await emCurso('ciclo: decisões pendentes', () => decisoes.entregarPendentes(tasksDoRetrato))
      // Um aviso passou a esperar por outro motivo (ou saiu): o painel mostra já, sem esperar o próximo retrato.
      if (decisoes.esperasMudaram()) recalcular(true)
      // Troca de modo de gasto ainda não avisada (Decisão 81): só os orquestradores do app recebem.
      if (app && (await emCurso('ciclo: avisos de gasto', () => avisosDeGasto.entregarPendentes(pendentesDeGasto())))) {
        // O aviso entregue grava o `gastoAvisado` no arquivo da conversa.
        for (const p of projetos) marcar(p.id, { conversas: true })
        recalcular(true)
      }
      if (conversaAberta && deps.janelaVisivel() && tempo >= proximos.conversa) {
        await emCurso('ciclo: conversa aberta', atualizarConversa)
        proximos.conversa = tempo + ritmo('conversa')
      }
      // O que o ritmo da emissão segurou num ciclo anterior sai quando o intervalo passa (no máximo um ciclo depois).
      if (emissaoPendente) emCurso('ciclo: emitir', () => emitir(true))
    } catch (erro) {
      log(`ciclo: ${(erro as Error).stack ?? erro}`)
    } finally {
      tickEmCurso = false
    }
  }

  /** Pede o próximo ciclo já, para a tela refletir uma ação do Marcus sem esperar o ritmo. */
  function apressar(): void {
    proximos = { ...proximos, agentes: 0, conversa: 0 }
  }

  /** Lê a lista do Orca na hora, para decidir sobre o estado mais novo de uma sessão antes de escrever nela. */
  async function sessaoFresca(id: string): Promise<Sessao | null> {
    await atualizarAgentes()
    recalcular()
    return sessoesPorId.get(id) ?? null
  }

  async function exigirSessao(id: string): Promise<Sessao> {
    const sessao = await sessaoFresca(id)
    if (!sessao) throw new envio.Recusa('A sessão não está mais aberta no Orca.')
    return sessao
  }

  const decisoes = criarDecisoes({
    projeto: (id) => projetos.find((p) => p.id === id),
    ...(deps.criarTarefa ? { criarTarefa: deps.criarTarefa } : {}),
    orquestrador: async (projetoId, task) => {
      const id = retrato?.tasks.find((t) => t.projetoId === projetoId && t.id === task)?.orquestrador
      if (!id) return null
      // Sessão do app: o estado vem dos ganchos, já está no retrato; não há o que perguntar ao Orca.
      if (sessoesPorId.get(id)?.origem === 'app') {
        recalcular()
        return sessoesPorId.get(id) ?? null
      }
      return sessaoFresca(id)
    },
    avisar: (sessao, texto) => {
      const app = deps.app?.()
      if (sessao.origem === 'app') {
        if (!app) throw new envio.Recusa('o terminal do orquestrador não está no app')
        return app.digitarAviso(sessao.id, texto)
      }
      return envio.enviarAvisoFixo(orca, sessao, texto)
    },
    log,
    // Só quando o motivo muda (o laço não repete): estado e tela do orquestrador na hora, sem o rascunho do Marcus.
    diario: ({ tipo, projetoId, task, id, motivo, terminal }) => {
      const registrar = deps.diarioDosAvisos
      if (!registrar) return
      const sessao = terminal ? sessoesPorId.get(terminal) : undefined
      const base = { tipo, projetoId, task, aviso: id, terminal, motivo }
      const semTela = () => registrar({ ...base, estado: sessao?.estado ?? null, tela: null })
      const app = deps.app?.()
      if (tipo === 'entregue' || !terminal || sessao?.origem !== 'app' || !app) return semTela()
      void app.retratoParaODiario(terminal).then((r) => registrar({ ...base, ...r }), semTela)
    },
    // Orquestrador parado e o aviso preso na tela dele (diálogo do Claude Code, rascunho que não dá para guardar): o
    // Marcus precisa ver, com a janela em foco ou não. O clique abre o terminal do orquestrador.
    alertar: ({ projetoId, task, id, motivo, sessao }) => {
      const projeto = projetos.find((p) => p.id === projetoId)
      deps.notificar({
        chave: `aviso-preso/${projetoId}/${task}/${id}`,
        tipo: 'aviso-preso',
        titulo: `Aviso parado no orquestrador · ${projeto?.nome ?? 'projeto'}`,
        corpo: curto(`${id} da task ${task} não sai: ${motivo}`),
        sessao,
        task: `${projetoId}/${task}`
      })
    },
    agora
  })

  /** Ações do Marcus na fila da conversa (frente 5): leem e gravam o registro na hora, pelo registro.mjs. */
  const fila = criarFila({ projeto: (id) => projetos.find((p) => p.id === id), decisoes })

  /** Erro do registro vira recusa com a mensagem para a tela; o resto sobe como está. */
  async function naFila<T>(acao: () => T | Promise<T>): Promise<T> {
    try {
      return await acao()
    } catch (erro) {
      if (erro instanceof RecusaDaFila) throw new envio.Recusa(erro.message)
      throw erro
    } finally {
      registroSujo = true
      apressar()
    }
  }

  /** Conversas cujo `gasto` mudou e o orquestrador ainda não sabe (`gasto` diferente de `gastoAvisado`). */
  function pendentesDeGasto(): { projetoId: string; conversa: string }[] {
    return leituras.flatMap((l) => l.conversas.filter((c) => c.gasto && c.gasto !== (c.gastoAvisado ?? null)).map((c) => ({ projetoId: l.projeto.id, conversa: c.id })))
  }

  const avisosDeGasto = criarAvisosDeGasto({
    projeto: (id) => projetos.find((p) => p.id === id),
    orquestradorDaConversa: (projetoId, conversa) => {
      // A ligação vem do retrato; o estado (parado ou não), da sessão do app agora, que os ganchos atualizam.
      const ligada = retrato?.sessoes.find(
        (s) => s.origem === 'app' && !s.encerrada && s.vinculo?.papel === 'orquestrador' && s.vinculo.projetoId === projetoId && s.vinculo.conversa === conversa
      )
      const fresca = ligada ? deps.app?.()?.sessoes().find((s) => s.id === ligada.id) : undefined
      return fresca && !fresca.encerrada ? fresca : null
    },
    avisar: (sessao, texto) => exigirApp().digitarAviso(sessao.id, texto),
    agora
  })

  function exigirApp(): SessoesDoApp {
    const app = deps.app?.()
    if (!app) throw new envio.Recusa('os terminais do app não estão disponíveis')
    return app
  }

  function exigirSessaoDoApp(id: string): SessoesDoApp {
    if (sessoesPorId.get(id)?.origem !== 'app') throw new envio.Recusa('esta sessão não é um terminal do app')
    return exigirApp()
  }

  function projetoPorId(id: string): Projeto {
    const projeto = projetos.find((p) => p.id === id)
    if (!projeto) throw new envio.Recusa('Este projeto não está na lista do app. Adicione a pasta dele em Projetos.')
    return projeto
  }

  /** O caminho do projeto da lista, só com a pasta no disco: o kanban nunca cria a pasta de um projeto que sumiu. */
  function pastaDoKanban(projetoId: string): string {
    const projeto = projetoPorId(projetoId)
    if (!sistema.ehPasta(projeto.caminho)) throw new envio.Recusa(`a pasta deste projeto não foi encontrada (${projeto.caminho})`)
    return projeto.caminho
  }

  const recusaDaLista = (erro: unknown): ResultadoDeProjeto => {
    if (erro instanceof RecusaDeLista) return { ok: false, motivo: erro.message }
    throw erro
  }

  /** Grava o logo escolhido (ou o automático, com nulo) e devolve o projeto já com a imagem nova. */
  function gravarLogo(id: string, caminho: string | null): ResultadoDeProjeto {
    try {
      const gravou = gravarLista(definirLogo(projetos, id, caminho))
      recalcular()
      const projeto = projetos.find((p) => p.id === id)
      return { ok: true, motivo: null, projeto: projeto ? naTela(projeto) : undefined, aviso: gravou ? null : NAO_GRAVOU }
    } catch (erro) {
      return recusaDaLista(erro)
    }
  }

  return {
    iniciar(): void {
      if (relogio) return
      // Vigia já na abertura: com o Orca fechado, o `repo list` não responde e, sem isto, uma mudança do registro
      // (task criada, fila movida pelo script) só apareceria na revarredura de 10 s (SC2 da fila de tasks).
      vigiar()
      recalcular()
      relogio = setInterval(() => void tick(), TICK_MS)
      void tick()
    },
    parar(): void {
      if (relogio) clearInterval(relogio)
      relogio = null
      for (const vigia of vigias.values()) vigia.close()
      vigias.clear()
    },
    /** Um ciclo, esperado até o fim. O relógio do iniciar() chama o mesmo; os testes chamam direto. */
    ciclo: tick,
    estado: (): Estado => estadoAtual,
    /**
     * O estado inteiro para a tela que abre ou recarrega (`estado.obter`), com a versão: os envios seguintes saem
     * por partes a partir dele.
     */
    estadoParaATela(): EstadoNaTela {
      // O que o ritmo ou a janela escondida segurou sai antes da resposta: a tela que já estava em dia recebe a mudança
      // (outro chamador, como um script, não a deixa sem ela), e o inteiro é o estado nessa mesma versão.
      emissaoPendente = false
      return medir('emitirEstado', () => {
        const { naTela, pendente, bytes } = partes.inteiro(estadoAtual)
        if (pendente) mandar(pendente)
        deps.desempenho?.estadoEmitido(bytes)
        return naTela
      })
    },
    /**
     * Os eventos da task para o histórico do painel (S2 d): os da leitura em memória, que o vigia mantém em dia. Sem
     * disco: a versão é a mesma do `historico` do cartão no último retrato com essa leitura.
     */
    eventosDaTask: (projetoId: string, task: string): HistoricoDaTask | null => historicoDaTask(leituras, projetoId, task),
    /** O logo atual do projeto (data URL), para o protocolo `houdini-logo:`. Nulo: sem logo ou fora da lista. */
    logoDoProjeto(id: string): string | null {
      const p = projetos.find((x) => x.id === id)
      return p ? (logoResolvido(p)?.dados ?? null) : null
    },
    projetos: (): Projeto[] => projetos,
    sessao: (id: string): Sessao | null => sessoesPorId.get(id) ?? null,
    aoMudarVisibilidade(): void {
      proximos = { ...proximos, agentes: Math.min(proximos.agentes, agora() + ritmo('agentes')), conversa: 0 }
      // A janela voltou: o último estado, que ficou guardado enquanto ela estava escondida, sai já.
      if (emissaoPendente && deps.janelaVisivel()) enviarEstado()
    },

    async abrirConversa(id: string): Promise<Conversa> {
      // Sessão do app: o chat vem da transcrição do Claude Code dela, no mesmo ritmo e pelo mesmo canal da do Orca.
      conversaAberta = id
      ultimaConversaEnviada = ''
      if (concluidasNaoVistas.delete(id)) recalcular()
      await atualizarConversa()
      proximos.conversa = agora() + ritmo('conversa')
      return conversasLidas.get(id) ?? { sessao: id, entradas: [], estado: null, lidaEm: agora(), erro: 'Não foi possível ler a conversa.' }
    },
    fecharConversa(): void {
      conversaAberta = null
    },

    async enviar(id: string, texto: string, anexos: string[]): Promise<Recibo> {
      // Sessão do app: digitada no terminal dela, como o Marcus faria lá (o Orca não tem esta sessão).
      if (sessoesPorId.get(id)?.origem === 'app') {
        const recibo = await exigirSessaoDoApp(id).enviarMensagem(id, texto, anexos)
        apressar()
        return recibo
      }
      const sessao = await exigirSessao(id)
      const recibo = await envio.enviarMensagem(orca, sessao, texto, anexos)
      apressar()
      return recibo
    },

    async responderPedido(id: string, tecla: string, assinatura: string | null): Promise<RespostaDePedido> {
      const sessao = await exigirSessao(id)
      const resposta = await envio.responderPedido(orca, sessao, tecla, assinatura)
      if (resposta.pedido) pedidos.set(id, resposta.pedido)
      apressar()
      recalcular()
      return resposta
    },

    async lerPedido(id: string): Promise<PedidoDoAgente | null> {
      const sessao = await exigirSessao(id)
      if (!sessao.terminal) return null
      const pedido = await lerTela(orca, sessao.terminal)
      pedidos.set(id, pedido)
      recalcular()
      return pedido
    },

    async responderDecisao(alvo: AlvoDeDecisao, resposta: string, tarefa?: Record<string, unknown>): Promise<Entrega> {
      projetoPorId(alvo.projetoId)
      const entrega = await decisoes.responder(alvo, resposta, tarefa)
      registroSujo = true
      apressar()
      return entrega
    },

    async reavisarDecisao(alvo: AlvoDeDecisao): Promise<Entrega> {
      projetoPorId(alvo.projetoId)
      const entrega = await decisoes.reavisar(alvo)
      registroSujo = true
      return entrega
    },

    async trocarEstrategia(projetoId: string, task: string, nome: string): Promise<Entrega> {
      projetoPorId(projetoId)
      const entrega = await decisoes.trocarEstrategia(projetoId, task, nome)
      registroSujo = true
      apressar()
      return entrega
    },

    // ---- fila da conversa (frente 5): subir, descer, cancelar e "Seguir a fila", pelo painel ----

    moverNaFila(projetoId: string, task: string, direcao: 'subir' | 'descer'): Promise<Resultado> {
      projetoPorId(projetoId)
      return naFila(() => fila.mover(projetoId, task, direcao))
    },

    cancelarNaFila(projetoId: string, task: string): Promise<CancelamentoNaFila> {
      projetoPorId(projetoId)
      return naFila(() => fila.cancelar(projetoId, task))
    },

    seguirFila(projetoId: string, conversa: string): Promise<Entrega> {
      projetoPorId(projetoId)
      return naFila(() => fila.seguir(projetoId, conversa))
    },

    // ---- kanban do projeto (DESIGN_KANBAN_DE_PROJETOS, Decisão 119): fora do retrato, sem tocar no registro ----

    /** Lê o kanban da pasta do projeto. Pasta inexistente recusa com a frase da Nova conversa e não cria nada. */
    lerKanban(projetoId: string): LeituraDoKanban {
      return kanban.lerKanban(pastaDoKanban(projetoId))
    },

    /**
     * Aplica a operação sobre o que está no disco e grava. Não abre terminal, conversa, orquestrador nem worker, e não
     * marca o registro sujo: o kanban não entra no retrato (M6, S2).
     */
    mudarKanban(projetoId: string, operacao: OperacaoDoKanban): Kanban {
      return kanban.mudarKanban(pastaDoKanban(projetoId), operacao)
    },

    /**
     * Troca o modo de gasto da conversa no meio dela (U4, D-005): grava no `C-xxxxxx.json` e avisa o orquestrador com
     * a linha fixa só com ele parado; senão, o aviso fica na fila e o ciclo entrega. O processo vivo não muda (M19).
     */
    async trocarGasto(projetoId: string, conversa: string, gasto: unknown): Promise<Entrega> {
      projetoPorId(projetoId)
      const entrega = await avisosDeGasto.trocar(projetoId, conversa, gasto)
      registroSujo = true
      recalcular()
      return entrega
    },

    /**
     * `gasto`: o modo escolhido na janela (ausente = Padrão). Só vale nos terminais do app; pelo Orca a conversa abre
     * sem modo e nada é gravado (Decisão 82). `orquestradorOpencode`: o interruptor experimental (ensaio fechado), só
     * nos terminais do app; o modelo é conferido no catálogo do `opencode models` antes de gravar qualquer coisa.
     * `computerUse`: a chave "Computer use" da janela (C1), só nos terminais do app.
     */
    async novaConversa(
      projetoId: string,
      pedido: string,
      anexos: string[] = [],
      gasto: unknown = GASTO_INICIAL,
      opencode = false,
      orquestradorOpencode = false,
      computerUse = false
    ): Promise<{ conversa: string; sessao?: string }> {
      if (!ehGasto(gasto)) throw new envio.Recusa(MENSAGEM_DO_GASTO)
      const projeto = projetoPorId(projetoId)
      if (!sistema.ehPasta(projeto.caminho)) throw new envio.Recusa(`a pasta deste projeto não foi encontrada (${projeto.caminho})`)
      const skill = estadoDaSkillSeguro()
      if (skill !== 'ok') throw new envio.Recusa(AVISO_DA_SKILL[skill])
      // Com os terminais do app, a conversa nova abre sempre no app (Decisão 21), com ou sem o Orca.
      const app = deps.app?.()
      if (orquestradorOpencode && !app) throw new envio.Recusa('o orquestrador no OpenCode só abre nos terminais do app')
      if (computerUse && !app) throw new envio.Recusa('o computer use só abre nos terminais do app')
      if (app) {
        const orquestrador = orquestradorOpencode ? { modelo: await app.modeloDoOrquestradorNoOpencode() } : null
        const aberta = await app.novaConversa(projeto, pedido, anexos, gasto, opencode, orquestrador, computerUse)
        registroSujo = true
        recalcular()
        return aberta
      }
      if (!situacaoDoOrca.aberto) throw new envio.Recusa('O Orca não está aberto.')
      const aberta = await envio.novaConversa(orca, projeto, pedido, anexos)
      if (aberta.terminal && aberta.painel) conhecidos.set(aberta.painel, { handle: aberta.terminal, paneKey: aberta.painel, em: agora() })
      registroSujo = true
      precisaTerminais = true
      apressar()
      return { conversa: aberta.conversa }
    },

    async abrirNoOrca(id: string): Promise<{ ok: boolean; motivo: string | null }> {
      const sessao = sessoesPorId.get(id)
      if (!sessao) return { ok: false, motivo: 'A sessão não está mais na lista do Orca.' }
      try {
        if (sessao.terminal) await orca(['terminal', 'switch', '--terminal', sessao.terminal])
        else await orca(['worktree', 'activate', '--worktree', `id:${sessao.worktreeId}`])
        return { ok: true, motivo: null }
      } catch (erro) {
        return { ok: false, motivo: (erro as Error).message }
      }
    },

    // ---- lista de projetos (Decisões 23 a 25) ----

    /**
     * "Adicionar pasta": o seletor do Windows escolhe; a tela nunca manda um caminho (Decisão 24). Com o modo escritório
     * ligado e a pasta da pessoa no disco, o seletor abre nela (M3).
     */
    async adicionarProjeto(): Promise<ResultadoDeProjeto> {
      if (!deps.escolherPasta) return { ok: false, motivo: 'o seletor de pasta não está disponível' }
      const e = escritorioLigado()
      const daPessoa = e ? pastaDaPessoa(e) : null
      const inicial = daPessoa && discoDoEscritorio.existe(daPessoa) ? daPessoa : null
      const escolhida = inicial ? await deps.escolherPasta(inicial) : await deps.escolherPasta()
      if (!escolhida) return { ok: false, motivo: null }
      try {
        const r = adicionarPasta(projetos, removidos, escolhida, new Date(agora()).toISOString(), sistema)
        const gravou = gravarLista(r.lista, r.removidos)
        recalcular()
        return { ok: true, motivo: null, projeto: naTela(r.projeto), aviso: [r.aviso, gravou ? null : NAO_GRAVOU].filter(Boolean).join(' ') || null }
      } catch (erro) {
        return recusaDaLista(erro)
      }
    },

    // ---- modo escritório (U1): a pessoa, a pasta dela e "Novo projeto" ----

    /**
     * Primeiro uso (M1, M2, S1): confere o nome e a pasta base, pergunta "É sua?" quando a pasta da pessoa já existe,
     * cria as pastas que faltam e só então grava `pessoa` e `pastaBase` e adiciona a pasta à lista. Qualquer recusa
     * (modo desligado, nome, unidade, disco, lista) volta com o motivo e não grava a pessoa.
     */
    definirPessoa(nome: string, pastaBase: string, confirmado: boolean): ResultadoDaPessoa {
      if (!escritorioLigado() || !deps.guardaDoEscritorio) return { ok: false, motivo: 'o modo escritório está desligado' }
      const guarda = deps.guardaDoEscritorio
      const motivoDoNome = motivoParaRecusarNome(nome)
      if (motivoDoNome) return { ok: false, motivo: motivoDoNome }
      const base = pastaBaseLimpa(pastaBase)
      const motivoDaBase = motivoParaRecusarPastaBase(base)
      if (motivoDaBase) return { ok: false, motivo: motivoDaBase }
      const daPessoa = pastaDaPessoa({ ligado: true, pessoa: nome, pastaBase: base, pcPreparado: null }) as string
      // Antes de criar qualquer coisa: a pasta que já existe pode ser de outra pessoa com o mesmo nome (S1).
      if (!confirmado && discoDoEscritorio.existe(daPessoa)) return { ok: false, motivo: null, confirmar: 'pasta-existe' }
      let caminho: string
      try {
        caminho = criarPastaDaPessoa(base, nome, discoDoEscritorio).caminho
      } catch (erro) {
        if (erro instanceof RecusaDoEscritorio) return { ok: false, motivo: erro.message }
        throw erro
      }
      // A lista é conferida antes de gravar a pessoa: pasta que já está na lista segue sem erro.
      const naLista = projetos.some((p) => normalizarCaminho(p.caminho) === normalizarCaminho(caminho))
      let novaLista: ReturnType<typeof adicionarPasta> | null = null
      if (!naLista) {
        try {
          novaLista = adicionarPasta(projetos, removidos, caminho, new Date(agora()).toISOString(), sistema)
        } catch (erro) {
          if (erro instanceof RecusaDeLista) return { ok: false, motivo: erro.message }
          throw erro
        }
      }
      const gravouPessoa = guarda.salvarEscritorio({ pessoa: nome, pastaBase: base })
      const gravouLista = novaLista ? gravarLista(novaLista.lista, novaLista.removidos) : true
      if (!gravouPessoa) log('modo escritório: a pessoa não foi gravada no disco')
      recalcular()
      const aviso = [novaLista?.aviso ?? null, gravouPessoa && gravouLista ? null : NAO_GRAVOU].filter(Boolean).join(' ') || null
      return { ok: true, motivo: null, aviso }
    },

    /** "Novo projeto" (M4, M5): cria `<pasta da pessoa>\<nome>`, sem git, e adiciona à lista com o aviso de sem git. */
    novoProjeto(nome: string): ResultadoDeProjeto {
      const e = escritorioLigado()
      if (!e) return { ok: false, motivo: 'o modo escritório está desligado' }
      const daPessoa = pastaDaPessoa(e)
      if (!daPessoa) return { ok: false, motivo: 'responda primeiro o nome da pessoa deste PC' }
      let caminho: string
      try {
        caminho = criarPastaDeProjeto(daPessoa, nome, discoDoEscritorio)
      } catch (erro) {
        if (erro instanceof RecusaDoEscritorio) return { ok: false, motivo: erro.message }
        throw erro
      }
      try {
        const r = adicionarPasta(projetos, removidos, caminho, new Date(agora()).toISOString(), sistema)
        const gravou = gravarLista(r.lista, r.removidos)
        recalcular()
        return { ok: true, motivo: null, projeto: naTela(r.projeto), aviso: [r.aviso, gravou ? null : NAO_GRAVOU].filter(Boolean).join(' ') || null }
      } catch (erro) {
        return recusaDaLista(erro)
      }
    },

    /**
     * Tira da lista sem apagar nada no disco nem no Orca (P6). Terminal do app vivo no projeto recusa; tasks não
     * concluídas pedem a confirmação do Marcus, e depois saem do Quadro (o motor só lê os projetos da lista).
     */
    removerProjeto(id: string, confirmado: boolean): ResultadoDeProjeto {
      if (!projetos.some((p) => p.id === id)) return { ok: false, motivo: 'este projeto não está na lista' }
      const vivos = (deps.app?.()?.sessoes() ?? []).filter((s) => s.projetoId === id && !s.encerrada)
      if (vivos.length) return { ok: false, motivo: 'feche os terminais deste projeto antes de removê-lo' }
      registroSujo = true
      recalcular()
      const abertas = (retrato?.tasks ?? []).filter((t) => t.projetoId === id && t.estado !== 'concluida' && t.estado !== 'cancelada').length
      if (abertas && !confirmado) return { ok: false, motivo: null, confirmar: { tasks: abertas } }
      try {
        const r = tirarDaLista(projetos, removidos, id)
        const gravou = gravarLista(r.lista, r.removidos)
        recalcular()
        return { ok: true, motivo: null, aviso: gravou ? null : NAO_GRAVOU }
      } catch (erro) {
        return recusaDaLista(erro)
      }
    },

    /** Nome dado pelo Marcus (C1). O Orca não o troca depois. */
    renomearProjeto(id: string, nome: string): ResultadoDeProjeto {
      try {
        const gravou = gravarLista(renomearNaLista(projetos, id, nome))
        recalcular()
        const projeto = projetos.find((p) => p.id === id)
        return { ok: true, motivo: null, projeto: projeto ? naTela(projeto) : undefined, aviso: gravou ? null : NAO_GRAVOU }
      } catch (erro) {
        return recusaDaLista(erro)
      }
    },

    /**
     * Skill liberada ou escondida nas sessões do app deste projeto (P-4, D-002). Gravada na hora; vale para as sessões
     * abertas ou retomadas depois, porque o Claude Code lê o --settings só ao abrir.
     */
    liberarSkill(id: string, skill: string, liberada: boolean): ResultadoDeProjeto {
      try {
        const gravou = gravarLista(liberarNaLista(projetos, id, skill, liberada))
        recalcular()
        const projeto = projetos.find((p) => p.id === id)
        return { ok: true, motivo: null, projeto: projeto ? naTela(projeto) : undefined, aviso: gravou ? null : NAO_GRAVOU }
      } catch (erro) {
        return recusaDaLista(erro)
      }
    },

    /**
     * "Escolher imagem": o seletor do Windows escolhe, aberto na pasta do projeto; a tela nunca manda um caminho.
     * A imagem precisa existir, ter um dos formatos aceitos e caber no teto; gravada, vale já no próximo retrato.
     */
    async escolherLogo(id: string): Promise<ResultadoDeProjeto> {
      const projeto = projetos.find((p) => p.id === id)
      if (!projeto) return { ok: false, motivo: 'este projeto não está na lista' }
      if (!deps.escolherImagem) return { ok: false, motivo: 'o seletor de imagem não está disponível' }
      const escolhida = await deps.escolherImagem(projeto.caminho)
      if (!escolhida) return { ok: false, motivo: null }
      const motivo = motivoParaRecusarLogo(escolhida, deps.discoDoLogo)
      if (motivo) return { ok: false, motivo }
      return gravarLogo(id, escolhida)
    },

    /** "Voltar ao automático": esquece a imagem escolhida; o logo volta a ser o do repositório, ou as iniciais. */
    logoAutomatico(id: string): ResultadoDeProjeto {
      return gravarLogo(id, null)
    },

    // ---- trazer para o app (Decisões 26 a 31) ----

    /** Antes da confirmação: confere se pode e acha a transcrição. Não fecha nada. */
    async prepararTrazer(id: string): Promise<PreparoDoTrazer> {
      const sessao = await exigirTrazivel(id)
      const candidatas = await candidatasDe(sessao)
      return { pasta: resolve(pastaDaSessao(sessao)), candidatas, avisos: sessao.trazer?.avisos ?? [] }
    },

    /**
     * Depois da confirmação. A ordem garante um processo só na sessão do Claude Code (M6): tudo que pode recusar vem
     * antes do único passo irreversível (fechar no Orca), e o terminal do app só abre com o fechamento confirmado.
     */
    async trazer(id: string, claudeSessionId: string): Promise<{ sessao: string }> {
      if (emTrazer.has(id)) throw new envio.Recusa('esta sessão já está sendo trazida')
      emTrazer.add(id)
      try {
        const app = exigirApp()
        // 1. Lista do Orca relida agora, e as regras de novo.
        const sessao = await exigirTrazivel(id)
        // 2. A lista do Orca atrasa: a tela do terminal diz se ela começou a trabalhar ou abriu um pedido (AT-S14).
        if (sessao.terminal) {
          let linhas: string[]
          try {
            linhas = (await lerTela(orca, sessao.terminal)).linhas
          } catch (erro) {
            throw new envio.Recusa(`não consegui ler a tela da sessão no Orca (${(erro as Error).message}); nada foi fechado`)
          }
          if (trabalhandoNaTela(linhas)) throw new envio.Recusa(MOTIVOS.trabalhando)
          if (menuAberto(linhas)) throw new envio.Recusa(MOTIVOS.pedido)
        }
        // 3. A transcrição escolhida ainda é desta sessão.
        const candidatas = await candidatasDe(sessao)
        if (!candidatas.some((c) => c.claudeSessionId === claudeSessionId)) {
          throw new envio.Recusa('a transcrição escolhida não é mais a desta sessão; abra o "Trazer para o app" de novo')
        }
        // 4. Ninguém no app com esta conversa, e o claude.exe existe: senão o Orca fecharia para nada abrir.
        if (app.vivoComSessao(claudeSessionId)) throw new envio.Recusa('esta conversa já está aberta no app')
        if (!app.claudeDisponivel()) throw new envio.Recusa(mensagemDeAgenteAusente('claude', 'nada foi fechado'))
        const projeto = projetoPorId(sessao.projetoId ?? '')
        // 5 e 6. Fecha no Orca e espera a confirmação. Adormecida não tem terminal: não há o que fechar.
        if (sessao.terminal) {
          const { terminais: depois } = await fecharNoOrca(orca, sessao.terminal, sessao.id, deps.relogioDoFechamento)
          terminais = depois as TerminalDoCli[]
          if (sessao.painel) conhecidos.delete(sessao.painel)
        }
        // 7. Só agora o terminal do app, retomando a mesma conversa.
        const v = sessao.vinculo
        const conversa = v?.papel === 'orquestrador' && v.conversa ? v.conversa : null
        let terminal: string
        try {
          terminal = app.trazerDoOrca({ projeto, pasta: resolve(pastaDaSessao(sessao)), claudeSessionId, titulo: sessao.titulo, papel: conversa ? 'orquestrador' : 'conversa', conversa })
        } catch (erro) {
          const quem = sessao.terminal ? 'O Orca fechou a sessão, mas o terminal do app' : 'O terminal do app'
          throw new envio.Recusa(`${quem} não abriu: ${(erro as Error).message}`)
        }
        // 8. A trazida sai da lista do Orca (Decisão 28); a conversa do orquestrador passa a apontar para o app (Decisão 29).
        const trazida: Trazida = { orcaSessionId: id, claudeSessionId, terminalApp: terminal, em: new Date(agora()).toISOString() }
        trazidas = [...trazidas.filter((t) => t.orcaSessionId !== id), trazida].slice(-LIMITE_DE_TRAZIDAS)
        reapareceram.delete(id)
        if (deps.trazidasGuardadas?.gravar(trazidas) === false) log('a lista de sessões trazidas não foi gravada no disco')
        if (conversa) {
          try {
            registrarConversa(projeto.caminho, conversa, { claudeSessionId, terminalApp: terminal })
          } catch (erro) {
            log(`não gravou a conversa ${conversa} trazida: ${(erro as Error).message}`)
          }
        }
        fechadas.delete(id)
        pedidos.delete(id)
        if (conversaAberta === id) conversaAberta = null
        log(`sessão ${id} do Orca trazida para o terminal ${terminal} (Claude Code ${claudeSessionId})`)
        registroSujo = true
        recalcular()
        return { sessao: terminal }
      } finally {
        emTrazer.delete(id)
      }
    },

    // ---- terminais do app ----

    /** Algo mudou num terminal do app (gancho, saída do processo): o próximo ciclo refaz o retrato. */
    marcarApp(): void {
      appSujo = true
      deps.uso?.catalogoMudou()
    },

    /** O terminal é o orquestrador desta task? É o que autoriza os comandos de worker (Decisão 16). */
    vinculoDoTerminal(terminal: string, task: string): VinculoDoOrquestrador | null {
      const t = retrato?.tasks.find((x) => x.id === task && x.orquestrador === terminal)
      const sessao = sessoesPorId.get(terminal)
      const projeto = t ? projetos.find((p) => p.id === t.projetoId) : undefined
      if (!t || !projeto || sessao?.origem !== 'app') return null
      return {
        projetoId: t.projetoId,
        projetoCaminho: projeto.caminho,
        task,
        // Pendente na fila (M15): confirmada, mas ainda esperando a vez; abrir worker só depois de `task iniciar`.
        confirmada: t.estado === 'confirmada' && t.situacao !== 'pendente',
        concluida: t.estado === 'concluida' || t.estado === 'cancelada',
        pendente: t.situacao === 'pendente',
        pasta: sessao.worktreeId.split('::').slice(1).join('::'),
        // Modo OpenCode da conversa da task: o canal recusa worker de outro agente ou fora da tabela.
        opencode: t.opencode === true
      }
    },

    registrarEvento(projetoCaminho: string, task: string, evento: Record<string, string>): void {
      acrescentarEvento(pastaTask(projetoCaminho, task), evento)
      marcarTask(projetoCaminho, task)
    },

    /** Aviso ao orquestrador guardado na pasta da task (D-005); sai no ciclo em que ele estiver vivo e parado. */
    guardarAviso(projetoCaminho: string, task: string, aviso: AvisoNovo): void {
      criarAviso(projetoCaminho, task, aviso)
      marcarTask(projetoCaminho, task)
    },

    /** O orquestrador já leu o worker: o aviso pendente com esta chave fica entregue sem ser digitado (P-5). */
    descartarAviso(projetoCaminho: string, task: string, chave: string): void {
      if (descartarAvisoPendente(projetoCaminho, task, chave)) marcarTask(projetoCaminho, task)
    },

    /** Os terminais do app gravaram no arquivo de uma conversa (o id da sessão mudou, a chave do computer use): relê as conversas. */
    marcarRegistro(): void {
      for (const p of projetos) marcar(p.id, { conversas: true })
    },

    anexarTerminal: (id: string, cols: number, rows: number) => exigirSessaoDoApp(id).anexar(id, cols, rows),
    desanexarTerminal: (id: string) => deps.app?.()?.desanexar(id),
    escreverNoTerminal: (id: string, texto: string) => exigirSessaoDoApp(id).escrever(id, texto),
    redimensionarTerminal: (id: string, cols: number, rows: number) => exigirSessaoDoApp(id).redimensionar(id, cols, rows),
    async encerrarTerminal(id: string): Promise<{ ok: boolean; motivo: string | null }> {
      await exigirSessaoDoApp(id).encerrar(id)
      return { ok: true, motivo: null }
    },
    /** A chave "Computer use" do cabeçalho (Decisão 143): grava e nunca reabre o processo. */
    mudarComputerUse(id: string, ligado: boolean): { ok: boolean; motivo: string | null } {
      const r = exigirSessaoDoApp(id).mudarComputerUse(id, ligado)
      registroSujo = true
      recalcular()
      return r
    },
    /** Retomar do terminal: confere antes se a conversa roda em segundo plano no Claude Code (D-002). */
    async retomarSessao(id: string): Promise<{ ok: boolean; motivo: string | null }> {
      await exigirSessaoDoApp(id).retomarConferindo(id)
      recalcular()
      return { ok: true, motivo: null }
    },
    /** "Retomar o orquestrador" da task: o id gravado na conversa, seguindo o /bg, e parando a cópia de segundo plano. */
    async retomarOrquestrador(projetoId: string, task: string): Promise<{ sessao: string }> {
      const projeto = projetoPorId(projetoId)
      const t = retrato?.tasks.find((x) => x.projetoId === projetoId && x.id === task)
      const conversa = t?.conversa ? leituras.find((l) => l.projeto.id === projetoId)?.conversas.find((c) => c.id === t.conversa) : undefined
      // Orquestrador no OpenCode (ensaio): pelo terminal gravado na conversa; sem segundo plano a conferir.
      if (t?.orquestradorRetomavel && conversa?.orquestradorOpencode && conversa.terminalApp) {
        const sessao = exigirApp().retomarOrquestradorNoOpencode(projeto, conversa.id, conversa.terminalApp)
        registroSujo = true
        recalcular()
        return { sessao }
      }
      if (!t?.orquestradorRetomavel || !conversa?.claudeSessionId) throw new envio.Recusa('esta task não tem conversa do app para retomar')
      const sessao = await exigirApp().retomarConversaConferindo(projeto, conversa.id, conversa.claudeSessionId)
      registroSujo = true
      recalcular()
      return { sessao }
    },
    trabalhandoNoApp: (): number => deps.app?.()?.trabalhando() ?? 0,

    /** Botão de recarregar a cota no rodapé: passada local na hora e consulta do Fable dentro dos limites dele. */
    recarregarCota(): Promise<ResultadoDoRecarregar> {
      return deps.uso ? deps.uso.recarregar() : Promise.resolve({ fable: 'desligado' })
    },

    instalarSkill(): { ok: boolean; mensagem: string } {
      try {
        const mensagem = instalarSkill(origem)
        recalcular()
        return { ok: true, mensagem }
      } catch (erro) {
        return { ok: false, mensagem: (erro as Error).message }
      }
    }
  }
}

export type Motor = ReturnType<typeof criarMotor>
