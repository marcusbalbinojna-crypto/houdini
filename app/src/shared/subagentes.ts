// Subagentes de uma sessão do app (frente 4, Decisões 42 a 48), sem estado próprio: o processo de fundo guarda o
// estado e chama estas funções. Ao vivo, início e fim vêm dos ganchos SubagentStart/SubagentStop, pareados pelo
// agent_id; a descrição vem do PreToolUse da ferramenta Agent (reserva) e do agent-<id>.meta.json da transcrição.
// Passo 0 do build (test/amostras/ganchos-subagentes.json): PreToolUse(Agent) chega antes do SubagentStart da mesma
// chamada; o .meta.json aparece depois do SubagentStart; agentes de Workflow chegam com agent_type
// "workflow-subagent" e o .meta.json deles fica em subagents/workflows/wf_<run>/.
import type { EventoDeGancho } from './estadoPorGancho'

export type EstadoDoSubagente = 'trabalhando' | 'terminou' | 'interrompido'

/** Workflow a que o agente pertence: um node por workflow no Fluxo (Q4 a). */
export type WorkflowDoSubagente = { id: string; nome: string | null }

export type SubagenteDaSessao = {
  /** O agent_id do Claude Code. */
  id: string
  /** O agent_type: Explore, general-purpose, nome de agente próprio, workflow-subagent. */
  tipo: string
  /** O description da chamada; nulo enquanto não se sabe. */
  descricao: string | null
  estado: EstadoDoSubagente
  /** agent_id do subagente que o disparou (neto); nulo: a própria sessão. */
  pai: string | null
  /** Quando o app viu o início e o fim, em ms. */
  inicio: number
  fim: number | null
  workflow: WorkflowDoSubagente | null
}

/**
 * Chamada da ferramenta Agent ainda sem SubagentStart: guarda a descrição até o início chegar. `agentId`: já se sabe
 * quem é (no passo 0, o PostToolUse do Agent em segundo plano chegou antes do SubagentStart da mesma chamada).
 */
type Chamada = { toolUseId: string; tipo: string; descricao: string | null; de: string | null; em: number; agentId?: string }

export type EstadoDosSubagentes = {
  lista: SubagenteDaSessao[]
  chamadas: Chamada[]
  /** Último workflow lançado na sessão (PostToolUse do Workflow), para os agentes dele antes do .meta.json. */
  workflow: WorkflowDoSubagente | null
}

/** Campos do agent-<id>.meta.json (não documentado; tudo opcional, Decisão 43). */
export type MetaDoSubagente = {
  agentType?: string
  description?: string
  toolUseId?: string
  parentAgentId?: string
  spawnDepth?: number
  finished?: boolean
}

export const TIPO_DE_WORKFLOW = 'workflow-subagent'
const FERRAMENTAS_DE_AGENTE = new Set(['Agent', 'Task'])
/** Chamada sem início depois disto (recusada, erro) não pareia mais. */
const CHAMADA_VALE_MS = 60_000
/** A lista em memória guarda no máximo isto por sessão; os trabalhando nunca saem (M10). */
export const SUBAGENTES_POR_SESSAO = 50

export const vazioDeSubagentes = (): EstadoDosSubagentes => ({ lista: [], chamadas: [], workflow: null })

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const campo = (v: unknown, nome: string): unknown => (v && typeof v === 'object' ? (v as Record<string, unknown>)[nome] : undefined)

/** Tira os terminados mais antigos até caber no limite. */
export function limitar(lista: SubagenteDaSessao[], limite = SUBAGENTES_POR_SESSAO): SubagenteDaSessao[] {
  if (lista.length <= limite) return lista
  const saem = new Set(
    lista
      .filter((x) => x.estado !== 'trabalhando')
      .sort((a, b) => (a.fim ?? a.inicio) - (b.fim ?? b.inicio))
      .slice(0, lista.length - limite)
      .map((x) => x.id)
  )
  return lista.filter((x) => !saem.has(x.id))
}

