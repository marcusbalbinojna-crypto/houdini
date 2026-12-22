// S3 e: o mapa do Fluxo não é refeito quando o retrato chega novo com o mesmo conteúdo.
import { describe, expect, it } from 'vitest'
import { posicionar, montarFluxo } from '@shared/fluxo'
import type { TaskCartao, WorkerDaTask } from '@shared/protocolo'
import { reaproveitar } from './mapaEstavel'

type No = { id: string; data: { titulo: string; estado: string }; position: { x: number; y: number } }
const no = (id: string, estado = 'trabalhando', x = 0): No => ({ id, data: { titulo: id, estado }, position: { x, y: 0 } })

describe('reaproveitar (chave estável dos nodes e setas do Fluxo)', () => {
  it('retrato novo com o mesmo conteúdo: devolve a própria lista anterior', () => {
    const antes = [no('orq'), no('w1'), no('w2')]
    expect(reaproveitar(antes, [no('orq'), no('w1'), no('w2')])).toBe(antes)
  })

  it('um node mudou: lista nova, os outros são os mesmos objetos de antes e só o que mudou é novo', () => {
    const antes = [no('orq'), no('w1'), no('w2')]
    const novos = [no('orq'), no('w1', 'esperando'), no('w2')]
    const depois = reaproveitar(antes, novos)
    expect(depois).not.toBe(antes)
    expect(depois[0]).toBe(antes[0])
    expect(depois[1]).toBe(novos[1])
    expect(depois[2]).toBe(antes[2])
  })

  it('a posição também conta: o node que andou é novo', () => {
    const antes = [no('orq'), no('w1')]
    const depois = reaproveitar(antes, [no('orq'), no('w1', 'trabalhando', 260)])
    expect(depois[0]).toBe(antes[0])
    expect(depois[1]).not.toBe(antes[1])
  })

  it('node que entra ou sai, ou ordem trocada: lista nova, reaproveitando os que ficaram', () => {
    const antes = [no('orq'), no('w1')]
    const comMais = reaproveitar(antes, [no('orq'), no('w1'), no('sub')])
    expect(comMais).not.toBe(antes)
    expect(comMais.slice(0, 2)).toEqual(antes)
    expect(comMais[0]).toBe(antes[0])
    const comMenos = reaproveitar(antes, [no('orq')])
    expect(comMenos).toHaveLength(1)
    expect(comMenos[0]).toBe(antes[0])
    const trocada = reaproveitar(antes, [no('w1'), no('orq')])
    expect(trocada).not.toBe(antes)
    expect(trocada[0]).toBe(antes[1])
  })

  it('sem lista anterior (primeiro desenho, ou task trocada): a nova como veio', () => {
    const novos = [no('orq')]
    expect(reaproveitar([], novos)).toBe(novos)
  })

  it('com o mapa de verdade: duas montagens do mesmo retrato (objetos novos) dão a mesma lista; o worker que mudou é o único novo', () => {
    const worker = (chave: string, estado: WorkerDaTask['estado'] = 'working'): WorkerDaTask => ({
      chave,
      agente: 'claude',
      resumo: `worker ${chave}`,
      iniciadoEm: '2026-12-16T10:00:00.000Z',
      workerApp: chave,
      sessao: `sessao-${chave}`,
      estado,
      entrega: null,
      modelo: null
    })
    const task = (estadoDoB: WorkerDaTask['estado'] = 'working'): TaskCartao => ({
      chave: 'p1/t',
      projetoId: 'p1',
      projeto: 'projeto',
      id: 't',
      titulo: 'Task',
      pedido: '',
      criterios: [],
      estado: 'confirmada',
      andamento: 'em-andamento',
      fase: null,
      estrategia: { nome: 'planejar-grande', rotulo: '', motivo: '' },
      conversa: 'C-abc123',
      orquestrador: 'sessao-orq',
      orquestradorEstado: 'working',
      orquestradorRetomavel: false,
      resumoDoAgora: null,
      gasto: null,
      workers: [worker('a'), worker('b', estadoDoB)],
      decisoes: [],
      eventos: [],
      criadaEm: '',
      erro: null
    })
    const sessoes = (estadoDoB: 'working' | 'done' = 'working') => [
      { id: 'sessao-orq', estado: 'working' as const },
      { id: 'sessao-a', estado: 'working' as const },
      { id: 'sessao-b', estado: estadoDoB }
    ]
    const montar = (estadoDoB: 'working' | 'done' = 'working') => {
      const f = posicionar(montarFluxo(task(estadoDoB), sessoes(estadoDoB), 0))
      return f.nodes.map((n) => ({ id: n.id, data: n, position: f.posicoes[n.id] }))
    }
    const antes = montar()
    expect(antes.map((n) => n.id)).toEqual(['orquestrador', 'worker:a', 'worker:b'])
    expect(reaproveitar(antes, montar())).toBe(antes)
    const depois = reaproveitar(antes, montar('done'))
    expect(depois[0]).toBe(antes[0])
    expect(depois[1]).toBe(antes[1])
    expect(depois[2]).not.toBe(antes[2])
  })
})
