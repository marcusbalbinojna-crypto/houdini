// `npm run release -- [patch|minor|major|X.Y.Z] [--ensaio | --retomar]` (Decisão 112, D-005). SÓ O MARCUS RODA sem
// `--ensaio`: confere, sobe a versão, gera, publica a release como rascunho, confere, faz o commit e a tag, envia e
// promove. `--ensaio` faz os passos 1 a 3 sem publicar, sem tag, sem push, e devolve o package.json à versão anterior.
// O token de escrita vem de GITHUB_RELEASE_TOKEN ou do `gh auth token` (D-018); nunca é gravado nem impresso, e só
// vai para o ambiente do electron-builder que publica. A regra mora em `release-util.mjs`, com testes.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { criarApiDoGitHub, lerArgumentos, lerPublish, nomesDaRelease, rodarRelease, tokenDoEnvLocal } from './release-util.mjs'

const app = fileURLToPath(new URL('..', import.meta.url))
const shell = process.platform === 'win32'
const dist = join(app, 'dist')
const log = (m) => process.stdout.write(`[release] ${m}\n`)

/** Roda e devolve a saída; lança com a saída de erro se o comando falha. `mostrar`: a saída vai para o terminal. */
function rodar(cmd, args, opcoes = {}) {
  const r = spawnSync(cmd, args, { cwd: opcoes.cwd ?? app, env: opcoes.env ?? process.env, shell: opcoes.shell ?? false, encoding: 'utf8', stdio: opcoes.mostrar ? 'inherit' : 'pipe', windowsHide: true })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} saiu com ${r.status}${opcoes.mostrar ? '' : `: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' | ')}`}`)
  return (r.stdout ?? '').trim()
}
const git = (...args) => rodar('git', args)
const tenta = (fn) => {
  try {
    return fn()
  } catch {
    return null
  }
}

const raiz = git('rev-parse', '--show-toplevel')
const versaoDoPackage = () => JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version
const publish = lerPublish(readFileSync(join(app, 'electron-builder.yml'), 'utf8'))
const temTokenDeLeitura = () => Boolean(tokenDoEnvLocal(tenta(() => readFileSync(join(app, '.env.local'), 'utf8'))))

/** Token de escrita (D-018): GITHUB_RELEASE_TOKEN, se existir; senão o do GitHub CLI. Nulo sem nenhum. */
let tokenDeEscritaGuardado
function tokenDeEscrita() {
  if (tokenDeEscritaGuardado !== undefined) return tokenDeEscritaGuardado
  tokenDeEscritaGuardado = process.env.GITHUB_RELEASE_TOKEN?.trim() || tenta(() => rodar('gh', ['auth', 'token'])) || null
  return tokenDeEscritaGuardado
}

/** Ambiente do electron-builder: sem tokens do Marcus; ao publicar, só o de escrita, em GITHUB_RELEASE_TOKEN. */
function ambienteDoBuilder(publicar) {
  const env = { ...process.env }
  for (const nome of ['GH_TOKEN', 'GITHUB_TOKEN', 'GITHUB_RELEASE_TOKEN', 'EP_DRAFT', 'EP_PRE_RELEASE']) delete env[nome]
  if (publicar) env.GITHUB_RELEASE_TOKEN = tokenDeEscrita() ?? ''
  return env
}

const sujos = () =>
  git('status', '--porcelain')
    .split('\n')
    .filter(Boolean)
    .map((l) => l.slice(3).replace(/^"|"$/g, ''))

function existeTagRemota(tag) {
  return Boolean(tenta(() => git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`)))
}

const opcoes = (() => {
  try {
    return lerArgumentos(process.argv.slice(2))
  } catch (erro) {
    process.stderr.write(`[release] ${erro.message}\n`)
    process.exit(2)
  }
})()

const api = () => criarApiDoGitHub({ dono: publish.dono, repo: publish.repo, token: tokenDeEscrita() ?? '' })

const deps = {
  log,
  versaoAtual: versaoDoPackage,
  async fatos(nova, { ensaio }) {
    const temRemoto = Boolean(tenta(() => git('remote', 'get-url', 'origin')))
    let igualAoRemoto = false
    if (!ensaio && temRemoto) {
      tenta(() => git('fetch', 'origin', 'main', '--tags'))
      igualAoRemoto = tenta(() => git('rev-parse', 'HEAD')) === tenta(() => git('rev-parse', 'origin/main'))
    }
    return {
      arvoreLimpa: sujos().length === 0,
      branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
      temRemoto,
      igualAoRemoto,
      dono: publish.dono,
      repo: publish.repo,
      temTokenDeLeitura: temTokenDeLeitura(),
      temTokenDeEscrita: ensaio ? false : Boolean(tokenDeEscrita()),
      tagLocal: Boolean(git('tag', '-l', `v${nova}`)),
      tagRemota: !ensaio && temRemoto ? existeTagRemota(`v${nova}`) : false
    }
  },
  async fatosDaRetomada(versao) {
    return {
      branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
      temTokenDeEscrita: Boolean(tokenDeEscrita()),
      temTokenDeLeitura: temTokenDeLeitura(),
      commitFeito: git('log', '-1', '--format=%s') === `chore(release): v${versao}`,
      sujos: sujos()
    }
  },
  async check() {
    log('npm run check')
    rodar('npm', ['run', 'check'], { shell, mostrar: true })
  },
  async subirVersao(nova) {
    rodar('npm', ['version', nova, '--no-git-tag-version'], { shell })
    log(`package.json e package-lock.json na ${nova}`)
  },
  async devolverVersao() {
    git('-C', app, 'checkout', '--', 'package.json', 'package-lock.json')
  },
  async gerar(nova, publicar) {
    log(`gerando a ${nova}${publicar ? ' e publicando o rascunho' : ' (sem publicar)'}`)
    rodar('npm', ['run', 'build'], { shell, mostrar: true, env: ambienteDoBuilder(false) })
    rodar('npx', ['electron-builder', '--win', '--publish', publicar ? 'always' : 'never'], { shell, mostrar: true, env: ambienteDoBuilder(publicar) })
    const faltam = nomesDaRelease(nova).filter((n) => !existsSync(join(dist, n)))
    if (faltam.length) throw new Error(`o electron-builder não gerou ${faltam.join(', ')} em dist/`)
  },
  locaisExistem: (versao) => nomesDaRelease(versao).every((n) => existsSync(join(dist, n))),
  locais: (versao) => nomesDaRelease(versao).map((nome) => ({ nome, tamanho: statSync(join(dist, nome)).size })),
  sha512Local: (versao) => createHash('sha512').update(readFileSync(join(dist, `Houdini-Setup-${versao}.exe`))).digest('base64'),
  get api() {
    return api()
  },
  git: {
    /** Idempotente: a retomada pode passar de novo por aqui. */
    async commitETag(nova) {
      if (git('log', '-1', '--format=%s') !== `chore(release): v${nova}`) {
        git('-C', raiz, 'add', 'app/package.json', 'app/package-lock.json')
        git('commit', '-m', `chore(release): v${nova}`)
      }
      if (!git('tag', '-l', `v${nova}`)) git('tag', `v${nova}`)
    },
    async enviar(nova) {
      rodar('git', ['push', 'origin', 'main'], { mostrar: true })
      if (!existeTagRemota(`v${nova}`)) rodar('git', ['push', 'origin', `v${nova}`], { mostrar: true })
    }
  }
}

const r = await rodarRelease(opcoes, deps)
;(r.ok ? process.stdout : process.stderr).write(`[release] ${r.mensagem}\n`)
process.exit(r.ok ? 0 : 1)
