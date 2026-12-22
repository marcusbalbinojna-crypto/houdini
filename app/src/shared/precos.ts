// Custo estimado "equivalente a preço de API" (Decisão 60, Q1 b decidida pelo Marcus em 24/11/2026, D-018). Com
// assinatura nada disto é cobrado; serve para comparar o peso de cada modelo. Calculado na hora, nunca gravado.
//
// Conferência em 24/11/2026:
// - Anthropic: skill `claude-api` do Claude Code 2.1.331 (tabela de modelos e `shared/models.md`, em cache de
//   03/11/2026), igual à tabela do Orca 1.4.271. Cache: gravação 5 min = 1,25 × entrada; 1 h = 2 × entrada.
// - OpenAI: developers.openai.com/api/docs/pricing (contexto curto até 272 mil tokens de entrada), igual ao Orca.
// Conferência em 21/12/2026 (Opus 5.6 e Sonnet 5.6): platform.claude.com/docs/en/about-claude/pricing, pela
// ferramenta de docs da plataforma; mesmo preço do 5.5 (cache lido = 0,05 × entrada).
// Modelo fora da tabela: "sem preço", e a soma em que ele entra fica "parcial" (Decisão 57).

export const PRECOS_CONFERIDOS_EM = '2026-11-24'

/** US$ por milhão de tokens. No Codex, `cacheLido` é a entrada em cache e não há gravação de cache. */
export type Preco = { entrada: number; saida: number; cacheLido: number; cacheGravado5m: number; cacheGravado1h: number }

export type LinhaDePreco = Preco & {
  /** Preço quando a entrada total de uma resposta passa de `acima` tokens. */
  longo?: Preco & { acima: number }
}

const claude = (entrada: number, saida: number, cacheLido: number): Preco => ({
  entrada,
  saida,
  cacheLido,
  cacheGravado5m: entrada * 1.25,
  cacheGravado1h: entrada * 2
})

const gpt = (entrada: number, cacheLido: number, saida: number): Preco => ({ entrada, saida, cacheLido, cacheGravado5m: 0, cacheGravado1h: 0 })

const LIMITE_GPT = 272_000

export const PRECOS: Record<string, LinhaDePreco> = {
  'claude-fable-5-2': claude(8, 40, 0.2),
  'claude-mythos-5-2': claude(8, 40, 0.2),
  'claude-fable-5-1': claude(10, 50, 0.25),
  'claude-mythos-5-1': claude(10, 50, 0.25),
  'claude-fable-5': claude(10, 50, 1),
  'claude-mythos-5': claude(10, 50, 1),
  'claude-opus-5-6': claude(4, 20, 0.2),
  'claude-opus-5-5': claude(4, 20, 0.2),
  'claude-opus-5': claude(5, 25, 0.5),
  'claude-opus-4-8': claude(5, 25, 0.5),
  'claude-opus-4-7': claude(5, 25, 0.5),
  'claude-opus-4-6': claude(5, 25, 0.5),
  'claude-opus-4-5': claude(5, 25, 0.5),
  'claude-sonnet-5-6': claude(2, 10, 0.1),
  'claude-sonnet-5-5': claude(2, 10, 0.1),
  'claude-sonnet-5': claude(2, 10, 0.2),
  'claude-sonnet-4-6': claude(3, 15, 0.3),
  'claude-sonnet-4-5': { ...claude(3, 15, 0.3), longo: { acima: 200_000, ...claude(6, 22.5, 0.6), cacheGravado5m: 7.5, cacheGravado1h: 12 } },
  'claude-haiku-5-5': { ...claude(0.1, 0.5, 0.01), longo: { acima: 100_000, ...claude(0.5, 2.5, 0.05) } },
  'claude-haiku-4-5': claude(1, 5, 0.1),
  'gpt-5.5': { ...gpt(5, 0.5, 30), longo: { acima: LIMITE_GPT, ...gpt(10, 1, 45) } },
  'gpt-5.6-sol': { ...gpt(4, 0.4, 20), longo: { acima: LIMITE_GPT, ...gpt(8, 0.8, 30) } },
  'gpt-5.6-terra': { ...gpt(2, 0.2, 12), longo: { acima: LIMITE_GPT, ...gpt(4, 0.4, 18) } },
  'gpt-5.6-luna': { ...gpt(0.2, 0.02, 1.2), longo: { acima: LIMITE_GPT, ...gpt(0.4, 0.04, 1.8) } }
}

/** Faixa de contexto longo na chave do modelo em `porModelo`: "claude-haiku-5-5|longo". */
export const SUFIXO_LONGO = '|longo'

export const modeloBase = (chave: string): string => chave.split('|')[0]

/** "claude-opus-4-5-20251101", "claude-opus-5-5[1m]" → id da tabela. Nulo: fora da tabela. */
export function linhaDePreco(modelo: string): LinhaDePreco | null {
  const limpo = modeloBase(modelo)
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, '')
    .replace(/-\d{8}$/, '')
    .replace(/@.*$/, '')
  return PRECOS[limpo] ?? null
}

/** Chave em `porModelo` para uma resposta com esta entrada total (faixa longa só onde a tabela tem). */
export function chaveDePreco(modelo: string, entradaTotal: number): string {
  const longo = linhaDePreco(modelo)?.longo
  return longo && entradaTotal > longo.acima ? `${modelo}${SUFIXO_LONGO}` : modelo
}

type TokensParaPreco = { entrada: number; saida: number; cacheLido: number; cacheGravado5m: number; cacheGravado1h: number }

/** US$ desta quantidade de tokens no modelo (com a faixa da chave). Nulo: modelo fora da tabela. */
export function custoDe(chave: string, t: TokensParaPreco): number | null {
  const linha = linhaDePreco(chave)
  if (!linha) return null
  const p: Preco = chave.endsWith(SUFIXO_LONGO) && linha.longo ? linha.longo : linha
  return (t.entrada * p.entrada + t.saida * p.saida + t.cacheLido * p.cacheLido + t.cacheGravado5m * p.cacheGravado5m + t.cacheGravado1h * p.cacheGravado1h) / 1e6
}
