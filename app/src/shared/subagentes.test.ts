import { describe, expect, it } from 'vitest'
import amostras from '../../test/amostras/ganchos-subagentes.json'
import type { EventoDeGancho } from './estadoPorGancho'
import {
  type EstadoDosSubagentes,
  SUBAGENTES_POR_SESSAO,
  type SubagenteDaSessao,
  type SubagenteNaTranscricao,
  aplicarAosSubagentes,
  daTranscricao,
  interromper,
  limitar,
  mesclarMeta,
  subagentesNaLista,
  vazioDeSubagentes
} from './subagentes'

type Amostra = EventoDeGancho & { ms: number }
const rodada1 = amostras.rodada1.eventos as unknown as Amostra[]
const rodada2 = amostras.rodada2.eventos as unknown as Amostra[]

/** Passa os eventos pelo redutor, com o instante gravado no passo 0. */
const reproduzir = (eventos: Amostra[], inicial: EstadoDosSubagentes = vazioDeSubagentes(), base = 1_000_000): EstadoDosSubagentes =>
  eventos.reduce((s, e) => aplicarAosSubagentes(s, e, base + e.ms), inicial)

const porId = (s: EstadoDosSubagentes) => Object.fromEntries(s.lista.map((x) => [x.id, x]))

describe('aplicarAosSubagentes com os ganchos reais do passo 0 (AT-S13)', () => {
  it('rodada 1: cinco subagentes, cada um com a sua descrição, todos terminados, na ordem real (AT-S01, AT-S02)', () => {
    const s = reproduzir(rodada1)
    const x = porId(s)
    expect(s.lista.map((i) => [i.tipo, i.descricao, i.estado])).toEqual([
      ['Explore', 'listar arquivos fg', 'terminou'],
      ['general-purpose', 'rapido bg', 'terminou'],
      ['general-purpose', 'lento bg A', 'terminou'],
      ['general-purpose', 'lento bg B', 'terminou'],
      ['general-purpose', 'neto fg', 'terminou']
    ])
    // O rápido termina primeiro; os lentos depois, cada um no seu SubagentStop.
    expect(x.a7d65047e7e5fc017.fim).toBeLessThan(x.a3f440b19301453fd.fim as number)
    expect(x.a3f440b19301453fd.fim).toBeLessThan(x.ab1493597ef389664.fim as number)
    expect(s.chamadas).toEqual([])
  })

  it('no meio da rodada: o rápido terminou e os dois lentos continuam trabalhando (AT-S02, M4)', () => {
    const ate = rodada1.findIndex((e) => e.hook_event_name === 'SubagentStop' && e.agent_id === 'a7d65047e7e5fc017')
    const x = porId(reproduzir(rodada1.slice(0, ate + 1)))
    expect(x.a7d65047e7e5fc017.estado).toBe('terminou')
    expect(x.ab1493597ef389664).toMatchObject({ estado: 'trabalhando', descricao: 'lento bg A', fim: null })
    expect(x.a3f440b19301453fd).toMatchObject({ estado: 'trabalhando', descricao: 'lento bg B' })
  })

  it('o neto fica com o subagente que o disparou como pai (AT-S12, M5)', () => {
    const x = porId(reproduzir(rodada1))
    expect(x.a46ef75faff824686.pai).toBe('a3f440b19301453fd')
    expect(x.ab1493597ef389664.pai).toBeNull()
    expect(x.adf9a924a603a7d5a.pai).toBeNull()
  })

  it('início até 2 s depois do gancho: o item nasce no próprio SubagentStart (SC1)', () => {
    const i = rodada1.findIndex((e) => e.hook_event_name === 'SubagentStart')
    const s = reproduzir(rodada1.slice(0, i + 1))
    expect(s.lista).toEqual([{ id: 'adf9a924a603a7d5a', tipo: 'Explore', descricao: 'listar arquivos fg', estado: 'trabalhando', pai: null, inicio: 1_000_000 + rodada1[i].ms, fim: null, workflow: null }])
  })

  it('rodada 2: agentes de Workflow chegam como workflow-subagent e ficam ligados ao run (Q4)', () => {
    const s = reproduzir(rodada2)
    const doWorkflow = s.lista.filter((x) => x.tipo === 'workflow-subagent')
    expect(doWorkflow).toHaveLength(2)
    expect(doWorkflow.every((x) => x.workflow?.id === 'wf_5ddbc129-ab8' && x.workflow.nome === 'ok-dois-agentes')).toBe(true)
    expect(doWorkflow.every((x) => x.estado === 'terminou')).toBe(true)
    // O general-purpose "texto grande" ficou sem SubagentStop (a sessão foi morta): continua trabalhando até a sessão sair.
    expect(s.lista.find((x) => x.tipo === 'general-purpose')).toMatchObject({ descricao: 'texto grande', estado: 'trabalhando' })
  })
})

