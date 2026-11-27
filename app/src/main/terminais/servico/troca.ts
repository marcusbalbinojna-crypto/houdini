// "Trocar para o serviço novo" (U4, slice ATUALIZAR_SEM_FECHAR 4; D-009 a; D-020): um serviço de terminais por vez. O
// app adota o serviço vivo de qualquer geração (Decisão 90) e os terminais novos nascem nele; o serviço desta versão só
// sobe quando o anterior sai. Como o app fica sempre conectado, o anterior nunca sai sozinho (ele só sai sem cliente):
// esta troca é o caminho.
//
// - Manual (o Marcus escolhe quando): pergunta, marca os terminais do serviço anterior para voltar por --resume,
//   encerra todos, encerra o processo do serviço anterior e procura de novo: o serviço desta versão sobe e as sessões
//   marcadas voltam nele, paradas.
// - Automática: o serviço anterior (ou de outro protocolo) ficou sem nenhum terminal vivo. Nada se perde; não pergunta.
//   Uma tentativa por serviço (pid e subida) que de fato começou, para uma falha não virar laço.
//
// O portão (`aposentando`): do "Trocar agora" até o fim do `procurarDeNovo`, um terminal **novo** espera (o `spawn` do
// cliente o consulta antes de pedir a conexão) e abre no serviço desta versão, uma vez. A troca nunca espera o portão:
// o que ela faz (listar, encerrar) vai direto à conexão de agora. Qualquer erro ou queda no meio abre o portão e
// termina a troca, e o `procurarDeNovo` deixa o app num estado de onde abrir e retomar funcionam (revisão da U4,
// achados 1 a 3).
// Não importa o Electron (Decisão 101): a caixa, o cliente e o lançador chegam por `deps`.
import type { Resultado } from '@shared/protocolo'
import type { TerminalNoServico } from '../../../servico/protocolo'

export type TerminalDaTroca = { id: string; titulo: string; trabalhando: boolean }

/** Para onde as sessões voltam depois da troca: o serviço desta versão, ou dentro do app (preferência "app"). */
export type DestinoDaTroca = 'servico' | 'app'

export type DepsDaTroca = {
  /** O serviço com que o app fala: `ligado` (de outra geração: `anterior`) ou `outra-versao` (só o núcleo). */
  servico(): { situacao: string; anterior: boolean; pid: number | null; iniciadoEm: number | null }
  /** Na conexão de agora, sem esperar a troca. */
  listar(): Promise<TerminalNoServico[]>
  encerrarTodos(): Promise<number>
  /** Fecha a conexão com o serviço anterior: o app deixa de ser cliente dele. */
  soltar(): void
  /** Encerra o processo do serviço pelo PID, só se for o serviço desta pasta de dados (`encerrarAForca`). */
  encerrarProcesso(pid: number): Promise<boolean>
  pidVivo(pid: number): boolean
  /** O serviço encerrado à força não apaga o `vivo.json`: some aqui, só se ainda for o dele. */
  apagarVivo(pid: number): Promise<void>
  /** Procura o serviço de novo e refaz a conferência (sobe o desta versão; as sessões marcadas voltam por --resume). */
  procurarDeNovo(): Promise<void>
  /** As sessões: marcar os terminais do serviço para voltar e desfazer a marca se a troca não acontecer. */
  sessoes(): { prepararTroca(): string[]; desfazerTroca(): void } | null
  /** Título e se trabalha, de cada terminal vivo no serviço (os sem sessão no catálogo entram como "sem sessão"). */
  descrever(vivos: TerminalNoServico[]): TerminalDaTroca[]
  /** Onde as sessões voltam (a preferência "Terminais no serviço"). Sem esta função, no serviço. */
  destino?(): DestinoDaTroca
  /** Caixa nativa: o primeiro botão segue. */
  confirmar(p: PerguntaDaTroca): Promise<boolean>
  /** A troca começou (`trocando`) ou terminou: o estado do serviço na tela muda. */
  aoMudar(trocando: boolean, motivo: string | null): void
  log?(mensagem: string): void
  pausa?(ms: number): Promise<void>
}

/** Espera do serviço sair sozinho (60 s sem cliente, Decisão 90) quando o processo não pôde ser encerrado. */
export const ESPERA_DA_SAIDA_MS = 90_000
/** Tentativas de encerrar quando um terminal abriu no meio da troca. */
const RODADAS = 3

