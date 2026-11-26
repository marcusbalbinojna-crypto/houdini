// Leitura incremental das transcrições do Claude Code e dos arquivos de sessão do Codex (Decisão 52). Roda dentro da
// thread (`varredura.ts`); não guarda estado: recebe o deslocamento e devolve as respostas compactas e o novo
// deslocamento. Só lê até o último fim de linha: a linha sendo gravada fica para a próxima leitura (AT-U03). Uma linha
// maior que a leitura é atravessada na mesma leitura, nunca prende o deslocamento (R5).
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { type Formato, faltasNaRespostaDoClaude, faltasNoRateLimitsDoCodex, faltasNoTokenCount, faltasNoTurnContext } from '@shared/formatos'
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
/**
 * Maior linha montada na memória da thread (R5). A maior resposta real medida nesta máquina tem 321 KiB (Claude) e
 * 3,4 KiB (Codex, `token_count`): folga de 50 vezes. Linha maior é atravessada sem ser montada.
 */
export const LINHA_MAXIMA = 16 * 1024 * 1024

/** O filtro barato de cada tipo, feito nos bytes antes de decodificar: só interessa resposta ou evento de uso. */
const MARCAS = { claude: ['"assistant"'], codex: ['"token_count"', '"turn_context"'] } as const

export type PercursoDeLinhas = {
  existe: boolean
  /** O arquivo encolheu (trocado ou cortado): a leitura recomeçou do zero. */
  trocado: boolean
  deslocamento: number
  tamanho: number
  mtimeMs: number
  bytes: number
  /** Linhas maiores que `linhaMaxima` atravessadas sem leitura que tinham alguma das marcas (ou qualquer uma, sem marcas). */
  longas: number
}

export type OpcoesDoPercurso = {
  /** Depois de tantos bytes, para no próximo fim de linha (o resto fica para a próxima leitura, M16). */
  limite?: number
  /** Linha maior que isto é atravessada sem ser montada (padrão `LINHA_MAXIMA`). */
  linhaMaxima?: number
  /** Só as linhas com alguma destas marcas vão para `aoLer`. */
  marcas?: readonly string[]
  /** Bytes por leitura do disco (padrão 2 MiB; quem para cedo, como a leitura do começo, pede menos). */
  pedaco?: number
}

/**
 * Percorre as linhas completas de `caminho` a partir de `deslocamento`, chamando `aoLer` com cada linha e o
 * deslocamento em bytes do começo dela; `aoLer` devolve `true` para parar logo depois daquela linha. Para no último
 * '\n', ou no primeiro fim de linha depois de `limite` bytes: a linha principal nunca recebe um lote enorme de uma vez
 * (M16), e uma linha maior que o limite é lida até o fim na mesma leitura, nunca deixa o deslocamento parado (R5).
 * Linha maior que `linhaMaxima` é atravessada sem ser montada e só é contada em `longas` se tinha alguma das marcas.
 */