describe('aplicarAosSubagentes: casos de borda', () => {
  const pre = (toolUseId: string, descricao: string, tipo?: string, agentId?: string): EventoDeGancho => ({
    hook_event_name: 'PreToolUse',
    tool_name: 'Agent',
    tool_use_id: toolUseId,
    tool_input: { description: descricao, ...(tipo ? { subagent_type: tipo } : {}) },
    ...(agentId ? { agent_id: agentId } : {})
  })
  const inicio = (id: string, tipo = 'general-purpose'): EventoDeGancho => ({ hook_event_name: 'SubagentStart', agent_id: id, agent_type: tipo })
  const fim = (id: string): EventoDeGancho => ({ hook_event_name: 'SubagentStop', agent_id: id, agent_type: 'general-purpose' })
  const aplicar = (eventos: EventoDeGancho[], s = vazioDeSubagentes()) => eventos.reduce((acc, e, i) => aplicarAosSubagentes(acc, e, 1000 + i), s)

  it('fim fora de ordem: cada um termina sozinho', () => {
    const s = aplicar([pre('t1', 'um'), inicio('a1'), pre('t2', 'dois'), inicio('a2'), pre('t3', 'três'), inicio('a3'), fim('a3'), fim('a1')])
    expect(s.lista.map((x) => [x.descricao, x.estado])).toEqual([
      ['um', 'terminou'],
      ['dois', 'trabalhando'],
      ['três', 'terminou']
    ])
  })

  it('fim sem início e agent_type vazio (agentes internos, /btw) são ignorados, sem erro (M8, AT-S10)', () => {
    const s = aplicar([fim('fantasma'), { hook_event_name: 'SubagentStart', agent_id: 'interno', agent_type: '' }, { hook_event_name: 'SubagentStart', agent_id: 'interno2' }, fim('interno')])
    expect(s.lista).toEqual([])
  })

  it('sem subagent_type a chamada vale como general-purpose; tipo diferente não pareia', () => {
    const s = aplicar([pre('t1', 'explorar', 'Explore'), pre('t2', 'padrão'), inicio('a1', 'general-purpose'), inicio('a2', 'Explore')])
    expect(s.lista.map((x) => [x.tipo, x.descricao])).toEqual([
      ['general-purpose', 'padrão'],
      ['Explore', 'explorar']
    ])
  })

  it('sem chamada pendente: descrição nula; o PostToolUse do Agent com agentId corrige (segundo plano)', () => {
    let s = aplicar([inicio('a1')])
    expect(s.lista[0].descricao).toBeNull()
    s = aplicarAosSubagentes(s, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 't9', tool_input: { description: 'revisar' }, tool_response: { status: 'async_launched', agentId: 'a1' } }, 2000)
    expect(s.lista[0].descricao).toBe('revisar')
  })

  it('três do mesmo tipo com os inícios em ordem trocada: o resultado do Agent e o .meta.json acertam as descrições (AT-S02)', () => {
    // Pareamento pela ordem erra (a1 pega "um", mas a1 é o "três"); o PostToolUse com agentId corrige cada um.
    let s = aplicar([pre('t1', 'um'), pre('t2', 'dois'), pre('t3', 'três'), inicio('a3'), inicio('a1'), inicio('a2')])
    expect(s.lista.map((x) => x.descricao)).toEqual(['um', 'dois', 'três'])
    const resultado = (t: string, d: string, a: string): EventoDeGancho => ({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: t, tool_input: { description: d }, tool_response: { status: 'async_launched', agentId: a } })
    s = aplicar([resultado('t1', 'um', 'a1'), resultado('t2', 'dois', 'a2'), resultado('t3', 'três', 'a3')], s)
    expect(Object.fromEntries(s.lista.map((x) => [x.id, x.descricao]))).toEqual({ a1: 'um', a2: 'dois', a3: 'três' })
    // Sem o resultado, o .meta.json faz o mesmo.
    expect(mesclarMeta(s.lista[0], { description: 'três' }, null).descricao).toBe('três')
  })

  it('resultado do Agent antes do início (visto no passo 0): o início pega a chamada certa pelo id', () => {
    const s = aplicar([pre('t1', 'um'), pre('t2', 'dois'), { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 't2', tool_input: { description: 'dois' }, tool_response: { agentId: 'a2' } }, inicio('a2'), inicio('a1')])
    expect(Object.fromEntries(s.lista.map((x) => [x.id, x.descricao]))).toEqual({ a2: 'dois', a1: 'um' })
  })

  it('início repetido não duplica; chamada velha (60 s) não pareia mais', () => {
    let s = aplicar([pre('t1', 'velha'), inicio('a1'), inicio('a1')])
    expect(s.lista).toHaveLength(1)
    s = aplicarAosSubagentes(s, pre('t2', 'esquecida'), 10_000)
    s = aplicarAosSubagentes(s, inicio('a2'), 80_000)
    expect(s.lista[1].descricao).toBeNull()
  })

  it('a lista guarda no máximo 50 por sessão; os trabalhando nunca saem (M10)', () => {
    const eventos: EventoDeGancho[] = []
    for (let i = 0; i < 60; i += 1) eventos.push(inicio(`a${i}`), ...(i < 55 ? [fim(`a${i}`)] : []))
    const s = aplicar(eventos)
    expect(s.lista).toHaveLength(SUBAGENTES_POR_SESSAO)
    expect(s.lista.filter((x) => x.estado === 'trabalhando')).toHaveLength(5)
    expect(s.lista.some((x) => x.id === 'a0')).toBe(false)
    expect(s.lista.some((x) => x.id === 'a59')).toBe(true)
  })

  it('segundo plano sem SubagentStart (worker do print, Claude Code 2.1.332): o resultado "async_launched" já cria o item trabalhando', () => {
    // Cinco Agent na mesma resposta, sem run_in_background: os PreToolUse saem enquanto o modelo escreve, os
    // resultados todos juntos. Nenhum SubagentStart: mesmo assim os cinco aparecem, cada um com a sua descrição.
    const nomes: [string, string, string][] = [
      ['t1', 'Explore', 'Inventário local'],
      ['t2', 'general-purpose', 'Anthropic oficial (web)'],
      ['t3', 'general-purpose', 'Ferramentas para o Hub (web)'],
      ['t4', 'general-purpose', 'Ferramentas para o Orquestrador (web)'],
      ['t5', 'general-purpose', 'Uso real relatado (web)']
    ]
    const eventos: EventoDeGancho[] = [
      ...nomes.map(([t, tipo, d]) => pre(t, d, tipo)),
      ...nomes.map(([t, tipo, d], i): EventoDeGancho => ({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: t, tool_input: { description: d, subagent_type: tipo }, tool_response: { status: 'async_launched', isAsync: true, agentId: `a${i}`, description: d } })),
      { hook_event_name: 'Stop' }
    ]
    let s = aplicar(eventos)
    expect(s.lista.map((x) => [x.id, x.tipo, x.descricao, x.estado])).toEqual(nomes.map(([, tipo, d], i) => [`a${i}`, tipo, d, 'trabalhando']))
    expect(s.chamadas).toEqual([])
    // O SubagentStart que chegar depois só confirma; o SubagentStop termina.
    s = aplicar([inicio('a1'), fim('a1')], s)
    expect(s.lista).toHaveLength(5)
    expect(porId(s).a1.estado).toBe('terminou')
  })

  it('resultado do Agent em primeiro plano sem início conhecido não cria item (só a chamada espera o início)', () => {
    const s = aplicar([pre('t1', 'um'), { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 't1', tool_input: { description: 'um' }, tool_response: { status: 'completed', agentId: 'a1' } }])
    expect(s.lista).toEqual([])
  })

  it('evento que não é de subagente devolve o mesmo estado', () => {
    const s = vazioDeSubagentes()
    expect(aplicarAosSubagentes(s, { hook_event_name: 'Stop' }, 1)).toBe(s)
  })
})

