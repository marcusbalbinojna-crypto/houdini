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
  chipDoPrazo,
  dataLocal,
  mesmoCaminho,
  novoIdDeCartao,
  novoIdDeEntrega,
  progressoDasEntregas,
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
    const a = { ...cartao('ideias', 0), prioridade: 'alta', etiquetas: ['tela'], cor: { fundo: 'azul' } }
    const lido = validarKanban({ v: 1, cartoes: [a], visao: { compacta: true } })
    expect(lido).toMatchObject({ visao: { compacta: true } })
    expect(lido.cartoes[0]).toMatchObject({ prioridade: 'alta', etiquetas: ['tela'], cor: { fundo: 'azul' } })
    const movido = aplicarOperacao(lido, { tipo: 'mover', id: a.id, coluna: 'fazendo', posicao: null }, AGORA)
    expect(movido).toMatchObject({ visao: { compacta: true } })
    expect(movido.cartoes[0]).toMatchObject({ prioridade: 'alta', etiquetas: ['tela'], cor: { fundo: 'azul' }, coluna: 'fazendo' })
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

  it('recusa tipo desconhecido e campo desconhecido; os campos de U3 estão liberados', () => {
    expect(() => validarOperacao({ tipo: 'arquivar', id: 'K-0000aaaa' })).toThrow('tipo de operação desconhecido')
    expect(() => validarOperacao({ tipo: 'desligar-conversa', id: 'K-0000aaaa', conversa: 'C-abcd' })).toThrow('tipo de operação desconhecido')
    expect(() => validarOperacao({ tipo: 'excluir', id: 'K-0000aaaa', tudo: true })).toThrow('campo desconhecido na operação: tudo')
    expect(validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { prioridade: 'alta' } })).toEqual({ tipo: 'editar', id: 'K-0000aaaa', campos: { prioridade: 'alta' } })
    expect(() => validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { coluna: 'fazendo' } })).toThrow('campo desconhecido: coluna')
    expect(() => validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { conversa: null } })).toThrow('campo desconhecido: conversa')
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

