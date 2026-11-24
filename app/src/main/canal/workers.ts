// Comandos de worker que o orquestrador manda pelo canal (Decisão 19). O papel de quem pede vem do app (pela ficha),
// não do que o agente declara: só o orquestrador de uma task confirmada abre e controla os workers dela.
import { existsSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { LIMITE_DO_MOTIVO, MODELOS_DO_CLAUDE, type ModeloDoClaude, ehModeloDoClaude } from '@shared/modelos'
import type { EstadoSessao } from '@shared/protocolo'
import type { WorktreeDoWorker } from '../terminais/catalogo'
import type { MensagemDoCanal } from './servidor'

export class RecusaDeWorker extends Error {}

export type VinculoDoOrquestrador = {
  projetoId: string
  projetoCaminho: string
  task: string
  confirmada: boolean
  /** Task concluída ou cancelada: o orquestrador ainda lê, espera e encerra os workers dela, mas não abre nem escreve. */
  concluida: boolean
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
  /** Modelo pedido na abertura; nulo: o padrão do Claude Code (ou um worker do Codex). */
  modelo: string | null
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
  /** Um dos ids de `@shared/modelos`, já validado; nulo abre no padrão. O motivo não vem aqui: só vai ao evento. */
  modelo: ModeloDoClaude | null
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

/**
 * Mensagem do orquestrador a um worker: uma linha de texto comum. Tecla de controle (Esc, Shift+Tab troca o modo
 * de permissão, Ctrl+C interrompe, Enter no meio) e comando do Claude Code (`!` roda no shell sem permissão, `/`
 * e `#`) não passam: o orquestrador fala com o worker, não opera o terminal dele (C3).
 */
export function textoParaWorker(valor: unknown): string {
  const t = texto(valor, 'texto', 20_000)
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f-\x9f]/.test(t)) throw new RecusaDeWorker('o texto para o worker vai numa linha só, sem teclas de controle')
  if (/^[!/#]/.test(t)) throw new RecusaDeWorker('o texto para o worker não pode começar com !, / ou #')
  return t
}

/**
 * Texto que vai na linha de comando do agente. Com Codex instalado pelo npm (`codex.cmd`), ela passa pelo cmd.exe:
 * aspas, %, ^, &, |, < e > seriam interpretados (I7).
 */
const SEGURO_NA_LINHA_DE_COMANDO = /^[^"%^&|<>!\x00-\x1f]*$/

export const RECUSA_DO_CODEX_COM_MODELO = 'o Codex fica no modelo padrão nesta etapa; escolher o modelo do Codex entra com as contas de provedor'

/**
 * Modelo e motivo pedidos para o worker (Decisão 38), conferidos antes de qualquer efeito (worktree, terminal,
 * evento). Comparação com `!== undefined`: `--modelo ""` é recusado, não vira o padrão.
 */
export function modeloDoPedido(m: MensagemDoCanal, agente: 'claude' | 'codex'): { modelo: ModeloDoClaude | null; motivo: string | null } {
  if (agente === 'codex' && (m.modelo !== undefined || m.motivoModelo !== undefined)) throw new RecusaDeWorker(RECUSA_DO_CODEX_COM_MODELO)
  if (m.modelo === undefined) {
    if (m.motivoModelo !== undefined) throw new RecusaDeWorker('--motivo-modelo vai junto de --modelo')
    return { modelo: null, motivo: null }
  }
  if (!ehModeloDoClaude(m.modelo)) throw new RecusaDeWorker(`--modelo aceita ${Object.keys(MODELOS_DO_CLAUDE).join(', ')}`)
  if (m.motivoModelo === undefined) return { modelo: m.modelo, motivo: null }
  const motivo = typeof m.motivoModelo === 'string' ? m.motivoModelo.trim() : ''
  // eslint-disable-next-line no-control-regex
  if (!motivo || motivo.length > LIMITE_DO_MOTIVO || /[\x00-\x1f\x7f-\x9f]/.test(motivo)) {
    throw new RecusaDeWorker(`o motivo do modelo vai numa linha só, com até ${LIMITE_DO_MOTIVO} caracteres`)
  }
  return { modelo: m.modelo, motivo }
}

const dentro = (pasta: string, raiz: string): boolean => {
  const r = relative(resolve(raiz), resolve(pasta))
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

export function criarWorkers(deps: DepsDosWorkers) {
  const pausa = deps.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  /** Workers que o orquestrador está esperando agora (com contagem): o aviso de "worker parou" não vai para ele. */
  const esperados = new Map<string, number>()
  /** Aberturas em curso por task: o limite conta também as que ainda não chegaram ao catálogo. */
  const abrindo = new Map<string, number>()

  /**
   * Uma conversa pode cuidar de mais de uma task: o papel é conferido para a task pedida. `escrita`: abrir ou
   * escrever, só com a task confirmada; ler, esperar, listar e encerrar valem também depois de concluída.
   */
  function exigirOrquestrador(terminal: string, task: unknown, escrita: boolean): VinculoDoOrquestrador {
    if (typeof task !== 'string' || !TASK.test(task)) throw new RecusaDeWorker('falta --task')
    const vinculo = deps.vinculoDoTerminal(terminal, task)
    if (!vinculo || !(vinculo.confirmada || (!escrita && vinculo.concluida))) {
      throw new RecusaDeWorker('só o orquestrador de uma task confirmada abre e controla os workers dela')
    }
    return vinculo
  }

  function exigirWorker(terminal: string, id: unknown, escrita: boolean): { vinculo: VinculoDoOrquestrador; worker: WorkerDoApp } {
    if (typeof id !== 'string' || !ID_DE_WORKER.test(id)) throw new RecusaDeWorker('falta --id do worker')
    const worker = deps.worker(id)
    const vinculo = worker?.task ? deps.vinculoDoTerminal(terminal, worker.task) : null
    const permitido = vinculo && (vinculo.confirmada || (!escrita && vinculo.concluida))
    if (!worker || !vinculo || !permitido || worker.projetoId !== vinculo.projetoId) throw new RecusaDeWorker(`o worker ${id} não é de uma task sua`)
    return { vinculo, worker }
  }

  const leitura = (w: WorkerDoApp) => ({
    id: w.id,
    estado: w.encerrada ? 'encerrado' : w.estado,
    ultimaMensagem: w.ultimaMensagem,
    titulo: w.titulo,
    pasta: w.pasta,
    agente: w.agente,
    modelo: w.modelo,
    worktree: w.worktree ? { caminho: w.worktree.caminho, branch: w.worktree.branch } : null
  })

  async function abrir(terminal: string, m: MensagemDoCanal) {
    const vinculo = exigirOrquestrador(terminal, m.task, true)
    const task = vinculo.task
    const papel = texto(m.papel, 'papel', 200)
    if (!SEGURO_NA_LINHA_DE_COMANDO.test(papel)) throw new RecusaDeWorker('o papel não pode ter aspas, %, ^, &, |, <, >, ! nem quebras de linha')
    const agente = m.agente === undefined ? 'claude' : m.agente
    if (agente !== 'claude' && agente !== 'codex') throw new RecusaDeWorker('agente aceita claude ou codex')
    const { modelo, motivo } = modeloDoPedido(m, agente)
    if (m.worktree !== undefined && m.pasta !== undefined) throw new RecusaDeWorker('use --worktree ou --pasta, não os dois')

    const brief = resolve(vinculo.pasta, texto(m.brief, 'brief', 1_000))
    if (!dentro(brief, vinculo.projetoCaminho) && !dentro(brief, vinculo.pasta)) throw new RecusaDeWorker('o brief precisa estar dentro do projeto')
    if (!existsSync(brief) || !statSync(brief).isFile()) throw new RecusaDeWorker(`brief não encontrado: ${brief}`)
    if (!SEGURO_NA_LINHA_DE_COMANDO.test(brief)) throw new RecusaDeWorker('o caminho do brief não pode ter aspas, %, ^, &, |, <, > nem !')

    const chave = `${vinculo.projetoId}/${task}`
    const vivos = deps.workersDaTask(vinculo.projetoId, task).filter((w) => !w.encerrada).length + (abrindo.get(chave) ?? 0)
    if (vivos >= deps.limitePorTask) throw new RecusaDeWorker(`a task já tem ${vivos} workers abertos; o limite é ${deps.limitePorTask}`)
    abrindo.set(chave, (abrindo.get(chave) ?? 0) + 1)
    try {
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
        id = await deps.abrirTerminal({ agente, pasta, projetoId: vinculo.projetoId, task, orquestrador: terminal, titulo: papel, pedidoInicial, worktree, modelo })
      } catch (erro) {
        if (worktree) await deps.removerWorktree(worktree).catch(() => undefined)
        throw erro
      }
      try {
        deps.registrarEvento(vinculo.projetoCaminho, task, {
          tipo: 'worker-iniciado',
          ator: 'orquestrador',
          agente,
          resumo: papel,
          workerApp: id,
          ...(modelo ? { modelo } : {}),
          ...(motivo ? { motivoModelo: motivo } : {}),
          ...(worktree ? { worktree: worktree.caminho, branch: worktree.branch } : {})
        })
      } catch (erro) {
        // Sem o evento, o quadro não liga o worker à task: ele não fica aberto solto.
        await deps.encerrar(id).catch(() => undefined)
        throw new RecusaDeWorker(`não consegui registrar o worker na task: ${(erro as Error).message}`)
      }
      return { id, pasta, worktree: worktree ? { caminho: worktree.caminho, branch: worktree.branch } : null }
    } finally {
      const n = (abrindo.get(chave) ?? 1) - 1
      if (n > 0) abrindo.set(chave, n)
      else abrindo.delete(chave)
    }
  }

  async function esperar(terminal: string, m: MensagemDoCanal, sinal?: AbortSignal) {
    const { worker } = exigirWorker(terminal, m.id, false)
    const limite = Math.min(ESPERA_MAXIMA_S, Math.max(1, Number(m.limite ?? ESPERA_PADRAO_S) || ESPERA_PADRAO_S))
    const fim = Date.now() + limite * 1000
    esperados.set(worker.id, (esperados.get(worker.id) ?? 0) + 1)
    try {
      for (;;) {
        const atual = deps.worker(worker.id)
        if (!atual) throw new RecusaDeWorker(`o worker ${worker.id} sumiu do app`)
        if (atual.encerrada || atual.estado !== 'working') return { ...leitura(atual), esgotou: false }
        // Quem pediu desistiu (o Bash do agente estourou o tempo): o aviso de "worker parou" volta a valer (I6).
        if (sinal?.aborted) throw new RecusaDeWorker('a espera foi abandonada')
        if (Date.now() >= fim) return { ...leitura(atual), esgotou: true }
        await pausa(500)
      }
    } finally {
      const n = (esperados.get(worker.id) ?? 1) - 1
      if (n > 0) esperados.set(worker.id, n)
      else esperados.delete(worker.id)
    }
  }

  async function enviar(terminal: string, m: MensagemDoCanal) {
    const { worker } = exigirWorker(terminal, m.id, true)
    const mensagem = textoParaWorker(m.texto)
    if (worker.encerrada) throw new RecusaDeWorker(`o worker ${worker.id} está encerrado`)
    // Permissão é do Marcus (AT-T10): o orquestrador nunca escreve num worker com pedido aberto.
    if (worker.estado === 'waiting' || worker.estado === 'blocked') throw new RecusaDeWorker(`o worker ${worker.id} está esperando o Marcus; só ele responde`)
    if (worker.estado !== 'done') throw new RecusaDeWorker(`o worker ${worker.id} está trabalhando; espere ele parar`)
    if (await deps.telaComPedido(worker.id)) throw new RecusaDeWorker(`o worker ${worker.id} tem um pedido aberto na tela; só o Marcus responde`)
    await deps.digitar(worker.id, mensagem)
    return { enviado: true }
  }

  async function encerrar(terminal: string, m: MensagemDoCanal) {
    const { worker } = exigirWorker(terminal, m.id, false)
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
    async executar(terminal: string, m: MensagemDoCanal, sinal?: AbortSignal): Promise<unknown> {
      switch (m.comando) {
        case 'abrir':
          return abrir(terminal, m)
        case 'esperar':
          return esperar(terminal, m, sinal)
        case 'ler':
          return leitura(exigirWorker(terminal, m.id, false).worker)
        case 'enviar':
          return enviar(terminal, m)
        case 'encerrar':
          return encerrar(terminal, m)
        case 'listar': {
          const vinculo = exigirOrquestrador(terminal, m.task, false)
          return deps.workersDaTask(vinculo.projetoId, vinculo.task).map(leitura)
        }
        default:
          throw new RecusaDeWorker(`comando desconhecido: ${String(m.comando)}`)
      }
    },
    /** O orquestrador está esperando este worker? Então ele recebe o estado pelo `esperar`, sem aviso. */
    esperado: (id: string): boolean => (esperados.get(id) ?? 0) > 0,
    avisoDeWorkerParado: (id: string, task: string): string => `Worker ${id} da task ${task} parou. Rode "orq.mjs worker ler --id ${id}" e continue.`
  }
}

export type Workers = ReturnType<typeof criarWorkers>
