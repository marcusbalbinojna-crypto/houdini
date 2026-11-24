// Ligação sessão → worker → task (Decisão 51): de quem é cada transcrição. Cinco pistas, da mais forte para a mais
// fraca; uma sessão fica com a primeira pista que a liga e nunca entra em duas tasks. O serviço grava o resultado
// em `uso.json`, para uma task antiga não perder o consumo quando o catálogo (200 sessões) a esquecer.
import { basename, dirname, join } from 'node:path'
import type { RegistroDeSessao } from '../terminais/catalogo'
import { type Citacao, type MetaDoRollout, nomeDaPasta } from './arquivos'

export type Ligacao = {
  /** Sessão do Claude Code ou id do arquivo de sessão do Codex; `registro:T-…` quando nem isso se sabe. */
  sessao: string
  /** Transcrição principal ou arquivo de sessão do Codex. Nulo: não achado ("sem transcrição"). */
  arquivo: string | null
  projetoId: string
  conversa: string | null
  /** Worker: a task dele. Orquestrador: nula (cada resposta vai para a task em foco, Decisão 54). */
  task: string | null
  papel: 'orquestrador' | 'worker'
  /** Worker do app: o terminal (`T-…`, o `workerApp` do evento). Worker do Orca: `orca:<sessão>`. */
  worker: string | null
  origem: 'app' | 'orca'
  agente: 'claude' | 'codex'
}

export type EventoBruto = Record<string, unknown>

export type TaskDoTracker = { id: string; conversa: string | null; criadaEm: number; fimEm: number | null; eventos: EventoBruto[] }

export type ConversaDoTracker = { id: string; claudeSessionId: string | null; sessionId: string | null }

export type ProjetoDoTracker = { id: string; caminho: string; tasks: TaskDoTracker[]; conversas: ConversaDoTracker[] }

export type TranscricaoConhecida = { caminho: string; sessao: string; citacao: Citacao | null }

export type EntradaDasLigacoes = {
  projetos: ProjetoDoTracker[]
  catalogo: RegistroDeSessao[]
  /** Por projeto: transcrições principais das pastas dele (e das worktrees dentro dele), com o que o começo cita. */
  transcricoes: Map<string, TranscricaoConhecida[]>
  /** Arquivos de sessão do Codex candidatos, com o começo lido. */
  rollouts: { caminho: string; meta: MetaDoRollout | null }[]
  casa: string
}

const ID_DO_APP = /^T-[0-9a-f]{8}$/
const UM_DIA_MS = 24 * 60 * 60 * 1000
const CODEX_ANTES_MS = 10_000
const CODEX_DEPOIS_MS = 120_000

const texto = (v: unknown): string => (typeof v === 'string' ? v : '')
const quando = (v: unknown): number => Date.parse(texto(v)) || 0
const normalizar = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** Onde fica a transcrição de uma sessão do registro do app (a atual tem o caminho gravado; as anteriores, a mesma pasta). */
export function transcricaoDoRegistro(r: RegistroDeSessao, sessao: string, casa: string): string {
  if (r.transcricao) return basename(r.transcricao, '.jsonl') === sessao ? r.transcricao : join(dirname(r.transcricao), `${sessao}.jsonl`)
  return join(casa, '.claude', 'projects', nomeDaPasta(r.pasta), `${sessao}.jsonl`)
}

/** Workers do app em cada task, pelos eventos (como `workersDaTask`): `worker-movido` tira de uma e põe em outra. */
export function workersDoAppPorTask(tasks: TaskDoTracker[]): Map<string, string> {
  const dono = new Map<string, { task: string; em: number }>()
  for (const t of tasks) {
    const presentes = new Map<string, number>()
    for (const e of t.eventos) {
      const w = texto(e.workerApp)
      if (!ID_DO_APP.test(w)) continue
      if (e.tipo === 'worker-iniciado' || (e.tipo === 'worker-movido' && e.de)) presentes.set(w, quando(e.em))
      else if (e.tipo === 'worker-movido' && e.para) presentes.delete(w)
    }
    for (const [w, em] of presentes) {
      const atual = dono.get(w)
      if (!atual || em >= atual.em) dono.set(w, { task: t.id, em })
    }
  }
  return new Map([...dono].map(([w, d]) => [w, d.task]))
}

/**
 * O arquivo de sessão do Codex de um worker do app (Decisão 56): mesma pasta, aberto de 10 s antes a 2 min depois
 * do registro, e cujo primeiro pedido é o que o app mandou. Sem pedido legível no arquivo, vale pasta e hora
 * (plano B do passo 0). Mais de um: o mais próximo no tempo.
 */
export function ligarCodex(r: RegistroDeSessao, rollouts: { caminho: string; meta: MetaDoRollout | null }[]): { caminho: string; id: string } | null {
  const criadoEm = quando(r.criadaEm)
  const pasta = normalizar(r.pasta)
  const pedido = r.task ? `Você é um worker da task ${r.task} (` : null
  const candidatos = rollouts
    .filter(({ meta }) => {
      if (!meta || normalizar(meta.cwd) !== pasta) return false
      if (meta.criadaEm < criadoEm - CODEX_ANTES_MS || meta.criadaEm > criadoEm + CODEX_DEPOIS_MS) return false
      return !meta.pedido || !pedido || meta.pedido.startsWith(pedido)
    })
    .sort((a, b) => Math.abs((a.meta as MetaDoRollout).criadaEm - criadoEm) - Math.abs((b.meta as MetaDoRollout).criadaEm - criadoEm))
  const achado = candidatos[0]
  return achado ? { caminho: achado.caminho, id: (achado.meta as MetaDoRollout).id || basename(achado.caminho, '.jsonl') } : null
}

