// Leitura incremental das transcrições do Claude Code e dos arquivos de sessão do Codex (Decisão 52). Roda dentro da
// thread (`varredura.ts`); não guarda estado: recebe o deslocamento e devolve as respostas compactas e o novo
// deslocamento. Só lê até o último fim de linha: a linha sendo gravada fica para a próxima leitura (AT-U03).
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { chaveDePreco } from '@shared/precos'
import {
  type LeituraDeCota,
  type RespostaLida,
  type TotaisDoCodex,
  cotaDoCodex,
  deltaDoCodex,
  ehZero,
  entradaTotal,
  hashCurto,
  respostaDoClaude,
  totaisDoCodex
} from '@shared/uso'

const PEDACO = 2 * 1024 * 1024

export type PercursoDeLinhas = {
  existe: boolean
  /** O arquivo encolheu (trocado ou cortado): a leitura recomeçou do zero. */
  trocado: boolean
  deslocamento: number
  tamanho: number
  mtimeMs: number
  bytes: number
}

/**
 * Percorre as linhas completas de `caminho` a partir de `deslocamento`, em pedaços de 2 MiB, chamando `aoLer` com
 * cada linha e o deslocamento em bytes do começo dela. Para no último '\n', ou depois de `limite` bytes (o resto fica
 * para a próxima leitura: a linha principal nunca recebe um lote enorme de uma vez, M16).
 */
export function percorrerLinhas(caminho: string, deslocamento: number, aoLer: (linha: string, inicio: number) => void, limite = Number.POSITIVE_INFINITY): PercursoDeLinhas {
  let info: ReturnType<typeof statSync>
  try {
    info = statSync(caminho)
  } catch {
    return { existe: false, trocado: false, deslocamento, tamanho: 0, mtimeMs: 0, bytes: 0 }
  }
  const tamanho = Number(info.size)
  const trocado = tamanho < deslocamento
  let pos = trocado ? 0 : deslocamento
  const inicioDaLeitura = pos
  if (pos >= tamanho) return { existe: true, trocado, deslocamento: pos, tamanho, mtimeMs: Number(info.mtimeMs), bytes: 0 }
  const fd = openSync(caminho, 'r')
  try {
    let resto = Buffer.alloc(0)
    let restoInicio = pos
    let lido = pos
    while (lido < tamanho) {
      const quanto = Math.min(PEDACO, tamanho - lido)
      const buf = Buffer.allocUnsafe(quanto)
      const n = readSync(fd, buf, 0, quanto, lido)
      if (n <= 0) break
      lido += n
      const dados = resto.length ? Buffer.concat([resto, buf.subarray(0, n)]) : buf.subarray(0, n)
      const base = resto.length ? restoInicio : lido - n
      let inicio = 0
      for (;;) {
        const fim = dados.indexOf(0x0a, inicio)
        if (fim < 0) break
        const linha = dados.toString('utf8', inicio, fim)
        if (linha.trim()) aoLer(linha, base + inicio)
        inicio = fim + 1
      }
      resto = Buffer.from(dados.subarray(inicio))
      restoInicio = base + inicio
      pos = restoInicio
      if (lido - inicioDaLeitura >= limite) break
    }
    return { existe: true, trocado, deslocamento: pos, tamanho, mtimeMs: Number(info.mtimeMs), bytes: pos - inicioDaLeitura }
  } finally {
    closeSync(fd)
  }
}

export type PedidoDeLeitura = {
  tipo: 'claude' | 'codex'
  caminho: string
  deslocamento: number
  /** Codex: o acumulado contado até o deslocamento (base da diferença) e o modelo em uso nele. */
  baseCodex?: TotaisDoCodex | null
  modeloCodex?: string | null
  /** Codex: a conta da cota lida deste arquivo (`codex:<CODEX_HOME>`). */
  conta?: string
  /** Bytes no máximo nesta leitura (o serviço pede o resto em seguida). */
  limite?: number
}

export type LeituraFeita = PercursoDeLinhas & {
  tipo: 'claude' | 'codex'
  caminho: string
  respostas: RespostaLida[]
  /** Linhas que não são JSON. */
  ruins: number
  baseCodex: TotaisDoCodex | null
  modeloCodex: string | null
  /** Codex: o `rate_limits` mais recente deste trecho. */
  cota: LeituraDeCota | null
}

export function lerArquivo(p: PedidoDeLeitura): LeituraFeita {
  const respostas: RespostaLida[] = []
  let ruins = 0
  let base = p.baseCodex ?? null
  let modelo = p.modeloCodex ?? null
  let cota = null as LeituraDeCota | null
  const percurso = percorrerLinhas(p.caminho, p.deslocamento, (linha, inicio) => {
    // Filtro barato antes do JSON.parse: só interessa resposta do assistente (Claude) ou evento de uso (Codex).
    if (p.tipo === 'claude' && !linha.includes('"assistant"')) return
    if (p.tipo === 'codex' && !linha.includes('"token_count"') && !linha.includes('"turn_context"')) return
    let j: Record<string, unknown>
    try {
      j = JSON.parse(linha)
    } catch {
      ruins += 1
      return
    }
    if (p.tipo === 'claude') {
      const r = respostaDoClaude(j)
      if (r) respostas.push(r)
      return
    }
    const payload = (j?.payload ?? {}) as Record<string, unknown>
    if (j?.type === 'turn_context' && typeof payload.model === 'string') {
      modelo = payload.model
      return
    }
    if (j?.type !== 'event_msg' || payload.type !== 'token_count') return
    const ts = Date.parse(String(j.timestamp)) || 0
    const lida = cotaDoCodex(payload.rate_limits, ts, p.conta ?? 'codex:~/.codex', p.caminho)
    if (lida && (!cota || lida.lidaEm >= cota.lidaEm)) cota = lida
    const info = (payload.info ?? null) as Record<string, unknown> | null
    const totais = totaisDoCodex(info?.total_token_usage)
    if (!totais) return
    const { soma, base: nova } = deltaDoCodex(base, totais)
    base = nova
    if (ehZero(soma)) return
    // A faixa de contexto longo vai pela entrada desta chamada (o `last_token_usage`).
    const ultima = totaisDoCodex(info?.last_token_usage)
    const chave = chaveDePreco(modelo ?? 'codex (modelo desconhecido)', ultima ? ultima.entrada : entradaTotal(soma))
    respostas.push({ hash: hashCurto(`codex:${p.caminho}:${inicio}`), ts, modelo: chave, tokens: soma })
  }, p.limite)
  // Arquivo trocado: a base do Codex recomeça junto com a leitura.
  if (percurso.trocado && p.tipo === 'codex' && p.baseCodex) {
    return { ...lerArquivo({ ...p, deslocamento: 0, baseCodex: null, modeloCodex: null }), trocado: true }
  }
  return { ...percurso, tipo: p.tipo, caminho: p.caminho, respostas, ruins, baseCodex: base, modeloCodex: modelo, cota }
}
