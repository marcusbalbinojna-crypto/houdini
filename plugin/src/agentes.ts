// Lista de sessões de agente de todos os projetos: retrato do Orca, mudanças de estado
// e a última ferramenta usada por cada uma.
import type { OrcaWorkerApi } from 'orca/worker'
import { basename } from 'node:path'
import type { AgenteVivo, EstadoAgente } from './protocol.ts'
import { lerTrecho } from './permissoes.ts'

type Ultima = NonNullable<AgenteVivo['ultima']>
type MudancaDeEstado = {
  workspaceId: string | null
  workspaceListId?: string
  terminalId?: string
  title?: string
  state: EstadoAgente
  sessionId?: string
}
type FimDeFerramenta = { agent: string; workspaceId: string | null; terminalId?: string; tool: string; input: unknown }

const CHAVE_ULTIMAS = 'ultimas-ferramentas'

/** Do que o agente fez, guarda só o nome do arquivo ou uma descrição curta, nunca a entrada inteira. */
export function resumirAlvo(input: unknown): string {
  const campos = (input ?? {}) as Record<string, unknown>
  const texto = (...chaves: string[]) => {
    for (const chave of chaves) {
      const valor = campos[chave]
      if (typeof valor === 'string' && valor) return valor
    }
    return ''
  }
  const arquivo = texto('file_path', 'path', 'notebook_path')
  if (arquivo) return basename(arquivo)
  const url = texto('url')
  if (url) {
    // Endereço sem os parâmetros: é neles que costumam ir tokens.
    try {
      const { host, pathname } = new URL(url)
      return `${host}${pathname}`.slice(0, 70)
    } catch {
      return ''
    }
  }
  return texto('description', 'pattern', 'query', 'subagent_type', 'skill').slice(0, 70)
}