export type PerguntaDaTroca = { mensagem: string; detalhe: string; botoes: [string, string] }

/** O resultado da troca; `comecou`: passou da pergunta (ou, na automática, da conferência sem terminal vivo). */
export type ResultadoDaTroca = Resultado & { comecou: boolean }

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/** Onde as sessões voltam, no fim de uma frase. */
const ondeVoltam = (destino: DestinoDaTroca) =>
  destino === 'app' ? 'dentro do app (a preferência "Terminais no serviço" está desligada; o serviço desta versão sobe quando ela for ligada)' : 'no serviço desta versão'

/** A pergunta da troca manual. Na troca de um serviço de outro protocolo, o texto da D-009 (a). */
export function perguntaDaTroca(terminais: TerminalDaTroca[], outraVersao: boolean, destino: DestinoDaTroca = 'servico'): PerguntaDaTroca {
  const k = terminais.filter((t) => t.trabalhando).length
  const lista = terminais
    .slice(0, 12)
    .map((t) => `• ${t.titulo}${t.trabalhando ? ' (trabalhando)' : ''}`)
    .concat(terminais.length > 12 ? [`• e mais ${terminais.length - 12}`] : [])
    .join('\n')
  const novos = destino === 'app' ? 'Os terminais novos seguem abrindo dentro do app.' : 'Os terminais novos passam a abrir no serviço desta versão.'
  if (outraVersao) {
    return {
      mensagem: `Encerrar ${terminais.length === 1 ? 'o terminal' : `os ${terminais.length} terminais`} do serviço de terminais de outra versão?`,
      detalhe: `Eles seguem vivos lá, mas o app só consegue listá-los e encerrá-los: sem a tela, sem digitar e sem o canal do orq.mjs. Encerrados, voltam sozinhos por --resume, parados, ${ondeVoltam(destino)}. ${novos}\n${lista}`,
      botoes: ['Encerrar os terminais do serviço antigo', 'Deixar']
    }
  }
  return {
    mensagem: `Trocar para o serviço de terminais desta versão encerra ${plural(terminais.length, 'terminal', 'terminais')} do serviço anterior${k ? ` (${k} com agente trabalhando)` : ''}.`,
    detalhe: `Eles voltam sozinhos por --resume, parados, ${ondeVoltam(destino)}: o turno em andamento de cada um é interrompido, e o orquestrador recebe o aviso do worker interrompido. ${novos}\n${lista}`,
    botoes: ['Trocar agora', 'Agora não']
  }
}

const RECUSA = {
  nadaATrocar: 'o serviço de terminais já é o desta versão',
  emCurso: 'a troca de serviço já está em andamento',
  naoEncerrou: 'o serviço anterior não encerrou todos os terminais; os que seguem vivos continuam nele',
  /** Mesmo protocolo: o app segue falando com o anterior, e os encerrados voltam nele na hora. */
  naoSaiuMesmoProtocolo: 'o serviço anterior não saiu; os terminais dele foram encerrados e voltaram nele, por --resume',
  /** Outro protocolo: o app não abre terminal nele; os encerrados voltam quando ele sair. */
  naoSaiuOutraVersao: 'o serviço de outra versão não saiu; os terminais dele foram encerrados e voltam quando ele sair',
  semContato: 'o app perdeu o contato com o serviço anterior no meio da troca; os terminais que seguem vivos continuam nele'
} as const

const resultado = (r: Resultado, comecou: boolean): ResultadoDaTroca => ({ ...r, comecou })

