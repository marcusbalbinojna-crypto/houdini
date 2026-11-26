import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { MOTIVOS_DO_FEED, ehLocal, lerLocal, resolverFeed } from './config'
import { DONO, DONO_A_DEFINIR, REPOSITORIO } from './feed'

const base = { empacotado: true, captura: false, dono: DONO, repo: REPOSITORIO, tokenDoBuild: 'github_pat_DOBUILD', local: null }

describe('o feed é configuração (Decisão 113, M15, M16)', () => {
  it('dono e repositório do feed são os do publish do electron-builder.yml (D-014)', () => {
    const yml = readFileSync(join(__dirname, '..', '..', '..', 'electron-builder.yml'), 'utf8')
    const bloco = /^publish:\r?\n((?:[ \t]+.*\r?\n?)+)/m.exec(yml)?.[1] ?? ''
    expect(/^\s+provider:\s*github\s*$/m.test(bloco)).toBe(true)
    expect(/^\s+owner:\s*(\S+)\s*$/m.exec(bloco)?.[1]).toBe(DONO)
    expect(/^\s+repo:\s*(\S+)\s*$/m.exec(bloco)?.[1]).toBe(REPOSITORIO)
    expect(/^\s+releaseType:\s*draft\s*$/m.test(bloco)).toBe(true)
    expect(DONO).not.toBe(DONO_A_DEFINIR)
    // O instalador não é assinado: a conferência de assinatura do updater fica desligada de propósito (Decisão 107).
    expect(/^win:\r?\n(?:[ \t]+.*\r?\n)*?[ \t]+verifyUpdateCodeSignature:\s*false\s*$/m.test(yml)).toBe(true)
  })

  it('fora do app empacotado e na captura de teste: desligada, sem consulta (AT-A15)', () => {
    expect(resolverFeed({ ...base, empacotado: false })).toEqual({ tipo: 'desligada', motivo: MOTIVOS_DO_FEED.desenvolvimento })
    expect(resolverFeed({ ...base, captura: true })).toEqual({ tipo: 'desligada', motivo: MOTIVOS_DO_FEED.captura })
  })

  it('github com o token do build; o do arquivo local vale no lugar dele (renovação, Decisão 106)', () => {
    expect(resolverFeed(base)).toEqual({ tipo: 'github', dono: DONO, repo: REPOSITORIO, token: 'github_pat_DOBUILD' })
    expect(resolverFeed({ ...base, local: { token: '  github_pat_NOVO ' } })).toMatchObject({ tipo: 'github', token: 'github_pat_NOVO' })
    expect(resolverFeed({ ...base, local: { token: '' } })).toMatchObject({ token: 'github_pat_DOBUILD' })
  })

  it('sem token nenhum: erro e nenhuma chamada (AT-A14); dono não configurado: erro', () => {
    expect(resolverFeed({ ...base, tokenDoBuild: undefined })).toEqual({ tipo: 'erro', motivo: MOTIVOS_DO_FEED.semToken })
    expect(resolverFeed({ ...base, tokenDoBuild: '   ' })).toEqual({ tipo: 'erro', motivo: MOTIVOS_DO_FEED.semToken })
    expect(resolverFeed({ ...base, dono: DONO_A_DEFINIR })).toEqual({ tipo: 'erro', motivo: MOTIVOS_DO_FEED.semEndereco })
  })

  it('feed local só em 127.0.0.1 ou localhost; qualquer outro é recusado, sem consulta (AT-A19)', () => {
    expect(resolverFeed({ ...base, tokenDoBuild: null, local: { feed: 'http://127.0.0.1:51234/' } })).toEqual({ tipo: 'local', url: 'http://127.0.0.1:51234/' })
    expect(resolverFeed({ ...base, local: { feed: 'http://localhost:8080/' } })).toMatchObject({ tipo: 'local' })
    for (const feed of ['https://127.0.0.1:51234/', 'http://127.0.0.1.exemplo.com:80/', 'http://192.168.0.10:8080/', 'http://exemplo.com/', 'http://127.0.0.1:51234/x/', 'http://127.0.0.1:99999/', 'http://127.0.0.1:51234', 42, null]) {
      expect(resolverFeed({ ...base, local: { feed } })).toEqual({ tipo: 'erro', motivo: MOTIVOS_DO_FEED.feedForaDoLocal })
    }
    expect(ehLocal('http://127.0.0.1:8/')).toBe(false)
    expect(ehLocal('http://127.0.0.1:80/')).toBe(true)
  })

  it('arquivo local ilegível: erro com o motivo, sem cair no token do build', () => {
    expect(resolverFeed({ ...base, local: { invalido: 'atualizacao.local.json: o arquivo não é um JSON válido' } })).toEqual({
      tipo: 'erro',
      motivo: 'atualizacao.local.json: o arquivo não é um JSON válido'
    })
  })
})

describe('lerLocal', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'orq-atualizacao-config-'))
  afterAll(() => rmSync(pasta, { recursive: true, force: true }))

  it('ausente: nulo; com token e feed: os dois; JSON quebrado ou lista: o motivo', () => {
    const arquivo = join(pasta, 'atualizacao.local.json')
    expect(lerLocal(arquivo)).toBeNull()
    writeFileSync(arquivo, '﻿{ "token": "github_pat_X", "feed": "http://127.0.0.1:5000/", "outro": 1 }')
    expect(lerLocal(arquivo)).toEqual({ token: 'github_pat_X', feed: 'http://127.0.0.1:5000/' })
    writeFileSync(arquivo, '{ quebrado')
    expect(lerLocal(arquivo)).toEqual({ invalido: 'atualizacao.local.json: o arquivo não é um JSON válido' })
    writeFileSync(arquivo, '[]')
    expect(lerLocal(arquivo)).toEqual({ invalido: 'atualizacao.local.json: o arquivo não é um objeto JSON' })
  })
})
