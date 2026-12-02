import { describe, expect, it } from 'vitest'
import type { ComandoCurto } from '../comandoCurto'
import { detectarFerramentas } from './deteccao'

const VERSOES: Record<string, string> = {
  'C:/u/.local/bin/claude.exe': '2.1.334 (Claude Code)',
  'C:/npm/codex.cmd': 'codex-cli 0.172.0',
  'C:/node/node.exe': 'v24.15.0',
  'C:/git/cmd/git.exe': 'git version 2.54.0.windows.1'
}

function comandoFalso(chamadas: string[][]): ComandoCurto {
  return async (exe, args) => {
    chamadas.push([exe, ...args])
    const saida = VERSOES[exe]
    return saida ? { codigo: 0, saida, erro: '', estourou: false } : { codigo: 1, saida: '', erro: 'falhou', estourou: false }
  }
}

describe('detecção das ferramentas', () => {
  it('claude e codex pelo localizarAgente; node e git pelo PATH; versão pelo --version', async () => {
    const chamadas: string[][] = []
    const pedidosDeAgente: string[] = []
    const r = await detectarFerramentas({
      localizarAgente: (a) => {
        pedidosDeAgente.push(a)
        return a === 'claude' ? 'C:/u/.local/bin/claude.exe' : 'C:/npm/codex.cmd'
      },
      localizarNoPath: (n) => (n === 'node' ? 'C:/node/node.exe' : 'C:/git/cmd/git.exe'),
      comando: comandoFalso(chamadas)
    })
    expect(pedidosDeAgente.sort()).toEqual(['claude', 'codex'])
    expect(r).toEqual([
      { id: 'claude', instalada: true, versao: '2.1.334', caminho: 'C:/u/.local/bin/claude.exe' },
      { id: 'codex', instalada: true, versao: '0.172.0', caminho: 'C:/npm/codex.cmd' },
      { id: 'node', instalada: true, versao: '24.15.0', caminho: 'C:/node/node.exe' },
      { id: 'git', instalada: true, versao: '2.54.0.windows.1', caminho: 'C:/git/cmd/git.exe' }
    ])
    expect(chamadas.every((c) => c[1] === '--version' && c.length === 2)).toBe(true)
  })

  it('ausente não roda nada; instalada sem versão legível continua instalada', async () => {
    const chamadas: string[][] = []
    const r = await detectarFerramentas({
      localizarAgente: (a) => (a === 'codex' ? 'C:/estranho/codex.exe' : null),
      localizarNoPath: () => null,
      comando: comandoFalso(chamadas)
    })
    expect(r.map((f) => [f.id, f.instalada, f.versao])).toEqual([
      ['claude', false, null],
      ['codex', true, null],
      ['node', false, null],
      ['git', false, null]
    ])
    expect(chamadas).toEqual([['C:/estranho/codex.exe', '--version']])
  })

  it('o --version que lança não derruba a detecção', async () => {
    const r = await detectarFerramentas({
      localizarAgente: () => null,
      localizarNoPath: (n) => (n === 'git' ? 'C:/git/cmd/git.exe' : null),
      comando: async () => {
        throw new Error('spawn falhou')
      }
    })
    expect(r.find((f) => f.id === 'git')).toEqual({ id: 'git', instalada: true, versao: null, caminho: 'C:/git/cmd/git.exe' })
  })
})
