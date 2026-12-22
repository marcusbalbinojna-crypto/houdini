// "Trazer para o app" (Decisões 27 e 30): quem pode vir do Orca, e o fechamento no Orca confirmado antes de abrir
// qualquer coisa no app. Nunca dois processos na mesma sessão do Claude Code (M6).
import type { PodeTrazer, Sessao } from '@shared/protocolo'
import { Recusa } from '../recusa'
import { etiquetaDe } from '../registro/projetos'
import { type Cli, ErroDoOrca, orcaIndisponivel } from './cli'

export const LIMITE_DO_FECHAMENTO_MS = 15_000
const INTERVALO_DA_CONFIRMACAO_MS = 500

export const MOTIVOS = {
  codex: 'sessões do Codex continuam no Orca nesta etapa',
  outroAgente: 'só sessões do Claude Code vêm para o app nesta etapa',
  worker: 'workers terminam onde começaram',
  orcaFechado: 'o Orca precisa estar aberto para fechar a sessão lá',
  trabalhando: 'está trabalhando; traga quando ela parar',
  pedido: 'responda o pedido primeiro',
  semProjeto: 'adicione a pasta do projeto antes'
} as const

export const AVISO_ADORMECIDA = 'Esta sessão está adormecida no Orca. Se você acordar o workspace dela lá depois, a mesma conversa pode abrir duas vezes.'

export const avisoDeWorkers = (n: number): string =>
  `${n === 1 ? '1 worker continua' : `${n} workers continuam`} no Orca; o app não avisa o orquestrador quando ${n === 1 ? 'ele para' : 'eles param'}.`

export type ContextoDoTrazer = {
  orcaAberto: boolean
  /** O projeto da sessão está na lista do app. */
  projetoNaLista: boolean
  /** Workers da task do orquestrador que continuam em sessões do Orca não fechadas (P4). */
  workersNoOrca: number
}

const escondido = (motivo: string): PodeTrazer => ({ visivel: false, pode: false, motivo, avisos: [] })
const recusado = (motivo: string): PodeTrazer => ({ visivel: true, pode: false, motivo, avisos: [] })

/** Regras da Decisão 30. A tela mostra o resultado pelo Estado; o motor repete com a sessão fresca antes de agir. */
export function podeTrazer(sessao: Sessao, contexto: ContextoDoTrazer): PodeTrazer {
  if (sessao.origem === 'app') return escondido('esta sessão já é do app')
  if (sessao.agente !== 'claude') return escondido(sessao.agente === 'codex' ? MOTIVOS.codex : MOTIVOS.outroAgente)
  if (sessao.vinculo?.papel === 'worker' || etiquetaDe(sessao.titulo)) return escondido(MOTIVOS.worker)
  if (!contexto.orcaAberto || sessao.fechada) return recusado(MOTIVOS.orcaFechado)
  if (sessao.estado === 'working') return recusado(MOTIVOS.trabalhando)
  if (sessao.estado === 'waiting' || sessao.estado === 'blocked') return recusado(MOTIVOS.pedido)
  if (!contexto.projetoNaLista) return recusado(MOTIVOS.semProjeto)
  const avisos: string[] = []
  if (sessao.adormecida) avisos.push(AVISO_ADORMECIDA)
  if (sessao.vinculo?.papel === 'orquestrador' && contexto.workersNoOrca > 0) avisos.push(avisoDeWorkers(contexto.workersNoOrca))
  return { visivel: true, pode: true, motivo: null, avisos }
}

export type RelogioDoFechamento = { esperar(ms: number): Promise<void>; agora(): number }

const relogioReal: RelogioDoFechamento = { esperar: (ms) => new Promise((r) => setTimeout(r, ms)), agora: Date.now }

/** O Orca não conhece mais a sessão: conta como sem lugar nenhum. Indisponível não conta: tenta de novo. */
const semLugarPorErro = (erro: unknown): boolean => erro instanceof ErroDoOrca && !orcaIndisponivel(erro) && /not.?found|unknown|no.?such/i.test(`${erro.codigo} ${erro.message}`)

/**
 * Fecha o terminal no Orca e só volta quando o Orca confirma: o handle sumiu do `terminal list` e o `agent show`
 * não mostra a sessão em lugar nenhum. `ptyKilled` não confirma nada (veio falso com o processo morto, passo 0).
 * Sem `--tab`: com a aba dividida, fecharia os outros painéis. Lança `Recusa` sem abrir nada no app (AT-S16).
 */
export async function fecharNoOrca(orca: Cli, handle: string, orcaSessionId: string, relogio: RelogioDoFechamento = relogioReal): Promise<{ terminais: { handle: string }[] }> {
  try {
    await orca(['terminal', 'close', '--terminal', handle], LIMITE_DO_FECHAMENTO_MS)
  } catch (erro) {
    throw new Recusa(`o Orca não fechou o terminal (${(erro as Error).message}); a sessão continua no Orca e nada foi aberto no app`)
  }
  const limite = relogio.agora() + LIMITE_DO_FECHAMENTO_MS
  while (relogio.agora() < limite) {
    try {
      const { terminals } = await orca<{ terminals?: { handle: string }[] }>(['terminal', 'list'], 5_000)
      const lista = terminals ?? []
      if (!lista.some((t) => t.handle === handle)) {
        let lugares: unknown[] = []
        try {
          const { places } = await orca<{ places?: unknown[] }>(['agent', 'show', `orca_session_id:${orcaSessionId}`], 5_000)
          lugares = places ?? []
        } catch (erro) {
          if (!semLugarPorErro(erro)) throw erro
        }
        if (lugares.length === 0) return { terminais: lista }
      }
    } catch {
      // Orca lento ou indisponível nesta volta: tenta de novo até o limite
    }
    await relogio.esperar(INTERVALO_DA_CONFIRMACAO_MS)
  }
  throw new Recusa(`o Orca não confirmou o fechamento em ${LIMITE_DO_FECHAMENTO_MS / 1000} s; a sessão continua no Orca e nada foi aberto no app`)
}
