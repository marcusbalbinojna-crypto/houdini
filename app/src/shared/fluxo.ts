// Mapa de uma task, calculado do registro e das sessões: só os agentes, o orquestrador e os workers dele,
// com o estado de cada um. Decisões, perguntas, pedido e entrega não são nodes: ficam nos cartões. Sem estado próprio.
import dagre from '@dagrejs/dagre'
import { rotuloDoEffort, rotuloDoModelo } from './modelos'
import type { EstadoDoWorker, Sessao, TaskCartao, WorkerDaTask } from './protocolo'

export type EstadoDoNode = 'trabalhando' | 'esperando' | 'parado' | 'feito' | 'fechado' | 'pendente'

export type TipoDeNode = 'orquestrador' | 'worker'

export type AlvoDoNode =
  | { tipo: 'sessao'; sessao: string }
  | { tipo: 'decisao'; projetoId: string; task: string; id: string }
  | null

export type NodeDoFluxo = {
  id: string
  tipo: TipoDeNode
  titulo: string
  texto: string
  /** Dica ao passar o mouse: o texto e, no worker com modelo conhecido, o id, o effort e o motivo (Decisões 37 e 41). */
  dica: string
  estado: EstadoDoNode
  alvo: AlvoDoNode
}

export type SetaDoFluxo = { id: string; de: string; para: string }

export type Fluxo = { nodes: NodeDoFluxo[]; setas: SetaDoFluxo[] }

export type Posicionado = Fluxo & { posicoes: Record<string, { x: number; y: number }> }

export const LARGURA_DO_NODE = 240
export const ALTURA_DO_NODE = 84

function estadoDaSessao(estado: EstadoDoWorker | null): EstadoDoNode {
  if (estado === 'working') return 'trabalhando'
  if (estado === 'waiting' || estado === 'blocked') return 'esperando'
  if (estado === 'done') return 'parado'
  return 'fechado'
}

const curto = (texto: string, limite = 140): string => (texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto)

/** O orquestrador espera o Marcus quando há decisão sem resposta e ele não está trabalhando; task concluída fica como feita. */
function estadoDoOrquestrador(task: TaskCartao, estado: EstadoDoWorker | null): EstadoDoNode {
  const daSessao = estado === null ? 'fechado' : estadoDaSessao(estado)
  if (daSessao === 'trabalhando' || daSessao === 'esperando') return daSessao
  if (task.estado === 'concluida') return 'feito'
  if (task.decisoes.some((d) => !d.erro && !d.resposta)) return 'esperando'
  return daSessao
}

/** "claude · Haiku 5.5 · low"; sem modelo conhecido (Orca), só o agente. O nível só entra quando foi escolhido. */
function tituloDoWorker(worker: WorkerDaTask): string {
  const agente = worker.agente || 'Worker'
  if (!worker.modelo) return agente
  const nivel = worker.modelo.effort ? ` · ${worker.modelo.effort}` : ''
  return `${agente} · ${rotuloDoModelo(worker.modelo.id)}${nivel}`
}

/** "claude-haiku-5-5 · effort low: motivo" na primeira linha, o texto do node na segunda. */
function dicaDoWorker(worker: WorkerDaTask, texto: string): string {
  if (!worker.modelo) return texto
  const { id, effort, motivo } = worker.modelo
  const escolha = `${id ?? 'modelo padrão'} · ${rotuloDoEffort(effort)}`
  return `${motivo ? `${escolha}: ${motivo}` : escolha}\n${texto}`
}

export function montarFluxo(task: TaskCartao, sessoes: Pick<Sessao, 'id' | 'estado'>[]): Fluxo {
  const nodes: NodeDoFluxo[] = []
  const setas: SetaDoFluxo[] = []
  const ligar = (de: string, para: string) => setas.push({ id: `${de}->${para}`, de, para })
  const estadoVivo = new Map(sessoes.map((s) => [s.id, s.estado]))
  const viva = { has: (id: string) => estadoVivo.has(id) }

  const orquestradorAberto = task.orquestrador !== null && viva.has(task.orquestrador)
  const textoDoOrquestrador = task.estrategia ? task.estrategia.rotulo : task.estado === 'proposta' ? 'Esperando a confirmação' : 'Sem estratégia'
  nodes.push({
    id: 'orquestrador',
    tipo: 'orquestrador',
    titulo: 'Orquestrador',
    texto: textoDoOrquestrador,
    dica: textoDoOrquestrador,
    estado: estadoDoOrquestrador(task, orquestradorAberto ? (estadoVivo.get(task.orquestrador as string) ?? null) : null),
    alvo: orquestradorAberto ? { tipo: 'sessao', sessao: task.orquestrador as string } : null
  })

  for (const worker of task.workers) {
    const id = `worker:${worker.chave}`
    const aberto = worker.sessao !== null && viva.has(worker.sessao)
    let estado = aberto ? estadoDaSessao(estadoVivo.get(worker.sessao as string) ?? worker.estado) : 'fechado'
    if (worker.entrega && estado !== 'trabalhando' && estado !== 'esperando') estado = 'feito'
    const texto = curto(worker.entrega ? `${worker.entrega.status}: ${worker.entrega.resumo || worker.resumo}` : worker.resumo)
    nodes.push({
      id,
      tipo: 'worker',
      titulo: tituloDoWorker(worker),
      texto,
      dica: dicaDoWorker(worker, texto),
      estado,
      alvo: aberto ? { tipo: 'sessao', sessao: worker.sessao as string } : null
    })
    ligar('orquestrador', id)
  }

  return { nodes, setas }
}

/** Posições de cima para baixo. Recalculadas a cada mudança: o mapa só mostra, ninguém arrasta. */
export function posicionar(fluxo: Fluxo): Posicionado {
  const grafo = new dagre.graphlib.Graph()
  grafo.setGraph({ rankdir: 'TB', nodesep: 36, ranksep: 64 })
  grafo.setDefaultEdgeLabel(() => ({}))
  for (const node of fluxo.nodes) grafo.setNode(node.id, { width: LARGURA_DO_NODE, height: ALTURA_DO_NODE })
  for (const seta of fluxo.setas) grafo.setEdge(seta.de, seta.para)
  dagre.layout(grafo)
  const posicoes: Posicionado['posicoes'] = {}
  for (const node of fluxo.nodes) {
    const { x, y } = grafo.node(node.id)
    posicoes[node.id] = { x: x - LARGURA_DO_NODE / 2, y: y - ALTURA_DO_NODE / 2 }
  }
  return { ...fluxo, posicoes }
}
