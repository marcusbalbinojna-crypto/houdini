// Efeitos do comando de release que dá para testar contra um repositório git de verdade (revisão da U3, achados 1, 5,
// 6 e 7). Nada aqui fala com o GitHub, roda o electron-builder ou lê o token de escrita. `release.mjs` os usa.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { deveRestaurarEnsaio, tokenDoEnvLocal } from './release-util.mjs'

/** Roda e devolve a saída como veio (sem `trim`: no `git status` o espaço do começo da linha conta). */
function rodarCru(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} saiu com ${r.status}: ${(r.stderr || '').trim().split('\n').slice(-2).join(' | ')}`)
  return r.stdout ?? ''
}
const git = (cwd, ...args) => rodarCru('git', args, cwd).trim()

/**
 * O que o `git status` mostra como mudado, com o caminho a partir da raiz do repositório. `-z`: uma entrada por NUL,
 * "XY caminho", sem aspas; num renomeado (R) ou copiado (C) a entrada seguinte é o nome antigo, que fica de fora.
 */
export function lerSujos(raiz) {
  const partes = rodarCru('git', ['status', '--porcelain', '-z'], raiz).split('\0')
  const sujos = []
  for (let i = 0; i < partes.length; i += 1) {
    const entrada = partes[i]
    if (!entrada) continue
    sujos.push(entrada.slice(3))
    if (entrada[0] === 'R' || entrada[0] === 'C') i += 1
  }
  return sujos
}

/** A pasta do app a partir da raiz, com barras normais ("app"). */
const pastaDoApp = (app, raiz) => relative(raiz, app).replace(/\\/g, '/')
const versaoDoPackage = (app) => JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version

// ---------------------------------------------------------------- ensaio interrompido (achado 6)

/** Marcador em app/dist (ignorado pelo git): um `--ensaio` subiu a versão e ainda não a devolveu. */
export const marcadorDoEnsaio = (app) => join(app, 'dist', 'release-ensaio.json')

export function marcarEnsaio(app, { de, para }) {
  mkdirSync(dirname(marcadorDoEnsaio(app)), { recursive: true })
  writeFileSync(marcadorDoEnsaio(app), `${JSON.stringify({ de, para })}\n`)
}

export function desmarcarEnsaio(app) {
  rmSync(marcadorDoEnsaio(app), { force: true })
}

/** Devolve a versão de um `--ensaio` interrompido (Ctrl+C, terminal fechado), se só ela ficou mudada. */
export function restaurarEnsaioInterrompido(app, raiz) {
  if (!existsSync(marcadorDoEnsaio(app))) return null
  let marcador = {}
  try {
    marcador = JSON.parse(readFileSync(marcadorDoEnsaio(app), 'utf8'))
  } catch {
    // marcador ilegível: só é apagado
  }
  const decisao = deveRestaurarEnsaio({ marcador, sujos: lerSujos(raiz), versaoAtual: versaoDoPackage(app), pastaDoApp: pastaDoApp(app, raiz) })
  if (decisao === 'restaurar') git(app, 'checkout', '--', 'package.json', 'package-lock.json')
  if (decisao === 'restaurar' || decisao === 'apagar-marcador') desmarcarEnsaio(app)
  return decisao === 'restaurar' ? { restaurou: true, de: marcador.de, para: marcador.para } : decisao === 'manter' ? { restaurou: false, motivo: 'há outras mudanças além da versão' } : null
}

// ---------------------------------------------------------------- o commit que gerou o instalador (achado 5)

/** O commit do código: o HEAD; se o HEAD já é o commit da release desta versão, o pai dele. */
export function commitDaFonte(raiz, versao) {
  const assunto = git(raiz, 'log', '-1', '--format=%s')
  return git(raiz, 'rev-parse', assunto === `chore(release): v${versao}` ? 'HEAD^' : 'HEAD')
}

const registroDoBuild = (app) => join(app, 'dist', 'release.json')

/** Gravado ao gerar: de qual commit saiu o instalador da versão. */
export function gravarCommitDoBuild(app, versao, commit) {
  mkdirSync(dirname(registroDoBuild(app)), { recursive: true })
  writeFileSync(registroDoBuild(app), `${JSON.stringify({ versao, commit })}\n`)
}

export function commitDoBuild(app, versao) {
  try {
    const r = JSON.parse(readFileSync(registroDoBuild(app), 'utf8'))
    return r.versao === versao && typeof r.commit === 'string' ? r.commit : null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- token de leitura no build (achado 7)

/** O token que o build vai gravar: o do ambiente, se tiver valor (ele vale mais que o arquivo), ou o do app/.env.local. */
export function tokenDeLeituraEsperado(app, env) {
  const doAmbiente = env.MAIN_VITE_ATUALIZACAO_TOKEN?.trim()
  if (doAmbiente) return doAmbiente
  try {
    return tokenDoEnvLocal(readFileSync(join(app, '.env.local'), 'utf8'))
  } catch {
    return null
  }
}

/** Depois do build: o token de leitura está em out/main. Sem ele, o instalador não se atualizaria. */
export function conferirTokenNoBuild(app, token) {
  const principal = readFileSync(join(app, 'out', 'main', 'index.js'), 'utf8')
  if (!token || !principal.includes(token)) throw new Error('o token de leitura não foi embutido em out/main: o instalador não conseguiria se atualizar')
}
