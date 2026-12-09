import { describe, expect, it } from 'vitest'
import { arquivoNaRegra, caminhoNaRegra, raizDaUnidade } from './caminhoNaRegra'

describe('caminho do Windows na forma das regras do Claude Code (R3)', () => {
  it('letra minúscula sem dois-pontos, barras normais e sempre uma barra no fim', () => {
    expect(caminhoNaRegra('Z:\\projetos\\Ana Maria')).toBe('//z/projetos/Ana Maria/')
    expect(caminhoNaRegra('Z:\\projetos\\ana@fiscal\\')).toBe('//z/projetos/ana@fiscal/')
    expect(caminhoNaRegra('C:\\Users\\alice')).toBe('//c/Users/alice/')
    expect(caminhoNaRegra('z:/projetos/José')).toBe('//z/projetos/José/')
  })

  it('a raiz da unidade vira só a letra', () => {
    expect(caminhoNaRegra('Z:\\')).toBe('//z/')
    expect(caminhoNaRegra('Z:')).toBe('//z/')
  })

  it('recusa caminho sem letra de unidade', () => {
    expect(() => caminhoNaRegra('projetos\\Ana')).toThrow('caminho sem letra de unidade')
    expect(() => caminhoNaRegra('/c/Users')).toThrow('caminho sem letra de unidade')
  })

  it('arquivoNaRegra: a pasta pela mesma forma e o nome sem barra no fim (computer use, Decisão 147)', () => {
    expect(arquivoNaRegra('C:\\Users\\alice\\AppData\\Roaming\\orquestrador-app\\orquestrador.json')).toBe('//c/Users/alice/AppData/Roaming/orquestrador-app/orquestrador.json')
    expect(arquivoNaRegra('C:/Users/alice/AppData/Roaming/orquestrador-app/tarefas.json')).toBe('//c/Users/alice/AppData/Roaming/orquestrador-app/tarefas.json')
    expect(arquivoNaRegra('Z:\\selo.bin')).toBe('//z/selo.bin')
    expect(() => arquivoNaRegra('orquestrador.json')).toThrow('arquivo sem pasta')
  })

  it('raizDaUnidade tira o resto do caminho', () => {
    expect(raizDaUnidade('Z:\\projetos')).toBe('Z:\\')
    expect(caminhoNaRegra(raizDaUnidade('Z:\\projetos\\Ana'))).toBe('//z/')
  })
})
