import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarGuarda, validarPreferencias } from './preferencias'

describe('filtro da lista lateral nas preferências', () => {
  const pastas: string[] = []
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })

  it('começa em "Só ativas" e recusa valor estranho', () => {
    expect(validarPreferencias(undefined).filtroDaLista).toBe('ativas')
    expect(validarPreferencias({ tela: 'quadro' }).filtroDaLista).toBe('ativas')
    expect(validarPreferencias({ filtroDaLista: 'qualquer' }).filtroDaLista).toBe('ativas')
    expect(validarPreferencias({ filtroDaLista: 'todas' }).filtroDaLista).toBe('todas')
  })

  it('a escolha sobrevive a reabrir o app', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'orq-pref-'))
    pastas.push(pasta)
    criarGuarda(pasta).salvarPreferencias({ tela: 'conversas', sessao: null, task: null, filtroDaLista: 'todas' })
    expect(criarGuarda(pasta).preferencias().filtroDaLista).toBe('todas')
  })
})
