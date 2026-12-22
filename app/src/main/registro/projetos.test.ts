import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  acrescentarEvento,
  cancelarTask,
  concluirTask,
  confirmarTask,
  criarDecisao,
  criarTask,
  definirAgora,
  definirEstrategia,
  pastaTask,
  proporTask,
  registrarConversa,
  responderDecisao
} from '../../../../skill/orq/scripts/registro.mjs'
import type { Projeto, Sessao } from '@shared/protocolo'
import {
  type ConversaLida,
  filaDoCartao,
  historicoDaTask,
  indexarSessoes,
  lerProjeto,
  montarTasks,
  paraEvento,
  relerProjeto,
  resumoDoAgora,
  sessaoDaConversa,
  workersDaTask
} from './projetos'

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
  id, papelNoApp: null, encerrada: false, claudeSessionId: null, estadoAproximado: false,
  agente: 'claude',
  estado: 'done',
  projetoId: 'r1',
  projeto: 'projeto-r1',
  workspace: 'main',
  worktreeId: 'r1::C:/p',
  titulo: '',
  ultimaMensagem: '',
  atualizadaEm: 0,
  desde: 0,
  terminal: null,
  vinculo: null,
  marca: null,
  ...mudanca
})

/** O terminal do app aberto como orquestrador da conversa, com a sessão do Claude Code dela. */
const orquestradorDoApp = (id: string, claudeSessionId: string, mudanca: Partial<Sessao> = {}): Sessao => sessao(id, { papelNoApp: 'orquestrador', claudeSessionId, ...mudanca })

describe('sessaoDaConversa', () => {
  const conversa: ConversaLida = { id: 'C-9879cc', pedido: '', iniciadaEm: '', claudeSessionId: null }

  it('liga só ao terminal do app aberto como orquestrador, com a mesma sessão do Claude Code', () => {
    const c = { ...conversa, claudeSessionId: 'sid-orq' }
    const worker = sessao('T-0000000b', { papelNoApp: 'worker', claudeSessionId: 'sid-orq' })
    expect(sessaoDaConversa(c, [worker], 'r1')).toBeNull()
    expect(sessaoDaConversa(c, [worker, orquestradorDoApp('T-0000000a', 'sid-orq')], 'r1')?.id).toBe('T-0000000a')
    expect(sessaoDaConversa(c, [orquestradorDoApp('T-0000000a', 'outra')], 'r1')).toBeNull()
    expect(sessaoDaConversa(c, [orquestradorDoApp('T-0000000a', 'sid-orq', { encerrada: true })], 'r1')).toBeNull()
  })

  it('sem a sessão do Claude Code gravada, não liga: nem pelo título, nem pelo painel, nem pelo terminal (I-44)', () => {
    const parecida = orquestradorDoApp('T-0000000a', 'sid', { titulo: 'Conversa C-9879cc orq', terminal: 'term_5730' })
    expect(sessaoDaConversa(conversa, [parecida], 'r1')).toBeNull()
  })

  it('não liga sessão de outro projeto', () => {
    expect(sessaoDaConversa({ ...conversa, claudeSessionId: 'sid' }, [orquestradorDoApp('T-0000000a', 'sid', { projetoId: 'r2' })], 'r1')).toBeNull()
  })
})

