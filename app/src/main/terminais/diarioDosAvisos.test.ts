import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ARQUIVO_DO_DIARIO_DOS_AVISOS, type EntradaDoDiarioDosAvisos, criarDiarioDosAvisos } from './diarioDosAvisos'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function pasta(): string {
  const p = mkdtempSync(join(tmpdir(), 'orq-diario-avisos-'))
  pastas.push(p)
  return p
}

const entrada = (motivo: string): EntradaDoDiarioDosAvisos => ({
  tipo: 'espera',
  projetoId: 'r1',
  task: 'importar',
  aviso: 'A-003',
  terminal: 'T-8ece7277',
  motivo,
  estado: 'done',
  tela: ['────', '❯ [rascunho omitido]', '────']
})

const linhas = (arquivo: string) =>
  readFileSync(arquivo, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>)

describe('diário das esperas dos avisos ao orquestrador', () => {
  it('uma linha JSON por registro, com a hora, criando a pasta', () => {
    const arquivo = join(pasta(), 'dados', ARQUIVO_DO_DIARIO_DOS_AVISOS)
    const registrar = criarDiarioDosAvisos(arquivo, { agora: () => Date.UTC(2026, 10, 28, 15, 56, 17) })
    registrar(entrada('a tela mostra o agente trabalhando; o aviso sai quando ele parar'))
    registrar({ ...entrada('entregue depois de 40 s esperando (…)'), tipo: 'entregue', estado: null, tela: null })
    expect(linhas(arquivo)).toEqual([
      { em: '2026-11-28T15:56:17.000Z', ...entrada('a tela mostra o agente trabalhando; o aviso sai quando ele parar') },
      { em: '2026-11-28T15:56:17.000Z', ...entrada('entregue depois de 40 s esperando (…)'), tipo: 'entregue', estado: null, tela: null }
    ])
  })

  it('passou do teto: o antigo vira .1 (um só) e o novo recomeça', () => {
    const arquivo = join(pasta(), ARQUIVO_DO_DIARIO_DOS_AVISOS)
    const registrar = criarDiarioDosAvisos(arquivo, { limite: 300 })
    for (let i = 0; i < 6; i += 1) registrar(entrada(`motivo ${i}`))
    expect(existsSync(`${arquivo}.1`)).toBe(true)
    const novo = linhas(arquivo)
    const antigo = linhas(`${arquivo}.1`)
    expect(novo.length).toBeGreaterThan(0)
    expect(novo.at(-1)?.motivo).toBe('motivo 5')
    // Nada some sem a rotação: o .1 tem o que veio antes do arquivo atual.
    expect(antigo.at(-1)?.motivo).toBe(`motivo ${5 - novo.length}`)
    expect(readFileSync(arquivo, 'utf8').length).toBeLessThan(300 + 400)
  })

  it('disco que recusa (o caminho é uma pasta): não lança, o aviso segue', () => {
    const arquivo = join(pasta(), 'ocupado')
    mkdirSync(arquivo)
    expect(() => criarDiarioDosAvisos(arquivo)(entrada('x'))).not.toThrow()
  })
})
