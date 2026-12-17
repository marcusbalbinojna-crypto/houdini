// Contadores de desempenho do processo principal (mapa dos travamentos, seção 3.2). O log() do app vai só ao console,
// que o app instalado não tem: sem isto, um travamento passado não deixa rastro. A cada 10 s, uma linha JSON em
// `userData/desempenho.jsonl`: o atraso do event loop (p50, p99, máximo), a utilização dele, quantas vezes rodaram e
// quanto somaram as partes que mais pesam, o tamanho do último envio do estado e a soma dos envios na janela (o que de
// fato sai pelo IPC: só as partes que mudaram, ou o estado inteiro que a tela pede ao abrir), os ganchos recebidos,
// os terminais e o que a tela mandou. O custo é o do histograma do Node, de somas e de contagens: nada de serializar o estado de novo.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { type EventLoopUtilization, monitorEventLoopDelay, performance } from 'node:perf_hooks'
import type { Lenta } from './paradas/marcador'

export const ARQUIVO_DO_DESEMPENHO = 'desempenho.jsonl'
/** Passou disto: o antigo vira `.1` (um só), como o diário dos avisos. Uma linha tem cerca de 600 bytes: ~18 h por arquivo. */
export const LIMITE_DO_DESEMPENHO = 4 * 1024 * 1024
export const INTERVALO_DO_DESEMPENHO_MS = 10_000

/** As partes do main medidas uma a uma: a vez e o tempo somado na janela. */
export const PARTES = ['recalcular', 'lerProjeto', 'emitirEstado', 'atualizarLigacoes'] as const
export type Parte = (typeof PARTES)[number]

/** O que a tela manda a cada 10 s (canal `desempenho.tela`): longtasks, eventos recebidos e o tempo até o quadro. */
export type RelatoDaTela = {
  longtasks: number
  msLongtasks: number
  maiorLongtask: number
  estados: number
  conversas: number
  /** Soma do tempo entre a chegada de um `estado` e o próximo quadro pintado (cópia da ponte, render do React e pintura). */
  msAteOQuadro: number
  /**
   * Mapa do congelamento, seção 5 A: o `document.visibilityState` da tela na hora do relato. Ausente no relato antigo
   * (preload de antes desta versão).
   */
  visibilidade?: VisibilidadeDaTela
  /**
   * Quadros pintados no intervalo, entre os pedidos a cada `estado` (o tempo zero confundia "nenhum pedido" com
   * "nenhum quadro"). Ausente no relato antigo.
   */
  quadros?: number
}

export type VisibilidadeDaTela = 'visible' | 'hidden'
const VISIBILIDADES: readonly string[] = ['visible', 'hidden'] satisfies VisibilidadeDaTela[]

const CAMPOS_DA_TELA = ['longtasks', 'msLongtasks', 'maiorLongtask', 'estados', 'conversas', 'msAteOQuadro'] as const
/** Teto de cada número que a tela manda: o relato vem de fora do main e não pode virar uma linha absurda. */
const TETO_DA_TELA = 10_000_000

const numeroValido = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

/**
 * Relato da tela conferido: números finitos, não negativos e com teto. A visibilidade e os quadros são opcionais (o
 * relato antigo não os tem), mas, presentes, têm de ter a forma certa. Qualquer outra forma vira nulo (descartado).
 */
export function relatoValido(valor: unknown): RelatoDaTela | null {
  if (!valor || typeof valor !== 'object') return null
  const v = valor as Record<string, unknown>
  const relato = {} as RelatoDaTela
  for (const campo of CAMPOS_DA_TELA) {
    const n = v[campo]
    if (!numeroValido(n)) return null
    relato[campo] = Math.min(n, TETO_DA_TELA)
  }
  if (v.visibilidade !== undefined) {
    if (typeof v.visibilidade !== 'string' || !VISIBILIDADES.includes(v.visibilidade)) return null
    relato.visibilidade = v.visibilidade as VisibilidadeDaTela
  }
  if (v.quadros !== undefined) {
    if (!numeroValido(v.quadros)) return null
    relato.quadros = Math.min(v.quadros, TETO_DA_TELA)
  }
  return relato
}

const umaCasa = (n: number): number => Math.round(n * 10) / 10

type Medida = { vezes: number; ms: number }

export type OpcoesDoDesempenho = {
  /** Onde gravar. Nulo: só conta (testes). */
  arquivo: string | null
  /** Terminais vivos e trabalhando agora. Sem ela, a linha não leva os terminais. */
  terminais?: () => { vivos: number; trabalhando: number }
  /**
   * As operações marcadas do main (`paradas/marcador.ts`) que passaram de 1 s na janela, as maiores primeiro; quem
   * chama zera a lista ao entregar. A linha só leva o campo quando há alguma: o normal é não ter.
   */
  lentas?: () => Lenta[]
  limite?: number
  intervaloMs?: number
  agora?: () => number
}

