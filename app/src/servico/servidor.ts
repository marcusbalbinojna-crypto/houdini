// Pipe de controle do serviço (Decisões 90 e 91): linhas JSON, aperto de mão com token, um cliente por vez, núcleo
// congelado e operações de terminal. O cliente que abre um terminal, ou pede o retrato dele com `acompanhar`, passa
// a receber a saída daquele terminal sem buraco nem repetição. Na onda 2 (Decisões 98 a 100) leva também o canal:
// abrir com a ficha do serviço, o ambiente de um terminal, a entrega do que chegou com o app fora, a resposta aos
// comandos dos agentes e o aviso digitado inteiro. Não importa nada do Electron (Decisão 101).
import { timingSafeEqual } from 'node:crypto'
import { type Server, type Socket, createServer } from 'node:net'
import type { CanalDoServico } from './canal'
import type { Diario } from './diario'
import {
  CAPACIDADES,
  ENCERRAR_TODOS_MS,
  ESPERA_DO_OLA_MS,
  type EventoDoTerminal,
  type IdentidadeDoServico,
  NUCLEO,
  PROTOCOLO,
  ambienteDoCanal,
  criarSeparadorDeLinhas,
  lerLinha,
  linha,
  validarAbrir
} from './protocolo'
import type { Terminais } from './terminais'

export type DepsDoServidor = {
  pipe: string
  token: string
  identidade: IdentidadeDoServico
  terminais: Terminais
  /** O canal do serviço (onda 2). Ausente: o serviço não declara a capacidade `canal`. */
  canal?: CanalDoServico
  /** Ausente: as deste build (`CAPACIDADES`), menos `canal` quando não há canal. */
  capacidades?: readonly string[]
  registrar?: Diario
  /** Um cliente entrou ou saiu (a regra de sair sozinho conta o tempo sem cliente). */
  aoMudarClientes?(): void
  esperaDoOlaMs?: number
  agora?: () => number
}

type Conexao = {
  socket: Socket
  numero: number
  autenticada: boolean
  /** Cliente de outra versão do protocolo: só o núcleo. */
  soNucleo: boolean
  /** Terminais que esta conexão acompanha: `true` ao vivo, ou os eventos juntados enquanto o retrato é tirado. */
  seguindo: Map<string, true | EventoDoTerminal[]>
}

