// Quadro: uma coluna por fase do SDD e, quando há tasks ainda sem fase, uma coluna para elas.
import type { EstadoQuadro, TaskCartao } from '../src/protocol.ts'
import { type Acoes, desenharCartao } from './cartao.ts'
import { el } from './estilo.ts'

const FASES: [string, string][] = [
  ['brainstorm', 'Brainstorm'],
  ['define', 'Define'],
  ['design', 'Design'],
  ['build', 'Build'],
  ['ship', 'Ship']
]

function tituloDeSecao(rotulo: string, quantidade: number): HTMLElement {
  const titulo = el('h2', 'titulo-secao')
  titulo.append(el('span', '', rotulo), el('span', 'apagado', String(quantidade)))
  return titulo
}

export function desenharQuadro(tasks: TaskCartao[], estado: EstadoQuadro, acoes: Acoes): HTMLElement {
  const quadro = el('section', 'quadro')
  const ativas = tasks.filter((t) => t.estado !== 'cancelada')

  const semFase = ativas.some((t) => !t.fase)
  const colunas = el('div', 'colunas')
  for (const [fase, rotulo] of [...(semFase ? [['', 'Sem fase']] : []), ...FASES]) {
    const daFase = ativas.filter((t) => (t.fase ?? '') === fase)
    const coluna = el('div', 'coluna')
    const cartoes = el('div', 'cartoes')
    for (const task of daFase) cartoes.append(desenharCartao(task, estado, acoes))
    coluna.append(tituloDeSecao(rotulo, daFase.length), cartoes)
    colunas.append(coluna)
  }
  quadro.append(colunas)
  if (!ativas.length) {
    quadro.prepend(el('p', 'vazio', 'Nenhuma task neste projeto ainda. Use "Nova conversa" para pedir a primeira ao orquestrador.'))
  }
  return quadro
}