export function percorrerLinhas(
  caminho: string,
  deslocamento: number,
  aoLer: (linha: string, inicio: number) => boolean | void,
  opcoes: OpcoesDoPercurso = {}
): PercursoDeLinhas {
  const limite = opcoes.limite ?? Number.POSITIVE_INFINITY
  const linhaMaxima = opcoes.linhaMaxima ?? LINHA_MAXIMA
  const pedaco = opcoes.pedaco ?? PEDACO
  const marcas = (opcoes.marcas ?? []).map((m) => Buffer.from(m))
  const temMarca = (b: Buffer) => marcas.some((m) => b.includes(m))
  /** Bytes do fim de um pedaço guardados para achar a marca partida entre dois pedaços. */
  const sobra = Math.max(1, ...marcas.map((m) => m.length)) - 1
  let info: ReturnType<typeof statSync>
  try {
    info = statSync(caminho)
  } catch {
    return { existe: false, trocado: false, deslocamento, tamanho: 0, mtimeMs: 0, bytes: 0, longas: 0 }
  }
  const tamanho = Number(info.size)
  const trocado = tamanho < deslocamento
  let pos = trocado ? 0 : deslocamento
  const inicioDaLeitura = pos
  let longas = 0
  const fim = () => ({ existe: true, trocado, deslocamento: pos, tamanho, mtimeMs: Number(info.mtimeMs), bytes: pos - inicioDaLeitura, longas })
  if (pos >= tamanho) return fim()
  const fd = openSync(caminho, 'r')
  try {
    // A linha em curso (começa em `pos`): montada em pedaços, ou atravessada se passou de `linhaMaxima`.
    let partes: Buffer[] = []
    let emCurso = 0
    let longa = false
    let marcada = false
    let cauda = Buffer.alloc(0)
    const procurar = (trecho: Buffer) => {
      if (marcada || !marcas.length || !trecho.length) return
      if (temMarca(trecho) || (cauda.length > 0 && temMarca(Buffer.concat([cauda, trecho.subarray(0, sobra)])))) {
        marcada = true
        return
      }
      const junto = trecho.length >= sobra ? trecho : Buffer.concat([cauda, trecho])
      cauda = Buffer.from(junto.subarray(Math.max(0, junto.length - sobra)))
    }
    let lido = pos
    let parar = false
    while (lido < tamanho && !parar) {
      const quanto = Math.min(pedaco, tamanho - lido)
      const buf = Buffer.allocUnsafe(quanto)
      const n = readSync(fd, buf, 0, quanto, lido)
      if (n <= 0) break
      const dados = buf.subarray(0, n)
      const base = lido
      lido += n
      let i = 0
      while (i < n) {
        const nl = dados.indexOf(0x0a, i)
        const trecho = dados.subarray(i, nl < 0 ? n : nl)
        if (!longa && emCurso + trecho.length > linhaMaxima) {
          // Passou do teto: o que já estava montado só serve para procurar a marca.
          longa = true
          for (const p of partes) procurar(p)
          partes = []
        }
        if (longa) procurar(trecho)
        else if (trecho.length) partes.push(trecho)
        emCurso += trecho.length
        if (nl < 0) break
        if (longa) {
          if (!marcas.length || marcada) longas += 1
        } else {
          const linha = partes.length === 1 ? partes[0] : Buffer.concat(partes, emCurso)
          if (emCurso && (!marcas.length || temMarca(linha))) {
            const texto = linha.toString('utf8')
            if (texto.trim() && aoLer(texto, pos) === true) parar = true
          }
        }
        pos = base + nl + 1
        partes = []
        emCurso = 0
        longa = false
        marcada = false
        cauda = Buffer.alloc(0)
        i = nl + 1
        // O limite só é olhado num fim de linha: a linha que o cruza é lida até o fim, nunca descartada.
        if (pos - inicioDaLeitura >= limite) parar = true
        if (parar) break
      }
    }
    return fim()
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
  /**
   * Linhas que não são JSON. As linhas ruins por tamanho (com a marca de uso, maiores que `LINHA_MAXIMA`, não lidas)
   * vêm à parte em `longas`: o serviço deixa a task parcial por elas (R5).
   */
  ruins: number
  baseCodex: TotaisDoCodex | null
  modeloCodex: string | null
  /** Codex: o `rate_limits` mais recente deste trecho. */
  cota: LeituraDeCota | null
  /** Linhas de uso em formato não reconhecido (U4): por formato, os campos que faltaram e quantas linhas. */
  formatos: FormatoNaoReconhecido[]
}

export type FormatoNaoReconhecido = { formato: Formato; campos: string[]; vezes: number }

export function lerArquivo(p: PedidoDeLeitura): LeituraFeita {
  const respostas: RespostaLida[] = []
  let ruins = 0
  let base = p.baseCodex ?? null
  let modelo = p.modeloCodex ?? null
  let cota = null as LeituraDeCota | null
  const estranhos = new Map<Formato, FormatoNaoReconhecido>()
  const anotar = (formato: Formato, campos: string[]) => {
    if (!campos.length) return
    const a = estranhos.get(formato) ?? { formato, campos: [], vezes: 0 }
    a.campos = [...new Set([...a.campos, ...campos])]
    a.vezes += 1
    estranhos.set(formato, a)
  }
  const percurso = percorrerLinhas(p.caminho, p.deslocamento, (linha, inicio) => {
    // Só chegam aqui as linhas com a marca do tipo (o filtro barato, antes do JSON.parse).
    let j: Record<string, unknown>
    try {
      j = JSON.parse(linha)
    } catch {
      ruins += 1
      return
    }
    if (p.tipo === 'claude') {
      if (j?.type === 'assistant') anotar('transcricao-claude', faltasNaRespostaDoClaude(j))
      const r = respostaDoClaude(j)
      if (r) respostas.push(r)
      return
    }
    const payload = (j?.payload ?? {}) as Record<string, unknown>
    if (j?.type === 'turn_context') {
      anotar('turn-context-codex', faltasNoTurnContext(j.payload))
      if (typeof payload.model === 'string') modelo = payload.model
      return
    }
    if (j?.type !== 'event_msg' || payload.type !== 'token_count') return
    anotar('token-count-codex', faltasNoTokenCount(j.payload))
    anotar('rate-limits-codex', faltasNoRateLimitsDoCodex(j.payload))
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
  }, { limite: p.limite, marcas: MARCAS[p.tipo] })
  // Arquivo trocado: a base do Codex recomeça junto com a leitura.
  if (percurso.trocado && p.tipo === 'codex' && p.baseCodex) {
    return { ...lerArquivo({ ...p, deslocamento: 0, baseCodex: null, modeloCodex: null }), trocado: true }
  }
  return { ...percurso, tipo: p.tipo, caminho: p.caminho, respostas, ruins, baseCodex: base, modeloCodex: modelo, cota, formatos: [...estranhos.values()] }
}
