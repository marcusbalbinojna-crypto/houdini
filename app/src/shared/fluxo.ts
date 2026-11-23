// Mapa de uma task, calculado do registro e das sessões: pedido → orquestrador → workers → entrega,
// com decisões e perguntas respondidas penduradas no orquestrador. Sem estado próprio.
import dagre from '@dagrejs/dagre'
import type { EstadoDoWorker, Sessao, TaskCartao } from './protocolo'

export type EstadoDoNode = 'trabalhando' | 'esperando' | 'parado' | 'feito' | 'fechado' | 'pendente'

export type TipoDeNode = 'pedido' | 'orquestrador' | 'worker' | 'decisao' | 'pergunta' | 'entrega'

export type AlvoDoNode =
  | { tipo: 'sessao'; sessao: string }
  | { tipo: 'decisao'; projetoId: string; task: string; id: string }
  | null

export type NodeDoFluxo = {
  id: string
  tipo: TipoDeNode
  titulo: string
  texto: string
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

export function montarFluxo(task: TaskCartao, sessoes: Pick<Sessao, 'id' | 'estado'>[]): Fluxo {
  const nodes: NodeDoFluxo[] = []
  const setas: SetaDoFluxo[] = []
  const ligar = (de: string, para: string) => setas.push({ id: `${de}->${para}`, de, para })
  const estadoVivo = new Map(sessoes.map((s) => [s.id, s.estado]))
  const viva = { has: (id: string) => estadoVivo.has(id) }

  nodes.push({ id: 'pedido', tipo: 'pedido', titulo: task.titulo, texto: curto(task.pedido), estado: 'feito', alvo: null })

  const orquestradorAberto = task.orquestrador !== null && viva.has(task.orquestrador)
  nodes.push({
    id: 'orquestrador',
    tipo: 'orquestrador',
    titulo: 'Orquestrador',
    texto: task.estrategia ? task.estrategia.rotulo : task.estado === 'proposta' ? 'Esperando a confirmação' : 'Sem estratégia',
    estado: orquestradorAberto ? estadoDaSessao(estadoVivo.get(task.orquestrador as string) ?? null) : 'fechado',
    alvo: orquestradorAberto ? { tipo: 'sessao', sessao: task.orquestrador as string } : null
  })
  ligar('pedido', 'orquestrador')

  for (const worker of task.workers) {
    const id = `worker:${worker.chave}`
    const aberto = worker.sessao !== null && viva.has(worker.sessao)
    let estado = aberto ? estadoDaSessao(estadoVivo.get(worker.sessao as string) ?? worker.estado) : 'fechado'
    if (worker.entrega && estado !== 'trabalhando' && estado !== 'esperando') estado = 'feito'
    nodes.push({
      id,
      tipo: 'worker',
      titulo: worker.agente || 'Worker',
      texto: curto(worker.entrega ? `${worker.entrega.status}: ${worker.entrega.resumo || worker.resumo}` : worker.resumo),
      estado,
      alvo: aberto ? { tipo: 'sessao', sessao: worker.sessao as string } : null
    })
    ligar('orquestrador', id)
  }

  for (const decisao of task.decisoes) {
    if (decisao.erro) continue
    const id = `decisao:${decisao.id}`
    nodes.push({
      id,
      tipo: 'decisao',
      titulo: decisao.tipo === 'confirmar-task' ? `${decisao.id} · Confirmar a task` : `${decisao.id} · Decisão`,
      texto: curto(decisao.resposta ? `${decisao.pergunta} → ${decisao.resposta}` : decisao.pergunta),
      estado: decisao.resposta ? 'feito' : 'esperando',
      alvo: { tipo: 'decisao', projetoId: task.projetoId, task: task.id, id: decisao.id }
    })
    ligar('orquestrador', id)
  }

  task.eventos
    .filter((e) => e.tipo === 'pergunta-respondida')
    .forEach((evento, i) => {
      const id = `pergunta:${i}`
      const resposta = evento.dados.resposta ? ` → ${evento.dados.resposta}` : ''
      nodes.push({
        id,
        tipo: 'pergunta',
        titulo: 'Pergunta respondida',
        texto: curto(`${evento.dados.pergunta ?? evento.texto}${resposta}`),
        estado: 'feito',
        alvo: null
      })
      ligar('orquestrador', id)
    })

  const concluida = task.estado === 'concluida'
  nodes.push({
    id: 'entrega',
    tipo: 'entrega',
    titulo: concluida ? 'Entregue' : task.estado === 'cancelada' ? 'Cancelada' : 'Entrega',
    texto: concluida ? 'Task concluída' : 'Ainda não concluída',
    estado: concluida ? 'feito' : 'pendente',
    alvo: null
  })
  if (task.workers.length) for (const worker of task.workers) ligar(`worker:${worker.chave}`, 'entrega')
  else ligar('orquestrador', 'entrega')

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
