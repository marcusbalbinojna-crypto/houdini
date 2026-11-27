// O feed de ensaio (Decisão 115): só 127.0.0.1, só uma pasta de os.tmpdir(), conta as chamadas.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { abrirFeed, pastaPermitida, publicarNoFeed, sha512Base64 } from './feed-local.mjs'
import { servicoNoLatest } from './servico-do-build.mjs'

const pasta = mkdtempSync(join(tmpdir(), 'houdini-feed-teste-'))
after(() => rmSync(pasta, { recursive: true, force: true }))

describe('feed local de ensaio', () => {
  it('recusa pasta fora de os.tmpdir() e o próprio os.tmpdir()', async () => {
    assert.equal(pastaPermitida(pasta), true)
    assert.equal(pastaPermitida(tmpdir()), false)
    assert.equal(pastaPermitida(homedir()), false)
    await assert.rejects(abrirFeed(homedir()), /só serve pastas dentro de/)
  })

  it('publica o instalador com o latest.yml, serve em 127.0.0.1, conta as chamadas e não sai da pasta', async () => {
    const origem = join(pasta, 'origem.exe')
    writeFileSync(origem, Buffer.alloc(1000, 7))
    const p = publicarNoFeed(pasta, origem, '9.9.9', { nome: 'Ensaio-Houdini-Setup-9.9.9.exe' })
    assert.equal(p.sha512, sha512Base64(origem))
    const feed = await abrirFeed(pasta)
    try {
      assert.match(feed.url, /^http:\/\/127\.0\.0\.1:\d+\/$/)
      const yml = await (await fetch(`${feed.url}latest.yml?noCache=1`)).text()
      assert.match(yml, /^version: 9\.9\.9$/m)
      assert.ok(yml.split(/\r?\n/).includes(`sha512: ${p.sha512}`))
      assert.equal((await (await fetch(`${feed.url}Ensaio-Houdini-Setup-9.9.9.exe`)).arrayBuffer()).byteLength, 1000)
      assert.equal((await fetch(`${feed.url}..%2F..%2Fwindows%2Fwin.ini`)).status, 404)
      feed.modo = '401'
      assert.equal((await fetch(`${feed.url}latest.yml`)).status, 401)
      feed.modo = 'fora'
      await assert.rejects(fetch(`${feed.url}latest.yml`))
      assert.deepEqual(feed.chamadas().slice(0, 3), ['GET /latest.yml', 'GET /Ensaio-Houdini-Setup-9.9.9.exe', 'GET /../../windows/win.ini'])
    } finally {
      await feed.fechar()
    }
  })

  it('sha512 trocado no latest.yml, para o ensaio de arquivo que não confere', () => {
    const origem = join(pasta, 'b.exe')
    writeFileSync(origem, 'x')
    publicarNoFeed(pasta, origem, '9.9.9', { sha512: 'trocado' })
    const yml = readFileSync(join(pasta, 'latest.yml'), 'utf8')
    assert.match(yml, /^sha512: trocado$/m)
    assert.doesNotMatch(yml, /vendor/)
  })

  it('U4: o serviço de terminais da versão vai em vendor, como a release grava', () => {
    const origem = join(pasta, 'c.exe')
    writeFileSync(origem, 'x')
    publicarNoFeed(pasta, origem, '0.0.3', { servico: '2/0123456789ab' })
    assert.equal(servicoNoLatest(readFileSync(join(pasta, 'latest.yml'), 'utf8')), '2/0123456789ab')
  })
})
