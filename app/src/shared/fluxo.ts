// Mapa de uma task, calculado do registro e das sessões: só os agentes, o orquestrador e os workers dele, e os
// subagentes que cada um disparou (frente 4), com o estado de cada um. Decisões, perguntas, pedido e entrega não são
// nodes: ficam nos cartões. Sem estado próprio.
import dagre from '@dagrejs/dagre'
import { ROTULO_DO_GASTO } from './gasto'
import { rotuloDoEffort, rotuloDoModelo } from './modelos'
import type { EstadoDoWorker, Sessao, TaskCartao, WorkerDaTask } from './protocolo'
import { type ConsumoDaTask, consumoDoWorker, textoDoWorker } from './uso'
import type { SubagenteDaSessao } from './subagentes'

export type EstadoDoNode = 'trabalhando' | 'esperando' | 'parado' | 'feito' | 'fechado' | 'pendente'

export type TipoDeNode = 'orquestrador' | 'worker' | 'subagente' | 'grupo-subagentes' | 'workflow'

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
  /** Rótulo do estado quando difere do padrão: "terminou" e "interrompido" nos subagentes (Decisão 46). */
  rotuloDoEstado?: string
  alvo: AlvoDoNode
}

export type SetaDoFluxo = { id: string; de: string; para: string }

export type Fluxo = { nodes: NodeDoFluxo[]; setas: SetaDoFluxo[] }

export type Posicionado = Fluxo & { posicoes: Record<string, { x: number; y: number }> }

export const LARGURA_DO_NODE = 240
export const ALTURA_DO_NODE = 84
/** Subagente, grupo e workflow: menores, para ler como "dentro de" (S3). */
export const LARGURA_DO_SUBAGENTE = 200
export const ALTURA_DO_SUBAGENTE = 64

const DO_SUBAGENTE = new Set<TipoDeNode>(['subagente', 'grupo-subagentes', 'workflow'])
export const tamanhoDoNode = (tipo: TipoDeNode): { largura: number; altura: number } =>
  DO_SUBAGENTE.has(tipo) ? { largura: LARGURA_DO_SUBAGENTE, altura: ALTURA_DO_SUBAGENTE } : { largura: LARGURA_DO_NODE, altura: ALTURA_DO_NODE }

/** Q1 (b), D-015: por pai, os 3 terminados mais recentes como node; os demais num grupo "N terminados". */
export const TERMINADOS_VISIVEIS = 3
/** Q3 (a), D-015: por pai, até 4 trabalhando como node (os mais antigos); do 5º em diante, "+N trabalhando". */
export const TRABALHANDO_VISIVEIS = 4
/** Q2 (a), D-015: subagentes do orquestrador e dos workers. */
export const SESSOES_COM_SUBAGENTES = new Set<'orquestrador' | 'worker'>(['orquestrador', 'worker'])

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
function dicaDoWorker(worker: WorkerDaTask, texto: string, consumo?: ConsumoDaTask): string {
  // Tracker de uso (Q2): a linha de consumo do worker vai na dica; o node não muda de tamanho.
  const doWorker = consumoDoWorker(consumo, worker)
  const comConsumo = doWorker ? `${texto}\n${textoDoWorker(doWorker)}` : texto
  if (!worker.modelo) return comConsumo
  const { id, effort, motivo } = worker.modelo
  const escolha = `${id ?? 'modelo padrão'} · ${rotuloDoEffort(effort)}`
  return `${motivo ? `${escolha}: ${motivo}` : escolha}\n${comConsumo}`
}

// ---- subagentes ----

/** Um node em potencial: um subagente, ou um workflow inteiro (Q4 a, D-015: um node por workflow). */
type ItemDeSubagente = {
  id: string
  tipo: 'subagente' | 'workflow'
  titulo: string
  descricao: string | null
  estado: SubagenteDaSessao['estado']
  pai: string | null
  inicio: number
  fim: number | null
  membros: SubagenteDaSessao[]
}

const ESTADO_DO_SUBAGENTE: Record<SubagenteDaSessao['estado'], { estado: EstadoDoNode; rotulo?: string }> = {
  trabalhando: { estado: 'trabalhando' },
  terminou: { estado: 'feito', rotulo: 'terminou' },
  interrompido: { estado: 'fechado', rotulo: 'interrompido' }
}

