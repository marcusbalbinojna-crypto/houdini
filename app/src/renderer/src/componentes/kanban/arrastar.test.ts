import { describe, expect, it } from 'vitest'
import { type AlvoDoArraste, type OrigemDoArraste, operacaoDoArraste } from './arrastar'

/** O cartão arrastado como o @dnd-kit o deixa no fim: grupo e índice de partida e de chegada. */
const cartao = (initialGroup: string | undefined, initialIndex: number, group: string | undefined, index: number, id: string | number = 'K-0000000a'): OrigemDoArraste => ({
  id,
  sortable: { initialGroup, initialIndex, group, index }
})
const outroCartao: AlvoDoArraste = { id: 'K-0000000b', sortable: {} }
const listaDaColuna = (coluna: string): AlvoDoArraste => ({ id: coluna })

describe('operacaoDoArraste', () => {
  it('não sortable → null', () => {
    expect(operacaoDoArraste({ id: 'K-0000000a' })).toBeNull()
    expect(operacaoDoArraste(null)).toBeNull()
  })

  it('sem grupo → null', () => {
    expect(operacaoDoArraste(cartao(undefined, 0, undefined, 1))).toBeNull()
    expect(operacaoDoArraste(cartao('ideias', 0, undefined, 1))).toBeNull()
    expect(operacaoDoArraste(cartao(undefined, 0, 'ideias', 1))).toBeNull()
  })

  it('grupo que não é coluna do kanban → null', () => {
    expect(operacaoDoArraste(cartao('ideias', 0, 'arquivo', 0))).toBeNull()
  })

  it('id que não é texto → null', () => {
    expect(operacaoDoArraste(cartao('ideias', 0, 'fazendo', 0, 7))).toBeNull()
  })

  it('mesmo grupo e mesmo índice → null', () => {
    expect(operacaoDoArraste(cartao('ideias', 2, 'ideias', 2))).toBeNull()
    expect(operacaoDoArraste(cartao('ideias', 2, 'ideias', 2), outroCartao)).toBeNull()
    // Solto na lista da própria coluna, sem ter saído do lugar.
    expect(operacaoDoArraste(cartao('ideias', 2, 'ideias', 2), listaDaColuna('ideias'))).toBeNull()
  })

  it('mesmo grupo, outro índice → mover na mesma coluna (AT-K12: Z para o topo)', () => {
    expect(operacaoDoArraste(cartao('a-fazer', 2, 'a-fazer', 0), outroCartao)).toEqual({ tipo: 'mover', id: 'K-0000000a', coluna: 'a-fazer', posicao: 0 })
    expect(operacaoDoArraste(cartao('a-fazer', 0, 'a-fazer', 2))).toEqual({ tipo: 'mover', id: 'K-0000000a', coluna: 'a-fazer', posicao: 2 })
  })

  it('outro grupo → mover com coluna e posição (AT-K12: X para o meio de Fazendo)', () => {
    expect(operacaoDoArraste(cartao('a-fazer', 0, 'fazendo', 1), outroCartao)).toEqual({ tipo: 'mover', id: 'K-0000000a', coluna: 'fazendo', posicao: 1 })
  })

  it('outro grupo de volta ao índice de partida ainda é mover (a coluna mudou)', () => {
    expect(operacaoDoArraste(cartao('ideias', 0, 'entregue', 0))).toEqual({ tipo: 'mover', id: 'K-0000000a', coluna: 'entregue', posicao: 0 })
  })

  it('solto na lista de uma coluna vazia → mover para o fim dela', () => {
    expect(operacaoDoArraste(cartao('ideias', 1, 'ideias', 1), listaDaColuna('fazendo'))).toEqual({ tipo: 'mover', id: 'K-0000000a', coluna: 'fazendo', posicao: null })
  })

  it('solto na lista de outra coluna depois de passar por uma terceira → a coluna da lista vale', () => {
    expect(operacaoDoArraste(cartao('ideias', 0, 'a-fazer', 1), listaDaColuna('entregue'))).toEqual({ tipo: 'mover', id: 'K-0000000a', coluna: 'entregue', posicao: null })
  })

  it('solto na lista da coluna em que o cartão já aparece → o índice que a tela mostra', () => {
    expect(operacaoDoArraste(cartao('ideias', 0, 'fazendo', 2), listaDaColuna('fazendo'))).toEqual({ tipo: 'mover', id: 'K-0000000a', coluna: 'fazendo', posicao: 2 })
  })

  it('lista com id que não é coluna → null', () => {
    expect(operacaoDoArraste(cartao('ideias', 0, 'ideias', 0), listaDaColuna('lixeira'))).toBeNull()
  })
})
