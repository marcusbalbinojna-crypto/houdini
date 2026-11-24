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
  modelo: null,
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
  orquestradorRetomavel: false,
  resumoDoAgora: null,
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
  it('só os agentes viram nodes: o orquestrador e cada worker', () => {
    const { nodes, setas } = montarFluxo(task(), sessoes)
    expect(nodes.map((n) => n.id)).toEqual(['orquestrador', 'worker:a', 'worker:b'])
    expect(nodes.map((n) => n.tipo)).toEqual(['orquestrador', 'worker', 'worker'])
    expect(setas.map((s) => s.id)).toEqual(['orquestrador->worker:a', 'orquestrador->worker:b'])
  })

  it('decisões e perguntas respondidas não entram no mapa', () => {
    const t = task({ eventos: [{ em: '', tipo: 'pergunta-respondida', ator: 'orquestrador', texto: '', dados: { pergunta: 'Qual mês?', resposta: 'Outubro' } }] })
    const { nodes } = montarFluxo(t, sessoes)
    expect(nodes.every((n) => n.tipo === 'orquestrador' || n.tipo === 'worker')).toBe(true)
  })

  it('o estado de cada node segue a sessão', () => {
    const { nodes } = montarFluxo(task(), sessoes)
    const estado = Object.fromEntries(nodes.map((n) => [n.id, n.estado]))
    expect(estado).toEqual({ orquestrador: 'trabalhando', 'worker:a': 'trabalhando', 'worker:b': 'parado' })
  })

  it('orquestrador parado com decisão sem resposta espera o Marcus; com a task concluída fica feito', () => {
    const parado = [{ id: 'sessao-orq', estado: 'done' as const }]
    expect(montarFluxo(task({ workers: [] }), parado).nodes[0].estado).toBe('esperando')
    expect(montarFluxo(task({ workers: [], decisoes: [] }), parado).nodes[0].estado).toBe('parado')
    expect(montarFluxo(task({ workers: [], estado: 'concluida' }), parado).nodes[0].estado).toBe('feito')
    expect(montarFluxo(task({ workers: [] }), []).nodes[0].estado).toBe('esperando')
    expect(montarFluxo(task({ workers: [], decisoes: [] }), []).nodes[0].estado).toBe('fechado')
  })

  it('worker que entregou fica feito; worker sem sessão viva fica fechado e sem alvo', () => {
    const t = task({ workers: [worker('a', { estado: 'done', entrega: { status: 'DONE', resumo: 'ok', em: '' } }), worker('c', { sessao: null, estado: 'desconhecido' })] })
    const { nodes } = montarFluxo(t, [{ id: 'sessao-orq', estado: 'done' }, { id: 'sessao-a', estado: 'done' }])
    expect(nodes.find((n) => n.id === 'worker:a')?.estado).toBe('feito')
    const c = nodes.find((n) => n.id === 'worker:c')
    expect(c?.estado).toBe('fechado')
    expect(c?.alvo).toBeNull()
  })

  it('clicar num agente leva à sessão dele', () => {
    const { nodes } = montarFluxo(task(), sessoes)
    expect(nodes.find((n) => n.id === 'orquestrador')?.alvo).toEqual({ tipo: 'sessao', sessao: 'sessao-orq' })
    expect(nodes.find((n) => n.id === 'worker:a')?.alvo).toEqual({ tipo: 'sessao', sessao: 'sessao-a' })
  })

  it('posicionar dá uma posição a cada node, de cima para baixo', () => {
    const fluxo = posicionar(montarFluxo(task(), sessoes))
    expect(Object.keys(fluxo.posicoes)).toHaveLength(fluxo.nodes.length)
    expect(fluxo.posicoes.orquestrador.y).toBeLessThan(fluxo.posicoes['worker:a'].y)
  })
})

describe('modelo e effort no node do worker (U1)', () => {
  const comModelo = (modelo: WorkerDaTask['modelo']) => montarFluxo(task({ workers: [worker('a', { agente: 'claude', modelo })] }), sessoes).nodes[1]

  it('título com agente e modelo; dica com id, effort e motivo antes do texto (AT-M01, AT-M02)', () => {
    const node = comModelo({ id: 'claude-haiku-5-5', effort: null, motivo: 'leitura curta, sem raciocínio' })
    expect(node.titulo).toBe('claude · Haiku 5.5')
    expect(node.dica).toBe('claude-haiku-5-5 · effort padrão: leitura curta, sem raciocínio\nworker a')
    expect(comModelo({ id: 'claude-fable-5-2', effort: null, motivo: 'teste do Fable' }).titulo).toBe('claude · Fable 5.2')
  })

  it('os quatro rótulos no título (AT-M03)', () => {
    expect(comModelo({ id: 'claude-opus-5-5', effort: null, motivo: null }).titulo).toBe('claude · Opus 5.5')
    expect(comModelo({ id: 'claude-sonnet-5-5', effort: null, motivo: null }).titulo).toBe('claude · Sonnet 5.5')
  })

  it('com effort: o nível entra no título e "effort <nível>" na dica (AT-M14)', () => {
    const node = comModelo({ id: 'claude-haiku-5-5', effort: 'low', motivo: 'leitura curta, sem raciocínio' })
    expect(node.titulo).toBe('claude · Haiku 5.5 · low')
    expect(node.dica).toBe('claude-haiku-5-5 · effort low: leitura curta, sem raciocínio\nworker a')
  })

  it('effort sem modelo: "modelo padrão" com o nível (AT-M15)', () => {
    expect(comModelo({ id: null, effort: 'high', motivo: 'm' }).titulo).toBe('claude · modelo padrão · high')
  })

  it('sem modelo e sem effort: "modelo padrão" no título e "effort padrão" na dica, sem motivo (AT-M06, AT-M18)', () => {
    const padrao = comModelo({ id: null, effort: null, motivo: null })
    expect(padrao.titulo).toBe('claude · modelo padrão')
    expect(padrao.dica).toBe('modelo padrão · effort padrão\nworker a')
    const soModelo = comModelo({ id: 'claude-haiku-5-5', effort: null, motivo: null })
    expect(soModelo.titulo).toBe('claude · Haiku 5.5')
    expect(soModelo.dica).toBe('claude-haiku-5-5 · effort padrão\nworker a')
  })

  it('worker do Orca (modelo nulo): só o agente, dica igual ao texto (AT-M08, AT-M21)', () => {
    const node = comModelo(null)
    expect(node.titulo).toBe('claude')
    expect(node.dica).toBe('worker a')
  })

  it('id fora da lista (evento escrito à mão) aparece como veio', () => {
    expect(comModelo({ id: 'claude-escrito-a-mao', effort: null, motivo: null }).titulo).toBe('claude · claude-escrito-a-mao')
  })

  it('o orquestrador tem a dica igual ao texto', () => {
    const [orq] = montarFluxo(task(), sessoes).nodes
    expect(orq.dica).toBe(orq.texto)
  })
})
