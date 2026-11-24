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