describe('workersDaTask (Decisão 8)', () => {
  const evento = (tipo: string, dados: Record<string, string>, texto = '') => ({ em: '2026-11-23T10:00:00Z', tipo, ator: 'orquestrador', texto, dados })

  it('liga pelo terminal do app gravado no evento e marca a entrega dele', () => {
    const eventos = [
      evento('worker-iniciado', { agente: 'codex', workerApp: 'T-0000000a' }, 'mapear'),
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-0000000b' }, 'revisar'),
      evento('worker-entrega', { workerApp: 'T-0000000a', status: 'DONE' }, 'mapeado')
    ]
    const sessoes = [sessao('T-0000000a', { papelNoApp: 'worker', agente: 'codex', estado: 'done' }), sessao('T-0000000b', { papelNoApp: 'worker', estado: 'working' })]
    const workers = workersDaTask(eventos, sessoes)
    expect(workers.map((w) => [w.chave, w.sessao, w.estado, w.entrega?.status ?? null])).toEqual([
      ['T-0000000a', 'T-0000000a', 'done', 'DONE'],
      ['T-0000000b', 'T-0000000b', 'working', null]
    ])
  })

  it('com o índice montado uma vez para todas as tasks, dá o mesmo que sem ele (S2 do mapa dos travamentos)', () => {
    const eventos = [
      evento('worker-iniciado', { agente: 'codex', workerApp: 'T-0000000a' }, 'mapear'),
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-1a2b3c4d' }, 'revisar'),
      evento('worker-iniciado', { agente: 'claude' }, 'testar')
    ]
    const sessoes = [sessao('T-0000000a', { agente: 'codex', estado: 'done' }), sessao('T-1a2b3c4d', { estado: 'working' }), sessao('T-0000000c', { projetoId: 'r2' })]
    const indice = indexarSessoes(sessoes)
    expect(workersDaTask(eventos, sessoes, indice)).toEqual(workersDaTask(eventos, sessoes))
    expect(workersDaTask(eventos, sessoes, indice).map((w) => w.sessao)).toEqual(['T-0000000a', 'T-1a2b3c4d'])
    expect([...indice.doApp.keys()]).toEqual(['T-0000000a', 'T-1a2b3c4d', 'T-0000000c'])
  })

  it('terminal do app que não está mais no catálogo: o worker fica fechado, sem sessão', () => {
    const [w] = workersDaTask([evento('worker-iniciado', { workerApp: 'T-0000000f' })], [])
    expect([w.sessao, w.estado]).toEqual([null, 'fechada'])
  })

  it('entrega sem dono só vai para um worker quando não há dúvida (I5)', () => {
    const dois = [evento('worker-iniciado', { agente: 'codex', workerApp: 'T-0000000a' }), evento('worker-iniciado', { agente: 'codex', workerApp: 'T-0000000b' })]
    expect(workersDaTask([...dois, evento('worker-entrega', { status: 'DONE' }, 'feito')], []).map((w) => w.entrega)).toEqual([null, null])
    const unica = workersDaTask(
      [evento('worker-iniciado', { agente: 'codex', workerApp: 'T-0000000a' }), evento('worker-iniciado', { agente: 'claude', workerApp: 'T-0000000b' }), evento('worker-entrega', { agente: 'claude', status: 'DONE' })],
      []
    )
    expect(unica.map((w) => w.entrega?.status ?? null)).toEqual([null, 'DONE'])
  })

  it('o mesmo worker registrado duas vezes não repete a chave', () => {
    const workers = workersDaTask([evento('worker-iniciado', { workerApp: 'T-0000000a' }), evento('worker-iniciado', { workerApp: 'T-0000000a' })], [])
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
    expect(workersDaTask(eventos, []).map((w) => w.modelo)).toEqual([
      { id: 'claude-haiku-5-5', effort: 'low', motivo: 'leitura curta' },
      { id: 'claude-fable-5-2', effort: null, motivo: null },
      { id: null, effort: 'high', motivo: 'm' },
      { id: null, effort: null, motivo: null }
    ])
  })

  it('workers antigos, sem workerApp, não aparecem; a entrega deles não vai para o worker do app (AT-R14, Decisão 160)', () => {
    const antigos = Array.from({ length: 16 }, (_, n) => evento('worker-iniciado', { agente: n % 2 ? 'claude' : 'codex', dispatch: `ctx_${n}` }, `parte ${n}`))
    const entregasAntigas = [
      evento('worker-entrega', { dispatch: 'ctx_3', status: 'DONE' }, 'feito pelo antigo'),
      // Sem dono: numa task sem workers pulados iria para o único candidato.
      evento('worker-entrega', { agente: 'claude', status: 'DONE' }, 'sem dono')
    ]
    const doApp = evento('worker-iniciado', { agente: 'claude', workerApp: 'T-0000000a' }, 'revisar')
    // Sessão do app com a etiqueta antiga no título: não vira worker por ela.
    const sessoes = [sessao('T-0000000a', { papelNoApp: 'worker', estado: 'working' }), sessao('T-0000000e', { titulo: '[orq:t] Mapear' })]
    const workers = workersDaTask([...antigos, doApp, ...entregasAntigas], sessoes)
    expect(workers.map((w) => [w.chave, w.sessao, w.estado, w.entrega])).toEqual([['T-0000000a', 'T-0000000a', 'working', null]])
    expect(workers).toEqual(workersDaTask([doApp], sessoes))
    // A entrega que cita o worker do app continua indo para ele.
    const comEntrega = workersDaTask([...antigos, doApp, ...entregasAntigas, evento('worker-entrega', { workerApp: 'T-0000000a', status: 'DONE' }, 'revisado')], sessoes)
    expect(comEntrega[0].entrega).toMatchObject({ status: 'DONE', resumo: 'revisado' })
  })

  it('task mista: com um worker antigo já entregue, a entrega gravada sem workerApp fica sem dono (Decisão 160)', () => {
    const antigo = evento('worker-iniciado', { agente: 'claude', dispatch: 'ctx_1' }, 'mapear')
    const entregaDoAntigo = evento('worker-entrega', { dispatch: 'ctx_1', status: 'DONE' }, 'mapeado')
    const doApp = evento('worker-iniciado', { agente: 'claude', workerApp: 'T-0000000a' }, 'revisar')
    const semWorkerApp = evento('worker-entrega', { agente: 'claude', status: 'DONE' }, 'revisado')
    const workers = workersDaTask([antigo, entregaDoAntigo, doApp, semWorkerApp], [])
    expect(workers.map((w) => [w.workerApp, w.entrega])).toEqual([['T-0000000a', null]])
    // Sem o worker antigo, a mesma entrega iria para o único candidato.
    expect(workersDaTask([doApp, semWorkerApp], [])[0].entrega).toMatchObject({ status: 'DONE', resumo: 'revisado' })
  })

  it('worker-movido: com para, o worker do app sai desta task (nem a etiqueta o traz de volta); com de, entra com modelo e motivo', () => {
    const app = sessao('T-00000001', { papelNoApp: 'worker', estado: 'working', titulo: '[orq:antiga] Corrigir' })
    const naAntiga = [
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000001', modelo: 'claude-opus-5-5', effort: 'high', motivoModelo: 'bug' }, 'Corrigir'),
      evento('worker-iniciado', { agente: 'codex', workerApp: 'T-00000002' }, 'Testar'),
      evento('worker-movido', { workerApp: 'T-00000001', para: 'nova' }, 'passou para a task nova: Corrigir'),
      evento('worker-entrega', { workerApp: 'T-00000001', status: 'DONE' }, 'feito')
    ]
    expect(workersDaTask(naAntiga, [app]).map((w) => w.workerApp)).toEqual(['T-00000002'])

    const naNova = [
      evento('worker-entrega', { workerApp: 'T-00000001', status: 'DONE' }, 'corrigido'),
      evento(
        'worker-movido',
        { workerApp: 'T-00000001', de: 'antiga', papel: 'Corrigir', agente: 'claude', modelo: 'claude-opus-5-5', effort: 'high', motivoModelo: 'bug' },
        'veio da task antiga: Corrigir'
      )
    ]
    const [w] = workersDaTask(naNova, [app])
    expect(w).toMatchObject({ chave: 'T-00000001', agente: 'claude', resumo: 'Corrigir', workerApp: 'T-00000001', sessao: 'T-00000001', estado: 'working' })
    expect(w.modelo).toEqual({ id: 'claude-opus-5-5', effort: 'high', motivo: 'bug' })
    expect(w.entrega).toMatchObject({ status: 'DONE', resumo: 'corrigido' })
  })

  it('worker do app: o papel vem do worker-iniciado (ou do worker-movido) e o "fazendo agora" da sessão viva', () => {
    const viva = sessao('T-00000001', { papelNoApp: 'worker', estado: 'working', titulo: 'Corrigir o chat', fazendoAgora: 'Rodando os testes.' })
    const encerrada = sessao('T-00000002', { papelNoApp: 'worker', estado: 'working', encerrada: true, fazendoAgora: 'Velho.' })
    const eventos = [
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000001' }, 'Corrigir o chat'),
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000002' }, 'Testar o painel'),
      evento('worker-movido', { workerApp: 'T-00000003', de: 'antiga', papel: 'Revisar', agente: 'claude' }, 'veio da task antiga: Revisar')
    ]
    const workers = workersDaTask(eventos, [viva, encerrada])
    expect(workers.map((w) => [w.papel ?? null, w.fazendoAgora ?? null])).toEqual([
      ['Corrigir o chat', 'Rodando os testes.'],
      // Encerrada: a frase de antes não vale mais.
      ['Testar o painel', null],
      ['Revisar', null]
    ])
  })

  it('worker que vai e volta aparece uma vez só, sem chave repetida', () => {
    const eventos = [
      evento('worker-iniciado', { agente: 'claude', workerApp: 'T-00000001' }, 'a'),
      evento('worker-movido', { workerApp: 'T-00000001', para: 'nova' }),
      evento('worker-movido', { workerApp: 'T-00000001', de: 'nova', papel: 'a', agente: 'claude' })
    ]
    expect(workersDaTask(eventos, []).map((w) => [w.chave, w.resumo])).toEqual([['T-00000001', 'a']])
  })
})
describe('lerProjeto + montarTasks com arquivos reais do registro', () => {
  it('o cartão não leva os eventos, só quantos são e a versão; o histórico tem os mesmos que o cartão levava (S2 d)', () => {
    const projeto = projetoTemporario()
    const { task } = proporTask(projeto.caminho, { titulo: 'Longa', pedido: 'p' })
    const { task: vazia } = proporTask(projeto.caminho, { titulo: 'Sem eventos', pedido: 'p' })
    const pasta = pastaTask(projeto.caminho, task.id)
    for (let i = 0; i < 230; i += 1) acrescentarEvento(pasta, { tipo: i % 3 ? 'nota' : 'worker-iniciado', ator: 'orquestrador', agente: 'codex', resumo: `passo ${i}`, workerApp: `T-${String(i).padStart(8, '0')}` })
    writeFileSync(join(pastaTask(projeto.caminho, vazia.id), 'eventos.jsonl'), '')
    const leituras = [lerProjeto(projeto)]
    const { tasks } = montarTasks(leituras, [])
    const cartao = tasks.find((t) => t.id === task.id)
    expect(cartao).not.toHaveProperty('eventos')
    expect(JSON.stringify(tasks)).not.toContain('passo 229')
    // Os mesmos 200 últimos de antes, já no formato da tela, e a contagem que o "Histórico" recolhido mostra.
    const lida = leituras[0].tasks.find((t) => 'task' in t && t.task.id === task.id)
    const esperado = lida && 'task' in lida ? lida.eventos.map(paraEvento) : []
    expect(esperado).toHaveLength(200)
    const historico = historicoDaTask(leituras, 'r1', task.id)
    expect(historico?.eventos).toEqual(esperado)
    expect(historico?.eventos.at(-1)?.texto).toBe('passo 229')
    expect(cartao?.historico).toEqual({ quantos: 200, versao: historico?.versao })
    // Os workers continuam vindo dos eventos (os de `worker-iniciado` entre os 200).
    expect(cartao?.workers.length).toBe(esperado.filter((e) => e.tipo === 'worker-iniciado').length)
    // Task sem eventos: nenhum, versão vazia.
    expect(tasks.find((t) => t.id === vazia.id)?.historico).toEqual({ quantos: 0, versao: '' })
    expect(historicoDaTask(leituras, 'r1', vazia.id)).toEqual({ versao: '', eventos: [] })
    // Fora das leituras: nulo.
    expect(historicoDaTask(leituras, 'r1', 'nao-existe')).toBeNull()
    expect(historicoDaTask(leituras, 'r2', task.id)).toBeNull()
  })

  it('a versão do histórico só muda quando os eventos mudam; cada leitura é traduzida uma vez (S2 d)', () => {
    const projeto = projetoTemporario()
    const { task: a } = proporTask(projeto.caminho, { titulo: 'Alfa', pedido: 'p' })
    const { task: b } = proporTask(projeto.caminho, { titulo: 'Beta', pedido: 'p' })
    const leitura = lerProjeto(projeto)
    const versaoDe = (l: typeof leitura, id: string) => montarTasks([l], []).tasks.find((t) => t.id === id)?.historico.versao
    const antes = versaoDe(leitura, a.id)
    // Reler tudo do zero (leituras novas) dá a mesma versão: ela vem do conteúdo, não da leitura.
    expect(versaoDe(lerProjeto(projeto), a.id)).toBe(antes)
    // A mesma leitura em dois retratos: os mesmos eventos, sem traduzir de novo.
    expect(historicoDaTask([leitura], 'r1', a.id)?.eventos).toBe(historicoDaTask([leitura], 'r1', a.id)?.eventos)
    // O evento novo muda a versão da Alfa; a Beta, relida junto e sem mudança, fica com a dela.
    acrescentarEvento(pastaTask(projeto.caminho, a.id), { tipo: 'nota', ator: 'orquestrador', resumo: 'nova' })
    const { leitura: depois } = relerProjeto(projeto, leitura, { tasks: new Set([a.id, b.id]), conversas: false })
    expect(versaoDe(depois, a.id)).not.toBe(antes)
    expect(versaoDe(depois, b.id)).toBe(versaoDe(leitura, b.id))
    expect(historicoDaTask([depois], 'r1', a.id)?.eventos.at(-1)?.texto).toBe('nova')
  })

  it('a task do registro aparece com estratégia, workers, decisões e eventos, sem conversão (AT-017, SC9)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-9879cc', { agente: 'claude', claudeSessionId: 'sid-orq', terminalApp: 'T-0000000a' })
    const { task } = proporTask(projeto.caminho, { titulo: 'CAT-03 etapa C', pedido: 'Revisar o fechamento', criterios: ['testes passam'], conversa: 'C-9879cc' })
    responderDecisao(projeto.caminho, task.id, 'D-001', 'Confirmar')
    confirmarTask(projeto.caminho, task.id)
    definirEstrategia(projeto.caminho, task.id, 'planejar-grande', 'muito para ler')
    acrescentarEvento(pastaTask(projeto.caminho, task.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'codex', workerApp: 'T-0000000b', resumo: 'mapear' })
    criarDecisao(projeto.caminho, task.id, { categoria: 'escopo', pergunta: 'Incluir notas canceladas?', opcoes: ['Sim', 'Não'] })

    const sessoes = [orquestradorDoApp('T-0000000a', 'sid-orq'), sessao('T-0000000b', { papelNoApp: 'worker', agente: 'codex', estado: 'working' })]
    const leituras = [lerProjeto(projeto)]
    const { tasks, vinculos } = montarTasks(leituras, sessoes)

    expect(tasks).toHaveLength(1)
    const t = tasks[0]
    expect(t).toMatchObject({ chave: `r1/${task.id}`, titulo: 'CAT-03 etapa C', estado: 'confirmada', andamento: 'esperando', orquestrador: 'T-0000000a' })
    expect(t.estrategia?.rotulo).toBe('Planejar grande, executar pequeno')
    expect(t.decisoes.map((d) => [d.id, d.tipo, d.resposta])).toEqual([
      ['D-001', 'confirmar-task', 'Confirmar'],
      ['D-002', 'decisao', null]
    ])
    expect(t.workers.map((w) => [w.sessao, w.estado])).toEqual([['T-0000000b', 'working']])
    // Os eventos vêm pelo histórico (o painel pede); o cartão leva quantos são e a versão (S2 d).
    expect(historicoDaTask(leituras, t.projetoId, t.id)?.eventos.map((e) => e.tipo)).toEqual(['task-proposta', 'decisao-criada', 'decisao-respondida', 'task-confirmada', 'estrategia', 'worker-iniciado', 'decisao-criada'])
    expect(t.historico).toEqual({ quantos: 7, versao: expect.stringMatching(/^[0-9a-f]{12}$/) })
    expect(vinculos.get('T-0000000a')).toMatchObject({ papel: 'orquestrador', conversa: 'C-9879cc', tasks: [{ id: task.id }] })
    expect(vinculos.get('T-0000000b')).toMatchObject({ papel: 'worker', tasks: [{ id: task.id }] })
  })

  it('task com 16 workers antigos sem workerApp: o cartão só tem o do app e o andamento é o de uma task só com ele (AT-R14)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-9879cc', { agente: 'claude', claudeSessionId: 'sid-orq', terminalApp: 'T-0000000a' })
    const comAntigos = proporTask(projeto.caminho, { titulo: 'Com os antigos', pedido: 'p', conversa: 'C-9879cc' }).task
    const soDoApp = proporTask(projeto.caminho, { titulo: 'Só do app', pedido: 'p', conversa: 'C-9879cc' }).task
    for (const t of [comAntigos, soDoApp]) {
      responderDecisao(projeto.caminho, t.id, 'D-001', 'Confirmar')
      confirmarTask(projeto.caminho, t.id)
    }
    definirEstrategia(projeto.caminho, comAntigos.id, 'planejar-grande', 'muito para ler')
    const pasta = pastaTask(projeto.caminho, comAntigos.id)
    for (let n = 0; n < 16; n++) acrescentarEvento(pasta, { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'codex', dispatch: `ctx_${n}`, resumo: `parte ${n}` })
    acrescentarEvento(pasta, { tipo: 'worker-entrega', ator: 'orquestrador', dispatch: 'ctx_2', status: 'DONE', resumo: 'feito pelo antigo' })
    for (const p of [pasta, pastaTask(projeto.caminho, soDoApp.id)]) {
      acrescentarEvento(p, { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', workerApp: 'T-0000000b', resumo: 'revisar' })
    }
    const eventosNoDisco = join(pasta, 'eventos.jsonl')
    const antes = readFileSync(eventosNoDisco, 'utf8')

    const sessoes = [orquestradorDoApp('T-0000000a', 'sid-orq', { estado: 'working' }), sessao('T-0000000b', { papelNoApp: 'worker', estado: 'working' })]
    const { tasks, vinculos } = montarTasks([lerProjeto(projeto)], sessoes)
    const com = tasks.find((t) => t.id === comAntigos.id)
    const so = tasks.find((t) => t.id === soDoApp.id)
    expect(com?.workers.map((w) => [w.chave, w.sessao, w.entrega])).toEqual([['T-0000000b', 'T-0000000b', null]])
    // Iguais ao da task só com o app, fora a hora do evento (as duas gravações podem cair em milissegundos diferentes).
    const semHora = (w: { iniciadoEm: string }) => ({ ...w, iniciadoEm: null })
    expect(com?.workers.map(semHora)).toEqual(so?.workers.map(semHora))
    expect(com?.andamento).toBe(so?.andamento)
    expect(com?.estrategia?.nome).toBe('planejar-grande')
    expect(vinculos.get('T-0000000b')).toMatchObject({ papel: 'worker' })
    // A leitura não mexe no registro: os eventos dos workers antigos continuam no disco.
    expect(readFileSync(eventosNoDisco, 'utf8')).toBe(antes)
  })
  it('worker movido aparece só na task nova, no cartão e no vínculo da sessão (worker mover)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-b09190', { agente: 'claude' })
    const antiga = proporTask(projeto.caminho, { titulo: 'Reorganizar a lista', pedido: 'p', criterios: [], conversa: 'C-b09190' }).task
    const nova = proporTask(projeto.caminho, { titulo: 'Aviso pendente', pedido: 'p', criterios: [], conversa: 'C-b09190' }).task
    const pastaAntiga = pastaTask(projeto.caminho, antiga.id)
    const pastaNova = pastaTask(projeto.caminho, nova.id)
    acrescentarEvento(pastaAntiga, { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', resumo: 'Corrigir o aviso', workerApp: 'T-1b50ef1f', modelo: 'claude-opus-5-5', effort: 'high', motivoModelo: 'bug' })
    acrescentarEvento(pastaNova, { tipo: 'worker-movido', ator: 'orquestrador', workerApp: 'T-1b50ef1f', de: antiga.id, resumo: `veio da task ${antiga.id}: Corrigir o aviso`, papel: 'Corrigir o aviso', agente: 'claude', modelo: 'claude-opus-5-5', effort: 'high', motivoModelo: 'bug' })
    acrescentarEvento(pastaAntiga, { tipo: 'worker-movido', ator: 'orquestrador', workerApp: 'T-1b50ef1f', para: nova.id, resumo: `passou para a task ${nova.id}: Corrigir o aviso` })

    const worker = sessao('T-1b50ef1f', { papelNoApp: 'worker', estado: 'done', titulo: 'Corrigir o aviso' })
    const leituras = [lerProjeto(projeto)]
    const { tasks, vinculos } = montarTasks(leituras, [worker])
    const porId = new Map(tasks.map((t) => [t.id, t]))
    expect(porId.get(antiga.id)?.workers).toEqual([])
    expect(porId.get(nova.id)?.workers.map((w) => [w.sessao, w.resumo, w.modelo?.motivo])).toEqual([['T-1b50ef1f', 'Corrigir o aviso', 'bug']])
    expect(vinculos.get('T-1b50ef1f')).toMatchObject({ papel: 'worker', tasks: [{ id: nova.id }] })
    expect(historicoDaTask(leituras, 'r1', antiga.id)?.eventos.at(-1)).toMatchObject({ tipo: 'worker-movido', texto: `passou para a task ${nova.id}: Corrigir o aviso` })
  })

  it('depois de fechar e reabrir o app, o orquestrador encerrado segue orquestrador e o worker segue ligado a ele', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-706d8e', { agente: 'claude', origem: 'app', sessionId: null, claudeSessionId: 'sessao-claude-orq', terminalApp: 'T-0000000a' })
    const { task } = proporTask(projeto.caminho, { titulo: 'Próximas frentes', pedido: 'p', conversa: 'C-706d8e' })
    acrescentarEvento(pastaTask(projeto.caminho, task.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', workerApp: 'T-0000000b', resumo: 'build' })
    // Ao reabrir, nenhum processo do app está vivo: as duas sessões voltam do catálogo como encerradas.
    const doApp = { encerrada: true }
    const sessoes = [
      sessao('T-0000000a', { ...doApp, papelNoApp: 'orquestrador', claudeSessionId: 'sessao-claude-orq', conversa: 'C-706d8e', atualizadaEm: 2 }),
      sessao('T-0000000b', { ...doApp, papelNoApp: 'worker', claudeSessionId: 'sessao-claude-w' })
    ]
    const { tasks, vinculos } = montarTasks([lerProjeto(projeto)], sessoes)
    expect(vinculos.get('T-0000000a')).toMatchObject({ papel: 'orquestrador', conversa: 'C-706d8e', tasks: [{ id: task.id }] })
    expect(vinculos.get('T-0000000b')).toMatchObject({ papel: 'worker', tasks: [{ id: task.id }] })
    // A task não passa a ter orquestrador vivo: aviso de decisão e comando de worker seguem exigindo a sessão viva.
    expect(tasks[0]).toMatchObject({ orquestrador: null, orquestradorRetomavel: true })
  })

  it('terminal encerrado que passou por /clear (outra sessão do Claude Code) não volta a parecer orquestrador', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-111111', { origem: 'app', sessionId: null, claudeSessionId: 'original', terminalApp: 'T-0000000a' })
    const depoisDoClear = sessao('T-0000000a', { encerrada: true, papelNoApp: 'orquestrador', claudeSessionId: 'outra', conversa: 'C-111111' })
    expect(montarTasks([lerProjeto(projeto)], [depoisDoClear]).vinculos.get('T-0000000a')).toBeUndefined()
    // Terminal aberto como conversa comum também não vira orquestrador por ter o mesmo id.
    const conversaComum = sessao('T-0000000c', { encerrada: true, papelNoApp: 'conversa', claudeSessionId: 'original' })
    expect(montarTasks([lerProjeto(projeto)], [conversaComum]).vinculos.get('T-0000000c')).toBeUndefined()
  })

  it('conversa sem task aparece só enquanto a sessão está aberta (AT-008)', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-aaaaaa', { agente: 'claude', claudeSessionId: 'sid-a', terminalApp: 'T-0000000a' })
    writeFileSync(join(projeto.caminho, '.claude', 'orq', 'conversas', 'C-aaaaaa.md'), '# Pedido do Marcus\n\nImportar notas\n')
    registrarConversa(projeto.caminho, 'C-bbbbbb', { agente: 'claude', claudeSessionId: 'sid-b', terminalApp: 'T-0000000b' })
    const { conversas, vinculos } = montarTasks([lerProjeto(projeto)], [orquestradorDoApp('T-0000000a', 'sid-a', { estado: 'working' })])
    expect(conversas.map((c) => [c.id, c.sessao, c.pedido])).toEqual([['C-aaaaaa', 'T-0000000a', 'Importar notas']])
    expect(vinculos.get('T-0000000a')?.papel).toBe('orquestrador')
  })

  it('conversa gravada com as pistas antigas (orcaSessionId, paneKey, terminalId) é lida sem erro e sem elas (AT-R13)', () => {
    const projeto = projetoTemporario()
    const pasta = join(projeto.caminho, '.claude', 'orq', 'conversas')
    mkdirSync(pasta, { recursive: true })
    const antiga = { v: 1, id: 'C-c0c0c0', iniciadaEm: '2026-11-20T10:00:00.000Z', agente: 'claude', sessionId: 'id-do-plugin', orcaSessionId: 'claude_aaaa', paneKey: 'tab:leaf', terminalId: 'term_1' }
    writeFileSync(join(pasta, 'C-c0c0c0.json'), JSON.stringify(antiga))
    writeFileSync(join(pasta, 'C-c1c1c1.json'), JSON.stringify({ ...antiga, id: 'C-c1c1c1', claudeSessionId: 'sid-1' }))
    const leitura = lerProjeto(projeto)
    expect(leitura.erro).toBeNull()
    for (const c of leitura.conversas) for (const campo of ['sessionId', 'orcaSessionId', 'paneKey', 'terminalId']) expect(c).not.toHaveProperty(campo)
    // A antiga não liga a uma sessão pelas pistas de antes; a com a sessão do Claude Code liga por ela.
    const parecida = orquestradorDoApp('T-0000000a', 'outra', { titulo: 'Conversa C-c0c0c0', terminal: 'term_1', estado: 'working' })
    const { conversas } = montarTasks([leitura], [parecida, orquestradorDoApp('T-0000000b', 'sid-1', { estado: 'working' })])
    expect(conversas.map((c) => [c.id, c.sessao])).toEqual([['C-c1c1c1', 'T-0000000b']])
  })
  it('task com arquivo inválido aparece com o erro e o caminho; as outras seguem', () => {
    const projeto = projetoTemporario()
    proporTask(projeto.caminho, { titulo: 'Boa', pedido: 'ok' })
    const quebrada = join(projeto.caminho, '.claude', 'orq', 'tasks', 'quebrada')
    mkdirSync(quebrada, { recursive: true })
    writeFileSync(join(quebrada, 'task.json'), '{ isto não é json')
    const { tasks } = montarTasks([lerProjeto(projeto)], [])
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
    const leituras = [lerProjeto(projeto)]
    const { tasks } = montarTasks(leituras, [])
    const cartao = tasks.find((t) => t.id === com.id)
    expect(cartao?.resumoDoAgora).toEqual({ texto: 'Worker codex nos testes.', em: gravada.agora.em })
    expect(historicoDaTask(leituras, 'r1', com.id)?.eventos.filter((e) => e.tipo === 'agora').map((e) => e.texto)).toEqual(['Lendo o pedido.', 'Worker codex nos testes.'])
    expect(tasks.find((t) => t.id === 'sem-resumo')?.resumoDoAgora).toBeNull()
  })

  it('tempo humano: o cartão traz a estimativa do task-concluida; concluída sem ela e aberta ficam com nulo', () => {
    const projeto = projetoTemporario()
    const base = { pedido: 'p', conversa: 'C-humano', criterios: ['pronta'] }
    const com = criarTask(projeto.caminho, { ...base, titulo: 'Com estimativa', trecho: 'faz a' }).task
    const sem = criarTask(projeto.caminho, { ...base, titulo: 'Sem estimativa', trecho: 'faz b', modo: 'paralelo', motivo: 'x' }).task
    const aberta = criarTask(projeto.caminho, { ...base, titulo: 'Aberta', trecho: 'faz c', modo: 'paralelo', motivo: 'x' }).task
    concluirTask(projeto.caminho, com.id, null, { horas: 2.5, motivo: 'script e painel' })
    concluirTask(projeto.caminho, sem.id)
    const { tasks } = montarTasks([lerProjeto(projeto)], [])
    const cartao = (id: string) => tasks.find((t) => t.id === id)
    expect(cartao(com.id)?.tempoHumano).toMatchObject({ horas: 2.5, motivo: 'script e painel' })
    expect(Date.parse(cartao(com.id)?.tempoHumano?.em ?? '')).toBeGreaterThan(0)
    expect(cartao(sem.id)?.tempoHumano).toBeNull()
    expect(cartao(aberta.id)?.tempoHumano).toBeNull()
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
    const { tasks } = montarTasks([lerProjeto(a), lerProjeto(b)], [])
    expect(tasks.map((t) => [t.chave, t.pedido])).toEqual([
      ['ra/mesma', 'a'],
      ['rb/mesma', 'b']
    ])
  })
})

