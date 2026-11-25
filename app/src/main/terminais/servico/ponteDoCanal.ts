// Ponte do canal (onda 2, Decisões 98 e 99): o que chega pelo canal do serviço vai às mesmas três funções que o canal
// do app chama (`DepsDoCanal` em `app/src/main/canal/servidor.ts`): `aoGancho`, `aoStatusline` e `aoComando`. O papel
// do terminal segue vindo do app (catálogo e registro); a ponte só entrega, confirma e responde.
//
// - gancho e statusline: aplicados na hora, em ordem; um `seq` já aplicado nesta execução não é aplicado de novo; a
//   confirmação (`canalRecebido`) junta numa só o que chegou na mesma volta;
// - comando: segurado até `liberarComandos()` (ao abrir o app, os comandos que esperavam vêm depois da fila e das
//   saídas, e o motor tem de ter o retrato que diz quem é orquestrador de quê); depois, atendido com o sinal de
//   abandono, e a resposta volta ao agente pelo serviço;
// - comandoAbandonado: aborta o que o app fazia por aquele comando (como o fim da conexão no canal do app).
// Não importa nada do Electron.
import type { MensagemDoCanal } from '../../canal/servidor'
import { COMANDOS_DE_LEITURA, type EntregaDoCanal, type EventoDeComando, type EventoDoCanalParaOApp, type RespostaDeComando } from '../../../servico/protocolo'

export type DepsDaPonte = {
  aoGancho(terminal: string, evento: Record<string, unknown>): void
  aoStatusline?(terminal: string, conta: string, dados: Record<string, unknown>): void
  /** Comando de worker com a ficha já conferida pelo serviço; lança para responder com o motivo. */
  aoComando(terminal: string, mensagem: MensagemDoCanal, sinal: AbortSignal): Promise<unknown>
  /** A fila do serviço estourou e eventos deste terminal se perderam: o app relê estado e subagentes dele. */
  aoPerder?(terminal: string): void
  /** `canalRecebido`: o serviço tira da fila até `ate`. */
  confirmar(ate: number): void
  /** `comandoResposta`: o serviço escreve ao agente e fecha a conexão dele. */
  responder(seq: number, resposta: RespostaDeComando): void
  log?(mensagem: string): void
}

const objeto = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const comEfeito = (corpo: Record<string, unknown>): boolean => !(COMANDOS_DE_LEITURA as readonly unknown[]).includes(corpo.comando)

