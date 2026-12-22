// Comando `orq.mjs worker` contra um canal falso, como o app responderia.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { criarTask, lerEventos, pastaTask } from './registro.mjs'

const ORQ = fileURLToPath(new URL('./orq.mjs', import.meta.url))

function canalFalso(responder) {
  const caminho = `\\\\.\\pipe\\orq-teste-canal-${randomBytes(4).toString('hex')}`
  const recebidas = []
  const servidor = net.createServer((s) => {
    let resto = ''
    s.setEncoding('utf8')
    s.on('data', (c) => {
      resto += c
      const fim = resto.indexOf('\n')
      if (fim < 0) return
      const m = JSON.parse(resto.slice(0, fim))
      recebidas.push(m)
      s.end(`${JSON.stringify(responder(m))}\n`)
    })
  })
  return new Promise((r) => servidor.listen(caminho, () => r({ caminho, recebidas, fechar: () => servidor.close() })))
}

function orq(args, env) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [ORQ, ...args], { env: { ...process.env, ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '', ...env } })
    let saida = ''
    let erro = ''
    p.stdout.on('data', (c) => (saida += c))
    p.stderr.on('data', (c) => (erro += c))
    p.on('exit', (codigo) => resolve({ codigo, saida, erro }))
  })
}

test('worker listar vai ao canal com a ficha do terminal e imprime o resultado', async () => {
  const canal = await canalFalso(() => ({ ok: true, resultado: [{ id: 'T-00000001', estado: 'done' }] }))
  try {
    const r = await orq(['worker', 'listar', '--task', 'importar'], { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' })
    assert.equal(r.codigo, 0, r.erro)
    assert.deepEqual(JSON.parse(r.saida), [{ id: 'T-00000001', estado: 'done' }])
    assert.deepEqual(canal.recebidas[0], { tipo: 'worker', comando: 'listar', terminal: 'T-0000000a', ficha: 'f1', task: 'importar' })
  } finally {
    canal.fechar()
  }
})

test('worker encerrar com --remover-worktree (sem valor) e recusa do app como erro', async () => {
  const canal = await canalFalso((m) => (m.comando === 'encerrar' ? { ok: false, motivo: 'o worker T-00000001 não é desta task' } : { ok: true }))
  try {
    const r = await orq(['worker', 'encerrar', '--id', 'T-00000001', '--remover-worktree'], { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' })
    assert.equal(r.codigo, 1)
    assert.match(r.erro, /não é desta task/)
    assert.equal(canal.recebidas[0].removerWorktree, true)
  } finally {
    canal.fechar()
  }
})

test('fora de um terminal do app, o worker é recusado com a mensagem de abrir a conversa no Houdini', async () => {
  const r = await orq(['worker', 'listar', '--task', 'importar'], {})
  assert.equal(r.codigo, 1)
  assert.match(r.erro, /este terminal não é do Houdini: workers só abrem num terminal do app/)
})

test('ação desconhecida é recusada antes de ir ao app', async () => {
  const r = await orq(['worker', 'aprovar', '--id', 'T-00000001'], { ORQ_APP_CANAL: 'x', ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f' })
  assert.equal(r.codigo, 1)
  assert.match(r.erro, /use abrir/)
})

test('worker abrir repassa --modelo, --effort e --motivo-modelo ao app (AT-M11, AT-M22)', async () => {
  const canal = await canalFalso(() => ({ ok: true, resultado: { id: 'T-00000001' } }))
  try {
    const env = { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' }
    const r = await orq(['worker', 'abrir', '--task', 'importar', '--papel', 'Eco', '--brief', 'b.md', '--modelo', 'claude-haiku-5-5', '--effort', 'low', '--motivo-modelo', 'm'], env)
    assert.equal(r.codigo, 0, r.erro)
    assert.deepEqual(
      { modelo: canal.recebidas[0].modelo, effort: canal.recebidas[0].effort, motivoModelo: canal.recebidas[0].motivoModelo },
      { modelo: 'claude-haiku-5-5', effort: 'low', motivoModelo: 'm' }
    )
    const semEscolha = await orq(['worker', 'abrir', '--task', 'importar', '--papel', 'Eco', '--brief', 'b.md'], env)
    assert.equal(semEscolha.codigo, 0, semEscolha.erro)
    for (const campo of ['modelo', 'effort', 'motivoModelo']) assert.equal(campo in canal.recebidas[1], false)
  } finally {
    canal.fechar()
  }
})

test('a recusa do app para modelo ou effort fora da lista sai com código 1 e o motivo (AT-M04, AT-M16)', async () => {
  const canal = await canalFalso(() => ({ ok: false, motivo: '--effort aceita low, medium, high, xhigh, max' }))
  try {
    const r = await orq(['worker', 'abrir', '--task', 'importar', '--papel', 'Eco', '--brief', 'b.md', '--effort', 'ultracode'], { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' })
    assert.equal(r.codigo, 1)
    assert.match(r.erro, /--effort aceita low, medium, high, xhigh, max/)
    assert.equal(canal.recebidas[0].effort, 'ultracode')
  } finally {
    canal.fechar()
  }
})

test('a ajuda mostra os quatro agentes, --modelo com os quatro ids do Claude, --effort com os cinco níveis e --motivo-modelo (AT-M11, AT-M22)', async () => {
  const r = await orq([], {})
  const ajuda = r.saida + r.erro
  assert.match(ajuda, /--agente claude\|codex\|agy\|opencode/)
  assert.match(ajuda, /OpenCode: provedor\/modelo do "opencode models", obrigatório e sem --effort; gratuitos e Contributor recusados/)
  assert.match(ajuda, /--modelo <id>/)
  assert.match(ajuda, /Claude: claude-opus-5-6\|claude-sonnet-5-6\|claude-haiku-5-5\|claude-fable-5-2, effort low\.\.max/)
  assert.match(ajuda, /Codex: ids gpt-\*/)
  assert.match(ajuda, /agy: ids do "agy models"; id com o nível no fim não leva --effort/)
  assert.match(ajuda, /--motivo-modelo/)
})

test('worker mover vai ao canal com --worker, --de e --para e aparece na ajuda', async () => {
  const canal = await canalFalso((m) =>
    m.para === 'nova' ? { ok: true, resultado: { movido: true, id: m.worker, de: m.de, para: m.para, aviso: null } } : { ok: false, motivo: 'a task x não existe neste projeto, não está confirmada ou não é sua' }
  )
  try {
    const env = { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' }
    const r = await orq(['worker', 'mover', '--worker', 'T-1b50ef1f', '--de', 'antiga', '--para', 'nova'], env)
    assert.equal(r.codigo, 0, r.erro)
    assert.deepEqual(JSON.parse(r.saida), { movido: true, id: 'T-1b50ef1f', de: 'antiga', para: 'nova', aviso: null })
    assert.deepEqual(canal.recebidas[0], { tipo: 'worker', comando: 'mover', terminal: 'T-0000000a', ficha: 'f1', worker: 'T-1b50ef1f', de: 'antiga', para: 'nova' })
    const recusa = await orq(['worker', 'mover', '--worker', 'T-1b50ef1f', '--de', 'antiga', '--para', 'x'], env)
    assert.equal(recusa.codigo, 1)
    assert.match(recusa.erro, /não está confirmada/)
  } finally {
    canal.fechar()
  }
  const ajuda = await orq([], {})
  assert.match(ajuda.saida + ajuda.erro, /worker mover +--worker W --de TASK --para TASK/)
})

// ---- U2: task concluir pede o consumo ao app (DESIGN_AJUSTES_ORQUESTRACAO, Decisão 7) ----

const CONSUMO = {
  custo: 4.2,
  semPreco: false,
  tokens: { entrada: 215000, saida: 12300, cacheLido: 4000000, cacheGravado5m: 0, cacheGravado1h: 0, raciocinio: 0 },
  parcial: false,
  motivoParcial: null,
  lidoEm: '2026-11-26T15:04:00.000Z',
  linha: '12 mil saída · 215 mil entrada · 4 mi cache · ≈ US$ 4,20 (preço de API)'
}

/** Projeto descartável com uma task em andamento (e uma pendente atrás dela) na mesma conversa. */
function projetoComTask() {
  const projeto = mkdtempSync(join(tmpdir(), 'orq-canal-'))
  const base = { pedido: 'p', conversa: 'C-canal1', criterios: ['pronta'] }
  const a = criarTask(projeto, { ...base, titulo: 'a', trecho: 'faz a' }).task
  const b = criarTask(projeto, { ...base, titulo: 'b', trecho: 'faz b', modo: 'fila', motivo: 'depois da a' }).task
  return { projeto, a: a.id, b: b.id, fechar: () => rmSync(projeto, { recursive: true, force: true }) }
}
const concluidas = (projeto, id) => lerEventos(pastaTask(projeto, id)).filter((e) => e.tipo === 'task-concluida')
const ENV = (caminho) => ({ ORQ_APP_CANAL: caminho, ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' })

test('task concluir no app pede o consumo e grava no evento e no registro.md (AT-C01)', async () => {
  const p = projetoComTask()
  const canal = await canalFalso(() => ({ ok: true, resultado: CONSUMO }))
  try {
    const r = await orq(['task', 'concluir', '--task', p.a, '--projeto', p.projeto], ENV(canal.caminho))
    assert.equal(r.codigo, 0, r.erro)
    const saida = JSON.parse(r.saida)
    assert.equal(saida.estado, 'concluida')
    assert.equal(saida.proxima.id, p.b)
    assert.equal('aviso' in saida, false)
    assert.deepEqual(canal.recebidas, [{ tipo: 'worker', comando: 'consumo', terminal: 'T-0000000a', ficha: 'f1', task: p.a }])
    const [evento] = concluidas(p.projeto, p.a)
    assert.equal(evento.resumo, `consumo na conclusão: ${CONSUMO.linha}`)
    assert.equal(evento.consumo.custo, 4.2)
    assert.match(readFileSync(join(pastaTask(p.projeto, p.a), 'registro.md'), 'utf8'), /## Consumo\n\n- \d\d\/\d\d\/\d{4} \d\d:\d\d, na conclusão: 12 mil saída/)
  } finally {
    canal.fechar()
    p.fechar()
  }
})

test('app antigo (comando desconhecido), app sem resposta e tracker sem a task: conclui com aviso, sem consumo (AT-C04)', async () => {
  const casos = [
    [() => ({ ok: false, motivo: 'comando desconhecido: consumo' }), 'consumo não gravado: comando desconhecido: consumo'],
    [() => ({ ok: true, resultado: null }), 'consumo não gravado: o tracker não tem consumo desta task'],
    [() => ({ ok: true, resultado: { custo: 1 } }), 'consumo não gravado: a resposta do app não trouxe um consumo legível']
  ]
  for (const [responder, aviso] of casos) {
    const p = projetoComTask()
    const canal = await canalFalso(responder)
    try {
      const r = await orq(['task', 'concluir', '--task', p.a, '--projeto', p.projeto], ENV(canal.caminho))
      assert.equal(r.codigo, 0, r.erro)
      const saida = JSON.parse(r.saida)
      assert.equal(saida.estado, 'concluida')
      assert.equal(saida.aviso, aviso)
      const [evento] = concluidas(p.projeto, p.a)
      assert.equal('consumo' in evento, false)
      assert.equal('resumo' in evento, false)
      assert.doesNotMatch(readFileSync(join(pastaTask(p.projeto, p.a), 'registro.md'), 'utf8'), /## Consumo/)
    } finally {
      canal.fechar()
      p.fechar()
    }
  }
  // App parado: o canal não existe.
  const p = projetoComTask()
  try {
    const r = await orq(['task', 'concluir', '--task', p.a, '--projeto', p.projeto], ENV('\\.\pipe\orq-teste-canal-inexistente'))
    assert.equal(r.codigo, 0, r.erro)
    assert.match(JSON.parse(r.saida).aviso, /^consumo não gravado: sem conexão com o app/)
    assert.equal('consumo' in concluidas(p.projeto, p.a)[0], false)
  } finally {
    p.fechar()
  }
})

test('fora do app, task concluir conclui como antes: sem pedido e sem aviso (AT-C03)', async () => {
  const p = projetoComTask()
  try {
    const r = await orq(['task', 'concluir', '--task', p.a, '--projeto', p.projeto], {})
    assert.equal(r.codigo, 0, r.erro)
    const saida = JSON.parse(r.saida)
    assert.equal(saida.estado, 'concluida')
    assert.equal('aviso' in saida, false)
    const [{ v, em, ...resto }] = concluidas(p.projeto, p.a)
    assert.deepEqual(resto, { tipo: 'task-concluida', ator: 'orquestrador' })
  } finally {
    p.fechar()
  }
})

test('a recusa da conclusão sai antes de qualquer pedido ao app', async () => {
  const p = projetoComTask()
  const canal = await canalFalso(() => ({ ok: true, resultado: CONSUMO }))
  try {
    const r = await orq(['task', 'concluir', '--task', p.b, '--projeto', p.projeto], ENV(canal.caminho))
    assert.equal(r.codigo, 1)
    assert.match(r.erro, /está pendente na fila/)
    assert.deepEqual(canal.recebidas, [])
    assert.deepEqual(concluidas(p.projeto, p.b), [])
  } finally {
    canal.fechar()
    p.fechar()
  }
})

// ---- tarefa propor (T14, AT-T16) ----

const NO_APP = { ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' }

test('tarefa propor vai ao app como tarefa-propor, com --computer-use sem valor e --app repetível', async () => {
  const canal = await canalFalso(() => ({ ok: true, resultado: { decisao: 'D-003', situacao: 'cartão aberto' } }))
  try {
    const r = await orq(
      ['tarefa', 'propor', '--task', 'excel-diario', '--nome', 'Conferir X', '--pedido', 'confira X', '--horario', '0 9 * * *', '--computer-use', '--app', 'excel=Excel', '--app', 'calc'],
      { ORQ_APP_CANAL: canal.caminho, ...NO_APP }
    )
    assert.equal(r.codigo, 0, r.erro)
    assert.equal(JSON.parse(r.saida).decisao, 'D-003')
    assert.deepEqual(canal.recebidas[0], {
      tipo: 'worker',
      comando: 'tarefa-propor',
      terminal: 'T-0000000a',
      ficha: 'f1',
      task: 'excel-diario',
      nome: 'Conferir X',
      pedido: 'confira X',
      horario: '0 9 * * *',
      computerUse: true,
      apps: ['excel=Excel', 'calc']
    })
  } finally {
    canal.fechar()
  }
})

test('tarefa propor sem computer use manda computerUse falso e nenhum app; a recusa do app vira erro', async () => {
  const canal = await canalFalso(() => ({ ok: false, motivo: 'proposta de Tarefa recusada: --horario: o horário avançado tem 5 campos' }))
  try {
    const r = await orq(['tarefa', 'propor', '--task', 'x', '--nome', 'N', '--pedido', 'P', '--horario', 'todo dia'], { ORQ_APP_CANAL: canal.caminho, ...NO_APP })
    assert.equal(r.codigo, 1)
    assert.match(r.erro, /--horario: o horário avançado/)
    assert.equal(canal.recebidas[0].computerUse, false)
    assert.equal('apps' in canal.recebidas[0], false)
  } finally {
    canal.fechar()
  }
})

test('tarefa propor fora de um terminal do app é recusada sem ir ao canal', async () => {
  const r = await orq(['tarefa', 'propor', '--task', 'x', '--nome', 'N', '--pedido', 'P', '--horario', '0 9 * * *'], {})
  assert.equal(r.codigo, 1)
  assert.match(r.erro, /só num terminal do app Houdini/)
})

test('tarefa propor exige --task, --nome, --pedido e --horario, e recusa opção desconhecida (nada de --ativa ou --criar)', async () => {
  const falta = await orq(['tarefa', 'propor', '--task', 'x', '--nome', 'N', '--pedido', 'P'], { ORQ_APP_CANAL: 'x', ...NO_APP })
  assert.equal(falta.codigo, 1)
  assert.match(falta.erro, /falta --horario/)
  const sobra = await orq(['tarefa', 'propor', '--task', 'x', '--nome', 'N', '--pedido', 'P', '--horario', '0 9 * * *', '--ativa', 'sim'], { ORQ_APP_CANAL: 'x', ...NO_APP })
  assert.equal(sobra.codigo, 1)
  assert.match(sobra.erro, /não aceita --ativa/)
})

test('não há comando que crie a Tarefa: tarefa criar é recusado (AT-T16)', async () => {
  const r = await orq(['tarefa', 'criar', '--nome', 'N'], { ORQ_APP_CANAL: 'x', ...NO_APP })
  assert.equal(r.codigo, 1)
  assert.match(r.erro, /use tarefa propor/)
})