describe('relerProjeto: só o que o vigia apontou (S1 do mapa dos travamentos)', () => {
  const nada = { tasks: new Set<string>(), conversas: false }

  it('relê só a task tocada, mantém as outras como estavam e dá o mesmo que ler o projeto inteiro', () => {
    const projeto = projetoTemporario()
    const a = proporTask(projeto.caminho, { titulo: 'Alfa', pedido: 'a' }).task
    const b = proporTask(projeto.caminho, { titulo: 'Beta', pedido: 'b' }).task
    registrarConversa(projeto.caminho, 'C-abc123', { agente: 'claude' })
    const anterior = lerProjeto(projeto)
    expect(anterior.pastas).toEqual([a.id, b.id])

    acrescentarEvento(pastaTask(projeto.caminho, a.id), { tipo: 'nota', ator: 'orquestrador', resumo: 'nova nota' })
    criarDecisao(projeto.caminho, b.id, { categoria: 'escopo', pergunta: 'Seguir?', opcoes: ['Sim', 'Não'] })
    // Só a Alfa foi apontada: a decisão nova da Beta fica para quando o vigia (ou a varredura) apontar a Beta.
    const { leitura, mudou } = relerProjeto(projeto, anterior, { tasks: new Set([a.id]), conversas: false })
    expect(mudou).toBe(true)
    const [alfa, beta] = leitura.tasks
    expect('task' in alfa && alfa.eventos.at(-1)?.resumo).toBe('nova nota')
    expect(beta).toBe(anterior.tasks[1])
    expect(leitura.conversas).toBe(anterior.conversas)

    const tudo = relerProjeto(projeto, leitura, { tasks: new Set([a.id, b.id]), conversas: true })
    expect(JSON.stringify(tudo.leitura)).toBe(JSON.stringify(lerProjeto(projeto)))
  })

  it('sem nada mudado no disco, não muda e devolve a mesma leitura (a varredura não refaz o retrato à toa)', () => {
    const projeto = projetoTemporario()
    const a = proporTask(projeto.caminho, { titulo: 'Alfa', pedido: 'a' }).task
    registrarConversa(projeto.caminho, 'C-abc123', { agente: 'claude' })
    const anterior = lerProjeto(projeto)
    const r = relerProjeto(projeto, anterior, { tasks: new Set([a.id]), conversas: true })
    expect(r.mudou).toBe(false)
    expect(r.leitura).toBe(anterior)
    expect(relerProjeto(projeto, anterior, nada)).toEqual({ leitura: anterior, mudou: false })
  })

  it('task nova e task apagada entram e saem quando o vigia aponta a pasta delas', () => {
    const projeto = projetoTemporario()
    const a = proporTask(projeto.caminho, { titulo: 'Alfa', pedido: 'a' }).task
    const anterior = lerProjeto(projeto)
    const b = proporTask(projeto.caminho, { titulo: 'Beta', pedido: 'b' }).task
    const comNova = relerProjeto(projeto, anterior, { tasks: new Set([b.id]), conversas: false })
    expect(comNova.mudou).toBe(true)
    expect(comNova.leitura.pastas).toEqual([a.id, b.id])
    expect(JSON.stringify(comNova.leitura)).toBe(JSON.stringify(lerProjeto(projeto)))

    rmSync(pastaTask(projeto.caminho, a.id), { recursive: true, force: true })
    const semAlfa = relerProjeto(projeto, comNova.leitura, { tasks: new Set([a.id]), conversas: false })
    expect(semAlfa.mudou).toBe(true)
    expect(semAlfa.leitura.pastas).toEqual([b.id])
    expect(JSON.stringify(semAlfa.leitura)).toBe(JSON.stringify(lerProjeto(projeto)))
  })

  it('task nova e task apagada que o vigia perdeu entram e saem na vez das conversas (a varredura), não antes', () => {
    const projeto = projetoTemporario()
    const a = proporTask(projeto.caminho, { titulo: 'Alfa', pedido: 'a' }).task
    const anterior = lerProjeto(projeto)
    const b = proporTask(projeto.caminho, { titulo: 'Beta', pedido: 'b' }).task
    rmSync(pastaTask(projeto.caminho, a.id), { recursive: true, force: true })
    // Uma fatia da varredura com outra task (aqui, nenhuma): a lista não é relida.
    expect(relerProjeto(projeto, anterior, nada)).toEqual({ leitura: anterior, mudou: false })
    const naVolta = relerProjeto(projeto, anterior, { tasks: new Set(), conversas: true })
    expect(naVolta.mudou).toBe(true)
    expect(naVolta.leitura.pastas).toEqual([b.id])
    expect(JSON.stringify(naVolta.leitura)).toBe(JSON.stringify(lerProjeto(projeto)))
  })

  it('as conversas só são relidas quando pedidas', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-abc123', { agente: 'claude' })
    const anterior = lerProjeto(projeto)
    registrarConversa(projeto.caminho, 'C-def456', { agente: 'claude' })
    expect(relerProjeto(projeto, anterior, nada).leitura.conversas.map((c) => c.id)).toEqual(['C-abc123'])
    const r = relerProjeto(projeto, anterior, { tasks: new Set(), conversas: true })
    expect(r.mudou).toBe(true)
    expect(r.leitura.conversas.map((c) => c.id)).toEqual(['C-abc123', 'C-def456'])
  })

  it('sem leitura anterior boa (ausente, com erro ou montada sem as pastas), lê o projeto inteiro', () => {
    const projeto = projetoTemporario()
    proporTask(projeto.caminho, { titulo: 'Alfa', pedido: 'a' })
    const inteira = JSON.stringify(lerProjeto(projeto))
    expect(JSON.stringify(relerProjeto(projeto, undefined, nada).leitura)).toBe(inteira)
    expect(JSON.stringify(relerProjeto(projeto, { projeto, tasks: [], conversas: [], erro: 'disco' }, nada).leitura)).toBe(inteira)
    expect(JSON.stringify(relerProjeto(projeto, { projeto, tasks: [], conversas: [], erro: null }, nada).leitura)).toBe(inteira)
  })
})

