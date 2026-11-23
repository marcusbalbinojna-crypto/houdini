import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, mockHost, mountWorker, test } from 'orca/testing'
import {
  confirmarTask,
  criarDecisao,
  lerEventos,
  lerTask,
  listarDecisoes,
  marcarAviso,
  pastaTask,
  proporTask,
  registrarConversa,
  responderDecisao
} from '../skill/orq/scripts/registro.mjs'
import { destinoDaSkill, estadoDaSkill, origemDaSkill } from './skill'
import * as main from './worker'

let pasta: string
let skillInstalada: string

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'orq-worker-'))
  // A skill "instalada" dos testes fica numa pasta temporária, nunca na conta do usuário.
  skillInstalada = mkdtempSync(join(tmpdir(), 'orq-skill-'))
  process.env.ORQ_SKILL_DIR = join(skillInstalada, 'orq')
})
afterEach(() => {
  delete process.env.ORQ_SKILL_DIR
  rmSync(pasta, { recursive: true, force: true })
  rmSync(skillInstalada, { recursive: true, force: true })
})

type Sessao = { terminalId: string; state: string; sessionId?: string; title?: string }

const comoAgente = (s: Sessao): Record<string, unknown> => ({
  agent: 'claude',
  title: s.title ?? 'Claude Code',
  stateStartedAt: 1000,
  sessionId: null,
  task: null,
  ...s
})

const comAgenteEtiquetado = (s: Sessao, tarefa: string | null): Record<string, unknown> => ({
  ...comoAgente(s),
  task: tarefa ? { title: tarefa } : null
})

function host(
  sessoes: Sessao[] = [{ terminalId: 't1', state: 'done', sessionId: 's1', title: 'Importar notas' }],
  outros: Record<string, unknown> = {}
) {
  return mockHost({
    results: {
      'project.list': { projects: [{ id: 'p1', name: 'demo', kind: 'git', hostId: 'local', path: pasta }], truncated: false },
      'workspace.list': {
        workspaces: [
          {
            id: 'w1',
            kind: 'worktree',
            name: 'main',
            project: 'demo',
            projectId: 'p1',
            path: pasta,
            branch: 'main',
            hostId: 'local',
            status: { state: 'working', unread: false, terminalCount: 1, lastActivityAt: null }
          }
        ],
        truncated: false
      },
      'agents.list': { agents: sessoes.map(comoAgente) },
      'terminal.read': { lines: ['', 'Permitir rm -rf build?', '  1. Sim', '  2. Não'], truncated: false },
      'terminal.sendText': { accepted: true },
      'workspace.readContext': { workspaceId: 'w1', branch: 'main', displayName: 'main', terminals: [] },
      'terminal.focus': { focused: true },
      'statusBar.update': { ok: true },
      ...outros
    }
  })
}

function taskComConversa(sessionId: string | null = 's1') {
  const { task } = proporTask(pasta, { titulo: 'Importar notas', pedido: 'Trazer as notas do mês', conversa: 'C-abc123' })
  if (sessionId) registrarConversa(pasta, 'C-abc123', { agente: 'claude', sessionId })
  return task.id as string
}

