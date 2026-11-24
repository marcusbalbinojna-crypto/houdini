import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  acrescentarEvento,
  confirmarTask,
  criarDecisao,
  definirAgora,
  definirEstrategia,
  pastaTask,
  proporTask,
  registrarConversa,
  responderDecisao
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { Projeto, Sessao } from '@shared/protocolo'
import { type ConversaLida, etiquetaDe, lerProjeto, montarTasks, resumoDoAgora, sessaoDaConversa, workersDaTask } from './projetos'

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
  id, origem: 'orca', papelNoApp: null, encerrada: false, claudeSessionId: null, estadoAproximado: false,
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
  const conversa: ConversaLida = { id: 'C-9879cc', pedido: '', iniciadaEm: '', sessionId: null, terminalId: null, paneKey: null, orcaSessionId: null, claudeSessionId: null }

  it('task do plugin: o id gravado pelo plugin não é o do CLI; liga pelo id da conversa no título (AT-017)', () => {
    const c = { ...conversa, sessionId: '11111111-2222-4333-8444-555555555555', terminalId: 'term_5730' }
    const s = sessaoDaConversa(c, [sessao('orca-sessao-a', { terminal: 'term_5730', titulo: 'Conversa C-9879cc orq' }), sessao('outra', { terminal: 'term_x' })], 'r1')
    expect(s?.id).toBe('orca-sessao-a')
  })

  it('o terminal sozinho não liga: ele pode estar hospedando outra sessão', () => {
    const c = { ...conversa, terminalId: 'term_5730' }
    expect(sessaoDaConversa(c, [sessao('outra-conversa', { terminal: 'term_5730', titulo: 'Assunto novo' })], 'r1')).toBeNull()
  })

  it('com o id do Orca gravado, só esse id liga; depois de um /clear no mesmo terminal, nada herda a conversa (C1)', () => {
    const c = { ...conversa, orcaSessionId: 'sessao-original', terminalId: 'term_1', paneKey: 'tab:leaf' }
    const depoisDoClear = sessao('sessao-nova', { terminal: 'term_1', painel: 'tab:leaf', titulo: 'Conversa C-9879cc orq' })
    expect(sessaoDaConversa(c, [depoisDoClear], 'r1')).toBeNull()
    expect(sessaoDaConversa(c, [depoisDoClear, sessao('sessao-original')], 'r1')?.id).toBe('sessao-original')
    expect(sessaoDaConversa(c, [sessao('sessao-original', { fechada: true })], 'r1')).toBeNull()
  })

  it('o id do Orca no formato claude_<uuid> casa com o uuid que o plugin gravou', () => {
    const c = { ...conversa, sessionId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }
    expect(sessaoDaConversa(c, [sessao('claude_aaaaaaaa_bbbb_4ccc_8ddd_eeeeeeeeeeee')], 'r1')?.id).toBe('claude_aaaaaaaa_bbbb_4ccc_8ddd_eeeeeeeeeeee')
  })

  it('conversa aberta pelo app casa pelo painel antes de o Orca dar o id; o título é a última pista', () => {
    expect(sessaoDaConversa({ ...conversa, paneKey: 'tab:leaf' }, [sessao('s1', { painel: 'tab:leaf' })], 'r1')?.id).toBe('s1')
    expect(sessaoDaConversa(conversa, [sessao('s2', { titulo: 'Conversa C-9879cc orq' })], 'r1')?.id).toBe('s2')
  })

  it('não liga sessão de outro projeto', () => {
    expect(sessaoDaConversa(conversa, [sessao('s1', { titulo: 'Conversa C-9879cc', projetoId: 'r2' })], 'r1')).toBeNull()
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

  it('entrega sem dispatch só vai para um worker quando não há dúvida (I5)', () => {
    const ambigua = workersDaTask(
      't',
      [evento('worker-iniciado', { agente: 'codex' }), evento('worker-iniciado', { agente: 'codex' }), evento('worker-entrega', { status: 'DONE' }, 'feito')],
      [],
      'r1',
      semDispatch
    )
    expect(ambigua.map((w) => w.entrega)).toEqual([null, null])
    const unica = workersDaTask('t', [evento('worker-iniciado', { agente: 'codex' }), evento('worker-iniciado', { agente: 'claude' }), evento('worker-entrega', { agente: 'claude', status: 'DONE' })], [], 'r1', semDispatch)
    expect(unica.map((w) => w.entrega?.status ?? null)).toEqual([null, 'DONE'])
  })

  it('o mesmo dispatch registrado duas vezes não repete a chave', () => {
    const workers = workersDaTask('t', [evento('worker-iniciado', { dispatch: 'ctx_a' }), evento('worker-iniciado', { dispatch: 'ctx_a' })], [], 'r1', semDispatch)
    expect(new Set(workers.map((w) => w.chave)).size).toBe(2)
  })

  it('worker do app: modelo, effort e motivo do evento; sem os campos, o padrão (AT-M01, AT-M14, AT-M06, AT-M08, AT-M21)', () => {
    const eventos = [
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000001', modelo: 'claude-haiku-5-5', effort: 'low', motivoModelo: 'leitura curta' }),
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000002', modelo: 'claude-fable-5-2' }),
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000003', effort: 'high', motivoModelo: 'm' }),
      // Gravado antes desta frente: sem modelo nem effort.
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000004' })
    ]
    expect(workersDaTask('t', eventos, [], 'r1', semDispatch).map((w) => w.modelo)).toEqual([
      { id: 'claude-haiku-5-5', effort: 'low', motivo: 'leitura curta' },
      { id: 'claude-fable-5-2', effort: null, motivo: null },
      { id: null, effort: 'high', motivo: 'm' },
      { id: null, effort: null, motivo: null }
    ])
  })

  it('worker do Orca: sem modelo nem effort no evento, o app não sabe (null); com um deles, mostra (AT-M08, AT-M21)', () => {
    const eventos = [
      evento('worker-iniciado', { agente: 'codex', dispatch: 'ctx_a' }),
      evento('worker-iniciado', { agente: 'claude', dispatch: 'ctx_b', modelo: 'claude-opus-5-5' }),
      evento('worker-iniciado', { agente: 'claude', dispatch: 'ctx_c', effort: 'max' })
    ]
    expect(workersDaTask('t', eventos, [], 'r1', semDispatch).map((w) => w.modelo)).toEqual([
      null,
      { id: 'claude-opus-5-5', effort: null, motivo: null },
      { id: null, effort: 'max', motivo: null }
    ])
    const pelaEtiqueta = workersDaTask('importar', [], [sessao('w', { titulo: '[orq:importar] Mapear' })], 'r1', semDispatch)
    expect(pelaEtiqueta[0].modelo).toBeNull()
  })

  it('a etiqueta [orq:<task>] no título liga worker sem outra pista', () => {
    expect(etiquetaDe('[orq:importar-notas] Mapear')).toBe('importar-notas')
    const workers = workersDaTask('importar-notas', [evento('worker-iniciado', { agente: 'claude' })], [sessao('w', { titulo: '[orq:importar-notas] Mapear' })], 'r1', semDispatch)
    expect(workers).toHaveLength(1)
    expect(workers[0].sessao).toBe('w')
  })

  it('worker-movido: com para, o worker do app sai desta task (nem a etiqueta o traz de volta); com de, entra com modelo e motivo', () => {
    const app = sessao('T-00000001', { origem: 'app', papelNoApp: 'worker', estado: 'working', titulo: '[orq:antiga] Corrigir' })
    const naAntiga = [
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000001', modelo: 'claude-opus-5-5', effort: 'high', motivoModelo: 'bug' }, 'Corrigir'),
      evento('worker-iniciado', { agente: 'codex', workerApp: 'T-00000002' }, 'Testar'),
      evento('worker-movido', { workerApp: 'T-00000001', para: 'nova' }, 'passou para a task nova: Corrigir'),
      evento('worker-entrega', { workerApp: 'T-00000001', status: 'DONE' }, 'feito')
    ]
    expect(workersDaTask('antiga', naAntiga, [app], 'r1', semDispatch).map((w) => w.dispatch)).toEqual(['T-00000002'])

    const naNova = [
      evento('worker-entrega', { workerApp: 'T-00000001', status: 'DONE' }, 'corrigido'),
      evento(
        'worker-movido',
        { workerApp: 'T-00000001', de: 'antiga', papel: 'Corrigir', agente: 'claude', modelo: 'claude-opus-5-5', effort: 'high', motivoModelo: 'bug' },
        'veio da task antiga: Corrigir'
      )
    ]
    const [w] = workersDaTask('nova', naNova, [app], 'r1', semDispatch)
    expect(w).toMatchObject({ chave: 'T-00000001', agente: 'claude', resumo: 'Corrigir', dispatch: 'T-00000001', sessao: 'T-00000001', estado: 'working' })
    expect(w.modelo).toEqual({ id: 'claude-opus-5-5', effort: 'high', motivo: 'bug' })
    expect(w.entrega).toMatchObject({ status: 'DONE', resumo: 'corrigido' })
  })

  it('worker que vai e volta aparece uma vez só, sem chave repetida', () => {
    const eventos = [
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000001' }, 'a'),
      evento('worker-movido', { workerApp: 'T-00000001', para: 'nova' }),
      evento('worker-movido', { workerApp: 'T-00000001', de: 'nova', papel: 'a', agente: 'claude' })
    ]
    expect(workersDaTask('t', eventos, [], 'r1', semDispatch).map((w) => [w.chave, w.resumo])).toEqual([['T-00000001', 'a']])
  })
})

