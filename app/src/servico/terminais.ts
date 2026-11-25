// Terminais do serviço (Decisões 87 e 92): os PTYs dos agentes e a tela de cada um. Cada terminal tem um espelho
// (@xterm/headless, 5.000 linhas) alimentado pela saída do processo com ou sem app conectado; a saída de um processo
// que encerrou fica guardada (código e hora) até o app pedir para esquecer. Não conhece o catálogo nem o app: quem
// recebe os eventos e decide a quem mandá-los é o servidor. Não importa nada do Electron (Decisão 101).
import { basename } from 'node:path'
import { type Espelho, criarEspelho } from '../main/terminais/espelho'
import { type EventoDoTerminal, PAUSA_DO_ENTER_MS, type PedidoDeAbrir, type Retrato, type TerminalNoServico, limitarTamanho } from './protocolo'

/** O processo do `node-pty` (só o que o serviço usa). */
export type ProcessoPty = {
  pid: number
  onData(ouvinte: (dados: string) => void): unknown
  onExit(ouvinte: (saida: { exitCode: number }) => void): unknown
  write(dados: string): void
  resize(cols: number, rows: number): void
  kill(): void
}

export type PtySpawn = (arquivo: string, argumentos: string[], opcoes: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> }) => ProcessoPty

export type DepsDosTerminais = {
  spawn: PtySpawn
  /** Cada saída, mudança de tamanho e fim de processo, na ordem em que acontecem. */
  aoEvento(evento: EventoDoTerminal): void
  /** Algo mudou na contagem de vivos ou de pendentes (a regra de sair sozinho olha isso). */
  aoMudar?(): void
  agora?: () => number
  registrar?(evento: string, dados?: Record<string, unknown>): void
  /** Um terminal foi esquecido (pelo app, ou depois de um `encerrarTodos`): a ficha do canal dele deixa de valer. */
  aoEsquecer?(id: string): void
  /** Espera do `digitarLinha` (trocável nos testes). */
  pausa?: (ms: number) => Promise<void>
}

type Terminal = {
  id: string
  pid: number
  processo: ProcessoPty
  espelho: Espelho
  cols: number
  rows: number
  abertoEm: number
  saiuEm: number | null
  codigo: number | null
  /** Unidades UTF-16 de saída desde a abertura: a posição do próximo caractere. */
  recebidos: number
}