/** Fim da task para a pista 5: o evento de conclusão (ou o último, se concluída sem ele). Nulo: aberta. */
export function fimDaTask(estado: string, eventos: EventoBruto[]): number | null {
  if (estado !== 'concluida' && estado !== 'cancelada') return null
  const fim = [...eventos].reverse().find((e) => e.tipo === 'task-concluida')
  return quando((fim ?? eventos[eventos.length - 1])?.em) || null
}

export function montarLigacoes(entrada: EntradaDasLigacoes): Ligacao[] {
  const { projetos, catalogo, transcricoes, rollouts, casa } = entrada
  const ligacoes: Ligacao[] = []
  const usadas = new Set<string>()
  const ligar = (l: Ligacao): void => {
    if (usadas.has(l.sessao)) return
    usadas.add(l.sessao)
    ligacoes.push(l)
  }

  for (const projeto of projetos) {
    const conhecidas = transcricoes.get(projeto.id) ?? []
    const porSessao = new Map(conhecidas.map((t) => [t.sessao, t.caminho]))
    const doProjeto = catalogo.filter((r) => r.projetoId === projeto.id)
    const caminhoDe = (r: RegistroDeSessao | null, sessao: string): string =>
      porSessao.get(sessao) ?? (r ? transcricaoDoRegistro(r, sessao, casa) : join(casa, '.claude', 'projects', nomeDaPasta(projeto.caminho), `${sessao}.jsonl`))
    const sessoesDe = (r: RegistroDeSessao): string[] => [...r.sessoesAnteriores, ...(r.claudeSessionId ? [r.claudeSessionId] : [])]

    // Pista 1: orquestrador do app (a conversa com claudeSessionId e os registros dela, com as sessões de antes do /clear).
    for (const c of projeto.conversas) {
      if (!c.claudeSessionId) continue
      const registros = doProjeto.filter((r) => r.papel === 'orquestrador' && r.conversa === c.id)
      const sessoes = new Set<string>([c.claudeSessionId, ...registros.flatMap(sessoesDe)])
      for (const sessao of sessoes) {
        const r = registros.find((x) => sessoesDe(x).includes(sessao)) ?? null
        ligar({ sessao, arquivo: caminhoDe(r, sessao), projetoId: projeto.id, conversa: c.id, task: null, papel: 'orquestrador', worker: null, origem: 'app', agente: 'claude' })
      }
    }

    // Pistas 2 e 3: workers do app, pelo `workerApp` dos eventos e o registro do catálogo.
    for (const [workerApp, task] of workersDoAppPorTask(projeto.tasks)) {
      const r = catalogo.find((x) => x.id === workerApp) ?? null
      const base = { projetoId: projeto.id, conversa: null, task, papel: 'worker' as const, worker: workerApp, origem: 'app' as const }
      if (!r) {
        // Fora do catálogo e nunca visto: fica "sem transcrição" (o serviço mantém a ligação gravada, se já houve).
        ligar({ ...base, sessao: `registro:${workerApp}`, arquivo: null, agente: 'claude' })
        continue
      }
      if (r.agente === 'codex') {
        const achado = ligarCodex(r, rollouts)
        ligar({ ...base, sessao: achado ? `codex:${achado.id}` : `registro:${workerApp}`, arquivo: achado?.caminho ?? null, agente: 'codex' })
        continue
      }
      const sessoes = sessoesDe(r)
      if (!sessoes.length) ligar({ ...base, sessao: `registro:${workerApp}`, arquivo: null, agente: 'claude' })
      for (const sessao of sessoes) ligar({ ...base, sessao, arquivo: caminhoDe(r, sessao), agente: 'claude' })
    }
  }

  // Pistas 4 e 5 (Orca) só depois de todas as do app: uma sessão do app nunca vira "do Orca".
  for (const projeto of projetos) {
    const conhecidas = transcricoes.get(projeto.id) ?? []
    const livres = () => conhecidas.filter((t) => !usadas.has(t.sessao))

    // Pista 4: orquestrador do Orca, pelo id gravado na conversa ou pelo primeiro pedido que cita a conversa.
    for (const c of projeto.conversas) {
      if (c.claudeSessionId) continue
      const base = { projetoId: projeto.id, conversa: c.id, task: null, papel: 'orquestrador' as const, worker: null, origem: 'orca' as const, agente: 'claude' as const }
      const pelaId = c.sessionId ? conhecidas.find((t) => t.sessao === c.sessionId) : undefined
      if (pelaId) ligar({ ...base, sessao: pelaId.sessao, arquivo: pelaId.caminho })
      for (const t of livres()) {
        if (t.citacao?.conversas.includes(c.id) && !t.citacao.tasks.length) ligar({ ...base, sessao: t.sessao, arquivo: t.caminho })
      }
    }

    // Pista 5: worker do Orca (worker-iniciado sem workerApp), pelo primeiro pedido que cita a task, no período dela.
    for (const task of projeto.tasks) {
      const doOrca = task.eventos.some((e) => e.tipo === 'worker-iniciado' && !ID_DO_APP.test(texto(e.workerApp)))
      if (!doOrca) continue
      const ate = (task.fimEm ?? Number.POSITIVE_INFINITY) + UM_DIA_MS
      for (const t of livres()) {
        const cit = t.citacao
        if (!cit || cit.tasks[0] !== task.id) continue
        if (cit.criadaEm < task.criadaEm - 60_000 || cit.criadaEm > ate) continue
        ligar({ sessao: t.sessao, arquivo: t.caminho, projetoId: projeto.id, conversa: null, task: task.id, papel: 'worker', worker: `orca:${t.sessao}`, origem: 'orca', agente: 'claude' })
      }
    }
  }
  return ligacoes
}
