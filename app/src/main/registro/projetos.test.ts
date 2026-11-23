import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  acrescentarEvento,
  confirmarTask,
  criarDecisao,
  definirEstrategia,
  pastaTask,
  proporTask,
  registrarConversa,
  responderDecisao
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { Projeto, Sessao } from '@shared/protocolo'
import { type ConversaLida, etiquetaDe, lerProjeto, montarTasks, sessaoDaConversa, workersDaTask } from './projetos'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function projetoTemporario(id = 'r1'): Projeto {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-projeto-'))
  pastas.push(caminho)
  return { id, nome: `projeto-${id}`, caminho }
}

const sessao = (id: string, mudanca: Partial<Sessao> = {}): Sessao => ({
  id,
  agente: 'claude',
  tipo: 'terminal',
  estado: 'done',
  projetoId: 'r1',
  projeto: 'projeto-r1',
  workspace: 'main',
  worktreeId: 'r1::C:/p',
  painel: null,
  titulo: '',
  ultimaMensagem: '',
  atualizadaEm: 0,
  desde: 0,
  terminal: null,
  aceitaEscrita: false,
  adormecida: true,
  fechada: false,
  vinculo: null,
  marca: null,
  pedido: null,
  ...mudanca
})

const semDispatch = () => null

describe('sessaoDaConversa', () => {
  const conversa: ConversaLida = { id: 'C-9879cc', pedido: '', iniciadaEm: '', sessionId: null, terminalId: null, paneKey: null, orcaSessionId: null }

  it('task do plugin: o id gravado pelo plugin não é o do CLI, mas o terminal liga (AT-017)', () => {
    const c = { ...conversa, sessionId: '87bb493c-34cb-4ebc-9d20-53c457b789b3', terminalId: 'term_5730' }
    const s = sessaoDaConversa(c, [sessao('0194f762-a392', { terminal: 'term_5730' }), sessao('outra', { terminal: 'term_x' })], 'r1')
    expect(s?.id).toBe('0194f762-a392')
  })

  it('o id do Orca no formato claude_<uuid> casa com o uuid que o plugin gravou', () => {
    const c = { ...conversa, sessionId: '3ae8fc63-932e-4c34-9b6f-73073cf4342a' }
    expect(sessaoDaConversa(c, [sessao('claude_3ae8fc63_932e_4c34_9b6f_73073cf4342a')], 'r1')?.id).toBe('claude_3ae8fc63_932e_4c34_9b6f_73073cf4342a')
  })

  it('conversa aberta pelo app casa pelo painel antes de o Orca dar o id; o título é a última pista', () => {
    expect(sessaoDaConversa({ ...conversa, paneKey: 'tab:leaf' }, [sessao('s1', { painel: 'tab:leaf' })], 'r1')?.id).toBe('s1')
    expect(sessaoDaConversa(conversa, [sessao('s2', { titulo: 'Conversa C-9879cc orq' })], 'r1')?.id).toBe('s2')
  })

  it('não liga sessão de outro projeto', () => {
    expect(sessaoDaConversa({ ...conversa, terminalId: 'term_1' }, [sessao('s1', { terminal: 'term_1', projetoId: 'r2' })], 'r1')).toBeNull()
  })
})

describe('workersDaTask (Decisão 8)', () => {
  const evento = (tipo: string, dados: Record<string, string>, texto = '') => ({ em: '2026-11-23T10:00:00Z', tipo, ator: 'orquestrador', texto, dados })

  it('liga pelo terminal do dispatch e marca a entrega', () => {
    const eventos = [
      evento('worker-iniciado', { agente: 'codex', dispatch: 'ctx_a' }, 'mapear'),
      evento('worker-iniciado', { agente: 'claude', dispatch: 'ctx_b' }, 'revisar'),
      evento('worker-entrega', { dispatch: 'ctx_a', status: 'DONE' }, 'mapeado')
    ]
    const sessoes = [sessao('sa', { terminal: 'term_a', agente: 'codex', estado: 'done' }), sessao('sb', { terminal: 'term_b', estado: 'working' })]
    const workers = workersDaTask('t', eventos, sessoes, 'r1', (d) => ({ ctx_a: 'term_a', ctx_b: 'term_b' })[d] ?? null)
    expect(workers.map((w) => [w.chave, w.sessao, w.estado, w.entrega?.status ?? null])).toEqual([
      ['ctx_a', 'sa', 'done', 'DONE'],
      ['ctx_b', 'sb', 'working', null]
    ])
  })

  it('terminal gravado no evento vale; terminal que sumiu = fechada; sem pista = desconhecido', () => {
    const eventos = [evento('worker-iniciado', { terminal: 'term_vivo' }), evento('worker-iniciado', { dispatch: 'ctx_x' }), evento('worker-iniciado', {})]
    const workers = workersDaTask('t', eventos, [sessao('s', { terminal: 'term_vivo', estado: 'waiting' })], 'r1', () => 'term_morto')
    expect(workers.map((w) => [w.sessao, w.estado])).toEqual([
      ['s', 'waiting'],
      [null, 'fechada'],
      [null, 'desconhecido']
    ])
  })

  it('a etiqueta [orq:<task>] no título liga worker sem outra pista', () => {
    expect(etiquetaDe('[orq:importar-notas] Mapear')).toBe('importar-notas')
    const workers = workersDaTask('importar-notas', [evento('worker-iniciado', { agente: 'claude' })], [sessao('w', { titulo: '[orq:importar-notas] Mapear' })], 'r1', semDispatch)
    expect(workers).toHaveLength(1)
    expect(workers[0].sessao).toBe('w')
  })
})