describe('lerProjeto + montarTasks com arquivos reais do registro', () => {
  it('a task do plugin aparece com estratégia, workers, decisões e eventos, sem conversão (AT-017, SC9)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-9879cc', { agente: 'claude', sessionId: 'id-do-plugin', terminalId: 'term_orq' })
    const { task } = proporTask(projeto.caminho, { titulo: 'CAT-03 etapa C', pedido: 'Revisar o fechamento', criterios: ['testes passam'], conversa: 'C-9879cc' })
    responderDecisao(projeto.caminho, task.id, 'D-001', 'Confirmar')
    confirmarTask(projeto.caminho, task.id)
    definirEstrategia(projeto.caminho, task.id, 'planejar-grande', 'muito para ler')
    acrescentarEvento(pastaTask(projeto.caminho, task.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'codex', dispatch: 'ctx_1', resumo: 'mapear' })
    criarDecisao(projeto.caminho, task.id, { categoria: 'escopo', pergunta: 'Incluir notas canceladas?', opcoes: ['Sim', 'Não'] })

    const sessoes = [sessao('orq', { terminal: 'term_orq', estado: 'done', titulo: 'Conversa C-9879cc orq' }), sessao('w1', { terminal: 'term_w1', agente: 'codex', estado: 'working' })]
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

  it('worker movido aparece só na task nova, no cartão e no vínculo da sessão (worker mover)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-b09190', { agente: 'claude', sessionId: 'id', terminalId: 'term_orq' })
    const antiga = proporTask(projeto.caminho, { titulo: 'Reorganizar a lista', pedido: 'p', criterios: [], conversa: 'C-b09190' }).task
    const nova = proporTask(projeto.caminho, { titulo: 'Aviso pendente', pedido: 'p', criterios: [], conversa: 'C-b09190' }).task
    const pastaAntiga = pastaTask(projeto.caminho, antiga.id)
    const pastaNova = pastaTask(projeto.caminho, nova.id)
    acrescentarEvento(pastaAntiga, { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', resumo: 'Corrigir o aviso', workerApp: 'T-1b50ef1f', modelo: 'claude-opus-5-5', effort: 'high', motivoModelo: 'bug' })
    acrescentarEvento(pastaNova, { tipo: 'worker-movido', ator: 'orquestrador', workerApp: 'T-1b50ef1f', de: antiga.id, resumo: `veio da task ${antiga.id}: Corrigir o aviso`, papel: 'Corrigir o aviso', agente: 'claude', modelo: 'claude-opus-5-5', effort: 'high', motivoModelo: 'bug' })
    acrescentarEvento(pastaAntiga, { tipo: 'worker-movido', ator: 'orquestrador', workerApp: 'T-1b50ef1f', para: nova.id, resumo: `passou para a task ${nova.id}: Corrigir o aviso` })

    const worker = sessao('T-1b50ef1f', { origem: 'app', papelNoApp: 'worker', estado: 'done', titulo: 'Corrigir o aviso' })
    const { tasks, vinculos } = montarTasks([lerProjeto(projeto)], [worker], semDispatch)
    const porId = new Map(tasks.map((t) => [t.id, t]))
    expect(porId.get(antiga.id)?.workers).toEqual([])
    expect(porId.get(nova.id)?.workers.map((w) => [w.sessao, w.resumo, w.modelo?.motivo])).toEqual([['T-1b50ef1f', 'Corrigir o aviso', 'bug']])
    expect(vinculos.get('T-1b50ef1f')).toMatchObject({ papel: 'worker', tasks: [{ id: nova.id }] })
    expect(porId.get(antiga.id)?.eventos.at(-1)).toMatchObject({ tipo: 'worker-movido', texto: `passou para a task ${nova.id}: Corrigir o aviso` })
  })

  it('depois de fechar e reabrir o app, o orquestrador encerrado segue orquestrador e o worker segue ligado a ele', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-706d8e', { agente: 'claude', origem: 'app', sessionId: null, claudeSessionId: 'sessao-claude-orq', terminalApp: 'T-0000000a' })
    const { task } = proporTask(projeto.caminho, { titulo: 'Próximas frentes', pedido: 'p', conversa: 'C-706d8e' })
    acrescentarEvento(pastaTask(projeto.caminho, task.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', workerApp: 'T-0000000b', resumo: 'build' })
    // Ao reabrir, nenhum processo do app está vivo: as duas sessões voltam do catálogo como encerradas.
    const doApp = { origem: 'app' as const, encerrada: true, adormecida: false }
    const sessoes = [
      sessao('T-0000000a', { ...doApp, papelNoApp: 'orquestrador', claudeSessionId: 'sessao-claude-orq', conversa: 'C-706d8e', atualizadaEm: 2 }),
      sessao('T-0000000b', { ...doApp, papelNoApp: 'worker', claudeSessionId: 'sessao-claude-w' })
    ]
    const { tasks, vinculos } = montarTasks([lerProjeto(projeto)], sessoes, semDispatch)
    expect(vinculos.get('T-0000000a')).toMatchObject({ papel: 'orquestrador', conversa: 'C-706d8e', tasks: [{ id: task.id }] })
    expect(vinculos.get('T-0000000b')).toMatchObject({ papel: 'worker', tasks: [{ id: task.id }] })
    // A task não passa a ter orquestrador vivo: aviso de decisão e comando de worker seguem exigindo a sessão viva.
    expect(tasks[0]).toMatchObject({ orquestrador: null, orquestradorRetomavel: true })
  })

  it('terminal encerrado que passou por /clear (outra sessão do Claude Code) não volta a parecer orquestrador', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-111111', { origem: 'app', sessionId: null, claudeSessionId: 'original', terminalApp: 'T-0000000a' })
    const depoisDoClear = sessao('T-0000000a', { origem: 'app', encerrada: true, papelNoApp: 'orquestrador', claudeSessionId: 'outra', conversa: 'C-111111' })
    expect(montarTasks([lerProjeto(projeto)], [depoisDoClear], semDispatch).vinculos.get('T-0000000a')).toBeUndefined()
    // Terminal aberto como conversa comum também não vira orquestrador por ter o mesmo id.
    const conversaComum = sessao('T-0000000c', { origem: 'app', encerrada: true, papelNoApp: 'conversa', claudeSessionId: 'original' })
    expect(montarTasks([lerProjeto(projeto)], [conversaComum], semDispatch).vinculos.get('T-0000000c')).toBeUndefined()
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

  it('o resumo do agora chega ao cartão com a hora; task sem resumo fica com nulo', () => {
    const projeto = projetoTemporario()
    const { task: com } = proporTask(projeto.caminho, { titulo: 'Com resumo', pedido: 'a' })
    proporTask(projeto.caminho, { titulo: 'Sem resumo', pedido: 'b' })
    definirAgora(projeto.caminho, com.id, 'Lendo o pedido.')
    const gravada = definirAgora(projeto.caminho, com.id, 'Worker codex nos testes.')
    const { tasks } = montarTasks([lerProjeto(projeto)], [], semDispatch)
    const cartao = tasks.find((t) => t.id === com.id)
    expect(cartao?.resumoDoAgora).toEqual({ texto: 'Worker codex nos testes.', em: gravada.agora.em })
    expect(cartao?.eventos.filter((e) => e.tipo === 'agora').map((e) => e.texto)).toEqual(['Lendo o pedido.', 'Worker codex nos testes.'])
    expect(tasks.find((t) => t.id === 'sem-resumo')?.resumoDoAgora).toBeNull()
  })

  it('resumo do agora mexido à mão não quebra o cartão', () => {
    expect(resumoDoAgora(undefined)).toBeNull()
    expect(resumoDoAgora('texto solto')).toBeNull()
    expect(resumoDoAgora({ texto: '   ' })).toBeNull()
    expect(resumoDoAgora({ texto: 'ok', em: 42 })).toEqual({ texto: 'ok', em: '' })
    expect(resumoDoAgora({ texto: 'x'.repeat(900), em: '2026-11-23T10:00:00.000Z' })?.texto).toHaveLength(600)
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

describe('modo de gasto nos cartões e vínculos (Decisão 78)', () => {
  const doApp = { origem: 'app' as const, encerrada: false, adormecida: false, papelNoApp: 'orquestrador' as const }

  it('conversa Econômica: cartão da task, cartão sem task e vínculo do orquestrador mostram o modo (AT-G13)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-e0e0e0', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-1', terminalApp: 'T-0000000a', gasto: 'economico', gastoAvisado: 'economico' })
    registrarConversa(projeto.caminho, 'C-a1a1a1', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-2', terminalApp: 'T-0000000b', gasto: 'maximo', gastoAvisado: 'maximo' })
    proporTask(projeto.caminho, { titulo: 'Importar', pedido: 'p', conversa: 'C-e0e0e0' })
    const sessoes = [
      sessao('T-0000000a', { ...doApp, claudeSessionId: 'sid-1', conversa: 'C-e0e0e0' }),
      sessao('T-0000000b', { ...doApp, claudeSessionId: 'sid-2', conversa: 'C-a1a1a1' })
    ]
    const leitura = lerProjeto(projeto)
    expect(leitura.conversas.map((c) => [c.id, c.gasto, c.gastoAvisado])).toEqual([
      ['C-a1a1a1', 'maximo', 'maximo'],
      ['C-e0e0e0', 'economico', 'economico']
    ])
    const { tasks, conversas, vinculos } = montarTasks([leitura], sessoes, semDispatch)
    expect(tasks[0].gasto).toBe('economico')
    expect(conversas.map((c) => [c.id, c.gasto])).toEqual([['C-a1a1a1', 'maximo']])
    expect(vinculos.get('T-0000000a')).toMatchObject({ papel: 'orquestrador', conversa: 'C-e0e0e0', gasto: 'economico', avisoDeGastoPendente: false })
    expect(vinculos.get('T-0000000b')).toMatchObject({ gasto: 'maximo', avisoDeGastoPendente: false })
  })

  it('conversa sem modo ou com valor mexido à mão: nulo nos três lugares, sem aviso pendente (AT-G14, M12)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-0dd0dd', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-1', terminalApp: 'T-0000000a' })
    registrarConversa(projeto.caminho, 'C-707070', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-2', terminalApp: 'T-0000000b', gasto: 'turbo', gastoAvisado: 'ECONOMICO' })
    proporTask(projeto.caminho, { titulo: 'Antiga', pedido: 'p', conversa: 'C-0dd0dd' })
    const sessoes = [
      sessao('T-0000000a', { ...doApp, claudeSessionId: 'sid-1', conversa: 'C-0dd0dd' }),
      sessao('T-0000000b', { ...doApp, claudeSessionId: 'sid-2', conversa: 'C-707070' })
    ]
    const leitura = lerProjeto(projeto)
    expect(leitura.conversas.map((c) => [c.gasto, c.gastoAvisado])).toEqual([
      [null, null],
      [null, null]
    ])
    const { tasks, conversas, vinculos } = montarTasks([leitura], sessoes, semDispatch)
    expect(tasks[0].gasto).toBeNull()
    expect(conversas[0].gasto).toBeNull()
    expect(vinculos.get('T-0000000a')).toMatchObject({ gasto: null, avisoDeGastoPendente: false })
    expect(vinculos.get('T-0000000b')).toMatchObject({ gasto: null, avisoDeGastoPendente: false })
  })

  it('modo trocado e ainda não avisado: o vínculo do orquestrador marca o aviso pendente (AT-G18, contrato da U4)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-e0e0e0', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-1', terminalApp: 'T-0000000a', gasto: 'maximo', gastoAvisado: 'padrao' })
    // Conversa antiga que ganhou modo pelo seletor: nunca foi avisada de nenhum.
    registrarConversa(projeto.caminho, 'C-a1a1a1', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-2', terminalApp: 'T-0000000b', gasto: 'padrao' })
    const sessoes = [
      sessao('T-0000000a', { ...doApp, claudeSessionId: 'sid-1', conversa: 'C-e0e0e0' }),
      sessao('T-0000000b', { ...doApp, encerrada: true, claudeSessionId: 'sid-2', conversa: 'C-a1a1a1' })
    ]
    const { vinculos } = montarTasks([lerProjeto(projeto)], sessoes, semDispatch)
    expect(vinculos.get('T-0000000a')).toMatchObject({ gasto: 'maximo', avisoDeGastoPendente: true })
    expect(vinculos.get('T-0000000b')).toMatchObject({ gasto: 'padrao', avisoDeGastoPendente: true })
  })

  it('o vínculo de worker não leva modo', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-e0e0e0', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-1', terminalApp: 'T-0000000a', gasto: 'economico', gastoAvisado: 'economico' })
    const { task } = proporTask(projeto.caminho, { titulo: 'Importar', pedido: 'p', conversa: 'C-e0e0e0' })
    acrescentarEvento(pastaTask(projeto.caminho, task.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', workerApp: 'T-0000000c', resumo: 'build' })
    const sessoes = [sessao('T-0000000a', { ...doApp, claudeSessionId: 'sid-1', conversa: 'C-e0e0e0' }), sessao('T-0000000c', { origem: 'app', papelNoApp: 'worker' })]
    const { vinculos } = montarTasks([lerProjeto(projeto)], sessoes, semDispatch)
    expect(vinculos.get('T-0000000c')).toEqual({ papel: 'worker', projetoId: 'r1', tasks: [{ id: task.id, titulo: 'Importar' }], conversa: null })
  })
})
