import { describe, expect, it } from 'vitest'
import {
  type CartaoDoKanban,
  type ColunaDoKanban,
  ErroDeVersaoDoKanban,
  ErroDoKanban,
  KANBAN_VAZIO,
  type Kanban,
  aplicarOperacao,
  cartoesDaColuna,
  mesmoCaminho,
  novoIdDeCartao,
  resumoDaDescricao,
  validarKanban,
  validarOperacao
} from './kanban'

const ANTES = '2026-12-02T10:00:00.000Z'
const AGORA = '2026-12-02T14:00:00.000Z'

let sequencia = 0
function cartao(coluna: ColunaDoKanban, ordem: number, mudanca: Partial<CartaoDoKanban> = {}): CartaoDoKanban {
  sequencia++
  return {
    id: `K-${sequencia.toString(16).padStart(8, '0')}`,
    titulo: `Cartão ${sequencia}`,
    descricao: '',
    coluna,
    ordem,
    criadoEm: ANTES,
    editadoEm: ANTES,
    movidoEm: ANTES,
    ...mudanca
  }
}

const kanban = (...cartoes: CartaoDoKanban[]): Kanban => validarKanban({ v: 1, cartoes })
const titulos = (k: Kanban, coluna: ColunaDoKanban) => cartoesDaColuna(k, coluna).map((c) => c.titulo)
const ordens = (k: Kanban, coluna: ColunaDoKanban) => cartoesDaColuna(k, coluna).map((c) => c.ordem)

describe('formato do kanban (Decisão 116)', () => {
  it('arquivo vazio de cartões é válido; KANBAN_VAZIO tem v 1', () => {
    expect(validarKanban({ v: 1, cartoes: [] })).toEqual({ v: 1, cartoes: [] })
    expect(KANBAN_VAZIO).toEqual({ v: 1, cartoes: [] })
  })

  it('v 2 é recusado como versão mais nova; v 0, sem v e raiz estranha também são erro', () => {
    expect(() => validarKanban({ v: 2, cartoes: [] })).toThrow(ErroDeVersaoDoKanban)
    expect(() => validarKanban({ v: 2, cartoes: [] })).toThrow('gravado por uma versão mais nova do app')
    for (const valor of [{ v: 0, cartoes: [] }, { cartoes: [] }, { v: '1', cartoes: [] }, null, [], 'kanban', { v: 1 }]) {
      expect(() => validarKanban(valor)).toThrow(ErroDoKanban)
    }
  })

  it('id repetido é recusado com o índice do cartão', () => {
    const a = cartao('ideias', 0)
    expect(() => validarKanban({ v: 1, cartoes: [a, { ...a, ordem: 1 }] })).toThrow(`cartão 2: id repetido (${a.id})`)
  })

  it('título vazio, com quebra de linha, com espaço nas pontas e com 201 caracteres é recusado; com 200 passa', () => {
    for (const titulo of ['', '   ', 'linha\noutra', 'linha\routra', ' ponta', 'x'.repeat(201)]) {
      expect(() => kanban(cartao('ideias', 0, { titulo }))).toThrow(/cartão 1: o título/)
    }
    expect(kanban(cartao('ideias', 0, { titulo: 'x'.repeat(200) })).cartoes).toHaveLength(1)
  })

  it('id, coluna, ordem e datas fora do formato são recusados', () => {
    expect(() => kanban(cartao('ideias', 0, { id: 'K-123' }))).toThrow('id inválido')
    expect(() => kanban(cartao('ideias', 0, { coluna: 'feito' as ColunaDoKanban }))).toThrow('coluna desconhecida')
    expect(() => kanban(cartao('ideias', 0, { ordem: Number.NaN }))).toThrow('ordem inválida')
    expect(() => kanban(cartao('ideias', 0, { criadoEm: 'ontem' }))).toThrow('criadoEm não é uma data')
    expect(() => kanban(cartao('ideias', 0, { descricao: 'x'.repeat(20_001) }))).toThrow('a descrição pode ter até')
  })

  it('campo desconhecido é mantido, no cartão e na raiz, e sobrevive a uma operação', () => {
    const a = { ...cartao('ideias', 0), prioridade: 'alta', etiquetas: ['tela'] }
    const lido = validarKanban({ v: 1, cartoes: [a], visao: { compacta: true } })
    expect(lido).toMatchObject({ visao: { compacta: true } })
    expect(lido.cartoes[0]).toMatchObject({ prioridade: 'alta', etiquetas: ['tela'] })
    const movido = aplicarOperacao(lido, { tipo: 'mover', id: a.id, coluna: 'fazendo', posicao: null }, AGORA)
    expect(movido).toMatchObject({ visao: { compacta: true } })
    expect(movido.cartoes[0]).toMatchObject({ prioridade: 'alta', etiquetas: ['tela'], coluna: 'fazendo' })
  })

  it('renumera a ordem por coluna: ordem, depois criação, depois id', () => {
    const a = cartao('ideias', 7, { titulo: 'A' })
    const b = cartao('ideias', 3, { titulo: 'B' })
    const c = cartao('ideias', 7, { titulo: 'C', criadoEm: '2026-12-01T00:00:00.000Z' })
    const d = cartao('fazendo', 40, { titulo: 'D' })
    const k = kanban(a, b, c, d)
    expect(titulos(k, 'ideias')).toEqual(['B', 'C', 'A'])
    expect(ordens(k, 'ideias')).toEqual([0, 1, 2])
    expect(ordens(k, 'fazendo')).toEqual([0])
  })

  it('cartoesDaColuna devolve os 30 cartões da coluna Entregue (AT-K23)', () => {
    const k = kanban(...Array.from({ length: 30 }, (_, i) => cartao('entregue', i)), cartao('ideias', 0))
    expect(cartoesDaColuna(k, 'entregue')).toHaveLength(30)
    expect(cartoesDaColuna(k, 'a-fazer')).toEqual([])
  })

  it('passou de 2000 cartões: recusado', () => {
    const muitos = Array.from({ length: 2001 }, (_, i) => cartao('ideias', i))
    expect(() => validarKanban({ v: 1, cartoes: muitos })).toThrow('até 2000 cartões')
  })
})

