// `npm run release -- [patch|minor|major|X.Y.Z] [--ensaio | --retomar] [--sim]` (Decisão 112, D-005). SÓ O MARCUS
// RODA sem `--ensaio`: confere, pede a versão digitada, sobe a versão, gera, publica a release como rascunho, confere,
// faz o commit e a tag, envia e promove. `--ensaio` faz os passos 1 a 3 sem publicar, sem tag, sem push, e devolve o
// package.json à versão anterior. O token de escrita vem de GITHUB_RELEASE_TOKEN ou do `gh auth token` (D-018); nunca
// é gravado nem impresso, e só vai para o ambiente do electron-builder que publica. A regra mora em `release-util.mjs`
// e os efeitos testáveis em `release-efeitos.mjs`, os dois com testes.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import * as efeitos from './release-efeitos.mjs'
import { criarApiDoGitHub, lerArgumentos, lerPublish, nomesDaRelease, recusaDoNpm, rodarRelease } from './release-util.mjs'
import { argumentoDoBuilder, exigirServicoNoLatest, servicoDoBuild, servicoNoLatest } from './servico-do-build.mjs'

// Antes de tudo (antes de qualquer git ou gh): `npm run release --ensaio`, sem o "--", chegaria aqui como uma release
// de verdade, sem argumento nenhum (revisão da U3, achado 2).
const recusa = recusaDoNpm(process.env)
if (recusa) {
  process.stderr.write(`[release] ${recusa}\n`)
  process.exit(2)
}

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

const opcoes = (() => {
  try {
    return lerArgumentos(process.argv.slice(2))
  } catch (erro) {
    process.stderr.write(`[release] ${erro.message}\n`)
    process.exit(2)
  }
})()

const raiz = git('rev-parse', '--show-toplevel')
const versaoDoPackage = () => JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version
const publish = lerPublish(readFileSync(join(app, 'electron-builder.yml'), 'utf8'))
const temTokenDeLeitura = () => Boolean(efeitos.tokenDeLeituraEsperado(app, process.env))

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

function existeTagRemota(tag) {
  return Boolean(tenta(() => git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`)))
}

/** A versão digitada, antes de publicar de verdade. Sem terminal interativo, não publica (use --sim). */
async function confirmar(versao) {
  if (!process.stdin.isTTY) {
    log('sem terminal interativo para confirmar; para publicar sem a pergunta, use --sim')
    return false
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const resposta = await rl.question(`[release] Isto publica a v${versao} no GitHub: commit, tag, push e a release visível para o Houdini instalado.\n[release] Digite ${versao} para publicar (qualquer outra coisa cancela): `)
    return resposta.trim() === versao
  } finally {
    rl.close()
  }
}

const api = () => criarApiDoGitHub({ dono: publish.dono, repo: publish.repo, token: tokenDeEscrita() ?? '' })

const deps = {
  log,
  versaoAtual: versaoDoPackage,
  restaurarEnsaioInterrompido: async () => efeitos.restaurarEnsaioInterrompido(app, raiz),
  marcarEnsaio: async (de, para) => efeitos.marcarEnsaio(app, { de, para }),
  desmarcarEnsaio: async () => efeitos.desmarcarEnsaio(app),
  confirmar,
  async fatos(nova, { ensaio }) {
    const temRemoto = Boolean(tenta(() => git('remote', 'get-url', 'origin')))
    let igualAoRemoto = false
    if (!ensaio && temRemoto) {
      tenta(() => git('fetch', 'origin', 'main', '--tags'))
      igualAoRemoto = tenta(() => git('rev-parse', 'HEAD')) === tenta(() => git('rev-parse', 'origin/main'))
    }
    return {
      arvoreLimpa: efeitos.lerSujos(raiz).length === 0,
      branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
      temRemoto,
      igualAoRemoto,
      dono: publish.dono,
      repo: publish.repo,
      temTokenDeLeitura: temTokenDeLeitura(),
      tokenNoAmbiente: process.env.MAIN_VITE_ATUALIZACAO_TOKEN,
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
      tokenNoAmbiente: process.env.MAIN_VITE_ATUALIZACAO_TOKEN,
      commitFeito: git('log', '-1', '--format=%s') === `chore(release): v${versao}`,
      sujos: efeitos.lerSujos(raiz)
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
    // De qual commit o instalador sai: o passo 5 confere que o HEAD não mudou até lá (achado 5).
    const commit = efeitos.commitDaFonte(raiz, nova)
    rodar('npm', ['run', 'build'], { shell, mostrar: true, env: ambienteDoBuilder(false) })
    // O token de leitura tem de estar no out/main antes de empacotar (achado 7).
    efeitos.conferirTokenNoBuild(app, efeitos.tokenDeLeituraEsperado(app, process.env))
    // U4: o serviço de terminais que esta versão leva vai no latest.yml; o Houdini instalado o lê antes de instalar e
    // avisa se a versão nova traz o serviço de outro protocolo (os terminais ficariam fora do app).
    const servico = servicoDoBuild(app)
    log(`serviço de terminais desta versão: protocolo ${servico.protocolo}, geração ${servico.geracao}`)
    rodar('npx', ['electron-builder', '--win', '--publish', publicar ? 'always' : 'never', argumentoDoBuilder(servico.valor)], { shell, mostrar: true, env: ambienteDoBuilder(publicar) })
    const faltam = nomesDaRelease(nova).filter((n) => !existsSync(join(dist, n)))
    if (faltam.length) throw new Error(`o electron-builder não gerou ${faltam.join(', ')} em dist/`)
    // Ainda rascunho: se o campo não foi, a release não é promovida e o Houdini instalado não a vê.
    exigirServicoNoLatest(readFileSync(join(dist, 'latest.yml'), 'utf8'), servico.valor)
    efeitos.gravarCommitDoBuild(app, nova, commit)
  },
  commitDoBuild: (versao) => efeitos.commitDoBuild(app, versao),
  locaisExistem: (versao) => nomesDaRelease(versao).every((n) => existsSync(join(dist, n))),
  locais: (versao) => nomesDaRelease(versao).map((nome) => ({ nome, tamanho: statSync(join(dist, nome)).size })),
  // U4: o serviço de terminais que o latest.yml gerado aqui leva; o passo 4 exige o mesmo no rascunho.
  servicoLocal: (versao) => {
    const local = existsSync(join(dist, 'latest.yml')) ? readFileSync(join(dist, 'latest.yml'), 'utf8') : ''
    return local.includes(`version: ${versao}`) ? servicoNoLatest(local) : null
  },
  sha512Local: (versao) => createHash('sha512').update(readFileSync(join(dist, `Houdini-Setup-${versao}.exe`))).digest('base64'),
  get api() {
    return api()
  },
  git: {
    commitDaFonte: async (versao) => efeitos.commitDaFonte(raiz, versao),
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

// Ctrl+C no ensaio (achado 6): o filho (build, electron-builder) recebe o Ctrl+C e sai; com o ouvinte, este processo
// não morre junto, e o `finally` do roteiro devolve a versão. Se algo escapar, a próxima execução a devolve pelo marcador.
let interrompido = false
if (opcoes.ensaio) {
  process.on('SIGINT', () => {
    interrompido = true
    log('interrompido: devolvendo a versão do package.json antes de sair')
  })
}

const r = await rodarRelease(opcoes, deps)
;(r.ok ? process.stdout : process.stderr).write(`[release] ${r.mensagem}\n`)
process.exit(interrompido ? 130 : r.ok ? 0 : 1)
