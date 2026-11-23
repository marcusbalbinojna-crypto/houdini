// Lê as pastas de task dos projetos e monta os cartões do quadro.
import type { OrcaWorkerApi } from 'orca/worker'
import { type FSWatcher, existsSync, watch } from 'node:fs'
import { join } from 'node:path'
import {
  ESTRATEGIAS,
  deduzirFase,
  lerConversa,
  lerEventos,
  listarConversas,
  listarDecisoes,
  listarTasks,
  pastaOrq,
  pastaTask
} from '../skill/orq/scripts/registro.mjs'
import type { Agentes } from './agentes.ts'
import type {
  AgenteVivo,
  ConversaSemTask,
  DecisaoCartao,
  EventoCartao,
  Pendencia,
  TaskCartao,
  Vinculo,
  WorkerDaTask
} from './protocol.ts'

export type Projeto = { id: string; nome: string; caminho: string }

const ROTULOS = ESTRATEGIAS as Record<string, string>

/**
 * O orquestrador começa a tarefa de cada worker com `[orq:<id da task>]`. É por essa etiqueta,
 * que aparece no título da tarefa despachada pelo Orca ou no título da sessão, que o quadro sabe de quem o worker é.
 */
export function etiquetaDe(agente: Pick<AgenteVivo, 'tarefaOrca' | 'titulo'>): string | null {
  const achado = /\[orq:([a-z0-9][a-z0-9-]{0,63})\]/.exec(`${agente.tarefaOrca ?? ''} ${agente.titulo}`)
  return achado ? achado[1] : null
}

function workersDaTask(agentes: Agentes, projectId: string, task: string): WorkerDaTask[] {
  return agentes
    .lista()
    .filter((a) => a.projectId === projectId && etiquetaDe(a) === task)
    .map(({ terminalId, agente, titulo, estado, desde, ultima, tarefaOrca }) => ({
      terminalId,
      agente,
      titulo,
      estado,
      desde,
      ultima,
      tarefaOrca
    }))
}

const precisaDoMarcus = (estado: string | undefined): boolean => estado === 'blocked' || estado === 'waiting'

/** A coluna do quadro: em que pé a task está, visto pelo que precisa da atenção do Marcus primeiro. */
export function andamentoDe(
  task: Pick<TaskCartao, 'estado' | 'pendentes' | 'respondidas' | 'sessao' | 'workers'>
): TaskCartao['andamento'] {
  if (task.estado === 'concluida') return 'concluida'
  if (task.estado === 'proposta') return 'a-confirmar'
  const semAviso = task.respondidas.some((d) => !d.avisadaEm)
  if (task.pendentes.length || semAviso || precisaDoMarcus(task.sessao?.estado) || task.workers.some((w) => precisaDoMarcus(w.estado))) {
    return 'esperando'
  }
  if (task.sessao?.estado === 'working' || task.workers.some((w) => w.estado === 'working')) return 'em-andamento'
  return 'parada'
}

/** Conversas que ainda não viraram task. Sem isto, nada aparece no quadro entre o pedido e a proposta. */
export function conversasSemTask(projeto: Projeto, agentes: Agentes): ConversaSemTask[] {
  const comTask = new Set((listarTasks(projeto.caminho) as Record<string, any>[]).map((t) => t.conversa).filter(Boolean))
  return (listarConversas(projeto.caminho) as Record<string, any>[])
    .filter((c) => !comTask.has(c.id))
    .map((c): ConversaSemTask => {
      const aberta =
        (typeof c.sessionId === 'string' ? agentes.porSessao(c.sessionId) : undefined) ??
        (typeof c.terminalId === 'string' ? agentes.porTerminal(c.terminalId) : undefined)
      return {
        id: c.id,
        pedido: String(c.pedido ?? '').slice(0, 280),
        iniciadaEm: String(c.iniciadaEm ?? ''),
        sessao: aberta ? { terminalId: aberta.terminalId, estado: aberta.estado } : null
      }
    })
    // Conversa fechada e sem task não volta a aparecer: não há o que acompanhar nela.
    .filter((c) => c.sessao)
}