describe('campos do gerenciador (U3, M13)', () => {
  const entrega = (n: number, feita = false) => ({ id: `E-${n.toString(16).padStart(6, '0')}`, texto: `Entrega ${n}`, feita })
  const cinco = [entrega(1, true), entrega(2, true), entrega(3), entrega(4), entrega(5)]

  it('cartão de U1, sem nenhum dos quatro campos, continua válido e sem eles', () => {
    const a = cartao('ideias', 0)
    const lido = kanban(a)
    expect(lido.cartoes[0]).toEqual({ ...a, ordem: 0 })
    for (const campo of ['entregas', 'prioridade', 'etiquetas', 'prazo']) expect(lido.cartoes[0]).not.toHaveProperty(campo)
  })

  it('os quatro campos preenchidos, e os vazios (null, []), são válidos sem mudar v', () => {
    const cheio = kanban(cartao('ideias', 0, { entregas: cinco, prioridade: 'alta', etiquetas: ['bug', 'tela'], prazo: '2026-12-05' }))
    expect(cheio.v).toBe(1)
    expect(cheio.cartoes[0]).toMatchObject({ entregas: cinco, prioridade: 'alta', etiquetas: ['bug', 'tela'], prazo: '2026-12-05' })
    expect(kanban(cartao('ideias', 0, { entregas: [], prioridade: null, etiquetas: [], prazo: null })).cartoes).toHaveLength(1)
  })

  it('entregas: acima de 100, texto vazio, id repetido, id fora do formato e feita que não é booleano são recusados', () => {
    const muitas = Array.from({ length: 101 }, (_, i) => entrega(i))
    expect(() => kanban(cartao('ideias', 0, { entregas: muitas }))).toThrow('cartão 1: o cartão pode ter até 100 entregas')
    expect(kanban(cartao('ideias', 0, { entregas: muitas.slice(0, 100) })).cartoes[0].entregas).toHaveLength(100)
    expect(() => kanban(cartao('ideias', 0, { entregas: [{ ...entrega(1), texto: '  ' }] }))).toThrow('entrega 1: a entrega não pode ficar vazia')
    expect(() => kanban(cartao('ideias', 0, { entregas: [{ ...entrega(1), texto: 'x'.repeat(301) }] }))).toThrow('até 300 caracteres')
    expect(() => kanban(cartao('ideias', 0, { entregas: [entrega(1), { ...entrega(1), texto: 'outra' }] }))).toThrow('entrega 2: id repetido (E-000001)')
    expect(() => kanban(cartao('ideias', 0, { entregas: [{ ...entrega(1), id: 'E-1' }] }))).toThrow('entrega 1: id inválido')
    expect(() => kanban(cartao('ideias', 0, { entregas: [{ ...entrega(1), feita: 'sim' as unknown as boolean }] }))).toThrow('feita precisa ser')
    expect(() => kanban(cartao('ideias', 0, { entregas: 'tudo' as unknown as [] }))).toThrow('as entregas precisam ser uma lista')
  })

  it('prioridade fora da lista é recusada', () => {
    for (const prioridade of ['urgente', 'Alta', 'nenhuma', 1]) {
      expect(() => kanban(cartao('ideias', 0, { prioridade: prioridade as 'alta' }))).toThrow('prioridade desconhecida')
    }
    for (const prioridade of ['alta', 'media', 'baixa'] as const) expect(kanban(cartao('ideias', 0, { prioridade })).cartoes[0].prioridade).toBe(prioridade)
  })

  it('etiquetas: repetida com outra caixa, 11 etiquetas, 31 caracteres e vazia são recusadas', () => {
    expect(() => kanban(cartao('ideias', 0, { etiquetas: ['Bug', 'tela', 'bug'] }))).toThrow('etiqueta repetida (bug)')
    const onze = Array.from({ length: 11 }, (_, i) => `e${i}`)
    expect(() => kanban(cartao('ideias', 0, { etiquetas: onze }))).toThrow('até 10 etiquetas')
    expect(kanban(cartao('ideias', 0, { etiquetas: onze.slice(0, 10) })).cartoes[0].etiquetas).toHaveLength(10)
    expect(() => kanban(cartao('ideias', 0, { etiquetas: ['x'.repeat(31)] }))).toThrow('até 30 caracteres')
    expect(kanban(cartao('ideias', 0, { etiquetas: ['x'.repeat(30)] })).cartoes).toHaveLength(1)
    expect(() => kanban(cartao('ideias', 0, { etiquetas: [''] }))).toThrow('a etiqueta não pode ficar vazia')
    expect(() => kanban(cartao('ideias', 0, { etiquetas: ['a\nb'] }))).toThrow('numa linha')
  })

  it('prazo: 2026-02-30 e formato errado são recusados; 29 de fevereiro só em ano bissexto', () => {
    for (const prazo of ['2026-02-30', '2026-13-01', '05/12/2026', '2026-12-5', '2026-12-05T00:00:00Z', 'amanhã', '']) {
      expect(() => kanban(cartao('ideias', 0, { prazo }))).toThrow('o prazo precisa ser uma data AAAA-MM-DD que exista')
    }
    expect(() => kanban(cartao('ideias', 0, { prazo: '2026-02-29' }))).toThrow('o prazo precisa')
    expect(kanban(cartao('ideias', 0, { prazo: '2028-02-29' })).cartoes[0].prazo).toBe('2028-02-29')
  })

  it('prazo: ano antes de 2000 é recusado no arquivo e na operação, como no campo da tela', () => {
    for (const prazo of ['0100-01-01', '0202-06-15', '1999-12-31']) {
      expect(() => kanban(cartao('ideias', 0, { prazo }))).toThrow('o prazo precisa ser de 2000 em diante')
      expect(() => validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { prazo } })).toThrow('o prazo precisa ser de 2000 em diante')
    }
    expect(kanban(cartao('ideias', 0, { prazo: '2000-01-01' })).cartoes[0].prazo).toBe('2000-01-01')
    expect(validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos: { prazo: '9999-12-31' } })).toMatchObject({ campos: { prazo: '9999-12-31' } })
  })

  it('editar aceita os quatro campos, grava editadoEm e os mesmos valores (ou vazio igual a ausente) não gravam', () => {
    const a = cartao('fazendo', 0)
    const k = kanban(a)
    const campos = { entregas: cinco, prioridade: 'media' as const, etiquetas: ['bug', 'tela'], prazo: '2026-12-05' }
    const editado = aplicarOperacao(k, { tipo: 'editar', id: a.id, campos }, AGORA)
    expect(editado.cartoes[0]).toMatchObject({ ...campos, editadoEm: AGORA, coluna: 'fazendo', movidoEm: ANTES })
    // Listas comparam pelo conteúdo: uma cópia igual não grava.
    expect(aplicarOperacao(editado, { tipo: 'editar', id: a.id, campos: { ...campos, entregas: cinco.map((e) => ({ ...e })) } }, AGORA)).toBe(editado)
    // Ausente vale o mesmo que vazio.
    expect(aplicarOperacao(k, { tipo: 'editar', id: a.id, campos: { prioridade: null, prazo: null, etiquetas: [], entregas: [] } }, AGORA)).toBe(k)
    // Tirar volta ao vazio.
    const limpo = aplicarOperacao(editado, { tipo: 'editar', id: a.id, campos: { prioridade: null, prazo: null, etiquetas: [], entregas: [] } }, AGORA)
    expect(limpo.cartoes[0]).toMatchObject({ prioridade: null, prazo: null, etiquetas: [], entregas: [] })
    expect(() => aplicarOperacao(k, { tipo: 'editar', id: a.id, campos: { prazo: '2026-02-30' } }, AGORA)).toThrow(ErroDoKanban)
  })

  it('AT-K15: marcar duas de cinco entregas grava e dá 2/5', () => {
    const a = cartao('fazendo', 0, { entregas: cinco.map((e) => ({ ...e, feita: false })) })
    const marcadas = (a.entregas ?? []).map((e, i) => (i < 2 ? { ...e, feita: true } : e))
    const k = aplicarOperacao(kanban(a), { tipo: 'editar', id: a.id, campos: { entregas: marcadas } }, AGORA)
    expect(progressoDasEntregas(validarKanban(JSON.parse(JSON.stringify(k))).cartoes[0].entregas)).toEqual({ feitas: 2, total: 5 })
  })

  it('validarOperacao: tira o espaço das pontas de entregas e etiquetas e recusa o que o arquivo recusa', () => {
    const op = validarOperacao({
      tipo: 'editar',
      id: 'K-0000aaaa',
      campos: { entregas: [{ id: 'E-0000aa', texto: '  Medir em 1280 px ', feita: false, extra: 1 }], etiquetas: [' bug '], prioridade: null, prazo: '2026-12-05' }
    })
    expect(op).toEqual({
      tipo: 'editar',
      id: 'K-0000aaaa',
      campos: { entregas: [{ id: 'E-0000aa', texto: 'Medir em 1280 px', feita: false }], etiquetas: ['bug'], prioridade: null, prazo: '2026-12-05' }
    })
    const editar = (campos: Record<string, unknown>) => () => validarOperacao({ tipo: 'editar', id: 'K-0000aaaa', campos })
    expect(editar({ prioridade: 'urgente' })).toThrow('prioridade desconhecida')
    expect(editar({ etiquetas: ['Tela', ' tela'] })).toThrow('etiqueta repetida')
    expect(editar({ prazo: '2026-02-30' })).toThrow('o prazo precisa')
    expect(editar({ entregas: [{ id: 'E-0000aa', texto: '   ', feita: false }] })).toThrow('a entrega não pode ficar vazia')
    expect(editar({ entregas: [{ id: 'E-0000aa', texto: 'x', feita: false }, { id: 'E-0000aa', texto: 'y', feita: true }] })).toThrow('id repetido')
  })

  it('novoIdDeEntrega: E- e 6 hex, aceito pela validação', () => {
    const id = novoIdDeEntrega()
    expect(id).toMatch(/^E-[0-9a-f]{6}$/)
    expect(kanban(cartao('ideias', 0, { entregas: [{ id, texto: 'x', feita: false }] })).cartoes).toHaveLength(1)
  })

  it('progressoDasEntregas: 2/5 e 0/0 (sem entregas)', () => {
    expect(progressoDasEntregas(cinco)).toEqual({ feitas: 2, total: 5 })
    expect(progressoDasEntregas([])).toEqual({ feitas: 0, total: 0 })
    expect(progressoDasEntregas(undefined)).toEqual({ feitas: 0, total: 0 })
  })

  describe('chipDoPrazo (AT-K16)', () => {
    const HOJE = '2026-12-02'
    it('ontem venceu; hoje; amanhã; semana que vem mostra a data, sem alerta', () => {
      expect(chipDoPrazo('2026-12-01', HOJE)).toEqual({ tipo: 'venceu', rotulo: 'venceu', data: '01/12/2026' })
      expect(chipDoPrazo('2025-06-10', HOJE)).toMatchObject({ tipo: 'venceu' })
      expect(chipDoPrazo('2026-12-02', HOJE)).toEqual({ tipo: 'hoje', rotulo: 'hoje', data: '02/12/2026' })
      expect(chipDoPrazo('2026-12-03', HOJE)).toEqual({ tipo: 'amanha', rotulo: 'amanhã', data: '03/12/2026' })
      expect(chipDoPrazo('2026-12-09', HOJE)).toEqual({ tipo: 'data', rotulo: '09/12', data: '09/12/2026' })
    })

    it('sem prazo, ou prazo que não é data: nada', () => {
      expect(chipDoPrazo(null, HOJE)).toBeNull()
      expect(chipDoPrazo(undefined, HOJE)).toBeNull()
      expect(chipDoPrazo('2026-02-30', HOJE)).toBeNull()
    })

    it('virada de mês: 31/01 para 01/02 é amanhã; 01/03 depois de 28/02 também; 30/11 visto em 01/12 venceu', () => {
      expect(chipDoPrazo('2026-02-01', '2026-01-31')).toMatchObject({ tipo: 'amanha' })
      expect(chipDoPrazo('2026-03-01', '2026-02-28')).toMatchObject({ tipo: 'amanha' })
      expect(chipDoPrazo('2028-03-01', '2028-02-28')).toMatchObject({ tipo: 'data', rotulo: '01/03' })
      expect(chipDoPrazo('2026-11-30', '2026-12-01')).toMatchObject({ tipo: 'venceu' })
    })

    it('virada de ano: 01/01 visto em 31/12 é amanhã; 31/12 visto em 01/01 venceu; outro ano leva o ano na data', () => {
      expect(chipDoPrazo('2027-01-01', '2026-12-31')).toEqual({ tipo: 'amanha', rotulo: 'amanhã', data: '01/01/2027' })
      expect(chipDoPrazo('2026-12-31', '2027-01-01')).toMatchObject({ tipo: 'venceu' })
      expect(chipDoPrazo('2027-01-05', '2026-12-31')).toEqual({ tipo: 'data', rotulo: '05/01/2027', data: '05/01/2027' })
    })

    it('dataLocal devolve AAAA-MM-DD do relógio local', () => {
      expect(dataLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
      expect(dataLocal(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31')
    })
  })
})

describe('conversa do cartão (U4, M15)', () => {
  it('ligar-conversa grava { id, em } e mantém coluna, ordem e as datas do cartão', () => {
    const a = cartao('a-fazer', 0)
    const b = cartao('a-fazer', 1)
    const c = cartao('a-fazer', 2)
    const k = kanban(a, b, c)
    const ligado = aplicarOperacao(k, { tipo: 'ligar-conversa', id: b.id, conversa: 'C-x7k2q9' }, AGORA)
    const novo = ligado.cartoes.find((x) => x.id === b.id)
    expect(novo?.conversa).toEqual({ id: 'C-x7k2q9', em: AGORA })
    expect(novo).toMatchObject({ coluna: 'a-fazer', ordem: 1, editadoEm: ANTES, movidoEm: ANTES })
    expect(titulos(ligado, 'a-fazer')).toEqual(titulos(k, 'a-fazer'))
    expect(ordens(ligado, 'a-fazer')).toEqual([0, 1, 2])
    expect(k.cartoes.find((x) => x.id === b.id)?.conversa).toBeUndefined()
  })

  it('ligar de novo substitui a conversa anterior; a mesma conversa devolve o mesmo objeto', () => {
    const a = cartao('fazendo', 0)
    const k1 = aplicarOperacao(kanban(a), { tipo: 'ligar-conversa', id: a.id, conversa: 'C-aaaa11' }, ANTES)
    const k2 = aplicarOperacao(k1, { tipo: 'ligar-conversa', id: a.id, conversa: 'C-bbbb22' }, AGORA)
    expect(k2.cartoes[0].conversa).toEqual({ id: 'C-bbbb22', em: AGORA })
    expect(aplicarOperacao(k2, { tipo: 'ligar-conversa', id: a.id, conversa: 'C-bbbb22' }, AGORA)).toBe(k2)
  })

  it('validarOperacao aceita ligar-conversa e recusa id de conversa inválido e campo a mais', () => {
    expect(validarOperacao({ tipo: 'ligar-conversa', id: 'K-0000aaaa', conversa: 'C-x7k2q9' })).toEqual({
      tipo: 'ligar-conversa',
      id: 'K-0000aaaa',
      conversa: 'C-x7k2q9'
    })
    for (const conversa of ['', 'C-', 'C-AB12', 'X-abcd12', 'C-abcd/..', 'C-' + 'a'.repeat(13), 12, null, undefined]) {
      expect(() => validarOperacao({ tipo: 'ligar-conversa', id: 'K-0000aaaa', conversa })).toThrow('id de conversa inválido')
    }
    expect(() => validarOperacao({ tipo: 'ligar-conversa', id: 'K-0000aaaa', conversa: 'C-abcd', coluna: 'entregue' })).toThrow(
      'campo desconhecido na operação: coluna'
    )
  })

  it('cartão inexistente: ligar-conversa recusa com a frase da tela', () => {
    const k = kanban(cartao('ideias', 0))
    expect(() => aplicarOperacao(k, { tipo: 'ligar-conversa', id: 'K-ffffffff', conversa: 'C-abcd12' }, AGORA)).toThrow(
      'o cartão não existe mais; a tela foi atualizada'
    )
  })

  it('no arquivo: conversa ausente ou null é válida; id ou data inválidos são recusados', () => {
    expect(kanban(cartao('ideias', 0)).cartoes[0].conversa).toBeUndefined()
    expect(kanban(cartao('ideias', 0, { conversa: null })).cartoes[0].conversa).toBeNull()
    expect(kanban(cartao('ideias', 0, { conversa: { id: 'C-abcd12', em: AGORA } })).cartoes[0].conversa).toEqual({ id: 'C-abcd12', em: AGORA })
    expect(() => kanban(cartao('ideias', 0, { conversa: { id: 'C-ABCD', em: AGORA } }))).toThrow('id de conversa inválido')
    expect(() => kanban(cartao('ideias', 0, { conversa: { id: 'C-abcd12', em: 'ontem' } }))).toThrow(ErroDoKanban)
    expect(() => kanban(cartao('ideias', 0, { conversa: 'C-abcd12' as never }))).toThrow(ErroDoKanban)
  })
})
