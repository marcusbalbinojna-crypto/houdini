import { describe, expect, it } from 'vitest'
import { iguais } from './iguais'

describe('iguais (conteúdo, não referência)', () => {
  it('valores simples por valor', () => {
    expect(iguais(1, 1)).toBe(true)
    expect(iguais('a', 'a')).toBe(true)
    expect(iguais(null, null)).toBe(true)
    expect(iguais(undefined, undefined)).toBe(true)
    expect(iguais(1, '1')).toBe(false)
    expect(iguais(null, undefined)).toBe(false)
    expect(iguais(0, null)).toBe(false)
    expect(iguais(Number.NaN, Number.NaN)).toBe(false)
  })

  it('objetos e listas novos com o mesmo conteúdo, em qualquer profundidade', () => {
    const sessao = () => ({ id: 'T-1', estado: 'working', vinculo: { papel: 'worker', tasks: [{ chave: 'p/t', titulo: 'T' }] }, subagentes: [{ id: 'a', fim: null }] })
    expect(iguais(sessao(), sessao())).toBe(true)
    expect(iguais({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true)
  })

  it('qualquer diferença conta: valor, campo a mais ou a menos, tamanho e ordem da lista', () => {
    expect(iguais({ a: { b: [1, 2] } }, { a: { b: [1, 3] } })).toBe(false)
    expect(iguais({ a: 1 }, { a: 1, b: 2 })).toBe(false)
    expect(iguais({ a: 1, b: undefined }, { a: 1, c: undefined })).toBe(false)
    expect(iguais({ a: undefined }, {})).toBe(false)
    expect(iguais([1, 2], [2, 1])).toBe(false)
    expect(iguais([1], [1, 1])).toBe(false)
    expect(iguais([], {})).toBe(false)
  })

  it('props da linha da lista vindas de dois retratos com o mesmo conteúdo (o IPC sempre entrega objetos novos): iguais; a sessão mudou: não', () => {
    const aoEscolher = () => undefined
    const retrato = { id: 'T-1', estado: 'working', titulo: 'Worker', vinculo: { papel: 'worker', tasks: [{ chave: 'p/t', titulo: 'T' }] }, subagentes: [{ id: 's', fim: null }] }
    const props = (sessao: unknown) => ({ sessao, exibicao: { estado: 'working', rotulo: 'trabalhando', viaWorkers: false }, tempo: 'há 3 min', atual: false, aoEscolher })
    const ipc = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T
    expect(iguais(props(ipc(retrato)), props(ipc(retrato)))).toBe(true)
    expect(iguais(props(ipc(retrato)), props({ ...ipc(retrato), estado: 'waiting' }))).toBe(false)
    expect(iguais(props(ipc(retrato)), { ...props(ipc(retrato)), aoEscolher: () => undefined })).toBe(false)
  })

  it('função, Set, Map e Date só são iguais a si mesmos', () => {
    const f = () => 1
    expect(iguais({ f }, { f })).toBe(true)
    expect(iguais({ f }, { f: () => 1 })).toBe(false)
    expect(iguais(new Set([1]), new Set([1]))).toBe(false)
    expect(iguais(new Map(), new Map())).toBe(false)
    expect(iguais(new Date(0), new Date(0))).toBe(false)
  })
})