/** Marca cada sessão como orquestrador de uma ou mais tasks, worker de uma task, ou avulsa. */
export function comVinculos(agentes: AgenteVivo[], projetos: Projeto[]): AgenteVivo[] {
  const titulos = new Map<string, string>()
  const porSessao = new Map<string, Vinculo>()
  for (const projeto of projetos) {
    let tasks: Record<string, any>[] = []
    try {
      tasks = listarTasks(projeto.caminho)
    } catch {
      continue
    }
    // Conversa aberta que ainda não propôs task também é de um orquestrador.
    for (const conversa of listarConversas(projeto.caminho) as Record<string, any>[]) {
      if (typeof conversa.sessionId === 'string' && conversa.sessionId) {
        porSessao.set(conversa.sessionId, { papel: 'orquestrador', projectId: projeto.id, tasks: [] })
      }
    }
    for (const task of tasks) {
      if (task.erro) continue
      titulos.set(`${projeto.id}/${task.id}`, task.titulo)
      const sessionId = lerConversa(projeto.caminho, task.conversa)?.sessionId
      if (typeof sessionId !== 'string' || !sessionId) continue
      const vinculo = porSessao.get(sessionId) ?? { papel: 'orquestrador' as const, projectId: projeto.id, tasks: [] }
      vinculo.tasks.push({ id: task.id, titulo: task.titulo })
      porSessao.set(sessionId, vinculo)
    }
  }
  return agentes.map((agente): AgenteVivo => {
    const comoOrquestrador = agente.sessionId ? porSessao.get(agente.sessionId) : undefined
    if (comoOrquestrador && comoOrquestrador.projectId === agente.projectId) return { ...agente, vinculo: comoOrquestrador }
    const etiqueta = etiquetaDe(agente)
    const titulo = etiqueta && agente.projectId ? titulos.get(`${agente.projectId}/${etiqueta}`) : undefined
    if (etiqueta && agente.projectId && titulo !== undefined) {
      return { ...agente, vinculo: { papel: 'worker', projectId: agente.projectId, tasks: [{ id: etiqueta, titulo }] } }
    }
    return { ...agente, vinculo: null }
  })
}

export async function listarProjetos(orca: OrcaWorkerApi): Promise<Projeto[]> {
  const { projects } = await orca.host.call('project.list', {})
  return projects
    .filter((p) => p.hostId === 'local' && existsSync(p.path))
    .map((p) => ({ id: p.id, nome: p.name, caminho: p.path }))
}

function paraCartaoDeDecisao(d: Record<string, unknown>): DecisaoCartao {
  return {
    id: String(d.id),
    tipo: d.tipo === 'confirmar-task' ? 'confirmar-task' : 'decisao',
    categoria: String(d.categoria ?? ''),
    pergunta: String(d.pergunta ?? d.erro ?? ''),
    opcoes: Array.isArray(d.opcoes) ? d.opcoes.map(String) : [],
    origem: typeof d.origem === 'string' ? d.origem : null,
    criadaEm: String(d.criadaEm ?? ''),
    resposta: typeof d.resposta === 'string' ? d.resposta : null,
    respondidaEm: typeof d.respondidaEm === 'string' ? d.respondidaEm : null,
    avisadaEm: typeof d.avisadaEm === 'string' ? d.avisadaEm : null
  }
}

function descreverEvento(e: Record<string, unknown>): EventoCartao {
  const campo = (chave: string) => (typeof e[chave] === 'string' ? (e[chave] as string) : '')
  const texto =
    campo('resumo') ||
    campo('pergunta') ||
    campo('resposta') ||
    campo('titulo') ||
    (campo('nome') ? ROTULOS[campo('nome')] ?? campo('nome') : '') ||
    campo('fase') ||
    campo('id')
  return { em: campo('em'), tipo: campo('tipo'), ator: campo('ator'), texto: texto.slice(0, 160) }
}

