// Sessões que o app roda nos próprios terminais (Decisões 13 a 22): abre o agente, recebe os ganchos pelo canal,
// calcula o estado, transmite a tela à janela, atende os comandos de worker e entrega os avisos fixos.
// O motor junta estas sessões às do Orca e cuida do retrato.
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pastaOrq, registrarConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { type EventoDeGancho, efeitoDoGancho } from '@shared/estadoPorGancho'
import { menuAberto } from '@shared/menu'
import type { EstadoSessao, Projeto, Sessao } from '@shared/protocolo'
import { criarCanal } from '../canal/servidor'
import { RecusaDeWorker, type VinculoDoOrquestrador, type WorkerDoApp, criarWorkers } from '../canal/workers'
import { criarWorktree, removerWorktree } from '../canal/worktrees'
import { pedidoDeAbertura } from '../orca/envio'
import { type Catalogo, type PapelNoApp, type RegistroDeSessao, type WorktreeDoWorker } from './catalogo'
import { type Gerente, type Spawn, criarGerente, localizarAgente } from './gerente'

export class RecusaDoApp extends Error {}

/** Sem gancho nenhum até aqui depois de abrir, o estado passa a ser lido da tela. */
const ESPERA_DO_PRIMEIRO_GANCHO_MS = 20_000
const AGRUPAMENTO_DA_TELA_MS = 12
const COLUNAS = 120
const LINHAS = 32

export type DepsDasSessoesDoApp = {
  spawn: Spawn
  catalogo: Catalogo
  /** Arquivo do --settings com os ganchos. Nulo: sem node para rodar o gancho; o estado vem da tela. */
  settings: string | null
  /** Dados da tela, só da sessão anexada à janela. */
  emitirDados(sessao: string, dados: string): void
  /** Algo mudou nas sessões do app: o motor refaz o retrato. */
  aoMudar(): void
  projeto(id: string): Projeto | undefined
  /** Vínculo do terminal como orquestrador da task, pelo retrato atual do motor. */
  vinculoDoTerminal(terminal: string, task: string): VinculoDoOrquestrador | null
  registrarEvento(projetoCaminho: string, task: string, evento: Record<string, string>): void
  argumentosExtras(): string[]
  limiteDeWorkers(): number
  canal?: string
  agora?: () => number
  log?: (mensagem: string) => void
}

type Vivo = { estado: EstadoSessao; desde: number; ganchos: boolean; abertoEm: number; ultimaSaida: number; semPedidoDesde: number | null }

/** Sessão "esperando você" cuja tela não mostra pedido há este tempo volta a "parada". */
const SEM_PEDIDO_NA_TELA_MS = 2_000

const novoId = (): string => `T-${randomBytes(4).toString('hex')}`