describe('fila da conversa no cartão (frente 5)', () => {
  /** Uma conversa com uma em andamento, uma pendente, uma concluída e uma cancelada, pelo registro de verdade. */
  function conversaComAsQuatro(caminho: string, conversa: string) {
    const pedido = (titulo: string, mudanca: Record<string, unknown> = {}) =>
      criarTask(caminho, { titulo: `${titulo} ${conversa}`, pedido: titulo, conversa, trecho: `faz ${titulo}`, criterios: [`${titulo} pronta`], ...mudanca })
        .task as { id: string }
    const feita = pedido('feita')
    concluirTask(caminho, feita.id)
    const andando = pedido('andando', { modo: 'paralelo', motivo: 'independente da que acabou' })
    const desistida = pedido('desistida', { modo: 'fila', motivo: 'mexe no mesmo arquivo' })
    cancelarTask(caminho, desistida.id, { ator: 'marcus', motivo: 'cancelada pelo Marcus no painel' })
    const esperando = pedido('esperando', { modo: 'fila', motivo: 'depende da andando' })
    return { feita: feita.id, andando: andando.id, desistida: desistida.id, esperando: esperando.id }
  }

  it('AT-F13: duas conversas, 8 cartões; pendentes em "Na fila", em andamento pelo orquestrador, concluída e cancelada em "Concluída"', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-aaaaaa', { agente: 'claude', claudeSessionId: 'sid-a', terminalApp: 'T-0000000a' })
    registrarConversa(projeto.caminho, 'C-bbbbbb', { agente: 'claude', claudeSessionId: 'sid-b', terminalApp: 'T-0000000b' })
    const a = conversaComAsQuatro(projeto.caminho, 'C-aaaaaa')
    const b = conversaComAsQuatro(projeto.caminho, 'C-bbbbbb')
    // O orquestrador de C-aaaaaa trabalha; o de C-bbbbbb está parado.
    const sessoes = [
      orquestradorDoApp('T-0000000a', 'sid-a', { estado: 'working' }),
      orquestradorDoApp('T-0000000b', 'sid-b', { estado: 'done' })
    ]
    const { tasks, vinculos } = montarTasks([lerProjeto(projeto)], sessoes)
    expect(tasks).toHaveLength(8)
    const de = (id: string) => tasks.find((t) => t.id === id)
    expect([a.andando, a.esperando, a.feita, a.desistida].map((id) => [de(id)?.situacao, de(id)?.andamento])).toEqual([
      ['em-andamento', 'em-andamento'],
      ['pendente', 'na-fila'],
      ['concluida', 'concluida'],
      ['cancelada', 'concluida']
    ])
    expect([b.andando, b.esperando, b.feita, b.desistida].map((id) => [de(id)?.situacao, de(id)?.andamento])).toEqual([
      ['em-andamento', 'parada'],
      ['pendente', 'na-fila'],
      ['concluida', 'concluida'],
      ['cancelada', 'concluida']
    ])
    expect(de(a.esperando)?.fila).toMatchObject({ origem: 'marcus', trecho: 'faz esperando', modo: 'fila', motivo: 'depende da andando', iniciadaEm: null })
    expect(de(a.desistida)?.fila?.cancelamento).toMatchObject({ por: 'marcus', motivo: 'cancelada pelo Marcus no painel' })
    // O vínculo do orquestrador tem as 4 tasks da conversa dele, inclusive a pendente.
    expect(vinculos.get('T-0000000a')?.tasks.map((t) => t.id).sort()).toEqual(Object.values(a).sort())
  })

  it('AT-F11 / M13: task antiga sem fila nunca é pendente, entra na ordem da criação e o arquivo não é regravado', () => {
    const projeto = projetoTemporario()
    const antigas = [
      { id: 'velha-confirmada', estado: 'confirmada', criadaEm: '2026-11-20T10:00:00.000Z' },
      { id: 'velha-proposta', estado: 'proposta', criadaEm: '2026-11-21T10:00:00.000Z' },
      { id: 'velha-concluida', estado: 'concluida', criadaEm: '2026-11-19T10:00:00.000Z' }
    ]
    for (const t of antigas) {
      const pasta = join(projeto.caminho, '.claude', 'orq', 'tasks', t.id)
      mkdirSync(pasta, { recursive: true })
      // Como o registro de antes da fila gravava: sem o campo `fila`.
      const json = { v: 1, id: t.id, titulo: t.id, pedido: 'p', criterios: [], estado: t.estado, estrategia: null, sdd: null, fase: null, conversa: 'C-aaaaaa', criadaEm: t.criadaEm }
      writeFileSync(join(pasta, 'task.json'), `${JSON.stringify(json, null, 2)}\n`)
    }
    const pastaDasTasks = join(projeto.caminho, '.claude', 'orq', 'tasks')
    const hash = () =>
      Object.fromEntries(readdirSync(pastaDasTasks).map((id) => [id, createHash('sha256').update(readFileSync(join(pastaDasTasks, id, 'task.json'))).digest('hex')]))
    const antes = hash()
    const { tasks } = montarTasks([lerProjeto(projeto)], [])
    expect(hash()).toEqual(antes)
    const de = (id: string) => tasks.find((t) => t.id === id)
    expect(de('velha-confirmada')).toMatchObject({ situacao: 'em-andamento', andamento: 'parada' })
    expect(de('velha-confirmada')?.fila).toEqual({
      ordem: Date.parse('2026-11-20T10:00:00.000Z'),
      origem: null,
      trecho: null,
      modo: null,
      motivo: null,
      iniciadaEm: '2026-11-20T10:00:00.000Z',
      rapida: false,
      cancelamento: null
    })
    expect(de('velha-proposta')).toMatchObject({ situacao: 'a-confirmar', andamento: 'a-confirmar' })
    expect(de('velha-concluida')).toMatchObject({ situacao: 'concluida', andamento: 'concluida' })
    expect(tasks.some((t) => t.situacao === 'pendente' || t.andamento === 'na-fila')).toBe(false)
  })

  it('task rápida chega ao cartão como concluída e rápida; pendente com decisão aberta vai para "Esperando você"', () => {
    const projeto = projetoTemporario()
    const criar = (dados: Record<string, unknown>) => criarTask(projeto.caminho, { conversa: 'C-aaaaaa', ...dados } as Parameters<typeof criarTask>[1]).task as { id: string }
    const rapida = criar({ titulo: 'Quantas tasks?', pedido: 'contar', trecho: 'quantas tasks tem?', rapida: true, resposta: 'Três.' })
    const andando = criar({ titulo: 'Andando', pedido: 'a', trecho: 'faz a', criterios: ['a pronta'] })
    const pendente = criar({ titulo: 'Pendente', pedido: 'b', trecho: 'faz b', criterios: ['b pronta'], modo: 'fila', motivo: 'depois da a' })
    criarDecisao(projeto.caminho, pendente.id, { categoria: 'escopo', pergunta: 'Inclui o rodapé?', opcoes: ['Sim', 'Não'] })
    const { tasks } = montarTasks([lerProjeto(projeto)], [])
    const de = (id: string) => tasks.find((t) => t.id === id)
    expect(de(rapida.id)).toMatchObject({ estado: 'concluida', situacao: 'concluida', andamento: 'concluida' })
    expect(de(rapida.id)?.fila?.rapida).toBe(true)
    expect(de(andando.id)?.situacao).toBe('em-andamento')
    expect(de(pendente.id)).toMatchObject({ situacao: 'pendente', andamento: 'esperando' })
  })

  it('filaDoCartao corta textos longos e ignora cancelamento mexido à mão', () => {
    const lida = filaDoCartao({
      estado: 'cancelada',
      criadaEm: '2026-11-24T10:00:00.000Z',
      fila: { ordem: 5, origem: 'marcus', trecho: 'x'.repeat(900), modo: 'fila', motivo: 'm', iniciadaEm: null, rapida: false, cancelamento: { por: 'marcus', em: 'agora', motivo: 'y'.repeat(900) } }
    })
    expect(lida.situacao).toBe('cancelada')
    expect(lida.fila.trecho).toHaveLength(300)
    expect(lida.fila.cancelamento?.motivo).toHaveLength(300)
    expect(filaDoCartao({ estado: 'confirmada', criadaEm: 'x', fila: { ordem: 1, cancelamento: 'texto' } }).fila.cancelamento).toBeNull()
  })
})

