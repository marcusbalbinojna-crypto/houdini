import { describe, expect, it } from 'vitest'
import type { DecisaoCartao, Sessao, TaskCartao } from '@shared/protocolo'
import { type Retrato, avisosEntre, marcarSessoes } from './avisos'

const sessao = (id: string, estado: Sessao['estado'], mudanca: Partial<Sessao> = {}): Sessao =>
  ({ id, estado, agente: 'claude', projeto: 'p', titulo: `sessão ${id}`, desde: 1, atualizadaEm: 0, pedido: null, marca: null, ...mudanca }) as Sessao

const decisao = (id: string, mudanca: Partial<DecisaoCartao> = {}): DecisaoCartao => ({
  id,
  tipo: 'decisao',
  categoria: 'escopo',
  pergunta: `pergunta ${id}`,
  opcoes: [],
  origem: null,
  criadaEm: '',
  resposta: null,
  respondidaEm: null,
  avisadaEm: null,
  erro: null,
  ...mudanca
})

const task = (mudanca: Partial<TaskCartao> = {}): TaskCartao =>
  ({ chave: 'r1/t', projeto: 'p', titulo: 'Importar', estado: 'confirmada', orquestrador: 'orq', decisoes: [], ...mudanca }) as TaskCartao

const retrato = (sessoes: Sessao[], tasks: TaskCartao[] = []): Retrato => ({ sessoes, tasks })

describe('avisosEntre (Decisão 11)', () => {
  it('o primeiro retrato não notifica', () => {
    expect(avisosEntre(null, retrato([sessao('a', 'waiting')], [task({ decisoes: [decisao('D-001')] })]))).toEqual([])
  })

  it('decisão nova e proposta de task notificam e abrem a conversa do orquestrador (AT-015)', () => {
    const antes = retrato([], [task()])
    const depois = retrato([], [task({ decisoes: [decisao('D-001', { tipo: 'confirmar-task' }), decisao('D-002')] })])
    const avisos = avisosEntre(antes, depois)
    expect(avisos.map((a) => [a.tipo, a.sessao])).toEqual([
      ['proposta', 'orq'],
      ['decisao', 'orq']
    ])
  })

  it('decisão que já notificou não notifica de novo depois de um ciclo em que a leitura falhou', () => {
    const vistas = new Set(['r1/t/D-001'])
    expect(avisosEntre(retrato([], []), retrato([], [task({ decisoes: [decisao('D-001')] })]), vistas)).toEqual([])
  })

  it('decisão já vista, já respondida ou ilegível não notifica de novo', () => {
    const antes = retrato([], [task({ decisoes: [decisao('D-001')] })])
    const depois = retrato([], [task({ decisoes: [decisao('D-001'), decisao('D-002', { resposta: 'x' }), decisao('D-003', { erro: 'json' })] })])
    expect(avisosEntre(antes, depois)).toEqual([])
  })

  it('sessão que entrou em pedido notifica; a que já estava, não', () => {
    const avisos = avisosEntre(retrato([sessao('a', 'working'), sessao('b', 'blocked')]), retrato([sessao('a', 'waiting'), sessao('b', 'blocked'), sessao('c', 'blocked')]))
    expect(avisos.map((a) => [a.tipo, a.sessao])).toEqual([
      ['pedido', 'a'],
      ['pedido', 'c']
    ])
  })

  it('fim de turno não notifica (AT-016, SC7)', () => {
    expect(avisosEntre(retrato([sessao('a', 'working')]), retrato([sessao('a', 'done')]))).toEqual([])
  })

  it('task que passou a concluída notifica; a que já estava ou apareceu concluída, não', () => {
    const antes = retrato([], [task(), task({ chave: 'r1/velha', estado: 'concluida' })])
    const depois = retrato([], [task({ estado: 'concluida' }), task({ chave: 'r1/velha', estado: 'concluida' }), task({ chave: 'r1/nova', estado: 'concluida' })])
    expect(avisosEntre(antes, depois).map((a) => [a.tipo, a.task])).toEqual([['concluida', 'r1/t']])
  })
})

describe('marcarSessoes', () => {
  it('pedido > decisão > concluída, e as marcadas sobem para o topo', () => {
    const sessoes = [sessao('avulsa', 'done', { atualizadaEm: 9 }), sessao('orq', 'done'), sessao('fim', 'done'), sessao('menu', 'waiting')]
    const marcadas = marcarSessoes(sessoes, [task({ decisoes: [decisao('D-001')] })], new Set(['fim']))
    expect(marcadas.map((s) => [s.id, s.marca])).toEqual([
      ['menu', 'pedido'],
      ['orq', 'decisao'],
      ['fim', 'concluida'],
      ['avulsa', null]
    ])
  })
})