describe('mesclarMeta, daTranscricao e interromper', () => {
  const item: SubagenteDaSessao = { id: 'a1', tipo: 'general-purpose', descricao: 'trocada', estado: 'trabalhando', pai: null, inicio: 1, fim: null, workflow: null }

  it('o .meta.json vence o pareamento na descrição e no pai (Decisão 43)', () => {
    const meta = amostras.rodada1.subagents['agent-a46ef75faff824686.meta.json']
    expect(mesclarMeta(item, meta, null)).toMatchObject({ descricao: 'neto fg', pai: 'a3f440b19301453fd', estado: 'trabalhando' })
    expect(mesclarMeta(item, {}, null)).toEqual(item)
    expect(mesclarMeta({ ...item, workflow: { id: 'workflow', nome: 'ok' } }, {}, 'wf_1')).toMatchObject({ workflow: { id: 'wf_1', nome: 'ok' } })
  })

  const daAmostra = (nome: string, mudanca: Partial<SubagenteNaTranscricao> = {}): SubagenteNaTranscricao => {
    const meta = (amostras.rodada1.subagents as Record<string, SubagenteNaTranscricao['meta']>)[nome]
    return { agentId: nome.slice(6, -10), meta, workflow: null, terminou: meta.finished === true, criadoEm: 10, mudadoEm: 20, ...mudanca }
  }

  it('reabrir: terminado vira "terminou"; sem fim e sessão encerrada, "interrompido", nunca trabalhando (M6, AT-S04, AT-S05)', () => {
    const lista = daTranscricao([daAmostra('agent-a7d65047e7e5fc017.meta.json'), daAmostra('agent-ab1493597ef389664.meta.json', { terminou: false, criadoEm: 5 })], false)
    expect(lista.map((x) => [x.descricao, x.estado, x.fim])).toEqual([
      ['lento bg A', 'interrompido', null],
      ['rapido bg', 'terminou', 20]
    ])
    expect(daTranscricao([daAmostra('agent-ab1493597ef389664.meta.json', { terminou: false })], true)[0].estado).toBe('trabalhando')
  })

  it('reabrir: o neto mantém o pai; meta sem agentType fica de fora', () => {
    const [neto] = daTranscricao([daAmostra('agent-a46ef75faff824686.meta.json'), { ...daAmostra('agent-a7d65047e7e5fc017.meta.json'), meta: { description: 'x' } }], false)
    expect(neto).toMatchObject({ descricao: 'neto fg', pai: 'a3f440b19301453fd', estado: 'terminou' })
    expect(daTranscricao([{ ...daAmostra('agent-a7d65047e7e5fc017.meta.json'), meta: { description: 'x' } }], false)).toEqual([])
  })

  it('a sessão saiu: o que trabalhava fica interrompido; o resto não muda (Decisão 46)', () => {
    const lista = interromper([item, { ...item, id: 'a2', estado: 'terminou', fim: 5 }], 99)
    expect(lista.map((x) => [x.estado, x.fim])).toEqual([
      ['interrompido', 99],
      ['terminou', 5]
    ])
  })

  it('limitar não mexe em lista dentro do limite', () => {
    const lista = [item]
    expect(limitar(lista)).toBe(lista)
  })
})