describe('modo de gasto nos cartões e vínculos (Decisão 78)', () => {
  const doApp = { encerrada: false, papelNoApp: 'orquestrador' as const }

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
    const { tasks, conversas, vinculos } = montarTasks([leitura], sessoes)
    expect(tasks[0].gasto).toBe('economico')
    expect(conversas.map((c) => [c.id, c.gasto])).toEqual([['C-a1a1a1', 'maximo']])
    expect(vinculos.get('T-0000000a')).toMatchObject({ papel: 'orquestrador', conversa: 'C-e0e0e0', gasto: 'economico', avisoDeGastoPendente: false })
    expect(vinculos.get('T-0000000b')).toMatchObject({ gasto: 'maximo', avisoDeGastoPendente: false })
  })

  it('Modo OpenCode: só `opencode: true` liga, e aparece no cartão da task, no cartão sem task e no vínculo do orquestrador', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-0c0c0c', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-1', terminalApp: 'T-0000000a', gasto: 'padrao', gastoAvisado: 'padrao', opencode: true })
    registrarConversa(projeto.caminho, 'C-0d0d0d', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-2', terminalApp: 'T-0000000b', gasto: 'padrao', gastoAvisado: 'padrao', opencode: true })
    // Valor mexido à mão: desligado.
    registrarConversa(projeto.caminho, 'C-0e0e0e', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-3', terminalApp: 'T-0000000c', gasto: 'padrao', gastoAvisado: 'padrao', opencode: 'sim' })
    proporTask(projeto.caminho, { titulo: 'Importar', pedido: 'p', conversa: 'C-0c0c0c' })
    proporTask(projeto.caminho, { titulo: 'Exportar', pedido: 'p', conversa: 'C-0e0e0e' })
    const sessoes = [
      sessao('T-0000000a', { ...doApp, claudeSessionId: 'sid-1', conversa: 'C-0c0c0c' }),
      sessao('T-0000000b', { ...doApp, claudeSessionId: 'sid-2', conversa: 'C-0d0d0d' }),
      sessao('T-0000000c', { ...doApp, claudeSessionId: 'sid-3', conversa: 'C-0e0e0e' })
    ]
    const leitura = lerProjeto(projeto)
    expect(leitura.conversas.map((c) => [c.id, c.opencode])).toEqual([
      ['C-0c0c0c', true],
      ['C-0d0d0d', true],
      ['C-0e0e0e', false]
    ])
    const { tasks, conversas, vinculos } = montarTasks([leitura], sessoes)
    expect(Object.fromEntries(tasks.map((t) => [t.titulo, t.opencode ?? false]))).toEqual({ Importar: true, Exportar: false })
    expect(conversas.map((c) => [c.id, c.opencode])).toEqual([['C-0d0d0d', true]])
    expect(vinculos.get('T-0000000a')).toMatchObject({ papel: 'orquestrador', conversa: 'C-0c0c0c', opencode: true })
    expect(vinculos.get('T-0000000b')).toMatchObject({ opencode: true })
    expect(vinculos.get('T-0000000c')).not.toHaveProperty('opencode')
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
    const { tasks, conversas, vinculos } = montarTasks([leitura], sessoes)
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
    const { vinculos } = montarTasks([lerProjeto(projeto)], sessoes)
    expect(vinculos.get('T-0000000a')).toMatchObject({ gasto: 'maximo', avisoDeGastoPendente: true })
    expect(vinculos.get('T-0000000b')).toMatchObject({ gasto: 'padrao', avisoDeGastoPendente: true })
  })

  it('o vínculo de worker não leva modo', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-e0e0e0', { agente: 'claude', origem: 'app', claudeSessionId: 'sid-1', terminalApp: 'T-0000000a', gasto: 'economico', gastoAvisado: 'economico' })
    const { task } = proporTask(projeto.caminho, { titulo: 'Importar', pedido: 'p', conversa: 'C-e0e0e0' })
    acrescentarEvento(pastaTask(projeto.caminho, task.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', workerApp: 'T-0000000c', resumo: 'build' })
    const sessoes = [sessao('T-0000000a', { ...doApp, claudeSessionId: 'sid-1', conversa: 'C-e0e0e0' }), sessao('T-0000000c', { papelNoApp: 'worker' })]
    const { vinculos } = montarTasks([lerProjeto(projeto)], sessoes)
    expect(vinculos.get('T-0000000c')).toEqual({ papel: 'worker', projetoId: 'r1', tasks: [{ id: task.id, titulo: 'Importar' }], conversa: null })
  })
})

