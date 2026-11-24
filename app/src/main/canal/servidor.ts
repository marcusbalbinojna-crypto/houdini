// Canal local (Decisão 16): pipe nomeado, uma mensagem JSON por conexão, ficha por terminal. A ficha identifica o
// terminal; o papel dele é do app. Eventos de gancho e de statusline voltam sem resposta; comandos de worker esperam
// a resposta.
import { randomBytes } from 'node:crypto'
import { type Server, type Socket, createServer } from 'node:net'

export const LIMITE_DA_MENSAGEM = 256 * 1024
const PRAZO_DA_MENSAGEM_MS = 10_000

export type MensagemDoCanal = { tipo: string; terminal?: unknown; ficha?: unknown; [campo: string]: unknown }

export type DepsDoCanal = {
  aoGancho(terminal: string, evento: Record<string, unknown>): void
  /**
   * Comando de worker já com a ficha conferida. Lança Recusa (ou Error) para responder com o motivo.
   * `sinal` aborta quando quem pediu fechou a conexão (o Bash do agente estourou o tempo, por exemplo).
   */
  aoComando(terminal: string, mensagem: MensagemDoCanal, sinal: AbortSignal): Promise<unknown>
  /**
   * Statusline de uma sessão do app (tracker de uso, Decisão 55), já com a ficha conferida. `conta`: o
   * CLAUDE_CONFIG_DIR da sessão ('' = o padrão). Sem resposta além do "ok".
   */
  aoStatusline?(terminal: string, conta: string, dados: Record<string, unknown>): void
  log?: (mensagem: string) => void
}

export const nomeDoCanal = (): string => `\\\\.\\pipe\\orquestrador-app-${randomBytes(6).toString('hex')}`

export function criarCanal(deps: DepsDoCanal, caminho = nomeDoCanal()) {
  const fichas = new Map<string, string>()
  const conexoes = new Set<Socket>()
  let servidor: Server | null = null

  function responder(socket: Socket, corpo: unknown): void {
    if (!socket.destroyed) socket.end(`${JSON.stringify(corpo)}\n`)
  }

  async function tratar(socket: Socket, linha: string, sinal: AbortSignal): Promise<void> {
    let mensagem: MensagemDoCanal
    try {
      mensagem = JSON.parse(linha)
    } catch {
      return responder(socket, { ok: false, motivo: 'mensagem inválida' })
    }
    const terminal = typeof mensagem.terminal === 'string' ? mensagem.terminal : ''
    const ficha = typeof mensagem.ficha === 'string' ? mensagem.ficha : ''
    if (!terminal || !ficha || fichas.get(terminal) !== ficha) return responder(socket, { ok: false, motivo: 'ficha desconhecida' })
    if (mensagem.tipo === 'gancho') {
      const evento = mensagem.evento && typeof mensagem.evento === 'object' ? (mensagem.evento as Record<string, unknown>) : {}
      try {
        deps.aoGancho(terminal, evento)
      } catch (erro) {
        deps.log?.(`gancho de ${terminal}: ${(erro as Error).message}`)
      }
      return responder(socket, { ok: true })
    }
    if (mensagem.tipo === 'statusline' && deps.aoStatusline) {
      const dados = mensagem.dados && typeof mensagem.dados === 'object' && !Array.isArray(mensagem.dados) ? (mensagem.dados as Record<string, unknown>) : null
      if (!dados) return responder(socket, { ok: false, motivo: 'statusline sem dados' })
      try {
        deps.aoStatusline(terminal, typeof mensagem.conta === 'string' ? mensagem.conta : '', dados)
      } catch (erro) {
        deps.log?.(`statusline de ${terminal}: ${(erro as Error).message}`)
      }
      return responder(socket, { ok: true })
    }
    if (mensagem.tipo === 'worker') {
      try {
        return responder(socket, { ok: true, resultado: await deps.aoComando(terminal, mensagem, sinal) })
      } catch (erro) {
        return responder(socket, { ok: false, motivo: (erro as Error).message })
      }
    }
    responder(socket, { ok: false, motivo: `tipo desconhecido: ${String(mensagem.tipo)}` })
  }

  return {
    caminho,
    iniciar(): Promise<void> {
      return new Promise((resolve, reject) => {
        servidor = createServer((socket) => {
          const abortar = new AbortController()
          conexoes.add(socket)
          // Conexão que não manda a linha inteira a tempo é descartada.
          const prazo = setTimeout(() => {
            if (!tratada) socket.destroy()
          }, PRAZO_DA_MENSAGEM_MS)
          socket.on('close', () => {
            clearTimeout(prazo)
            conexoes.delete(socket)
            abortar.abort()
          })
          socket.on('error', () => socket.destroy())
          socket.setEncoding('utf8')
          let recebido = ''
          let tratada = false
          socket.on('data', (pedaco: string) => {
            if (tratada) return
            recebido += pedaco
            if (recebido.length > LIMITE_DA_MENSAGEM) {
              tratada = true
              return responder(socket, { ok: false, motivo: 'mensagem grande demais' })
            }
            const fim = recebido.indexOf('\n')
            if (fim < 0) return
            tratada = true
            clearTimeout(prazo)
            void tratar(socket, recebido.slice(0, fim), abortar.signal)
          })
        })
        servidor.once('error', reject)
        servidor.listen(caminho, () => resolve())
      })
    },
    /** Ficha nova para o terminal; a anterior, se houver, deixa de valer. */
    novaFicha(terminal: string): string {
      const ficha = randomBytes(24).toString('hex')
      fichas.set(terminal, ficha)
      return ficha
    },
    esquecer(terminal: string): void {
      fichas.delete(terminal)
    },
    fechar(): void {
      for (const c of conexoes) c.destroy()
      servidor?.close()
    }
  }
}

export type Canal = ReturnType<typeof criarCanal>
