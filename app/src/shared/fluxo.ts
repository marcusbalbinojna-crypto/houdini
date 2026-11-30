// Mapa de uma task, calculado do registro e das sessões: só os agentes, o orquestrador e os workers dele, e os
// subagentes que cada um disparou (frente 4), com o estado de cada um. Decisões, perguntas, pedido e entrega não são
// nodes: ficam nos cartões e na faixa de cima do mapa (`faixaDaTask`). Sem estado próprio.
import { ROTULO_DO_GASTO } from './gasto'
import { resumoDoModoOpencode } from './modoOpencode'
import { rotuloDoEffort, rotuloDoModelo } from './modelos'
import type { EstadoDoWorker, Sessao, TaskCartao, WorkerDaTask } from './protocolo'
import { apresentarWorker } from './resumoDoWorker'
import { type ConsumoDaTask, type ContextoDaSessao, consumoDoWorker, dicaDoContexto, rotuloDoContexto, textoDoWorker } from './uso'
import type { SubagenteDaSessao } from './subagentes'

export type EstadoDoNode = 'trabalhando' | 'esperando' | 'parado' | 'feito' | 'fechado'

export type TipoDeNode = 'orquestrador' | 'worker' | 'subagente' | 'grupo-subagentes' | 'workflow'

/** Clicar num node abre a conversa da sessão dele; decisões abrem pela faixa, não por node. */
export type AlvoDoNode = { tipo: 'sessao'; sessao: string } | null

export type NodeDoFluxo = {
  id: string
  tipo: TipoDeNode
  titulo: string
  /** Worker com papel: agente, modelo e effort numa linha menor embaixo do título (o título é o papel). */
  detalhe?: string
  /** Vazio: o node não mostra a linha (worker parado cujo resumo só repetiria o título). */
  texto: string
  /** O texto é um marcador ("Começando…"), não um resumo: em tom apagado. */
  textoApagado?: boolean
  /** Dica ao passar o mouse ou focar: o texto e, no worker com modelo conhecido, o id, o effort e o motivo (Decisões 37 e 41). */
  dica: string
  estado: EstadoDoNode
  /**
   * Rótulo do estado quando difere do padrão: "terminou" e "interrompido" nos subagentes (Decisão 46); "encerrada"
   * no agente cuja sessão teve o processo terminado, como na lista de Conversas.
   */
  rotuloDoEstado?: string
  /** Subagente ainda trabalhando: quando começou, para a dica dizer "começou há" pelo relógio da tela (`dicaNoMomento`). */
  comecouEm?: number
  /** Orquestrador e worker do Claude com statusline: "ctx 37%" discreto na cabeça do node (a frase inteira vai na dica). */
  contexto?: string
  /** Orquestrador de conversa no Modo OpenCode: a logo na cabeça do node, ao lado do tipo. */
  opencode?: boolean
  alvo: AlvoDoNode
}

export type SetaDoFluxo = { id: string; de: string; para: string }

export type Fluxo = { nodes: NodeDoFluxo[]; setas: SetaDoFluxo[] }

/** `largura` e `altura`: o retângulo que todos os nodes ocupam, com o canto de cima à esquerda em 0, 0. */
export type Posicionado = Fluxo & { posicoes: Record<string, { x: number; y: number }>; largura: number; altura: number }

export const LARGURA_DO_NODE = 240
export const ALTURA_DO_NODE = 84
/** O worker tem uma linha a mais (agente, modelo e effort embaixo do papel) e o resumo em até duas linhas. */
export const ALTURA_DO_WORKER = 112
/** Subagente, grupo e workflow: menores, para ler como "dentro de" (S3). */
export const LARGURA_DO_SUBAGENTE = 200
export const ALTURA_DO_SUBAGENTE = 64

const DO_SUBAGENTE = new Set<TipoDeNode>(['subagente', 'grupo-subagentes', 'workflow'])
export const tamanhoDoNode = (tipo: TipoDeNode): { largura: number; altura: number } =>
  DO_SUBAGENTE.has(tipo)
    ? { largura: LARGURA_DO_SUBAGENTE, altura: ALTURA_DO_SUBAGENTE }
    : { largura: LARGURA_DO_NODE, altura: tipo === 'worker' ? ALTURA_DO_WORKER : ALTURA_DO_NODE }