describe('orquestrador no OpenCode (ensaio fechado): achado pelo terminal, sem claudeSessionId', () => {
  const doApp = { encerrada: false }
  /** A conversa como o app grava na abertura com o interruptor ligado. */
  const gravar = (projeto: Projeto, conversa: string, terminal: string, extra: Record<string, unknown> = {}) =>
    registrarConversa(projeto.caminho, conversa, {
      agente: 'opencode',
      origem: 'app',
      sessionId: null,
      claudeSessionId: null,
      sessaoDoAgente: 'ses_0000000000000000000000000a',
      terminalApp: terminal,
      orquestradorOpencode: true,
      gasto: 'padrao',
      gastoAvisado: 'padrao',
      ...extra
    })
  const orqOpencode = (id: string, conversa: string, mudanca: Partial<Sessao> = {}) => sessao(id, { ...doApp, papelNoApp: 'orquestrador', agente: 'opencode', conversa, ...mudanca })

  it('a task tem como orquestrador o terminal do OpenCode gravado na conversa; o worker dela fica worker', () => {
    const projeto = projetoTemporario()
    gravar(projeto, 'C-0c0c0c', 'T-0000000a')
    const { task } = proporTask(projeto.caminho, { titulo: 'Importar', pedido: 'p', conversa: 'C-0c0c0c' })
    acrescentarEvento(pastaTask(projeto.caminho, task.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'opencode', workerApp: 'T-0000000b', resumo: 'build' })
    const leitura = lerProjeto(projeto)
    expect(leitura.conversas[0]).toMatchObject({ id: 'C-0c0c0c', claudeSessionId: null, orquestradorOpencode: true, terminalApp: 'T-0000000a' })
    const sessoes = [orqOpencode('T-0000000a', 'C-0c0c0c'), sessao('T-0000000b', { ...doApp, papelNoApp: 'worker', agente: 'opencode' })]
    const { tasks, vinculos } = montarTasks([leitura], sessoes)
    expect(tasks[0]).toMatchObject({ orquestrador: 'T-0000000a', orquestradorRetomavel: false })
    expect(vinculos.get('T-0000000a')).toMatchObject({ papel: 'orquestrador', conversa: 'C-0c0c0c', tasks: [{ id: task.id }] })
    expect(vinculos.get('T-0000000b')).toMatchObject({ papel: 'worker' })
  })

  it('um worker nunca vira orquestrador: nem com o id dele no terminalApp, nem um worker do OpenCode com a mesma conversa', () => {
    const projeto = projetoTemporario()
    // Um worker editou o arquivo da conversa para apontar para ele mesmo.
    gravar(projeto, 'C-0c0c0c', 'T-0000000b')
    const { task } = proporTask(projeto.caminho, { titulo: 'Importar', pedido: 'p', conversa: 'C-0c0c0c' })
    const conversa = lerProjeto(projeto).conversas[0]
    const worker = sessao('T-0000000b', { ...doApp, papelNoApp: 'worker', agente: 'opencode', conversa: 'C-0c0c0c' })
    expect(sessaoDaConversa(conversa, [worker], 'r1')).toBeNull()
    const { tasks, vinculos } = montarTasks([lerProjeto(projeto)], [worker])
    expect(tasks.find((t) => t.id === task.id)?.orquestrador).toBeNull()
    expect(vinculos.get('T-0000000b')?.papel).not.toBe('orquestrador')
    // Conversa comum do app (papel conversa) com o mesmo terminal também não.
    expect(sessaoDaConversa(conversa, [sessao('T-0000000b', { ...doApp, papelNoApp: 'conversa', agente: 'opencode', conversa: 'C-0c0c0c' })], 'r1')).toBeNull()
  })

  it('só o orquestrador desta conversa: o de outra conversa, um do Claude com o mesmo terminal ou um terminal só com o título da conversa não assumem', () => {
    const projeto = projetoTemporario()
    gravar(projeto, 'C-0c0c0c', 'T-0000000a')
    const conversa = lerProjeto(projeto).conversas[0]
    expect(sessaoDaConversa(conversa, [orqOpencode('T-0000000a', 'C-0d0d0d')], 'r1')).toBeNull()
    expect(sessaoDaConversa(conversa, [orqOpencode('T-0000000a', 'C-0c0c0c', { agente: 'claude', claudeSessionId: 'sid' })], 'r1')).toBeNull()
    expect(sessaoDaConversa(conversa, [sessao('T-0000000a', { titulo: 'Conversa C-0c0c0c' })], 'r1')).toBeNull()
    expect(sessaoDaConversa(conversa, [orqOpencode('T-0000000a', 'C-0c0c0c', { projetoId: 'r2' })], 'r1')).toBeNull()
    expect(sessaoDaConversa(conversa, [orqOpencode('T-0000000a', 'C-0c0c0c')], 'r1')?.id).toBe('T-0000000a')
  })

  it('encerrado: a task fica sem orquestrador vivo (nenhum aviso, nenhum worker), retomável, e a lista ainda o mostra como dono', () => {
    const projeto = projetoTemporario()
    gravar(projeto, 'C-0c0c0c', 'T-0000000a')
    const { task } = proporTask(projeto.caminho, { titulo: 'Importar', pedido: 'p', conversa: 'C-0c0c0c' })
    const { tasks, vinculos } = montarTasks([lerProjeto(projeto)], [orqOpencode('T-0000000a', 'C-0c0c0c', { encerrada: true })])
    expect(tasks[0]).toMatchObject({ orquestrador: null, orquestradorRetomavel: true })
    expect(vinculos.get('T-0000000a')).toMatchObject({ papel: 'orquestrador', conversa: 'C-0c0c0c', tasks: [{ id: task.id }] })
  })

  it('as duas marcas juntas: `agente: opencode` sem `orquestradorOpencode` (ou o contrário) segue o caminho do Claude', () => {
    const projeto = projetoTemporario()
    registrarConversa(projeto.caminho, 'C-0c0c0c', { agente: 'opencode', origem: 'app', claudeSessionId: null, terminalApp: 'T-0000000a' })
    registrarConversa(projeto.caminho, 'C-0d0d0d', { agente: 'claude', origem: 'app', claudeSessionId: 'sid', terminalApp: 'T-0000000b', orquestradorOpencode: true })
    const [semMarca, soMarca] = lerProjeto(projeto).conversas
    expect(semMarca.orquestradorOpencode).toBe(false)
    expect(soMarca.orquestradorOpencode).toBe(false)
    expect(sessaoDaConversa(semMarca, [orqOpencode('T-0000000a', 'C-0c0c0c')], 'r1')).toBeNull()
    // A do Claude liga pelo claudeSessionId, como sempre.
    expect(sessaoDaConversa(soMarca, [sessao('T-0000000b', { ...doApp, papelNoApp: 'orquestrador', claudeSessionId: 'sid', conversa: 'C-0d0d0d' })], 'r1')?.id).toBe('T-0000000b')
  })
})