export async function criarSessoesDoApp(deps: DepsDasSessoesDoApp) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const catalogo = deps.catalogo
  const vivos = new Map<string, Vivo>()
  /** Avisos fixos esperando o terminal parar: decisão respondida, worker parado. */
  const filaDeAvisos = new Map<string, string[]>()
  const fichas = new Map<string, string>()
  let anexado: string | null = null
  let buffer = ''
  let envio: ReturnType<typeof setTimeout> | null = null

  const canal = criarCanal(
    {
      aoGancho: (terminal, evento) => aplicarGancho(terminal, evento as EventoDeGancho),
      aoComando: (terminal, mensagem) => workers.executar(terminal, mensagem),
      log
    },
    deps.canal
  )
  await canal.iniciar()

  const gerente: Gerente = criarGerente({
    spawn: deps.spawn,
    aoProduzir(id, dados) {
      const vivo = vivos.get(id)
      if (vivo) vivo.ultimaSaida = agora()
      if (id !== anexado) return
      buffer += dados
      envio ??= setTimeout(() => {
        envio = null
        const pedaco = buffer
        buffer = ''
        if (anexado === id && pedaco) deps.emitirDados(id, pedaco)
      }, AGRUPAMENTO_DA_TELA_MS)
    },
    aoEncerrar(id, codigo) {
      vivos.delete(id)
      filaDeAvisos.delete(id)
      canal.esquecer(id)
      catalogo.mudar(id, { encerradaEm: new Date(agora()).toISOString(), codigoSaida: codigo, estado: 'done' }, true)
      deps.aoMudar()
    }
  })

  // ---- ganchos ----

  function aplicarGancho(id: string, evento: EventoDeGancho): void {
    const vivo = vivos.get(id)
    const registro = catalogo.obter(id)
    if (!vivo || !registro) return
    vivo.ganchos = true
    const antes = vivo.estado
    const efeito = efeitoDoGancho(evento, antes)
    const mudanca: Partial<RegistroDeSessao> = {}
    if (efeito.claudeSessionId && efeito.claudeSessionId !== registro.claudeSessionId) mudanca.claudeSessionId = efeito.claudeSessionId
    if (efeito.transcricao && efeito.transcricao !== registro.transcricao) mudanca.transcricao = efeito.transcricao
    if (efeito.ultimaMensagem !== null) mudanca.ultimaMensagem = efeito.ultimaMensagem
    if (efeito.estado && efeito.estado !== antes) {
      vivo.estado = efeito.estado
      vivo.desde = agora()
      mudanca.estado = efeito.estado
    }
    if (Object.keys(mudanca).length) catalogo.mudar(id, mudanca, Boolean(mudanca.claudeSessionId))
    if (efeito.limpou) log(`terminal ${id}: /clear abriu outra sessão do Claude Code; o vínculo com a task caiu`)
    if (antes === 'working' && vivo.estado === 'done' && registro.papel === 'worker') aoWorkerParar(id)
    deps.aoMudar()
  }

  function aoWorkerParar(id: string): void {
    const r = catalogo.obter(id)
    if (!r?.task || !r.orquestrador || workers.esperado(id)) return
    const projeto = deps.projeto(r.projetoId)
    if (projeto) {
      try {
        deps.registrarEvento(projeto.caminho, r.task, { tipo: 'worker-terminou', ator: 'app', workerApp: id, resumo: r.titulo })
      } catch (erro) {
        log(`worker-terminou de ${id}: ${(erro as Error).message}`)
      }
    }
    enfileirar(r.orquestrador, workers.avisoDeWorkerParado(id, r.task))
  }

  /** Sem ganchos (Codex, ou ganchos que não chegaram): estado lido da tela. Devolve true se algo mudou. */
  async function atualizarAproximados(): Promise<boolean> {
    let mudou = false
    const tempo = agora()
    for (const [id, vivo] of vivos) {
      // Recusar uma permissão com Esc interrompe o turno sem gancho nenhum (visto no aceite): sem a reserva da
      // tela, a sessão ficaria "esperando você" para sempre. Pedido que sumiu da tela há 2 s volta a "parada".
      if (vivo.ganchos && vivo.estado === 'waiting') {
        const comPedido = menuAberto((await gerente.espelho(id)?.linhas()) ?? [])
        if (comPedido) vivo.semPedidoDesde = null
        else if (vivo.semPedidoDesde === null) vivo.semPedidoDesde = tempo
        else if (tempo - vivo.semPedidoDesde > SEM_PEDIDO_NA_TELA_MS) {
          vivo.estado = 'done'
          vivo.desde = tempo
          vivo.semPedidoDesde = null
          catalogo.mudar(id, { estado: 'done' })
          mudou = true
        }
        continue
      }
      if (vivo.ganchos || tempo - vivo.abertoEm < ESPERA_DO_PRIMEIRO_GANCHO_MS) continue
      const linhas = (await gerente.espelho(id)?.linhas()) ?? []
      const estado: EstadoSessao = menuAberto(linhas) ? 'waiting' : tempo - vivo.ultimaSaida < 2_000 ? 'working' : 'done'
      if (estado !== vivo.estado) {
        vivo.estado = estado
        vivo.desde = tempo
        catalogo.mudar(id, { estado })
        mudou = true
      }
    }
    return mudou
  }

  // ---- abrir terminais ----

  function argumentosDoClaude(sessao: { nova?: string; retomar?: string }, pedido: string | null): string[] {
    const args = sessao.retomar ? ['--resume', sessao.retomar] : ['--session-id', sessao.nova as string]
    if (deps.settings) args.push('--settings', deps.settings)
    args.push(...deps.argumentosExtras())
    if (pedido) args.push(pedido)
    return args
  }

  /** comPedido: o agente abre já com um pedido (trabalhando); sem ele, numa retomada, abre parado esperando o Marcus. */
  function iniciarProcesso(registro: RegistroDeSessao, argumentos: string[], comPedido: boolean): void {
    const comando = localizarAgente(registro.agente)
    if (!comando) throw new RecusaDoApp(`não achei o ${registro.agente} (procurei em ~/.local/bin e no PATH)`)
    const ficha = canal.novaFicha(registro.id)
    fichas.set(registro.id, ficha)
    try {
      gerente.abrir({
        id: registro.id,
        comando,
        argumentos,
        pasta: registro.pasta,
        cols: COLUNAS,
        rows: LINHAS,
        variaveis: { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: registro.id, ORQ_APP_FICHA: ficha }
      })
    } catch (erro) {
      canal.esquecer(registro.id)
      throw erro
    }
    const tempo = agora()
    const estado: EstadoSessao = comPedido ? 'working' : 'done'
    vivos.set(registro.id, { estado, desde: tempo, ganchos: false, abertoEm: tempo, ultimaSaida: tempo, semPedidoDesde: null })
    catalogo.mudar(registro.id, { encerradaEm: null, codigoSaida: null, estado }, true)
    deps.aoMudar()
  }

  type NovoTerminal = {
    agente: 'claude' | 'codex'
    papel: PapelNoApp
    projeto: Projeto
    pasta: string
    titulo: string
    task: string | null
    conversa: string | null
    orquestrador: string | null
    worktree: WorktreeDoWorker | null
    pedido: string
  }

  function abrirNovo(novo: NovoTerminal): RegistroDeSessao {
    const id = novoId()
    const claudeSessionId = novo.agente === 'claude' ? randomUUID() : null
    const registro = catalogo.criar({
      id,
      agente: novo.agente,
      papel: novo.papel,
      projetoId: novo.projeto.id,
      projeto: novo.projeto.nome,
      pasta: novo.pasta,
      claudeSessionId,
      titulo: novo.titulo,
      task: novo.task,
      conversa: novo.conversa,
      orquestrador: novo.orquestrador,
      worktree: novo.worktree
    })
    const argumentos = novo.agente === 'claude' ? argumentosDoClaude({ nova: claudeSessionId as string }, novo.pedido) : [novo.pedido]
    iniciarProcesso(registro, argumentos, true)
    return registro
  }

  // ---- workers ----

  const paraWorker = (r: RegistroDeSessao): WorkerDoApp => {
    const vivo = vivos.get(r.id)
    return {
      id: r.id,
      task: r.task,
      projetoId: r.projetoId,
      orquestrador: r.orquestrador,
      estado: vivo?.estado ?? 'done',
      encerrada: !vivo,
      ultimaMensagem: r.ultimaMensagem,
      titulo: r.titulo,
      pasta: r.pasta,
      agente: r.agente,
      worktree: r.worktree
    }
  }

  const workers = criarWorkers({
    vinculoDoTerminal: (terminal, task) => deps.vinculoDoTerminal(terminal, task),
    async abrirTerminal(p) {
      const projeto = deps.projeto(p.projetoId)
      if (!projeto) throw new RecusaDeWorker('projeto desconhecido')
      return abrirNovo({ agente: p.agente, papel: 'worker', projeto, pasta: p.pasta, titulo: p.titulo, task: p.task, conversa: null, orquestrador: p.orquestrador, worktree: p.worktree, pedido: p.pedidoInicial }).id
    },
    worker: (id) => {
      const r = catalogo.obter(id)
      return r && r.papel === 'worker' ? paraWorker(r) : null
    },
    workersDaTask: (projetoId, task) => catalogo.lista().filter((r) => r.papel === 'worker' && r.projetoId === projetoId && r.task === task).map(paraWorker),
    digitar: (id, texto) => digitar(id, texto),
    telaComPedido: async (id) => menuAberto((await gerente.espelho(id)?.linhas()) ?? []),
    async encerrar(id) {
      gerente.encerrar(id)
      for (let i = 0; i < 50 && gerente.vivo(id); i += 1) await new Promise((r) => setTimeout(r, 100))
    },
    registrarEvento: deps.registrarEvento,
    criarWorktree,
    removerWorktree,
    limitePorTask: deps.limiteDeWorkers()
  })

  // ---- escrever ----

  /** Digita uma linha e Enter, como o Marcus faria. O Enter vai separado: colado junto, vira parte do texto. */
  async function digitar(id: string, texto: string): Promise<void> {
    gerente.escrever(id, texto)
    await new Promise((r) => setTimeout(r, 300))
    gerente.escrever(id, '\r')
  }

  /**
   * Aviso fixo: só com o terminal parado e sem pedido aberto na tela (a mesma regra das sessões do Orca).
   * Lança quando não pode; quem chama decide se fica na fila.
   */
  async function digitarAviso(id: string, texto: string): Promise<void> {
    const vivo = vivos.get(id)
    if (!vivo) throw new RecusaDoApp('o terminal do orquestrador não está aberto')
    if (vivo.estado !== 'done') throw new RecusaDoApp('o orquestrador não está parado; o aviso sai quando ele parar')
    if (menuAberto((await gerente.espelho(id)?.linhas()) ?? [])) throw new RecusaDoApp('a tela do orquestrador mostra um pedido aberto')
    await digitar(id, texto)
  }

  function enfileirar(id: string, texto: string): void {
    filaDeAvisos.set(id, [...(filaDeAvisos.get(id) ?? []), texto])
  }

  async function entregarAvisosPendentes(): Promise<void> {
    for (const [id, fila] of [...filaDeAvisos]) {
      if (!fila.length) continue
      try {
        await digitarAviso(id, fila[0])
        filaDeAvisos.set(id, fila.slice(1))
      } catch {
        // continua na fila até o terminal parar
      }
    }
  }

  // ---- sessões para o retrato ----

  function paraSessao(r: RegistroDeSessao): Sessao {
    const vivo = vivos.get(r.id)
    const estado: EstadoSessao = vivo?.estado ?? 'done'
    return {
      id: r.id,
      origem: 'app',
      encerrada: !vivo,
      claudeSessionId: r.claudeSessionId,
      estadoAproximado: Boolean(vivo && !vivo.ganchos && agora() - vivo.abertoEm >= ESPERA_DO_PRIMEIRO_GANCHO_MS),
      agente: r.agente,
      tipo: 'terminal',
      estado,
      projetoId: r.projetoId,
      projeto: r.projeto,
      workspace: r.worktree ? r.worktree.branch : basename(r.pasta),
      worktreeId: `${r.projetoId}::${r.pasta}`,
      painel: null,
      titulo: r.titulo,
      ultimaMensagem: r.ultimaMensagem,
      atualizadaEm: Date.parse(r.atualizadaEm) || 0,
      desde: vivo?.desde ?? (Date.parse(r.encerradaEm ?? r.atualizadaEm) || 0),
      terminal: null,
      aceitaEscrita: false,
      adormecida: false,
      fechada: false,
      vinculo: null,
      marca: null,
      pedido: null
    }
  }

  function exigirRegistro(id: string): RegistroDeSessao {
    const r = catalogo.obter(id)
    if (!r) throw new RecusaDoApp('esta sessão não é do app')
    return r
  }

  return {
    canal: canal.caminho,
    sessoes: (): Sessao[] => catalogo.lista().map(paraSessao),
    vivo: (id: string): boolean => gerente.vivo(id),
    trabalhando: (): number => [...vivos.values()].filter((v) => v.estado === 'working').length,
    atualizarAproximados,
    entregarAvisosPendentes,
    digitarAviso,
    enfileirarAviso: enfileirar,

    /** Nova conversa no app (M2): o pedido vai para o arquivo da conversa; o orquestrador abre com a skill orq. */
    novaConversa(projeto: Projeto, pedido: string): { conversa: string; sessao: string } {
      const texto = String(pedido ?? '').trim()
      if (!texto) throw new RecusaDoApp('escreva o pedido antes de iniciar a conversa')
      const conversa = `C-${randomBytes(3).toString('hex')}`
      const pasta = join(pastaOrq(projeto.caminho), 'conversas')
      mkdirSync(pasta, { recursive: true })
      writeFileSync(join(pasta, `${conversa}.md`), `# Pedido do Marcus\n\n${texto}\n`, 'utf8')
      const id = novoId()
      const claudeSessionId = randomUUID()
      registrarConversa(projeto.caminho, conversa, { agente: 'claude', origem: 'app', sessionId: null, claudeSessionId, terminalApp: id })
      const registro = catalogo.criar({
        id,
        agente: 'claude',
        papel: 'orquestrador',
        projetoId: projeto.id,
        projeto: projeto.nome,
        pasta: projeto.caminho,
        claudeSessionId,
        titulo: `Conversa ${conversa} · ${texto.split(/\r?\n/)[0].slice(0, 60)}`,
        task: null,
        conversa,
        orquestrador: null,
        worktree: null
      })
      iniciarProcesso(registro, argumentosDoClaude({ nova: claudeSessionId }, pedidoDeAbertura(conversa, projeto)), true)
      return { conversa, sessao: id }
    },

    /** Sessão encerrada: novo processo no mesmo terminal do app, retomando a sessão do Claude Code (M5). */
    retomar(id: string): void {
      const r = exigirRegistro(id)
      if (gerente.vivo(id)) throw new RecusaDoApp('esta sessão já está aberta')
      if (r.agente !== 'claude' || !r.claudeSessionId) throw new RecusaDoApp('só sessões do Claude Code podem ser retomadas')
      iniciarProcesso(r, argumentosDoClaude({ retomar: r.claudeSessionId }, null), false)
    },

    /**
     * A conversa de uma task não está em terminal vivo (o app saiu, ou um /clear trocou a sessão): retoma a sessão
     * do Claude Code dela. Usa o terminal que a tinha, se estiver livre; senão, um terminal novo.
     */
    retomarConversa(projeto: Projeto, conversa: string, claudeSessionId: string): string {
      const dono = catalogo.lista().find((r) => r.conversa === conversa && r.projetoId === projeto.id && (r.claudeSessionId === claudeSessionId || r.sessoesAnteriores.includes(claudeSessionId)))
      if (dono && !gerente.vivo(dono.id)) {
        catalogo.mudar(dono.id, { claudeSessionId }, true)
        iniciarProcesso(catalogo.obter(dono.id) as RegistroDeSessao, argumentosDoClaude({ retomar: claudeSessionId }, null), false)
        return dono.id
      }
      const id = novoId()
      const registro = catalogo.criar({
        id,
        agente: 'claude',
        papel: 'orquestrador',
        projetoId: projeto.id,
        projeto: projeto.nome,
        pasta: dono?.pasta ?? projeto.caminho,
        claudeSessionId,
        titulo: dono?.titulo ?? `Conversa ${conversa}`,
        task: null,
        conversa,
        orquestrador: null,
        worktree: null
      })
      iniciarProcesso(registro, argumentosDoClaude({ retomar: claudeSessionId }, null), false)
      return id
    },

    // ---- a janela ----

    async anexar(id: string, cols: number, rows: number): Promise<string> {
      exigirRegistro(id)
      anexado = id
      buffer = ''
      if (gerente.vivo(id)) gerente.redimensionar(id, cols, rows)
      return (await gerente.espelho(id)?.retrato()) ?? ''
    },
    desanexar(id: string): void {
      if (anexado === id) anexado = null
    },
    escrever(id: string, texto: string): void {
      exigirRegistro(id)
      if (!gerente.vivo(id)) throw new RecusaDoApp('a sessão está encerrada; use Retomar')
      gerente.escrever(id, texto)
    },
    redimensionar(id: string, cols: number, rows: number): void {
      if (gerente.vivo(id)) gerente.redimensionar(id, cols, rows)
    },
    async encerrar(id: string): Promise<void> {
      exigirRegistro(id)
      gerente.encerrar(id)
    },
    /**
     * As variáveis do canal que o terminal recebeu. Só para o aceite, no processo de fundo: rodar o orq.mjs como se
     * fosse de dentro daquele terminal. Nunca passa pela ponte.
     */
    ambienteDoTerminal(id: string): Record<string, string> | null {
      const ficha = fichas.get(id)
      return ficha && gerente.vivo(id) ? { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: id, ORQ_APP_FICHA: ficha } : null
    },
    async textoDaTela(id: string): Promise<string[]> {
      return (await gerente.espelho(id)?.linhas()) ?? []
    },
    encerrarTodos(): void {
      gerente.encerrarTodos()
      catalogo.gravarAgora()
    },
    fechar(): void {
      canal.fechar()
    }
  }
}

export type SessoesDoApp = Awaited<ReturnType<typeof criarSessoesDoApp>>
