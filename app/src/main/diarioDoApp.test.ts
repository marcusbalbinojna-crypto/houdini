import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ARQUIVO_DO_DIARIO_DO_APP, TETO_DO_TEXTO, criarDiarioDoApp } from './diarioDoApp'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function pasta(): string {
  const p = mkdtempSync(join(tmpdir(), 'orq-diario-do-app-'))
  pastas.push(p)
  return p
}

const linhas = (arquivo: string) =>
  readFileSync(arquivo, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>)

describe('diário do main em disco (mapa do congelamento, seção 5 A)', () => {
  it('grava o log() e os eventos dos processos, uma linha JSON por evento, com a hora', () => {
    const arquivo = join(pasta(), 'sub', ARQUIVO_DO_DIARIO_DO_APP)
    const diario = criarDiarioDoApp(arquivo, { agora: () => Date.parse('2026-12-17T13:56:39Z') })
    diario.log('ciclo: Error: disco')
    diario.registrar('child-process-gone', { type: 'GPU', reason: 'crashed', exitCode: -1 })
    diario.registrar('render-process-gone', { janela: 1, reason: 'oom', exitCode: 3 })
    diario.registrar('unresponsive', { janela: 1 })
    diario.registrar('responsive', { janela: 1 })
    expect(linhas(arquivo)).toEqual([
      { em: '2026-12-17T13:56:39.000Z', tipo: 'log', mensagem: 'ciclo: Error: disco' },
      { em: '2026-12-17T13:56:39.000Z', tipo: 'child-process-gone', type: 'GPU', reason: 'crashed', exitCode: -1 },
      { em: '2026-12-17T13:56:39.000Z', tipo: 'render-process-gone', janela: 1, reason: 'oom', exitCode: 3 },
      { em: '2026-12-17T13:56:39.000Z', tipo: 'unresponsive', janela: 1 },
      { em: '2026-12-17T13:56:39.000Z', tipo: 'responsive', janela: 1 }
    ])
  })

  it('os dados não trocam a hora nem o tipo, e um texto enorme é cortado', () => {
    const arquivo = join(pasta(), ARQUIVO_DO_DIARIO_DO_APP)
    const diario = criarDiarioDoApp(arquivo, { agora: () => 0 })
    diario.registrar('vigia', { em: 'outra', tipo: 'outro', degrau: 1 })
    diario.log('x'.repeat(TETO_DO_TEXTO * 3))
    const [vigia, log] = linhas(arquivo)
    expect(vigia).toEqual({ em: '1970-01-01T00:00:00.000Z', tipo: 'vigia', degrau: 1 })
    expect((log.mensagem as string).length).toBe(TETO_DO_TEXTO + 1)
  })

  it('passou do teto, o antigo vira .1 (um só) e o novo começa do zero', () => {
    const arquivo = join(pasta(), ARQUIVO_DO_DIARIO_DO_APP)
    const diario = criarDiarioDoApp(arquivo, { limite: 200 })
    for (let i = 0; i < 20; i += 1) diario.log(`mensagem ${i}`)
    expect(existsSync(`${arquivo}.1`)).toBe(true)
    // Nenhum dos dois passa muito do teto: no máximo o teto e uma linha.
    expect(readFileSync(arquivo, 'utf8').length).toBeLessThan(200 + 100)
    expect(readFileSync(`${arquivo}.1`, 'utf8').length).toBeLessThan(200 + 100)
    // A última mensagem está no atual; nada se perde entre os dois além do que o .1 antigo tinha.
    expect(linhas(arquivo).at(-1)?.mensagem).toBe('mensagem 19')
    expect(linhas(`${arquivo}.1`).at(0)?.tipo).toBe('log')
  })

  it('arquivo que não dá para gravar não lança', () => {
    const p = pasta()
    // Um arquivo no lugar da pasta: o mkdir falha.
    writeFileSync(join(p, 'ocupado'), 'x')
    const diario = criarDiarioDoApp(join(p, 'ocupado', ARQUIVO_DO_DIARIO_DO_APP))
    expect(() => diario.log('nada')).not.toThrow()
  })
})
