// Ponte do canal (onda 2, Decisões 98 e 99): o que chega pelo canal do serviço vai às mesmas três funções que o canal
// do app chama (`DepsDoCanal` em `app/src/main/canal/servidor.ts`): `aoGancho`, `aoStatusline` e `aoComando`. O papel
// do terminal segue vindo do app (catálogo e registro); a ponte só entrega, confirma e responde.
//
// - gancho e statusline: aplicados na hora, em ordem; um `seq` já aplicado não é aplicado de novo; a confirmação
//   (`canalRecebido`) junta numa só o que chegou na mesma volta, e um `Stop` vai ao disco antes de ser confirmado;
// - comando: segurado até `liberarComandos()` (ao abrir o app, os comandos que esperavam vêm depois da fila e das
//   saídas, e o motor tem de ter o retrato que diz quem é orquestrador de quê) e, depois, enquanto uma entrega do que
//   o serviço guardou estiver chegando (a fila vem antes dos comandos, também numa reconexão); depois, atendido com o
//   sinal de abandono, e a resposta volta ao agente pelo serviço. Um comando já respondido que chega de novo recebe a
//   mesma resposta, sem executar outra vez;
// - comandoAbandonado: aborta o que o app fazia por aquele comando (como o fim da conexão no canal do app).
// A numeração (`seq`) é de cada serviço: outro serviço (pid e subida diferentes) recomeça do 1, e a ponte recomeça
// com ele. O que era do serviço anterior não responde nem confirma no novo. Não importa nada do Electron.
import type { MensagemDoCanal } from '../../canal/servidor'
import { COMANDOS_DE_LEITURA, type EntregaDoCanal, type EventoDeComando, type EventoDoCanalParaOApp, type RespostaDeComando } from '../../../servico/protocolo'

export type DepsDaPonte = {
  aoGancho(terminal: string, evento: Record<string, unknown>): void
  aoStatusline?(terminal: string, conta: string, dados: Record<string, unknown>): void
  /** Comando de worker com a ficha já conferida pelo serviço; lança para responder com o motivo. */
  aoComando(terminal: string, mensagem: MensagemDoCanal, sinal: AbortSignal): Promise<unknown>
  /** A fila do serviço estourou e eventos deste terminal se perderam: o app relê estado e subagentes dele. */
  aoPerder?(terminal: string): void
  /** Antes de confirmar uma volta com um `Stop`: o que ele mudou vai ao disco (o serviço descarta o que foi confirmado). */
  antesDeConfirmar?(): void
  /** `canalRecebido` ao serviço `servico`: ele tira da fila até `ate`. */
  confirmar(ate: number, servico: string): void
  /** `comandoResposta` ao serviço `servico`: ele escreve ao agente e fecha a conexão dele. */
  responder(seq: number, resposta: RespostaDeComando, servico: string): void
  log?(mensagem: string): void
}

/** Quantas respostas a ponte lembra por serviço, para um comando reentregue não executar de novo. */
export const RESPOSTAS_LEMBRADAS = 200

const objeto = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const comEfeito = (corpo: Record<string, unknown>): boolean => !(COMANDOS_DE_LEITURA as readonly unknown[]).includes(corpo.comando)

type EmCurso = { abortar: AbortController; efeito: boolean; corpo: Record<string, unknown>; servico: string }

