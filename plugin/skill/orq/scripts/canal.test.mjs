// Comando `orq.mjs worker` contra um canal falso, como o app responderia.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import net from 'node:net'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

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

test('fora de um terminal do app, o comando diz para usar a orquestração do Orca', async () => {
  const r = await orq(['worker', 'listar', '--task', 'importar'], {})
  assert.equal(r.codigo, 1)
  assert.match(r.erro, /não é do app Orquestrador/)
})

test('ação desconhecida é recusada antes de ir ao app', async () => {
  const r = await orq(['worker', 'aprovar', '--id', 'T-00000001'], { ORQ_APP_CANAL: 'x', ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f' })
  assert.equal(r.codigo, 1)
  assert.match(r.erro, /use abrir/)
})
