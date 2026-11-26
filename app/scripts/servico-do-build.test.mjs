import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { argumentoDoBuilder, geracaoDoBuild, protocoloDoCodigo, servicoDoBuild, servicoNoLatest } from './servico-do-build.mjs'

function appFalso(servico = 'console.log(1)\n') {
  const app = mkdtempSync(join(tmpdir(), 'servico-do-build-'))
  const escrever = (relativo, conteudo) => {
    mkdirSync(join(app, relativo, '..'), { recursive: true })
    writeFileSync(join(app, relativo), conteudo)
  }
  escrever('src/servico/protocolo.ts', '/** a versão */\nexport const PROTOCOLO = 3\n')
  escrever('out/servico/servico.cjs', servico)
  escrever('scripts/gancho.cjs', 'gancho\n')
  escrever('scripts/statusline.cjs', 'statusline\n')
  escrever('node_modules/node-pty/package.json', '{"version":"1.1.0"}')
  escrever('node_modules/electron/package.json', '{"version":"45.4.1"}')
  return app
}

test('protocolo e geração do build: o mesmo build dá o mesmo valor; mudar o servico.cjs muda a geração', () => {
  const a = appFalso()
  const b = appFalso('console.log(2)\n')
  try {
    assert.equal(protocoloDoCodigo(a), 3)
    const s = servicoDoBuild(a)
    assert.match(s.geracao, /^[0-9a-f]{12}$/)
    assert.equal(s.valor, `3/${s.geracao}`)
    assert.equal(servicoDoBuild(a).valor, s.valor)
    assert.notEqual(geracaoDoBuild(b), s.geracao)
  } finally {
    rmSync(a, { recursive: true, force: true })
    rmSync(b, { recursive: true, force: true })
  }
})

test('o argumento do electron-builder e a leitura do latest.yml', () => {
  assert.equal(argumentoDoBuilder('1/0123456789ab'), '-c.releaseInfo.vendor.servicoDeTerminais=1/0123456789ab')
  const yml = 'version: 0.0.3\nfiles:\n  - url: x.exe\n    sha512: abc\nvendor:\n  servicoDeTerminais: 1/0123456789ab\nreleaseDate: "2026-11-26"\n'
  assert.equal(servicoNoLatest(yml), '1/0123456789ab')
  assert.equal(servicoNoLatest(yml.replace('1/0123456789ab', "'2/abcdefabcdef'")), '2/abcdefabcdef')
  assert.equal(servicoNoLatest('version: 0.0.3\n'), null)
  assert.equal(servicoNoLatest('vendor:\n  servicoDeTerminais: lixo\n'), null)
})
