import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RATE_LIMITS_DO_CODEX, gravarLinhas, linhaDoAssistente, rollout } from './__fixtures__/gerar'
import { lerArquivo, percorrerLinhas } from './leitor'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const pasta = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-uso-leitor-'))
  pastas.push(p)
  return p
}

describe('leitura incremental (Decisão 52)', () => {
  it('linha pela metade não conta; quando termina, conta uma vez a partir do deslocamento (AT-U03)', () => {
    const arquivo = join(pasta(), 's.jsonl')
    const inteira = linhaDoAssistente({ id: 'm1', requestId: 'r1', uso: { output: 5 } })
    const metade = linhaDoAssistente({ id: 'm2', requestId: 'r2', uso: { output: 7 } })
    writeFileSync(arquivo, `${inteira}\n${metade.slice(0, 40)}`)
    const a = lerArquivo({ tipo: 'claude', caminho: arquivo, deslocamento: 0 })
    expect(a.respostas.map((r) => r.tokens.saida)).toEqual([5])
    expect(a.deslocamento).toBe(Buffer.byteLength(`${inteira}\n`))
    appendFileSync(arquivo, `${metade.slice(40)}\n`)
    const b = lerArquivo({ tipo: 'claude', caminho: arquivo, deslocamento: a.deslocamento })
    expect(b.respostas.map((r) => r.tokens.saida)).toEqual([7])
    expect(b.bytes).toBe(Buffer.byteLength(`${metade}\n`))
    const c = lerArquivo({ tipo: 'claude', caminho: arquivo, deslocamento: b.deslocamento })
    expect(c.respostas).toEqual([])
    expect(c.bytes).toBe(0)
  })

  it('JSON quebrado é ignorado e contado; acentos no meio do pedaço não quebram a linha', () => {
    const arquivo = join(pasta(), 's.jsonl')
    gravarLinhas(arquivo, ['{"type":"assistant", quebrado', linhaDoAssistente({ id: 'm', uso: { output: 3 } }).replace('"…"', '"ação ✓"')])
    const r = lerArquivo({ tipo: 'claude', caminho: arquivo, deslocamento: 0 })
    expect(r.ruins).toBe(1)
    expect(r.respostas).toHaveLength(1)
  })

  it('arquivo menor que o deslocamento: trocado, relido do zero', () => {
    const arquivo = join(pasta(), 's.jsonl')
    gravarLinhas(arquivo, [linhaDoAssistente({ id: 'm', uso: { output: 3 } })])
    const r = lerArquivo({ tipo: 'claude', caminho: arquivo, deslocamento: 1_000_000 })
    expect(r.trocado).toBe(true)
    expect(r.respostas).toHaveLength(1)
  })

  it('arquivo que não existe: existe = falso', () => {
    expect(percorrerLinhas(join(pasta(), 'nao.jsonl'), 0, () => undefined).existe).toBe(false)
  })

  it('Codex: diferença entre totais, modelo do turn_context e a cota mais recente (AT-U15, AT-U16)', () => {
    const arquivo = join(pasta(), 'rollout.jsonl')
    gravarLinhas(
      arquivo,
      rollout({
        cwd: 'C:/w',
        ts: '2026-11-19T22:33:13.000Z',
        pedido: 'x',
        totais: [
          { input: 1000, cached: 200, output: 100 },
          { input: 3000, cached: 1200, output: 300 },
          { input: 500, cached: 0, output: 20 },
          { input: 1500, cached: 600, output: 120, ts: '2026-11-19T22:40:00.000Z' }
        ],
        rateLimits: RATE_LIMITS_DO_CODEX
      })
    )
    const r = lerArquivo({ tipo: 'codex', caminho: arquivo, deslocamento: 0, conta: 'codex:~/.codex' })
    const soma = r.respostas.reduce((a, x) => ({ entrada: a.entrada + x.tokens.entrada, cache: a.cache + x.tokens.cacheLido, saida: a.saida + x.tokens.saida }), { entrada: 0, cache: 0, saida: 0 })
    expect(soma).toEqual({ entrada: 800 + 1000 + 400, cache: 200 + 1000 + 600, saida: 100 + 200 + 100 })
    expect(r.respostas.every((x) => x.modelo === 'gpt-5.6-sol')).toBe(true)
    expect(r.baseCodex).toEqual({ entrada: 1500, emCache: 600, saida: 120, raciocinio: 0 })
    expect(r.cota).toMatchObject({ provedor: 'codex', plano: 'team', lidaEm: Date.parse('2026-11-19T22:40:00.000Z') })
    expect(r.cota?.cincoHoras).toMatchObject({ tipo: 'valor', usadoPct: 3 })
    expect(r.cota?.semana).toMatchObject({ tipo: 'valor', usadoPct: 44 })
  })
})
