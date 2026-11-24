import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarGuarda, validarPreferencias } from './preferencias'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const pasta = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-guarda-'))
  pastas.push(p)
  return p
}

describe('filtro da lista lateral nas preferências', () => {
  it('começa em "Só ativas" e recusa valor estranho', () => {
    expect(validarPreferencias(undefined).filtroDaLista).toBe('ativas')
    expect(validarPreferencias({ tela: 'quadro' }).filtroDaLista).toBe('ativas')
    expect(validarPreferencias({ filtroDaLista: 'qualquer' }).filtroDaLista).toBe('ativas')
    expect(validarPreferencias({ filtroDaLista: 'todas' }).filtroDaLista).toBe('todas')
  })

  it('a escolha sobrevive a reabrir o app', () => {
    const dados = mkdtempSync(join(tmpdir(), 'orq-pref-'))
    pastas.push(dados)
    criarGuarda(dados).salvarPreferencias({ tela: 'conversas', sessao: null, task: null, filtroDaLista: 'todas' })
    expect(criarGuarda(dados).preferencias().filtroDaLista).toBe('todas')
  })
})

describe('guarda do orquestrador.json', () => {
  it('projeto adicionado, removidos e trazidas sobrevivem a reabrir o app (AT-S02)', () => {
    const dados = pasta()
    const guarda = criarGuarda(dados)
    const projeto = { id: 'P-0000000a', nome: 'teste-orq', caminho: 'D:\teste-orq', origem: 'app' as const, orcaId: null, adicionadoEm: '2026-11-23T12:00:00.000Z' }
    expect(guarda.salvarProjetos([projeto])).toBe(true)
    guarda.salvarRemovidos([{ orcaId: 'r-hub', caminho: 'C:\axion-hub' }])
    guarda.salvarTrazidas([{ orcaSessionId: 'o1', claudeSessionId: 'c415ec89-a637-4c9d-9da9-aead5530c835', terminalApp: 'T-0000000b', em: 'x' }])

    const reaberta = criarGuarda(dados)
    expect(reaberta.projetos()).toEqual([projeto])
    expect(reaberta.removidos()).toEqual([{ orcaId: 'r-hub', caminho: 'C:\axion-hub' }])
    expect(reaberta.trazidas().map((t) => t.orcaSessionId)).toEqual(['o1'])
  })

  it('lista no formato antigo vira projetos do Orca, com o id do Orca', () => {
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, projetos: [{ id: 'r1', nome: 'orquestrador', caminho: 'C:\orquestrador' }, { lixo: true }] }))
    expect(criarGuarda(dados).projetos()).toEqual([{ id: 'r1', nome: 'orquestrador', caminho: 'C:\orquestrador', origem: 'orca', orcaId: 'r1', adicionadoEm: '' }])
  })

  it('guarda só as 200 trazidas mais recentes e ignora as mal formadas', () => {
    const dados = pasta()
    const guarda = criarGuarda(dados)
    guarda.salvarTrazidas(Array.from({ length: 205 }, (_, i) => ({ orcaSessionId: `o${i}`, claudeSessionId: 'c', terminalApp: 'T', em: '' })))
    expect(guarda.trazidas()).toHaveLength(200)
    expect(guarda.trazidas()[0].orcaSessionId).toBe('o5')
    const gravado = JSON.parse(readFileSync(join(dados, 'orquestrador.json'), 'utf8'))
    gravado.trazidasDoOrca.push({ orcaSessionId: 1 })
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify(gravado))
    expect(criarGuarda(dados).trazidas()).toHaveLength(200)
  })
})