export function criarTerminais(deps: DepsDosTerminais) {
  const agora = deps.agora ?? Date.now
  const registrar = deps.registrar ?? (() => undefined)
  const pausa = deps.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const terminais = new Map<string, Terminal>()
  /** Quem espera os processos de um `encerrarTodos` saírem. */
  const esperasDeSaida = new Set<() => void>()

  const vivo = (t: Terminal): boolean => t.saiuEm === null

  function abrir(pedido: PedidoDeAbrir): { pid: number } {
    if (terminais.has(pedido.id)) throw new Error('este terminal já existe no serviço')
    const processo = deps.spawn(pedido.arquivo, pedido.argumentos, { name: 'xterm-256color', cols: pedido.cols, rows: pedido.rows, cwd: pedido.pasta, env: pedido.env })
    const t: Terminal = {
      id: pedido.id,
      pid: processo.pid,
      processo,
      espelho: criarEspelho(pedido.cols, pedido.rows),
      cols: pedido.cols,
      rows: pedido.rows,
      abertoEm: agora(),
      saiuEm: null,
      codigo: null,
      recebidos: 0
    }
    terminais.set(pedido.id, t)
    processo.onData((dados) => {
      if (terminais.get(t.id) !== t) return
      const de = t.recebidos
      t.recebidos += dados.length
      t.espelho.escrever(dados)
      deps.aoEvento({ t: 'saida', id: t.id, de, dados })
    })
    processo.onExit(({ exitCode }) => {
      if (terminais.get(t.id) !== t || !vivo(t)) return
      t.saiuEm = agora()
      t.codigo = exitCode
      registrar('saiu', { id: t.id, pid: t.pid, codigo: exitCode })
      deps.aoEvento({ t: 'saiu', id: t.id, codigo: exitCode, em: t.saiuEm })
      for (const avisar of [...esperasDeSaida]) avisar()
      deps.aoMudar?.()
    })
    // Sem a linha de comando: ela leva o pedido do Marcus.
    registrar('abriu', { id: t.id, pid: t.pid, executavel: basename(pedido.arquivo) })
    deps.aoMudar?.()
    return { pid: t.pid }
  }

  function escrever(id: string, dados: string): void {
    const t = terminais.get(id)
    if (!t || !vivo(t)) return
    t.processo.write(dados)
  }

  /**
   * O aviso inteiro, escrito aqui (Decisão 100, M21): o texto, 300 ms, o Enter e, com `depois`, mais 300 ms e o
   * rascunho do Marcus de volta ao campo, sem Enter. O Enter vai separado porque, colado junto, vira parte do texto.
   * Corre no serviço: se o app morre no meio, a sequência termina mesmo assim. Terminal que sai no meio: para ali.
   */
  async function digitarLinha(id: string, texto: string, depois?: string): Promise<void> {
    const t = terminais.get(id)
    if (!t || !vivo(t)) throw new Error('terminal desconhecido')
    const escrever = (dados: string): boolean => {
      if (terminais.get(id) !== t || !vivo(t)) return false
      t.processo.write(dados)
      return true
    }
    escrever(texto)
    await pausa(PAUSA_DO_ENTER_MS)
    if (!escrever('\r') || !depois) return
    await pausa(PAUSA_DO_ENTER_MS)
    escrever(depois)
  }

  function redimensionar(id: string, cols: number, rows: number): void {
    const t = terminais.get(id)
    if (!t || !vivo(t)) return
    const tamanho = limitarTamanho(cols, rows)
    if (tamanho.cols === t.cols && tamanho.rows === t.rows) return
    t.cols = tamanho.cols
    t.rows = tamanho.rows
    try {
      t.processo.resize(tamanho.cols, tamanho.rows)
    } catch {
      // o processo acabou de sair
    }
    // O espelho muda no mesmo ponto da saída; o app aplica o evento no mesmo ponto do fluxo dele.
    t.espelho.redimensionar(tamanho.cols, tamanho.rows)
    deps.aoEvento({ t: 'redimensionado', id, em: t.recebidos, cols: tamanho.cols, rows: tamanho.rows })
  }

  /**
   * A tela inteira, cortada no instante da chamada: o que chegar depois sai em eventos com `de` a partir de `ate`.
   * Quem quer acompanhar começa a juntar os eventos deste terminal na mesma volta em que chama.
   */
  async function retrato(id: string): Promise<Retrato> {
    const t = terminais.get(id)
    if (!t) throw new Error('terminal desconhecido')
    const r = await t.espelho.retratoComPosicao()
    return { ...r, vivo: vivo(t), codigo: t.codigo, saiuEm: t.saiuEm }
  }

  function encerrar(id: string): boolean {
    const t = terminais.get(id)
    if (!t || !vivo(t)) return false
    try {
      t.processo.kill()
    } catch {
      // já saiu
    }
    registrar('encerrar', { id })
    return true
  }

  function esquecer(id: string): 'ok' | 'vivo' | 'desconhecido' {
    const t = terminais.get(id)
    if (!t) return 'desconhecido'
    if (vivo(t)) return 'vivo'
    t.espelho.descartar()
    terminais.delete(id)
    deps.aoEsquecer?.(id)
    deps.aoMudar?.()
    return 'ok'
  }

  /**
   * Encerra todos os vivos e responde quando todos saíram ou no limite. Os que ele encerrou e saíram são esquecidos:
   * quem pediu recebeu o evento `saiu` de cada um antes da resposta, e um registro que ninguém vai buscar seguraria o
   * serviço no ar por até 12 h. Saídas de antes (o app ainda não leu) ficam para quem vier buscá-las (núcleo).
   */
  async function encerrarTodos(limiteMs: number): Promise<number> {
    const alvos = [...terminais.values()].filter(vivo)
    for (const t of alvos) encerrar(t.id)
    await new Promise<void>((resolve) => {
      let relogio: ReturnType<typeof setTimeout> | null = null
      const terminar = () => {
        esperasDeSaida.delete(conferir)
        if (relogio) clearTimeout(relogio)
        resolve()
      }
      const conferir = () => {
        if (alvos.every((t) => !vivo(t))) terminar()
      }
      relogio = setTimeout(terminar, Math.max(0, limiteMs))
      esperasDeSaida.add(conferir)
      conferir()
    })
    for (const t of alvos) if (!vivo(t) && terminais.get(t.id) === t) esquecer(t.id)
    registrar('encerrarTodos', { pedidos: alvos.length, restaram: [...terminais.values()].filter(vivo).length })
    return alvos.length
  }

  function listar(): TerminalNoServico[] {
    return [...terminais.values()].map((t) => ({ id: t.id, pid: t.pid, vivo: vivo(t), cols: t.cols, rows: t.rows, abertoEm: t.abertoEm, saiuEm: t.saiuEm, codigo: t.codigo }))
  }

  return {
    abrir,
    escrever,
    digitarLinha,
    redimensionar,
    retrato,
    encerrar,
    encerrarTodos,
    esquecer,
    listar,
    existe: (id: string): boolean => terminais.has(id),
    /** Processos vivos. */
    vivos: (): number => [...terminais.values()].filter(vivo).length,
    /** Saídas guardadas que o app ainda não pediu para esquecer: algo por entregar. */
    pendentes: (): number => [...terminais.values()].filter((t) => !vivo(t)).length
  }
}

export type Terminais = ReturnType<typeof criarTerminais>