export function criarAgentes(orca: OrcaWorkerApi, aoMudar: (motivo: string) => void) {
  const porTerminal = new Map<string, AgenteVivo>()
  const ultimas = new Map<string, Ultima>()
  let carregouUltimas = false
  let gravacao: ReturnType<typeof setTimeout> | null = null
  let retratoEmCurso: Promise<void> | null = null
  let ultimoRetrato = 0
  let incompleto = false

  async function carregarUltimas(): Promise<void> {
    if (carregouUltimas) return
    carregouUltimas = true
    const guardado = await orca.storage.get(CHAVE_ULTIMAS)
    if (guardado && typeof guardado === 'object' && !Array.isArray(guardado)) {
      for (const [terminalId, ultima] of Object.entries(guardado)) {
        if (!ultimas.has(terminalId)) ultimas.set(terminalId, ultima as Ultima)
      }
    }
  }

  function agendarGravacao(): void {
    if (gravacao) return
    gravacao = setTimeout(() => {
      gravacao = null
      const vivos = Object.fromEntries([...ultimas].filter(([terminalId]) => porTerminal.has(terminalId)))
      void orca.storage.set(CHAVE_ULTIMAS, vivos).catch((erro) => orca.log(`ultimas: ${String(erro)}`))
    }, 2000)
  }

  async function atualizarTrecho(agente: AgenteVivo): Promise<void> {
    agente.trecho = agente.estado === 'blocked' ? await lerTrecho(orca, agente.terminalId) : null
  }

  async function lerDoOrca(): Promise<void> {
    await carregarUltimas()
    const [lista, { projects }] = await Promise.all([
      orca.host.call('workspace.list', { includeStatus: true }),
      orca.host.call('project.list', {})
    ])
    incompleto = Boolean(lista.truncated || lista.statusTruncated)
    const nomeDoProjeto = new Map(projects.map((p) => [p.id, p.name]))
    const vistos = new Set<string>()
    for (const ws of lista.workspaces) {
      // Workspace sem status (lista cortada pelo Orca) ainda é consultado; só o inativo fica de fora.
      if (ws.status?.state === 'inactive') continue
      let agents
      try {
        ;({ agents } = await orca.host.call('agents.list', { workspaceId: ws.id }))
      } catch {
        continue
      }
      for (const a of agents) {
        if (!a.terminalId) continue
        vistos.add(a.terminalId)
        const anterior = porTerminal.get(a.terminalId)
        const agente: AgenteVivo = {
          terminalId: a.terminalId,
          workspaceId: ws.id,
          projectId: ws.projectId ?? null,
          projeto: (ws.projectId && nomeDoProjeto.get(ws.projectId)) || ws.project || ws.name,
          workspace: ws.name,
          agente: a.agent ?? 'agente',
          titulo: a.title ?? '',
          estado: a.state,
          desde: a.stateStartedAt,
          sessionId: a.sessionId ?? null,
          ultima: ultimas.get(a.terminalId) ?? null,
          trecho: a.state === 'blocked' ? (anterior?.trecho ?? null) : null,
          tarefaOrca: a.task?.title ?? null,
          vinculo: null
        }
        if (agente.estado === 'blocked' && !agente.trecho) await atualizarTrecho(agente)
        porTerminal.set(a.terminalId, agente)
      }
    }
    // Sessões fechadas saem da lista aqui.
    for (const terminalId of [...porTerminal.keys()]) {
      if (!vistos.has(terminalId)) porTerminal.delete(terminalId)
    }
    ultimoRetrato = Date.now()
  }

  /** Lê do Orca todas as sessões. Pedidos simultâneos compartilham a mesma leitura. */
  function retrato(): Promise<void> {
    retratoEmCurso ??= lerDoOrca().finally(() => {
      retratoEmCurso = null
    })
    return retratoEmCurso
  }

  async function aoMudarEstado(evento: MudancaDeEstado): Promise<void> {
    const conhecido = evento.terminalId ? porTerminal.get(evento.terminalId) : undefined
    if (!conhecido) {
      // Sessão nova ou que o retrato ainda não viu: lê tudo de novo.
      await retrato()
    } else {
      if (conhecido.estado !== evento.state) conhecido.desde = Date.now()
      conhecido.estado = evento.state
      if (evento.title) conhecido.titulo = evento.title
      if (evento.sessionId) conhecido.sessionId = evento.sessionId
      await atualizarTrecho(conhecido)
    }
    aoMudar('agente')
  }

  function aoTerminarFerramenta(evento: FimDeFerramenta): void {
    let terminalId = evento.terminalId
    if (!terminalId && evento.workspaceId) {
      // O Orca nem sempre diz o terminal. Só atribui quando há um único candidato no workspace.
      const candidatos = [...porTerminal.values()].filter(
        (a) => a.workspaceId === evento.workspaceId && a.agente === evento.agent && a.estado === 'working'
      )
      if (candidatos.length === 1) terminalId = candidatos[0].terminalId
    }
    if (!terminalId) return
    const ultima: Ultima = { em: Date.now(), ferramenta: evento.tool, alvo: resumirAlvo(evento.input) }
    ultimas.set(terminalId, ultima)
    const agente = porTerminal.get(terminalId)
    if (agente) agente.ultima = ultima
    agendarGravacao()
    aoMudar('ferramenta')
  }

  return {
    retrato,
    /** Refaz o retrato se o último for mais antigo que `idadeMs`: é assim que sessões fechadas somem. */
    retratoSeVelho: (idadeMs: number): Promise<void> =>
      Date.now() - ultimoRetrato > idadeMs ? retrato() : Promise.resolve(),
    aoMudarEstado,
    aoTerminarFerramenta,
    incompleto: (): boolean => incompleto,
    lista: (): AgenteVivo[] => [...porTerminal.values()],
    porSessao: (sessionId: string): AgenteVivo | undefined =>
      [...porTerminal.values()].find((a) => a.sessionId === sessionId),
    porTerminal: (terminalId: string): AgenteVivo | undefined => porTerminal.get(terminalId)
  }
}

export type Agentes = ReturnType<typeof criarAgentes>
