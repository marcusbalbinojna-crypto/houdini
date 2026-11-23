// Quadro: uma coluna por andamento da task. Serve para qualquer task, com ou sem SDD;
// a fase do SDD, quando existe, é só uma etiqueta no cartão.
import type { ConversaSemTask, EstadoQuadro, TaskCartao } from '../src/protocol.ts'
import { type Acoes, desenharCartao } from './cartao.ts'
import { ESTADOS, botao, el, haQuanto } from './estilo.ts'

const COLUNAS: [TaskCartao['andamento'], string, string][] = [
  ['a-confirmar', 'A confirmar', 'Proposta esperando o seu ok'],
  ['esperando', 'Esperando você', 'Tem decisão sem resposta ou sessão travada'],
  ['em-andamento', 'Em andamento', 'Orquestrador ou worker trabalhando'],
  ['parada', 'Parada', 'Confirmada, mas ninguém está trabalhando nela'],
  ['concluida', 'Concluída', 'Fechada pelo orquestrador']
]

function tituloDeSecao(rotulo: string, quantidade: number, dica: string): HTMLElement {
  const titulo = el('h2', 'titulo-secao')
  titulo.title = dica
  titulo.append(el('span', '', rotulo), el('span', 'apagado', String(quantidade)))
  return titulo
}

/** Conversa aberta que ainda não virou task: o orquestrador está lendo o pedido. */
function desenharConversa(conversa: ConversaSemTask, agora: number, acoes: Acoes): HTMLElement {
  const cartao = el('article', 'cartao conversa')
  cartao.append(el('div', 'titulo', `Conversa ${conversa.id}`))
  cartao.append(el('div', '', conversa.pedido))
  const situacao = conversa.sessao
    ? conversa.sessao.estado === 'working'
      ? 'O orquestrador está lendo o pedido. A proposta da task aparece aqui quando ele terminar.'
      : `Orquestrador ${ESTADOS[conversa.sessao.estado] ?? conversa.sessao.estado}, ainda sem proposta de task.`
    : 'A sessão desta conversa não está aberta e ela ainda não tem task.'
  cartao.append(el('div', 'apagado', `${situacao} Aberta ${haQuanto(agora - Date.parse(conversa.iniciadaEm))}.`))
  if (conversa.sessao) {
    const sessao = conversa.sessao
    const linha = el('div', 'linha')
    linha.append(botao('Conversar', 'discreto', () => acoes.irPara(sessao.terminalId)))
    cartao.append(linha)
  }
  return cartao
}

export function desenharQuadro(
  tasks: TaskCartao[],
  conversas: ConversaSemTask[],
  estado: EstadoQuadro,
  acoes: Acoes
): HTMLElement {
  const quadro = el('section', 'quadro')
  const ativas = tasks.filter((t) => t.estado !== 'cancelada')
  const colunas = el('div', 'colunas')
  for (const [andamento, rotulo, dica] of COLUNAS) {
    const daColuna = ativas.filter((t) => t.andamento === andamento)
    const novas = andamento === 'a-confirmar' ? conversas : []
    const coluna = el('div', 'coluna')
    const cartoes = el('div', 'cartoes')
    for (const conversa of novas) cartoes.append(desenharConversa(conversa, estado.agora, acoes))
    for (const task of daColuna) cartoes.append(desenharCartao(task, estado, acoes))
    coluna.append(tituloDeSecao(rotulo, daColuna.length + novas.length, dica), cartoes)
    colunas.append(coluna)
  }
  quadro.append(colunas)
  if (!ativas.length && !conversas.length) {
    quadro.prepend(el('p', 'vazio', 'Nenhuma task neste projeto ainda. Use "Nova conversa" para pedir a primeira ao orquestrador.'))
  }
  return quadro
}
