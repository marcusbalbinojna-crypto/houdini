// Decisão 101: o serviço não importa nada do Electron. Percorre os imports a partir da entrada do serviço (e do que o
// app usa para falar com ele) e falha se achar `electron` ou uma dependência fora da lista.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '..')
const PERMITIDAS = new Set(['node-pty', '@xterm/headless', '@xterm/addon-serialize'])
const IMPORTS = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g

function resolver(de: string, especificador: string): string | null {
  const base = especificador.startsWith('@shared/') ? join(SRC, 'shared', especificador.slice('@shared/'.length)) : especificador.startsWith('.') ? resolve(dirname(de), especificador) : null
  if (!base) return null
  for (const c of [base, `${base}.ts`, join(base, 'index.ts')]) if (existsSync(c) && c.endsWith('.ts')) return c
  throw new Error(`import não resolvido em ${relative(SRC, de)}: ${especificador}`)
}

/** Todos os arquivos alcançados a partir das entradas e os pacotes de fora que eles importam. */
function percorrer(entradas: string[]): { arquivos: Set<string>; pacotes: Map<string, string> } {
  const arquivos = new Set<string>()
  const pacotes = new Map<string, string>()
  const fila = [...entradas]
  while (fila.length) {
    const arquivo = fila.pop() as string
    if (arquivos.has(arquivo)) continue
    arquivos.add(arquivo)
    const codigo = readFileSync(arquivo, 'utf8')
    for (const m of codigo.matchAll(IMPORTS)) {
      const especificador = m[1] ?? m[2]
      const local = resolver(arquivo, especificador)
      if (local) fila.push(local)
      else if (!especificador.startsWith('node:')) pacotes.set(especificador, relative(SRC, arquivo))
    }
  }
  return { arquivos, pacotes }
}

describe('o serviço não depende do Electron (Decisão 101)', () => {
  it('a partir de src/servico/index.ts só há módulos do Node, o node-pty e o xterm', () => {
    const { arquivos, pacotes } = percorrer([join(SRC, 'servico', 'index.ts')])
    expect([...arquivos].map((a) => relative(SRC, a).replace(/\\/g, '/'))).toContain('main/terminais/espelho.ts')
    for (const [pacote, onde] of pacotes) {
      expect(pacote, `${onde} importa ${pacote}`).not.toMatch(/^electron(\/|$)/)
      expect(PERMITIDAS.has(pacote), `${onde} importa ${pacote}, fora da lista do serviço`).toBe(true)
    }
  })

  it('o cliente, o lançador e a conferência do app também não importam o Electron', () => {
    const pasta = join(SRC, 'main', 'terminais', 'servico')
    const entradas = ['cliente.ts', 'lancador.ts', 'conferencia.ts'].map((a) => join(pasta, a)).filter(existsSync)
    expect(entradas.length).toBe(3)
    const { pacotes } = percorrer(entradas)
    for (const [pacote, onde] of pacotes) expect(pacote, `${onde} importa ${pacote}`).not.toMatch(/^electron(\/|$)/)
  })
})
