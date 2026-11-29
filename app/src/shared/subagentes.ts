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

/**
 * Resultado do Agent em segundo plano: `status: "async_launched"` (ou `isAsync`). Vale também para o segundo plano
 * implícito do Claude Code 2.1.332 (sem `run_in_background`; o .meta.json diz `requestShape: "background"`).
 */
const lancadoEmSegundoPlano = (resposta: unknown): boolean => campo(resposta, 'status') === 'async_launched' || campo(resposta, 'isAsync') === true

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
        const pai = texto(e.agent_id)
        const resto = chamadas.filter((c) => c.toolUseId !== e.tool_use_id)
        const tipo = texto(campo(e.tool_response, 'agentType')) ?? texto(e.tool_input?.subagent_type) ?? 'general-purpose'
        // Segundo plano lançado: o agente já existe e roda (o resultado só sai depois de ele começar). O item nasce
        // aqui, trabalhando, sem depender do SubagentStart, que então só confirma (o mesmo id não duplica).
        if (lancadoEmSegundoPlano(e.tool_response)) {
          const item: SubagenteDaSessao = { id: agentId, tipo, descricao, estado: 'trabalhando', pai, inicio: agora, fim: null, workflow: null }
          return { ...s, chamadas: resto, lista: limitar([...s.lista, item]) }
        }
        // Início ainda não chegou: a chamada fica esperando por ele, já com o id.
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

// ---- na lista de Conversas ----

/** Lâmpada e rótulo de cada estado, os mesmos do Fluxo (Decisão 46): trabalhando, terminou, interrompido. */
export const APARENCIA_DO_SUBAGENTE: Record<EstadoDoSubagente, { lampada: 'trabalhando' | 'feito' | 'fechado'; rotulo: string }> = {
  trabalhando: { lampada: 'trabalhando', rotulo: 'trabalhando' },
  terminou: { lampada: 'feito', rotulo: 'terminou' },
  interrompido: { lampada: 'fechado', rotulo: 'interrompido' }
}

/** Uma linha embaixo da sessão: um subagente, ou um workflow inteiro (os agentes dele numa linha só, como no Fluxo). */
export type LinhaDeSubagente = {
  /** Id do agente; no workflow, `wf:<run>`. */
  id: string
  /** O tipo do agente (Explore, general-purpose...), ou "Workflow · nome". */
  titulo: string
  descricao: string | null
  estado: EstadoDoSubagente
}

export type SubagentesNaLista = {
  /** Os que trabalham (do mais antigo ao mais novo), depois os terminados mais recentes. */
  linhas: LinhaDeSubagente[]
  /** Terminados que não couberam: viram o "+N terminados". */
  maisTerminados: LinhaDeSubagente[]
  /** Agentes, não linhas: um workflow de 6 conta 6. */
  total: number
  trabalhando: number
  /** "5 subagentes, 4 trabalhando". */
  resumo: string
}

/** Terminados que a lista mostra embaixo da sessão; o resto fica no "+N terminados". */
export const TERMINADOS_NA_LISTA = 2

function linhasDe(lista: SubagenteDaSessao[]): (LinhaDeSubagente & { inicio: number; fim: number | null })[] {
  const linhas: (LinhaDeSubagente & { inicio: number; fim: number | null })[] = []
  const workflows = new Map<string, SubagenteDaSessao[]>()
  for (const x of lista) {
    if (!x.workflow) {
      linhas.push({ id: x.id, titulo: x.tipo, descricao: x.descricao, estado: x.estado, inicio: x.inicio, fim: x.fim })
      continue
    }
    workflows.set(x.workflow.id, [...(workflows.get(x.workflow.id) ?? []), x])
  }
  for (const [id, membros] of workflows) {
    const trabalhando = membros.filter((m) => m.estado === 'trabalhando').length
    const nome = membros.find((m) => m.workflow?.nome)?.workflow?.nome ?? null
    linhas.push({
      id: `wf:${id}`,
      titulo: nome ? `Workflow · ${nome}` : 'Workflow',
      descricao: `${membros.length} ${membros.length === 1 ? 'agente' : 'agentes'}, ${trabalhando} trabalhando`,
      estado: trabalhando ? 'trabalhando' : membros.some((m) => m.estado === 'interrompido') ? 'interrompido' : 'terminou',
      inicio: Math.min(...membros.map((m) => m.inicio)),
      fim: trabalhando ? null : Math.max(...membros.map((m) => m.fim ?? m.inicio))
    })
  }
  return linhas
}

/**
 * O que a lista de Conversas mostra embaixo de uma sessão: todos os que trabalham e os `terminados` mais recentes; os
 * outros terminados viram "+N terminados". Sessão sem subagentes: nulo (a linha dela fica como sempre foi).
 */
export function subagentesNaLista(lista: SubagenteDaSessao[] | undefined, terminados = TERMINADOS_NA_LISTA): SubagentesNaLista | null {
  if (!lista?.length) return null
  const todas = linhasDe(lista)
  const ativos = todas.filter((l) => l.estado === 'trabalhando').sort((a, b) => a.inicio - b.inicio)
  const fim = todas.filter((l) => l.estado !== 'trabalhando').sort((a, b) => (b.fim ?? b.inicio) - (a.fim ?? a.inicio))
  const limpa = ({ id, titulo, descricao, estado }: LinhaDeSubagente): LinhaDeSubagente => ({ id, titulo, descricao, estado })
  const trabalhando = lista.filter((x) => x.estado === 'trabalhando').length
  const partes = [lista.length === 1 ? '1 subagente' : `${lista.length} subagentes`]
  if (trabalhando) partes.push(`${trabalhando} trabalhando`)
  return {
    linhas: [...ativos, ...fim.slice(0, Math.max(0, terminados))].map(limpa),
    maisTerminados: fim.slice(Math.max(0, terminados)).map(limpa),
    total: lista.length,
    trabalhando,
    resumo: partes.join(', ')
  }
}
