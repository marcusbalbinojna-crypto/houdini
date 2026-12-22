import { describe, expect, it } from 'vitest'
import { chaveDePreco, custoDe, linhaDePreco } from './precos'

const t = (o: Partial<{ entrada: number; saida: number; cacheLido: number; cacheGravado5m: number; cacheGravado1h: number }>) => ({
  entrada: 0,
  saida: 0,
  cacheLido: 0,
  cacheGravado5m: 0,
  cacheGravado1h: 0,
  ...o
})

describe('preço de API (Decisão 60, AT-U23)', () => {
  it('Opus 5.5: a fórmula da tabela, campo a campo', () => {
    // 1 mi de cada: 4 + 20 + 0,2 + 5 + 8 = 37,2
    expect(custoDe('claude-opus-5-5', t({ entrada: 1e6, saida: 1e6, cacheLido: 1e6, cacheGravado5m: 1e6, cacheGravado1h: 1e6 }))).toBeCloseTo(37.2, 9)
  })

  it('Fable 5.2 custa o dobro do Opus 5.5 por token de entrada e saída', () => {
    const uso = t({ entrada: 215_000, saida: 12_300 })
    expect(custoDe('claude-fable-5-2', uso)).toBeCloseTo(2 * (custoDe('claude-opus-5-5', uso) as number), 9)
    expect(custoDe('claude-fable-5-2', t({ entrada: 1e6, saida: 1e6, cacheLido: 1e6, cacheGravado5m: 1e6, cacheGravado1h: 1e6 }))).toBeCloseTo(8 + 40 + 0.2 + 10 + 16, 9)
  })

  it('Opus 5.6 e Sonnet 5.6: o preço oficial, igual ao do 5.5 (cache lido = 0,05 × entrada)', () => {
    const todos = t({ entrada: 1e6, saida: 1e6, cacheLido: 1e6, cacheGravado5m: 1e6, cacheGravado1h: 1e6 })
    // Opus: 4 + 20 + 0,2 + 5 + 8 = 37,2; Sonnet: 2 + 10 + 0,1 + 2,5 + 4 = 18,6
    expect(custoDe('claude-opus-5-6', todos)).toBeCloseTo(37.2, 9)
    expect(custoDe('claude-sonnet-5-6', todos)).toBeCloseTo(18.6, 9)
    expect(linhaDePreco('claude-opus-5-6[1m]')).toEqual(linhaDePreco('claude-opus-5-5'))
    expect(chaveDePreco('claude-sonnet-5-6', 900_000)).toBe('claude-sonnet-5-6')
  })

  it('modelo fora da tabela: sem preço (nulo, nunca 0)', () => {
    expect(custoDe('claude-opus-9-9', t({ entrada: 1e6 }))).toBeNull()
    expect(linhaDePreco('modelo-novo')).toBeNull()
  })

  it('id com data ou sufixo de contexto acha a linha', () => {
    expect(linhaDePreco('claude-opus-4-5-20251101')?.entrada).toBe(5)
    expect(linhaDePreco('claude-opus-5-5[1m]')?.entrada).toBe(4)
  })

  it('contexto longo: Haiku 5.5 acima de 100 mil e GPT acima de 272 mil usam o preço da faixa', () => {
    expect(chaveDePreco('claude-haiku-5-5', 100_000)).toBe('claude-haiku-5-5')
    expect(chaveDePreco('claude-haiku-5-5', 100_001)).toBe('claude-haiku-5-5|longo')
    expect(custoDe('claude-haiku-5-5|longo', t({ entrada: 1e6, saida: 1e6 }))).toBeCloseTo(0.5 + 2.5, 9)
    expect(chaveDePreco('claude-opus-5-5', 900_000)).toBe('claude-opus-5-5')
    expect(custoDe('gpt-5.6-sol', t({ entrada: 1e6, cacheLido: 1e6, saida: 1e6 }))).toBeCloseTo(4 + 0.4 + 20, 9)
    expect(custoDe(chaveDePreco('gpt-5.6-sol', 300_000), t({ entrada: 1e6 }))).toBeCloseTo(8, 9)
  })
})