export function aplicarAosSubagentes(s: EstadoDosSubagentes, e: EventoDeGancho, agora: number): EstadoDosSubagentes {
  const chamadas = s.chamadas.filter((c) => agora - c.em < CHAMADA_VALE_MS)
  const ferramenta = String(e.tool_name ?? '')
  switch (e.hook_event_name) {
    case 'PreToolUse': {
      if (!FERRAMENTAS_DE_AGENTE.has(ferramenta) || !e.tool_use_id) return { ...s, chamadas }
      const chamada: Chamada = {
        toolUseId: e.tool_use_id,
        tipo: texto(e.tool_input?.subagent_type) ?? 'general-purpose',
        descricao: texto(e.tool_input?.description),
        de: texto(e.agent_id),
        em: agora
      }
      return { ...s, chamadas: [...chamadas.filter((c) => c.toolUseId !== chamada.toolUseId), chamada] }
    }
    case 'PostToolUse': {
      // Workflow lançado: guarda o run para os agentes dele (o .meta.json depois confirma).
      if (ferramenta === 'Workflow') {
        const id = texto(campo(e.tool_response, 'runId'))
        return id ? { ...s, chamadas, workflow: { id, nome: texto(campo(e.tool_response, 'workflowName')) } } : { ...s, chamadas }
      }
      if (!FERRAMENTAS_DE_AGENTE.has(ferramenta)) return { ...s, chamadas }
      // O resultado do Agent traz o agentId (segundo plano: na hora; primeiro plano: no fim): liga a descrição certa.
      const agentId = texto(campo(e.tool_response, 'agentId'))
      const descricao = texto(e.tool_input?.description)
      if (!agentId) return { ...s, chamadas: chamadas.filter((c) => c.toolUseId !== e.tool_use_id) }
      if (!s.lista.some((x) => x.id === agentId)) {
        // Início ainda não chegou: a chamada fica esperando por ele, já com o id.
        const pai = texto(e.agent_id)
        const resto = chamadas.filter((c) => c.toolUseId !== e.tool_use_id)
        const tipo = texto(campo(e.tool_response, 'agentType')) ?? texto(e.tool_input?.subagent_type) ?? 'general-purpose'
        return { ...s, chamadas: [...resto, { toolUseId: String(e.tool_use_id ?? agentId), tipo, descricao, de: pai, em: agora, agentId }] }
      }
      const restantes = chamadas.filter((c) => c.toolUseId !== e.tool_use_id)
      return { ...s, chamadas: restantes, lista: s.lista.map((x) => (x.id === agentId ? { ...x, descricao: descricao ?? x.descricao, pai: texto(e.agent_id) ?? x.pai } : x)) }
    }
    case 'SubagentStart': {
      // agent_type vazio: agente interno do Claude Code (sugestão de prompt, /btw), fora do Fluxo (M8).
      const id = texto(e.agent_id)
      const tipo = texto(e.agent_type)
      if (!id || !tipo || s.lista.some((x) => x.id === id)) return { ...s, chamadas }
      if (tipo === TIPO_DE_WORKFLOW) {
        const item: SubagenteDaSessao = { id, tipo, descricao: null, estado: 'trabalhando', pai: null, inicio: agora, fim: null, workflow: s.workflow ?? { id: 'workflow', nome: null } }
        return { ...s, chamadas, lista: limitar([...s.lista, item]) }
      }
      // A chamada que já sabe o id; senão, a pendente mais antiga do mesmo tipo (Decisão 43). O .meta.json corrige.
      const exata = chamadas.findIndex((c) => c.agentId === id)
      const i = exata >= 0 ? exata : chamadas.findIndex((c) => c.tipo === tipo && !c.agentId)
      const chamada = i >= 0 ? chamadas[i] : null
      const item: SubagenteDaSessao = { id, tipo, descricao: chamada?.descricao ?? null, estado: 'trabalhando', pai: chamada?.de ?? null, inicio: agora, fim: null, workflow: null }
      return { ...s, chamadas: chamadas.filter((_, j) => j !== i), lista: limitar([...s.lista, item]) }
    }
    case 'SubagentStop':
      // Sem início conhecido: ignorado (M8).
      return { ...s, chamadas, lista: s.lista.map((x) => (x.id === e.agent_id && x.estado === 'trabalhando' ? { ...x, estado: 'terminou', fim: agora } : x)) }
    default:
      return chamadas.length === s.chamadas.length ? s : { ...s, chamadas }
  }
}

/** O .meta.json vence o pareamento na descrição e no pai; a pasta do workflow, no workflow. */
export function mesclarMeta(item: SubagenteDaSessao, meta: MetaDoSubagente, workflow: string | null): SubagenteDaSessao {
  return {
    ...item,
    descricao: texto(meta.description) ?? item.descricao,
    pai: texto(meta.parentAgentId) ?? item.pai,
    workflow: workflow ? { id: workflow, nome: item.workflow?.nome ?? null } : item.workflow
  }
}

/** Um subagente como a transcrição o guarda (pasta subagents/ da sessão). */
export type SubagenteNaTranscricao = {
  agentId: string
  meta: MetaDoSubagente
  /** Run do workflow (pasta workflows/wf_<run>/), ou nulo. */
  workflow: string | null
  /** Terminou: `finished` no .meta.json, ou resultado no journal do workflow. */
  terminou: boolean
  /** Instantes do arquivo, em ms: criação (início) e última mudança (fim, quando terminou). */
  criadoEm: number
  mudadoEm: number
}

/**
 * Lista a partir da transcrição (reabrir o app, sessão encerrada, retomada). Sem fim e com a sessão encerrada:
 * interrompido, nunca trabalhando (M6, Decisão 46).
 */
export function daTranscricao(itens: SubagenteNaTranscricao[], sessaoViva: boolean): SubagenteDaSessao[] {
  const lista = itens
    .filter((x) => texto(x.meta.agentType))
    .map(
      (x): SubagenteDaSessao => ({
        id: x.agentId,
        tipo: texto(x.meta.agentType) as string,
        descricao: texto(x.meta.description),
        estado: x.terminou ? 'terminou' : sessaoViva ? 'trabalhando' : 'interrompido',
        pai: texto(x.meta.parentAgentId),
        inicio: x.criadoEm,
        fim: x.terminou ? x.mudadoEm : null,
        workflow: x.workflow ? { id: x.workflow, nome: null } : null
      })
    )
    .sort((a, b) => a.inicio - b.inicio)
  return limitar(lista)
}

/** A sessão saiu: o que ainda trabalhava fica interrompido (Decisão 46). */
export const interromper = (lista: SubagenteDaSessao[], agora: number): SubagenteDaSessao[] =>
  lista.map((x) => (x.estado === 'trabalhando' ? { ...x, estado: 'interrompido', fim: agora } : x))
