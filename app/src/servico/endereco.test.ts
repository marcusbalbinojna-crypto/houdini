import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { arquivosDoServico, chaveDosDados, nomeDoPipe, pastaBaseDoServico, pastaDaGeracao, pipesConhecidos } from './endereco'

describe('endereço do serviço (Decisão 89, M7)', () => {
  const dados = 'C:\\Users\\X\\AppData\\Roaming\\orquestrador-app'

  it('a chave são os 12 primeiros hex do SHA-256 da pasta de dados em minúsculas', () => {
    const esperada = createHash('sha256').update(dados.toLowerCase()).digest('hex').slice(0, 12)
    expect(chaveDosDados(dados)).toBe(esperada)
    expect(chaveDosDados(dados)).toMatch(/^[0-9a-f]{12}$/)
  })

  it('a mesma pasta escrita de outro jeito dá a mesma chave; outra pasta, outra chave', () => {
    expect(chaveDosDados(dados.toUpperCase())).toBe(chaveDosDados(dados))
    expect(chaveDosDados(`${dados}\\`)).toBe(chaveDosDados(dados))
    expect(chaveDosDados(dados.replace(/\\/g, '/'))).toBe(chaveDosDados(dados))
    expect(chaveDosDados('C:\\Temp\\houdini-teste')).not.toBe(chaveDosDados(dados))
  })

  it('pipe com a versão do protocolo e a chave', () => {
    expect(nomeDoPipe(dados, 1)).toBe(`\\\\.\\pipe\\houdini-terminais-v1-${chaveDosDados(dados)}`)
    expect(nomeDoPipe(dados, 2)).not.toBe(nomeDoPipe(dados, 1))
  })

  it('vivo.json, token e diário em <dados>\\servico; o token leva a versão', () => {
    const a = arquivosDoServico(dados, 1)
    expect(a.pasta).toBe(join(dados, 'servico'))
    expect(a.vivo).toBe(join(dados, 'servico', 'vivo.json'))
    expect(a.token).toBe(join(dados, 'servico', 'servico-v1.token'))
    expect(a.diario).toBe(join(dados, 'servico', 'servico.log'))
  })

  it('base das cópias em %LOCALAPPDATA%\\Houdini\\servico\\<chave>, fora de ...\\Programs\\Houdini', () => {
    const base = pastaBaseDoServico('C:\\Users\\X\\AppData\\Local', dados)
    expect(base).toBe(join('C:\\Users\\X\\AppData\\Local', 'Houdini', 'servico', chaveDosDados(dados)))
    expect(base.toLowerCase().startsWith('c:\\users\\x\\appdata\\local\\programs\\houdini')).toBe(false)
    expect(pastaDaGeracao(base, 'abc')).toBe(join(base, 'abc'))
  })

  it('a linha de comando (scripts/servico.mjs) chega ao mesmo pipe', async () => {
    const cli = await import('../../scripts/servico.mjs')
    for (const pasta of [dados, 'C:\\Temp\\houdini-teste\\', 'c:/temp/HOUDINI-teste']) {
      expect(cli.chaveDosDados(pasta)).toBe(chaveDosDados(pasta))
      expect(cli.nomeDoPipe(pasta, 1)).toBe(nomeDoPipe(pasta, 1))
    }
  })

  it('sem vivo.json: o pipe do protocolo atual primeiro, depois os menores', () => {
    expect(pipesConhecidos(dados, 3).map((p) => p.protocolo)).toEqual([3, 2, 1])
    expect(pipesConhecidos(dados, 1)).toEqual([{ protocolo: 1, pipe: nomeDoPipe(dados, 1), token: arquivosDoServico(dados, 1).token }])
  })
})