/** Q1 (b), D-015: por pai, os 3 terminados mais recentes como node; os demais num grupo "N terminados". */
export const TERMINADOS_VISIVEIS = 3
/** Q3 (a), D-015: por pai, até 4 trabalhando como node (os mais antigos); do 5º em diante, "+N trabalhando". */
export const TRABALHANDO_VISIVEIS = 4
/** Q2 (a), D-015: subagentes do orquestrador e dos workers. */
export const SESSOES_COM_SUBAGENTES = new Set<'orquestrador' | 'worker'>(['orquestrador', 'worker'])

type SessaoDoFluxo = Pick<Sessao, 'id' | 'estado' | 'subagentes'> &
  Partial<Pick<Sessao, 'origem' | 'papelNoApp' | 'conversa' | 'atualizadaEm' | 'abertura' | 'encerrada' | 'fechada' | 'contexto'>>

function estadoDaSessao(estado: EstadoDoWorker | null): EstadoDoNode {
  if (estado === 'working') return 'trabalhando'
  if (estado === 'waiting' || estado === 'blocked') return 'esperando'
  if (estado === 'done') return 'parado'
  return 'fechado'
}

/**
 * Estado da sessão como a lista de Conversas mostra (DEFINE_ORQUESTRADOR_TERMINAL M3): processo terminado é
 * "encerrada" e sessão que saiu do Orca é "fechada", mesmo com `estado` ainda gravado como `working` (o processo pode
 * morrer no meio do trabalho). As duas ficam com a lâmpada de fechado; "fechada" é o rótulo padrão desse estado.
 */
function estadoVisivel(sessao: SessaoDoFluxo, reserva: EstadoDoWorker | null): { estado: EstadoDoNode; rotulo?: string } {
  if (sessao.encerrada) return { estado: 'fechado', rotulo: 'encerrada' }
  if (sessao.fechada) return { estado: 'fechado' }
  return { estado: estadoDaSessao(sessao.estado ?? reserva) }
}

const curto = (texto: string, limite = 140): string => (texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto)

/**
 * O orquestrador espera o Marcus quando há decisão sem resposta, ou a task ainda está a confirmar (a lista de tasks
 * mostra a lâmpada âmbar), e ele não está trabalhando; task concluída fica como feita.
 */
function estadoDoOrquestrador(task: TaskCartao, daSessao: EstadoDoNode): EstadoDoNode {
  if (daSessao === 'trabalhando' || daSessao === 'esperando') return daSessao
  if (task.estado === 'concluida') return 'feito'
  if (task.estado === 'proposta' || task.decisoes.some((d) => !d.erro && !d.resposta)) return 'esperando'
  return daSessao
}

/**
 * "claude-haiku-5-5 · effort low: motivo" na primeira linha, o texto do node na segunda. Título cortado no node: o
 * inteiro vem antes de tudo (`tituloInteiro`).
 */