const mesmoToken = (a: string, b: string): boolean => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function criarServidor(deps: DepsDoServidor) {
  const registrar = deps.registrar ?? (() => undefined)
  const agora = deps.agora ?? Date.now
  const nucleo = new Set<string>(NUCLEO)
  const capacidades = [...(deps.capacidades ?? CAPACIDADES.filter((c) => c !== 'canal' || deps.canal))]
  const temCanal = Boolean(deps.canal) && capacidades.includes('canal')
  const digitaLinha = capacidades.includes('digitar-linha')
  let servidor: Server | null = null
  let ativa: Conexao | null = null
  /** A conexão para a qual o canal entrega (a que pediu `canalEntregar`). */
  let doCanal: Conexao | null = null
  const sockets = new Set<Socket>()
  let contador = 0
  let semClienteDesde: number = agora()

  function enviar(c: Conexao, mensagem: unknown): void {
    if (!c.socket.destroyed && c.socket.writable) c.socket.write(linha(mensagem))
  }

  function aoEvento(evento: EventoDoTerminal): void {
    const c = ativa
    if (!c) return
    const seguindo = c.seguindo.get(evento.id)
    if (seguindo === true) enviar(c, evento)
    else if (seguindo) seguindo.push(evento)
  }

  /**
   * O app de agora deixou de ser o cliente (a conexão caiu, ou outro assumiu): o que ele atendia no canal e não
   * respondeu segue a regra da Decisão 99; o que chegar depois espera o próximo app.
   */
  function perderOCanal(c: Conexao): void {
    if (doCanal !== c) return
    doCanal = null
    deps.canal?.perderOApp()
  }

  function soltar(c: Conexao): void {
    perderOCanal(c)
    if (ativa !== c) return
    ativa = null
    semClienteDesde = agora()
    registrar('cliente-saiu', { conexao: c.numero })
    deps.aoMudarClientes?.()
  }

  function ola(c: Conexao, m: Record<string, unknown>): void {
    const protocolo = typeof m.protocolo === 'number' ? m.protocolo : -1
    if (typeof m.token !== 'string' || !mesmoToken(m.token, deps.token)) {
      registrar('token-recusado', { conexao: c.numero })
      enviar(c, { t: 'ola', ok: false, motivo: 'token recusado' })
      c.socket.end()
      return
    }
    // Um cliente por vez: o novo assume, o anterior é avisado e fechado.
    const anterior = ativa
    if (anterior && anterior !== c) {
      enviar(anterior, { t: 'substituido' })
      perderOCanal(anterior)
      ativa = null
      anterior.socket.end()
      anterior.socket.destroy()
    }
    c.autenticada = true
    c.soNucleo = protocolo !== PROTOCOLO
    ativa = c
    registrar('cliente', { conexao: c.numero, protocolo })
    deps.aoMudarClientes?.()
    enviar(c, { t: 'ola', ok: true, protocolo: PROTOCOLO, servico: deps.identidade, capacidades })
  }

  async function atender(c: Conexao, m: Record<string, unknown>): Promise<void> {
    const n = typeof m.n === 'number' ? m.n : null
    const responder = (corpo: Record<string, unknown>) => {
      if (n !== null) enviar(c, { re: n, ...corpo })
    }
    const op = String(m.t)
    const id = typeof m.id === 'string' ? m.id : ''
    if (c.soNucleo && !nucleo.has(op)) return responder({ ok: false, motivo: 'protocolo diferente: só o núcleo' })
    try {
      switch (op) {
        case 'listar':
          // `canal` (onda 2): o canal do agente é o deste serviço; quem não conhece o campo o ignora.
          return responder({ ok: true, terminais: deps.terminais.listar().map((t) => (deps.canal?.tem(t.id) ? { ...t, canal: true } : t)) })
        case 'encerrar':
          return responder(deps.terminais.encerrar(id) || deps.terminais.existe(id) ? { ok: true } : { ok: false, motivo: 'terminal desconhecido' })
        case 'encerrarTodos':
          return responder({ ok: true, encerrados: await deps.terminais.encerrarTodos(ENCERRAR_TODOS_MS) })
        case 'abrir': {
          const pedido = validarAbrir(m)
          if ('motivo' in pedido) return responder({ ok: false, motivo: pedido.motivo })
          // Antes de gerar a ficha: um id que já existe não perde a dele.
          if (deps.terminais.existe(pedido.id)) return responder({ ok: false, motivo: 'este terminal já existe no serviço' })
          // Com o canal do serviço, a ficha nasce aqui e vai no ambiente por cima do que o app mandou (Decisão 98).
          const canal = pedido.canal && temCanal && deps.canal ? deps.canal.registrarTerminal(pedido.id) : null
          const env = canal ? { ...pedido.env, ...ambienteDoCanal(canal.caminho, pedido.id, canal.ficha) } : pedido.env
          // Acompanha desde a posição 0: a saída do processo só chega depois desta volta.
          c.seguindo.set(pedido.id, true)
          try {
            const { pid } = deps.terminais.abrir({ ...pedido, env })
            return responder({ ok: true, pid, ...(canal ? { canal } : {}) })
          } catch (erro) {
            if (!deps.terminais.existe(pedido.id)) {
              c.seguindo.delete(pedido.id)
              if (canal) deps.canal?.esquecer(pedido.id)
            }
            return responder({ ok: false, motivo: (erro as Error).message })
          }
        }
        case 'ambiente': {
          const ambiente = temCanal ? deps.canal?.ambiente(id) : null
          return responder(ambiente ? { ok: true, ...ambiente } : { ok: false, motivo: 'este terminal não tem o canal do serviço' })
        }
        case 'canalEntregar': {
          if (!temCanal || !deps.canal) return responder({ ok: false, motivo: 'operação desconhecida' })
          // O guardado (e daqui em diante o que chegar) vai antes da resposta, nesta conexão e em ordem.
          doCanal = c
          const entrega = deps.canal.entregar((evento) => {
            if (ativa === c && doCanal === c) enviar(c, evento)
          })
          return responder({ ok: true, ...entrega })
        }
        case 'canalRecebido':
          if (doCanal === c) deps.canal?.confirmar(Number(m.ate))
          return
        case 'comandoResposta': {
          const motivo = typeof m.motivo === 'string' && m.motivo ? m.motivo : 'o app recusou o pedido'
          deps.canal?.responderComando(Number(m.seq), m.ok === true ? { ok: true, resultado: m.resultado } : { ok: false, motivo })
          return responder({ ok: true })
        }
        case 'digitarLinha': {
          if (!digitaLinha) return responder({ ok: false, motivo: 'operação desconhecida' })
          if (typeof m.texto !== 'string' || !m.texto) return responder({ ok: false, motivo: 'texto ausente' })
          await deps.terminais.digitarLinha(id, m.texto, typeof m.depois === 'string' && m.depois ? m.depois : undefined)
          return responder({ ok: true })
        }
        case 'escrever':
          if (typeof m.dados === 'string') deps.terminais.escrever(id, m.dados)
          return
        case 'redimensionar':
          deps.terminais.redimensionar(id, Number(m.cols), Number(m.rows))
          return
        case 'retrato': {
          if (!deps.terminais.existe(id)) return responder({ ok: false, motivo: 'terminal desconhecido' })
          // Junta os eventos a partir do instante do corte; manda depois da resposta, na ordem.
          const juntados: EventoDoTerminal[] = []
          if (m.acompanhar === true) c.seguindo.set(id, juntados)
          const r = await deps.terminais.retrato(id)
          responder({ ok: true, ...r })
          if (m.acompanhar === true && c.seguindo.get(id) === juntados) {
            for (const evento of juntados) enviar(c, evento)
            c.seguindo.set(id, true)
          }
          return
        }
        case 'esquecer': {
          const r = deps.terminais.esquecer(id)
          if (r === 'vivo') return responder({ ok: false, motivo: 'o terminal está vivo' })
          c.seguindo.delete(id)
          // A ficha some com o registro (os terminais avisam o canal; aqui, também a de um id que já não existia).
          deps.canal?.esquecer(id)
          return responder({ ok: true })
        }
        default:
          return responder({ ok: false, motivo: 'operação desconhecida' })
      }
    } catch (erro) {
      registrar('erro-no-pedido', { op, motivo: (erro as Error).message })
      responder({ ok: false, motivo: (erro as Error).message })
    }
  }

  function aoConectar(socket: Socket): void {
    contador += 1
    sockets.add(socket)
    const c: Conexao = { socket, numero: contador, autenticada: false, soNucleo: false, seguindo: new Map() }
    const separar = criarSeparadorDeLinhas()
    socket.setEncoding('utf8')
    const espera = setTimeout(() => {
      if (!c.autenticada) socket.destroy()
    }, deps.esperaDoOlaMs ?? ESPERA_DO_OLA_MS)
    espera.unref?.()
    socket.on('data', (pedaco: string) => {
      const linhas = separar(pedaco)
      if (!linhas) {
        registrar('linha-grande-demais', { conexao: c.numero })
        socket.destroy()
        return
      }
      for (const l of linhas) {
        if (socket.destroyed) return
        const m = lerLinha(l)
        if (!m) {
          registrar('linha-invalida', { conexao: c.numero })
          socket.destroy()
          return
        }
        if (m.t === 'ola') {
          ola(c, m)
          continue
        }
        // Antes do aperto de mão, só `ola`; conexão substituída não fala mais.
        if (!c.autenticada || ativa !== c) {
          socket.destroy()
          return
        }
        void atender(c, m)
      }
    })
    socket.on('error', () => undefined)
    socket.on('close', () => {
      sockets.delete(socket)
      clearTimeout(espera)
      soltar(c)
    })
  }

  return {
    /** Escuta o pipe. Rejeita com o erro do `listen` (`EADDRINUSE`: outro serviço vivo nesta pasta de dados). */
    iniciar(): Promise<void> {
      return new Promise((resolve, reject) => {
        const s = createServer(aoConectar)
        s.once('error', reject)
        s.listen(deps.pipe, () => {
          s.off('error', reject)
          s.on('error', (erro) => registrar('erro-no-pipe', { motivo: erro.message }))
          servidor = s
          resolve()
        })
      })
    },
    aoEvento,
    /** Há um cliente com aperto de mão válido. */
    temCliente: (): boolean => ativa !== null,
    /** Desde quando não há cliente (quando nunca houve, desde a subida). */
    semClienteDesde: (): number => semClienteDesde,
    fechar(): Promise<void> {
      for (const socket of sockets) socket.destroy()
      ativa = null
      doCanal = null
      return new Promise((resolve) => (servidor ? servidor.close(() => resolve()) : resolve()))
    }
  }
}

export type Servidor = ReturnType<typeof criarServidor>
