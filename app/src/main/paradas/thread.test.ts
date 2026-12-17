// Ponta a ponta: a thread de verdade (empacotada como o electron-vite faz) vigia o main deste teste, que fica preso
// num processo síncrono dentro de `emCurso`. A linha tem de sair com o nome da operação e a duração.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { build } from 'rolldown'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { criarMarcador } from './marcador'

let pasta: string
let thread: string

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'vigia-do-main-'))
  thread = join(pasta, 'thread.cjs')
  await build({ input: join(__dirname, 'thread.ts'), platform: 'node', logLevel: 'silent', output: { file: thread, format: 'cjs' } })
}, 60_000)

afterAll(() => rmSync(pasta, { recursive: true, force: true }))

describe('thread do vigia do main', () => {
  it('main preso num processo síncrono: a thread grava a operação em curso enquanto ele está parado', async () => {
    const arquivo = join(pasta, 'paradas.jsonl')
    const marcador = criarMarcador()
    marcador.bater()
    const batida = setInterval(() => marcador.bater(), 250)
    const w = new Worker(thread, { workerData: { vigiaDoMain: true, buffer: marcador.buffer, arquivo } })
    try {
      await new Promise<void>((resolve, reject) => {
        w.once('message', () => resolve())
        w.once('error', reject)
      })
      // 3,5 s presos num filho síncrono (como o `git` do conversaNaBranch ou o `where`), sem a batida.
      marcador.emCurso('git worktree add em C:/teste', () => {
        execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 3500)'])
      })
      // O main voltou: a próxima batida chega e a thread fecha a linha.
      await new Promise((r) => setTimeout(r, 1_000))
      expect(existsSync(arquivo)).toBe(true)
      const linhas = readFileSync(arquivo, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
      const parada = linhas.find((l) => l.tipo === 'parada')
      expect(parada).toBeTruthy()
      expect(parada.operacoes.map((o: { nome: string }) => o.nome)).toEqual(['git worktree add em C:/teste'])
      expect(parada.ms).toBeGreaterThanOrEqual(3_000)
      expect(parada.maiorPausaDoVigiaMs).toBeLessThan(1_500)
      expect(typeof parada.memoriaLivreMB).toBe('number')
    } finally {
      clearInterval(batida)
      await w.terminate()
    }
  }, 30_000)
})
