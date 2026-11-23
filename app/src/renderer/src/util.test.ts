import { describe, expect, it } from 'vitest'
import type { Sessao } from '@shared/protocolo'
import { agruparPorProjeto, contarEscondidas, estaInativa, exibicaoDaSessao, filtrarGrupos, visivelNoFiltro } from './util'

let relogio = 1000
function sessao(id: string, extra: Partial<Sessao> = {}): Sessao {
  return {
    id,
    origem: 'app',
    papelNoApp: null,
    encerrada: false,
    claudeSessionId: null,
    estadoAproximado: false,
    agente: 'claude',
    tipo: 'terminal',
    estado: 'done',
    projetoId: 'p1',
    projeto: 'orquestrador',
    workspace: 'w',
    worktreeId: 'r::w',
    painel: null,
    titulo: id,
    ultimaMensagem: '',
    atualizadaEm: relogio--,
    desde: 0,
    terminal: null,
    aceitaEscrita: true,
    adormecida: false,
    fechada: false,
    vinculo: null,
    marca: null,
    pedido: null,
    ...extra
  }
}
const vinculo = (papel: 'orquestrador' | 'worker', ...tasks: string[]): Sessao['vinculo'] => ({
  papel,
  projetoId: 'p1',
  tasks: tasks.map((id) => ({ id, titulo: id })),
  conversa: null
})
const orq = (id: string, extra: Partial<Sessao> = {}) => sessao(id, { vinculo: vinculo('orquestrador', 't1'), ...extra })
const worker = (id: string, extra: Partial<Sessao> = {}) => sessao(id, { vinculo: vinculo('worker', 't1'), ...extra })

describe('estaInativa', () => {
  it('encerrada, fechada e adormecida são inativas; parada não', () => {
    expect(estaInativa(sessao('a', { encerrada: true, estado: 'working' }))).toBe(true)
    expect(estaInativa(sessao('a', { fechada: true }))).toBe(true)
    expect(estaInativa(sessao('a', { adormecida: true, estado: 'done' }))).toBe(true)
    expect(estaInativa(sessao('a', { estado: 'done' }))).toBe(false)
    expect(estaInativa(sessao('a', { estado: 'working' }))).toBe(false)
    // adormecida com pedido aberto ainda espera o Marcus (estadoVisivel não a trata como adormecida)
    expect(estaInativa(sessao('a', { adormecida: true, estado: 'waiting' }))).toBe(false)
  })
})

describe('exibicaoDaSessao', () => {
  it('orquestrador parado com worker trabalhando acende como trabalhando', () => {
    const o = orq('o')
    const todas = [o, worker('w', { estado: 'working' })]
    expect(exibicaoDaSessao(o, todas)).toEqual({ estado: 'working', rotulo: 'worker trabalhando', viaWorkers: true })
  })

  it('worker esperando você tem prioridade sobre worker trabalhando', () => {
    const o = orq('o')
    const todas = [o, worker('w1', { estado: 'working' }), worker('w2', { estado: 'blocked' })]
    expect(exibicaoDaSessao(o, todas)).toEqual({ estado: 'waiting', rotulo: 'worker esperando você', viaWorkers: true })
  })

  it('plural quando há mais de um worker ativo', () => {
    const o = orq('o')
    expect(exibicaoDaSessao(o, [o, worker('w1', { estado: 'working' }), worker('w2', { estado: 'working' })]).rotulo).toBe('workers trabalhando')
  })

  it('orquestrador encerrado com worker ativo também acende', () => {
    const o = orq('o', { encerrada: true })
    expect(exibicaoDaSessao(o, [o, worker('w', { estado: 'waiting' })]).estado).toBe('waiting')
  })

  it('sem worker ativo, volta ao próprio estado', () => {
    const o = orq('o')
    const todas = [o, worker('w', { estado: 'done' }), worker('w2', { estado: 'working', encerrada: true })]
    expect(exibicaoDaSessao(o, todas)).toEqual({ estado: 'done', rotulo: 'parada', viaWorkers: false })
    const fechado = orq('f', { fechada: true })
    expect(exibicaoDaSessao(fechado, [fechado])).toEqual({ estado: 'fechada', rotulo: 'fechada', viaWorkers: false })
  })

  it('ignora workers de outras tasks ou de outro projeto', () => {
    const o = orq('o')
    const todas = [o, sessao('w1', { estado: 'working', vinculo: vinculo('worker', 't2') }), worker('w2', { estado: 'working', projeto: 'outro' })]
    expect(exibicaoDaSessao(o, todas).viaWorkers).toBe(false)
  })

  it('orquestrador que já trabalha ou espera mostra o próprio estado', () => {
    const trabalhando = orq('o', { estado: 'working' })
    expect(exibicaoDaSessao(trabalhando, [trabalhando, worker('w', { estado: 'waiting' })])).toMatchObject({ estado: 'working', viaWorkers: false })
    const esperando = orq('o2', { estado: 'waiting' })
    expect(exibicaoDaSessao(esperando, [esperando, worker('w', { estado: 'working' })])).toMatchObject({ estado: 'waiting', rotulo: 'esperando você', viaWorkers: false })
  })

  it('não mexe no estado gravado nem acende worker', () => {
    const o = orq('o')
    exibicaoDaSessao(o, [o, worker('w', { estado: 'working' })])
    expect(o.estado).toBe('done')
    const w = worker('w')
    expect(exibicaoDaSessao(w, [w, worker('w2', { estado: 'working' })]).viaWorkers).toBe(false)
  })
})

