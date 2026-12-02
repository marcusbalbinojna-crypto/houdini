// A camada de efeitos do comando de release, contra um repositório git de verdade numa pasta temporária (revisão da
// U3, achados 1, 2, 5, 6 e 7). Nada aqui fala com o GitHub nem roda o electron-builder.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, describe, it } from 'node:test'
import * as efeitos from './release-efeitos.mjs'

const pastas = []
after(() => {
  for (const p of pastas) rmSync(p, { recursive: true, force: true })
})

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

/** Um repositório com app/package.json e app/package-lock.json na 0.1.0, commitados. */
function repositorio() {
  const raiz = mkdtempSync(join(tmpdir(), 'houdini-release-teste-'))
  pastas.push(raiz)
  git(raiz, 'init', '-q', '-b', 'main')
  git(raiz, 'config', 'user.email', 'teste@exemplo.invalid')
  git(raiz, 'config', 'user.name', 'Teste')
  git(raiz, 'config', 'core.autocrlf', 'false')
  const app = join(raiz, 'app')
  mkdirSync(app)
  writeFileSync(join(app, 'package.json'), '{ "name": "x", "version": "0.1.0" }\n')
  writeFileSync(join(app, 'package-lock.json'), '{ "name": "x", "version": "0.1.0", "lockfileVersion": 3 }\n')
  writeFileSync(join(raiz, 'README.md'), 'x\n')
  // Como o app/.gitignore de verdade: o marcador e o registro do build ficam em app/dist, fora do git.
  writeFileSync(join(app, '.gitignore'), 'dist/\n')
  git(raiz, 'add', '.')
  git(raiz, 'commit', '-q', '-m', 'inicial')
  return { raiz, app }
}
const subir = (app, versao) => {
  for (const n of ['package.json', 'package-lock.json']) writeFileSync(join(app, n), readFileSync(join(app, n), 'utf8').replace(/"version": "[^"]+"/, `"version": "${versao}"`))
}

describe('o que está mudado, pelo git status (achado 1)', () => {
  it('os dois arquivos da versão saem com o caminho inteiro, sem perder a primeira letra', () => {
    const { raiz, app } = repositorio()
    subir(app, '0.1.1')
    assert.deepEqual(efeitos.lerSujos(raiz).sort(), ['app/package-lock.json', 'app/package.json'])
  })

  it('arquivo novo, com espaço no nome, e renomeado: um caminho por mudança, sem aspas', () => {
    const { raiz } = repositorio()
    writeFileSync(join(raiz, 'nota nova.txt'), 'x')
    git(raiz, 'mv', 'README.md', 'LEIAME.md')
    assert.deepEqual(efeitos.lerSujos(raiz).sort(), ['LEIAME.md', 'nota nova.txt'])
    assert.deepEqual(efeitos.lerSujos(repositorio().raiz), [])
  })
})

describe('ensaio interrompido (achado 6)', () => {
  it('com o marcador do ensaio e só a versão mudada, volta a versão e apaga o marcador', () => {
    const { raiz, app } = repositorio()
    efeitos.marcarEnsaio(app, { de: '0.1.0', para: '0.1.1' })
    subir(app, '0.1.1')
    assert.deepEqual(efeitos.restaurarEnsaioInterrompido(app, raiz), { restaurou: true, de: '0.1.0', para: '0.1.1' })
    assert.equal(JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version, '0.1.0')
    assert.deepEqual(efeitos.lerSujos(raiz), [])
    assert.equal(efeitos.restaurarEnsaioInterrompido(app, raiz), null)
  })

  it('com outra mudança além da versão, ou sem o marcador, não mexe em nada', () => {
    const { raiz, app } = repositorio()
    efeitos.marcarEnsaio(app, { de: '0.1.0', para: '0.1.1' })
    subir(app, '0.1.1')
    writeFileSync(join(raiz, 'README.md'), 'mudou\n')
    assert.equal(efeitos.restaurarEnsaioInterrompido(app, raiz)?.restaurou ?? false, false)
    assert.equal(JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version, '0.1.1')
    const outro = repositorio()
    subir(outro.app, '0.1.1')
    assert.equal(efeitos.restaurarEnsaioInterrompido(outro.app, outro.raiz), null)
    assert.equal(JSON.parse(readFileSync(join(outro.app, 'package.json'), 'utf8')).version, '0.1.1')
  })
})

describe('o commit que gerou o instalador (achado 5)', () => {
  it('é o HEAD; depois do commit da release, o pai dele', () => {
    const { raiz, app } = repositorio()
    const antes = git(raiz, 'rev-parse', 'HEAD')
    assert.equal(efeitos.commitDaFonte(raiz, '0.1.1'), antes)
    subir(app, '0.1.1')
    git(raiz, 'commit', '-q', '-am', 'chore(release): v0.1.1')
    assert.equal(efeitos.commitDaFonte(raiz, '0.1.1'), antes)
    writeFileSync(join(raiz, 'README.md'), 'outro\n')
    git(raiz, 'commit', '-q', '-am', 'feat: outra coisa')
    assert.notEqual(efeitos.commitDaFonte(raiz, '0.1.1'), antes)
  })

  it('o registro do build guarda a versão e o commit', () => {
    const { app } = repositorio()
    assert.equal(efeitos.commitDoBuild(app, '0.1.1'), null)
    efeitos.gravarCommitDoBuild(app, '0.1.1', 'abc123')
    assert.equal(efeitos.commitDoBuild(app, '0.1.1'), 'abc123')
    assert.equal(efeitos.commitDoBuild(app, '0.1.2'), null)
  })
})

describe('guarda invertida: nenhum token no build (repo público)', () => {
  const TOKEN = 'github_pat_11FALSO0123456789_abcdefghijklmnopqrstuvwxyz'

  it('build sem token passa; o .env.local com token não conta, só o que foi para out/', () => {
    const { app } = repositorio()
    mkdirSync(join(app, 'out', 'main'), { recursive: true })
    mkdirSync(join(app, 'out', 'renderer', 'assets'), { recursive: true })
    writeFileSync(join(app, 'out', 'main', 'index.js'), 'const padrao = /github[_]pat_[A-Za-z0-9_]+/g\n')
    writeFileSync(join(app, 'out', 'renderer', 'assets', 'index.js'), 'export {}\n')
    writeFileSync(join(app, '.env.local'), `MAIN_VITE_ATUALIZACAO_TOKEN=${TOKEN}\n`)
    assert.deepEqual(efeitos.arquivosComToken(app), [])
    assert.doesNotThrow(() => efeitos.conferirSemTokenNoBuild(app))
  })

  it('token em out/main/index.js: o release para, diz onde e não imprime o valor', () => {
    const { app } = repositorio()
    mkdirSync(join(app, 'out', 'main'), { recursive: true })
    writeFileSync(join(app, 'out', 'main', 'index.js'), `const t = ${JSON.stringify(TOKEN)}\n`)
    assert.deepEqual(efeitos.arquivosComToken(app), ['out/main/index.js'])
    assert.throws(
      () => efeitos.conferirSemTokenNoBuild(app),
      (erro) => {
        assert.match(erro.message, /gravou um token do GitHub \(github_pat_…\) em out\/main\/index\.js/)
        assert.ok(!erro.message.includes(TOKEN), 'a mensagem não pode trazer o token')
        return true
      }
    )
  })

  it('token em outro arquivo de out/ (tudo vai para o app.asar): também para, com todos os arquivos', () => {
    const { app } = repositorio()
    mkdirSync(join(app, 'out', 'main', 'chunks'), { recursive: true })
    mkdirSync(join(app, 'out', 'preload'), { recursive: true })
    writeFileSync(join(app, 'out', 'main', 'index.js'), 'export {}\n')
    writeFileSync(join(app, 'out', 'main', 'chunks', 'feed.js'), `x(${JSON.stringify(TOKEN)})\n`)
    writeFileSync(join(app, 'out', 'preload', 'index.js'), `y(${JSON.stringify(TOKEN)})\n`)
    assert.deepEqual(efeitos.arquivosComToken(app), ['out/main/chunks/feed.js', 'out/preload/index.js'])
    assert.throws(() => efeitos.conferirSemTokenNoBuild(app), /em out\/main\/chunks\/feed\.js, out\/preload\/index\.js:/)
  })

  it('sem out/main/index.js o build falhou: a guarda para em vez de passar sem conferir', () => {
    const { app } = repositorio()
    assert.deepEqual(efeitos.arquivosComToken(app), [])
    assert.throws(() => efeitos.conferirSemTokenNoBuild(app), /não achei out\/main\/index\.js/)
  })

  it('o próprio script da guarda não traz o prefixo literal (não casaria consigo mesmo se fosse empacotado)', () => {
    assert.equal(efeitos.PREFIXO_DO_TOKEN, 'github_pat_')
    assert.ok(!readFileSync(fileURLToPath(new URL('./release-efeitos.mjs', import.meta.url)), 'utf8').includes(efeitos.PREFIXO_DO_TOKEN))
  })
})

describe('npm run release --ensaio, sem o "--" (achado 2)', () => {
  it('recusa antes de tudo, sem rodar git nem gh, e diz como chamar', () => {
    const script = fileURLToPath(new URL('./release.mjs', import.meta.url))
    // Sem PATH: se a recusa falhasse, o git e o gh nem seriam achados (nada roda de verdade aqui).
    for (const nome of ['npm_config_ensaio', 'npm_config_retomar']) {
      const r = spawnSync(process.execPath, [script], { env: { SystemRoot: process.env.SystemRoot, PATH: '', [nome]: 'true' }, encoding: 'utf8', windowsHide: true })
      assert.equal(r.status, 2, `${nome}: saiu com ${r.status}: ${r.stderr}`)
      assert.match(r.stderr, /faltou o "--"/)
      assert.match(r.stderr, /npm run release -- --ensaio|npm run release:ensaio/)
    }
  })
})
