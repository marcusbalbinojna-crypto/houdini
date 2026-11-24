import { describe, expect, it } from 'vitest'
import { COLUNAS, andamentoDe, type BaseDoAndamento } from './andamento'

const base = (mudanca: Partial<BaseDoAndamento> = {}): BaseDoAndamento => ({
  estado: 'confirmada',
  decisoes: [],
  orquestradorEstado: null,
  workers: [],
  ...mudanca
})

describe('andamentoDe', () => {
  it('concluída e cancelada vão para Concluída', () => {
    expect(andamentoDe(base({ estado: 'concluida' }))).toBe('concluida')
    expect(andamentoDe(base({ estado: 'cancelada' }))).toBe('concluida')
  })

  it('proposta vai para A confirmar, mesmo com decisão pendente', () => {
    expect(andamentoDe(base({ estado: 'proposta', decisoes: [{ resposta: null, avisadaEm: null, erro: null }] }))).toBe('a-confirmar')
  })

  it('decisão sem resposta deixa a task esperando o Marcus', () => {
    expect(andamentoDe(base({ decisoes: [{ resposta: null, avisadaEm: null, erro: null }], orquestradorEstado: 'working' }))).toBe('esperando')
  })

  it('resposta com aviso pendente também espera', () => {
    expect(andamentoDe(base({ decisoes: [{ resposta: 'A', avisadaEm: null, erro: null }] }))).toBe('esperando')
    expect(andamentoDe(base({ decisoes: [{ resposta: 'A', avisadaEm: null, erro: null }], orquestradorEstado: 'done' }))).toBe('esperando')
  })

  it('aviso na fila de um orquestrador trabalhando não espera o Marcus', () => {
    const respondida = { resposta: 'A', avisadaEm: null, erro: null }
    expect(andamentoDe(base({ decisoes: [respondida], orquestradorEstado: 'working' }))).toBe('em-andamento')
    expect(andamentoDe(base({ decisoes: [respondida, { resposta: null, avisadaEm: null, erro: null }], orquestradorEstado: 'working' }))).toBe('esperando')
  })

  it('decisão ilegível não prende a task', () => {
    expect(andamentoDe(base({ decisoes: [{ resposta: null, avisadaEm: null, erro: 'json inválido' }] }))).toBe('parada')
  })

  it('pedido aberto no orquestrador ou num worker espera o Marcus', () => {
    expect(andamentoDe(base({ orquestradorEstado: 'waiting' }))).toBe('esperando')
    expect(andamentoDe(base({ orquestradorEstado: 'done', workers: [{ estado: 'blocked' }] }))).toBe('esperando')
  })

  it('alguém trabalhando = em andamento', () => {
    expect(andamentoDe(base({ orquestradorEstado: 'done', workers: [{ estado: 'working' }] }))).toBe('em-andamento')
    expect(andamentoDe(base({ orquestradorEstado: 'working' }))).toBe('em-andamento')
  })

  it('confirmada sem ninguém trabalhando = parada', () => {
    expect(andamentoDe(base({ orquestradorEstado: 'done', workers: [{ estado: 'fechada' }] }))).toBe('parada')
    expect(andamentoDe(base())).toBe('parada')
  })

  it('pendente na fila vai para Na fila, mesmo com o orquestrador trabalhando em outra task (M12, AT-F13)', () => {
    expect(andamentoDe(base({ situacao: 'pendente' }))).toBe('na-fila')
    expect(andamentoDe(base({ situacao: 'pendente', orquestradorEstado: 'working' }))).toBe('na-fila')
    expect(andamentoDe(base({ situacao: 'pendente', orquestradorEstado: 'waiting' }))).toBe('na-fila')
    expect(andamentoDe(base({ situacao: 'pendente', decisoes: [{ resposta: null, avisadaEm: null, erro: null }] }))).toBe('esperando')
  })

  it('em andamento, a confirmar, concluída e cancelada seguem as regras de antes, com ou sem situação', () => {
    expect(andamentoDe(base({ situacao: 'em-andamento', orquestradorEstado: 'working' }))).toBe('em-andamento')
    expect(andamentoDe(base({ situacao: 'em-andamento', orquestradorEstado: 'done' }))).toBe('parada')
    expect(andamentoDe(base({ estado: 'proposta', situacao: 'a-confirmar' }))).toBe('a-confirmar')
    expect(andamentoDe(base({ estado: 'cancelada', situacao: 'cancelada' }))).toBe('concluida')
  })

  it('"Na fila" fica entre "Em andamento" e "Parada"', () => {
    expect(COLUNAS.map((c) => c.andamento)).toEqual(['a-confirmar', 'esperando', 'em-andamento', 'na-fila', 'parada', 'concluida'])
    expect(COLUNAS.find((c) => c.andamento === 'na-fila')?.titulo).toBe('Na fila')
  })
})
