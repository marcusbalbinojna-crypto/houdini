// O que o main está fazendo agora, num pedaço de memória que a thread do vigia lê mesmo com o main parado. As paradas
// longas de hoje (36 s às 17:16Z de 17/12, com 23 GB livres) não aparecem nas `partes` do desempenho.jsonl: o que
// segurou o main não estava medido. Cada operação síncrona suspeita roda dentro de `emCurso(nome, fn)`; o main também
// bate o coração a cada 250 ms (`bater`). Quando o coração some, a thread (`vigia.ts`) lê o nome em curso e grava.
//
// Layout do SharedArrayBuffer (seqlock: o número de sequência fica ímpar enquanto o main escreve):
//   Int32[0] sequência · Int32[1] bytes do nome · BigInt64 em 8: a última batida (ms) · BigInt64 em 16: desde quando
//   o nome está posto (ms) · do byte 24 em diante: o nome em UTF-8, até `BYTES_DO_NOME`.
import { performance } from 'node:perf_hooks'

export const BYTES_DO_NOME = 240
const INICIO_DO_NOME = 24
const TAMANHO = INICIO_DO_NOME + BYTES_DO_NOME

/** Operação marcada que passou do limite (só a parte síncrona dela): vai para a linha do desempenho, se ligada. */
export type Lenta = { nome: string; ms: number }

/** A operação que o main marcou por último e desde quando (ms do relógio de parede); nome vazio: nenhuma. */
export type EmCurso = { nome: string; desde: number }

const MAX_LENTAS = 20

function vistas(buffer: SharedArrayBuffer) {
  return {
    i32: new Int32Array(buffer, 0, 2),
    tempos: new BigInt64Array(buffer, 8, 2),
    bytes: new Uint8Array(buffer, INICIO_DO_NOME, BYTES_DO_NOME)
  }
}

export type OpcoesDoMarcador = {
  buffer?: SharedArrayBuffer
  /** Relógio de parede (ms), o mesmo que a thread usa para ver o atraso. */
  agora?: () => number
  /** A partir de quanto uma operação marcada entra em `tomarLentas`. */
  limiteDeLentaMs?: number
}

export function criarMarcador(opcoes: OpcoesDoMarcador = {}) {
  const buffer = opcoes.buffer ?? new SharedArrayBuffer(TAMANHO)
  const agora = opcoes.agora ?? Date.now
  const limite = opcoes.limiteDeLentaMs ?? 1_000
  const { i32, tempos, bytes } = vistas(buffer)
  const codificador = new TextEncoder()
  const rascunho = new Uint8Array(BYTES_DO_NOME)
  let atual: EmCurso = { nome: '', desde: agora() }
  let lentas: Lenta[] = []

  function escrever(e: EmCurso): void {
    // `encodeInto` corta na fronteira de caractere quando o nome passa do espaço.
    const { written } = codificador.encodeInto(e.nome, rascunho)
    Atomics.add(i32, 0, 1)
    bytes.set(rascunho.subarray(0, written))
    Atomics.store(i32, 1, written)
    Atomics.store(tempos, 1, BigInt(Math.round(e.desde)))
    Atomics.add(i32, 0, 1)
    atual = e
  }

  function guardarLenta(nome: string, ms: number): void {
    lentas.push({ nome, ms: Math.round(ms * 10) / 10 })
    // Fica com as maiores: numa janela ruim, o que interessa é o que mais segurou.
    if (lentas.length > MAX_LENTAS) lentas = lentas.sort((a, b) => b.ms - a.ms).slice(0, MAX_LENTAS)
  }

  return {
    buffer,
    /**
     * Roda `fn` com `nome` marcado como a operação em curso e devolve o marcado antes ao sair (marcas aninhadas valem).
     * Com `fn` assíncrona, vale só a parte síncrona até o primeiro `await`: é ela que pode segurar o main.
     */
    emCurso<T>(nome: string, fn: () => T): T {
      const anterior = atual
      escrever({ nome, desde: agora() })
      const inicio = performance.now()
      try {
        return fn()
      } finally {
        const ms = performance.now() - inicio
        if (ms >= limite) guardarLenta(nome, ms)
        escrever(anterior.nome ? anterior : { nome: '', desde: agora() })
      }
    },
    /** O main está vivo agora. Chamada por um timer do main: se ela não vem, o main está parado. */
    bater(): void {
      Atomics.store(tempos, 0, BigInt(Math.round(agora())))
    },
    /** As operações marcadas que passaram do limite desde a última chamada (as maiores, até 20), e zera. */
    tomarLentas(): Lenta[] {
      const r = lentas
      lentas = []
      return r
    },
    atual: (): EmCurso => atual
  }
}

export type Marcador = ReturnType<typeof criarMarcador>

/** Leitura do lado da thread: a última batida do main (0 = ainda não bateu) e a operação em curso. */
export function lerDoBuffer(buffer: SharedArrayBuffer): { batida: number; emCurso: EmCurso } {
  const { i32, tempos, bytes } = vistas(buffer)
  const decodificador = new TextDecoder()
  const batida = Number(Atomics.load(tempos, 0))
  for (let tentativa = 0; tentativa < 50; tentativa += 1) {
    const antes = Atomics.load(i32, 0)
    if (antes % 2 !== 0) continue
    const n = Math.min(Atomics.load(i32, 1), BYTES_DO_NOME)
    const copia = bytes.slice(0, n)
    const desde = Number(Atomics.load(tempos, 1))
    if (Atomics.load(i32, 0) === antes) return { batida, emCurso: { nome: decodificador.decode(copia), desde } }
  }
  return { batida, emCurso: { nome: '(escrevendo)', desde: 0 } }
}

/** O marcador do processo: os módulos do main marcam aqui, e `iniciar.ts` passa o buffer dele à thread do vigia. */
export const marcador = criarMarcador()

/** Atalho para `marcador.emCurso`. */
export const emCurso = <T,>(nome: string, fn: () => T): T => marcador.emCurso(nome, fn)