/** "45 s", "3 min", "1 h 05 min". */
export function duracao(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} s`
  const min = Math.floor(s / 60)
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}

/** Agentes do mesmo workflow viram um item só; o resto fica como veio. */
function paraItens(lista: SubagenteDaSessao[]): ItemDeSubagente[] {
  const itens: ItemDeSubagente[] = []
  const workflows = new Map<string, SubagenteDaSessao[]>()
  for (const x of lista) {
    if (x.workflow) {
      const membros = workflows.get(x.workflow.id) ?? []
      membros.push(x)
      workflows.set(x.workflow.id, membros)
    } else {
      itens.push({ id: x.id, tipo: 'subagente', titulo: x.tipo, descricao: x.descricao, estado: x.estado, pai: x.pai, inicio: x.inicio, fim: x.fim, membros: [x] })
    }
  }
  for (const [id, membros] of workflows) {
    const trabalhando = membros.filter((m) => m.estado === 'trabalhando').length
    const nome = membros.find((m) => m.workflow?.nome)?.workflow?.nome ?? null
    itens.push({
      id: `wf:${id}`,
      tipo: 'workflow',
      titulo: nome ? `Workflow · ${nome}` : 'Workflow',
      descricao: `${membros.length} ${membros.length === 1 ? 'agente' : 'agentes'}, ${trabalhando} trabalhando`,
      estado: trabalhando ? 'trabalhando' : membros.some((m) => m.estado === 'interrompido') ? 'interrompido' : 'terminou',
      pai: null,
      inicio: Math.min(...membros.map((m) => m.inicio)),
      fim: trabalhando ? null : Math.max(...membros.map((m) => m.fim ?? m.inicio)),
      membros
    })
  }
  return itens
}

const linhaDoMembro = (m: SubagenteDaSessao): string => curto(`${m.tipo}: ${m.descricao ?? 'sem descrição'}`, 120)

function dicaDoItem(item: ItemDeSubagente, agora: number): string {
  if (item.tipo === 'workflow') return [item.titulo, item.descricao, ...item.membros.slice(0, 12).map(linhaDoMembro)].join('\n')
  // Interrompido sem fim conhecido (reaberto da transcrição): sem "começou há", que soaria como se ainda rodasse.
  const tempo =
    item.estado === 'interrompido'
      ? item.fim === null
        ? 'interrompido'
        : `interrompido depois de ${duracao(item.fim - item.inicio)}`
      : item.fim === null
        ? `começou há ${duracao(agora - item.inicio)}`
        : `durou ${duracao(item.fim - item.inicio)}`
  return [item.titulo, curto(item.descricao ?? 'sem descrição', 300), tempo].join('\n')
}

/**
 * Nodes de subagente embaixo do node da sessão (ou do subagente pai, quando ele está no mapa: M5). Por pai, os
 * recolhidos de Q1 e Q3 viram nodes de grupo; os filhos de um recolhido entram no mesmo grupo (M10).
 */
function montarSubagentes(
  nodeDaSessao: string,
  lista: SubagenteDaSessao[],
  alvo: AlvoDoNode,
  agora: number,
  nodes: NodeDoFluxo[],
  ligar: (de: string, para: string) => void
): void {
  const itens = paraItens(lista)
  const ids = new Set(itens.map((i) => i.id))
  const filhosDe = (pai: string | null): ItemDeSubagente[] => itens.filter((i) => (pai === null ? !(i.pai && ids.has(i.pai)) : i.pai === pai))
  const comDescendentes = (grupo: ItemDeSubagente[]): ItemDeSubagente[] => grupo.flatMap((i) => [i, ...comDescendentes(filhosDe(i.id))])

  const grupo = (paiNode: string, sufixo: string, recolhidos: ItemDeSubagente[], titulo: string, estado: EstadoDoNode) => {
    const todos = comDescendentes(recolhidos).flatMap((i) => i.membros)
    const id = `grupo:${paiNode}:${sufixo}`
    const tipos = [...new Set(todos.map((m) => m.tipo))].join(', ')
    nodes.push({ id, tipo: 'grupo-subagentes', titulo, texto: curto(tipos, 90), dica: [titulo, ...todos.slice(0, 20).map(linhaDoMembro)].join('\n'), estado, alvo })
    ligar(paiNode, id)
  }

  const distribuir = (paiNode: string, paiItem: string | null): void => {
    const deste = filhosDe(paiItem)
    const trabalhando = deste.filter((i) => i.estado === 'trabalhando').sort((a, b) => a.inicio - b.inicio)
    const terminados = deste.filter((i) => i.estado !== 'trabalhando').sort((a, b) => (b.fim ?? b.inicio) - (a.fim ?? a.inicio))
    for (const item of [...trabalhando.slice(0, TRABALHANDO_VISIVEIS), ...terminados.slice(0, TERMINADOS_VISIVEIS)]) {
      const id = item.tipo === 'workflow' ? `${item.id}@${nodeDaSessao}` : `sub:${item.id}`
      const { estado, rotulo } = ESTADO_DO_SUBAGENTE[item.estado]
      nodes.push({ id, tipo: item.tipo, titulo: item.titulo, texto: curto(item.descricao ?? 'sem descrição', 90), dica: dicaDoItem(item, agora), estado, ...(rotulo ? { rotuloDoEstado: rotulo } : {}), alvo })
      ligar(paiNode, id)
      if (item.tipo === 'subagente') distribuir(id, item.id)
    }
    const maisTrabalhando = trabalhando.slice(TRABALHANDO_VISIVEIS)
    if (maisTrabalhando.length) grupo(paiNode, 'trabalhando', maisTrabalhando, `+${maisTrabalhando.length} trabalhando`, 'trabalhando')
    const maisTerminados = terminados.slice(TERMINADOS_VISIVEIS)
    if (maisTerminados.length) grupo(paiNode, 'terminados', maisTerminados, `${maisTerminados.length} ${maisTerminados.length === 1 ? 'terminado' : 'terminados'}`, 'feito')
  }

  distribuir(nodeDaSessao, null)
}

type SessaoDoFluxo = Pick<Sessao, 'id' | 'estado' | 'subagentes'> & Partial<Pick<Sessao, 'origem' | 'papelNoApp' | 'conversa' | 'atualizadaEm' | 'abertura'>>

type Abertura = NonNullable<Sessao['abertura']>

/**
 * Decisão 79: o modo **atual** da conversa e, quando o processo abriu com modelo e effort, os dois ("Econômico · Opus
 * 5.5 · low"). Conversa sem modo: "Orquestrador", como antes (M12).
 */
function tituloDoOrquestrador(task: TaskCartao, abertura: Abertura | null): string {
  if (!task.gasto) return 'Orquestrador'
  const partes = [ROTULO_DO_GASTO[task.gasto]]
  if (abertura?.modelo && abertura.effort) partes.push(rotuloDoModelo(abertura.modelo), abertura.effort)
  return partes.join(' · ')
}

/** "modo Econômico · claude-opus-5-5 · effort low"; se o processo abriu noutro modo, a linha de quando ele passa ao novo. */
function dicaDoOrquestrador(task: TaskCartao, abertura: Abertura | null, texto: string): string {
  if (!task.gasto) return texto
  const linhas = [`modo ${ROTULO_DO_GASTO[task.gasto]} · ${abertura?.modelo ?? 'modelo padrão'} · ${rotuloDoEffort(abertura?.effort ?? null)}`]
  if (abertura?.gasto && abertura.gasto !== task.gasto) {
    linhas.push(`abriu em ${ROTULO_DO_GASTO[abertura.gasto]}; passa a ${ROTULO_DO_GASTO[task.gasto]} quando for retomado`)
  }
  return [...linhas, texto].join('\n')
}

/**
 * Sessão cujos subagentes ficam embaixo do orquestrador. A ligada à task; sem ela (o terminal encerrou, ou o app foi
 * reaberto: a task só se liga a terminal vivo, por causa dos avisos), o último terminal do app aberto como
 * orquestrador da conversa da task, para mostrar o que já aconteceu (M6, AT-S04). Não muda a ligação da task.
 */
function sessaoDoOrquestrador(task: TaskCartao, sessoes: SessaoDoFluxo[]): string | null {
  if (task.orquestrador) return task.orquestrador
  if (!task.conversa) return null
  const daConversa = sessoes.filter((s) => s.origem === 'app' && s.papelNoApp === 'orquestrador' && s.conversa === task.conversa)
  return daConversa.sort((a, b) => (b.atualizadaEm ?? 0) - (a.atualizadaEm ?? 0))[0]?.id ?? null
}

/** `consumo`: o do tracker de uso para esta task (a dica de cada worker ganha a linha de consumo). */
export function montarFluxo(task: TaskCartao, sessoes: SessaoDoFluxo[], agora: number = Date.now(), consumo?: ConsumoDaTask): Fluxo {
  const nodes: NodeDoFluxo[] = []
  const setas: SetaDoFluxo[] = []
  const ligar = (de: string, para: string) => setas.push({ id: `${de}->${para}`, de, para })
  const estadoVivo = new Map(sessoes.map((s) => [s.id, s.estado]))
  const subagentesDe = new Map(sessoes.map((s) => [s.id, s.subagentes ?? []]))
  /** Subagentes da sessão, depois dos agentes: o orquestrador e os workers ficam primeiro na lista de nodes. */
  const pendentes: [string, string, AlvoDoNode][] = []
  const viva = { has: (id: string) => estadoVivo.has(id) }

  const orquestradorAberto = task.orquestrador !== null && viva.has(task.orquestrador)
  const textoDoOrquestrador = task.estrategia ? task.estrategia.rotulo : task.estado === 'proposta' ? 'Esperando a confirmação' : 'Sem estratégia'
  const doOrquestrador = sessaoDoOrquestrador(task, sessoes)
  const abertura = (doOrquestrador ? sessoes.find((s) => s.id === doOrquestrador)?.abertura : null) ?? null
  nodes.push({
    id: 'orquestrador',
    tipo: 'orquestrador',
    titulo: tituloDoOrquestrador(task, abertura),
    texto: textoDoOrquestrador,
    dica: dicaDoOrquestrador(task, abertura, textoDoOrquestrador),
    estado: estadoDoOrquestrador(task, orquestradorAberto ? (estadoVivo.get(task.orquestrador as string) ?? null) : null),
    alvo: orquestradorAberto ? { tipo: 'sessao', sessao: task.orquestrador as string } : null
  })
  if (SESSOES_COM_SUBAGENTES.has('orquestrador') && doOrquestrador) pendentes.push(['orquestrador', doOrquestrador, orquestradorAberto ? { tipo: 'sessao', sessao: doOrquestrador } : null])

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
      dica: dicaDoWorker(worker, texto, consumo),
      estado,
      alvo: aberto ? { tipo: 'sessao', sessao: worker.sessao as string } : null
    })
    ligar('orquestrador', id)
    if (SESSOES_COM_SUBAGENTES.has('worker') && worker.sessao) pendentes.push([id, worker.sessao, aberto ? { tipo: 'sessao', sessao: worker.sessao } : null])
  }

  // Clicar no subagente abre a sessão que o disparou, quando aberta (S2). Sessão sem subagentes: nada muda (M9).
  for (const [nodeDaSessao, sessao, alvo] of pendentes) {
    const lista = subagentesDe.get(sessao) ?? []
    if (lista.length) montarSubagentes(nodeDaSessao, lista, alvo, agora, nodes, ligar)
  }

  return { nodes, setas }
}

/** Posições de cima para baixo. Recalculadas a cada mudança: o mapa só mostra, ninguém arrasta. */
export function posicionar(fluxo: Fluxo): Posicionado {
  const grafo = new dagre.graphlib.Graph()
  grafo.setGraph({ rankdir: 'TB', nodesep: 36, ranksep: 64 })
  grafo.setDefaultEdgeLabel(() => ({}))
  for (const node of fluxo.nodes) {
    const { largura, altura } = tamanhoDoNode(node.tipo)
    grafo.setNode(node.id, { width: largura, height: altura })
  }
  for (const seta of fluxo.setas) grafo.setEdge(seta.de, seta.para)
  dagre.layout(grafo)
  const posicoes: Posicionado['posicoes'] = {}
  for (const node of fluxo.nodes) {
    const { x, y } = grafo.node(node.id)
    const { largura, altura } = tamanhoDoNode(node.tipo)
    posicoes[node.id] = { x: x - largura / 2, y: y - altura / 2 }
  }
  return { ...fluxo, posicoes }
}