export function criarPonteDoCanal(deps: DepsDaPonte) {
  const log = deps.log ?? (() => undefined)
  /** O maior `seq` de gancho ou statusline aplicado nesta execução (a reentrega sem confirmação não reaplica). */
  let aplicadoAte = 0
  let confirmarAte = 0
  let confirmacaoMarcada = false
  /** Terminais cuja perda já foi avisada nesta volta. */
  const perdasAvisadas = new Set<string>()
  let liberada = false
  const segurados: EventoDeComando[] = []
  const emCurso = new Map<number, { abortar: AbortController; efeito: boolean; corpo: Record<string, unknown> }>()
  const aoTerminarComando = new Set<() => void>()

  function marcarConfirmacao(seq: number): void {
    confirmarAte = Math.max(confirmarAte, seq)
    if (confirmacaoMarcada) return
    confirmacaoMarcada = true
    queueMicrotask(() => {
      confirmacaoMarcada = false
      perdasAvisadas.clear()
      deps.confirmar(confirmarAte)
    })
  }

  function aplicar(e: Extract<EventoDoCanalParaOApp, { t: 'canal' }>): void {
    if (e.perdidos && !perdasAvisadas.has(e.terminal)) {
      perdasAvisadas.add(e.terminal)
      log(`canal do serviço: ${e.perdidos} evento(s) de ${e.terminal} se perderam com o app fora (a fila encheu); o estado e os subagentes dele vêm da tela e da transcrição`)
      deps.aoPerder?.(e.terminal)
    }
    if (e.seq > aplicadoAte) {
      aplicadoAte = e.seq
      try {
        if (e.tipo === 'gancho') deps.aoGancho(e.terminal, objeto(e.corpo.evento) ? e.corpo.evento : {})
        else if (objeto(e.corpo.dados)) deps.aoStatusline?.(e.terminal, typeof e.corpo.conta === 'string' ? e.corpo.conta : '', e.corpo.dados)
      } catch (erro) {
        log(`${e.tipo} de ${e.terminal} pelo canal do serviço: ${(erro as Error).message}`)
      }
    }
    marcarConfirmacao(e.seq)
  }

  function atender(e: EventoDeComando): void {
    const abortar = new AbortController()
    emCurso.set(e.seq, { abortar, efeito: comEfeito(e.corpo), corpo: e.corpo })
    // A hora da chegada ao serviço vai junto: o `esperar` reentregue desconta o tempo já passado (Decisão 99).
    const mensagem = { ...e.corpo, tipo: 'worker', terminal: e.terminal, recebidoEm: e.recebidoEm } as MensagemDoCanal
    let resposta: RespostaDeComando
    void (async () => {
      try {
        resposta = { ok: true, resultado: await deps.aoComando(e.terminal, mensagem, abortar.signal) }
      } catch (erro) {
        resposta = { ok: false, motivo: (erro as Error).message }
      }
      emCurso.delete(e.seq)
      deps.responder(e.seq, resposta)
      for (const avisar of [...aoTerminarComando]) avisar()
    })()
  }

  function comando(e: EventoDeComando): void {
    // O mesmo comando de novo (o serviço reentrega o que este app ainda não respondeu): já está aqui, não atende duas vezes.
    if (emCurso.has(e.seq) || segurados.some((s) => s.seq === e.seq)) return
    if (!liberada) {
      segurados.push(e)
      return
    }
    atender(e)
  }

  function abandonado(seq: number): void {
    const i = segurados.findIndex((s) => s.seq === seq)
    if (i >= 0) segurados.splice(i, 1)
    emCurso.get(seq)?.abortar.abort()
  }

  const comEfeitoEmCurso = (): number => [...emCurso.values()].filter((c) => c.efeito).length

  return {
    /** Um evento do canal vindo do serviço (pelo cliente). */
    receber(e: EventoDoCanalParaOApp): void {
      if (e.t === 'canal') aplicar(e)
      else if (e.t === 'comando') comando(e)
      else abandonado(e.seq)
    },
    /**
     * A resposta de `canalEntregar` chegou: tudo o que veio antes dela já foi aplicado. Confirma até `ate` e avisa os
     * terminais com eventos perdidos que não vieram em nenhum evento (todos os deles caíram da fila).
     */
    entregue(entrega: EntregaDoCanal): void {
      for (const terminal of Object.keys(entrega.perdidos)) {
        if (perdasAvisadas.has(terminal)) continue
        perdasAvisadas.add(terminal)
        log(`canal do serviço: ${entrega.perdidos[terminal]} evento(s) de ${terminal} se perderam com o app fora (a fila encheu)`)
        deps.aoPerder?.(terminal)
      }
      if (entrega.ate > 0) marcarConfirmacao(entrega.ate)
    },
    /** Os comandos que esperavam podem ser atendidos (o app aplicou a fila e as saídas, e o motor tem o retrato). */
    liberarComandos(): void {
      if (liberada) return
      liberada = true
      for (const e of segurados.splice(0)) atender(e)
    },
    /** Há um `esperar` por este worker, segurado ou em curso? Então ele não gera aviso de "parou" (o `esperar` responde). */
    esperando(worker: string): boolean {
      const espera = (corpo: Record<string, unknown>) => corpo.comando === 'esperar' && corpo.id === worker
      return segurados.some((s) => espera(s.corpo)) || [...emCurso.values()].some((c) => espera(c.corpo))
    },
    comEfeitoEmCurso,
    /**
     * Espera os comandos com efeito em curso terminarem (abrir, enviar, encerrar, mover), até `ms` (Decisão 99, saída
     * planejada). Devolve se terminaram.
     */
    esperarComandosComEfeito(ms: number): Promise<boolean> {
      if (!comEfeitoEmCurso()) return Promise.resolve(true)
      return new Promise((resolve) => {
        const relogio = setTimeout(() => {
          aoTerminarComando.delete(conferir)
          resolve(false)
        }, ms)
        const conferir = () => {
          if (comEfeitoEmCurso()) return
          clearTimeout(relogio)
          aoTerminarComando.delete(conferir)
          resolve(true)
        }
        aoTerminarComando.add(conferir)
      })
    }
  }
}

export type PonteDoCanal = ReturnType<typeof criarPonteDoCanal>