describe('operações (Decisão 118)', () => {
  it('criar entra no fim da coluna, com as três datas iguais e a descrição vazia', () => {
    const k = kanban(cartao('ideias', 0, { titulo: 'Primeiro' }))
    const novo = aplicarOperacao(k, { tipo: 'criar', id: 'K-0000aaaa', coluna: 'ideias', titulo: 'Revisar a tela de login' }, AGORA)
    expect(titulos(novo, 'ideias')).toEqual(['Primeiro', 'Revisar a tela de login'])
    expect(novo.cartoes.find((c) => c.id === 'K-0000aaaa')).toMatchObject({ ordem: 1, descricao: '', criadoEm: AGORA, editadoEm: AGORA, movidoEm: AGORA })
    expect(k.cartoes).toHaveLength(1)
  })

  it('criar com id que já existe é recusado', () => {
    const a = cartao('ideias', 0)
    expect(() => aplicarOperacao(kanban(a), { tipo: 'criar', id: a.id, coluna: 'a-fazer', titulo: 'x' }, AGORA)).toThrow('já existe um cartão com este id')
  })

  it('editar guarda o markdown cru e muda só editadoEm; os mesmos valores devolvem o mesmo objeto', () => {
    const a = cartao('ideias', 0)
    const k = kanban(a)
    const descricao = 'O botão some em **telas pequenas**.\n\n- um\n- dois'
    const editado = aplicarOperacao(k, { tipo: 'editar', id: a.id, campos: { descricao } }, AGORA)
    expect(editado.cartoes[0]).toMatchObject({ descricao, titulo: a.titulo, editadoEm: AGORA, movidoEm: ANTES, criadoEm: ANTES })
    expect(aplicarOperacao(editado, { tipo: 'editar', id: a.id, campos: { descricao, titulo: a.titulo } }, AGORA)).toBe(editado)
  })

  it('editar recusa título inválido no resultado', () => {
    const a = cartao('ideias', 0)
    expect(() => aplicarOperacao(kanban(a), { tipo: 'editar', id: a.id, campos: { titulo: 'x'.repeat(201) } }, AGORA)).toThrow(ErroDoKanban)
  })

  describe('mover', () => {
    const tres = () => {
      const x = cartao('a-fazer', 0, { titulo: 'X' })
      const y = cartao('a-fazer', 1, { titulo: 'Y' })
      const z = cartao('a-fazer', 2, { titulo: 'Z' })
      const f = cartao('fazendo', 0, { titulo: 'F' })
      const g = cartao('fazendo', 1, { titulo: 'G' })
      return { x, y, z, f, g, k: kanban(x, y, z, f, g) }
    }

    it('na mesma coluna: subir e descer renumeram e marcam movidoEm', () => {
      const { x, z, k } = tres()
      const subiu = aplicarOperacao(k, { tipo: 'mover', id: z.id, coluna: 'a-fazer', posicao: 0 }, AGORA)
      expect(titulos(subiu, 'a-fazer')).toEqual(['Z', 'X', 'Y'])
      expect(ordens(subiu, 'a-fazer')).toEqual([0, 1, 2])
      expect(subiu.cartoes.find((c) => c.id === z.id)?.movidoEm).toBe(AGORA)
      const desceu = aplicarOperacao(k, { tipo: 'mover', id: x.id, coluna: 'a-fazer', posicao: 2 }, AGORA)
      expect(titulos(desceu, 'a-fazer')).toEqual(['Y', 'Z', 'X'])
    })

    it('no mesmo lugar devolve o mesmo objeto (nada a gravar)', () => {
      const { y, k } = tres()
      expect(aplicarOperacao(k, { tipo: 'mover', id: y.id, coluna: 'a-fazer', posicao: 1 }, AGORA)).toBe(k)
      const { z, k: k2 } = tres()
      expect(aplicarOperacao(k2, { tipo: 'mover', id: z.id, coluna: 'a-fazer', posicao: null }, AGORA)).toBe(k2)
    })

    it('para outra coluna numa posição e no fim (AT-K04); as duas colunas renumeram', () => {
      const { x, y, k } = tres()
      const meio = aplicarOperacao(k, { tipo: 'mover', id: x.id, coluna: 'fazendo', posicao: 1 }, AGORA)
      expect(titulos(meio, 'a-fazer')).toEqual(['Y', 'Z'])
      expect(ordens(meio, 'a-fazer')).toEqual([0, 1])
      expect(titulos(meio, 'fazendo')).toEqual(['F', 'X', 'G'])
      expect(ordens(meio, 'fazendo')).toEqual([0, 1, 2])
      expect(meio.cartoes.find((c) => c.id === x.id)).toMatchObject({ coluna: 'fazendo', movidoEm: AGORA })
      const fim = aplicarOperacao(k, { tipo: 'mover', id: y.id, coluna: 'fazendo', posicao: null }, AGORA)
      expect(titulos(fim, 'fazendo')).toEqual(['F', 'G', 'Y'])
    })

    it('posição além do fim vira fim; coluna vazia recebe na posição 0', () => {
      const { x, k } = tres()
      expect(titulos(aplicarOperacao(k, { tipo: 'mover', id: x.id, coluna: 'fazendo', posicao: 99 }, AGORA), 'fazendo')).toEqual(['F', 'G', 'X'])
      expect(titulos(aplicarOperacao(k, { tipo: 'mover', id: x.id, coluna: 'a-fazer', posicao: 99 }, AGORA), 'a-fazer')).toEqual(['Y', 'Z', 'X'])
      const vazia = aplicarOperacao(k, { tipo: 'mover', id: x.id, coluna: 'entregue', posicao: 0 }, AGORA)
      expect(cartoesDaColuna(vazia, 'entregue').map((c) => [c.titulo, c.ordem])).toEqual([['X', 0]])
    })
  })

  it('excluir tira o cartão e renumera a coluna', () => {
    const a = cartao('ideias', 0, { titulo: 'A' })
    const b = cartao('ideias', 1, { titulo: 'B' })
    const c = cartao('ideias', 2, { titulo: 'C' })
    const k = aplicarOperacao(kanban(a, b, c), { tipo: 'excluir', id: a.id }, AGORA)
    expect(titulos(k, 'ideias')).toEqual(['B', 'C'])
    expect(ordens(k, 'ideias')).toEqual([0, 1])
  })

  it('cartão inexistente: editar, mover e excluir recusam com a frase da tela', () => {
    const k = kanban(cartao('ideias', 0))
    for (const op of [
      { tipo: 'editar', id: 'K-ffffffff', campos: { titulo: 'x' } },
      { tipo: 'mover', id: 'K-ffffffff', coluna: 'fazendo', posicao: null },
      { tipo: 'excluir', id: 'K-ffffffff' }
    ] as const) {
      expect(() => aplicarOperacao(k, op, AGORA)).toThrow('o cartão não existe mais; a tela foi atualizada')
    }
  })
})

