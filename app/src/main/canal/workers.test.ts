import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorktreeDoWorker } from '../terminais/catalogo'
import { type PedidoDeWorker, type VinculoDoOrquestrador, type WorkerDoApp, criarWorkers } from './workers'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function cenario(opcoes: { confirmada?: boolean; limite?: number } = {}) {
  const projeto = mkdtempSync(join(tmpdir(), 'orq-workers-'))
  pastas.push(projeto)
  mkdirSync(join(projeto, '.claude', 'orq', 'tasks', 'importar'), { recursive: true })
  const brief = join(projeto, '.claude', 'orq', 'tasks', 'importar', 'brief-mapa.md')
  writeFileSync(brief, '# Brief')
  const orquestrador: VinculoDoOrquestrador = { projetoId: 'r1', projetoCaminho: projeto, task: 'importar', confirmada: opcoes.confirmada ?? true, concluida: false, pasta: projeto }
  const workers = new Map<string, WorkerDoApp>()
  const abertos: PedidoDeWorker[] = []
  const eventos: Record<string, string>[] = []
  const digitados: [string, string][] = []
  const encerrados: string[] = []
  const worktrees: WorktreeDoWorker[] = []
  let proximo = 1
  let telaComPedido = false
  const w = criarWorkers({
    vinculoDoTerminal: (t, task) => (t === 'T-0000000a' && task === 'importar' ? orquestrador : null),
    abrirTerminal: async (p) => {
      abertos.push(p)
      const id = `T-${String(proximo++).padStart(8, '0')}`
      workers.set(id, { id, task: p.task, projetoId: p.projetoId, orquestrador: p.orquestrador, estado: 'working', encerrada: false, ultimaMensagem: '', titulo: p.titulo, pasta: p.pasta, agente: p.agente, worktree: p.worktree })
      return id
    },
    worker: (id) => workers.get(id) ?? null,
    workersDaTask: (projetoId, task) => [...workers.values()].filter((x) => x.projetoId === projetoId && x.task === task),
    digitar: async (id, texto) => {
      digitados.push([id, texto])
    },
    telaComPedido: async () => telaComPedido,
    encerrar: async (id) => {
      encerrados.push(id)
      const x = workers.get(id)
      if (x) x.encerrada = true
    },
    registrarEvento: (_, __, e) => eventos.push(e),
    criarWorktree: async (_, task, nome) => {
      const wt = { caminho: join(projeto, '.claude', 'worktrees', `${task}-${nome}`), branch: `orq/${task}/${nome}`, repo: projeto }
      worktrees.push(wt)
      return wt
    },
    removerWorktree: async (wt) => {
      worktrees.splice(worktrees.indexOf(wt), 1)
    },
    limitePorTask: opcoes.limite ?? 8,
    pausa: () => new Promise((r) => setImmediate(r))
  })
  const pedir = (comando: string, dados: Record<string, unknown> = {}, terminal = 'T-0000000a') => w.executar(terminal, { tipo: 'worker', comando, ...dados })
  const concluir = () => {
    orquestrador.confirmada = false
    orquestrador.concluida = true
  }
  return { w, pedir, workers, abertos, eventos, digitados, encerrados, worktrees, brief, projeto, concluir, comPedido: (v: boolean) => (telaComPedido = v) }
}

