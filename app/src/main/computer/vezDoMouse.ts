// A vez do mouse e do teclado reais (DESIGN_COMPUTER_USE_NO_APP, C11, C12, Decisão 134): uma por app. Só uma sessão
// por vez manda clique, tecla, arrasto ou rolagem reais; as outras esperam na fila, por ordem de pedido, até 2 min,
// e então recebem "ocupado" com quem tem a vez. A vez vale até `soltar` ou até 5 s sem novo pedido do mesmo terminal
// (o servidor pede a cada ação real e, enquanto uma ação demora, renova a cada 2 s com `renovar`, que nunca entra na
// fila). Leitura e ações por elemento em segundo plano não entram na fila.
import type { DonoDoMouse } from '@shared/computer'

/** Quanto um pedido espera na fila (C11). */
export const ESPERA_NA_FILA_MS = 2 * 60_000
/** A vez cai sozinha sem novo pedido do dono (servidor morto sem soltar). */
export const FOLGA_DA_VEZ_MS = 5_000

export type RespostaDaVez = { vez: 'concedida' | 'ocupado' | 'parado'; quem?: string }

/** Ferramentas que mandam entrada real (C11): `real_*` e `screen_*`, menos a captura. */
export const ehEntradaReal = (ferramenta: unknown): boolean =>
  typeof ferramenta === 'string' && (ferramenta.startsWith('real_') || (ferramenta.startsWith('screen_') && ferramenta !== 'screen_capture'))

type Agendar = (fazer: () => void, ms: number) => () => void
const agendarPadrao: Agendar = (fazer, ms) => {
  const t = setTimeout(fazer, ms)
  t.unref?.()
  return () => clearTimeout(t)
}

export type DepsDaVez = {
  agendar?: Agendar
  esperaMs?: number
  folgaMs?: number
  /** Quem tem a vez mudou (a faixa, C12, e o ícone da bandeja). */
  aoMudar?(dono: DonoDoMouse | null): void
}

type NaFila = { sessao: string; quem: string; responder(r: RespostaDaVez): void; cancelar: () => void }

export function criarVezDoMouse(deps: DepsDaVez = {}) {
  const agendar = deps.agendar ?? agendarPadrao
  const espera = deps.esperaMs ?? ESPERA_NA_FILA_MS
  const folga = deps.folgaMs ?? FOLGA_DA_VEZ_MS
  let dono: (DonoDoMouse & { cancelarFolga: () => void }) | null = null
  const fila: NaFila[] = []

  const avisar = (): void => deps.aoMudar?.(dono ? { sessao: dono.sessao, quem: dono.quem } : null)

  /** Dá a vez (ou renova a do dono): a folga recomeça. */
  function conceder(sessao: string, quem: string): void {
    const mudouDeDono = dono?.sessao !== sessao
    dono?.cancelarFolga()
    dono = { sessao, quem, cancelarFolga: () => undefined }
    const atual = dono
    atual.cancelarFolga = agendar(() => {
      if (dono === atual) liberar()
    }, folga)
    if (mudouDeDono) avisar()
  }

  /** A vez fica livre: passa ao primeiro da fila, se houver. */
  function liberar(): void {
    dono?.cancelarFolga()
    dono = null
    const proximo = fila.shift()
    if (!proximo) return avisar()
    proximo.cancelar()
    conceder(proximo.sessao, proximo.quem)
    proximo.responder({ vez: 'concedida' })
  }

  function tirarDaFila(pegar: (n: NaFila) => boolean, resposta: (n: NaFila) => RespostaDaVez): void {
    for (const n of fila.filter(pegar)) {
      fila.splice(fila.indexOf(n), 1)
      n.cancelar()
      n.responder(resposta(n))
    }
  }

  return {
    /**
     * Pedido da vez pelo servidor. Livre ou já do mesmo terminal: concede (e renova a folga). Ocupada: entra na fila e
     * responde quando chegar a vez, ou "ocupado" em 2 min. Ferramenta que não é entrada real: concede sem entrar.
     * `renovar` (A3): o servidor segura a vez durante uma ação real longa; ocupada por outro, responde "ocupado" na
     * hora, sem entrar na fila (a ação em curso já está no ar).
     */
    pedir(sessao: string, quem: string, o: { ferramenta?: unknown; sinal?: AbortSignal; renovar?: boolean } = {}): Promise<RespostaDaVez> {
      if (o.ferramenta !== undefined && !ehEntradaReal(o.ferramenta)) return Promise.resolve({ vez: 'concedida' })
      if (!dono || dono.sessao === sessao) {
        conceder(sessao, quem)
        return Promise.resolve({ vez: 'concedida' })
      }
      if (o.renovar) return Promise.resolve({ vez: 'ocupado', quem: dono.quem })
      if (o.sinal?.aborted) return Promise.resolve({ vez: 'ocupado', quem: dono.quem })
      return new Promise<RespostaDaVez>((resolve) => {
        const n: NaFila = { sessao, quem, responder: resolve, cancelar: () => undefined }
        const cancelarEspera = agendar(() => tirarDaFila((x) => x === n, () => ({ vez: 'ocupado', quem: dono?.quem ?? '' })), espera)
        const aoAbortar = (): void => tirarDaFila((x) => x === n, () => ({ vez: 'ocupado', quem: dono?.quem ?? '' }))
        o.sinal?.addEventListener('abort', aoAbortar, { once: true })
        n.cancelar = () => {
          cancelarEspera()
          o.sinal?.removeEventListener('abort', aoAbortar)
        }
        fila.push(n)
      })
    },
    /** O servidor terminou a ação real e não tem outra na fila dele (ou saiu). */
    soltar(sessao: string): void {
      if (dono?.sessao === sessao) liberar()
    },
    /** Sessão encerrada: sai da fila e larga a vez. */
    encerrou(sessao: string): void {
      tirarDaFila((n) => n.sessao === sessao, () => ({ vez: 'parado' }))
      if (dono?.sessao === sessao) liberar()
    },
    /** O "Parar" de uma sessão tira a vez dela, e os pedidos dela na fila respondem "parado" (C10). */
    parar(sessao: string): void {
      tirarDaFila((n) => n.sessao === sessao, () => ({ vez: 'parado' }))
      if (dono?.sessao === sessao) liberar()
    },
    /** O "Parar tudo" esvazia a fila respondendo "parado" e tira a vez de quem tem. */
    pararTudo(): void {
      tirarDaFila(() => true, () => ({ vez: 'parado' }))
      if (dono) {
        dono.cancelarFolga()
        dono = null
        avisar()
      }
    },
    dono: (): DonoDoMouse | null => (dono ? { sessao: dono.sessao, quem: dono.quem } : null),
    /** Quantos esperam na fila (para o teste e o log). */
    naFila: (): string[] => fila.map((n) => n.sessao)
  }
}

export type VezDoMouse = ReturnType<typeof criarVezDoMouse>