function dicaDoWorker(worker: WorkerDaTask, texto: string, consumo?: ConsumoDaTask, tituloInteiro?: string): string {
  // Tracker de uso (Q2): a linha de consumo do worker vai na dica; o node não muda de tamanho.
  const doWorker = consumoDoWorker(consumo, worker)
  const consumoDele = doWorker ? textoDoWorker(doWorker) : ''
  const escolha = worker.modelo ? `${worker.modelo.id ?? 'modelo padrão'} · ${rotuloDoEffort(worker.modelo.effort)}` : ''
  const doModelo = worker.modelo?.motivo ? `${escolha}: ${worker.modelo.motivo}` : escolha
  // Texto vazio (o resumo só repetiria o título) não deixa linha em branco na dica.
  return [tituloInteiro ?? '', doModelo, texto, consumoDele].filter(Boolean).join('\n')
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

const comecouHa = (inicio: number, agora: number): string => `começou há ${duracao(agora - inicio)}`

function dicaDoItem(item: ItemDeSubagente, agora: number): string {
  if (item.tipo === 'workflow') return [item.titulo, item.descricao, ...item.membros.slice(0, 12).map(linhaDoMembro)].join('\n')
  // Interrompido sem fim conhecido (reaberto da transcrição): sem "começou há", que soaria como se ainda rodasse.
  const tempo =
    item.estado === 'interrompido'
      ? item.fim === null
        ? 'interrompido'
        : `interrompido depois de ${duracao(item.fim - item.inicio)}`
      : item.fim === null
        ? comecouHa(item.inicio, agora)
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
      // O id leva o node da sessão, como o do workflow: o mesmo agente nunca repete id de node no mapa.
      const id = item.tipo === 'workflow' ? `${item.id}@${nodeDaSessao}` : `sub:${item.id}@${nodeDaSessao}`
      const { estado, rotulo } = ESTADO_DO_SUBAGENTE[item.estado]
      const rodando = item.tipo === 'subagente' && item.estado === 'trabalhando' && item.fim === null
      nodes.push({
        id,
        tipo: item.tipo,
        titulo: item.titulo,
        texto: curto(item.descricao ?? 'sem descrição', 90),
        dica: dicaDoItem(item, agora),
        estado,
        ...(rotulo ? { rotuloDoEstado: rotulo } : {}),
        ...(rodando ? { comecouEm: item.inicio } : {}),
        alvo
      })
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
  const opencode = task.opencode ? [`Modo OpenCode: ${resumoDoModoOpencode()}`] : []
  if (!task.gasto) return [...opencode, texto].join('\n')
  const linhas = [`modo ${ROTULO_DO_GASTO[task.gasto]} · ${abertura?.modelo ?? 'modelo padrão'} · ${rotuloDoEffort(abertura?.effort ?? null)}`]
  if (abertura?.gasto && abertura.gasto !== task.gasto) {
    linhas.push(`abriu em ${ROTULO_DO_GASTO[abertura.gasto]}; passa a ${ROTULO_DO_GASTO[task.gasto]} quando for retomado`)
  }
  return [...linhas, ...opencode, texto].join('\n')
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

/** O contexto usado, só com dado (sessão viva do Claude que já mandou statusline): o rótulo e a linha a mais na dica. */
const comContexto = (c: ContextoDaSessao | null | undefined, dica: string): Pick<NodeDoFluxo, 'contexto' | 'dica'> =>
  c ? { contexto: rotuloDoContexto(c), dica: `${dica}\n${dicaDoContexto(c)}` } : { dica }

/** A sessão do orquestrador no retrato, como `montarFluxo` acha: para a faixa saber que conversa abrir. */
export function alvoDoOrquestrador(task: TaskCartao, sessoes: SessaoDoFluxo[]): AlvoDoNode {
  const id = sessaoDoOrquestrador(task, sessoes)
  return id && sessoes.some((s) => s.id === id) ? { tipo: 'sessao', sessao: id } : null
}

/** `consumo`: o do tracker de uso para esta task (a dica de cada worker ganha a linha de consumo). */
export function montarFluxo(task: TaskCartao, sessoes: SessaoDoFluxo[], agora: number = Date.now(), consumo?: ConsumoDaTask): Fluxo {
  const nodes: NodeDoFluxo[] = []
  const setas: SetaDoFluxo[] = []
  const ligar = (de: string, para: string) => setas.push({ id: `${de}->${para}`, de, para })
  const daSessao = new Map(sessoes.map((s) => [s.id, s]))
  /** Subagentes da sessão, depois dos agentes: o orquestrador e os workers ficam primeiro na lista de nodes. */
  const pendentes: [string, string, AlvoDoNode][] = []
  // Cada sessão mostra os subagentes uma vez só, embaixo do primeiro agente que a tem: o registro gera dois workers
  // na mesma sessão quando o mesmo worker é registrado de novo (chave com sufixo, mesma sessão).
  const jaPendurada = new Set<string>()
  const pendurar = (nodeDaSessao: string, sessao: string, alvo: AlvoDoNode) => {
    if (jaPendurada.has(sessao)) return
    jaPendurada.add(sessao)
    pendentes.push([nodeDaSessao, sessao, alvo])
  }
  // Ids de node únicos mesmo com chave de worker repetida (o React Flow exige).
  const usados = new Set<string>(['orquestrador'])
  const idUnico = (base: string): string => {
    let id = base
    for (let n = 2; usados.has(id); n++) id = `${base}~${n}`
    usados.add(id)
    return id
  }

  const ligada = task.orquestrador !== null ? daSessao.get(task.orquestrador) : undefined
  const textoDoOrquestrador = task.estrategia ? task.estrategia.rotulo : task.estado === 'proposta' ? 'Esperando a confirmação' : 'Sem estratégia'
  const doOrquestrador = sessaoDoOrquestrador(task, sessoes)
  const sessaoDoOrq = doOrquestrador ? daSessao.get(doOrquestrador) : undefined
  // A conversa do orquestrador abre (para ler) sempre que a sessão dele está no retrato, também depois de reabrir o
  // app, quando a task já não está ligada a ela: o worker encerrado abre do mesmo jeito.
  const alvoDoOrq: AlvoDoNode = sessaoDoOrq ? { tipo: 'sessao', sessao: sessaoDoOrq.id } : null
  // O estado vem só da sessão ligada à task: a da conversa, sem ligação, pode estar cuidando de outra task da fila.
  const visivel = ligada ? estadoVisivel(ligada, null) : { estado: 'fechado' as const, rotulo: sessaoDoOrq?.encerrada ? 'encerrada' : undefined }
  const estadoDoOrq = estadoDoOrquestrador(task, visivel.estado)
  nodes.push({
    id: 'orquestrador',
    tipo: 'orquestrador',
    titulo: tituloDoOrquestrador(task, sessaoDoOrq?.abertura ?? null),
    texto: textoDoOrquestrador,
    ...comContexto(sessaoDoOrq?.contexto, dicaDoOrquestrador(task, sessaoDoOrq?.abertura ?? null, textoDoOrquestrador)),
    estado: estadoDoOrq,
    ...(estadoDoOrq === 'fechado' && visivel.rotulo ? { rotuloDoEstado: visivel.rotulo } : {}),
    ...(task.opencode ? { opencode: true } : {}),
    alvo: alvoDoOrq
  })
  if (SESSOES_COM_SUBAGENTES.has('orquestrador') && doOrquestrador) pendurar('orquestrador', doOrquestrador, alvoDoOrq)

  for (const worker of task.workers) {
    const id = idUnico(`worker:${worker.chave}`)
    const sessao = worker.sessao !== null ? daSessao.get(worker.sessao) : undefined
    const doWorker: { estado: EstadoDoNode; rotulo?: string } = sessao ? estadoVisivel(sessao, worker.estado) : { estado: 'fechado' }
    let estado = doWorker.estado
    if (worker.entrega && estado !== 'trabalhando' && estado !== 'esperando') estado = 'feito'
    // Título e resumo da mesma fonte que a lista e o painel usam (resumoDoWorker.ts).
    const apresentacao = apresentarWorker(worker)
    const texto = curto(apresentacao.resumo)
    const cortado = apresentacao.tituloInteiro !== apresentacao.titulo ? apresentacao.tituloInteiro : undefined
    // Sessão encerrada continua clicável: a conversa é legível, só não recebe tecla.
    const alvo: AlvoDoNode = sessao ? { tipo: 'sessao', sessao: sessao.id } : null
    nodes.push({
      id,
      tipo: 'worker',
      titulo: apresentacao.titulo,
      ...(apresentacao.detalhe ? { detalhe: apresentacao.detalhe } : {}),
      texto,
      ...(apresentacao.origemDoResumo === 'comecando' ? { textoApagado: true } : {}),
      ...comContexto(sessao?.contexto, dicaDoWorker(worker, texto, consumo, cortado)),
      estado,
      ...(estado === 'fechado' && doWorker.rotulo ? { rotuloDoEstado: doWorker.rotulo } : {}),
      alvo
    })
    ligar('orquestrador', id)
    if (SESSOES_COM_SUBAGENTES.has('worker') && worker.sessao) pendurar(id, worker.sessao, alvo)
  }

  // Clicar no subagente abre a sessão que o disparou, quando ela está no retrato (S2). Sessão sem subagentes: nada muda (M9).
  for (const [nodeDaSessao, sessao, alvo] of pendentes) {
    const lista = daSessao.get(sessao)?.subagentes ?? []
    if (lista.length) montarSubagentes(nodeDaSessao, lista, alvo, agora, nodes, ligar)
  }

  return { nodes, setas }
}

/**
 * A dica no instante `agora`: o "começou há" do subagente que ainda trabalha anda com o relógio da tela, sem refazer o
 * mapa (o estado só chega quando o retrato muda, e o relógio não conta como mudança).
 */
export function dicaNoMomento(node: Pick<NodeDoFluxo, 'dica' | 'comecouEm'>, agora: number): string {
  if (node.comecouEm === undefined) return node.dica
  return [...node.dica.split('\n').slice(0, -1), comecouHa(node.comecouEm, agora)].join('\n')
}

/** Um botão da faixa de cima do mapa: uma decisão (pendente ou respondida), ou a conversa da task a confirmar. */
export type ItemDaFaixa = { tipo: 'decisao'; id: string; rotulo: string } | { tipo: 'conversa'; sessao: string; rotulo: string }

/**
 * O que a faixa de cima do mapa oferece. Esperando o Marcus: as decisões sem resposta (a confirmação da task com esse
 * nome) e, na task a confirmar que não tem cartão de confirmação aberto, a conversa do orquestrador. Respondidas: as
 * demais, para reler a pergunta e a resposta.
 */
export function faixaDaTask(task: Pick<TaskCartao, 'estado' | 'decisoes'>, alvo: AlvoDoNode): { esperando: ItemDaFaixa[]; respondidas: ItemDaFaixa[] } {
  const validas = task.decisoes.filter((d) => !d.erro)
  const esperando: ItemDaFaixa[] = validas
    .filter((d) => !d.resposta)
    .map((d) => ({ tipo: 'decisao', id: d.id, rotulo: d.tipo === 'confirmar-task' ? 'Confirmar a task' : d.id }))
  const confirmacaoAberta = validas.some((d) => d.tipo === 'confirmar-task' && !d.resposta)
  if (task.estado === 'proposta' && !confirmacaoAberta && alvo) esperando.push({ tipo: 'conversa', sessao: alvo.sessao, rotulo: 'Confirmar na conversa' })
  const respondidas: ItemDaFaixa[] = validas.filter((d) => d.resposta).map((d) => ({ tipo: 'decisao', id: d.id, rotulo: d.id }))
  return { esperando, respondidas }
}

// ---- posições ----

/** Recuo de cada nível da lista de subagentes; o tronco que liga o pai aos filhos corre a `TRONCO` px da esquerda do pai. */
export const RECUO_DA_LISTA = 36
export const TRONCO = 16
const ENTRE_LINHAS = 12
const ABAIXO_DO_AGENTE = 24
const AO_LADO_DO_ORQUESTRADOR = 40
const ENTRE_WORKERS = 36
/** Do fim do orquestrador (com a lista dele) ao topo dos workers. */
export const ENTRE_NIVEIS = 64

/** Por onde a seta sai do pai e entra no filho: os subagentes ficam numa lista, ligados por um tronco ao lado. */
export type Ligacao = { de: 'baixo' | 'tronco' | 'lado'; para: 'topo' | 'esquerda' }

export function ligacaoDaSeta(de: TipoDeNode, para: TipoDeNode): Ligacao {
  if (!DO_SUBAGENTE.has(para)) return { de: 'baixo', para: 'topo' }
  return { de: de === 'orquestrador' ? 'lado' : 'tronco', para: 'esquerda' }
}

/**
 * Posições, recalculadas a cada mudança: o mapa só mostra, ninguém arrasta. Os workers ficam lado a lado embaixo do
 * orquestrador. Os subagentes de cada agente ficam numa lista vertical, um embaixo do outro e recuados por nível
 * (o neto embaixo do filho), embaixo do worker ou ao lado do orquestrador, para não ficarem entre ele e os workers.
 * Assim a largura cresce com o número de workers, não com o de subagentes (problema E da revisão: 6376 px para 3
 * workers com 9 subagentes cada, numa fileira só).
 */
export function posicionar(fluxo: Fluxo): Posicionado {
  const tipo = new Map(fluxo.nodes.map((n) => [n.id, n.tipo]))
  const filhos = new Map<string, string[]>()
  for (const seta of fluxo.setas) filhos.set(seta.de, [...(filhos.get(seta.de) ?? []), seta.para])
  const ehSubagente = (id: string) => DO_SUBAGENTE.has(tipo.get(id) as TipoDeNode)
  /** A lista de subagentes embaixo de `pai`, em pré-ordem (o filho seguido dos netos), com o nível de cada um. */
  const lista = (pai: string, nivel = 0): [string, number][] => (filhos.get(pai) ?? []).filter(ehSubagente).flatMap((f): [string, number][] => [[f, nivel], ...lista(f, nivel + 1)])
  const larguraDa = (l: [string, number][]) => Math.max(0, ...l.map(([, nivel]) => nivel * RECUO_DA_LISTA + LARGURA_DO_SUBAGENTE))
  const alturaDa = (l: [string, number][]) => (l.length ? l.length * ALTURA_DO_SUBAGENTE + (l.length - 1) * ENTRE_LINHAS : 0)
  const posicoes: Posicionado['posicoes'] = {}
  const empilhar = (l: [string, number][], x: number, y: number) =>
    l.forEach(([id, nivel], i) => {
      posicoes[id] = { x: x + nivel * RECUO_DA_LISTA, y: y + i * (ALTURA_DO_SUBAGENTE + ENTRE_LINHAS) }
    })

  const doOrquestrador = tipo.has('orquestrador') ? lista('orquestrador') : []
  const alturaDoOrquestrador = Math.max(ALTURA_DO_NODE, alturaDa(doOrquestrador))
  const workers = (filhos.get('orquestrador') ?? []).filter((id) => tipo.get(id) === 'worker')
  const blocos = workers.map((id) => {
    const l = lista(id)
    return { id, l, largura: Math.max(LARGURA_DO_NODE, l.length ? RECUO_DA_LISTA + larguraDa(l) : 0) }
  })
  const fileira = blocos.reduce((soma, b) => soma + b.largura, 0) + ENTRE_WORKERS * Math.max(0, blocos.length - 1)

  // O orquestrador fica centrado sobre a fileira de workers; a lista dele, à direita.
  if (tipo.has('orquestrador')) {
    const x = fileira / 2 - LARGURA_DO_NODE / 2
    posicoes.orquestrador = { x, y: 0 }
    empilhar(doOrquestrador, x + LARGURA_DO_NODE + AO_LADO_DO_ORQUESTRADOR, 0)
  }
  const yDosWorkers = alturaDoOrquestrador + ENTRE_NIVEIS
  let x = 0
  for (const bloco of blocos) {
    posicoes[bloco.id] = { x, y: yDosWorkers }
    empilhar(bloco.l, x + RECUO_DA_LISTA, yDosWorkers + ALTURA_DO_WORKER + ABAIXO_DO_AGENTE)
    x += bloco.largura + ENTRE_WORKERS
  }

  // Node sem caminho até um agente (não acontece hoje): numa fileira embaixo de tudo, para nunca ficar sem posição.
  const soltos = fluxo.nodes.filter((n) => !posicoes[n.id])
  if (soltos.length) {
    const y = Math.max(...Object.entries(posicoes).map(([id, p]) => p.y + tamanhoDoNode(tipo.get(id) as TipoDeNode).altura)) + ENTRE_NIVEIS
    let xSolto = 0
    for (const n of soltos) {
      posicoes[n.id] = { x: xSolto, y }
      xSolto += tamanhoDoNode(n.tipo).largura + ENTRE_WORKERS
    }
  }

  // O canto de cima à esquerda em 0, 0 (o orquestrador pode passar da fileira dos dois lados).
  const caixas = fluxo.nodes.map((n) => ({ ...posicoes[n.id], ...tamanhoDoNode(n.tipo) }))
  const minX = Math.min(0, ...caixas.map((c) => c.x))
  const minY = Math.min(0, ...caixas.map((c) => c.y))
  for (const id of Object.keys(posicoes)) posicoes[id] = { x: posicoes[id].x - minX, y: posicoes[id].y - minY }
  const largura = caixas.length ? Math.max(...caixas.map((c) => c.x + c.largura)) - minX : 0
  const altura = caixas.length ? Math.max(...caixas.map((c) => c.y + c.altura)) - minY : 0
  return { ...fluxo, posicoes, largura, altura }
}