export function criarDesempenho(opcoes: OpcoesDoDesempenho) {
  function lentasDaJanela(): { lentas?: Lenta[] } {
    const lentas = opcoes.lentas?.() ?? []
    return lentas.length ? { lentas: [...lentas].sort((a, b) => b.ms - a.ms) } : {}
  }
  const limite = opcoes.limite ?? LIMITE_DO_DESEMPENHO
  const intervalo = opcoes.intervaloMs ?? INTERVALO_DO_DESEMPENHO_MS
  const agora = opcoes.agora ?? Date.now
  const atraso = monitorEventLoopDelay({ resolution: 10 })
  let utilizacao: EventLoopUtilization = performance.eventLoopUtilization()
  let medidas = new Map<Parte, Medida>()
  let ganchos = 0
  let bytesDoEstado: number | null = null
  let bytesNaJanela = 0
  let tela: RelatoDaTela | null = null
  let relogio: ReturnType<typeof setInterval> | null = null

  function somar(parte: Parte, ms: number): void {
    const m = medidas.get(parte)
    if (m) {
      m.vezes += 1
      m.ms += ms
    } else medidas.set(parte, { vezes: 1, ms })
  }

  /** Monta a linha da janela que fechou e zera as contagens para a próxima. */
  function linha(): Record<string, unknown> {
    const ms = (ns: number) => umaCasa(ns / 1e6)
    const elu = performance.eventLoopUtilization(utilizacao)
    utilizacao = performance.eventLoopUtilization()
    const partes: Record<string, { vezes: number; ms: number }> = {}
    for (const parte of PARTES) {
      const m = medidas.get(parte)
      partes[parte] = { vezes: m?.vezes ?? 0, ms: umaCasa(m?.ms ?? 0) }
    }
    const resultado: Record<string, unknown> = {
      em: new Date(agora()).toISOString(),
      // Sem amostra (janela curta demais), o histograma devolve NaN e um máximo zerado: vale zero.
      atraso: { p50: ms(atraso.percentile(50) || 0), p99: ms(atraso.percentile(99) || 0), max: ms(atraso.max || 0) },
      utilizacao: umaCasa(elu.utilization * 100),
      partes,
      bytesDoEstado,
      bytesNaJanela,
      ganchos,
      ...(opcoes.terminais ? { terminais: opcoes.terminais() } : {}),
      ...lentasDaJanela(),
      tela
    }
    atraso.reset()
    medidas = new Map()
    bytesNaJanela = 0
    ganchos = 0
    tela = null
    return resultado
  }

  function gravar(registro: Record<string, unknown>): void {
    const arquivo = opcoes.arquivo
    if (!arquivo) return
    try {
      mkdirSync(dirname(arquivo), { recursive: true })
      if (existsSync(arquivo) && statSync(arquivo).size > limite) renameSync(arquivo, `${arquivo}.1`)
      appendFileSync(arquivo, `${JSON.stringify(registro)}\n`)
    } catch {
      // O arquivo é ajuda para diagnosticar: disco cheio ou arquivo preso não seguram o app.
    }
  }

  return {
    /** Roda `fn` medindo o tempo, que soma na `parte`. */
    medir<T>(parte: Parte, fn: () => T): T {
      const inicio = performance.now()
      try {
        return fn()
      } finally {
        somar(parte, performance.now() - inicio)
      }
    },
    /** Uma vez da `parte`, com o tempo já medido por quem chamou (partes com espera no meio, como as ligações). */
    somar,
    /**
     * Um envio do estado à tela: o tamanho do que saiu (as partes que mudaram, ou o estado inteiro), somado dos textos
     * que o motor já montou para comparar.
     */
    estadoEmitido(tamanho: number): void {
      bytesDoEstado = tamanho
      bytesNaJanela += tamanho
    },
    gancho(): void {
      ganchos += 1
    },
    /** O relato mais recente da tela vai na próxima linha. */
    daTela(relato: RelatoDaTela): void {
      tela = relato
    },
    linha,
    iniciar(): void {
      if (relogio) return
      atraso.enable()
      utilizacao = performance.eventLoopUtilization()
      relogio = setInterval(() => gravar(linha()), intervalo)
      relogio.unref?.()
    },
    parar(): void {
      if (relogio) clearInterval(relogio)
      relogio = null
      atraso.disable()
    }
  }
}

export type Desempenho = ReturnType<typeof criarDesempenho>
