// Pipe de controle do serviço (Decisões 90 e 91): linhas JSON, aperto de mão com token, um cliente por vez, núcleo
// congelado e operações de terminal. O cliente que abre um terminal, ou pede o retrato dele com `acompanhar`, passa
// a receber a saída daquele terminal sem buraco nem repetição. Não importa nada do Electron (Decisão 101).
import { timingSafeEqual } from 'node:crypto'
import { type Server, type Socket, createServer } from 'node:net'
import type { Diario } from './diario'
import {
  CAPACIDADES,
  ENCERRAR_TODOS_MS,
  ESPERA_DO_OLA_MS,
  type EventoDoTerminal,
  type IdentidadeDoServico,
  NUCLEO,
  PROTOCOLO,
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
  let servidor: Server | null = null
  let ativa: Conexao | null = null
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

  function soltar(c: Conexao): void {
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
      ativa = null
      anterior.socket.end()
      anterior.socket.destroy()
    }
    c.autenticada = true
    c.soNucleo = protocolo !== PROTOCOLO
    ativa = c
    registrar('cliente', { conexao: c.numero, protocolo })
    deps.aoMudarClientes?.()
    enviar(c, { t: 'ola', ok: true, protocolo: PROTOCOLO, servico: deps.identidade, capacidades: [...(deps.capacidades ?? CAPACIDADES)] })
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
          return responder({ ok: true, terminais: deps.terminais.listar() })
        case 'encerrar':
          return responder(deps.terminais.encerrar(id) || deps.terminais.existe(id) ? { ok: true } : { ok: false, motivo: 'terminal desconhecido' })
        case 'encerrarTodos':
          return responder({ ok: true, encerrados: await deps.terminais.encerrarTodos(ENCERRAR_TODOS_MS) })
        case 'abrir': {
          const pedido = validarAbrir(m)
          if ('motivo' in pedido) return responder({ ok: false, motivo: pedido.motivo })
          // Acompanha desde a posição 0: a saída do processo só chega depois desta volta.
          c.seguindo.set(pedido.id, true)
          try {
            return responder({ ok: true, pid: deps.terminais.abrir(pedido).pid })
          } catch (erro) {
            if (!deps.terminais.existe(pedido.id)) c.seguindo.delete(pedido.id)
            return responder({ ok: false, motivo: (erro as Error).message })
          }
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
      return new Promise((resolve) => (servidor ? servidor.close(() => resolve()) : resolve()))
    }
  }
}

export type Servidor = ReturnType<typeof criarServidor>
