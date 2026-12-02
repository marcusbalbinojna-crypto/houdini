import { describe, expect, it } from 'vitest'
import { CANAIS_DAS_FERRAMENTAS, registrarPonteDasFerramentas } from './ponte'
import type { Ferramentas } from './servico'

/** Ferramentas falsas que anotam cada chamada; o registro falso guarda o tratador de cada canal. */
function montar() {
  const chamadas: unknown[][] = []
  const anotar =
    (nome: string, volta: unknown = null) =>
    (...args: unknown[]) => {
      chamadas.push([nome, ...args])
      return volta
    }
  const f = {
    retrato: anotar('retrato', { ferramentas: null }),
    detectar: anotar('detectar', Promise.resolve({ ferramentas: [] })),
    instalar: anotar('instalar'),
    login: anotar('login'),
    atualizar: anotar('atualizar'),
    anexar: anotar('anexar', Promise.resolve('tela')),
    desanexar: anotar('desanexar'),
    escrever: anotar('escrever'),
    redimensionar: anotar('redimensionar'),
    encerrar: anotar('encerrar'),
    fechar: anotar('fechar')
  } as unknown as Ferramentas
  const canais = new Map<string, (...args: unknown[]) => unknown>()
  registrarPonteDasFerramentas((canal, fn) => canais.set(canal, fn as (...args: unknown[]) => unknown), f)
  const chamar = (canal: string, ...args: unknown[]) => {
    const fn = canais.get(canal)
    if (!fn) throw new Error(`canal ${canal} não registrado`)
    return fn(...args)
  }
  return { chamadas, canais, chamar }
}

describe('ponte do painel Ferramentas (IPC)', () => {
  it('registra todos os canais, e só eles', () => {
    expect([...montar().canais.keys()].sort()).toEqual([...CANAIS_DAS_FERRAMENTAS].sort())
  })

  it('retrato, detectar, instalar, login e atualizar vão ao motor; o motor confere o id contra a lista', async () => {
    const m = montar()
    expect(m.chamar('ferramentas.retrato')).toEqual({ ferramentas: null })
    await m.chamar('ferramentas.detectar')
    m.chamar('ferramentas.instalar', 'node')
    m.chamar('ferramentas.login', 'codex')
    m.chamar('ferramentas.atualizar', 'claude')
    expect(m.chamadas).toEqual([['retrato'], ['detectar', true], ['instalar', 'node'], ['login', 'codex'], ['atualizar', 'claude']])
  })

  it('o terminal: id do painel, tamanhos no limite e escrita com tamanho máximo', async () => {
    const m = montar()
    expect(await m.chamar('ferramentas.terminal.anexar', { terminal: 'F-node-1', cols: 9999, rows: 1.7 })).toBe('tela')
    m.chamar('ferramentas.terminal.escrever', { terminal: 'F-node-1', texto: 'Y\r' })
    m.chamar('ferramentas.terminal.redimensionar', { terminal: 'F-node-1', cols: 120, rows: 40 })
    m.chamar('ferramentas.terminal.desanexar', 'F-node-1')
    m.chamar('ferramentas.terminal.encerrar', 'F-node-1')
    expect(m.chamadas).toEqual([
      ['anexar', 'F-node-1', 500, 5],
      ['escrever', 'F-node-1', 'Y\r'],
      ['redimensionar', 'F-node-1', 120, 40],
      ['desanexar', 'F-node-1'],
      ['encerrar', 'F-node-1']
    ])
  })

  it('recusa terminal de sessão, id estranho, tamanho e texto inválidos sem chamar o motor', () => {
    const m = montar()
    expect(() => m.chamar('ferramentas.terminal.escrever', { terminal: 'T-00000001', texto: 'x' })).toThrow('terminal do painel inválido')
    expect(() => m.chamar('ferramentas.terminal.encerrar', 'F-agy-1')).toThrow('terminal do painel inválido')
    expect(() => m.chamar('ferramentas.terminal.anexar', { terminal: 'F-node-1', cols: 'x', rows: 5 })).toThrow('tamanho inválido')
    expect(() => m.chamar('ferramentas.terminal.escrever', { terminal: 'F-node-1', texto: 'x'.repeat(64 * 1024 + 1) })).toThrow('texto inválido')
    expect(() => m.chamar('ferramentas.terminal.escrever', { terminal: 'F-node-1', texto: 3 })).toThrow('texto inválido')
    expect(m.chamadas).toEqual([])
  })
})