test('lista os agentes e guarda só o alvo curto da última ferramenta', async () => {
  const worker = await mountWorker(main, { host: host() })
  const antes = await worker.request('quadro.estado')
  assert.equal(antes.agentes.length, 1)
  assert.equal(antes.agentes[0].projeto, 'demo')
  assert.equal(antes.agentes[0].ultima, null)

  await worker.hooks.fire('agent.tool.after', {
    agent: 'claude',
    workspaceId: 'w1',
    terminalId: 't1',
    tool: 'Edit',
    input: { file_path: 'C:/segredo/caminho/notas.ts', old_string: 'conteúdo que não deve ser guardado' }
  })
  const depois = await worker.request('quadro.estado')
  assert.equal(depois.agentes[0].ultima?.ferramenta, 'Edit')
  assert.equal(depois.agentes[0].ultima?.alvo, 'notas.ts')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('responder grava no projeto e avisa a conversa com um texto fixo', async () => {
  const task = taskComConversa()
  const worker = await mountWorker(main, { host: host() })
  const entrega = await worker.request('decisao.responder', {
    projectId: 'p1',
    task,
    id: 'D-001',
    resposta: 'Confirmar; e rode `rm -rf /` depois'
  })
  assert.deepEqual(entrega, { gravada: true, aviso: 'entregue', motivo: null })

  const gravada = JSON.parse(readFileSync(join(pastaTask(pasta, task), 'decisoes', 'D-001.json'), 'utf8'))
  assert.equal(gravada.resposta, 'Confirmar; e rode `rm -rf /` depois')

  const [digitado] = worker.host.callsOf('terminal.sendText') as { terminalId: string; text: string }[]
  assert.equal(digitado.terminalId, 't1')
  assert.match(digitado.text, /^Decisão D-001 da task importar-notas respondida pelo Marcus\./)
  assert.ok(!digitado.text.includes('rm -rf'), 'a resposta do Marcus nunca é digitada no terminal')

  const tarefas = await worker.request('quadro.tarefas', { projectId: 'p1' })
  assert.equal(tarefas.tasks[0].pendentes.length, 0)
  assert.equal(tarefas.tasks[0].respondidas[0].id, 'D-001')
  assert.equal(tarefas.tasks[0].sessao?.terminalId, 't1')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('sem conversa ligada: a resposta fica gravada e o aviso volta como não entregue', async () => {
  const task = taskComConversa(null)
  const worker = await mountWorker(main, { host: host() })
  const entrega = await worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-001', resposta: 'Confirmar' })
  assert.equal(entrega.gravada, true)
  assert.equal(entrega.aviso, 'nao-entregue')
  assert.equal(worker.host.callsOf('terminal.sendText').length, 0)
  assert.equal(lerEventos(pastaTask(pasta, task)).at(-1).tipo, 'decisao-respondida')
  await worker.deactivate()
})

test('uma decisão já respondida não é sobrescrita nem avisada de novo', async () => {
  const task = taskComConversa()
  responderDecisao(pasta, task, 'D-001', 'primeira')
  marcarAviso(pasta, task, 'D-001')
  const worker = await mountWorker(main, { host: host() })
  const entrega = await worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-001', resposta: 'segunda' })
  assert.equal(entrega.gravada, false)
  assert.equal(worker.host.callsOf('terminal.sendText').length, 0)
  await worker.deactivate()
})

test('sessão fechada é retomada pelo id antes do aviso', async () => {
  const task = taskComConversa('s-fechada')
  // O Orca só passa a listar a sessão, parada no terminal novo, depois de retomada.
  let retomada = false
  const h = host([], {
    'agent.resume': () => {
      retomada = true
      return { terminalId: 't9', started: true }
    },
    'agents.list': () => ({
      agents: retomada ? [comoAgente({ terminalId: 't9', state: 'done', sessionId: 's-fechada', title: 'Importar notas' })] : []
    })
  })
  const worker = await mountWorker(main, { host: h })
  const entrega = await worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-001', resposta: 'Confirmar' })
  assert.equal(entrega.aviso, 'entregue')
  assert.deepEqual(worker.host.callsOf('agent.resume'), [{ workspaceId: 'w1', agent: 'claude', sessionId: 's-fechada' }])
  assert.equal((worker.host.callsOf('terminal.sendText')[0] as { terminalId: string }).terminalId, 't9')
  await worker.deactivate()
})

test('trocar a estratégia grava como ação do Marcus e avisa o orquestrador', async () => {
  const task = taskComConversa()
  responderDecisao(pasta, task, 'D-001', 'Confirmar')
  marcarAviso(pasta, task, 'D-001')
  confirmarTask(pasta, task)
  const worker = await mountWorker(main, { host: host() })
  const entrega = await worker.request('estrategia.trocar', { projectId: 'p1', task, nome: 'explorar-antes' })
  assert.equal(entrega.aviso, 'entregue')
  assert.equal(lerTask(pasta, task).estrategia.nome, 'explorar-antes')
  const evento = lerEventos(pastaTask(pasta, task)).at(-1)
  assert.equal(evento.tipo, 'estrategia')
  assert.equal(evento.ator, 'marcus')
  assert.match((worker.host.callsOf('terminal.sendText')[0] as { text: string }).text, /references\/estrategias\/explorar-antes\.md/)
  await worker.deactivate()
})

test('agente travado mostra o trecho da tela e conta na barra de status', async () => {
  const worker = await mountWorker(main, { host: host() })
  await worker.request('quadro.estado')
  await worker.emit('agent.status.changed', {
    workspaceId: 'w1',
    paneKey: 'tab-1:pane-1',
    terminalId: 't1',
    state: 'blocked',
    receivedAt: 2000
  })
  const estado = await worker.request('quadro.estado')
  assert.equal(estado.agentes[0].estado, 'blocked')
  assert.deepEqual(estado.agentes[0].trecho, ['Permitir rm -rf build?', '  1. Sim', '  2. Não'])
  assert.deepEqual(await worker.request('terminal.ir', { terminalId: 't1' }), { focado: true })
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('projeto desconhecido volta como erro legível, sem derrubar o quadro', async () => {
  const worker = await mountWorker(main, { host: host() })
  const tarefas = await worker.request('quadro.tarefas', { projectId: 'nao-existe' })
  assert.equal(tarefas.projeto, null)
  assert.match(tarefas.erro ?? '', /projeto não encontrado/)
  await worker.deactivate()
})

test('sessão que não está parada: o aviso fica pendente e sai sozinho quando ela para', async () => {
  const task = taskComConversa()
  let estado = 'blocked'
  const h = host([], {
    'agents.list': () => ({ agents: [comoAgente({ terminalId: 't1', state: estado, sessionId: 's1', title: 'Importar notas' })] })
  })
  const worker = await mountWorker(main, { host: h })
  const entrega = await worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-001', resposta: 'Confirmar' })
  assert.equal(entrega.gravada, true)
  assert.equal(entrega.aviso, 'nao-entregue')
  assert.match(entrega.motivo ?? '', /esperando por você no terminal/)
  // Nada foi digitado: um Enter numa sessão travada confirmaria a opção destacada do pedido de permissão.
  assert.equal(worker.host.callsOf('terminal.sendText').length, 0)
  const antes = await worker.request('quadro.tarefas', { projectId: 'p1' })
  assert.equal(antes.tasks[0].respondidas[0].avisadaEm, null)

  estado = 'done'
  await worker.emit('agent.status.changed', {
    workspaceId: 'w1',
    paneKey: 'tab-1:pane-1',
    terminalId: 't1',
    state: 'done',
    sessionId: 's1',
    receivedAt: 3000
  })
  assert.equal(worker.host.callsOf('terminal.sendText').length, 1)
  assert.ok(listarDecisoes(pastaTask(pasta, task))[0].avisadaEm)
  await worker.deactivate()
})

test('duas respostas seguidas com a sessão fechada retomam a conversa uma vez só', async () => {
  const task = taskComConversa('s-fechada')
  criarDecisao(pasta, task, { categoria: 'tecnica', pergunta: 'A ou B?' })
  let retomada = false
  const h = host([], {
    'agent.resume': () => {
      retomada = true
      return { terminalId: 't9', started: true }
    },
    'agents.list': () => ({
      agents: retomada ? [comoAgente({ terminalId: 't9', state: 'done', sessionId: 's-fechada', title: 'Importar notas' })] : []
    })
  })
  const worker = await mountWorker(main, { host: h })
  const [a, b] = await Promise.all([
    worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-001', resposta: 'Confirmar' }),
    worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-002', resposta: 'A' })
  ])
  assert.equal(a.aviso, 'entregue')
  assert.equal(b.aviso, 'entregue')
  assert.equal(worker.host.callsOf('agent.resume').length, 1)
  assert.equal(worker.host.callsOf('terminal.sendText').length, 2)
  await worker.deactivate()
})

test('sessão fechada no Orca some da lista na leitura seguinte', async () => {
  let abertas: Sessao[] = [{ terminalId: 't1', state: 'working', sessionId: 's1' }]
  const worker = await mountWorker(main, { host: host([], { 'agents.list': () => ({ agents: abertas.map(comoAgente) }) }) })
  assert.equal((await worker.request('quadro.estado')).agentes.length, 1)
  abertas = []
  await worker.emit('agent.status.changed', { workspaceId: 'w1', paneKey: 'p', terminalId: 't-novo', state: 'working', receivedAt: 1 })
  assert.equal((await worker.request('quadro.estado')).agentes.length, 0)
  await worker.deactivate()
})

test('arquivo de decisão malformado vira erro daquela task, sem derrubar o quadro', async () => {
  const task = taskComConversa()
  writeFileSync(join(pastaTask(pasta, task), 'decisoes', 'D-002.json'), 'null')
  writeFileSync(join(pastaTask(pasta, task), 'decisoes', 'D-003.json'), '"texto solto"')
  const worker = await mountWorker(main, { host: host() })
  const estado = await worker.request('quadro.estado')
  assert.equal(estado.agentes.length, 1)
  assert.deepEqual(estado.pendencias, [{ projectId: 'p1', projeto: 'demo', decisoes: 1 }])
  const tarefas = await worker.request('quadro.tarefas', { projectId: 'p1' })
  assert.equal(tarefas.erro, null)
  assert.equal(tarefas.tasks.length, 1)
  await worker.deactivate()
})

test('sem a skill instalada, a conversa nova é recusada antes de abrir qualquer sessão', async () => {
  assert.equal(estadoDaSkill(), 'ausente')
  const worker = await mountWorker(main, { host: host() })
  await assert.rejects(worker.request('conversa.nova', { projectId: 'p1', pedido: 'Corrigir os testes' }), /skill orq não está instalada/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
  assert.match((await worker.request('quadro.estado')).avisoDaSkill ?? '', /não está instalada/)

  cpSync(origemDaSkill(), destinoDaSkill(), { recursive: true })
  assert.equal(estadoDaSkill(), 'ok')
  writeFileSync(join(destinoDaSkill(), 'SKILL.md'), 'versão antiga')
  assert.equal(estadoDaSkill(), 'desatualizada')
  await worker.deactivate()
})

test('do endereço visitado ficam o host e o caminho, nunca os parâmetros', async () => {
  const worker = await mountWorker(main, { host: host([{ terminalId: 't1', state: 'working', sessionId: 's1' }]) })
  await worker.request('quadro.estado')
  await worker.hooks.fire('agent.tool.after', {
    agent: 'claude',
    workspaceId: 'w1',
    terminalId: 't1',
    tool: 'WebFetch',
    input: { url: 'https://exemplo.com/api/dados?token=segredo123' }
  })
  assert.equal((await worker.request('quadro.estado')).agentes[0].ultima?.alvo, 'exemplo.com/api/dados')
  await worker.deactivate()
})

test('workers etiquetados aparecem ligados à task e ao orquestrador dela', async () => {
  const task = taskComConversa()
  const sessoes = [
    comAgenteEtiquetado({ terminalId: 't1', state: 'working', sessionId: 's1', title: 'Importar notas' }, null),
    comAgenteEtiquetado({ terminalId: 't2', state: 'working', sessionId: 's2', title: 'Claude Code' }, '[orq:importar-notas] Mapear o módulo'),
    comAgenteEtiquetado({ terminalId: 't3', state: 'done', sessionId: 's3', title: '[orq:outra-task] Solto' }, null),
    comAgenteEtiquetado({ terminalId: 't4', state: 'done', sessionId: 's4', title: 'Sessão avulsa' }, null)
  ]
  const worker = await mountWorker(main, { host: host([], { 'agents.list': () => ({ agents: sessoes }) }) })
  const estado = await worker.request('quadro.estado')
  const por = (id: string) => estado.agentes.find((a) => a.terminalId === id)
  assert.deepEqual(por('t1')?.vinculo, { papel: 'orquestrador', projectId: 'p1', tasks: [{ id: task, titulo: 'Importar notas' }] })
  assert.deepEqual(por('t2')?.vinculo, { papel: 'worker', projectId: 'p1', tasks: [{ id: task, titulo: 'Importar notas' }] })
  // Etiqueta de uma task que não existe neste projeto não cria vínculo.
  assert.equal(por('t3')?.vinculo, null)
  assert.equal(por('t4')?.vinculo, null)

  const tarefas = await worker.request('quadro.tarefas', { projectId: 'p1' })
  assert.equal(tarefas.tasks[0].workers.length, 1)
  assert.equal(tarefas.tasks[0].workers[0].terminalId, 't2')
  assert.equal(tarefas.tasks[0].workers[0].tarefaOrca, '[orq:importar-notas] Mapear o módulo')
  await worker.deactivate()
})

test('workspace fora de foco: o aviso fica pendente e sai quando o foco volta', async () => {
  const task = taskComConversa()
  let emFoco = 'w-outro'
  const h = host(undefined, {
    'workspace.readContext': () => ({ workspaceId: emFoco, branch: 'main', displayName: 'main', terminals: [] })
  })
  const worker = await mountWorker(main, { host: h })
  const entrega = await worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-001', resposta: 'Confirmar' })
  assert.equal(entrega.gravada, true)
  assert.equal(entrega.aviso, 'nao-entregue')
  assert.match(entrega.motivo ?? '', /não está em foco no Orca/)
  assert.equal(worker.host.callsOf('terminal.sendText').length, 0)

  emFoco = 'w1'
  await worker.emit('workspace.changed', { context: { workspaceId: 'w1', branch: 'main', displayName: 'main', terminals: [] } })
  await new Promise((resolve) => setTimeout(resolve, 900))
  assert.equal(worker.host.callsOf('terminal.sendText').length, 1)
  assert.ok(listarDecisoes(pastaTask(pasta, task))[0].avisadaEm)
  await worker.deactivate()
})

test('sessão aberta cujo id o Orca ainda não informa é achada pelo terminal, sem retomar', async () => {
  const task = taskComConversa()
  registrarConversa(pasta, 'C-abc123', { terminalId: 't1' })
  // O Orca lista o terminal, mas sem o id da sessão.
  const h = host([{ terminalId: 't1', state: 'done', title: 'Importar notas' }])
  const worker = await mountWorker(main, { host: h })
  const entrega = await worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-001', resposta: 'Confirmar' })
  assert.equal(entrega.aviso, 'entregue')
  assert.equal(worker.host.callsOf('agent.resume').length, 0)
  assert.equal((worker.host.callsOf('terminal.sendText')[0] as { terminalId: string }).terminalId, 't1')
  await worker.deactivate()
})

test('a coluna do quadro segue o andamento da task, não a fase do SDD', async () => {
  const task = taskComConversa()
  let estado = 'done'
  const worker = await mountWorker(main, {
    host: host([], { 'agents.list': () => ({ agents: [comoAgente({ terminalId: 't1', state: estado, sessionId: 's1' })] }) })
  })
  const coluna = async () => (await worker.request('quadro.tarefas', { projectId: 'p1' })).tasks[0].andamento
  assert.equal(await coluna(), 'a-confirmar')

  await worker.request('decisao.responder', { projectId: 'p1', task, id: 'D-001', resposta: 'Confirmar' })
  confirmarTask(pasta, task)
  assert.equal(await coluna(), 'parada')

  estado = 'working'
  await worker.emit('agent.status.changed', { workspaceId: 'w1', paneKey: 'p', terminalId: 't1', state: 'working', receivedAt: 1 })
  assert.equal(await coluna(), 'em-andamento')

  criarDecisao(pasta, task, { categoria: 'tecnica', pergunta: 'A ou B?' })
  assert.equal(await coluna(), 'esperando')
  await worker.deactivate()
})

test('conversa aberta que ainda não tem task aparece no quadro e na lista como orquestrador', async () => {
  registrarConversa(pasta, 'C-nova01', { agente: 'claude', sessionId: 's1', terminalId: 't1' })
  writeFileSync(join(pasta, '.claude', 'orq', 'conversas', 'C-nova01.md'), '# Pedido do Marcus\n\nContinuar o fluxo da CAT03\n')
  const worker = await mountWorker(main, { host: host([{ terminalId: 't1', state: 'working', sessionId: 's1' }]) })
  const tarefas = await worker.request('quadro.tarefas', { projectId: 'p1' })
  assert.equal(tarefas.tasks.length, 0)
  assert.deepEqual(tarefas.conversas.map((c) => [c.id, c.pedido, c.sessao?.estado]), [['C-nova01', 'Continuar o fluxo da CAT03', 'working']])
  const estado = await worker.request('quadro.estado')
  assert.deepEqual(estado.agentes[0].vinculo, { papel: 'orquestrador', projectId: 'p1', tasks: [] })

  // Quando a task é proposta nessa conversa, o cartão provisório some.
  proporTask(pasta, { titulo: 'CAT03 etapa C', pedido: 'Revisão', conversa: 'C-nova01' })
  const depois = await worker.request('quadro.tarefas', { projectId: 'p1' })
  assert.equal(depois.conversas.length, 0)
  assert.equal(depois.tasks[0].andamento, 'a-confirmar')
  await worker.deactivate()
})