describe('subagentesNaLista (lista de Conversas)', () => {
  const sub = (id: string, estado: SubagenteDaSessao['estado'], inicio: number, fim: number | null = null, extra: Partial<SubagenteDaSessao> = {}): SubagenteDaSessao => ({
    id,
    tipo: 'general-purpose',
    descricao: `faz ${id}`,
    estado,
    pai: null,
    inicio,
    fim,
    workflow: null,
    ...extra
  })

  it('sessão sem subagentes: nulo (a linha dela fica como hoje)', () => {
    expect(subagentesNaLista(undefined)).toBeNull()
    expect(subagentesNaLista([])).toBeNull()
  })

  it('o caso do print: cinco em segundo plano, todos trabalhando, na ordem de início, com tipo e descrição', () => {
    const lista = [sub('b', 'trabalhando', 2), sub('a', 'trabalhando', 1, null, { tipo: 'Explore', descricao: 'Inventário local' }), sub('c', 'trabalhando', 3), sub('d', 'trabalhando', 4), sub('e', 'trabalhando', 5)]
    const m = subagentesNaLista(lista)
    expect(m?.linhas.map((l) => [l.id, l.titulo, l.estado])).toEqual([
      ['a', 'Explore', 'trabalhando'],
      ['b', 'general-purpose', 'trabalhando'],
      ['c', 'general-purpose', 'trabalhando'],
      ['d', 'general-purpose', 'trabalhando'],
      ['e', 'general-purpose', 'trabalhando']
    ])
    expect(m?.linhas[0].descricao).toBe('Inventário local')
    expect(m).toMatchObject({ total: 5, trabalhando: 5, resumo: '5 subagentes, 5 trabalhando', maisTerminados: [] })
  })

  it('todos os ativos e só os terminados mais recentes; o resto vira "+N terminados"', () => {
    const lista = [sub('t1', 'terminou', 1, 10), sub('t2', 'terminou', 2, 30), sub('i1', 'interrompido', 3, 20), sub('t3', 'terminou', 4, 40), sub('w1', 'trabalhando', 5), sub('w2', 'trabalhando', 6)]
    const m = subagentesNaLista(lista)
    expect(m?.linhas.map((l) => l.id)).toEqual(['w1', 'w2', 't3', 't2'])
    expect(m?.maisTerminados.map((l) => l.id)).toEqual(['i1', 't1'])
    expect(m?.resumo).toBe('6 subagentes, 2 trabalhando')
    expect(subagentesNaLista(lista, 0)?.linhas.map((l) => l.id)).toEqual(['w1', 'w2'])
  })

  it('só terminados: o resumo não fala em trabalhando; um só, no singular', () => {
    expect(subagentesNaLista([sub('a', 'terminou', 1, 2)])).toMatchObject({ resumo: '1 subagente', trabalhando: 0, total: 1 })
  })

  it('agentes de um workflow viram uma linha só, como no Fluxo, mas contam um a um no total', () => {
    const wf = { id: 'wf_1', nome: 'revisao' }
    const lista = [sub('x', 'trabalhando', 1, null, { tipo: 'workflow-subagent', workflow: wf }), sub('y', 'terminou', 2, 3, { tipo: 'workflow-subagent', workflow: wf }), sub('z', 'terminou', 4, 5)]
    const m = subagentesNaLista(lista)
    expect(m?.linhas).toEqual([
      { id: 'wf:wf_1', titulo: 'Workflow · revisao', descricao: '2 agentes, 1 trabalhando', estado: 'trabalhando' },
      { id: 'z', titulo: 'general-purpose', descricao: 'faz z', estado: 'terminou' }
    ])
    expect(m).toMatchObject({ total: 3, trabalhando: 1 })
    const parado = subagentesNaLista([sub('x', 'interrompido', 1, 2, { workflow: wf }), sub('y', 'terminou', 2, 3, { workflow: wf })])
    expect(parado?.linhas[0]).toMatchObject({ estado: 'interrompido', descricao: '2 agentes, 0 trabalhando' })
  })
})