describe('validarOperacao', () => {
  it('aceita as quatro operações de U1 e tira o espaço das pontas do título', () => {
    expect(validarOperacao({ tipo: 'criar', id: 'K-0000aaaa', coluna: 'ideias', titulo: '  Trocar o ícone ' })).toEqual({
      tipo: 'criar',
      id: 'K-0000aaaa',
      coluna: 'ideias',
      titulo: 'Trocar o ícone'
    })
    expect(validarOperacao({ tipo: 'criar', id: 'K-0000aaaa', coluna: 'ideias', titulo: 'x', descricao: '**y**' })).toMatchObject({ descricao: '**y**' })
    expect(validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { descricao: '' } })).toEqual({ tipo: 'editar', id: 'K-0000aaaa', campos: { descricao: '' } })
    expect(validarOperacao({ tipo: 'mover', id: 'K-0000aaaa', coluna: 'fazendo', posicao: null })).toMatchObject({ posicao: null })
    expect(validarOperacao({ tipo: 'mover', id: 'K-0000aaaa', coluna: 'fazendo', posicao: 2 })).toMatchObject({ posicao: 2 })
    expect(validarOperacao({ tipo: 'excluir', id: 'K-0000aaaa' })).toEqual({ tipo: 'excluir', id: 'K-0000aaaa' })
  })

  it('recusa tipo desconhecido, campo desconhecido e campos de U3 ainda não liberados', () => {
    expect(() => validarOperacao({ tipo: 'arquivar', id: 'K-0000aaaa' })).toThrow('tipo de operação desconhecido')
    expect(() => validarOperacao({ tipo: 'ligar-conversa', id: 'K-0000aaaa', conversa: 'C-abcd' })).toThrow('tipo de operação desconhecido')
    expect(() => validarOperacao({ tipo: 'excluir', id: 'K-0000aaaa', tudo: true })).toThrow('campo desconhecido na operação: tudo')
    expect(() => validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { prioridade: 'alta' } })).toThrow('campo desconhecido: prioridade')
    expect(() => validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { coluna: 'fazendo' } })).toThrow('campo desconhecido: coluna')
  })

  it('recusa id, coluna, posição, título e descrição inválidos, e editar sem nada', () => {
    expect(() => validarOperacao({ tipo: 'excluir', id: '../x' })).toThrow('id de cartão inválido')
    expect(() => validarOperacao({ tipo: 'mover', id: 'K-0000aaaa', coluna: 'feito', posicao: null })).toThrow('coluna desconhecida')
    for (const posicao of [-1, 1.5, '2', undefined]) {
      expect(() => validarOperacao({ tipo: 'mover', id: 'K-0000aaaa', coluna: 'fazendo', posicao })).toThrow('posição inválida')
    }
    expect(() => validarOperacao({ tipo: 'criar', id: 'K-0000aaaa', coluna: 'ideias', titulo: '   ' })).toThrow('o título não pode ficar vazio')
    expect(() => validarOperacao({ tipo: 'criar', id: 'K-0000aaaa', coluna: 'ideias', titulo: 'a\nb' })).toThrow('numa linha')
    expect(() => validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { descricao: 'x'.repeat(20_001) } })).toThrow('a descrição pode ter até')
    expect(() => validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: {} })).toThrow('nada para editar')
    expect(() => validarOperacao(null)).toThrow('operação inválida')
  })
})