describe('comandos de worker', () => {
  it('abrir: terminal novo com o brief, evento worker-iniciado com o id do app (AT-T08)', async () => {
    const c = cenario()
    const r = (await c.pedir('abrir', { task: 'importar', papel: 'Mapear o módulo', brief: '.claude/orq/tasks/importar/brief-mapa.md' })) as { id: string }
    expect(r.id).toBe('T-00000001')
    expect(c.abertos[0]).toMatchObject({ agente: 'claude', task: 'importar', orquestrador: 'T-0000000a', titulo: 'Mapear o módulo', pasta: c.projeto })
    expect(c.abertos[0].pedidoInicial).toContain('Leia o brief em')
    expect(c.eventos).toEqual([{ tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', resumo: 'Mapear o módulo', workerApp: 'T-00000001' }])
  })

  it('só o orquestrador de task confirmada, e só da própria task (AT-T12)', async () => {
    await expect(cenario().pedir('abrir', { task: 'importar', papel: 'x', brief: 'b.md' }, 'T-0000000b')).rejects.toThrow(/só o orquestrador/)
    await expect(cenario({ confirmada: false }).pedir('abrir', { task: 'importar', papel: 'x', brief: 'b.md' })).rejects.toThrow(/só o orquestrador/)
    await expect(cenario().pedir('abrir', { task: 'outra', papel: 'x', brief: 'b.md' })).rejects.toThrow(/só o orquestrador/)
  })

  it('limite de workers vivos por task, brief dentro do projeto e existente', async () => {
    const c = cenario({ limite: 1 })
    await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })
    await expect(c.pedir('abrir', { task: 'importar', papel: 'b', brief: c.brief })).rejects.toThrow(/limite é 1/)
    const d = cenario()
    await expect(d.pedir('abrir', { task: 'importar', papel: 'a', brief: 'C:/Windows/win.ini' })).rejects.toThrow(/dentro do projeto/)
    await expect(d.pedir('abrir', { task: 'importar', papel: 'a', brief: 'nao-existe.md' })).rejects.toThrow(/não encontrado/)
    await expect(d.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief, agente: 'gpt' })).rejects.toThrow(/claude ou codex/)
  })

  it('worktree: o worker roda nela; encerrar com remoção remove a pasta (AT-T11)', async () => {
    const c = cenario()
    const r = (await c.pedir('abrir', { task: 'importar', papel: 'Editar', brief: c.brief, worktree: 'edicao' })) as { id: string; worktree: { branch: string } }
    expect(c.abertos[0].pasta.replace(/\\/g, '/')).toMatch(/\.claude\/worktrees\/importar-edicao$/)
    expect(r.worktree.branch).toBe('orq/importar/edicao')
    expect(c.eventos[0]).toMatchObject({ branch: 'orq/importar/edicao' })
    expect(await c.pedir('encerrar', { id: r.id, removerWorktree: true })).toEqual({ encerrado: true, worktreeRemovida: true, motivo: null })
    expect(c.worktrees).toEqual([])
  })

  it('esperar devolve quando o worker para, com a última mensagem inteira (AT-T09)', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    setTimeout(() => {
      const x = c.workers.get(id)!
      x.estado = 'done'
      x.ultimaMensagem = 'y'.repeat(4000)
    }, 0)
    const r = (await c.pedir('esperar', { id, limite: 5 })) as { estado: string; ultimaMensagem: string; esgotou: boolean }
    expect(r.estado).toBe('done')
    expect(r.ultimaMensagem).toHaveLength(4000)
    expect(r.esgotou).toBe(false)
    expect(c.w.esperado(id)).toBe(false)
  })

  it('enviar: só com o worker parado e sem pedido na tela; nunca com pedido aberto (AT-T10)', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    await expect(c.pedir('enviar', { id, texto: 'oi' })).rejects.toThrow(/trabalhando/)
    c.workers.get(id)!.estado = 'waiting'
    await expect(c.pedir('enviar', { id, texto: '1' })).rejects.toThrow(/só ele responde/)
    c.workers.get(id)!.estado = 'done'
    c.comPedido(true)
    await expect(c.pedir('enviar', { id, texto: '1' })).rejects.toThrow(/pedido aberto/)
    c.comPedido(false)
    expect(await c.pedir('enviar', { id, texto: 'continue' })).toEqual({ enviado: true })
    expect(c.digitados).toEqual([[id, 'continue']])
  })

  it('enviar: sem teclas de controle nem comandos do Claude Code (Shift+Tab, Esc, Enter no meio, !, /, #)', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    c.workers.get(id)!.estado = 'done'
    for (const texto of ['\x1b[Z', 'oi\x1b', 'linha\rmais', 'a\nb', '\x03', '!rm -rf x', '/permissions', '# memória']) {
      await expect(c.pedir('enviar', { id, texto })).rejects.toThrow(/linha só|não pode começar/)
    }
    expect(c.digitados).toEqual([])
  })

  it('abrir: papel sem caracteres do cmd.exe; --worktree e --pasta juntos recusados; limite conta aberturas simultâneas', async () => {
    const c = cenario({ limite: 1 })
    await expect(c.pedir('abrir', { task: 'importar', papel: 'x" & calc', brief: c.brief })).rejects.toThrow(/aspas/)
    await expect(c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief, worktree: 'w', pasta: '.' })).rejects.toThrow(/não os dois/)
    const [a, b] = await Promise.allSettled([
      c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief, worktree: 'w1' }),
      c.pedir('abrir', { task: 'importar', papel: 'b', brief: c.brief, worktree: 'w2' })
    ])
    expect([a.status, b.status].sort()).toEqual(['fulfilled', 'rejected'])
  })

  it('task concluída: ainda lê, lista e encerra os workers; não abre nem escreve', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    c.concluir()
    c.workers.get(id)!.estado = 'done'
    expect(await c.pedir('ler', { id })).toMatchObject({ id })
    await expect(c.pedir('enviar', { id, texto: 'oi' })).rejects.toThrow(/não é de uma task sua/)
    await expect(c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })).rejects.toThrow(/só o orquestrador/)
    expect(await c.pedir('encerrar', { id })).toMatchObject({ encerrado: true })
  })

  it('esperar abandonado (conexão fechada) devolve e o worker volta a gerar aviso', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    const sinal = new AbortController()
    const espera = c.w.executar('T-0000000a', { tipo: 'worker', comando: 'esperar', id, limite: 60 }, sinal.signal)
    await new Promise((r) => setImmediate(r))
    expect(c.w.esperado(id)).toBe(true)
    sinal.abort()
    await expect(espera).rejects.toThrow(/abandonada/)
    expect(c.w.esperado(id)).toBe(false)
  })

  it('não controla worker de outra task; listar devolve os da task', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    c.workers.get(id)!.task = 'outra'
    await expect(c.pedir('ler', { id })).rejects.toThrow(/não é de uma task sua/)
    await expect(c.pedir('ler', { id: '../x' })).rejects.toThrow(/falta --id/)
    c.workers.get(id)!.task = 'importar'
    expect(((await c.pedir('listar', { task: 'importar' })) as unknown[]).length).toBe(1)
    await expect(c.pedir('inventado')).rejects.toThrow(/desconhecido/)
  })
})
