// O que um worker do app está fazendo agora: a primeira frase da última mensagem de texto dele, lida da transcrição
// do Claude Code (~/.claude/projects/<pasta>/<id>.jsonl). Só a cauda na primeira vez e, depois, só os bytes novos;
// entre duas conferências do mesmo arquivo há um intervalo mínimo, para o retrato não fazer `stat` a cada ciclo.
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { primeiraFrase } from '@shared/resumoDoWorker'
import { entradaDaLinha } from './transcricaoDoApp'

/** Primeira leitura: o fim do arquivo basta, a mensagem que interessa é das últimas. */
export const CAUDA_DO_AGORA = 256 * 1024
/** Um arquivo é conferido de novo no máximo a cada tanto. */
export const INTERVALO_DO_AGORA_MS = 2_000
/** Transcrições lembradas ao mesmo tempo (os workers vivos). */
const LEMBRADAS = 32

/**
 * O texto da última mensagem do agente com texto num trecho de transcrição, nulo se não há. Subagente, mensagem que
 * o Claude Code injeta e resumo de compactação ficam de fora (as mesmas regras do chat, `entradaDaLinha`).
 */
export function ultimoTextoDoAgente(conteudo: string): string | null {
  let ultimo: string | null = null
  for (const linha of conteudo.split('\n')) {
    if (!linha.includes('"assistant"')) continue
    const entrada = entradaDaLinha(linha)
    if (entrada?.papel === 'assistant' && entrada.texto.trim()) ultimo = entrada.texto
  }
  return ultimo
}

/** `pular`: a leitura começou no meio do arquivo e a primeira linha, que veio pela metade, ainda não terminou. */
type Lida = { posicao: number; resto: Buffer; pular: boolean; frase: string | null; conferidaEm: number }

function lerTrecho(caminho: string, inicio: number, fim: number): Buffer {
  const buffer = Buffer.alloc(fim - inicio)
  const fd = openSync(caminho, 'r')
  try {
    let lidos = 0
    while (lidos < buffer.length) {
      const n = readSync(fd, buffer, lidos, buffer.length - lidos, inicio + lidos)
      if (n <= 0) break
      lidos += n
    }
    return lidos < buffer.length ? buffer.subarray(0, lidos) : buffer
  } finally {
    closeSync(fd)
  }
}

export function criarLeitorDoAgora(opcoes: { caudaBytes?: number; intervaloMs?: number; agora?: () => number } = {}) {
  const cauda = opcoes.caudaBytes ?? CAUDA_DO_AGORA
  const intervalo = opcoes.intervaloMs ?? INTERVALO_DO_AGORA_MS
  const agora = opcoes.agora ?? Date.now
  const lidas = new Map<string, Lida>()

  function lembrar(caminho: string, lida: Lida): void {
    lidas.delete(caminho)
    lidas.set(caminho, lida)
    while (lidas.size > LEMBRADAS) lidas.delete(lidas.keys().next().value as string)
  }

  /** Lê o que entrou desde a última vez; a frase só troca quando os bytes novos trazem texto do agente. */
  function atualizar(caminho: string, lida: Lida | undefined): Lida {
    let tamanho: number
    try {
      tamanho = statSync(caminho).size
    } catch {
      // A transcrição ainda não existe (a sessão acabou de abrir) ou sumiu: sem frase, sem erro.
      return { posicao: 0, resto: Buffer.alloc(0), pular: false, frase: null, conferidaEm: agora() }
    }
    // Primeira vez, arquivo que encolheu (reescrito) ou que cresceu demais entre duas leituras: recomeça pela cauda.
    let atual = lida
    if (!atual || tamanho < atual.posicao || tamanho - atual.posicao > cauda) {
      const posicao = Math.max(0, tamanho - cauda)
      atual = { posicao, resto: Buffer.alloc(0), pular: posicao > 0, frase: null, conferidaEm: 0 }
    }
    atual.conferidaEm = agora()
    if (tamanho <= atual.posicao) return atual
    const novos = lerTrecho(caminho, atual.posicao, tamanho)
    atual.posicao += novos.length
    let bytes = atual.resto.length ? Buffer.concat([atual.resto, novos]) : novos
    if (atual.pular) {
      const quebra = bytes.indexOf(0x0a)
      bytes = quebra < 0 ? Buffer.alloc(0) : bytes.subarray(quebra + 1)
      atual.pular = quebra < 0
    }
    const ultimaQuebra = bytes.lastIndexOf(0x0a)
    // Copiado: o resto não segura o buffer inteiro da leitura na memória.
    atual.resto = Buffer.from(bytes.subarray(ultimaQuebra + 1))
    if (ultimaQuebra >= 0) {
      const texto = ultimoTextoDoAgente(bytes.subarray(0, ultimaQuebra).toString('utf8'))
      const frase = texto === null ? null : primeiraFrase(texto)
      if (frase) atual.frase = frase
    }
    return atual
  }

  return {
    /** A frase de agora da transcrição em `caminho`; nula sem texto do agente. Nunca lança: falha de disco é nula. */
    ler(caminho: string): string | null {
      const lida = lidas.get(caminho)
      if (lida && agora() - lida.conferidaEm < intervalo) return lida.frase
      try {
        const atual = atualizar(caminho, lida)
        lembrar(caminho, atual)
        return atual.frase
      } catch {
        lidas.delete(caminho)
        return null
      }
    },
    /** A sessão encerrou: a próxima leitura (se ela voltar) recomeça pela cauda. */
    esquecer(caminho: string): void {
      lidas.delete(caminho)
    }
  }
}

export type LeitorDoAgora = ReturnType<typeof criarLeitorDoAgora>