describe('apoio', () => {
  it('novoIdDeCartao: K- e 8 hex, aceito pela validação', () => {
    const id = novoIdDeCartao()
    expect(id).toMatch(/^K-[0-9a-f]{8}$/)
    expect(validarOperacao({ tipo: 'excluir', id })).toEqual({ tipo: 'excluir', id })
  })

  it('mesmoCaminho: / e \\, maiúsculas e barra final não contam; vazio nunca é igual', () => {
    expect(mesmoCaminho('C:\\Users\\Marcus\\Projetos\\orq', 'c:/users/marcus/projetos/orq')).toBe(true)
    expect(mesmoCaminho('C:\\Projetos\\orq\\', 'C:\\Projetos\\orq')).toBe(true)
    expect(mesmoCaminho('C:/Projetos/orq//', 'C:\\PROJETOS\\ORQ')).toBe(true)
    expect(mesmoCaminho('C:\\Projetos\\orq', 'C:\\Projetos\\orq-2')).toBe(false)
    expect(mesmoCaminho(null, 'C:\\x')).toBe(false)
    expect(mesmoCaminho('', '')).toBe(false)
  })

  it('resumoDaDescricao: primeira linha com texto, sem as marcas do markdown', () => {
    expect(resumoDaDescricao('\n\n## O botão some\nmais')).toBe('O botão some')
    expect(resumoDaDescricao('- [ ] medir em **1280 px**')).toBe('medir em 1280 px')
    expect(resumoDaDescricao('')).toBe('')
  })
})
