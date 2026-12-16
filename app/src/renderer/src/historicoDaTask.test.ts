import { describe, expect, it } from 'vitest'
import type { EventoTask, HistoricoDaTask } from '@shared/protocolo'
import { type HistoricoLido, criarBuscaDoHistorico, eventosParaOPainel } from './historicoDaTask'

const evento = (texto: string): EventoTask => ({ em: '2026-12-16T12:00:00.000Z', tipo: 'nota', ator: 'orquestrador', texto, dados: {} })
const task = (id: string, versao: string, projetoId = 'P-1') => ({ projetoId, id, historico: { quantos: 1, versao } })

/** O main falso: cada pedido fica esperando até o teste responder. */
function mainFalso() {
  const pedidos: { projetoId: string; task: string; responder(h: HistoricoDaTask | null): void; falhar(): void }[] = []
  const buscar = (projetoId: string, id: string) =>
    new Promise<HistoricoDaTask | null>((resolve, reject) => {
      pedidos.push({ projetoId, task: id, responder: resolve, falhar: () => reject(new Error('falhou')) })
    })
  const chegou: (HistoricoLido | null)[] = []
  const busca = criarBuscaDoHistorico(buscar, (lido) => chegou.push(lido))
  return { pedidos, chegou, busca }
}

const esperar = () => new Promise((r) => setTimeout(r, 0))

describe('histórico do painel da task (S2 d)', () => {
  it('pede uma vez por task e versão; a versão nova pede de novo', async () => {
    const m = mainFalso()
    m.busca.seguir(task('alfa', 'v1'))
    m.busca.seguir(task('alfa', 'v1'))
    expect(m.pedidos.map((p) => [p.projetoId, p.task])).toEqual([['P-1', 'alfa']])
    m.pedidos[0].responder({ versao: 'v1', eventos: [evento('um')] })
    await esperar()
    expect(m.chegou).toEqual([{ chave: 'P-1/alfa', versao: 'v1', eventos: [evento('um')] }])
    // Outro retrato com a mesma versão (o cartão mudou por outra coisa): nada.
    m.busca.seguir(task('alfa', 'v1'))
    expect(m.pedidos).toHaveLength(1)
    m.busca.seguir(task('alfa', 'v2'))
    expect(m.pedidos).toHaveLength(2)
  })

  it('a resposta de um pedido que ficou para trás é descartada', async () => {
    const m = mainFalso()
    m.busca.seguir(task('alfa', 'v1'))
    m.busca.seguir(task('beta', 'v7'))
    // A da Beta chega primeiro; a da Alfa, atrasada, não sobrescreve.
    m.pedidos[1].responder({ versao: 'v7', eventos: [evento('beta')] })
    m.pedidos[0].responder({ versao: 'v1', eventos: [evento('alfa')] })
    await esperar()
    expect(m.chegou).toEqual([{ chave: 'P-1/beta', versao: 'v7', eventos: [evento('beta')] }])
    // Voltar à Alfa pede de novo (o último alvo era a Beta).
    m.busca.seguir(task('alfa', 'v1'))
    expect(m.pedidos).toHaveLength(3)
  })

  it('task fora das leituras ou erro na ponte: nada lido, e o painel mostra a lista vazia', async () => {
    const m = mainFalso()
    m.busca.seguir(task('sumiu', 'v1'))
    m.pedidos[0].responder(null)
    await esperar()
    m.busca.seguir(task('alfa', 'v1'))
    m.pedidos[1].falhar()
    await esperar()
    expect(m.chegou).toEqual([null, null])
    expect(eventosParaOPainel(null, task('alfa', 'v1'))).toEqual([])
  })

  it('o painel mostra os eventos lidos desta task, os da versão anterior enquanto a nova não chega, e nada de outra task', () => {
    const lido: HistoricoLido = { chave: 'P-1/alfa', versao: 'v1', eventos: [evento('um')] }
    expect(eventosParaOPainel(lido, task('alfa', 'v1'))).toEqual([evento('um')])
    expect(eventosParaOPainel(lido, task('alfa', 'v2'))).toEqual([evento('um')])
    expect(eventosParaOPainel(lido, task('beta', 'v1'))).toEqual([])
    expect(eventosParaOPainel(lido, task('alfa', 'v1', 'P-2'))).toEqual([])
  })
})