export function criarTroca(deps: DepsDaTroca) {
  const log = deps.log ?? (() => undefined)
  const pausa = deps.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  /** Do "Trocar agora" até o fim do `procurarDeNovo`: os terminais novos esperam (não abrem no que vai sair). */
  let aposentando: Promise<void> | null = null
  let emCurso: Promise<ResultadoDaTroca> | null = null
  /** Serviços em que a troca automática já começou uma vez (pid:subida). */
  const tentadas = new Set<string>()
  let agendada: ReturnType<typeof setTimeout> | null = null

  /** Há o que trocar: um serviço anterior desta versão, ou um de outro protocolo. */
  function trocavel(): boolean {
    const s = deps.servico()
    return Boolean(s.pid) && ((s.situacao === 'ligado' && s.anterior) || s.situacao === 'outra-versao')
  }

  const chaveDe = (s: { pid: number | null; iniciadoEm: number | null }) => `${s.pid}:${s.iniciadoEm}`

  /** A troca, depois da pergunta (ou da conferência sem vivos): sempre abre o portão e procura de novo no fim. */
  async function aposentar(s: { pid: number; iniciadoEm: number | null }, outraVersao: boolean, vivos: number): Promise<Resultado> {
    let falha: string | null = null
    let abrirPortao: () => void = () => undefined
    aposentando = new Promise<void>((r) => (abrirPortao = r))
    deps.aoMudar(true, `trocando para o serviço de terminais desta versão: encerrando o ${outraVersao ? 'de outra versão' : 'anterior'}`)
    try {
      // Um terminal que abra no meio (pedido que já tinha passado do portão) também é marcado e encerrado.
      let restam: number | null = vivos
      for (let i = 0; i < RODADAS && restam !== null && restam > 0; i += 1) {
        if (!outraVersao) deps.sessoes()?.prepararTroca()
        try {
          log(`troca de serviço: ${await deps.encerrarTodos()} terminal(is) encerrado(s)`)
        } catch (erro) {
          log(`troca de serviço: encerrarTodos falhou (${(erro as Error).message})`)
        }
        try {
          restam = (await deps.listar()).filter((t) => t.vivo).length
        } catch (erro) {
          log(`troca de serviço: listar falhou (${(erro as Error).message})`)
          restam = null
        }
      }
      // Sem resposta do serviço anterior: se o processo dele se foi, os terminais foram junto (e já saíram com a marca
      // de volta); vivo e mudo, a troca para aqui.
      if (restam === null && deps.pidVivo(s.pid)) {
        falha = RECUSA.semContato
        deps.sessoes()?.desfazerTroca()
        return { ok: false, motivo: falha }
      }
      if (restam !== null && restam > 0) {
        falha = RECUSA.naoEncerrou
        deps.sessoes()?.desfazerTroca()
        return { ok: false, motivo: falha }
      }
      deps.soltar()
      if (deps.pidVivo(s.pid) && !(await deps.encerrarProcesso(s.pid))) log(`troca de serviço: não confirmei que o pid ${s.pid} é o serviço desta pasta de dados; esperando ele sair sozinho`)
      const fim = ESPERA_DA_SAIDA_MS / 500
      for (let i = 0; i < fim && deps.pidVivo(s.pid); i += 1) await pausa(500)
      if (deps.pidVivo(s.pid)) {
        falha = outraVersao ? RECUSA.naoSaiuOutraVersao : RECUSA.naoSaiuMesmoProtocolo
        return { ok: false, motivo: falha }
      }
      await deps.apagarVivo(s.pid)
      return { ok: true, motivo: null }
    } catch (erro) {
      falha = `a troca de serviço parou: ${(erro as Error).message}`
      deps.sessoes()?.desfazerTroca()
      return { ok: false, motivo: falha }
    } finally {
      deps.aoMudar(false, falha)
      // Saiu ou não, procura de novo antes de abrir o portão: o desta versão sobe (ou o anterior é adotado outra vez),
      // as marcadas voltam, e só então os terminais novos que esperavam abrem, uma vez, na conexão de agora.
      try {
        await deps.procurarDeNovo()
      } catch (erro) {
        log(`troca de serviço: procurar de novo falhou (${(erro as Error).message})`)
        deps.aoMudar(false, falha ?? `procurar o serviço de novo falhou: ${(erro as Error).message}`)
      }
      aposentando = null
      abrirPortao()
      log(`troca de serviço: ${falha ?? 'feita'}`)
    }
  }

  async function executar(automatica: boolean): Promise<ResultadoDaTroca> {
    const s = deps.servico()
    if (!trocavel() || s.pid === null) return resultado({ ok: false, motivo: RECUSA.nadaATrocar }, false)
    const outraVersao = s.situacao === 'outra-versao'
    const vivos = (await deps.listar()).filter((t) => t.vivo)
    if (automatica) {
      // Terminal vivo no serviço (um órfão, ou um que ainda está saindo): não troca agora; a próxima mudança confere de
      // novo. Só a troca que de fato começa conta como tentada (decisão 4 do slice).
      if (vivos.length) return resultado({ ok: false, motivo: null }, false)
    } else if (vivos.length && !(await deps.confirmar(perguntaDaTroca(deps.descrever(vivos), outraVersao, deps.destino?.() ?? 'servico')))) {
      return resultado({ ok: false, motivo: null }, false)
    }
    // A pergunta é assíncrona: o serviço pode ter mudado enquanto o Marcus decidia.
    const agora = deps.servico()
    if (agora.pid !== s.pid || agora.iniciadoEm !== s.iniciadoEm || !trocavel()) return resultado({ ok: false, motivo: RECUSA.nadaATrocar }, false)
    if (automatica) tentadas.add(chaveDe(s))
    log(`troca de serviço${automatica ? ' (automática: sem terminais)' : ''}: aposentando o serviço ${outraVersao ? 'de outra versão' : 'anterior'} (pid ${s.pid}), ${vivos.length} terminal(is) vivo(s)`)
    return resultado(await aposentar({ pid: s.pid, iniciadoEm: s.iniciadoEm }, outraVersao, vivos.length), true)
  }

  function trocar(opcoes: { automatica?: boolean } = {}): Promise<ResultadoDaTroca> {
    if (emCurso) return Promise.resolve(resultado({ ok: false, motivo: opcoes.automatica ? null : RECUSA.emCurso }, false))
    const p = executar(Boolean(opcoes.automatica)).catch((erro): ResultadoDaTroca => resultado({ ok: false, motivo: (erro as Error).message }, false))
    emCurso = p.finally(() => {
      emCurso = null
    })
    return emCurso
  }

  /** A troca automática cabe agora: serviço anterior (ou de outro protocolo) sem terminal deste app, ainda não tentada. */
  function cabeSozinha(semTerminaisNoApp: () => boolean): boolean {
    return !emCurso && trocavel() && semTerminaisNoApp() && !tentadas.has(chaveDe(deps.servico()))
  }

  return {
    trocar,
    cabeSozinha,
    /**
     * Confere se a troca automática cabe agora e, se cabe, a agenda para daqui a pouco, conferindo de novo antes (um
     * terminal pode estar abrindo). Barata: pode ser chamada a cada mudança das sessões.
     */
    avaliar(semTerminaisNoApp: () => boolean, esperaMs = 3_000): void {
      if (agendada || !cabeSozinha(semTerminaisNoApp)) return
      agendada = setTimeout(() => {
        agendada = null
        if (cabeSozinha(semTerminaisNoApp)) void trocar({ automatica: true })
      }, esperaMs)
    },
    /** Do "Trocar agora" ao fim do `procurarDeNovo`: o portão dos terminais novos (nulo fora disso). */
    aposentando: (): Promise<void> | null => aposentando,
    emCurso: (): boolean => emCurso !== null,
    /** Espera a troca em curso terminar (o "Sair" encerra o que restou depois dela, revisão final A4); sem troca, na hora. */
    fim: (): Promise<void> => (emCurso ? emCurso.then(() => undefined) : Promise.resolve()),
    fechar(): void {
      if (agendada) clearTimeout(agendada)
      agendada = null
    }
  }
}

