// Canal do serviço (onda 2, Decisões 98 e 99): o pipe que vai no ambiente do agente, as fichas e o que chega com o app
// fora. O serviço não reinicia com o app, então o ambiente do agente continua valendo e `gancho.cjs`,
// `statusline.cjs` e `canal.mjs` não mudam. Para o agente, o formato é o do canal do app: uma mensagem JSON por
// conexão, resposta JSON e fim. Quem autoriza continua sendo o app: o serviço só confere a ficha e repassa.
//
// - gancho: responde "ok" na hora; vai ao app, numerado, ou para a fila (em ordem, com teto) até ele voltar;
// - statusline: o mesmo, guardando só a última de cada terminal;
// - worker: segura a conexão do agente até o app responder. Sem o app, espera até 50 s (o `esperar`, o limite pedido
//   mais 20 s), contados da chegada. Se o app sai depois de receber, o de leitura volta a esperar e é reentregue; o
//   com efeito recebe "o app reiniciou" e nunca é entregue de novo.
// Não importa nada do Electron (Decisão 101).
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { type Server, type Socket, createServer } from 'node:net'
import type { Diario } from './diario'
import { chaveDosDados } from './endereco'
import {
  type AmbienteDoCanal,
  type CanalDoTerminal,
  type EntregaDoCanal,
  type EventoDoCanalParaOApp,
  LIMITE_DA_MENSAGEM_DO_CANAL,
  MOTIVO_APP_REINICIOU,
  MOTIVO_COMPUTER_SEM_APP,
  PRAZO_DA_MENSAGEM_DO_CANAL_MS,
  type RespostaDeComando,
  TETO_DA_FILA,
  ambienteDoCanal,
  ehComandoDeLeitura,
  limiteSemAppMs,
  motivoSemApp
} from './protocolo'

/** Pipe do canal: novo a cada subida do serviço, com a chave da pasta de dados no nome (Decisão 98). */
export const nomeDoCanal = (dados: string): string => `\\\\.\\pipe\\houdini-canal-${chaveDosDados(dados)}-${randomBytes(6).toString('hex')}`

/** Quem mandou a mensagem: o serviço responde uma vez, e a conexão do agente fecha. */
export type PedidoDoAgente = { responder(corpo: Record<string, unknown>): void; aoFechar(ouvinte: () => void): void }

/** O relógio do canal: trocável nos testes (relógio falso). `agendar` devolve como cancelar. */
export type Relogio = { agora(): number; agendar(acao: () => void, ms: number): () => void }
export const relogioReal: Relogio = {
  agora: Date.now,
  agendar(acao, ms) {
    const t = setTimeout(acao, ms)
    return () => clearTimeout(t)
  }
}

export type DepsDoCanalDoServico = {
  caminho: string
  relogio?: Relogio
  /** Os 50 s dos comandos comuns sem o app (M19). Só o teste de integração encurta. */
  esperaComumMs?: number
  teto?: { itens: number; bytes: number }
  registrar?: Diario
  /** Mudou o que há por entregar (a regra de sair sozinho conta a fila e os comandos). */
  aoMudar?(): void
}

type Item = { seq: number; terminal: string; tipo: 'gancho' | 'statusline'; corpo: Record<string, unknown>; bytes: number }

type Comando = {
  seq: number
  terminal: string
  corpo: Record<string, unknown>
  recebidoEm: number
  pedido: PedidoDoAgente
  leitura: boolean
  limiteMs: number
  /** Já foi entregue ao app de agora (ele está atendendo). */
  entregue: boolean
  cancelar: () => void
}

