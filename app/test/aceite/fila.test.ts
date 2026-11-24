// Aceite da fila de tasks (AT-F11, SC5) contra o registro real deste repositório. Só lê: monta os cartões pelo mesmo
// caminho do motor (lerProjeto + montarTasks), confere a situação e a coluna de cada task e o hash de cada task.json
// antes e depois. Nenhuma sessão é aberta, nada é gravado, nenhuma cota é gasta.
// Rodar: npm run aceite -- fila (ORQ_ACEITE_RAIZ=<pasta do projeto> troca o registro lido).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COLUNAS } from '@shared/andamento'
import { filaDaConversa } from '@shared/fila'
import type { Projeto, TaskCartao } from '@shared/protocolo'
import { lerProjeto, montarTasks } from '../../src/main/registro/projetos'

/** O registro vivo fica na pasta principal do repositório; numa worktree, a pasta dela não tem tasks. */
function raizDoRegistro(): string {
  if (process.env.ORQ_ACEITE_RAIZ) return resolve(process.env.ORQ_ACEITE_RAIZ)
  const daApp = resolve(__dirname, '..', '..', '..')
  if (existsSync(join(daApp, '.claude', 'orq', 'tasks'))) return daApp
  const comum = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: daApp, encoding: 'utf8' }).trim()
  return dirname(comum)
}

const RAIZ = raizDoRegistro()
const TASKS = join(RAIZ, '.claude', 'orq', 'tasks')

function hashes(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(TASKS, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(TASKS, d.name, 'task.json')))
      .map((d) => [d.name, createHash('sha256').update(readFileSync(join(TASKS, d.name, 'task.json'))).digest('hex')])
  )
}

const semFila = (id: string): boolean => !('fila' in JSON.parse(readFileSync(join(TASKS, id, 'task.json'), 'utf8')))

describe(`fila de tasks: registro real em ${RAIZ}`, () => {
  const antes = hashes()
  const projeto: Projeto = { id: 'repo', nome: 'orquestrador', caminho: RAIZ }
  const leitura = lerProjeto(projeto)
  const { tasks } = montarTasks([leitura], [], () => null)
  const depois = hashes()
  const de = (id: string): TaskCartao | undefined => tasks.find((t) => t.id === id)

  it('lê todas as tasks sem erro', () => {
    console.log(`[aceite fila] ${tasks.length} tasks em ${TASKS}`)
    for (const t of tasks) console.log(`[aceite fila] ${t.id.padEnd(50)} ${t.estado.padEnd(11)} ${String(t.situacao).padEnd(13)} ${t.andamento.padEnd(13)} ${t.conversa ?? '-'}`)
    expect(leitura.erro).toBeNull()
    expect(tasks.filter((t) => t.erro).map((t) => [t.id, t.erro])).toEqual([])
    expect(tasks.length).toBe(Object.keys(antes).length)
  })

  it('SC5: nenhum task.json mudou por ser lido (hash igual antes e depois)', () => {
    expect(depois).toEqual(antes)
  })

  it('M13: task sem o campo fila tem a situação de antes e nunca cai em "Na fila"', () => {
    const antigas = tasks.filter((t) => semFila(t.id))
    console.log(`[aceite fila] ${antigas.length} tasks sem o campo fila`)
    const esperada = { proposta: 'a-confirmar', confirmada: 'em-andamento', concluida: 'concluida', cancelada: 'cancelada' } as const
    for (const t of antigas) {
      expect([t.id, t.situacao]).toEqual([t.id, esperada[t.estado]])
      expect(t.andamento).not.toBe('na-fila')
      if (t.estado === 'concluida' || t.estado === 'cancelada') expect([t.id, t.andamento]).toEqual([t.id, 'concluida'])
      expect(t.fila?.iniciadaEm ?? null).toBe(t.estado === 'confirmada' ? t.criadaEm : null)
    }
  })

  it('cada task cai numa coluna que existe no Quadro', () => {
    const colunas = new Set(COLUNAS.map((c) => c.andamento))
    for (const t of tasks) expect([t.id, colunas.has(t.andamento)]).toEqual([t.id, true])
  })

  it('AT-F11: C-5d5cdd tem 0 linhas abertas e 5 recolhidas, da mais nova para a mais velha', () => {
    const { abertas, recolhidas } = filaDaConversa(tasks, 'repo', 'C-5d5cdd')
    console.log(`[aceite fila] C-5d5cdd: ${abertas.length} abertas; recolhidas ${recolhidas.map((t) => t.id).join(', ')}`)
    expect(abertas).toEqual([])
    expect(recolhidas).toHaveLength(5)
    const criacao = recolhidas.map((t) => t.criadaEm)
    expect(criacao).toEqual([...criacao].sort().reverse())
  })

  it('AT-F11: em C-706d8e, proxima-etapa-do-app-seis-frentes está em andamento (aberta na fila da conversa)', () => {
    const task = de('proxima-etapa-do-app-seis-frentes')
    expect(task?.situacao).toBe('em-andamento')
    const { abertas } = filaDaConversa(tasks, 'repo', 'C-706d8e')
    expect(abertas.map((t) => t.id)).toContain('proxima-etapa-do-app-seis-frentes')
  })
})
