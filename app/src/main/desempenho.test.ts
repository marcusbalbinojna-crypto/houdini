import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ARQUIVO_DO_DESEMPENHO, criarDesempenho, relatoValido } from './desempenho'
import { criarMarcador } from './paradas/marcador'

const pastas: string[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function pasta(): string {
  const p = mkdtempSync(join(tmpdir(), 'orq-desempenho-'))
  pastas.push(p)
  return p
}

describe('contadores de desempenho do main', () => {
  it('a linha soma vezes e ms de cada parte, leva o tamanho do estado, os ganchos, os terminais e a tela, e zera para a próxima', () => {
    const d = criarDesempenho({ arquivo: null, terminais: () => ({ vivos: 5, trabalhando: 2 }), agora: () => Date.parse('2026-12-16T12:00:00Z') })
    expect(d.medir('recalcular', () => 42)).toBe(42)
    d.medir('recalcular', () => undefined)
    d.somar('atualizarLigacoes', 12.34)
    d.estadoEmitido(1_000)
    d.estadoEmitido(5_000_000)
    d.gancho()
    d.gancho()
    d.daTela({ longtasks: 3, msLongtasks: 210, maiorLongtask: 120, estados: 20, conversas: 4, msAteOQuadro: 80 })
    const linha = d.linha() as Record<string, any>
    expect(linha.em).toBe('2026-12-16T12:00:00.000Z')
    expect(linha.partes.recalcular.vezes).toBe(2)
    expect(linha.partes.atualizarLigacoes).toEqual({ vezes: 1, ms: 12.3 })
    expect(linha.partes.lerProjeto).toEqual({ vezes: 0, ms: 0 })
    expect(linha.partes.emitirEstado).toEqual({ vezes: 0, ms: 0 })
    expect(linha).toMatchObject({ bytesDoEstado: 5_000_000, bytesNaJanela: 5_001_000, ganchos: 2, terminais: { vivos: 5, trabalhando: 2 }, tela: { longtasks: 3, estados: 20 } })
    expect(linha.atraso).toEqual({ p50: expect.any(Number), p99: expect.any(Number), max: expect.any(Number) })
    expect(typeof linha.utilizacao).toBe('number')

    const seguinte = d.linha() as Record<string, any>
    expect(seguinte.partes.recalcular).toEqual({ vezes: 0, ms: 0 })
    expect(seguinte.ganchos).toBe(0)
    expect(seguinte.tela).toBeNull()
    // O tamanho do estado é o do último emitido: continua até o próximo.
    expect(seguinte.bytesDoEstado).toBe(5_000_000)
    // A soma é da janela: zera.
    expect(seguinte.bytesNaJanela).toBe(0)
  })

  it('as operações lentas do marcador vão na linha, as maiores primeiro, e só quando há alguma', () => {
    let lentas = [
      { nome: 'git worktree em C:/p', ms: 1_300 },
      { nome: 'uso: gravar uso.json', ms: 36_700.4 }
    ]
    const d = criarDesempenho({
      arquivo: null,
      lentas: () => {
        const r = lentas
        lentas = []
        return r
      }
    })
    const linha = d.linha() as Record<string, any>
    expect(linha.lentas).toEqual([
      { nome: 'uso: gravar uso.json', ms: 36_700.4 },
      { nome: 'git worktree em C:/p', ms: 1_300 }
    ])
    // Janela sem operação lenta: a linha não leva o campo.
    expect('lentas' in (d.linha() as Record<string, any>)).toBe(false)
    // Sem a opção, também não.
    expect('lentas' in (criarDesempenho({ arquivo: null }).linha() as Record<string, any>)).toBe(false)
  })

  it('com o marcador de verdade: a operação marcada que passou do limite sai na linha uma vez', () => {
    const marcador = criarMarcador({ limiteDeLentaMs: 0 })
    const d = criarDesempenho({ arquivo: null, lentas: () => marcador.tomarLentas() })
    marcador.emCurso('where codex', () => undefined)
    expect(((d.linha() as Record<string, any>).lentas as { nome: string }[]).map((l) => l.nome)).toEqual(['where codex'])
    expect('lentas' in (d.linha() as Record<string, any>)).toBe(false)
  })

  it('a parte que lança também conta, e o erro sobe como estava', () => {
    const d = criarDesempenho({ arquivo: null })
    expect(() =>
      d.medir('lerProjeto', () => {
        throw new Error('disco')
      })
    ).toThrow('disco')
    expect((d.linha() as Record<string, any>).partes.lerProjeto.vezes).toBe(1)
  })

  it('a cada intervalo grava uma linha JSON no arquivo, que roda para .1 ao passar do limite', () => {
    vi.useFakeTimers()
    const arquivo = join(pasta(), ARQUIVO_DO_DESEMPENHO)
    writeFileSync(arquivo, `${'x'.repeat(5_000)}\n`)
    const d = criarDesempenho({ arquivo, limite: 4_000, intervaloMs: 1_000 })
    d.iniciar()
    d.gancho()
    vi.advanceTimersByTime(1_000)
    expect(existsSync(`${arquivo}.1`)).toBe(true)
    const linhas = readFileSync(arquivo, 'utf8').trim().split('\n')
    expect(linhas).toHaveLength(1)
    expect(JSON.parse(linhas[0])).toMatchObject({ ganchos: 1 })
    vi.advanceTimersByTime(1_000)
    expect(readFileSync(arquivo, 'utf8').trim().split('\n')).toHaveLength(2)
    d.parar()
    vi.advanceTimersByTime(5_000)
    expect(readFileSync(arquivo, 'utf8').trim().split('\n')).toHaveLength(2)
  })

  it('o relato da tela só passa com números finitos e não negativos, com teto', () => {
    const bom = { longtasks: 1, msLongtasks: 60, maiorLongtask: 60, estados: 2, conversas: 0, msAteOQuadro: 5 }
    expect(relatoValido(bom)).toEqual(bom)
    expect(relatoValido({ ...bom, estados: 1e12 })?.estados).toBe(10_000_000)
    expect(relatoValido({ ...bom, estados: -1 })).toBeNull()
    expect(relatoValido({ ...bom, msLongtasks: Number.NaN })).toBeNull()
    expect(relatoValido({ ...bom, conversas: '3' })).toBeNull()
    expect(relatoValido(null)).toBeNull()
    expect(relatoValido('x')).toBeNull()
  })

  it('o relato novo leva a visibilidade e os quadros (mapa do congelamento, seção 5 A), e o antigo continua valendo', () => {
    const antigo = { longtasks: 0, msLongtasks: 0, maiorLongtask: 0, estados: 5, conversas: 0, msAteOQuadro: 0 }
    // O antigo, sem os campos novos, passa como estava e não ganha campos inventados.
    expect(relatoValido(antigo)).toEqual(antigo)
    expect(relatoValido(antigo)).not.toHaveProperty('visibilidade')
    expect(relatoValido(antigo)).not.toHaveProperty('quadros')

    const novo = { ...antigo, visibilidade: 'visible', quadros: 0 }
    expect(relatoValido(novo)).toEqual(novo)
    expect(relatoValido({ ...novo, visibilidade: 'hidden', quadros: 4 })).toMatchObject({ visibilidade: 'hidden', quadros: 4 })
    expect(relatoValido({ ...novo, quadros: 1e12 })?.quadros).toBe(10_000_000)
    // Presentes com a forma errada, descartam o relato inteiro, como os outros campos.
    expect(relatoValido({ ...novo, visibilidade: 'prerender' })).toBeNull()
    expect(relatoValido({ ...novo, visibilidade: 1 })).toBeNull()
    expect(relatoValido({ ...novo, quadros: -1 })).toBeNull()
    expect(relatoValido({ ...novo, quadros: '2' })).toBeNull()
    expect(relatoValido({ ...novo, quadros: Number.POSITIVE_INFINITY })).toBeNull()

    // E a linha do arquivo leva o relato como veio.
    const d = criarDesempenho({ arquivo: null })
    d.daTela(relatoValido(novo) as NonNullable<ReturnType<typeof relatoValido>>)
    expect((d.linha() as Record<string, any>).tela).toMatchObject({ visibilidade: 'visible', quadros: 0, estados: 5 })
  })
})