export type Troca = ReturnType<typeof criarTroca>

/**
 * O portão que o `spawn` do cliente consulta (`antesDeAbrir`): espera enquanto houver uma troca aposentando o serviço
 * (uma troca pode começar logo depois de outra terminar).
 */
export async function esperarATroca(troca: Pick<Troca, 'aposentando'>): Promise<void> {
  for (let saindo = troca.aposentando(); saindo; saindo = troca.aposentando()) await saindo
}

/**
 * Ao abrir (revisão da U4, achado 5): com o serviço anterior ligado e sem terminal deste app nele, a troca automática
 * vem antes da retomada, e as sessões marcadas voltam uma vez, no serviço desta versão: a própria troca as retoma no
 * fim (procurarDeNovo). Sem troca (não cabe, ou não começou: havia terminal vivo listado), a retomada de sempre.
 * Nunca as duas.
 */
export async function retomarAoAbrir(d: { troca: Pick<Troca, 'cabeSozinha' | 'trocar'>; servicoLigado: boolean; semTerminaisNoApp(): boolean; retomar(): Promise<unknown> }): Promise<'pela-troca' | 'retomada'> {
  const r = d.servicoLigado && d.troca.cabeSozinha(d.semTerminaisNoApp) ? await d.troca.trocar({ automatica: true }) : null
  if (r?.comecou) return 'pela-troca'
  await d.retomar()
  return 'retomada'
}
