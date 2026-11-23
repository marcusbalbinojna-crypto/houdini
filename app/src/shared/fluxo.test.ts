import { describe, expect, it } from 'vitest'
import { montarFluxo, posicionar } from './fluxo'
import type { TaskCartao, WorkerDaTask } from './protocolo'

const worker = (chave: string, mudanca: Partial<WorkerDaTask> = {}): WorkerDaTask => ({
  chave,
  agente: 'codex',
  resumo: `worker ${chave}`,
  iniciadoEm: '2026-11-23T10:00:00.000Z',
  dispatch: chave,
  sessao: `sessao-${chave}`,
  estado: 'working',
  entrega: null,
  ...mudanca
})

const task = (mudanca: Partial<TaskCartao> = {}): TaskCartao => ({
  chave: 'p1/importar',
  projetoId: 'p1',
  projeto: 'projeto',
  id: 'importar',
  titulo: 'Importar notas',
  pedido: 'Importar as notas do mês',
  criterios: [],
  estado: 'confirmada',
  andamento: 'em-andamento',
  fase: null,
  estrategia: { nome: 'planejar-grande', rotulo: 'Planejar grande, executar pequeno', motivo: '' },
  conversa: 'C-abc123',
  orquestrador: 'sessao-orq',
  orquestradorEstado: 'working',
  workers: [worker('a'), worker('b')],
  decisoes: [
    {
      id: 'D-001',
      tipo: 'decisao',
      categoria: 'escopo',
      pergunta: 'Incluir notas canceladas?',
      opcoes: ['Sim', 'Não'],
      origem: null,
      criadaEm: '',
      resposta: null,
      respondidaEm: null,
      avisadaEm: null,
      erro: null
    }
  ],
  eventos: [],
  criadaEm: '',
  erro: null,
  ...mudanca
})

const sessoes = [
  { id: 'sessao-orq', estado: 'working' as const },
  { id: 'sessao-a', estado: 'working' as const },
  { id: 'sessao-b', estado: 'done' as const }
]

describe('montarFluxo', () => {
  it('tem nodes para pedido, orquestrador, cada worker, cada decisão e a entrega (SC11)', () => {
    const { nodes, setas } = montarFluxo(task(), sessoes)
    expect(nodes.map((n) => n.id)).toEqual(['pedido', 'orquestrador', 'worker:a', 'worker:b', 'decisao:D-001', 'entrega'])
    expect(setas.map((s) => s.id)).toEqual([
      'pedido->orquestrador',
      'orquestrador->worker:a',
      'orquestrador->worker:b',
      'orquestrador->decisao:D-001',
      'worker:a->entrega',
      'worker:b->entrega'
    ])
  })

  it('o estado de cada node segue a sessão e a decisão', () => {
    const { nodes } = montarFluxo(task(), sessoes)
    const estado = Object.fromEntries(nodes.map((n) => [n.id, n.estado]))
    expect(estado).toMatchObject({ orquestrador: 'trabalhando', 'worker:a': 'trabalhando', 'worker:b': 'parado', 'decisao:D-001': 'esperando', entrega: 'pendente' })
  })

  it('worker que entregou fica feito; worker sem sessão viva fica fechado e sem alvo', () => {
    const t = task({ workers: [worker('a', { estado: 'done', entrega: { status: 'DONE', resumo: 'ok', em: '' } }), worker('c', { sessao: null, estado: 'desconhecido' })] })
    const { nodes } = montarFluxo(t, [{ id: 'sessao-orq', estado: 'done' }, { id: 'sessao-a', estado: 'done' }])
    expect(nodes.find((n) => n.id === 'worker:a')?.estado).toBe('feito')
    const c = nodes.find((n) => n.id === 'worker:c')
    expect(c?.estado).toBe('fechado')
    expect(c?.alvo).toBeNull()
  })

  it('clicar num worker leva à sessão dele; numa decisão, ao cartão', () => {
    const { nodes } = montarFluxo(task(), sessoes)
    expect(nodes.find((n) => n.id === 'worker:a')?.alvo).toEqual({ tipo: 'sessao', sessao: 'sessao-a' })
    expect(nodes.find((n) => n.id === 'decisao:D-001')?.alvo).toEqual({ tipo: 'decisao', projetoId: 'p1', task: 'importar', id: 'D-001' })
  })

  it('sem workers, a entrega sai do orquestrador; perguntas respondidas aparecem', () => {
    const t = task({
      workers: [],
      estado: 'concluida',
      eventos: [{ em: '', tipo: 'pergunta-respondida', ator: 'orquestrador', texto: '', dados: { pergunta: 'Qual mês?', resposta: 'Outubro' } }]
    })
    const { nodes, setas } = montarFluxo(t, sessoes)
    expect(setas.some((s) => s.id === 'orquestrador->entrega')).toBe(true)
    expect(nodes.find((n) => n.id === 'pergunta:0')?.texto).toBe('Qual mês? → Outubro')
    expect(nodes.find((n) => n.id === 'entrega')?.estado).toBe('feito')
  })

  it('posicionar dá uma posição a cada node, de cima para baixo', () => {
    const fluxo = posicionar(montarFluxo(task(), sessoes))
    expect(Object.keys(fluxo.posicoes)).toHaveLength(fluxo.nodes.length)
    expect(fluxo.posicoes.pedido.y).toBeLessThan(fluxo.posicoes.orquestrador.y)
    expect(fluxo.posicoes.orquestrador.y).toBeLessThan(fluxo.posicoes['worker:a'].y)
  })
})
