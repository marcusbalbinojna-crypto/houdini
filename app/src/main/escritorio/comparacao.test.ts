import { describe, expect, it } from 'vitest'
import { CAMINHO_DA_TRAVA, type PcPreparado } from '@shared/escritorio'
import { type ArquivoDaTrava, compararTrava, lerArquivoDaTrava } from './comparacao'
import { CONTEUDO_DA_TRAVA, MODELO_DE_TRAVA, hashDaTrava } from './trava'

const preparado = (versao: number, hash: string): PcPreparado => ({ versao, hash, em: '2026-12-02T00:00:00.000Z' })
const modelo = { versao: MODELO_DE_TRAVA.versao, hash: MODELO_DE_TRAVA.hash }
const igual: ArquivoDaTrava = { existe: true, hash: MODELO_DE_TRAVA.hash }

/** As chaves em ordem inversa em todo nível, para provar que a ordem não conta. */
function invertido(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(invertido)
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(
      Object.keys(valor)
        .reverse()
        .map((k) => [k, invertido((valor as Record<string, unknown>)[k])])
    )
  }
  return valor
}

describe('lerArquivoDaTrava (M16)', () => {
  it('lê só o caminho da trava e tira o hash canônico do JSON', () => {
    const lidos: string[] = []
    const r = lerArquivoDaTrava((c) => {
      lidos.push(c)
      return MODELO_DE_TRAVA.texto
    })
    expect(lidos).toEqual([CAMINHO_DA_TRAVA])
    expect(r).toEqual(igual)
  })

  it('AT-U4-2: o arquivo que não existe (ler devolve nulo) dá existe: false', () => {
    expect(lerArquivoDaTrava(() => null)).toEqual({ existe: false })
  })

  it('ler que lança e JSON inválido dão hash nulo, sem lançar', () => {
    expect(
      lerArquivoDaTrava(() => {
        throw new Error('EACCES')
      })
    ).toEqual({ existe: true, hash: null })
    expect(lerArquivoDaTrava(() => '{ "permissions": ')).toEqual({ existe: true, hash: null })
  })

  it('AT-U4-3: CRLF, indentação de 4 e chaves em outra ordem dão o mesmo hash; com BOM no começo também', () => {
    const regravado = JSON.stringify(invertido(CONTEUDO_DA_TRAVA), null, 4).replace(/\n/g, '\r\n')
    expect(regravado).not.toBe(MODELO_DE_TRAVA.texto)
    expect(lerArquivoDaTrava(() => regravado)).toEqual(igual)
    expect(lerArquivoDaTrava(() => `﻿${regravado}`)).toEqual(igual)
    expect(compararTrava({ pcPreparado: preparado(modelo.versao, modelo.hash), modelo, arquivo: lerArquivoDaTrava(() => `﻿${regravado}`) })).toBe('preparado')
  })

  it('outro conteúdo dá outro hash', () => {
    const r = lerArquivoDaTrava(() => JSON.stringify({ ...CONTEUDO_DA_TRAVA, extra: true }))
    expect(r).toEqual({ existe: true, hash: hashDaTrava({ ...CONTEUDO_DA_TRAVA, extra: true }) })
    expect(r).not.toEqual(igual)
  })
})

describe('compararTrava (Decisão 145)', () => {
  it('sem pcPreparado: não preparado, seja qual for o disco', () => {
    for (const arquivo of [igual, { existe: false } as const, { existe: true, hash: null }]) {
      expect(compararTrava({ pcPreparado: null, modelo, arquivo })).toBe('nao-preparado')
    }
  })

  it('preparado com o modelo e o arquivo iguais: preparado', () => {
    expect(compararTrava({ pcPreparado: preparado(modelo.versao, modelo.hash), modelo, arquivo: igual })).toBe('preparado')
  })

  it('AT-U4-1: preparado com a versão 1, modelo 2 com outro hash: modelo novo (o arquivo é o da versão 1)', () => {
    const antigo = hashDaTrava({ versao: 1 })
    const novo = { versao: 2, hash: hashDaTrava({ versao: 2 }) }
    expect(compararTrava({ pcPreparado: preparado(1, antigo), modelo: novo, arquivo: { existe: true, hash: antigo } })).toBe('modelo-novo')
    // O arquivo também mudado: o preparo do modelo novo resolve os dois.
    expect(compararTrava({ pcPreparado: preparado(1, antigo), modelo: novo, arquivo: { existe: true, hash: 'outro' } })).toBe('modelo-novo')
  })

  it('AT-U4-2: arquivo ausente com o PC preparado: sumiu (antes de olhar versão)', () => {
    expect(compararTrava({ pcPreparado: preparado(modelo.versao, modelo.hash), modelo, arquivo: { existe: false } })).toBe('arquivo-sumiu')
    expect(compararTrava({ pcPreparado: preparado(0, 'antigo'), modelo, arquivo: { existe: false } })).toBe('arquivo-sumiu')
  })

  it('arquivo ilegível: diferente', () => {
    expect(compararTrava({ pcPreparado: preparado(modelo.versao, modelo.hash), modelo, arquivo: { existe: true, hash: null } })).toBe('arquivo-diferente')
  })

  it('arquivo mudado sem modelo novo, ou preferências de um modelo igual ou maior: diferente', () => {
    expect(compararTrava({ pcPreparado: preparado(modelo.versao, modelo.hash), modelo, arquivo: { existe: true, hash: 'outro' } })).toBe('arquivo-diferente')
    expect(compararTrava({ pcPreparado: preparado(modelo.versao + 1, 'de-um-houdini-mais-novo'), modelo, arquivo: igual })).toBe('arquivo-diferente')
  })
})