describe('lerProjeto + montarTasks com arquivos reais do registro', () => {
  it('a task do plugin aparece com estratégia, workers, decisões e eventos, sem conversão (AT-017, SC9)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-9879cc', { agente: 'claude', sessionId: '87bb493c-0000', terminalId: 'term_orq' })
    const { task } = proporTask(projeto.caminho, { titulo: 'CAT-03 etapa C', pedido: 'Revisar o fechamento', criterios: ['testes passam'], conversa: 'C-9879cc' })
    responderDecisao(projeto.caminho, task.id, 'D-001', 'Confirmar')
    confirmarTask(projeto.caminho, task.id)
    definirEstrategia(projeto.caminho, task.id, 'planejar-grande', 'muito para ler')
    acrescentarEvento(pastaTask(projeto.caminho, task.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'codex', dispatch: 'ctx_1', resumo: 'mapear' })
    criarDecisao(projeto.caminho, task.id, { categoria: 'escopo', pergunta: 'Incluir notas canceladas?', opcoes: ['Sim', 'Não'] })

    const sessoes = [sessao('orq', { terminal: 'term_orq', estado: 'done' }), sessao('w1', { terminal: 'term_w1', agente: 'codex', estado: 'working' })]
    const { tasks, vinculos, orquestradores } = montarTasks([lerProjeto(projeto)], sessoes, (d) => (d === 'ctx_1' ? 'term_w1' : null))

    expect(tasks).toHaveLength(1)
    const t = tasks[0]
    expect(t).toMatchObject({ chave: `r1/${task.id}`, titulo: 'CAT-03 etapa C', estado: 'confirmada', andamento: 'esperando', orquestrador: 'orq' })
    expect(t.estrategia?.rotulo).toBe('Planejar grande, executar pequeno')
    expect(t.decisoes.map((d) => [d.id, d.tipo, d.resposta])).toEqual([
      ['D-001', 'confirmar-task', 'Confirmar'],
      ['D-002', 'decisao', null]
    ])
    expect(t.workers.map((w) => [w.sessao, w.estado])).toEqual([['w1', 'working']])
    expect(t.eventos.map((e) => e.tipo)).toEqual(['task-proposta', 'decisao-criada', 'decisao-respondida', 'task-confirmada', 'estrategia', 'worker-iniciado', 'decisao-criada'])
    expect(vinculos.get('orq')).toMatchObject({ papel: 'orquestrador', conversa: 'C-9879cc', tasks: [{ id: task.id }] })
    expect(vinculos.get('w1')).toMatchObject({ papel: 'worker', tasks: [{ id: task.id }] })
    expect(orquestradores.get('r1/C-9879cc')).toBe('orq')
  })

  it('conversa sem task aparece só enquanto a sessão está aberta (AT-008)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-aaaaaa', { paneKey: 'tab:leaf' })
    writeFileSync(join(projeto.caminho, '.claude', 'orq', 'conversas', 'C-aaaaaa.md'), '# Pedido do Marcus\n\nImportar notas\n')
    registrarConversa(projeto.caminho, 'C-bbbbbb', { terminalId: 'term_fechado' })
    const { conversas, vinculos } = montarTasks([lerProjeto(projeto)], [sessao('nova', { painel: 'tab:leaf', estado: 'working' })], semDispatch)
    expect(conversas.map((c) => [c.id, c.sessao, c.pedido])).toEqual([['C-aaaaaa', 'nova', 'Importar notas']])
    expect(vinculos.get('nova')?.papel).toBe('orquestrador')
  })

  it('task com arquivo inválido aparece com o erro e o caminho; as outras seguem', () => {
    const projeto = projetoTemporario()
    proporTask(projeto.caminho, { titulo: 'Boa', pedido: 'ok' })
    const quebrada = join(projeto.caminho, '.claude', 'orq', 'tasks', 'quebrada')
    mkdirSync(quebrada, { recursive: true })
    writeFileSync(join(quebrada, 'task.json'), '{ isto não é json')
    const { tasks } = montarTasks([lerProjeto(projeto)], [], semDispatch)
    expect(tasks.map((t) => [t.id, Boolean(t.erro)]).sort()).toEqual([
      ['boa', false],
      ['quebrada', true]
    ])
    expect(tasks.find((t) => t.id === 'quebrada')?.erro).toContain('quebrada')
  })

  it('projeto sem .claude/orq não tem tasks e não quebra', () => {
    const projeto = projetoTemporario()
    expect(lerProjeto(projeto)).toMatchObject({ tasks: [], conversas: [], erro: null })
  })

  it('duas tasks de projetos diferentes não se misturam (AT-010)', () => {
    const a = projetoTemporario('ra')
    const b = projetoTemporario('rb')
    proporTask(a.caminho, { titulo: 'Mesma', pedido: 'a' })
    proporTask(b.caminho, { titulo: 'Mesma', pedido: 'b' })
    const { tasks } = montarTasks([lerProjeto(a), lerProjeto(b)], [], semDispatch)
    expect(tasks.map((t) => [t.chave, t.pedido])).toEqual([
      ['ra/mesma', 'a'],
      ['rb/mesma', 'b']
    ])
  })
})
