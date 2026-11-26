// "Trocar para o serviço novo" (U4, slice ATUALIZAR_SEM_FECHAR 4; D-009 a; D-020): um serviço de terminais por vez. O
// app adota o serviço vivo de qualquer geração (Decisão 90) e os terminais novos nascem nele; o serviço desta versão só
// sobe quando o anterior sai. Como o app fica sempre conectado, o anterior nunca sai sozinho (ele só sai sem cliente):
// esta troca é o caminho.
//
// - Manual (o Marcus escolhe quando): pergunta, marca os terminais do serviço anterior para voltar por --resume,
//   encerra todos, encerra o processo do serviço anterior e procura de novo: o serviço desta versão sobe e as sessões
//   marcadas voltam nele, paradas.
// - Automática: o serviço anterior (ou de outro protocolo) ficou sem nenhum terminal vivo. Nada se perde; não pergunta.
//   Uma tentativa por serviço (pid e subida), para uma falha não virar laço.
// Não importa o Electron (Decisão 101): a caixa, o cliente e o lançador chegam por `deps`.
import type { Resultado } from '@shared/protocolo'
import type { TerminalNoServico } from '../../../servico/protocolo'

export type TerminalDaTroca = { id: string; titulo: string; trabalhando: boolean }

export type DepsDaTroca = {
  /** O serviço com que o app fala: `ligado` (de outra geração: `anterior`) ou `outra-versao` (só o núcleo). */
  servico(): { situacao: string; anterior: boolean; pid: number | null; iniciadoEm: number | null }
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

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/** A pergunta da troca manual. Na troca de um serviço de outro protocolo, o texto da D-009 (a). */
export function perguntaDaTroca(terminais: TerminalDaTroca[], outraVersao: boolean): PerguntaDaTroca {
  const k = terminais.filter((t) => t.trabalhando).length
  const lista = terminais
    .slice(0, 12)
    .map((t) => `• ${t.titulo}${t.trabalhando ? ' (trabalhando)' : ''}`)
    .concat(terminais.length > 12 ? [`• e mais ${terminais.length - 12}`] : [])
    .join('\n')
  if (outraVersao) {
    return {
      mensagem: `Encerrar ${terminais.length === 1 ? 'o terminal' : `os ${terminais.length} terminais`} do serviço de terminais de outra versão?`,
      detalhe: `Eles seguem vivos lá, mas o app só consegue listá-los e encerrá-los: sem a tela, sem digitar e sem o canal do orq.mjs. Encerrados, voltam sozinhos por --resume, parados, e os terminais novos passam a abrir no serviço desta versão.\n${lista}`,
      botoes: ['Encerrar os terminais do serviço antigo', 'Deixar']
    }
  }
  return {
    mensagem: `Trocar para o serviço de terminais desta versão encerra ${plural(terminais.length, 'terminal', 'terminais')} do serviço anterior${k ? ` (${k} com agente trabalhando)` : ''}.`,
    detalhe: `Eles voltam sozinhos por --resume, parados, no serviço novo: o turno em andamento de cada um é interrompido, e o orquestrador recebe o aviso do worker interrompido. Depois da troca, os terminais novos abrem no serviço novo.\n${lista}`,
    botoes: ['Trocar agora', 'Agora não']
  }
}

const RECUSA = {
  nadaATrocar: 'o serviço de terminais já é o desta versão',
  emCurso: 'a troca de serviço já está em andamento',
  naoEncerrou: 'o serviço anterior não encerrou todos os terminais; os que seguem vivos continuam nele',
  naoSaiu: 'o serviço anterior não saiu; os terminais dele foram encerrados e voltam quando ele sair'
} as const

export function criarTroca(deps: DepsDaTroca) {
  const log = deps.log ?? (() => undefined)
  const pausa = deps.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  /** Da pergunta respondida até o serviço anterior sair: os terminais novos esperam (não abrem no que vai sair). */
  let aposentando: Promise<void> | null = null
  let emCurso: Promise<Resultado> | null = null
  /** Serviços em que a troca automática já foi tentada (pid:subida). */
  const tentadas = new Set<string>()
  let agendada: ReturnType<typeof setTimeout> | null = null

  /** Há o que trocar: um serviço anterior desta versão, ou um de outro protocolo. */
  function trocavel(): boolean {
    const s = deps.servico()
    return Boolean(s.pid) && ((s.situacao === 'ligado' && s.anterior) || s.situacao === 'outra-versao')
  }

  async function executar(automatica: boolean): Promise<Resultado> {
    const s = deps.servico()
    if (!trocavel() || s.pid === null) return { ok: false, motivo: RECUSA.nadaATrocar }
    const outraVersao = s.situacao === 'outra-versao'
    const chave = `${s.pid}:${s.iniciadoEm}`
    const vivos = (await deps.listar()).filter((t) => t.vivo)
    if (automatica) {
      // Terminal vivo no serviço (um órfão, ou um que ainda está saindo): não troca agora; a próxima mudança confere de
      // novo. Só a troca que de fato começou conta como tentada.
      if (vivos.length) return { ok: false, motivo: null }
      tentadas.add(chave)
    } else if (vivos.length && !(await deps.confirmar(perguntaDaTroca(deps.descrever(vivos), outraVersao)))) {
      return { ok: false, motivo: null }
    }
    // A pergunta é assíncrona: o serviço pode ter mudado enquanto o Marcus decidia.
    const agora = deps.servico()
    if (agora.pid !== s.pid || agora.iniciadoEm !== s.iniciadoEm || !trocavel()) return { ok: false, motivo: RECUSA.nadaATrocar }
    log(`troca de serviço${automatica ? ' (automática: sem terminais)' : ''}: aposentando o serviço ${outraVersao ? 'de outra versão' : 'anterior'} (pid ${s.pid}), ${vivos.length} terminal(is) vivo(s)`)
    deps.aoMudar(true, `trocando para o serviço de terminais desta versão: encerrando o ${outraVersao ? 'de outra versão' : 'anterior'}`)
    let falha: string | null = null
    let acabou: () => void = () => undefined
    aposentando = new Promise<void>((r) => (acabou = r))
    try {
      // Um terminal que abra no meio (pedido que já estava a caminho) também é marcado e encerrado.
      let restam = vivos.length
      for (let i = 0; i < RODADAS && restam > 0; i += 1) {
        if (!outraVersao) deps.sessoes()?.prepararTroca()
        try {
          log(`troca de serviço: ${await deps.encerrarTodos()} terminal(is) encerrado(s)`)
        } catch (erro) {
          log(`troca de serviço: encerrarTodos falhou (${(erro as Error).message})`)
        }
        restam = (await deps.listar().catch((): TerminalNoServico[] => [{ id: '?', pid: 0, vivo: true, cols: 0, rows: 0, abertoEm: 0, saiuEm: null, codigo: null }])).filter((t) => t.vivo).length
      }
      if (restam > 0) {
        falha = RECUSA.naoEncerrou
        deps.sessoes()?.desfazerTroca()
        return { ok: false, motivo: falha }
      }
      deps.soltar()
      if (!(await deps.encerrarProcesso(s.pid))) log(`troca de serviço: não confirmei que o pid ${s.pid} é o serviço desta pasta de dados; esperando ele sair sozinho`)
      const fim = ESPERA_DA_SAIDA_MS / 500
      for (let i = 0; i < fim && deps.pidVivo(s.pid); i += 1) await pausa(500)
      if (deps.pidVivo(s.pid)) {
        falha = RECUSA.naoSaiu
        return { ok: false, motivo: falha }
      }
      await deps.apagarVivo(s.pid)
      return { ok: true, motivo: null }
    } finally {
      aposentando = null
      acabou()
      deps.aoMudar(false, falha)
      // Saiu ou não, procura de novo: o desta versão sobe (ou o anterior é adotado outra vez) e as marcadas voltam.
      await deps.procurarDeNovo().catch((erro) => log(`troca de serviço: procurar de novo falhou (${(erro as Error).message})`))
      log(`troca de serviço: ${falha ?? 'feita'}`)
    }
  }

  function trocar(opcoes: { automatica?: boolean } = {}): Promise<Resultado> {
    if (emCurso) return opcoes.automatica ? Promise.resolve({ ok: false, motivo: null }) : Promise.resolve({ ok: false, motivo: RECUSA.emCurso })
    const p = executar(Boolean(opcoes.automatica)).catch((erro): Resultado => ({ ok: false, motivo: (erro as Error).message }))
    emCurso = p.finally(() => {
      emCurso = null
    })
    return emCurso
  }

  return {
    trocar,
    /**
     * Confere se a troca automática cabe agora (serviço anterior ou de outra versão sem terminal vivo deste app) e,
     * se cabe, a agenda para daqui a pouco, conferindo de novo antes (um terminal pode estar abrindo). Barata: pode ser
     * chamada a cada mudança das sessões.
     */
    avaliar(semTerminaisNoApp: () => boolean, esperaMs = 3_000): void {
      if (emCurso || agendada || !trocavel() || !semTerminaisNoApp()) return
      const s = deps.servico()
      if (tentadas.has(`${s.pid}:${s.iniciadoEm}`)) return
      agendada = setTimeout(() => {
        agendada = null
        if (!emCurso && trocavel() && semTerminaisNoApp()) void trocar({ automatica: true })
      }, esperaMs)
    },
    /** Enquanto o serviço anterior sai: quem precisa de um serviço espera por aqui (nulo fora disso). */
    aposentando: (): Promise<void> | null => aposentando,
    emCurso: (): boolean => emCurso !== null,
    fechar(): void {
      if (agendada) clearTimeout(agendada)
      agendada = null
    }
  }
}

export type Troca = ReturnType<typeof criarTroca>
