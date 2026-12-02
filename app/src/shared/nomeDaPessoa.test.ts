import { describe, expect, it } from 'vitest'
import { LIMITE_DO_NOME_DA_PESSOA, motivoParaRecusarNome, nomeSugerido } from './nomeDaPessoa'

describe('nome da pessoa (Decisão 144, M1, AT-U1-3)', () => {
  it('recusa o que não serve de pasta do Windows nem de regra de permissão, com o motivo', () => {
    const recusados = ['', 'a/b', 'a\\b', 'CON', 'con', 'con.txt', 'Com1', 'LPT9.log', 'nul', 'teste.', ' x', 'x ', 'a(b)', 'a[b]', 'a{b}', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b', 'a\nb', 'a\tb', 'a\u0001b', 'x'.repeat(LIMITE_DO_NOME_DA_PESSOA + 1)]
    for (const nome of recusados) expect(motivoParaRecusarNome(nome), JSON.stringify(nome)).toEqual(expect.any(String))
    expect(motivoParaRecusarNome('a/b')).toContain('\\ / : * ? " < > |')
    expect(motivoParaRecusarNome('CON')).toContain('reservado')
    expect(motivoParaRecusarNome('teste.')).toContain('ponto')
    expect(motivoParaRecusarNome(' x')).toContain('espaço')
    expect(motivoParaRecusarNome('a(b)')).toContain('parênteses')
  })

  it('aceita acento, espaço no meio, @, hífen e ponto no meio', () => {
    for (const nome of ['José Teste', 'Cliente Ácido', 'ana@fiscal', 'maria-clara', 'j.silva', 'CONSULTA', 'Com10', 'x'.repeat(LIMITE_DO_NOME_DA_PESSOA)]) {
      expect(motivoParaRecusarNome(nome), nome).toBeNull()
    }
  })

  it('o nome sugerido é o usuário do Windows dentro da regra, ou vazio quando não dá (A11)', () => {
    expect(nomeSugerido('jose')).toBe('jose')
    expect(nomeSugerido('José Teste')).toBe('José Teste')
    expect(nomeSugerido(' ana. ')).toBe('ana')
    expect(nomeSugerido('dom\\ana')).toBe('domana')
    expect(nomeSugerido('CON')).toBe('')
    expect(nomeSugerido('')).toBe('')
    expect(nomeSugerido('x'.repeat(100))).toHaveLength(LIMITE_DO_NOME_DA_PESSOA)
  })
})
