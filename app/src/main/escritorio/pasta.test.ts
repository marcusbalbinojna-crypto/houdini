// Só disco falso: nenhum teste daqui toca uma unidade de verdade.
import { describe, expect, it } from 'vitest'
import { ESCRITORIO_PADRAO, PASTA_BASE_SUGERIDA } from '@shared/escritorio'
import { type DiscoDoEscritorio, RecusaDoEscritorio, criarPastaDaPessoa, criarPastaDeProjeto, estadoDaPessoa, motivoParaRecusarPastaBase, pastaBaseLimpa, pastaDaPessoa } from './pasta'

/** Disco em memória que anota cada chamada: o teste confere que só `existe` e `criarPasta` acontecem (M5, sem git). */
function discoFalso(existentes: string[] = ['Z:\\']) {
  const pastas = new Set(existentes)
  const chamadas: string[] = []
  const disco: DiscoDoEscritorio = {
    existe: (c) => {
      chamadas.push(`existe ${c}`)
      return pastas.has(c)
    },
    criarPasta: (c) => {
      chamadas.push(`criarPasta ${c}`)
      if (pastas.has(c)) throw new Error('EEXIST')
      pastas.add(c)
    }
  }
  return { disco, pastas, chamadas, criadas: () => chamadas.filter((x) => x.startsWith('criarPasta ')).map((x) => x.slice('criarPasta '.length)) }
}

describe('pasta da pessoa (U1, Padrão 3)', () => {
  it('estado da pessoa no primeiro uso: sugere o usuário do Windows e a pasta base (AT-U1-1)', () => {
    expect(estadoDaPessoa({ ...ESCRITORIO_PADRAO, ligado: true }, 'jose')).toEqual({
      pessoa: null,
      pastaBase: 'Z:\\projetos',
      pastaDaPessoa: null,
      primeiroUso: true,
      nomeSugerido: 'jose'
    })
    expect(PASTA_BASE_SUGERIDA).toBe('Z:\\projetos')
  })

  it('com a pessoa gravada não é primeiro uso; com o modo desligado também não', () => {
    const e = { ligado: true, pessoa: 'Ana Maria', pastaBase: 'Z:\\projetos', pcPreparado: null }
    expect(estadoDaPessoa(e, 'ana')).toMatchObject({ pessoa: 'Ana Maria', pastaDaPessoa: 'Z:\\projetos\\Ana Maria', primeiroUso: false })
    expect(estadoDaPessoa({ ...e, ligado: false, pessoa: null }, 'ana').primeiroUso).toBe(false)
    expect(pastaDaPessoa({ ...e, pastaBase: null })).toBeNull()
    expect(pastaDaPessoa({ ...e, pastaBase: 'Z:\\' })).toBe('Z:\\Ana Maria')
  })

  it('cria a pasta base e a da pessoa, nessa ordem, só com existe e criarPasta (M2, M5)', () => {
    const d = discoFalso()
    expect(criarPastaDaPessoa('Z:\\projetos', 'José Teste', d.disco)).toEqual({ caminho: 'Z:\\projetos\\José Teste', jaExistia: false })
    expect(d.criadas()).toEqual(['Z:\\projetos', 'Z:\\projetos\\José Teste'])
    expect(d.chamadas.every((c) => /^(existe|criarPasta) /.test(c))).toBe(true)
  })

  it('pasta que já existe é usada como está: nada é criado de novo (AT-U1-4)', () => {
    const d = discoFalso(['Z:\\', 'Z:\\projetos', 'Z:\\projetos\\Ana'])
    expect(criarPastaDaPessoa('Z:\\projetos', 'Ana', d.disco)).toEqual({ caminho: 'Z:\\projetos\\Ana', jaExistia: true })
    expect(d.criadas()).toEqual([])
  })

  it('unidade desconectada: recusa sem criar nada (AT-U1-5)', () => {
    const d = discoFalso([])
    expect(() => criarPastaDaPessoa('Z:\\projetos', 'Ana', d.disco)).toThrow(RecusaDoEscritorio)
    expect(() => criarPastaDaPessoa('Z:\\projetos', 'Ana', d.disco)).toThrow('não está acessível')
    expect(d.criadas()).toEqual([])
  })

  it('nome recusado não cria nada; erro do disco vira recusa com a mensagem do sistema', () => {
    const d = discoFalso()
    expect(() => criarPastaDaPessoa('Z:\\projetos', 'CON', d.disco)).toThrow('reservado')
    expect(d.criadas()).toEqual([])
    const quebrado: DiscoDoEscritorio = {
      existe: (c) => c === 'Z:\\',
      criarPasta: () => {
        throw new Error('EPERM: operation not permitted')
      }
    }
    expect(() => criarPastaDaPessoa('Z:\\projetos', 'Ana', quebrado)).toThrow(/não consegui criar Z:\\projetos \(EPERM/)
  })

  it('"Novo projeto": cria dentro da pasta da pessoa e recusa o mesmo nome de novo (AT-U1-7, M4, M5)', () => {
    const d = discoFalso(['Z:\\', 'Z:\\projetos', 'Z:\\projetos\\Ana'])
    expect(criarPastaDeProjeto('Z:\\projetos\\Ana', 'Cliente Ácido', d.disco)).toBe('Z:\\projetos\\Ana\\Cliente Ácido')
    expect(() => criarPastaDeProjeto('Z:\\projetos\\Ana', 'Cliente Ácido', d.disco)).toThrow('já existe uma pasta com este nome em Z:\\projetos\\Ana')
    expect(() => criarPastaDeProjeto('Z:\\projetos\\Ana', 'a/b', d.disco)).toThrow(RecusaDoEscritorio)
    expect(() => criarPastaDeProjeto('Z:\\projetos\\Outra', 'x', d.disco)).toThrow('não está acessível')
    expect(d.criadas()).toEqual(['Z:\\projetos\\Ana\\Cliente Ácido'])
    expect(d.chamadas.every((c) => /^(existe|criarPasta) /.test(c))).toBe(true)
  })

  it('pasta base: limpa a barra do fim e exige letra de unidade', () => {
    expect(pastaBaseLimpa(' Z:\\projetos\\ ')).toBe('Z:\\projetos')
    expect(pastaBaseLimpa('Z:/projetos/')).toBe('Z:\\projetos')
    expect(pastaBaseLimpa('Z:\\')).toBe('Z:\\')
    expect(motivoParaRecusarPastaBase('Z:\\projetos')).toBeNull()
    expect(motivoParaRecusarPastaBase('projetos')).toContain('letra de uma unidade')
    expect(motivoParaRecusarPastaBase(`Z:\\${'p'.repeat(200)}`)).toContain('200')
  })
})
