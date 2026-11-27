import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { conferirAoAbrir, criarPendente } from './pendente'

const pasta = mkdtempSync(join(tmpdir(), 'orq-atualizacao-pendente-'))
afterAll(() => rmSync(pasta, { recursive: true, force: true }))

describe('registro pendente (Decisão 110, contrato para a U4)', () => {
  it('grava { v: 1, instalando: { de, para, em } } de forma atômica, lê e apaga', () => {
    const arquivo = join(pasta, 'a', 'atualizacao.json')
    const p = criarPendente(arquivo)
    expect(p.ler()).toBeNull()
    p.gravar({ de: '0.2.0', para: '0.3.0', em: 1234 })
    expect(JSON.parse(readFileSync(arquivo, 'utf8'))).toEqual({ v: 1, instalando: { de: '0.2.0', para: '0.3.0', em: 1234 } })
    expect(readdirSync(join(pasta, 'a'))).toEqual(['atualizacao.json'])
    expect(p.ler()).toEqual({ v: 1, instalando: { de: '0.2.0', para: '0.3.0', em: 1234 } })
    p.limpar()
    expect(p.ler()).toBeNull()
    p.limpar()
  })

  it('arquivo de outro formato ou quebrado: nulo', () => {
    const arquivo = join(pasta, 'b.json')
    const p = criarPendente(arquivo)
    writeFileSync(arquivo, '{ "v": 2, "instalando": { "de": "1", "para": "2", "em": 3 } }')
    expect(p.ler()).toBeNull()
    writeFileSync(arquivo, 'nada')
    expect(p.ler()).toBeNull()
    writeFileSync(arquivo, '{ "v": 1, "instalando": { "de": "1" } }')
    expect(p.ler()).toEqual({ v: 1, instalando: null })
  })

  it('ao abrir: na versão nova, atualizadaDe (S4); na antiga, "não terminou" (AT-A13); em outra, nada', () => {
    const r = { v: 1 as const, instalando: { de: '0.2.0', para: '9.9.9', em: 1 } }
    expect(conferirAoAbrir('9.9.9', r)).toEqual({ atualizadaDe: '0.2.0', naoTerminou: null })
    expect(conferirAoAbrir('0.2.0', r)).toEqual({ atualizadaDe: null, naoTerminou: { para: '9.9.9', motivo: 'A instalação da versão 9.9.9 não terminou; o Houdini segue na 0.2.0' } })
    expect(conferirAoAbrir('0.5.0', r)).toEqual({ atualizadaDe: null, naoTerminou: null })
    expect(conferirAoAbrir('0.2.0', null)).toEqual({ atualizadaDe: null, naoTerminou: null })
    expect(conferirAoAbrir('0.2.0', { v: 1, instalando: null })).toEqual({ atualizadaDe: null, naoTerminou: null })
  })
})
