// Comandos de worker que o orquestrador manda pelo canal (Decisão 19). O papel de quem pede vem do app (pela ficha),
// não do que o agente declara: só o orquestrador de uma task confirmada abre e controla os workers dela.
import { existsSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import type { EstadoSessao } from '@shared/protocolo'
import type { WorktreeDoWorker } from '../terminais/catalogo'
import type { MensagemDoCanal } from './servidor'

export class RecusaDeWorker extends Error {}

export type VinculoDoOrquestrador = {
  projetoId: string
  projetoCaminho: string
  task: string
  confirmada: boolean
  /** Pasta onde o orquestrador roda. */
  pasta: string
}

export type WorkerDoApp = {
  id: string
  task: string | null
  projetoId: string
  orquestrador: string | null
  estado: EstadoSessao
  encerrada: boolean
  ultimaMensagem: string
  titulo: string
  pasta: string
  agente: string
  worktree: WorktreeDoWorker | null
}

export type PedidoDeWorker = {
  agente: 'claude' | 'codex'
  pasta: string
  projetoId: string
  task: string
  orquestrador: string
  titulo: string
  pedidoInicial: string
  worktree: WorktreeDoWorker | null
}

export type DepsDosWorkers = {
  /** O terminal que pede é o orquestrador desta task, segundo o retrato atual do app? Nulo se não for. */
  vinculoDoTerminal(terminal: string, task: string): VinculoDoOrquestrador | null
  abrirTerminal(pedido: PedidoDeWorker): Promise<string>
  worker(id: string): WorkerDoApp | null
  workersDaTask(projetoId: string, task: string): WorkerDoApp[]
  /** Digita o texto e Enter no terminal do worker. */
  digitar(id: string, texto: string): Promise<void>
  /** Há um pedido aberto na tela (menu ou permissão)? Lido do espelho. */
  telaComPedido(id: string): Promise<boolean>
  encerrar(id: string): Promise<void>
  registrarEvento(projetoCaminho: string, task: string, evento: Record<string, string>): void
  criarWorktree(pasta: string, task: string, nome: string): Promise<WorktreeDoWorker>
  removerWorktree(worktree: WorktreeDoWorker): Promise<void>
  limitePorTask: number
  pausa?: (ms: number) => Promise<void>
}

export const ESPERA_PADRAO_S = 540
export const ESPERA_MAXIMA_S = 3_600
const ID_DE_WORKER = /^T-[0-9a-f]{8}$/
const TASK = /^[a-z0-9][a-z0-9-]{0,63}$/

const texto = (valor: unknown, campo: string, limite = 4_000): string => {
  if (typeof valor !== 'string' || !valor.trim() || valor.length > limite) throw new RecusaDeWorker(`falta --${campo}`)
  return valor.trim()
}

const dentro = (pasta: string, raiz: string): boolean => {
  const r = relative(resolve(raiz), resolve(pasta))
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

export function criarWorkers(deps: DepsDosWorkers) {
  const pausa = deps.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  /** Workers que o orquestrador está esperando agora: o aviso de "worker parou" não vai para ele. */
  const esperados = new Set<string>()

  /** Uma conversa pode cuidar de mais de uma task: o papel é conferido para a task pedida. */
  function exigirOrquestrador(terminal: string, task: unknown): VinculoDoOrquestrador {
    if (typeof task !== 'string' || !TASK.test(task)) throw new RecusaDeWorker('falta --task')
    const vinculo = deps.vinculoDoTerminal(terminal, task)
    if (!vinculo || !vinculo.confirmada) throw new RecusaDeWorker('só o orquestrador de uma task confirmada abre e controla os workers dela')
    return vinculo
  }

  function exigirWorker(terminal: string, id: unknown): { vinculo: VinculoDoOrquestrador; worker: WorkerDoApp } {
    if (typeof id !== 'string' || !ID_DE_WORKER.test(id)) throw new RecusaDeWorker('falta --id do worker')
    const worker = deps.worker(id)
    const vinculo = worker?.task ? deps.vinculoDoTerminal(terminal, worker.task) : null
    if (!worker || !vinculo || !vinculo.confirmada || worker.projetoId !== vinculo.projetoId) throw new RecusaDeWorker(`o worker ${id} não é de uma task sua`)
    return { vinculo, worker }
  }

  const leitura = (w: WorkerDoApp) => ({
    id: w.id,
    estado: w.encerrada ? 'encerrado' : w.estado,
    ultimaMensagem: w.ultimaMensagem,
    titulo: w.titulo,
    pasta: w.pasta,
    agente: w.agente,
    worktree: w.worktree ? { caminho: w.worktree.caminho, branch: w.worktree.branch } : null
  })

  async function abrir(terminal: string, m: MensagemDoCanal) {
    const vinculo = exigirOrquestrador(terminal, m.task)
    const task = vinculo.task
    const papel = texto(m.papel, 'papel', 200)
    const agente = m.agente === undefined ? 'claude' : m.agente
    if (agente !== 'claude' && agente !== 'codex') throw new RecusaDeWorker('agente aceita claude ou codex')
    const vivos = deps.workersDaTask(vinculo.projetoId, task).filter((w) => !w.encerrada).length
    if (vivos >= deps.limitePorTask) throw new RecusaDeWorker(`a task já tem ${vivos} workers abertos; o limite é ${deps.limitePorTask}`)

    const brief = resolve(vinculo.pasta, texto(m.brief, 'brief', 1_000))
    if (!dentro(brief, vinculo.projetoCaminho) && !dentro(brief, vinculo.pasta)) throw new RecusaDeWorker('o brief precisa estar dentro do projeto')
    if (!existsSync(brief) || !statSync(brief).isFile()) throw new RecusaDeWorker(`brief não encontrado: ${brief}`)

    let pasta = vinculo.pasta
    let worktree: WorktreeDoWorker | null = null
    if (m.worktree !== undefined) {
      worktree = await deps.criarWorktree(vinculo.pasta, task, texto(m.worktree, 'worktree', 40))
      pasta = worktree.caminho
    } else if (m.pasta !== undefined) {
      pasta = resolve(vinculo.pasta, texto(m.pasta, 'pasta', 1_000))
      if (!dentro(pasta, vinculo.projetoCaminho)) throw new RecusaDeWorker('a pasta do worker precisa estar dentro do projeto')
      if (!existsSync(pasta) || !statSync(pasta).isDirectory()) throw new RecusaDeWorker(`pasta não encontrada: ${pasta}`)
    }

    const pedidoInicial = `Você é um worker da task ${task} (${papel}). Leia o brief em ${brief.replace(/\\/g, '/')} e execute.`
    let id: string
    try {
      id = await deps.abrirTerminal({ agente, pasta, projetoId: vinculo.projetoId, task, orquestrador: terminal, titulo: papel, pedidoInicial, worktree })
    } catch (erro) {
      if (worktree) await deps.removerWorktree(worktree).catch(() => undefined)
      throw erro
    }
    deps.registrarEvento(vinculo.projetoCaminho, task, {
      tipo: 'worker-iniciado',
      ator: 'orquestrador',
      agente,
      resumo: papel,
      workerApp: id,
      ...(worktree ? { worktree: worktree.caminho, branch: worktree.branch } : {})
    })
    return { id, pasta, worktree: worktree ? { caminho: worktree.caminho, branch: worktree.branch } : null }
  }

  async function esperar(terminal: string, m: MensagemDoCanal) {
    const { worker } = exigirWorker(terminal, m.id)
    const limite = Math.min(ESPERA_MAXIMA_S, Math.max(1, Number(m.limite ?? ESPERA_PADRAO_S) || ESPERA_PADRAO_S))
    const fim = Date.now() + limite * 1000
    esperados.add(worker.id)
    try {
      for (;;) {
        const atual = deps.worker(worker.id)
        if (!atual) throw new RecusaDeWorker(`o worker ${worker.id} sumiu do app`)
        if (atual.encerrada || atual.estado !== 'working') return { ...leitura(atual), esgotou: false }
        if (Date.now() >= fim) return { ...leitura(atual), esgotou: true }
        await pausa(500)
      }
    } finally {
      esperados.delete(worker.id)
    }
  }

  async function enviar(terminal: string, m: MensagemDoCanal) {
    const { worker } = exigirWorker(terminal, m.id)
    const mensagem = texto(m.texto, 'texto', 20_000)
    if (worker.encerrada) throw new RecusaDeWorker(`o worker ${worker.id} está encerrado`)
    // Permissão é do Marcus (AT-T10): o orquestrador nunca escreve num worker com pedido aberto.
    if (worker.estado === 'waiting' || worker.estado === 'blocked') throw new RecusaDeWorker(`o worker ${worker.id} está esperando o Marcus; só ele responde`)
    if (worker.estado !== 'done') throw new RecusaDeWorker(`o worker ${worker.id} está trabalhando; espere ele parar`)
    if (await deps.telaComPedido(worker.id)) throw new RecusaDeWorker(`o worker ${worker.id} tem um pedido aberto na tela; só o Marcus responde`)
    await deps.digitar(worker.id, mensagem)
    return { enviado: true }
  }

  async function encerrar(terminal: string, m: MensagemDoCanal) {
    const { worker } = exigirWorker(terminal, m.id)
    if (!worker.encerrada) await deps.encerrar(worker.id)
    let worktreeRemovida = false
    let motivo: string | null = null
    if (m.removerWorktree === true && worker.worktree) {
      try {
        await deps.removerWorktree(worker.worktree)
        worktreeRemovida = true
      } catch (erro) {
        motivo = (erro as Error).message
      }
    }
    return { encerrado: true, worktreeRemovida, motivo }
  }

  return {
    async executar(terminal: string, m: MensagemDoCanal): Promise<unknown> {
      switch (m.comando) {
        case 'abrir':
          return abrir(terminal, m)
        case 'esperar':
          return esperar(terminal, m)
        case 'ler':
          return leitura(exigirWorker(terminal, m.id).worker)
        case 'enviar':
          return enviar(terminal, m)
        case 'encerrar':
          return encerrar(terminal, m)
        case 'listar': {
          const vinculo = exigirOrquestrador(terminal, m.task)
          return deps.workersDaTask(vinculo.projetoId, vinculo.task).map(leitura)
        }
        default:
          throw new RecusaDeWorker(`comando desconhecido: ${String(m.comando)}`)
      }
    },
    /** O orquestrador está esperando este worker? Então ele recebe o estado pelo `esperar`, sem aviso. */
    esperado: (id: string): boolean => esperados.has(id),
    avisoDeWorkerParado: (id: string, task: string): string => `Worker ${id} da task ${task} parou. Rode "orq.mjs worker ler --id ${id}" e continue.`
  }
}

export type Workers = ReturnType<typeof criarWorkers>
