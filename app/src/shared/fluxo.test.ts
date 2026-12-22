import { describe, expect, it } from 'vitest'
import type { Gasto } from './gasto'
import { resumoDoModoOpencode } from './modoOpencode'
import {
  RECUO_DA_LISTA,
  SESSOES_COM_SUBAGENTES,
  TERMINADOS_VISIVEIS,
  TRABALHANDO_VISIVEIS,
  alvoDoOrquestrador,
  dicaNoMomento,
  duracao,
  faixaDaTask,
  ligacaoDaSeta,
  montarFluxo,
  posicionar,
  tamanhoDoNode
} from './fluxo'
import type { TaskCartao, WorkerDaTask } from './protocolo'
import type { SubagenteDaSessao } from './subagentes'
import { type ConsumoDaTask, paraTela } from './uso'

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
  gasto: null,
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
  historico: { quantos: 0, versao: '' },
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
    // Uma pergunta respondida no histórico: o cartão só diz quantos eventos há (S2 d), e o mapa não os vê.
    const t = task({ historico: { quantos: 1, versao: '0123456789ab' } })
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

  it('contexto usado: "ctx 37%" no orquestrador e no worker com dado, a frase na dica; sem dado, nada (e a dica de antes)', () => {
    const comCtx = [
      { id: 'sessao-orq', estado: 'working' as const, contexto: { usadoPct: 37.4, janela: 200000 } },
      { id: 'sessao-a', estado: 'working' as const, contexto: { usadoPct: 8, janela: null } },
      { id: 'sessao-b', estado: 'done' as const, contexto: null }
    ]
    const { nodes } = montarFluxo(task(), comCtx)
    const no = (id: string) => nodes.find((n) => n.id === id)!
    expect(no('orquestrador').contexto).toBe('ctx 37%')
    expect(no('orquestrador').dica.split('\n').at(-1)).toBe('37% da janela de 200 mil tokens usados na resposta mais recente')
    expect(no('worker:a').contexto).toBe('ctx 8%')
    expect(no('worker:a').dica.split('\n').at(-1)).toBe('8% da janela de contexto usados na resposta mais recente')
    const semDado = montarFluxo(task(), sessoes).nodes
    expect(no('worker:b')).not.toHaveProperty('contexto')
    expect(no('worker:b').dica).toBe(semDado.find((n) => n.id === 'worker:b')!.dica)
    expect(semDado.every((n) => !('contexto' in n))).toBe(true)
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

  it('os rótulos no título, os atuais e os do 5.5 (AT-M03)', () => {
    expect(comModelo({ id: 'claude-opus-5-6', effort: null, motivo: null }).titulo).toBe('claude · Opus 5.6')
    expect(comModelo({ id: 'claude-sonnet-5-6', effort: 'medium', motivo: null }).titulo).toBe('claude · Sonnet 5.6 · medium')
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

  it('com papel: o título é o papel, agente e modelo vão para o detalhe e a dica continua com o modelo', () => {
    const modelo = { id: 'claude-opus-5-5', effort: 'high', motivo: 'bug sutil' }
    const node = montarFluxo(task({ workers: [worker('a', { agente: 'claude', modelo, papel: 'autor: corrigir o envio', resumo: 'autor: corrigir o envio' })] }), sessoes).nodes[1]
    // O resumo só repetiria o título: trabalhando, "Começando…" em tom apagado.
    expect(node).toMatchObject({ titulo: 'Corrigir o envio', detalhe: 'claude · Opus 5.5 · high', texto: 'Começando…', textoApagado: true })
    expect(node.dica).toBe('claude-opus-5-5 · effort high: bug sutil\nComeçando…')
    // Parado: sem texto, e a dica sem linha em branco.
    const parado = montarFluxo(task({ workers: [worker('b', { agente: 'claude', modelo, papel: 'Corrigir o envio', resumo: 'Corrigir o envio', estado: 'done' })] }), sessoes).nodes[1]
    expect(parado).toMatchObject({ texto: '', estado: 'parado' })
    expect(parado.textoApagado).toBeUndefined()
    expect(parado.dica).toBe('claude-opus-5-5 · effort high: bug sutil')
    // Sem papel não há detalhe: o título já é agente e modelo.
    expect(comModelo({ id: 'claude-opus-5-5', effort: null, motivo: null }).detalhe).toBeUndefined()
  })

  it('papel longo: título cortado no node e inteiro na primeira linha da dica', () => {
    const papel = 'Revisar a lista lateral de Conversas e o painel da task inteiro'
    const node = montarFluxo(task({ workers: [worker('a', { agente: 'claude', modelo: { id: null, effort: null, motivo: null }, papel })] }), sessoes).nodes[1]
    expect(node.titulo.endsWith('…')).toBe(true)
    expect(node.dica.split('\n')[0]).toBe(papel)
  })

  it('trabalhando: o texto é o que o worker está fazendo agora; a entrega passa na frente', () => {
    const agora = montarFluxo(task({ workers: [worker('a', { papel: 'Corrigir o chat', fazendoAgora: 'Rodando os testes.' })] }), sessoes).nodes[1]
    expect(agora.texto).toBe('Rodando os testes.')
    const entregue = montarFluxo(task({ workers: [worker('a', { fazendoAgora: 'Rodando os testes.', entrega: { status: 'DONE', resumo: 'feito', em: '' } })] }), sessoes).nodes[1]
    expect(entregue.texto).toBe('DONE: feito')
  })

  it('o orquestrador tem a dica igual ao texto', () => {
    const [orq] = montarFluxo(task(), sessoes).nodes
    expect(orq.dica).toBe(orq.texto)
  })
})

describe('subagentes no Fluxo (frente 4, D-015)', () => {
  const sub = (id: string, mudanca: Partial<SubagenteDaSessao> = {}): SubagenteDaSessao => ({
    id,
    tipo: 'general-purpose',
    descricao: `descrição ${id}`,
    estado: 'trabalhando',
    pai: null,
    inicio: 1_000,
    fim: null,
    workflow: null,
    ...mudanca
  })
  const com = (orq: SubagenteDaSessao[], a: SubagenteDaSessao[] = [], b: SubagenteDaSessao[] = []) => [
    { id: 'sessao-orq', estado: 'working' as const, subagentes: orq },
    { id: 'sessao-a', estado: 'working' as const, subagentes: a },
    { id: 'sessao-b', estado: 'done' as const, subagentes: b }
  ]
  const AGORA = 100_000

  it('task sem subagentes, sessão do Orca (lista vazia) e retrato antigo (sem o campo): os mesmos nodes e setas de antes (M9, AT-S06, R8)', () => {
    const antes = montarFluxo(task(), sessoes)
    expect(montarFluxo(task(), com([], [], []))).toEqual(antes)
    expect(antes.nodes.map((n) => n.id)).toEqual(['orquestrador', 'worker:a', 'worker:b'])
    expect(antes.setas.map((s) => s.id)).toEqual(['orquestrador->worker:a', 'orquestrador->worker:b'])
  })

  it('subagente do orquestrador fica embaixo do orquestrador; do worker, embaixo do worker (M5, AT-S01, AT-S03, Q2)', () => {
    const { nodes, setas } = montarFluxo(task(), com([sub('o1', { tipo: 'Explore', descricao: 'listar arquivos' })], [sub('w1', { tipo: 'Explore' })]), AGORA)
    expect(setas.map((s) => s.id)).toEqual(['orquestrador->worker:a', 'orquestrador->worker:b', 'orquestrador->sub:o1@orquestrador', 'worker:a->sub:w1@worker:a'])
    const o1 = nodes.find((n) => n.id === 'sub:o1@orquestrador')
    expect(o1).toMatchObject({ tipo: 'subagente', titulo: 'Explore', texto: 'listar arquivos', estado: 'trabalhando', alvo: { tipo: 'sessao', sessao: 'sessao-orq' } })
    expect(nodes.find((n) => n.id === 'sub:w1@worker:a')?.alvo).toEqual({ tipo: 'sessao', sessao: 'sessao-a' })
  })

  it('Q2 (a): os dois papéis entram', () => {
    expect([...SESSOES_COM_SUBAGENTES].sort()).toEqual(['orquestrador', 'worker'])
  })

  it('neto embaixo do filho; pai desconhecido, embaixo da sessão (M5, AT-S12)', () => {
    const { setas } = montarFluxo(task(), com([sub('filho'), sub('neto', { pai: 'filho' }), sub('orfao', { pai: 'nao-esta-na-lista' })]), AGORA)
    expect(setas.map((s) => s.id)).toContain('sub:filho@orquestrador->sub:neto@orquestrador')
    expect(setas.map((s) => s.id)).toContain('orquestrador->sub:orfao@orquestrador')
  })

  it('estados: terminou com a lâmpada de feito e o rótulo "terminou"; interrompido com a de fechado (Decisão 46)', () => {
    const { nodes } = montarFluxo(task(), com([sub('t', { estado: 'terminou', fim: 5_000 }), sub('i', { estado: 'interrompido', fim: 6_000 })]), AGORA)
    expect(nodes.find((n) => n.id === 'sub:t@orquestrador')).toMatchObject({ estado: 'feito', rotuloDoEstado: 'terminou' })
    expect(nodes.find((n) => n.id === 'sub:i@orquestrador')).toMatchObject({ estado: 'fechado', rotuloDoEstado: 'interrompido' })
  })

  it('sem descrição: "sem descrição"; descrição longa cortada em 90 no node e inteira (até 300) na dica, com tempos (S1)', () => {
    const longa = 'x'.repeat(200)
    const { nodes } = montarFluxo(task(), com([sub('s', { descricao: null }), sub('l', { descricao: longa, inicio: AGORA - 125_000 }), sub('f', { estado: 'terminou', inicio: 10_000, fim: 55_000 })]), AGORA)
    expect(nodes.find((n) => n.id === 'sub:s@orquestrador')?.texto).toBe('sem descrição')
    const l = nodes.find((n) => n.id === 'sub:l@orquestrador')
    expect(l?.texto).toHaveLength(90)
    expect(l?.dica).toBe(`general-purpose\n${longa}\ncomeçou há 2 min`)
    expect(nodes.find((n) => n.id === 'sub:f@orquestrador')?.dica).toBe('general-purpose\ndescrição f\ndurou 45 s')
  })

  it('interrompido: a dica diz "interrompido", nunca "começou há" (que soaria como se ainda rodasse)', () => {
    const { nodes } = montarFluxo(task(), com([sub('r', { estado: 'interrompido', inicio: 10_000, fim: null }), sub('v', { estado: 'interrompido', inicio: 10_000, fim: 70_000 })]), AGORA)
    expect(nodes.find((n) => n.id === 'sub:r@orquestrador')?.dica).toBe('general-purpose\ndescrição r\ninterrompido')
    expect(nodes.find((n) => n.id === 'sub:v@orquestrador')?.dica).toBe('general-purpose\ndescrição v\ninterrompido depois de 1 min')
  })

  it('Q1 (b): os 3 terminados mais recentes como node; os demais num grupo "N terminados" com tipo e descrição na dica', () => {
    const terminados = [1, 2, 3, 4, 5].map((i) => sub(`t${i}`, { estado: 'terminou', fim: i * 1000, tipo: i === 1 ? 'Explore' : 'general-purpose' }))
    const { nodes, setas } = montarFluxo(task(), com(terminados), AGORA)
    expect(nodes.filter((n) => n.tipo === 'subagente').map((n) => n.id)).toEqual(['sub:t5@orquestrador', 'sub:t4@orquestrador', 'sub:t3@orquestrador'])
    const grupo = nodes.find((n) => n.tipo === 'grupo-subagentes')
    expect(grupo).toMatchObject({ id: 'grupo:orquestrador:terminados', titulo: '2 terminados', estado: 'feito', texto: 'general-purpose, Explore' })
    expect(grupo?.dica).toBe('2 terminados\ngeneral-purpose: descrição t2\nExplore: descrição t1')
    expect(setas.map((s) => s.id)).toContain('orquestrador->grupo:orquestrador:terminados')
    expect(TERMINADOS_VISIVEIS).toBe(3)
    // Um só recolhido: singular (visto no aceite: "1 terminados").
    const quatro = montarFluxo(task(), com(terminados.slice(1)), AGORA)
    expect(quatro.nodes.find((n) => n.tipo === 'grupo-subagentes')?.titulo).toBe('1 terminado')
  })

  it('Q3 (a): até 4 trabalhando como node (os mais antigos); do 5º em diante, "+N trabalhando"', () => {
    const trabalhando = [1, 2, 3, 4, 5, 6].map((i) => sub(`w${i}`, { inicio: i * 1000 }))
    const { nodes } = montarFluxo(task(), com(trabalhando), AGORA)
    expect(nodes.filter((n) => n.tipo === 'subagente').map((n) => n.id)).toEqual(['sub:w1@orquestrador', 'sub:w2@orquestrador', 'sub:w3@orquestrador', 'sub:w4@orquestrador'])
    expect(nodes.find((n) => n.tipo === 'grupo-subagentes')).toMatchObject({ id: 'grupo:orquestrador:trabalhando', titulo: '+2 trabalhando', estado: 'trabalhando' })
    expect(TRABALHANDO_VISIVEIS).toBe(4)
  })

  it('12 subagentes, 6 ao mesmo tempo: no máximo 4 + 3 nodes + 2 grupos por sessão; orquestrador e workers continuam lá (AT-S09)', () => {
    const doze = Array.from({ length: 12 }, (_, i) => sub(`s${i}`, i < 6 ? { estado: 'terminou', inicio: i, fim: 100 + i } : { inicio: i }))
    const fluxo = posicionar(montarFluxo(task(), com(doze, [sub('wa')]), AGORA))
    expect(fluxo.nodes.filter((n) => n.tipo === 'subagente' && fluxo.setas.some((s) => s.de === 'orquestrador' && s.para === n.id))).toHaveLength(7)
    expect(fluxo.nodes.filter((n) => n.tipo === 'grupo-subagentes').map((n) => n.titulo)).toEqual(['+2 trabalhando', '3 terminados'])
    expect(fluxo.nodes.slice(0, 3).map((n) => n.id)).toEqual(['orquestrador', 'worker:a', 'worker:b'])
    expect(Object.keys(fluxo.posicoes)).toHaveLength(fluxo.nodes.length)
  })

  it('filhos de um subagente recolhido entram no mesmo grupo, sem node solto', () => {
    const lista = [...[1, 2, 3, 4].map((i) => sub(`w${i}`, { inicio: i })), sub('w5', { inicio: 5 }), sub('neto', { pai: 'w5', inicio: 6 })]
    const { nodes } = montarFluxo(task(), com(lista), AGORA)
    expect(nodes.some((n) => n.id.startsWith('sub:neto'))).toBe(false)
    expect(nodes.find((n) => n.tipo === 'grupo-subagentes')?.dica).toContain('descrição neto')
  })

  it('Q4 (a): agentes de um workflow viram um node só, "Workflow · nome", com "N agentes, M trabalhando"', () => {
    const wf = { id: 'wf_5ddbc129-ab8', nome: 'ok-dois-agentes' }
    const lista = [sub('a1', { tipo: 'workflow-subagent', workflow: wf, descricao: 'agente-1' }), sub('a2', { tipo: 'workflow-subagent', workflow: wf, descricao: 'agente-2', estado: 'terminou', fim: 3_000 }), sub('x')]
    const { nodes, setas } = montarFluxo(task(), com(lista), AGORA)
    const node = nodes.find((n) => n.tipo === 'workflow')
    expect(node).toMatchObject({ id: 'wf:wf_5ddbc129-ab8@orquestrador', titulo: 'Workflow · ok-dois-agentes', texto: '2 agentes, 1 trabalhando', estado: 'trabalhando' })
    expect(node?.dica).toContain('workflow-subagent: agente-1')
    expect(nodes.filter((n) => n.tipo === 'subagente').map((n) => n.id)).toEqual(['sub:x@orquestrador'])
    expect(setas.map((s) => s.id)).toContain('orquestrador->wf:wf_5ddbc129-ab8@orquestrador')
    // Todos terminados: o workflow termina; algum interrompido: interrompido.
    const fim = montarFluxo(task(), com([sub('a1', { workflow: wf, estado: 'terminou', fim: 1 }), sub('a2', { workflow: { id: wf.id, nome: null }, estado: 'interrompido', fim: 2 })]), AGORA)
    expect(fim.nodes.find((n) => n.tipo === 'workflow')).toMatchObject({ estado: 'fechado', rotuloDoEstado: 'interrompido', texto: '2 agentes, 0 trabalhando' })
  })

  it('sessão fora do retrato não gera node; sessão encerrada no retrato mostra os subagentes dela, que abrem a sessão', () => {
    const t = task({ workers: [worker('c', { sessao: 'sessao-c' })] })
    const { nodes } = montarFluxo(t, [{ id: 'sessao-orq', estado: 'done', subagentes: [] }], AGORA)
    expect(nodes.some((n) => n.id.startsWith('sub:'))).toBe(false)
    const fechado = montarFluxo(task({ orquestrador: 'sessao-velha' }), [], AGORA)
    expect(fechado.nodes).toHaveLength(3)
    const comLista = montarFluxo(task({ workers: [] }), [{ id: 'sessao-orq', estado: 'done', subagentes: [sub('t', { estado: 'terminou', fim: 1 })] }], AGORA)
    expect(comLista.nodes.find((n) => n.id === 'sub:t@orquestrador')?.alvo).toEqual({ tipo: 'sessao', sessao: 'sessao-orq' })
  })

  it('app reaberto: a task sem orquestrador ligado mostra os subagentes do último terminal do app da conversa, que abre para ler (AT-S04, P10)', () => {
    const t = task({ orquestrador: null, workers: [] })
    const encerrada = (id: string, atualizadaEm: number, lista: SubagenteDaSessao[]) => ({ id, estado: 'done' as const, origem: 'app' as const, papelNoApp: 'orquestrador' as const, conversa: 'C-abc123', atualizadaEm, subagentes: lista })
    const sessoesDoApp = [
      encerrada('T-velho', 1, [sub('velho', { estado: 'terminou', fim: 1 })]),
      encerrada('T-novo', 2, [sub('a', { estado: 'terminou', fim: 2 }), sub('b', { estado: 'terminou', fim: 3 }), sub('c', { estado: 'terminou', fim: 4 })]),
      { id: 'T-worker', estado: 'done' as const, origem: 'app' as const, papelNoApp: 'worker' as const, conversa: 'C-abc123', atualizadaEm: 9, subagentes: [sub('w', { estado: 'terminou', fim: 9 })] },
      { ...encerrada('T-outra', 9, [sub('outra')]), conversa: 'C-outra' }
    ]
    const { nodes, setas } = montarFluxo(t, sessoesDoApp, AGORA)
    expect(nodes.filter((n) => n.tipo === 'subagente').map((n) => n.id)).toEqual(['sub:c@orquestrador', 'sub:b@orquestrador', 'sub:a@orquestrador'])
    expect(setas.map((s) => s.de)).toEqual(['orquestrador', 'orquestrador', 'orquestrador'])
    // Revisão do Fluxo, P10: o orquestrador e os subagentes dele abrem a conversa encerrada, como o worker encerrado.
    expect(nodes.find((n) => n.id === 'sub:c@orquestrador')).toMatchObject({ estado: 'feito', rotuloDoEstado: 'terminou', alvo: { tipo: 'sessao', sessao: 'T-novo' } })
    expect(nodes[0].alvo).toEqual({ tipo: 'sessao', sessao: 'T-novo' })
    // O estado continua o de sessão sem ligação: a da conversa pode estar cuidando de outra task da fila.
    expect(montarFluxo({ ...t, decisoes: [] }, sessoesDoApp, AGORA).nodes[0].estado).toBe('fechado')
  })

  it('orquestrador ligado a sessão fora do retrato: sem alvo (P10)', () => {
    const { nodes } = montarFluxo(task({ orquestrador: 'sessao-velha', workers: [], decisoes: [] }), [], AGORA)
    expect(nodes[0]).toMatchObject({ estado: 'fechado', alvo: null })
  })

  it('posicionar usa o tamanho menor no subagente (S3) e põe o subagente abaixo de quem o disparou', () => {
    expect(tamanhoDoNode('subagente')).toEqual({ largura: 200, altura: 64 })
    // O worker tem a linha de agente e modelo embaixo do papel: mais alto que o orquestrador.
    expect(tamanhoDoNode('worker')).toEqual({ largura: 240, altura: 112 })
    expect(tamanhoDoNode('orquestrador')).toEqual({ largura: 240, altura: 84 })
    const fluxo = posicionar(montarFluxo(task(), com([], [sub('w1')]), AGORA))
    expect(fluxo.posicoes['sub:w1@worker:a'].y).toBeGreaterThan(fluxo.posicoes['worker:a'].y)
  })

  it('duracao: segundos, minutos e horas', () => {
    expect(duracao(4_400)).toBe('4 s')
    expect(duracao(185_000)).toBe('3 min')
    expect(duracao(3_900_000)).toBe('1 h 05 min')
  })
})

describe('consumo na dica do worker (tracker de uso, Q2 a)', () => {
  const t = { entrada: 215_000, saida: 12_300, cacheLido: 0, cacheGravado5m: 0, cacheGravado1h: 0, raciocinio: 0 }
  const consumo: ConsumoDaTask = {
    total: paraTela({ 'claude-haiku-5-5': t }),
    orquestrador: null,
    orquestradorOrigem: null,
    workers: t,
    subagentes: { ...t, entrada: 0, saida: 0 },
    semTask: null,
    porWorker: {
      a: { ...paraTela({ 'claude-haiku-5-5': t }), subagentes: { ...t, entrada: 0, saida: 0 }, origem: 'app', agente: 'claude', semTranscricao: false, rotulo: 'a' },
      b: { ...paraTela({}), subagentes: { ...t, entrada: 0, saida: 0 }, origem: 'app', agente: 'claude', semTranscricao: true, rotulo: 'b' }
    },
    lendo: false
  }

  it('a dica ganha a linha de consumo; sem transcrição diz isso; o node não muda de texto nem de título', () => {
    const sem = montarFluxo(task(), [], Date.now())
    const com = montarFluxo(task(), [], Date.now(), consumo)
    expect(com.nodes[1].dica).toBe('worker a\nconsumo: 12 mil saída · 215 mil entrada · ≈ US$ 0,03 (preço de API)')
    expect(com.nodes[2].dica).toBe('worker b\nconsumo: sem transcrição')
    expect(com.nodes.map((n) => [n.titulo, n.texto])).toEqual(sem.nodes.map((n) => [n.titulo, n.texto]))
  })
})

describe('node do orquestrador com modo de gasto (Decisão 79)', () => {
  const comAbertura = (abertura: { gasto: Gasto | null; modelo: string | null; effort: string | null } | null) => [
    { id: 'sessao-orq', estado: 'done' as const, abertura },
    { id: 'sessao-a', estado: 'working' as const },
    { id: 'sessao-b', estado: 'done' as const }
  ]

  it('mostra o modo, o modelo e o effort do processo; a dica tem o id e o texto continua a estratégia (AT-G12)', () => {
    const { nodes } = montarFluxo(task({ gasto: 'economico' }), comAbertura({ gasto: 'economico', modelo: 'claude-opus-5-5', effort: 'low' }))
    expect(nodes[0].titulo).toBe('Econômico · Opus 5.5 · low')
    expect(nodes[0].texto).toBe('Planejar grande, executar pequeno')
    expect(nodes[0].dica).toBe('modo Econômico · claude-opus-5-5 · effort low\nPlanejar grande, executar pequeno')
  })

  it('Ultra Econômico: o título mostra o modelo do processo, que não é o Opus (AT-G12)', () => {
    const { nodes } = montarFluxo(task({ gasto: 'ultra-economico' }), comAbertura({ gasto: 'ultra-economico', modelo: 'claude-sonnet-5-5', effort: 'medium' }))
    expect(nodes[0].titulo).toBe('Ultra Econômico · Sonnet 5.5 · medium')
    expect(nodes[0].dica).toBe('modo Ultra Econômico · claude-sonnet-5-5 · effort medium\nPlanejar grande, executar pequeno')
  })

  it('All In: Opus 5.5 xhigh no título (AT-G12)', () => {
    const { nodes } = montarFluxo(task({ gasto: 'all-in' }), comAbertura({ gasto: 'all-in', modelo: 'claude-opus-5-5', effort: 'xhigh' }))
    expect(nodes[0].titulo).toBe('All In · Opus 5.5 · xhigh')
  })

  it('Modo OpenCode: o node do orquestrador leva a marca e a dica diz os modelos dos workers; desligado, nada muda', () => {
    const abertura = comAbertura({ gasto: 'economico', modelo: 'claude-opus-5-5', effort: 'low' })
    const { nodes } = montarFluxo(task({ gasto: 'economico', opencode: true }), abertura)
    expect(nodes[0]).toMatchObject({ opencode: true, titulo: 'Econômico · Opus 5.5 · low' })
    expect(nodes[0].dica).toBe(`modo Econômico · claude-opus-5-5 · effort low\nModo OpenCode: ${resumoDoModoOpencode()}\nPlanejar grande, executar pequeno`)
    expect(nodes.slice(1).some((n) => n.opencode)).toBe(false)
    const desligado = montarFluxo(task({ gasto: 'economico' }), abertura).nodes[0]
    expect(desligado).not.toHaveProperty('opencode')
    expect(desligado.dica).toBe('modo Econômico · claude-opus-5-5 · effort low\nPlanejar grande, executar pequeno')
  })

  it('conversa sem modo: "Orquestrador" e a dica é o texto, mesmo com abertura gravada (AT-G14)', () => {
    for (const abertura of [null, { gasto: null, modelo: null, effort: null }]) {
      const { nodes } = montarFluxo(task({ gasto: null }), comAbertura(abertura))
      expect(nodes[0].titulo).toBe('Orquestrador')
      expect(nodes[0].dica).toBe('Planejar grande, executar pequeno')
    }
  })

  it('modo trocado e processo ainda no anterior: o título junta o modo atual e o processo; a dica diz quando muda (AT-G17)', () => {
    const { nodes } = montarFluxo(task({ gasto: 'economico' }), comAbertura({ gasto: 'padrao', modelo: 'claude-opus-5-5', effort: 'medium' }))
    expect(nodes[0].titulo).toBe('Econômico · Opus 5.5 · medium')
    expect(nodes[0].dica).toBe('modo Econômico · claude-opus-5-5 · effort medium\nabriu em Padrão; passa a Econômico quando for retomado\nPlanejar grande, executar pequeno')
  })

  it('conversa antiga que ganhou modo e ainda não foi retomada: só o rótulo no título', () => {
    const { nodes } = montarFluxo(task({ gasto: 'maximo' }), comAbertura({ gasto: null, modelo: null, effort: null }))
    expect(nodes[0].titulo).toBe('Máximo')
    expect(nodes[0].dica).toBe('modo Máximo · modelo padrão · effort padrão\nPlanejar grande, executar pequeno')
  })

  it('terminal encerrado: a abertura vem do último terminal do app da conversa', () => {
    const sessoesEncerradas = [
      { id: 'T-00000001', estado: 'done' as const, origem: 'app' as const, papelNoApp: 'orquestrador' as const, conversa: 'C-abc123', atualizadaEm: 1, abertura: { gasto: 'padrao' as const, modelo: 'claude-opus-5-5', effort: 'medium' } },
      { id: 'T-00000002', estado: 'done' as const, origem: 'app' as const, papelNoApp: 'orquestrador' as const, conversa: 'C-abc123', atualizadaEm: 2, abertura: { gasto: 'maximo' as const, modelo: 'claude-opus-5-5', effort: 'high' } }
    ]
    const { nodes } = montarFluxo(task({ gasto: 'maximo', orquestrador: null, workers: [] }), sessoesEncerradas)
    expect(nodes[0].titulo).toBe('Máximo · Opus 5.5 · high')
  })
})

describe('revisão da aba Fluxo (P1-P14)', () => {
  const sub = (id: string, mudanca: Partial<SubagenteDaSessao> = {}): SubagenteDaSessao => ({
    id,
    tipo: 'general-purpose',
    descricao: `descrição ${id}`,
    estado: 'trabalhando',
    pai: null,
    inicio: 1_000,
    fim: null,
    workflow: null,
    ...mudanca
  })
  const AGORA = 100_000

  it('P2: worker com o processo encerrado fica fechado com o rótulo "encerrada" (mesmo com working gravado) e abre a conversa', () => {
    const { nodes } = montarFluxo(task(), [
      { id: 'sessao-orq', estado: 'working' },
      { id: 'sessao-a', estado: 'working', encerrada: true },
      { id: 'sessao-b', estado: 'done', fechada: true }
    ])
    expect(nodes.find((n) => n.id === 'worker:a')).toMatchObject({ estado: 'fechado', rotuloDoEstado: 'encerrada', alvo: { tipo: 'sessao', sessao: 'sessao-a' } })
    // Fechada (saiu do Orca): o rótulo padrão do estado fechado, "fechada".
    const b = nodes.find((n) => n.id === 'worker:b')
    expect(b).toMatchObject({ estado: 'fechado', alvo: { tipo: 'sessao', sessao: 'sessao-b' } })
    expect(b?.rotuloDoEstado).toBeUndefined()
  })

  it('P2: worker encerrado que entregou continua feito, sem o rótulo de encerrada', () => {
    const t = task({ workers: [worker('a', { entrega: { status: 'DONE', resumo: 'ok', em: '' } })] })
    const [, a] = montarFluxo(t, [{ id: 'sessao-a', estado: 'done', encerrada: true }]).nodes
    expect(a.estado).toBe('feito')
    expect(a.rotuloDoEstado).toBeUndefined()
  })

  it('P2: orquestrador ligado a sessão encerrada fica "encerrada"; com decisão pendente, continua esperando você', () => {
    const encerrado = [{ id: 'sessao-orq', estado: 'working' as const, encerrada: true }]
    expect(montarFluxo(task({ workers: [], decisoes: [] }), encerrado).nodes[0]).toMatchObject({ estado: 'fechado', rotuloDoEstado: 'encerrada' })
    const comDecisao = montarFluxo(task({ workers: [] }), encerrado).nodes[0]
    expect(comDecisao.estado).toBe('esperando')
    expect(comDecisao.rotuloDoEstado).toBeUndefined()
  })

  it('P3: task a confirmar deixa o orquestrador parado esperando você, mesmo sem cartão de confirmação aberto', () => {
    const parado = [{ id: 'sessao-orq', estado: 'done' as const }]
    const proposta = task({ estado: 'proposta', andamento: 'a-confirmar', estrategia: null, workers: [], decisoes: [] })
    expect(montarFluxo(proposta, parado).nodes[0]).toMatchObject({ estado: 'esperando', texto: 'Esperando a confirmação' })
    // Trabalhando continua trabalhando (ele está ajustando o entendimento).
    expect(montarFluxo(proposta, [{ id: 'sessao-orq', estado: 'working' }]).nodes[0].estado).toBe('trabalhando')
  })

  it('P3 e P11: a faixa traz a confirmação com nome próprio, as pendentes e as respondidas', () => {
    const decisao = task().decisoes[0]
    const t = task({
      estado: 'proposta',
      decisoes: [
        { ...decisao, id: 'D-001', tipo: 'confirmar-task' },
        { ...decisao, id: 'D-002', resposta: 'Sim', respondidaEm: '' },
        { ...decisao, id: 'D-003' },
        { ...decisao, id: 'D-004', erro: 'ilegível' }
      ]
    })
    const faixa = faixaDaTask(t, { tipo: 'sessao', sessao: 'sessao-orq' })
    expect(faixa.esperando).toEqual([
      { tipo: 'decisao', id: 'D-001', rotulo: 'Confirmar a task' },
      { tipo: 'decisao', id: 'D-003', rotulo: 'D-003' }
    ])
    expect(faixa.respondidas).toEqual([{ tipo: 'decisao', id: 'D-002', rotulo: 'D-002' }])
  })

  it('P3: task a confirmar sem cartão aberto oferece a conversa do orquestrador; sem conversa no retrato, nada', () => {
    const t = task({ estado: 'proposta', decisoes: [] })
    expect(faixaDaTask(t, { tipo: 'sessao', sessao: 'sessao-orq' }).esperando).toEqual([{ tipo: 'conversa', sessao: 'sessao-orq', rotulo: 'Confirmar na conversa' }])
    expect(faixaDaTask(t, null).esperando).toEqual([])
    expect(faixaDaTask(task({ decisoes: [] }), { tipo: 'sessao', sessao: 'sessao-orq' }).esperando).toEqual([])
  })

  it('P3: alvoDoOrquestrador acha a mesma sessão que o node do orquestrador', () => {
    expect(alvoDoOrquestrador(task(), sessoes)).toEqual({ tipo: 'sessao', sessao: 'sessao-orq' })
    expect(alvoDoOrquestrador(task({ orquestrador: 'sessao-velha' }), sessoes)).toBeNull()
  })

  it('P6: o "começou há" da dica anda com o relógio da tela, sem refazer o mapa', () => {
    const lista = [sub('l', { inicio: AGORA - 125_000 }), sub('f', { estado: 'terminou', inicio: 10_000, fim: 55_000 })]
    const { nodes } = montarFluxo(task({ workers: [] }), [{ id: 'sessao-orq', estado: 'working', subagentes: lista }], AGORA)
    const l = nodes.find((n) => n.id === 'sub:l@orquestrador') as (typeof nodes)[number]
    expect(dicaNoMomento(l, AGORA)).toBe('general-purpose\ndescrição l\ncomeçou há 2 min')
    expect(dicaNoMomento(l, AGORA + 180_000)).toBe('general-purpose\ndescrição l\ncomeçou há 5 min')
    // Terminado e agentes: a dica é a do mapa, em qualquer hora.
    const f = nodes.find((n) => n.id === 'sub:f@orquestrador') as (typeof nodes)[number]
    expect(dicaNoMomento(f, AGORA + 180_000)).toBe('general-purpose\ndescrição f\ndurou 45 s')
    expect(dicaNoMomento(nodes[0], AGORA + 180_000)).toBe(nodes[0].dica)
  })

  it('P8: dois workers na mesma sessão e worker na sessão do orquestrador não repetem ids nem a lista de subagentes', () => {
    const t = task({ workers: [worker('a', { sessao: 'sessao-x' }), worker('b', { sessao: 'sessao-x' }), worker('c', { sessao: 'sessao-orq' })] })
    const { nodes, setas } = montarFluxo(t, [
      { id: 'sessao-orq', estado: 'working', subagentes: [sub('y')] },
      { id: 'sessao-x', estado: 'working', subagentes: [sub('x')] }
    ])
    const ids = nodes.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(setas.map((s) => s.id)).size).toBe(setas.length)
    // Cada sessão mostra os subagentes uma vez, embaixo do primeiro agente que a tem.
    expect(ids.filter((id) => id.startsWith('sub:'))).toEqual(['sub:y@orquestrador', 'sub:x@worker:a'])
  })

  it('P8: chave de worker repetida ganha sufixo no id do node', () => {
    const { nodes } = montarFluxo(task({ workers: [worker('a'), worker('a', { sessao: 'sessao-b' })] }), sessoes)
    expect(nodes.map((n) => n.id)).toEqual(['orquestrador', 'worker:a', 'worker:a~2'])
  })

  // 3 workers com 9 subagentes cada (4 + 3 nodes e os 2 grupos), o caso do problema E: 6376 px numa fileira só.
  const nove = (prefixo: string) => [
    ...Array.from({ length: 6 }, (_, i) => sub(`${prefixo}t${i}`, { inicio: i })),
    ...Array.from({ length: 5 }, (_, i) => sub(`${prefixo}f${i}`, { estado: 'terminou', inicio: i, fim: 10 + i }))
  ]
  const tresComNove = () => {
    const t = task({ workers: [worker('a'), worker('b'), worker('c')] })
    return posicionar(
      montarFluxo(
        t,
        ['a', 'b', 'c'].map((w) => ({ id: `sessao-${w}`, estado: 'working' as const, subagentes: nove(w) })),
        AGORA
      )
    )
  }

  it('P5: com 3 workers e 9 subagentes cada, o mapa tem 792 px de largura, não 6376', () => {
    const fluxo = tresComNove()
    expect(fluxo.nodes.filter((n) => DO_SUBAGENTE.includes(n.tipo))).toHaveLength(27)
    expect(fluxo.largura).toBe(792)
    expect(fluxo.largura).toBeLessThan(1000)
  })

  it('P5: os subagentes ficam empilhados embaixo do worker, recuados, sem sobrepor ninguém', () => {
    const fluxo = tresComNove()
    const a = fluxo.posicoes['worker:a']
    const doA = fluxo.nodes.filter((n) => n.id.endsWith('@worker:a') || n.id.startsWith('grupo:worker:a:'))
    expect(doA).toHaveLength(9)
    for (const n of doA) {
      expect(fluxo.posicoes[n.id].x).toBe(a.x + RECUO_DA_LISTA)
      expect(fluxo.posicoes[n.id].y).toBeGreaterThan(a.y + 84)
    }
    const caixas = fluxo.nodes.map((n) => ({ id: n.id, ...fluxo.posicoes[n.id], ...tamanhoDoNode(n.tipo) }))
    for (const c of caixas) {
      for (const d of caixas) {
        if (c.id >= d.id) continue
        const sobrepoe = c.x < d.x + d.largura && d.x < c.x + c.largura && c.y < d.y + d.altura && d.y < c.y + c.altura
        expect(sobrepoe, `${c.id} e ${d.id}`).toBe(false)
      }
    }
  })

  it('P5: o neto fica embaixo do filho, um nível mais recuado; a lista do orquestrador fica ao lado dele, antes dos workers', () => {
    const fluxo = posicionar(
      montarFluxo(task(), [
        { id: 'sessao-orq', estado: 'working', subagentes: [sub('o1'), sub('o2', { inicio: 2_000 })] },
        { id: 'sessao-a', estado: 'working', subagentes: [sub('filho'), sub('neto', { pai: 'filho' }), sub('irmao', { inicio: 2_000 })] }
      ])
    )
    const p = fluxo.posicoes
    expect(p['sub:neto@worker:a'].x).toBe(p['sub:filho@worker:a'].x + RECUO_DA_LISTA)
    expect(p['sub:filho@worker:a'].y).toBeLessThan(p['sub:neto@worker:a'].y)
    expect(p['sub:neto@worker:a'].y).toBeLessThan(p['sub:irmao@worker:a'].y)
    expect(p['sub:o1@orquestrador'].x).toBeGreaterThan(p.orquestrador.x + 240)
    expect(p['sub:o2@orquestrador'].y + 64).toBeLessThan(p['worker:a'].y)
    expect(Math.min(...Object.values(p).map((x) => x.x))).toBe(0)
  })

  it('P5: a seta para subagente sai pelo tronco (pelo lado, no orquestrador) e entra pela esquerda', () => {
    expect(ligacaoDaSeta('orquestrador', 'worker')).toEqual({ de: 'baixo', para: 'topo' })
    expect(ligacaoDaSeta('orquestrador', 'subagente')).toEqual({ de: 'lado', para: 'esquerda' })
    expect(ligacaoDaSeta('worker', 'grupo-subagentes')).toEqual({ de: 'tronco', para: 'esquerda' })
    expect(ligacaoDaSeta('subagente', 'subagente')).toEqual({ de: 'tronco', para: 'esquerda' })
  })
})

const DO_SUBAGENTE: string[] = ['subagente', 'grupo-subagentes', 'workflow']
