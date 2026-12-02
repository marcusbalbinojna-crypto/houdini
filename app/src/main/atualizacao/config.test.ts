import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { MOTIVOS_DO_FEED, ehLocal, lerLocal, resolverFeed } from './config'
import { DONO, DONO_A_DEFINIR, REPOSITORIO } from './feed'

const base = { empacotado: true, captura: false, dono: DONO, repo: REPOSITORIO, local: null }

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

  it('github público: só dono e repositório, sem token nenhum, com ou sem arquivo local', () => {
    expect(resolverFeed(base)).toEqual({ tipo: 'github', dono: DONO, repo: REPOSITORIO })
    expect(resolverFeed({ ...base, local: {} })).toEqual({ tipo: 'github', dono: DONO, repo: REPOSITORIO })
    expect(Object.keys(resolverFeed(base))).not.toContain('token')
    expect(MOTIVOS_DO_FEED).not.toHaveProperty('semToken')
  })

  it('dono ou repositório não configurados: erro e nenhuma chamada', () => {
    expect(resolverFeed({ ...base, dono: DONO_A_DEFINIR })).toEqual({ tipo: 'erro', motivo: MOTIVOS_DO_FEED.semEndereco })
    expect(resolverFeed({ ...base, dono: '' })).toEqual({ tipo: 'erro', motivo: MOTIVOS_DO_FEED.semEndereco })
    expect(resolverFeed({ ...base, repo: '' })).toEqual({ tipo: 'erro', motivo: MOTIVOS_DO_FEED.semEndereco })
  })

  it('feed local só em 127.0.0.1 ou localhost; qualquer outro é recusado, sem consulta (AT-A19)', () => {
    expect(resolverFeed({ ...base, local: { feed: 'http://127.0.0.1:51234/' } })).toEqual({ tipo: 'local', url: 'http://127.0.0.1:51234/' })
    expect(resolverFeed({ ...base, local: { feed: 'http://localhost:8080/' } })).toMatchObject({ tipo: 'local' })
    for (const feed of ['https://127.0.0.1:51234/', 'http://127.0.0.1.exemplo.com:80/', 'http://192.168.0.10:8080/', 'http://exemplo.com/', 'http://127.0.0.1:51234/x/', 'http://127.0.0.1:99999/', 'http://127.0.0.1:51234', 42, null]) {
      expect(resolverFeed({ ...base, local: { feed } })).toEqual({ tipo: 'erro', motivo: MOTIVOS_DO_FEED.feedForaDoLocal })
    }
    expect(ehLocal('http://127.0.0.1:8/')).toBe(false)
    expect(ehLocal('http://127.0.0.1:80/')).toBe(true)
  })

  it('arquivo local ilegível: erro com o motivo, sem cair no GitHub', () => {
    expect(resolverFeed({ ...base, local: { invalido: 'atualizacao.local.json: o arquivo não é um JSON válido' } })).toEqual({
      tipo: 'erro',
      motivo: 'atualizacao.local.json: o arquivo não é um JSON válido'
    })
  })
})

describe('lerLocal', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'orq-atualizacao-config-'))
  afterAll(() => rmSync(pasta, { recursive: true, force: true }))

  it('ausente: nulo; com feed: o feed; JSON quebrado ou lista: o motivo', () => {
    const arquivo = join(pasta, 'atualizacao.local.json')
    expect(lerLocal(arquivo)).toBeNull()
    writeFileSync(arquivo, '﻿{ "feed": "http://127.0.0.1:5000/", "outro": 1 }')
    expect(lerLocal(arquivo)).toEqual({ feed: 'http://127.0.0.1:5000/' })
    // O campo `token` (renovação do repositório privado, Decisão 106) saiu: um arquivo antigo com ele não muda o feed.
    writeFileSync(arquivo, '{ "token": "token-antigo-do-repo-privado" }')
    expect(lerLocal(arquivo)).toEqual({})
    expect(resolverFeed({ ...base, local: lerLocal(arquivo) })).toEqual({ tipo: 'github', dono: DONO, repo: REPOSITORIO })
    writeFileSync(arquivo, '{ quebrado')
    expect(lerLocal(arquivo)).toEqual({ invalido: 'atualizacao.local.json: o arquivo não é um JSON válido' })
    writeFileSync(arquivo, '[]')
    expect(lerLocal(arquivo)).toEqual({ invalido: 'atualizacao.local.json: o arquivo não é um objeto JSON' })
  })
})
