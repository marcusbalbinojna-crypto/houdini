// Ponte entre o cartão do kanban e o orquestrador (DESIGN_KANBAN_DE_PROJETOS, Decisões 122 e 123): o pedido que a
// Nova conversa abre preenchido e o andamento da conversa que o cartão guardou, lido do retrato que a tela já recebe.
// Puro: nada aqui abre conversa nem lê o registro.
import { type CartaoDoKanban, LIMITE_DA_DESCRICAO, ROTULO_DA_PRIORIDADE } from './kanban'
import type { Andamento, ConversaSemTask, TaskCartao } from './protocolo'

/** O mesmo limite do pedido da Nova conversa (`LIMITE_DO_TEXTO` do main, `maxLength` do campo). */
export const LIMITE_DO_PEDIDO = LIMITE_DA_DESCRICAO

/**
 * O pedido montado do cartão: o título na primeira linha; uma linha em branco; a descrição; "Entregas:" com `- [x]` e
 * `- [ ]`; prioridade, prazo (DD/MM/AAAA) e etiquetas. Campo vazio não escreve nada. Cortado em 20 000 caracteres.
 */
export function pedidoDoCartao(cartao: CartaoDoKanban): string {
  const blocos: string[] = [cartao.titulo.trim()]
  const descricao = cartao.descricao.trim()
  if (descricao) blocos.push(descricao)
  const entregas = cartao.entregas ?? []
  if (entregas.length) blocos.push(['Entregas:', ...entregas.map((e) => `- [${e.feita ? 'x' : ' '}] ${e.texto}`)].join('\n'))
  const extras: string[] = []
  if (cartao.prioridade) extras.push(`Prioridade: ${ROTULO_DA_PRIORIDADE[cartao.prioridade].toLowerCase()}`)
  if (cartao.prazo) {
    const [ano, mes, dia] = cartao.prazo.split('-')
    extras.push(`Prazo: ${dia}/${mes}/${ano}`)
  }
  if (cartao.etiquetas?.length) extras.push(`Etiquetas: ${cartao.etiquetas.join(', ')}`)
  if (extras.length) blocos.push(extras.join('\n'))
  return blocos.join('\n\n').slice(0, LIMITE_DO_PEDIDO)
}

/** Do mais urgente para o menos: o andamento que a etiqueta mostra quando a conversa tem várias tasks. */
const URGENCIA: readonly Andamento[] = ['esperando', 'a-confirmar', 'em-andamento', 'na-fila', 'parada', 'concluida']

export type AndamentoDaConversa =
  /** `tasks`: quantas tasks da conversa existem (a etiqueta diz "· 3 tasks" quando passa de uma). */
  | { tipo: 'tasks'; andamento: Andamento; tasks: number; sessao: string | null }
  /** A conversa está aberta e o orquestrador ainda não propôs task. */
  | { tipo: 'sem-task'; sessao: string | null }
  /** Nem task nem conversa no retrato: ele ainda não chegou, ou a conversa saiu do registro. */
  | { tipo: 'nao-encontrada'; sessao: null }

type TaskDaPonte = Pick<TaskCartao, 'projetoId' | 'conversa' | 'andamento' | 'estado' | 'orquestrador'>
type ConversaDaPonte = Pick<ConversaSemTask, 'projetoId' | 'id' | 'sessao'>

/**
 * O andamento da conversa `conversa` do projeto `projetoId`, pelo retrato (Decisão 123). Com tasks, o mais urgente
 * entre elas; task concluída ou cancelada conta como concluída. `sessao`: a do orquestrador, quando o retrato a tem.
 */
export function andamentoDaConversa(
  tasks: readonly TaskDaPonte[],
  conversas: readonly ConversaDaPonte[],
  projetoId: string,
  conversa: string
): AndamentoDaConversa {
  const daConversa = tasks.filter((t) => t.projetoId === projetoId && t.conversa === conversa)
  if (daConversa.length) {
    const andamentos = daConversa.map((t) => (t.estado === 'concluida' || t.estado === 'cancelada' ? 'concluida' : t.andamento))
    const andamento = URGENCIA.find((a) => andamentos.includes(a)) ?? 'parada'
    const sessao = daConversa.find((t) => t.orquestrador)?.orquestrador ?? null
    return { tipo: 'tasks', andamento, tasks: daConversa.length, sessao }
  }
  const aberta = conversas.find((c) => c.projetoId === projetoId && c.id === conversa)
  if (aberta) return { tipo: 'sem-task', sessao: aberta.sessao }
  return { tipo: 'nao-encontrada', sessao: null }
}
