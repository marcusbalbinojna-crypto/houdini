// Comandos de worker que o orquestrador manda pelo canal (Decisão 19). O papel de quem pede vem do app (pela ficha),
// não do que o agente declara: só o orquestrador de uma task confirmada abre e controla os workers dela.
import { existsSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import {
  type Agente,
  CATALOGO_FIXO,
  type CatalogoDoAgente,
  LIMITE_DO_MOTIVO,
  MODELOS_DO_CLAUDE,
  NIVEIS_DE_EFFORT,
  conferirEscolha,
  ehAgente,
  ehModeloDoClaude,
  ehNivelDeEffort
} from '@shared/modelos'
import { recusaDoModoOpencode } from '@shared/modoOpencode'
import { OPCOES_DA_PROPOSTA, type PropostaDeTarefa, perguntaDaProposta, validarProposta } from '@shared/propostaDeTarefa'
import type { OpcoesDaValidacao } from '@shared/tarefas'
import type { EstadoSessao } from '@shared/protocolo'
import type { ConsumoNaConclusao } from '@shared/uso'
import { criarDecisao } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { WorktreeDoWorker } from '../terminais/catalogo'
import type { MensagemDoCanal } from './servidor'

export class RecusaDeWorker extends Error {}

export type VinculoDoOrquestrador = {
  projetoId: string
  projetoCaminho: string
  task: string
  /** Confirmada e já iniciada: só nela o orquestrador abre e escreve. */
  confirmada: boolean
  /** Task concluída ou cancelada: o orquestrador ainda lê, espera e encerra os workers dela, mas não abre nem escreve. */
  concluida: boolean
  /**
   * Pendente na fila da conversa (frente 5, M15): aceita, esperando a vez. Ler, esperar, listar e encerrar valem;
   * abrir, enviar e mover para ela, não, até `task iniciar`. Ausente vale falso.
   */
  pendente?: boolean
  /** Pasta onde o orquestrador roda. */
  pasta: string
  /**
   * A conversa da task está no Modo OpenCode (`opencode: true` no `C-xxxxxx.json`): só abre worker do OpenCode, num
   * modelo da tabela de `@shared/modoOpencode`. Ausente vale desligado.
   */
  opencode?: boolean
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
  /** Modelo pedido na abertura; nulo: o padrão do agente. */
  modelo: string | null
  /** Effort pedido na abertura; nulo: o padrão do agente (ou o nível embutido no id do modelo do agy). */
  effort: string | null
}

export type PedidoDeWorker = {
  agente: Agente
  pasta: string
  projetoId: string
  task: string
  orquestrador: string
  titulo: string
  pedidoInicial: string
  worktree: WorktreeDoWorker | null
  /** Um id do catálogo do agente (`@shared/modelos`), já validado; nulo abre no padrão. O motivo não vem aqui: só vai ao evento. */
  modelo: string | null
  /** Um nível do catálogo do agente, já validado; nulo abre no effort padrão. */
  effort: string | null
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
  /** Eventos gravados na task, do mais antigo ao mais novo. */
  eventosDaTask(projetoCaminho: string, task: string): Record<string, unknown>[]
  /** Troca a task do worker no catálogo, gravando já: o terminal e o processo seguem os mesmos. */
  mudarTask(id: string, task: string): void
  criarWorktree(pasta: string, task: string, nome: string): Promise<WorktreeDoWorker>
  removerWorktree(worktree: WorktreeDoWorker): Promise<void>
  limitePorTask: number
  pausa?: (ms: number) => Promise<void>
  /**
   * Modelos que o Codex, o agy ou o OpenCode instalados aceitam agora (lidos do agente, com a lista fixa de `@shared/modelos` se a
   * leitura falhar). Ausente: a lista fixa.
   */
  catalogoDe?: (agente: Exclude<Agente, 'claude'>) => Promise<CatalogoDoAgente>
  /**
   * Consumo da task agora, pelo mesmo retrato do tracker que o painel lê (U2, Decisão 6). Nulo: o tracker não tem
   * nada da task. Ausente: o app não ligou o tracker ao canal; o comando `consumo` recusa e a conclusão segue sem ele.
   */
  consumoDaTask?: (projetoId: string, task: string) => ConsumoNaConclusao | null
  /**
   * O orquestrador viu o worker parado (`ler` ou `esperar`): o aviso de "worker parou" dele, se ainda pendente, é
   * marcado entregue sem ser digitado (P-5 da revisão de tokens). Ausente: o aviso sai como sempre.
   */
  avisoLido?: (projetoCaminho: string, task: string, worker: string) => void
  /**
   * Grava a decisão `confirmar-tarefa` na task (T14). Ausente: o `criarDecisao` do registro. O teste troca por um falso.
   */
  gravarProposta?: (projetoCaminho: string, task: string, proposta: PropostaDeTarefa) => { id: string }
  /**
   * A conferência do computer use para a Tarefa proposta (U4), a mesma do formulário: o motivo da chave desabilitada e
   * a lista negada com os protegidos. Ausente ou nula: a proposta com `--computer-use` é recusada.
   */
  computerDaTarefa?: () => NonNullable<OpcoesDaValidacao['computer']> | null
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

export type EscolhaDoWorker = { modelo: string | null; effort: string | null; motivo: string | null }

/**
 * Modelo, effort e motivo pedidos para o worker (Decisão 38, revista na v1.1), conferidos antes de qualquer efeito
 * (worktree, terminal, evento). Comparação com `!== undefined`: `--modelo ""` e `--effort ""` são recusados, não
 * viram o padrão. Claude: as listas fixas. Codex, agy e OpenCode: o catálogo do agente (`catalogo`), lido na hora.
 */
export function escolhaDoPedido(m: MensagemDoCanal, agente: Agente, catalogo: CatalogoDoAgente = CATALOGO_FIXO[agente]): EscolhaDoWorker {
  const pediu = { modelo: m.modelo !== undefined, effort: m.effort !== undefined, motivo: m.motivoModelo !== undefined }
  if (pediu.motivo && !pediu.modelo && !pediu.effort) throw new RecusaDeWorker('--motivo-modelo vai junto de --modelo ou de --effort')
  let modelo: string | null = null
  let effort: string | null = null
  if (agente === 'claude') {
    if (pediu.modelo && !ehModeloDoClaude(m.modelo)) throw new RecusaDeWorker(`--modelo aceita ${Object.keys(MODELOS_DO_CLAUDE).join(', ')}`)
    if (pediu.effort && !ehNivelDeEffort(m.effort)) throw new RecusaDeWorker(`--effort aceita ${NIVEIS_DE_EFFORT.join(', ')}`)
    modelo = pediu.modelo ? (m.modelo as string) : null
    effort = pediu.effort ? (m.effort as string) : null
  } else {
    // Texto vazio ou que não é texto vira um id que não está no catálogo: recusado com a lista.
    const comoTexto = (v: unknown): string => (typeof v === 'string' ? v : String(v))
    const conferida = conferirEscolha(catalogo, pediu.modelo ? comoTexto(m.modelo) : null, pediu.effort ? comoTexto(m.effort) : null)
    if ('recusa' in conferida) throw new RecusaDeWorker(conferida.recusa)
    ;({ modelo, effort } = conferida)
  }
  if (!pediu.motivo) return { modelo, effort, motivo: null }
  const motivo = typeof m.motivoModelo === 'string' ? m.motivoModelo.trim() : ''
  // eslint-disable-next-line no-control-regex
  if (!motivo || motivo.length > LIMITE_DO_MOTIVO || /[\x00-\x1f\x7f-\x9f]/.test(motivo)) {
    throw new RecusaDeWorker(`o motivo da escolha vai numa linha só, com até ${LIMITE_DO_MOTIVO} caracteres`)
  }
  return { modelo, effort, motivo }
}

/** A decisão `confirmar-tarefa`: o cartão "Confirmar a Tarefa" que só o clique do Marcus transforma em Tarefa. */
const gravarPropostaNoRegistro = (projetoCaminho: string, task: string, proposta: PropostaDeTarefa): { id: string } =>
  criarDecisao(projetoCaminho, task, {
    tipo: 'confirmar-tarefa',
    categoria: 'escopo',
    pergunta: perguntaDaProposta(proposta.nome),
    opcoes: [...OPCOES_DA_PROPOSTA],
    origem: 'orquestrador',
    tarefa: proposta
  }) as { id: string }

/**
 * Os apps de `--app` como o `orq.mjs` manda: `executavel` ou `executavel=Nome`. Sem o nome, vale o executável.
 * Qualquer outra forma volta como está, para a validação da Tarefa recusar.
 */
function appsDoPedido(valor: unknown): unknown {
  if (valor === undefined) return []
  if (!Array.isArray(valor)) return valor
  return valor.map((a) => {
    if (typeof a !== 'string') return a
    const [executavel, ...nome] = a.split('=')
    const exe = executavel.trim()
    if (!exe) return null
    return { executavel: exe, nome: nome.join('=').trim() || exe }
  })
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

  /** Abrir, escrever ou mover para uma task que ainda espera a vez na fila (AT-F10): o orquestrador inicia antes. */
  const recusaDePendente = (task: string): RecusaDeWorker =>
    new RecusaDeWorker(`a task ${task} está pendente na fila; inicie-a antes (orq.mjs task iniciar --task ${task})`)

  /** Ler, esperar, listar e encerrar valem em task confirmada, pendente, concluída ou cancelada. */
  const podeLer = (v: VinculoDoOrquestrador): boolean => v.confirmada || v.concluida || v.pendente === true

  /**
   * Uma conversa pode cuidar de mais de uma task: o papel é conferido para a task pedida. `escrita`: abrir ou
   * escrever, só com a task confirmada e iniciada; ler, esperar, listar e encerrar valem também pendente ou concluída.
   */
  function exigirOrquestrador(terminal: string, task: unknown, escrita: boolean): VinculoDoOrquestrador {
    if (typeof task !== 'string' || !TASK.test(task)) throw new RecusaDeWorker('falta --task')
    const vinculo = deps.vinculoDoTerminal(terminal, task)
    if (vinculo && escrita && vinculo.pendente) throw recusaDePendente(task)
    if (!vinculo || !(escrita ? vinculo.confirmada : podeLer(vinculo))) {
      throw new RecusaDeWorker('só o orquestrador de uma task confirmada abre e controla os workers dela')
    }
    return vinculo
  }

  function exigirWorker(terminal: string, id: unknown, escrita: boolean): { vinculo: VinculoDoOrquestrador; worker: WorkerDoApp } {
    if (typeof id !== 'string' || !ID_DE_WORKER.test(id)) throw new RecusaDeWorker('falta --id do worker')
    const worker = deps.worker(id)
    const vinculo = worker?.task ? deps.vinculoDoTerminal(terminal, worker.task) : null
    if (worker && vinculo && escrita && vinculo.pendente && worker.projetoId === vinculo.projetoId) throw recusaDePendente(vinculo.task)
    const permitido = vinculo && (escrita ? vinculo.confirmada : podeLer(vinculo))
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
    effort: w.effort,
    worktree: w.worktree ? { caminho: w.worktree.caminho, branch: w.worktree.branch } : null
  })

  async function abrir(terminal: string, m: MensagemDoCanal) {
    const vinculo = exigirOrquestrador(terminal, m.task, true)
    const task = vinculo.task
    const papel = texto(m.papel, 'papel', 200)
    if (!SEGURO_NA_LINHA_DE_COMANDO.test(papel)) throw new RecusaDeWorker('o papel não pode ter aspas, %, ^, &, |, <, >, ! nem quebras de linha')
    const agente = m.agente === undefined ? 'claude' : m.agente
    if (!ehAgente(agente)) throw new RecusaDeWorker('agente aceita claude, codex, agy ou opencode')
    // Modo OpenCode: outro agente, ou modelo fora da tabela, é recusado antes de ler o catálogo (nada de efeito
    // ainda), com a lista dos aceitos. O catálogo ainda confere se a conta tem o modelo; o effort ele já recusa.
    if (vinculo.opencode) {
      const recusa = recusaDoModoOpencode(agente, typeof m.modelo === 'string' ? m.modelo : null)
      if (recusa) throw new RecusaDeWorker(recusa)
    }
    const catalogo = agente === 'claude' ? CATALOGO_FIXO.claude : deps.catalogoDe ? await deps.catalogoDe(agente) : CATALOGO_FIXO[agente]
    const { modelo, effort, motivo } = escolhaDoPedido(m, agente, catalogo)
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
        id = await deps.abrirTerminal({ agente, pasta, projetoId: vinculo.projetoId, task, orquestrador: terminal, titulo: papel, pedidoInicial, worktree, modelo, effort })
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
          ...(effort ? { effort } : {}),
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

  /**
   * O orquestrador acabou de ver o worker parado ou encerrado: o aviso de parada dele, ainda guardado, repetiria o que
   * ele já sabe e abriria outro turno (P-5). Falha aqui não muda a resposta: o aviso só sai como antes.
   */
  function avisoJaLido(vinculo: VinculoDoOrquestrador, w: WorkerDoApp): void {
    if (!deps.avisoLido || !w.task || !(w.encerrada || w.estado === 'done')) return
    try {
      deps.avisoLido(vinculo.projetoCaminho, w.task, w.id)
    } catch {
      // o aviso continua pendente e sai no próximo ciclo
    }
  }

  async function esperar(terminal: string, m: MensagemDoCanal, sinal?: AbortSignal) {
    const { vinculo, worker } = exigirWorker(terminal, m.id, false)
    const limite = Math.min(ESPERA_MAXIMA_S, Math.max(1, Number(m.limite ?? ESPERA_PADRAO_S) || ESPERA_PADRAO_S))
    // Pelo canal do serviço (onda 2, Decisão 99), o pedido traz quando chegou: reentregue depois de um reinício do app,
    // o prazo conta dali e a resposta sai no limite original. Hora no futuro não alonga a espera.
    const recebidoEm = typeof m.recebidoEm === 'number' && Number.isFinite(m.recebidoEm) ? Math.min(m.recebidoEm, Date.now()) : Date.now()
    const fim = recebidoEm + limite * 1000
    esperados.set(worker.id, (esperados.get(worker.id) ?? 0) + 1)
    try {
      for (;;) {
        const atual = deps.worker(worker.id)
        if (!atual) throw new RecusaDeWorker(`o worker ${worker.id} sumiu do app`)
        if (atual.encerrada || atual.estado !== 'working') {
          avisoJaLido(vinculo, atual)
          return { ...leitura(atual), esgotou: false }
        }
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

  /** Como o worker entrou na task de origem (aberto nela ou movido para ela): de lá vem o motivo do modelo. */
  function entradaNaTask(vinculo: VinculoDoOrquestrador, id: string): Record<string, string> {
    let entrada: Record<string, unknown> = {}
    try {
      for (const e of deps.eventosDaTask(vinculo.projetoCaminho, vinculo.task)) {
        if (e.workerApp === id && (e.tipo === 'worker-iniciado' || (e.tipo === 'worker-movido' && typeof e.de === 'string'))) entrada = e
      }
    } catch {
      // sem os eventos, o worker segue sem o motivo; o resto vem do catálogo
    }
    return Object.fromEntries(Object.entries(entrada).filter((par): par is [string, string] => typeof par[1] === 'string' && par[1] !== ''))
  }

  /**
   * Passa o worker para outra task do mesmo orquestrador (uma task dividida em duas). Muda só a task: o terminal, o
   * processo, o modelo, o effort, o papel e a worktree seguem os mesmos. O registro ganha `worker-movido` nas duas
   * tasks, e o quadro mostra o worker só na de destino.
   */
  function mover(terminal: string, m: MensagemDoCanal) {
    if (typeof m.worker !== 'string' || !ID_DE_WORKER.test(m.worker)) throw new RecusaDeWorker('falta --worker')
    if (typeof m.de !== 'string' || !TASK.test(m.de)) throw new RecusaDeWorker('falta --de')
    if (typeof m.para !== 'string' || !TASK.test(m.para)) throw new RecusaDeWorker('falta --para')
    if (m.de === m.para) throw new RecusaDeWorker('--de e --para são a mesma task')
    const origem = exigirOrquestrador(terminal, m.de, true)
    const worker = deps.worker(m.worker)
    if (!worker || worker.task !== origem.task || worker.projetoId !== origem.projetoId) {
      throw new RecusaDeWorker(`o worker ${m.worker} não está na task ${origem.task}`)
    }
    const destino = deps.vinculoDoTerminal(terminal, m.para)
    if (destino && destino.pendente && destino.projetoId === origem.projetoId) throw recusaDePendente(m.para)
    if (!destino || !destino.confirmada || destino.projetoId !== origem.projetoId) {
      throw new RecusaDeWorker(`a task ${m.para} não existe neste projeto, não está confirmada ou não é sua`)
    }
    if (!worker.encerrada) {
      const chave = `${destino.projetoId}/${destino.task}`
      const vivos = deps.workersDaTask(destino.projetoId, destino.task).filter((w) => !w.encerrada).length + (abrindo.get(chave) ?? 0)
      if (vivos >= deps.limitePorTask) throw new RecusaDeWorker(`a task ${destino.task} já tem ${vivos} workers abertos; o limite é ${deps.limitePorTask}`)
    }

    const entrada = entradaNaTask(origem, worker.id)
    const papel = entrada.papel || entrada.resumo || worker.titulo
    deps.mudarTask(worker.id, destino.task)
    try {
      deps.registrarEvento(destino.projetoCaminho, destino.task, {
        tipo: 'worker-movido',
        ator: 'orquestrador',
        workerApp: worker.id,
        de: origem.task,
        resumo: `veio da task ${origem.task}: ${papel}`,
        papel,
        agente: worker.agente,
        ...(worker.modelo ? { modelo: worker.modelo } : {}),
        ...(worker.effort ? { effort: worker.effort } : {}),
        ...(entrada.motivoModelo ? { motivoModelo: entrada.motivoModelo } : {}),
        ...(worker.worktree ? { worktree: worker.worktree.caminho, branch: worker.worktree.branch } : {})
      })
    } catch (erro) {
      // Sem o evento na de destino, o quadro não liga o worker a ela: volta tudo como estava.
      deps.mudarTask(worker.id, origem.task)
      throw new RecusaDeWorker(`não consegui registrar o worker na task ${destino.task}: ${(erro as Error).message}`)
    }
    let aviso: string | null = null
    try {
      deps.registrarEvento(origem.projetoCaminho, origem.task, {
        tipo: 'worker-movido',
        ator: 'orquestrador',
        workerApp: worker.id,
        para: destino.task,
        resumo: `passou para a task ${destino.task}: ${papel}`
      })
    } catch (erro) {
      // O worker já está na de destino; sem a saída gravada, o quadro mostra ele também na de origem.
      aviso = `o worker passou para ${destino.task}, mas não consegui gravar a saída em ${origem.task}: ${(erro as Error).message}`
    }
    return { movido: true, id: worker.id, de: origem.task, para: destino.task, aviso }
  }

  /**
   * `orq.mjs tarefa propor` (T14, D-009): o orquestrador de uma task confirmada e iniciada propõe uma Tarefa. Nada é
   * criado aqui: a proposta, conferida como o formulário confere, vira a decisão `confirmar-tarefa` da task, e só o
   * "Confirmar a Tarefa" do Marcus no cartão cria a programada. Os workers não propõem (o vínculo é do orquestrador).
   */
  function proporTarefa(terminal: string, m: MensagemDoCanal) {
    const vinculo = exigirOrquestrador(terminal, m.task, true)
    const computerUse = m.computerUse === undefined ? false : m.computerUse
    const computer = deps.computerDaTarefa?.() ?? null
    const v = validarProposta({ nome: m.nome, pedido: m.pedido, horario: m.horario, computerUse, apps: appsDoPedido(m.apps) }, vinculo.projetoId, computer ? { computer } : {})
    if (!v.ok) throw new RecusaDeWorker(`proposta de Tarefa recusada: ${v.motivo}`)
    const gravar = deps.gravarProposta ?? gravarPropostaNoRegistro
    let decisao: { id: string }
    try {
      decisao = gravar(vinculo.projetoCaminho, vinculo.task, v.proposta)
    } catch (erro) {
      throw new RecusaDeWorker(`não consegui gravar a proposta na task: ${(erro as Error).message}`)
    }
    return {
      decisao: decisao.id,
      tarefa: v.proposta,
      situacao: `cartão "Confirmar a Tarefa" aberto para o Marcus; nada foi criado. A resposta chega como a de uma decisão (${decisao.id})`
    }
  }

  return {
    async executar(terminal: string, m: MensagemDoCanal, sinal?: AbortSignal): Promise<unknown> {
      switch (m.comando) {
        case 'abrir':
          return abrir(terminal, m)
        case 'esperar':
          return esperar(terminal, m, sinal)
        case 'ler': {
          const { vinculo, worker } = exigirWorker(terminal, m.id, false)
          avisoJaLido(vinculo, worker)
          return leitura(worker)
        }
        case 'enviar':
          return enviar(terminal, m)
        case 'encerrar':
          return encerrar(terminal, m)
        case 'mover':
          return mover(terminal, m)
        case 'listar': {
          const vinculo = exigirOrquestrador(terminal, m.task, false)
          return deps.workersDaTask(vinculo.projetoId, vinculo.task).map(leitura)
        }
        // Leitura para o `task concluir` gravar o custo da task (U2): só o orquestrador dela pergunta.
        case 'consumo': {
          const vinculo = exigirOrquestrador(terminal, m.task, false)
          if (!deps.consumoDaTask) throw new RecusaDeWorker('o app não tem o tracker de uso ligado ao canal')
          return deps.consumoDaTask(vinculo.projetoId, vinculo.task)
        }
        case 'tarefa-propor':
          return proporTarefa(terminal, m)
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

/** Motivo dentro de uma linha fixa: sem quebra de linha nem tecla de controle, e curto. */
const motivoNaLinha = (motivo: string): string =>
  // eslint-disable-next-line no-control-regex
  motivo.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)

/** D-004: o worker trabalhava quando o app saiu; ao reabrir, o app o retomou parado e o orquestrador decide. */
export const avisoDeWorkerInterrompido = (id: string, task: string): string =>
  `Worker ${id} da task ${task} foi interrompido pelo reinício do app e retomado parado. Leia com "orq.mjs worker ler --id ${id}" e decida: continuar (worker enviar), trocar ou encerrar.`

/** O worker estava aberto quando o app saiu e não voltou ao reabrir (Codex, pasta removida, falha ao retomar). */
export const avisoDeWorkerNaoRetomado = (id: string, task: string, motivo: string): string =>
  `Worker ${id} da task ${task} estava aberto quando o app reiniciou e não foi retomado: ${motivoNaLinha(motivo)}. Leia com "orq.mjs worker ler --id ${id}" e decida: abrir outro ou seguir sem ele.`
