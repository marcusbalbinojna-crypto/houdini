import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { confirmarTask, criarDecisao, marcarAviso, proporTask, responderDecisao } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { Projeto, Sessao, TaskCartao } from '@shared/protocolo'
import { avisoDeDecisao, criarDecisoes } from './decisoes'
import { lerProjeto, montarTasks } from './projetos'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function montar(estadoDoOrquestrador: Sessao['estado'] | null) {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-decisoes-'))
  pastas.push(caminho)
  const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
  const { task } = proporTask(caminho, { titulo: 'Importar', pedido: 'notas' })
  responderDecisao(caminho, task.id, 'D-001', 'Confirmar')
  marcarAviso(caminho, task.id, 'D-001')
  confirmarTask(caminho, task.id)
  criarDecisao(caminho, task.id, { categoria: 'escopo', pergunta: 'Incluir canceladas?', opcoes: ['Sim', 'Não'] })
  const sessao = estadoDoOrquestrador ? ({ id: 'orq', estado: estadoDoOrquestrador, terminal: 'term_orq' } as Sessao) : null
  const avisos: string[] = []
  let tempo = 1_000_000
  const decisoes = criarDecisoes({
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    orquestrador: async () => sessao,
    avisar: async (s, texto) => {
      if (s.estado !== 'done') throw new Error('o orquestrador não está parado')
      avisos.push(texto)
    },
    agora: () => tempo
  })
  const arquivo = (id: string) => JSON.parse(readFileSync(join(caminho, '.claude', 'orq', 'tasks', task.id, 'decisoes', `${id}.json`), 'utf8'))
  const tasks = (): TaskCartao[] =>
    montarTasks([lerProjeto(projeto)], [], () => null).tasks.map((t) => ({ ...t, orquestrador: sessao?.id ?? null, orquestradorEstado: sessao?.estado ?? null }))
  return { projeto, task: task.id, decisoes, avisos, arquivo, tasks, sessao, avancar: (ms: number) => (tempo += ms) }
}

describe('criarDecisoes', () => {
  it('grava a resposta, avisa com a linha fixa e marca como avisada (AT-007)', async () => {
    const m = montar('done')
    const entrega = await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Não')
    expect(entrega).toEqual({ gravada: true, aviso: 'entregue', motivo: null })
    expect(m.avisos).toEqual([avisoDeDecisao(m.task, 'D-002')])
    expect(m.avisos[0]).not.toContain('Não')
    expect(m.arquivo('D-002')).toMatchObject({ resposta: 'Não' })
    expect(m.arquivo('D-002').avisadaEm).toBeTruthy()
  })

  it('com o orquestrador trabalhando, a resposta fica gravada e o aviso pendente', async () => {
    const m = montar('working')
    const entrega = await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    expect(entrega.gravada).toBe(true)
    expect(entrega.aviso).toBe('pendente')
    expect(m.arquivo('D-002').resposta).toBe('Sim')
    expect(m.arquivo('D-002').avisadaEm).toBeUndefined()
  })

  it('sem sessão do orquestrador aberta: pendente com o motivo', async () => {
    const m = montar(null)
    const entrega = await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    expect(entrega).toMatchObject({ gravada: true, aviso: 'pendente' })
    expect(entrega.motivo).toContain('não está aberta')
  })

  it('não sobrescreve decisão já respondida', async () => {
    const m = montar('done')
    await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    const segunda = await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Não')
    expect(segunda.gravada).toBe(false)
    expect(m.arquivo('D-002').resposta).toBe('Sim')
  })

  it('entregarPendentes avisa quando o orquestrador parou, uma vez, respeitando o intervalo', async () => {
    const m = montar('done')
    responderDecisao(m.projeto.caminho, m.task, 'D-002', 'Sim')
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(1)
    expect(m.avisos).toHaveLength(1)
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(0)
    expect(m.avisos).toHaveLength(1)
  })

  it('entregarPendentes não tenta com o orquestrador trabalhando', async () => {
    const m = montar('working')
    responderDecisao(m.projeto.caminho, m.task, 'D-002', 'Sim')
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(0)
    expect(m.avisos).toHaveLength(0)
  })

  it('reavisar exige resposta e reenvia mesmo já avisada', async () => {
    const m = montar('done')
    expect((await m.decisoes.reavisar({ projetoId: 'r1', task: m.task, id: 'D-002' })).gravada).toBe(false)
    await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    await m.decisoes.reavisar({ projetoId: 'r1', task: m.task, id: 'D-002' })
    expect(m.avisos).toHaveLength(2)
  })

  it('trocar estratégia grava e avisa o orquestrador', async () => {
    const m = montar('done')
    const entrega = await m.decisoes.trocarEstrategia('r1', m.task, 'direto')
    expect(entrega.aviso).toBe('entregue')
    expect(m.avisos[0]).toContain('trocou a estratégia')
    expect(m.avisos[0]).toContain('worker só, sem rodadas de revisão')
    expect(m.avisos[0]).not.toContain('você mesmo')
    await expect(m.decisoes.trocarEstrategia('r1', m.task, 'inventada')).rejects.toThrow()
  })
})
