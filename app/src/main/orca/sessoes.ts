// Sessões de todos os projetos: o que `agent list` diz, ligado ao terminal de cada uma.
import type { EstadoSessao, Projeto, Sessao } from '@shared/protocolo'

export type AgenteDoCli = {
  orcaSessionId: string
  kind?: string
  agent?: string
  state?: string
  worktreeId?: string
  workspace?: string
  repo?: string
  hostId?: string
  paneKey?: string | null
  title?: string
  lastAssistantMessage?: string
  updatedAt?: number
}

export type TerminalDoCli = {
  handle: string
  tabId?: string
  leafId?: string
  writable?: boolean
  connected?: boolean
  worktreeId?: string
  worktreePath?: string
  agentIdentity?: string
}

export type RepoDoCli = { id: string; path: string; displayName?: string }

/** Terminal que o próprio app abriu (`agent launch`), guardado pela paneKey até o `terminal list` o mostrar. */
export type TerminalConhecido = { handle: string; paneKey: string; em: number }

/** Tempo que um terminal recém-aberto vale sem aparecer no `terminal list`. */
export const VALIDADE_DO_CONHECIDO_MS = 30_000

const ESTADOS: EstadoSessao[] = ['working', 'blocked', 'waiting', 'done']

export const chaveDoPainel = (t: Pick<TerminalDoCli, 'tabId' | 'leafId'>): string => `${t.tabId}:${t.leafId}`

export const repoDoWorktree = (worktreeId: string | undefined): string | null => {
  const id = String(worktreeId ?? '').split('::')[0]
  return id || null
}

export function projetosDosRepos(repos: RepoDoCli[]): Projeto[] {
  return repos
    .filter((r) => r.id && r.path)
    .map((r) => ({ id: r.id, nome: r.displayName || r.path.split(/[\\/]/).pop() || r.id, caminho: r.path.replace(/\//g, '\\') }))
}

/**
 * Junta sessão e terminal pela paneKey ("tabId:leafId"). Sem terminal vivo, a sessão é de um workspace
 * adormecido: aparece, pode ser lida, mas não recebe mensagem.
 */
export function juntarSessoes(
  agentes: AgenteDoCli[],
  terminais: TerminalDoCli[],
  projetos: Projeto[],
  conhecidos: Map<string, TerminalConhecido>,
  anteriores: Map<string, Sessao>,
  agora: number
): Sessao[] {
  const porPainel = new Map(terminais.map((t) => [chaveDoPainel(t), t]))
  const vivos = new Set(terminais.map((t) => t.handle))
  // O projeto do app guarda o id do Orca em `orcaId` (Decisão 23): uma pasta adicionada no app e depois registrada
  // no Orca tem id do app e orcaId do Orca. Projeto sem orcaId (só do app) não casa com sessão do Orca.
  const projetoDoRepo = new Map<string, Projeto>()
  for (const p of projetos) {
    const chave = p.orcaId === undefined ? p.id : p.orcaId
    if (chave && !projetoDoRepo.has(chave)) projetoDoRepo.set(chave, p)
  }
  const sessoes: Sessao[] = []
  for (const a of agentes) {
    if (!a.orcaSessionId || (a.hostId && a.hostId !== 'local')) continue
    const estado = (ESTADOS as string[]).includes(String(a.state)) ? (a.state as EstadoSessao) : 'done'
    const painel = a.paneKey ?? ''
    const terminal = porPainel.get(painel)
    const conhecido = painel ? conhecidos.get(painel) : undefined
    const conhecidoValido = conhecido && (vivos.has(conhecido.handle) || agora - conhecido.em < VALIDADE_DO_CONHECIDO_MS)
    const handle = terminal?.handle ?? (conhecidoValido ? conhecido.handle : null)
    const aceitaEscrita = terminal ? terminal.writable !== false && terminal.connected !== false : Boolean(handle)
    const repo = repoDoWorktree(a.worktreeId)
    const projeto = repo ? projetoDoRepo.get(repo) : undefined
    const projetoId = projeto?.id ?? repo
    const anterior = anteriores.get(a.orcaSessionId)
    sessoes.push({
      id: a.orcaSessionId,
      origem: 'orca',
      papelNoApp: null,
      encerrada: false,
      claudeSessionId: null,
      estadoAproximado: false,
      agente: a.agent || 'agente',
      tipo: a.kind === 'chat' ? 'chat' : 'terminal',
      estado,
      projetoId,
      projeto: projeto?.nome || a.repo || 'sem projeto',
      workspace: a.workspace ?? '',
      worktreeId: a.worktreeId ?? '',
      painel: painel || null,
      titulo: a.title ?? '',
      ultimaMensagem: a.lastAssistantMessage ?? '',
      atualizadaEm: a.updatedAt ?? 0,
      criadaEm: anterior?.criadaEm ?? primeiraVez(a.updatedAt, agora),
      desde: anterior && anterior.estado === estado ? anterior.desde : agora,
      terminal: handle,
      aceitaEscrita,
      adormecida: !handle,
      fechada: false,
      vinculo: null,
      marca: null,
      pedido: null,
      // Sessões do Orca não têm os ganchos do app: sem subagentes nesta frente (Decisão 49).
      subagentes: []
    })
  }
  return sessoes
}

/**
 * O `agent list` não diz quando a sessão começou. Na primeira vez que o app a vê, a ordem dela fica presa ao último
 * sinal que o Orca dá (sem passar de agora), e não muda mais: a sessão que nasce agora entra no topo do projeto, as
 * que já estavam abertas quando o app subiu ficam do mais recente para o mais antigo, e a atividade não as move.
 */
export const primeiraVez = (updatedAt: number | undefined, agora: number): number => Math.min(updatedAt || agora, agora)

/** paneKeys de sessões sem terminal que o app ainda não tentou casar: pedem um `terminal list` na hora. */
export function paineisSemTerminal(agentes: AgenteDoCli[], terminais: TerminalDoCli[], jaPedidos: Set<string>): string[] {
  const porPainel = new Set(terminais.map(chaveDoPainel))
  return agentes
    .map((a) => a.paneKey ?? '')
    .filter((p) => p && !porPainel.has(p) && !jaPedidos.has(p))
}

export type Mudancas = {
  novas: string[]
  fechadas: string[]
  /** Sessões que mudaram de estado: id → [antes, depois]. */
  estados: Map<string, [EstadoSessao, EstadoSessao]>
}

export function diferencas(antes: Sessao[], depois: Sessao[]): Mudancas {
  const porId = new Map(antes.map((s) => [s.id, s]))
  const ids = new Set(depois.map((s) => s.id))
  const estados = new Map<string, [EstadoSessao, EstadoSessao]>()
  const novas: string[] = []
  for (const s of depois) {
    const anterior = porId.get(s.id)
    if (!anterior) novas.push(s.id)
    else if (anterior.estado !== s.estado) estados.set(s.id, [anterior.estado, s.estado])
  }
  return { novas, fechadas: antes.filter((s) => !ids.has(s.id)).map((s) => s.id), estados }
}
