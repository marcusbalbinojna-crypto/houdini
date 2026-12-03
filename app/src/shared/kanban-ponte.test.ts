import { describe, expect, it } from 'vitest'
import type { CartaoDoKanban } from './kanban'
import { LIMITE_DO_PEDIDO, andamentoDaConversa, pedidoDoCartao } from './kanban-ponte'
import type { Andamento, TaskCartao } from './protocolo'

const DATA = '2026-12-02T10:00:00.000Z'

function cartao(mudanca: Partial<CartaoDoKanban> = {}): CartaoDoKanban {
  return {
    id: 'K-0000aaaa',
    titulo: 'Trocar o ícone do app',
    descricao: '',
    coluna: 'a-fazer',
    ordem: 0,
    criadoEm: DATA,
    editadoEm: DATA,
    movidoEm: DATA,
    ...mudanca
  }
}

describe('pedidoDoCartao (Decisão 122)', () => {
  it('só título: o pedido é o título', () => {
    expect(pedidoDoCartao(cartao())).toBe('Trocar o ícone do app')
  })

  it('AT-K19: título, descrição, entregas (feita e não feita), prioridade, prazo e etiquetas', () => {
    const pedido = pedidoDoCartao(
      cartao({
        descricao: 'O ícone atual some no **tema claro**.\n\nUsar o SVG novo.\n',
        entregas: [
          { id: 'E-000001', texto: 'Exportar o SVG', feita: true },
          { id: 'E-000002', texto: 'Trocar no build', feita: false },
          { id: 'E-000003', texto: 'Conferir no tema claro', feita: false }
        ],
        prioridade: 'media',
        prazo: '2026-12-05',
        etiquetas: ['bug', 'tela']
      })
    )
    expect(pedido).toBe(
      [
        'Trocar o ícone do app',
        '',
        'O ícone atual some no **tema claro**.',
        '',
        'Usar o SVG novo.',
        '',
        'Entregas:',
        '- [x] Exportar o SVG',
        '- [ ] Trocar no build',
        '- [ ] Conferir no tema claro',
        '',
        'Prioridade: média',
        'Prazo: 05/12/2026',
        'Etiquetas: bug, tela'
      ].join('\n')
    )
  })

  it('campos vazios (null, []) não escrevem nada', () => {
    expect(pedidoDoCartao(cartao({ descricao: '   ', entregas: [], prioridade: null, prazo: null, etiquetas: [] }))).toBe('Trocar o ícone do app')
    expect(pedidoDoCartao(cartao({ prioridade: 'alta' }))).toBe('Trocar o ícone do app\n\nPrioridade: alta')
  })

  it('corta em 20 000 caracteres', () => {
    expect(LIMITE_DO_PEDIDO).toBe(20_000)
    const pedido = pedidoDoCartao(cartao({ descricao: 'x'.repeat(20_000), etiquetas: ['fim'] }))
    expect(pedido).toHaveLength(20_000)
    expect(pedido.startsWith('Trocar o ícone do app\n\nxxx')).toBe(true)
  })
})

type Task = Pick<TaskCartao, 'projetoId' | 'conversa' | 'andamento' | 'estado' | 'orquestrador'>
const task = (andamento: Andamento, mudanca: Partial<Task> = {}): Task => ({
  projetoId: 'P-1',
  conversa: 'C-abc123',
  andamento,
  estado: andamento === 'concluida' ? 'concluida' : andamento === 'a-confirmar' ? 'proposta' : 'confirmada',
  orquestrador: null,
  ...mudanca
})

describe('andamentoDaConversa (Decisão 123)', () => {
  it('uma task: o andamento dela e a sessão do orquestrador', () => {
    expect(andamentoDaConversa([task('em-andamento', { orquestrador: 'S-1' })], [], 'P-1', 'C-abc123')).toEqual({
      tipo: 'tasks',
      andamento: 'em-andamento',
      tasks: 1,
      sessao: 'S-1'
    })
  })

  it('três tasks: esperando vence em andamento', () => {
    const tasks = [task('em-andamento'), task('esperando', { orquestrador: 'S-1' }), task('concluida')]
    expect(andamentoDaConversa(tasks, [], 'P-1', 'C-abc123')).toEqual({ tipo: 'tasks', andamento: 'esperando', tasks: 3, sessao: 'S-1' })
  })

  it('três tasks, todas concluídas: concluída; cancelada conta como concluída', () => {
    const tasks = [task('concluida'), task('concluida'), task('parada', { estado: 'cancelada' })]
    expect(andamentoDaConversa(tasks, [], 'P-1', 'C-abc123')).toMatchObject({ tipo: 'tasks', andamento: 'concluida', tasks: 3 })
  })

  it('a-confirmar vence na fila, parada e concluída', () => {
    const tasks = [task('na-fila'), task('parada'), task('a-confirmar'), task('concluida')]
    expect(andamentoDaConversa(tasks, [], 'P-1', 'C-abc123')).toMatchObject({ andamento: 'a-confirmar', tasks: 4 })
  })

  it('task de outra conversa ou de outro projeto não conta', () => {
    const tasks = [task('esperando', { conversa: 'C-outra1' }), task('esperando', { projetoId: 'P-2' }), task('parada'), task('esperando', { conversa: null })]
    expect(andamentoDaConversa(tasks, [], 'P-1', 'C-abc123')).toEqual({ tipo: 'tasks', andamento: 'parada', tasks: 1, sessao: null })
  })

  it('sem task e com a conversa no retrato: sem-task, com a sessão dela', () => {
    const conversas = [
      { projetoId: 'P-2', id: 'C-abc123', sessao: 'S-errada' },
      { projetoId: 'P-1', id: 'C-abc123', sessao: 'S-9' }
    ]
    expect(andamentoDaConversa([task('esperando', { projetoId: 'P-2' })], conversas, 'P-1', 'C-abc123')).toEqual({ tipo: 'sem-task', sessao: 'S-9' })
  })

  it('nem task nem conversa: nao-encontrada', () => {
    expect(andamentoDaConversa([], [], 'P-1', 'C-abc123')).toEqual({ tipo: 'nao-encontrada', sessao: null })
    expect(andamentoDaConversa([task('esperando')], [{ projetoId: 'P-1', id: 'C-outra1', sessao: null }], 'P-1', 'C-zzz999')).toEqual({
      tipo: 'nao-encontrada',
      sessao: null
    })
  })
})