describe('filtro "Só ativas"', () => {
  it('esconde inativas, mantém paradas, e "Todas" deixa como está', () => {
    const todas = [sessao('parada'), sessao('enc', { encerrada: true }), sessao('fech', { fechada: true }), sessao('dorm', { adormecida: true })]
    const grupos = agruparPorProjeto(todas)
    const ativas = filtrarGrupos(grupos, todas, 'ativas')
    expect(ativas[0].itens.map((i) => i.sessao.id)).toEqual(['parada'])
    expect(filtrarGrupos(grupos, todas, 'todas')).toEqual(grupos)
  })

  it('o contador do grupo conta só o visível e grupo vazio some', () => {
    const todas = [sessao('a'), sessao('b', { encerrada: true }), sessao('c', { projeto: 'outro', fechada: true })]
    const ativas = filtrarGrupos(agruparPorProjeto(todas), todas, 'ativas')
    expect(ativas).toHaveLength(1)
    expect(ativas[0]).toMatchObject({ projeto: 'orquestrador' })
    expect(ativas[0].itens).toHaveLength(1)
  })

  it('orquestrador inativo com worker ativo fica; workers inativos dele somem', () => {
    const o = orq('o', { encerrada: true })
    const ativo = worker('ativo', { estado: 'working' })
    const morto = worker('morto', { estado: 'working', encerrada: true })
    const todas = [o, ativo, morto]
    expect(visivelNoFiltro(o, todas, 'ativas')).toBe(true)
    expect(visivelNoFiltro(morto, todas, 'ativas')).toBe(false)
    const itens = filtrarGrupos(agruparPorProjeto(todas), todas, 'ativas')[0].itens
    expect(itens.map((i) => [i.sessao.id, i.recuado])).toEqual([
      ['o', false],
      ['ativo', true]
    ])
  })

  it('orquestrador inativo sem worker ativo some junto com os workers', () => {
    const o = orq('o', { adormecida: true })
    const todas = [o, worker('w', { fechada: true })]
    expect(filtrarGrupos(agruparPorProjeto(todas), todas, 'ativas')).toEqual([])
  })

  it('conta as escondidas sem as que já aparecem em "Precisa de você"', () => {
    const todas = [
      sessao('parada'),
      sessao('enc', { encerrada: true }),
      sessao('fech', { fechada: true }),
      sessao('enc-com-decisao', { encerrada: true, marca: 'decisao' }),
      sessao('dorm-com-pedido', { adormecida: true, marca: 'pedido' })
    ]
    expect(contarEscondidas(todas, todas, 'ativas')).toBe(2)
    expect(contarEscondidas(todas, todas, 'todas')).toBe(0)
  })

  it('com busca, o orquestrador enxerga os workers pela lista inteira', () => {
    const o = orq('o', { encerrada: true, titulo: 'Conversa C-5d5cdd' })
    const todas = [o, worker('w', { estado: 'working', titulo: 'Avaliador da correção' })]
    expect(filtrarGrupos(agruparPorProjeto([o]), todas, 'ativas')[0].itens.map((i) => i.sessao.id)).toEqual(['o'])
  })
})