export function criarPonteDoCanal(deps: DepsDaPonte) {
  const log = deps.log ?? (() => undefined)
  /** O serviço cuja numeração vale agora (pid e subida); `null` antes do primeiro evento. */
  let servico: string | null = null
  /** O maior `seq` de gancho ou statusline aplicado deste serviço (a reentrega sem confirmação não reaplica). */
  let aplicadoAte = 0
  let confirmarAte = 0
  let confirmacaoMarcada = false
  /** Um `Stop` foi aplicado nesta volta: vai ao disco antes de o serviço o descartar. */
  let stopNaVolta = false
  /** Terminais cuja perda já foi avisada nesta volta. */
  const perdasAvisadas = new Set<string>()
  let liberada = false
  /** Entregas do serviço chegando agora (`canalEntregar` pedido e sem resposta): os comandos esperam a fila. */
  let entregas = 0
  const segurados: EventoDeComando[] = []
  const emCurso = new Map<number, EmCurso>()
  /** Respostas já dadas a comandos deste serviço, em ordem de chegada, até `RESPOSTAS_LEMBRADAS`. */
  const respondidos = new Map<number, RespostaDeComando>()
  const aoTerminarComando = new Set<() => void>()

  /**
   * Outro serviço (o anterior caiu ou foi encerrado e outro subiu): a numeração recomeça. O que o anterior mandou e
   * não foi atendido não tem mais quem espere a resposta; o que está em curso termina, mas a resposta não vai ao novo.
   */
  function noServico(chave: string): void {
    if (chave === servico) return
    if (servico !== null) log(`canal do serviço: outro serviço de terminais (${chave}); a numeração do canal recomeça`)
    servico = chave
    aplicadoAte = 0
    confirmarAte = 0
    stopNaVolta = false
    perdasAvisadas.clear()
    entregas = 0
    segurados.length = 0
    respondidos.clear()
    // Sai do mapa: um `seq` igual do serviço novo é outro comando.
    for (const c of emCurso.values()) c.abortar.abort()
    emCurso.clear()
  }

  function marcarConfirmacao(seq: number): void {
    confirmarAte = Math.max(confirmarAte, seq)
    if (confirmacaoMarcada) return
    confirmacaoMarcada = true
    queueMicrotask(() => {
      confirmacaoMarcada = false
      perdasAvisadas.clear()
      if (stopNaVolta) {
        stopNaVolta = false
        try {
          deps.antesDeConfirmar?.()
        } catch (erro) {
          log(`canal do serviço: não gravei antes de confirmar (${(erro as Error).message})`)
        }
      }
      if (servico !== null && confirmarAte > 0) deps.confirmar(confirmarAte, servico)
    })
  }

  function avisarPerda(terminal: string, n: number): void {
    if (perdasAvisadas.has(terminal)) return
    perdasAvisadas.add(terminal)
    log(`canal do serviço: ${n} evento(s) de ${terminal} se perderam com o app fora (a fila encheu); o estado e os subagentes dele vêm da tela e da transcrição`)
    deps.aoPerder?.(terminal)
  }

  function aplicar(e: Extract<EventoDoCanalParaOApp, { t: 'canal' }>): void {
    if (e.perdidos) avisarPerda(e.terminal, e.perdidos)
    if (e.seq > aplicadoAte) {
      aplicadoAte = e.seq
      try {
        if (e.tipo === 'gancho') {
          const evento = objeto(e.corpo.evento) ? e.corpo.evento : {}
          if (evento.hook_event_name === 'Stop') stopNaVolta = true
          deps.aoGancho(e.terminal, evento)
        } else if (objeto(e.corpo.dados)) deps.aoStatusline?.(e.terminal, typeof e.corpo.conta === 'string' ? e.corpo.conta : '', e.corpo.dados)
      } catch (erro) {
        log(`${e.tipo} de ${e.terminal} pelo canal do serviço: ${(erro as Error).message}`)
      }
    }
    marcarConfirmacao(e.seq)
  }

  function lembrar(seq: number, resposta: RespostaDeComando): void {
    respondidos.set(seq, resposta)
    while (respondidos.size > RESPOSTAS_LEMBRADAS) respondidos.delete(respondidos.keys().next().value as number)
  }

  function atender(e: EventoDeComando, chave: string): void {
    const abortar = new AbortController()
    const curso: EmCurso = { abortar, efeito: comEfeito(e.corpo), corpo: e.corpo, servico: chave }
    emCurso.set(e.seq, curso)
    // A hora da chegada ao serviço vai junto: o `esperar` reentregue desconta o tempo já passado (Decisão 99).
    const mensagem = { ...e.corpo, tipo: 'worker', terminal: e.terminal, recebidoEm: e.recebidoEm } as MensagemDoCanal
    let resposta: RespostaDeComando
    void (async () => {
      try {
        resposta = { ok: true, resultado: await deps.aoComando(e.terminal, mensagem, abortar.signal) }
      } catch (erro) {
        resposta = { ok: false, motivo: (erro as Error).message }
      }
      if (emCurso.get(e.seq) === curso) emCurso.delete(e.seq)
      // Do serviço anterior: ninguém espera; um `seq` igual no serviço novo é outro comando.
      if (curso.servico === servico) {
        lembrar(e.seq, resposta)
        deps.responder(e.seq, resposta, curso.servico)
      }
      for (const avisar of [...aoTerminarComando]) avisar()
    })()
  }

  /** Atende o que estava segurado, quando nada mais segura: liberada e sem entrega chegando. */
  function soltarSegurados(): void {
    if (!liberada || entregas > 0 || servico === null) return
    for (const e of segurados.splice(0)) atender(e, servico)
  }

  function comando(e: EventoDeComando): void {
    // O mesmo comando de novo (o serviço reentrega o que este app ainda não respondeu, ou a resposta ainda não chegou
    // lá): já respondido, repete a resposta; segurado ou em curso, espera. Nunca executa duas vezes.
    const ja = respondidos.get(e.seq)
    if (ja && servico !== null) {
      deps.responder(e.seq, ja, servico)
      return
    }
    if (emCurso.has(e.seq) || segurados.some((s) => s.seq === e.seq)) return
    segurados.push(e)
    soltarSegurados()
  }

  function abandonado(seq: number): void {
    const i = segurados.findIndex((s) => s.seq === seq)
    if (i >= 0) segurados.splice(i, 1)
    emCurso.get(seq)?.abortar.abort()
  }

  const comEfeitoEmCurso = (): number => [...emCurso.values()].filter((c) => c.efeito).length

  return {
    /** Um evento do canal vindo do serviço `servicoDoEvento` (pid e subida), pelo cliente. */
    receber(e: EventoDoCanalParaOApp, servicoDoEvento: string): void {
      noServico(servicoDoEvento)
      if (e.t === 'canal') aplicar(e)
      else if (e.t === 'comando') comando(e)
      else abandonado(e.seq)
    },
    /** O app pediu ao serviço o que ele guardou (`canalEntregar`): os comandos esperam a fila chegar. */
    entregando(servicoDaEntrega: string): void {
      noServico(servicoDaEntrega)
      entregas += 1
    },
    /**
     * A resposta de `canalEntregar` chegou (ou o pedido falhou, `null`): tudo o que veio antes dela já foi aplicado.
     * Confirma até `ate`, avisa os terminais com eventos perdidos que não vieram em nenhum evento (todos os deles
     * caíram da fila) e solta os comandos segurados.
     */
    entregue(entrega: EntregaDoCanal | null, servicoDaEntrega: string): void {
      if (servicoDaEntrega !== servico) return
      entregas = Math.max(0, entregas - 1)
      if (entrega) {
        for (const [terminal, n] of Object.entries(entrega.perdidos)) avisarPerda(terminal, n)
        if (entrega.ate > 0) marcarConfirmacao(entrega.ate)
      }
      soltarSegurados()
    },
    /** Os comandos que esperavam podem ser atendidos (o app aplicou a fila e as saídas, e o motor tem o retrato). */
    liberarComandos(): void {
      liberada = true
      soltarSegurados()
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