export function tarefasDoProjeto(projeto: Projeto, agentes: Agentes): TaskCartao[] {
  return listarTasks(projeto.caminho).map((task: Record<string, any>): TaskCartao => {
    if (task.erro) {
      return {
        id: task.id,
        titulo: task.id,
        pedido: '',
        estado: 'proposta',
        andamento: 'parada',
        fase: null,
        estrategia: null,
        conversa: null,
        sessao: null,
        workers: [],
        pendentes: [],
        respondidas: [],
        eventos: [],
        // O nome da pasta pode ser o próprio defeito: não passa pela validação de id.
        erro: `${task.erro} (${join(pastaOrq(projeto.caminho), 'tasks', String(task.id))})`
      }
    }
    const pasta = pastaTask(projeto.caminho, task.id)
    const decisoes = listarDecisoes(pasta).map(paraCartaoDeDecisao)
    const sessionId = lerConversa(projeto.caminho, task.conversa)?.sessionId
    const aberta = typeof sessionId === 'string' ? agentes.porSessao(sessionId) : undefined
    const cartao: Omit<TaskCartao, 'andamento'> = {
      id: task.id,
      titulo: task.titulo,
      pedido: task.pedido,
      estado: task.estado,
      fase: deduzirFase(projeto.caminho, task),
      estrategia: task.estrategia
        ? {
            nome: task.estrategia.nome,
            rotulo: ROTULOS[task.estrategia.nome] ?? task.estrategia.nome,
            motivo: task.estrategia.motivo ?? ''
          }
        : null,
      conversa: task.conversa ?? null,
      sessao: aberta ? { terminalId: aberta.terminalId, estado: aberta.estado } : null,
      workers: workersDaTask(agentes, projeto.id, task.id),
      pendentes: decisoes.filter((d) => !d.resposta),
      // As sem aviso entregue aparecem sempre; das demais, só as três últimas.
      respondidas: [
        ...decisoes.filter((d) => d.resposta && !d.avisadaEm),
        ...decisoes.filter((d) => d.resposta && d.avisadaEm).slice(-3)
      ],
      eventos: lerEventos(pasta, 5).map(descreverEvento).reverse(),
      erro: null
    }
    return { ...cartao, andamento: andamentoDe(cartao) }
  })
}

export function pendenciasGlobais(projetos: Projeto[]): Pendencia[] {
  const pendencias: Pendencia[] = []
  for (const projeto of projetos) {
    let decisoes = 0
    try {
      for (const task of listarTasks(projeto.caminho) as Record<string, any>[]) {
        if (task.erro || task.estado === 'concluida' || task.estado === 'cancelada') continue
        decisoes += listarDecisoes(pastaTask(projeto.caminho, task.id)).filter((d: any) => !d.resposta && !d.erro).length
      }
    } catch {
      // Um projeto com arquivo ilegível não derruba o contador dos outros.
    }
    if (decisoes) pendencias.push({ projectId: projeto.id, projeto: projeto.nome, decisoes })
  }
  return pendencias
}

/** Vigia a pasta .claude/orq de cada projeto que já a tem. Chamar de novo refaz a lista de pastas. */
export function criarVigia(aoMudar: (motivo: string) => void) {
  const vigias = new Map<string, FSWatcher>()
  return {
    acompanhar(projetos: Projeto[]): void {
      const pastas = new Set(projetos.map((p) => pastaOrq(p.caminho)).filter((pasta) => existsSync(pasta)))
      for (const [pasta, vigia] of vigias) {
        if (pastas.has(pasta)) continue
        vigia.close()
        vigias.delete(pasta)
      }
      for (const pasta of pastas) {
        if (vigias.has(pasta)) continue
        try {
          const vigia = watch(pasta, { recursive: true }, () => aoMudar('arquivo'))
          vigia.on('error', () => {
            vigia.close()
            vigias.delete(pasta)
          })
          vigias.set(pasta, vigia)
        } catch {
          // sem vigia nesta pasta: a revarredura a cada mudança de estado de agente cobre
        }
      }
    },
    parar(): void {
      for (const vigia of vigias.values()) vigia.close()
      vigias.clear()
    }
  }
}