const mesmaFicha = (a: string, b: string): boolean => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function criarCanalDoServico(deps: DepsDoCanalDoServico) {
  const relogio = deps.relogio ?? relogioReal
  const teto = deps.teto ?? TETO_DA_FILA
  const registrar = deps.registrar ?? (() => undefined)
  const fichas = new Map<string, string>()
  /** O que chegou e o app ainda não confirmou, em ordem de `seq`. */
  const fila: Item[] = []
  let bytes = 0
  /** Eventos que a fila jogou fora, por terminal, até o app confirmar que soube. */
  const perdidos = new Map<string, number>()
  /** O número do evento (ou da entrega) que levou o `perdidos` de cada terminal ao app. */
  const marcasDePerda = new Map<string, number>()
  const comandos = new Map<number, Comando>()
  let seq = 0
  /** Como mandar ao app de agora; nulo com o app fora ou antes de ele pedir `canalEntregar`. */
  let app: ((evento: EventoDoCanalParaOApp) => void) | null = null
  let servidor: Server | null = null
  const conexoes = new Set<Socket>()

  const mudou = () => deps.aoMudar?.()

  function eventoDoItem(item: Item): EventoDoCanalParaOApp {
    const n = perdidos.get(item.terminal) ?? 0
    if (n > 0) marcasDePerda.set(item.terminal, Math.max(marcasDePerda.get(item.terminal) ?? 0, item.seq))
    return { t: 'canal', seq: item.seq, terminal: item.terminal, tipo: item.tipo, corpo: item.corpo, ...(n > 0 ? { perdidos: n } : {}) }
  }

  const eventoDoComando = (c: Comando): EventoDoCanalParaOApp => ({ t: 'comando', seq: c.seq, terminal: c.terminal, corpo: c.corpo, recebidoEm: c.recebidoEm })

  function tirarDaFila(i: number): Item {
    const [item] = fila.splice(i, 1)
    bytes -= item.bytes
    return item
  }

  function enfileirar(terminal: string, tipo: 'gancho' | 'statusline', corpo: Record<string, unknown>): void {
    // Da statusline basta a última de cada terminal (M16).
    if (tipo === 'statusline') {
      const anterior = fila.findIndex((x) => x.tipo === 'statusline' && x.terminal === terminal)
      if (anterior >= 0) tirarDaFila(anterior)
    }
    seq += 1
    const item: Item = { seq, terminal, tipo, corpo, bytes: Buffer.byteLength(JSON.stringify(corpo)) }
    fila.push(item)
    bytes += item.bytes
    // Teto: sai o mais antigo, e o terminal dele fica marcado; o app relê estado e subagentes desse terminal.
    while (fila.length > teto.itens || bytes > teto.bytes) {
      const velho = tirarDaFila(0)
      const n = (perdidos.get(velho.terminal) ?? 0) + 1
      perdidos.set(velho.terminal, n)
      if (n === 1) registrar('canal-fila-cheia', { terminal: velho.terminal })
    }
    app?.(eventoDoItem(item))
    mudou()
  }

  function concluir(c: Comando, resposta: RespostaDeComando): void {
    if (comandos.get(c.seq) !== c) return
    comandos.delete(c.seq)
    c.cancelar()
    c.pedido.responder(resposta.ok ? { ok: true, resultado: resposta.resultado } : { ok: false, motivo: resposta.motivo })
    mudou()
  }

  /** O prazo sem o app acabou. Entregue (o app está atendendo), quem responde é ele. */
  function venceu(c: Comando): void {
    if (comandos.get(c.seq) !== c || c.entregue) return
    registrar('comando-sem-app', { seq: c.seq, comando: String(c.corpo.comando ?? '') })
    concluir(c, { ok: false, motivo: motivoSemApp(c.limiteMs) })
  }

  /** Quem pediu desistiu (a conexão do agente fechou): sai da espera; se o app atendia, ele é avisado. */
  function abandonado(c: Comando): void {
    if (comandos.get(c.seq) !== c) return
    comandos.delete(c.seq)
    c.cancelar()
    if (c.entregue) app?.({ t: 'comandoAbandonado', seq: c.seq })
    mudou()
  }

  function segurar(terminal: string, corpo: Record<string, unknown>, pedido: PedidoDoAgente): void {
    // Computer use (C13): sem o app, responde na hora em vez de segurar; com ele, espera como os outros.
    if (!app && corpo.comando === 'computer') return pedido.responder({ ok: false, motivo: MOTIVO_COMPUTER_SEM_APP })
    seq += 1
    const c: Comando = {
      seq,
      terminal,
      corpo,
      recebidoEm: relogio.agora(),
      pedido,
      leitura: ehComandoDeLeitura(corpo.comando),
      limiteMs: limiteSemAppMs(corpo, deps.esperaComumMs),
      entregue: false,
      cancelar: () => undefined
    }
    comandos.set(c.seq, c)
    // O prazo conta da chegada e não para quando o app recebe: se ele sair depois, o que restar ainda vale.
    c.cancelar = relogio.agendar(() => venceu(c), c.limiteMs)
    pedido.aoFechar(() => abandonado(c))
    if (app) {
      c.entregue = true
      app(eventoDoComando(c))
    }
    mudou()
  }

  /** Uma mensagem do agente (`gancho.cjs`, `statusline.cjs`, `canal.mjs`), já como objeto. */
  function receber(m: Record<string, unknown>, pedido: PedidoDoAgente): void {
    const terminal = typeof m.terminal === 'string' ? m.terminal : ''
    const ficha = typeof m.ficha === 'string' ? m.ficha : ''
    const certa = terminal ? fichas.get(terminal) : undefined
    if (!certa || !ficha || !mesmaFicha(certa, ficha)) return pedido.responder({ ok: false, motivo: 'ficha desconhecida' })
    // A ficha não sai daqui: nem para a fila, nem para o app.
    const { ficha: _ficha, ...corpo } = m
    if (m.tipo === 'gancho' || m.tipo === 'statusline') {
      enfileirar(terminal, m.tipo, corpo)
      return pedido.responder({ ok: true })
    }
    if (m.tipo === 'worker') return segurar(terminal, corpo, pedido)
    pedido.responder({ ok: false, motivo: `tipo desconhecido: ${String(m.tipo)}` })
  }

  function aoConectar(socket: Socket): void {
    conexoes.add(socket)
    let recebido = ''
    let tratada = false
    let fechada = false
    const ouvintes: (() => void)[] = []
    const pedido: PedidoDoAgente = {
      responder(corpo) {
        if (!socket.destroyed) socket.end(`${JSON.stringify(corpo)}\n`)
      },
      aoFechar(ouvinte) {
        if (fechada) ouvinte()
        else ouvintes.push(ouvinte)
      }
    }
    // Conexão que não manda a linha inteira a tempo é descartada.
    const prazo = setTimeout(() => {
      if (!tratada) socket.destroy()
    }, PRAZO_DA_MENSAGEM_DO_CANAL_MS)
    socket.on('close', () => {
      clearTimeout(prazo)
      conexoes.delete(socket)
      fechada = true
      for (const o of ouvintes.splice(0)) o()
    })
    socket.on('error', () => socket.destroy())
    socket.setEncoding('utf8')
    socket.on('data', (pedaco: string) => {
      if (tratada) return
      recebido += pedaco
      if (recebido.length > LIMITE_DA_MENSAGEM_DO_CANAL) {
        tratada = true
        return pedido.responder({ ok: false, motivo: 'mensagem grande demais' })
      }
      const fim = recebido.indexOf('\n')
      if (fim < 0) return
      tratada = true
      clearTimeout(prazo)
      let m: unknown
      try {
        m = JSON.parse(recebido.slice(0, fim))
      } catch {
        return pedido.responder({ ok: false, motivo: 'mensagem inválida' })
      }
      if (!m || typeof m !== 'object' || Array.isArray(m)) return pedido.responder({ ok: false, motivo: 'mensagem inválida' })
      try {
        receber(m as Record<string, unknown>, pedido)
      } catch (erro) {
        registrar('erro-no-canal', { motivo: (erro as Error).message })
        pedido.responder({ ok: false, motivo: 'erro no serviço de terminais' })
      }
    })
  }

  return {
    caminho: deps.caminho,
    /** Escuta o pipe do canal. */
    iniciar(): Promise<void> {
      return new Promise((resolve, reject) => {
        const s = createServer(aoConectar)
        s.once('error', reject)
        s.listen(deps.caminho, () => {
          s.off('error', reject)
          s.on('error', (erro) => registrar('erro-no-canal', { motivo: erro.message }))
          servidor = s
          resolve()
        })
      })
    },
    receber,

    // ---- fichas (só em memória; valem enquanto o terminal vive, Decisão 16) ----

    /** Ficha nova para o terminal (24 bytes aleatórios); a anterior, se houver, deixa de valer. */
    registrarTerminal(terminal: string): CanalDoTerminal {
      const ficha = randomBytes(24).toString('hex')
      fichas.set(terminal, ficha)
      return { caminho: deps.caminho, ficha }
    },
    ambiente(terminal: string): AmbienteDoCanal | null {
      const ficha = fichas.get(terminal)
      return ficha ? ambienteDoCanal(deps.caminho, terminal, ficha) : null
    },
    tem: (terminal: string): boolean => fichas.has(terminal),
    /** O terminal foi esquecido: a ficha dele deixa de valer. */
    esquecer(terminal: string): void {
      fichas.delete(terminal)
    },

    // ---- o app ----

    /**
     * O app está pronto (`canalEntregar`): manda os comandos que esperam (o app só os atende depois de aplicar a fila e
     * as saídas, mas assim sabe quem está esperando qual worker), depois a fila em ordem, e passa a mandar ao vivo.
     * Comando que este mesmo app já recebeu vai de novo: ele reconhece pelo `seq` e não atende duas vezes.
     */
    entregar(enviar: (evento: EventoDoCanalParaOApp) => void): EntregaDoCanal {
      app = enviar
      for (const c of [...comandos.values()].sort((a, b) => a.seq - b.seq)) {
        c.entregue = true
        enviar(eventoDoComando(c))
      }
      for (const item of fila) enviar(eventoDoItem(item))
      for (const terminal of perdidos.keys()) marcasDePerda.set(terminal, seq)
      return { perdidos: Object.fromEntries(perdidos), ate: seq }
    },
    /** O app aplicou até `ate`: sai da fila, e a perda que ele já soube deixa de ser contada. */
    confirmar(ate: number): void {
      if (!Number.isFinite(ate)) return
      let i = 0
      while (i < fila.length && fila[i].seq <= ate) i += 1
      if (i) {
        for (const item of fila.splice(0, i)) bytes -= item.bytes
        mudou()
      }
      for (const [terminal, marca] of [...marcasDePerda]) {
        if (marca > ate) continue
        marcasDePerda.delete(terminal)
        perdidos.delete(terminal)
      }
    },
    /** A resposta do app a um comando: vai ao agente e a conexão dele fecha. Comando que já não espera: ignorada. */
    responderComando(seqDoComando: number, resposta: RespostaDeComando): boolean {
      const c = comandos.get(seqDoComando)
      if (!c) return false
      concluir(c, resposta)
      return true
    },
    /**
     * O app saiu (conexão caiu ou outro cliente assumiu). O que ele recebia e não respondeu: o de leitura volta a
     * esperar (ou recebe "o Houdini não voltou", se o prazo já passou); o com efeito recebe "o app reiniciou".
     */
    perderOApp(): void {
      app = null
      for (const c of [...comandos.values()]) {
        if (!c.entregue) continue
        if (c.leitura) {
          c.entregue = false
          if (relogio.agora() - c.recebidoEm >= c.limiteMs) venceu(c)
        } else {
          registrar('comando-interrompido', { seq: c.seq, comando: String(c.corpo.comando ?? '') })
          concluir(c, { ok: false, motivo: MOTIVO_APP_REINICIOU })
        }
      }
    },
    /** O que ainda há por entregar: a fila e os comandos esperando (a regra de sair sozinho conta isso). */
    pendentes: (): number => fila.length + comandos.size,
    fechar(): void {
      for (const c of conexoes) c.destroy()
      servidor?.close()
      servidor = null
    }
  }
}

export type CanalDoServico = ReturnType<typeof criarCanalDoServico>
