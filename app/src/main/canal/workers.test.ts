import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorktreeDoWorker } from '../terminais/catalogo'
import type { CatalogoDoAgente } from '@shared/modelos'
import { MODELOS_ACEITOS_NO_MODO_OPENCODE, MODELOS_DO_MODO_OPENCODE } from '@shared/modoOpencode'
import type { ConsumoNaConclusao } from '@shared/uso'
import { type PedidoDeWorker, type VinculoDoOrquestrador, type WorkerDoApp, criarWorkers } from './workers'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

type OpcoesDoCenario = {
  confirmada?: boolean
  limite?: number
  destino?: Partial<VinculoDoOrquestrador> | null
  catalogos?: Partial<Record<'codex' | 'agy' | 'opencode', CatalogoDoAgente>>
  /** Consumo por `projetoId/task` que o tracker devolveria; `semTracker`: o app não ligou a dependência. */
  consumos?: Record<string, ConsumoNaConclusao>
  semTracker?: boolean
  /** O descarte do aviso de parada lança (o registro falhou). */
  avisoLidoFalha?: boolean
  /** A conversa da task está no Modo OpenCode. */
  opencode?: boolean
}

function cenario(opcoes: OpcoesDoCenario = {}) {
  const projeto = mkdtempSync(join(tmpdir(), 'orq-workers-'))
  pastas.push(projeto)
  mkdirSync(join(projeto, '.claude', 'orq', 'tasks', 'importar'), { recursive: true })
  const brief = join(projeto, '.claude', 'orq', 'tasks', 'importar', 'brief-mapa.md')
  writeFileSync(brief, '# Brief')
  const orquestrador: VinculoDoOrquestrador = { projetoId: 'r1', projetoCaminho: projeto, task: 'importar', confirmada: opcoes.confirmada ?? true, concluida: false, pasta: projeto, ...(opcoes.opencode ? { opencode: true } : {}) }
  // Segunda task do mesmo orquestrador (a que nasce de dividir `importar`), para o `worker mover`.
  const destino: VinculoDoOrquestrador | null = opcoes.destino === null ? null : { ...orquestrador, task: 'dividida', confirmada: true, ...opcoes.destino }
  const workers = new Map<string, WorkerDoApp>()
  const porTask = new Map<string, Record<string, string>[]>()
  const mudancasDeTask: [string, string][] = []
  let falharEventoEm: string | null = null
  const abertos: PedidoDeWorker[] = []
  const eventos: Record<string, string>[] = []
  const digitados: [string, string][] = []
  const encerrados: string[] = []
  const worktrees: WorktreeDoWorker[] = []
  let proximo = 1
  let telaComPedido = false
  const consultasDeConsumo: [string, string][] = []
  const avisosLidos: [string, string, string][] = []
  const w = criarWorkers({
    avisoLido: (caminho, task, id) => {
      if (opcoes.avisoLidoFalha) throw new Error('arquivo preso')
      avisosLidos.push([caminho, task, id])
    },
    vinculoDoTerminal: (t, task) => (t !== 'T-0000000a' ? null : task === 'importar' ? orquestrador : task === 'dividida' ? destino : null),
    abrirTerminal: async (p) => {
      abertos.push(p)
      const id = `T-${String(proximo++).padStart(8, '0')}`
      workers.set(id, { id, task: p.task, projetoId: p.projetoId, orquestrador: p.orquestrador, estado: 'working', encerrada: false, ultimaMensagem: '', titulo: p.titulo, pasta: p.pasta, agente: p.agente, worktree: p.worktree, modelo: p.modelo, effort: p.effort })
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
    registrarEvento: (_, task, e) => {
      if (task === falharEventoEm) throw new Error('disco cheio')
      eventos.push(e)
      porTask.set(task, [...(porTask.get(task) ?? []), e])
    },
    eventosDaTask: (_, task) => porTask.get(task) ?? [],
    mudarTask: (id, task) => {
      mudancasDeTask.push([id, task])
      const x = workers.get(id)
      if (x) x.task = task
    },
    criarWorktree: async (_, task, nome) => {
      const wt = { caminho: join(projeto, '.claude', 'worktrees', `${task}-${nome}`), branch: `orq/${task}/${nome}`, repo: projeto }
      worktrees.push(wt)
      return wt
    },
    removerWorktree: async (wt) => {
      worktrees.splice(worktrees.indexOf(wt), 1)
    },
    limitePorTask: opcoes.limite ?? 8,
    pausa: () => new Promise((r) => setImmediate(r)),
    ...(opcoes.catalogos ? { catalogoDe: async (agente: 'codex' | 'agy' | 'opencode') => opcoes.catalogos?.[agente] ?? { agente, modelos: [], fonte: 'fixo' as const } } : {}),
    ...(opcoes.semTracker
      ? {}
      : {
          consumoDaTask: (projetoId: string, task: string) => {
            consultasDeConsumo.push([projetoId, task])
            return opcoes.consumos?.[`${projetoId}/${task}`] ?? null
          }
        })
  })
  const pedir = (comando: string, dados: Record<string, unknown> = {}, terminal = 'T-0000000a') => w.executar(terminal, { tipo: 'worker', comando, ...dados })
  const concluir = () => {
    orquestrador.confirmada = false
    orquestrador.concluida = true
  }
  return {
    w,
    pedir,
    workers,
    abertos,
    eventos,
    porTask,
    mudancasDeTask,
    digitados,
    encerrados,
    worktrees,
    brief,
    projeto,
    concluir,
    consultasDeConsumo,
    avisosLidos,
    comPedido: (v: boolean) => (telaComPedido = v),
    falharEvento: (task: string | null) => (falharEventoEm = task)
  }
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
    await expect(d.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief, agente: 'gpt' })).rejects.toThrow('agente aceita claude, codex, agy ou opencode')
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

  it('esperar reentregue depois de um reinício desconta o tempo desde a chegada ao serviço: responde no limite original (AT-S17, SC8)', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    // Chegou ao serviço há 9 s com limite de 10 s: sobra 1 s, não 10.
    const inicio = Date.now()
    const r = (await c.pedir('esperar', { id, limite: 10, recebidoEm: inicio - 9_000 })) as { estado: string; esgotou: boolean }
    expect(r).toMatchObject({ estado: 'working', esgotou: true })
    const levou = Date.now() - inicio
    expect(levou).toBeGreaterThanOrEqual(900)
    expect(levou).toBeLessThan(3_000)
    // Já passou do limite: responde na hora, com o estado de agora.
    const antes = Date.now()
    expect(await c.pedir('esperar', { id, limite: 5, recebidoEm: antes - 60_000 })).toMatchObject({ esgotou: true })
    expect(Date.now() - antes).toBeLessThan(500)
    // O worker parou enquanto o app estava fora: responde parado, sem esgotar.
    c.workers.get(id)!.estado = 'done'
    expect(await c.pedir('esperar', { id, limite: 5, recebidoEm: antes - 60_000 })).toMatchObject({ estado: 'done', esgotou: false })
  })

  it('esperar com a hora da chegada no futuro ou inválida conta de agora (não alonga a espera)', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    const inicio = Date.now()
    expect(await c.pedir('esperar', { id, limite: 1, recebidoEm: inicio + 600_000 })).toMatchObject({ esgotou: true })
    expect(await c.pedir('esperar', { id, limite: 1, recebidoEm: 'x' })).toMatchObject({ esgotou: true })
    expect(Date.now() - inicio).toBeLessThan(4_000)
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

  it('ler ou esperar um worker já parado ou encerrado descarta o aviso de parada dele; trabalhando ou num pedido, não (P-5)', async () => {
    const c = cenario()
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    const worker = c.workers.get(id)!
    await c.pedir('ler', { id })
    worker.estado = 'waiting'
    await c.pedir('ler', { id })
    expect(await c.pedir('esperar', { id, limite: 1 })).toMatchObject({ estado: 'waiting', esgotou: false })
    expect(c.avisosLidos).toEqual([])
    worker.estado = 'done'
    expect(await c.pedir('ler', { id })).toMatchObject({ id, estado: 'done' })
    expect(c.avisosLidos).toEqual([[c.projeto, 'importar', id]])
    expect(await c.pedir('esperar', { id, limite: 1 })).toMatchObject({ estado: 'done', esgotou: false })
    worker.estado = 'working'
    worker.encerrada = true
    await c.pedir('ler', { id })
    expect(c.avisosLidos).toHaveLength(3)
    // `listar` não descarta: ele não mostra a última mensagem de cada worker como o `ler`.
    await c.pedir('listar', { task: 'importar' })
    expect(c.avisosLidos).toHaveLength(3)
  })

  it('falha ao descartar o aviso não muda a resposta do ler nem a do esperar', async () => {
    const c = cenario({ avisoLidoFalha: true })
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    c.workers.get(id)!.estado = 'done'
    expect(await c.pedir('ler', { id })).toMatchObject({ id, estado: 'done' })
    expect(await c.pedir('esperar', { id, limite: 1 })).toMatchObject({ estado: 'done', esgotou: false })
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

describe('modelo e effort do worker (U1)', () => {
  const abrir = (c: ReturnType<typeof cenario>, dados: Record<string, unknown>) => c.pedir('abrir', { task: 'importar', papel: 'Eco', brief: c.brief, ...dados })
  /** Nada foi criado: nem terminal, nem worktree, nem evento (SC3). */
  const nadaCriado = (c: ReturnType<typeof cenario>) => {
    expect(c.abertos).toEqual([])
    expect(c.worktrees).toEqual([])
    expect(c.eventos).toEqual([])
  }

  it('abre no modelo e no effort pedidos e grava os dois e o motivo no evento (AT-M01, AT-M14)', async () => {
    const c = cenario()
    await abrir(c, { modelo: 'claude-haiku-5-5', effort: 'low', motivoModelo: 'leitura curta, sem raciocínio' })
    expect(c.abertos[0]).toMatchObject({ modelo: 'claude-haiku-5-5', effort: 'low' })
    expect(c.abertos[0]).not.toHaveProperty('motivoModelo')
    expect(c.eventos).toEqual([
      { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', resumo: 'Eco', workerApp: 'T-00000001', modelo: 'claude-haiku-5-5', effort: 'low', motivoModelo: 'leitura curta, sem raciocínio' }
    ])
  })

  it('aceita os seis ids completos; o Opus 5.5 e o Sonnet 5.5 seguem aceitos para a retomada (AT-M02, AT-M03)', async () => {
    for (const modelo of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5']) {
      const c = cenario()
      await abrir(c, { modelo })
      expect(c.abertos[0]).toMatchObject({ modelo, effort: null })
      expect(c.eventos[0]).toMatchObject({ modelo })
    }
  })

  it('sem --modelo e sem --effort abre no padrão, sem os campos no evento (AT-M06)', async () => {
    const c = cenario()
    await abrir(c, {})
    expect(c.abertos[0]).toMatchObject({ modelo: null, effort: null })
    expect(c.eventos[0]).not.toHaveProperty('modelo')
    expect(c.eventos[0]).not.toHaveProperty('effort')
    expect(c.eventos[0]).not.toHaveProperty('motivoModelo')
  })

  it('só --modelo: o evento não tem effort (AT-M18)', async () => {
    const c = cenario()
    await abrir(c, { modelo: 'claude-haiku-5-5' })
    expect(c.abertos[0]).toMatchObject({ modelo: 'claude-haiku-5-5', effort: null })
    expect(c.eventos[0]).toMatchObject({ modelo: 'claude-haiku-5-5' })
    expect(c.eventos[0]).not.toHaveProperty('effort')
  })

  it('aceita os cinco níveis, com e sem --modelo; motivo só com --effort é aceito (AT-M15)', async () => {
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
      const c = cenario()
      await abrir(c, { modelo: 'claude-sonnet-5-5', effort })
      expect(c.abertos[0]).toMatchObject({ modelo: 'claude-sonnet-5-5', effort })
      const d = cenario()
      await abrir(d, { effort, motivoModelo: 'm' })
      expect(d.abertos[0]).toMatchObject({ modelo: null, effort })
      expect(d.eventos[0]).toMatchObject({ effort, motivoModelo: 'm' })
      expect(d.eventos[0]).not.toHaveProperty('modelo')
    }
  })

  it('recusa modelo fora da lista, com a lista dos seis, antes de qualquer efeito (AT-M04)', async () => {
    for (const modelo of ['haiku', 'claude-haiku-4-5', 'gpt-5.6-sol', '']) {
      const c = cenario()
      await expect(abrir(c, { modelo, worktree: 'w' })).rejects.toThrow('--modelo aceita claude-opus-5-6, claude-sonnet-5-6, claude-haiku-5-5, claude-fable-5-2, claude-opus-5-5, claude-sonnet-5-5')
      nadaCriado(c)
    }
  })

  it('recusa effort fora da lista, com os cinco níveis, antes de qualquer efeito (AT-M16)', async () => {
    for (const effort of ['ultracode', 'HIGH', 'medio', '']) {
      const c = cenario()
      await expect(abrir(c, { modelo: 'claude-haiku-5-5', effort, worktree: 'w' })).rejects.toThrow('--effort aceita low, medium, high, xhigh, max')
      nadaCriado(c)
    }
  })

  it('Codex abre com modelo e effort do catálogo e grava os dois e o motivo no evento', async () => {
    const c = cenario()
    await abrir(c, { agente: 'codex', modelo: 'gpt-6.2-sol', effort: 'ultra', motivoModelo: 'mecânico com teste que pega erro' })
    expect(c.abertos[0]).toMatchObject({ agente: 'codex', modelo: 'gpt-6.2-sol', effort: 'ultra' })
    expect(c.eventos[0]).toMatchObject({ agente: 'codex', modelo: 'gpt-6.2-sol', effort: 'ultra', motivoModelo: 'mecânico com teste que pega erro' })
    const d = cenario()
    await abrir(d, { agente: 'codex' })
    expect(d.abertos[0]).toMatchObject({ agente: 'codex', modelo: null, effort: null })
  })

  it('Codex: recusa modelo fora do catálogo, effort que o modelo não aceita e id do Claude, antes de qualquer efeito', async () => {
    for (const [dados, recusa] of [
      [{ modelo: 'claude-haiku-5-5' }, '--modelo do Codex aceita gpt-6.2-sol, '],
      [{ modelo: '' }, '--modelo do Codex aceita'],
      [{ modelo: 'gpt-6-luna', effort: 'ultra' }, '--effort do gpt-6-luna aceita low, medium, high, xhigh, max'],
      [{ effort: 'ultracode' }, '--effort do Codex aceita low, medium, high, xhigh, max, ultra'],
      [{ motivoModelo: 'x' }, '--motivo-modelo vai junto de --modelo ou de --effort']
    ] as const) {
      const c = cenario()
      await expect(abrir(c, { agente: 'codex', worktree: 'w', ...dados })).rejects.toThrow(recusa)
      nadaCriado(c)
    }
  })

  it('Codex: vale o catálogo lido do agente instalado, não a lista fixa', async () => {
    const lido: CatalogoDoAgente = { agente: 'codex', fonte: 'lido', modelos: [{ id: 'gpt-7-nova', rotulo: 'GPT-7-Nova', efforts: ['low', 'high'] }] }
    const c = cenario({ catalogos: { codex: lido } })
    await abrir(c, { agente: 'codex', modelo: 'gpt-7-nova', effort: 'high' })
    expect(c.abertos[0]).toMatchObject({ modelo: 'gpt-7-nova', effort: 'high' })
    await expect(abrir(c, { agente: 'codex', modelo: 'gpt-6.2-sol' })).rejects.toThrow('--modelo do Codex aceita gpt-7-nova')
  })

  it('agy: abre com o id do catálogo; id com nível embutido recusa --effort; sem nível embutido aceita', async () => {
    const c = cenario()
    await abrir(c, { agente: 'agy', modelo: 'gemini-4-hydrogen-medium', motivoModelo: 'fatos com contexto longo' })
    expect(c.abertos[0]).toMatchObject({ agente: 'agy', modelo: 'gemini-4-hydrogen-medium', effort: null })
    expect(c.eventos[0]).toMatchObject({ agente: 'agy', modelo: 'gemini-4-hydrogen-medium', motivoModelo: 'fatos com contexto longo' })
    await abrir(c, { agente: 'agy', modelo: 'gemini-pro-orchestrator', effort: 'high' })
    expect(c.abertos[1]).toMatchObject({ modelo: 'gemini-pro-orchestrator', effort: 'high' })
    const d = cenario()
    await expect(abrir(d, { agente: 'agy', modelo: 'gemini-4-neon-high', effort: 'low', worktree: 'w' })).rejects.toThrow('o modelo gemini-4-neon-high do Antigravity já traz o nível no id; não passe --effort')
    await expect(abrir(d, { agente: 'agy', modelo: 'claude-opus-5-5', worktree: 'w' })).rejects.toThrow('--modelo do Antigravity aceita')
    await expect(abrir(d, { agente: 'agy', effort: 'ultra', worktree: 'w' })).rejects.toThrow('--effort do Antigravity aceita low, medium, high, xhigh, max')
    nadaCriado(d)
  })

  it('OpenCode: abre com o provedor/modelo do catálogo lido e registra worker-iniciado; sem modelo, com effort, fora do catálogo, gratuito ou Contributor, recusa sem criar nada', async () => {
    const lido: CatalogoDoAgente = {
      agente: 'opencode',
      fonte: 'lido',
      modelos: [
        { id: 'opencode-go/glm-5.3', rotulo: 'opencode-go/glm-5.3', efforts: [] },
        { id: 'opencode-go/muse-spark-1.3-contributor', rotulo: 'x', efforts: [] }
      ]
    }
    const c = cenario({ catalogos: { opencode: lido } })
    await abrir(c, { agente: 'opencode', modelo: 'opencode-go/glm-5.3', motivoModelo: 'mecânico e barato' })
    expect(c.abertos[0]).toMatchObject({ agente: 'opencode', modelo: 'opencode-go/glm-5.3', effort: null })
    expect(c.eventos[0]).toMatchObject({ tipo: 'worker-iniciado', agente: 'opencode', modelo: 'opencode-go/glm-5.3', motivoModelo: 'mecânico e barato' })
    const d = cenario({ catalogos: { opencode: lido } })
    for (const [dados, recusa] of [
      [{}, 'o OpenCode exige --modelo (provedor/modelo); aceita opencode-go/glm-5.3'],
      [{ modelo: 'opencode-go/glm-5.3', effort: 'high' }, 'o OpenCode não aceita --effort'],
      [{ modelo: 'opencode-go/kimi-k3' }, '--modelo do OpenCode aceita opencode-go/glm-5.3'],
      [{ modelo: 'opencode-go/muse-spark-1.3-contributor' }, 'gratuito ou Contributor'],
      [{ modelo: 'opencode/big-pickle' }, 'gratuito ou Contributor']
    ] as const) {
      await expect(abrir(d, { agente: 'opencode', worktree: 'w', ...dados })).rejects.toThrow(recusa)
    }
    nadaCriado(d)
  })

  it('OpenCode: com pedido aberto na tela (a caixa de permissão), o orquestrador não escreve', async () => {
    const c = cenario({ catalogos: { opencode: { agente: 'opencode', fonte: 'lido', modelos: [{ id: 'opencode-go/glm-5.3', rotulo: 'x', efforts: [] }] } } })
    const { id } = (await abrir(c, { agente: 'opencode', modelo: 'opencode-go/glm-5.3' })) as { id: string }
    c.workers.get(id)!.estado = 'done'
    c.comPedido(true)
    await expect(c.pedir('enviar', { id, texto: 'continue' })).rejects.toThrow(`o worker ${id} tem um pedido aberto na tela; só o Marcus responde`)
    expect(c.digitados).toEqual([])
    c.comPedido(false)
    expect(await c.pedir('enviar', { id, texto: 'continue' })).toEqual({ enviado: true })
  })

  it('Modo OpenCode: só abre o OpenCode num modelo da tabela (principal ou reserva); outro agente, modelo fora da tabela ou effort, recusa com os aceitos e sem criar nada', async () => {
    const tabela = MODELOS_ACEITOS_NO_MODO_OPENCODE.map((id) => ({ id, rotulo: id, efforts: [] }))
    // O catálogo lido tem também um pago fora da tabela: o modo recusa mesmo assim.
    const lido: CatalogoDoAgente = { agente: 'opencode', fonte: 'lido', modelos: [...tabela, { id: 'opencode-go/grok-4.7', rotulo: 'x', efforts: [] }] }
    const c = cenario({ opencode: true, catalogos: { opencode: lido } })
    for (const [i, { principal, reserva }] of Object.values(MODELOS_DO_MODO_OPENCODE).entries()) {
      await abrir(c, { agente: 'opencode', modelo: principal, motivoModelo: 'Padrão, Modo OpenCode: da tabela', worktree: `p${i}` })
      await abrir(c, { agente: 'opencode', modelo: reserva, motivoModelo: 'Padrão, Modo OpenCode: reserva', worktree: `r${i}` })
    }
    expect(c.abertos.map((a) => [a.agente, a.modelo, a.effort])).toEqual(
      Object.values(MODELOS_DO_MODO_OPENCODE).flatMap((m) => [
        ['opencode', m.principal, null],
        ['opencode', m.reserva, null]
      ])
    )

    const d = cenario({ opencode: true, catalogos: { opencode: lido } })
    const aceitos = MODELOS_ACEITOS_NO_MODO_OPENCODE.join(', ')
    for (const [dados, recusa] of [
      [{}, `a conversa está no Modo OpenCode: todo worker abre com --agente opencode e um destes modelos: ${aceitos}`],
      [{ modelo: 'claude-opus-5-5', effort: 'high' }, `a conversa está no Modo OpenCode: todo worker abre com --agente opencode e um destes modelos: ${aceitos}`],
      [{ agente: 'codex', modelo: 'gpt-6-luna', effort: 'medium' }, '--agente opencode'],
      [{ agente: 'agy', modelo: 'gemini-4-hydrogen-medium' }, '--agente opencode'],
      [{ agente: 'opencode' }, `no Modo OpenCode o --modelo aceita só ${aceitos}`],
      [{ agente: 'opencode', modelo: 'opencode-go/grok-4.7' }, `no Modo OpenCode o --modelo aceita só ${aceitos}`],
      [{ agente: 'opencode', modelo: 'opencode-go/qwen4-max', effort: 'high' }, 'o OpenCode não aceita --effort']
    ] as const) {
      await expect(abrir(d, { worktree: 'w', ...dados })).rejects.toThrow(recusa)
    }
    nadaCriado(d)

    // Sem o modo, nada muda: o Claude abre, e o pago fora da tabela também.
    const e = cenario({ catalogos: { opencode: lido } })
    await abrir(e, { modelo: 'claude-opus-5-5', effort: 'high' })
    await abrir(e, { agente: 'opencode', modelo: 'opencode-go/grok-4.7', worktree: 'w' })
    expect(e.abertos.map((a) => a.agente)).toEqual(['claude', 'opencode'])
  })

  it('agente fora dos quatro é recusado', async () => {
    const c = cenario()
    await expect(abrir(c, { agente: 'gemini' })).rejects.toThrow('agente aceita claude, codex, agy ou opencode')
    nadaCriado(c)
  })

  it('motivo sem modelo nem effort, com quebra de linha, vazio ou com 301 caracteres é recusado (AT-M07)', async () => {
    const c = cenario()
    await expect(abrir(c, { motivoModelo: 'sozinho' })).rejects.toThrow('--motivo-modelo vai junto de --modelo ou de --effort')
    for (const motivoModelo of ['linha\noutra', 'a\rb', '', '   ', 'x'.repeat(301)]) {
      await expect(abrir(c, { modelo: 'claude-haiku-5-5', motivoModelo })).rejects.toThrow('o motivo da escolha vai numa linha só, com até 300 caracteres')
    }
    nadaCriado(c)
    await abrir(c, { modelo: 'claude-haiku-5-5', motivoModelo: 'x'.repeat(300) })
    expect(c.eventos[0].motivoModelo).toHaveLength(300)
  })

  it('listar, ler e esperar devolvem modelo e effort, nulos no padrão (AT-M13, AT-M22)', async () => {
    const c = cenario()
    const a = (await abrir(c, { modelo: 'claude-haiku-5-5', effort: 'low' })) as { id: string }
    const b = (await abrir(c, {})) as { id: string }
    const lista = (await c.pedir('listar', { task: 'importar' })) as { id: string; modelo: string | null; effort: string | null }[]
    expect(lista.map((x) => [x.id, x.modelo, x.effort])).toEqual([
      [a.id, 'claude-haiku-5-5', 'low'],
      [b.id, null, null]
    ])
    expect(await c.pedir('ler', { id: a.id })).toMatchObject({ modelo: 'claude-haiku-5-5', effort: 'low' })
    c.workers.get(b.id)!.estado = 'done'
    expect(await c.pedir('esperar', { id: b.id, limite: 1 })).toMatchObject({ modelo: null, effort: null, esgotou: false })
  })
})

describe('worker mover', () => {
  async function abrirComEscolha(c: ReturnType<typeof cenario>) {
    return (await c.pedir('abrir', {
      task: 'importar',
      papel: 'Corrigir o aviso',
      brief: c.brief,
      worktree: 'aviso',
      modelo: 'claude-opus-5-5',
      effort: 'high',
      motivoModelo: 'bug com causa desconhecida'
    })) as { id: string }
  }

  it('troca só a task: mesmo terminal, modelo, effort, papel e worktree; worker-movido nas duas tasks com o motivo', async () => {
    const c = cenario()
    const { id } = await abrirComEscolha(c)
    const antes = { ...c.workers.get(id)! }
    const r = await c.pedir('mover', { worker: id, de: 'importar', para: 'dividida' })
    expect(r).toEqual({ movido: true, id, de: 'importar', para: 'dividida', aviso: null })
    expect(c.mudancasDeTask).toEqual([[id, 'dividida']])
    expect(c.workers.get(id)).toEqual({ ...antes, task: 'dividida' })
    expect(c.encerrados).toEqual([])
    expect(c.abertos).toHaveLength(1)
    expect(c.porTask.get('dividida')).toEqual([
      {
        tipo: 'worker-movido',
        ator: 'orquestrador',
        workerApp: id,
        de: 'importar',
        resumo: 'veio da task importar: Corrigir o aviso',
        papel: 'Corrigir o aviso',
        agente: 'claude',
        modelo: 'claude-opus-5-5',
        effort: 'high',
        motivoModelo: 'bug com causa desconhecida',
        worktree: antes.worktree!.caminho,
        branch: 'orq/importar/aviso'
      }
    ])
    expect(c.porTask.get('importar')?.at(-1)).toEqual({ tipo: 'worker-movido', ator: 'orquestrador', workerApp: id, para: 'dividida', resumo: 'passou para a task dividida: Corrigir o aviso' })
    // Depois de movido, a lista e os comandos seguem pela task nova.
    expect(((await c.pedir('listar', { task: 'dividida' })) as { id: string }[]).map((x) => x.id)).toEqual([id])
    expect(await c.pedir('listar', { task: 'importar' })).toEqual([])
    expect(await c.pedir('ler', { id })).toMatchObject({ id, modelo: 'claude-opus-5-5', effort: 'high' })
  })

  it('worker encerrado também passa (o app reaberto não tem o processo)', async () => {
    const c = cenario()
    const { id } = await abrirComEscolha(c)
    c.workers.get(id)!.encerrada = true
    expect(await c.pedir('mover', { worker: id, de: 'importar', para: 'dividida' })).toMatchObject({ movido: true })
  })

  it('recusa: worker fora da task --de, --de igual a --para, destino inexistente, não confirmado ou de outro projeto', async () => {
    const c = cenario()
    const { id } = await abrirComEscolha(c)
    await expect(c.pedir('mover', { worker: 'T-0000ffff', de: 'importar', para: 'dividida' })).rejects.toThrow(/não está na task importar/)
    await expect(c.pedir('mover', { worker: id, de: 'importar', para: 'importar' })).rejects.toThrow(/mesma task/)
    await expect(c.pedir('mover', { worker: id, de: 'importar', para: 'outra' })).rejects.toThrow(/não existe neste projeto, não está confirmada ou não é sua/)
    await expect(c.pedir('mover', { worker: id, de: 'importar' })).rejects.toThrow(/falta --para/)
    await expect(c.pedir('mover', { de: 'importar', para: 'dividida' })).rejects.toThrow(/falta --worker/)
    c.workers.get(id)!.task = 'dividida'
    await expect(c.pedir('mover', { worker: id, de: 'importar', para: 'dividida' })).rejects.toThrow(/não está na task importar/)

    const proposta = cenario({ destino: { confirmada: false } })
    const a = await abrirComEscolha(proposta)
    await expect(proposta.pedir('mover', { worker: a.id, de: 'importar', para: 'dividida' })).rejects.toThrow(/não está confirmada/)
    const outroProjeto = cenario({ destino: { projetoId: 'r2' } })
    const b = await abrirComEscolha(outroProjeto)
    await expect(outroProjeto.pedir('mover', { worker: b.id, de: 'importar', para: 'dividida' })).rejects.toThrow(/não existe neste projeto/)
    for (const x of [c, proposta, outroProjeto]) expect(x.mudancasDeTask).toEqual([])
  })

  it('recusa quem não é orquestrador das duas tasks, e --de que não está confirmada', async () => {
    const c = cenario()
    const { id } = await abrirComEscolha(c)
    await expect(c.pedir('mover', { worker: id, de: 'importar', para: 'dividida' }, 'T-0000000b')).rejects.toThrow(/só o orquestrador/)
    const semDestino = cenario({ destino: null })
    const a = await abrirComEscolha(semDestino)
    await expect(semDestino.pedir('mover', { worker: a.id, de: 'importar', para: 'dividida' })).rejects.toThrow(/não é sua/)
    c.concluir()
    await expect(c.pedir('mover', { worker: id, de: 'importar', para: 'dividida' })).rejects.toThrow(/só o orquestrador/)
    expect(c.mudancasDeTask).toEqual([])
  })

  it('respeita o limite de workers vivos da task de destino', async () => {
    const c = cenario({ limite: 1 })
    const { id } = await abrirComEscolha(c)
    c.workers.set('T-0000abcd', { ...c.workers.get(id)!, id: 'T-0000abcd', task: 'dividida' })
    await expect(c.pedir('mover', { worker: id, de: 'importar', para: 'dividida' })).rejects.toThrow(/limite é 1/)
  })

  it('sem conseguir gravar na task de destino, o worker volta para a de origem', async () => {
    const c = cenario()
    const { id } = await abrirComEscolha(c)
    c.falharEvento('dividida')
    await expect(c.pedir('mover', { worker: id, de: 'importar', para: 'dividida' })).rejects.toThrow(/não consegui registrar o worker na task dividida/)
    expect(c.workers.get(id)!.task).toBe('importar')
    expect(c.mudancasDeTask).toEqual([
      [id, 'dividida'],
      [id, 'importar']
    ])
  })
})

describe('task pendente na fila (M15, AT-F10)', () => {
  // A task `dividida` do cenário faz o papel da B pendente: aceita, esperando a vez na fila da conversa.
  const pendente = { confirmada: false, pendente: true }
  const RECUSA = 'a task dividida está pendente na fila; inicie-a antes (orq.mjs task iniciar --task dividida)'

  it('abrir numa task pendente recusa com a mensagem exata, sem terminal, worktree nem evento', async () => {
    const c = cenario({ destino: pendente })
    await expect(c.pedir('abrir', { task: 'dividida', papel: 'a', brief: c.brief, worktree: 'b' })).rejects.toThrow(RECUSA)
    expect(c.abertos).toEqual([])
    expect(c.worktrees).toEqual([])
    expect(c.eventos).toEqual([])
  })

  it('enviar a um worker da task pendente e mover para ela também recusam; o worker fica onde estava', async () => {
    const c = cenario({ destino: pendente })
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    c.workers.get(id)!.estado = 'done'
    await expect(c.pedir('mover', { worker: id, de: 'importar', para: 'dividida' })).rejects.toThrow(RECUSA)
    expect(c.workers.get(id)!.task).toBe('importar')
    expect(c.mudancasDeTask).toEqual([])
    // Um worker que já está ligado à task pendente (ela voltou a esperar a vez): escrever nele também espera.
    c.workers.get(id)!.task = 'dividida'
    await expect(c.pedir('enviar', { id, texto: 'oi' })).rejects.toThrow(RECUSA)
    expect(c.digitados).toEqual([])
  })

  it('ler, esperar, listar e encerrar continuam valendo na task pendente', async () => {
    const c = cenario({ destino: pendente })
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    c.workers.get(id)!.task = 'dividida'
    c.workers.get(id)!.estado = 'done'
    expect(await c.pedir('ler', { id })).toMatchObject({ id })
    expect(await c.pedir('esperar', { id, limite: 1 })).toMatchObject({ id, esgotou: false })
    expect(((await c.pedir('listar', { task: 'dividida' })) as { id: string }[]).map((w) => w.id)).toEqual([id])
    expect(await c.pedir('encerrar', { id })).toMatchObject({ encerrado: true })
  })

  it('depois de iniciada (confirmada e não mais pendente), abre normalmente', async () => {
    const c = cenario({ destino: { confirmada: true, pendente: false } })
    const r = (await c.pedir('abrir', { task: 'dividida', papel: 'a', brief: c.brief })) as { id: string }
    expect(c.abertos.map((p) => p.task)).toEqual(['dividida'])
    expect(c.eventos.at(-1)).toMatchObject({ tipo: 'worker-iniciado', workerApp: r.id })
  })

  it('a mensagem de task pendente não vaza para quem não é o orquestrador dela', async () => {
    const c = cenario({ destino: pendente })
    await expect(c.pedir('abrir', { task: 'dividida', papel: 'a', brief: c.brief }, 'T-0000000b')).rejects.toThrow(/só o orquestrador/)
  })
})

describe('consumo da task para o task concluir (U2, Decisão 6)', () => {
  const consumo: ConsumoNaConclusao = {
    custo: 4.2,
    semPreco: false,
    tokens: { entrada: 215_000, saida: 12_300, cacheLido: 4_000_000, cacheGravado5m: 0, cacheGravado1h: 0, raciocinio: 0 },
    parcial: false,
    motivoParcial: null,
    lidoEm: '2026-11-26T15:04:00.000Z',
    linha: '12 mil saída · 215 mil entrada · 4 mi cache · ≈ US$ 4,20 (preço de API)'
  }

  it('o orquestrador da task recebe o consumo da dependência, pela chave projeto/task (AT-C01)', async () => {
    const c = cenario({ consumos: { 'r1/importar': consumo } })
    expect(await c.pedir('consumo', { task: 'importar' })).toEqual(consumo)
    expect(c.consultasDeConsumo).toEqual([['r1', 'importar']])
    // Leitura: não grava evento nem mexe em worker.
    expect(c.eventos).toEqual([])
  })

  it('vale também na task já concluída (a conclusão pode ser repetida) e na pendente', async () => {
    const c = cenario({ consumos: { 'r1/importar': consumo, 'r1/dividida': consumo }, destino: { confirmada: false, pendente: true } })
    c.concluir()
    expect(await c.pedir('consumo', { task: 'importar' })).toEqual(consumo)
    expect(await c.pedir('consumo', { task: 'dividida' })).toEqual(consumo)
  })

  it('task sem consumo no tracker: nulo', async () => {
    const c = cenario()
    expect(await c.pedir('consumo', { task: 'importar' })).toBeNull()
  })

  it('worker, outro terminal e task de outro orquestrador são recusados sem consultar o tracker (AT-C07)', async () => {
    const c = cenario({ consumos: { 'r1/importar': consumo } })
    const { id } = (await c.pedir('abrir', { task: 'importar', papel: 'a', brief: c.brief })) as { id: string }
    await expect(c.pedir('consumo', { task: 'importar' }, id)).rejects.toThrow(/só o orquestrador/)
    await expect(c.pedir('consumo', { task: 'importar' }, 'T-0000000b')).rejects.toThrow(/só o orquestrador/)
    await expect(c.pedir('consumo', { task: 'outra' })).rejects.toThrow(/só o orquestrador/)
    await expect(c.pedir('consumo', {})).rejects.toThrow(/falta --task/)
    expect(c.consultasDeConsumo).toEqual([])
  })

  it('sem o tracker ligado, recusa com o motivo (o script conclui com aviso)', async () => {
    const c = cenario({ semTracker: true })
    await expect(c.pedir('consumo', { task: 'importar' })).rejects.toThrow(/não tem o tracker de uso ligado/)
  })
})
