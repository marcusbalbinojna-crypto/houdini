// Efeitos do comando de release que dá para testar contra um repositório git de verdade (revisão da U3, achados 1, 5,
// 6 e 7). Nada aqui fala com o GitHub, roda o electron-builder ou lê o token de escrita. `release.mjs` os usa.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { deveRestaurarEnsaio } from './release-util.mjs'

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

// ---------------------------------------------------------------- nenhum token no build (repo público)

/** O prefixo do token fine-grained do GitHub. Montado em partes para este arquivo não casar com a própria busca. */
export const PREFIXO_DO_TOKEN = ['github', 'pat', ''].join('_')

/** Os arquivos de `out/` (tudo vai para o app.asar) que trazem um token do GitHub, relativos a `app`. Só os nomes. */
export function arquivosComToken(app) {
  const out = join(app, 'out')
  if (!existsSync(out)) return []
  return readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath ?? e.path, e.name))
    .filter((arquivo) => readFileSync(arquivo).includes(PREFIXO_DO_TOKEN))
    .map((arquivo) => relative(app, arquivo).split('\\').join('/'))
    .sort()
}

/**
 * Depois do build e antes de empacotar: as releases são públicas e o app não usa token, então nenhum pode ir dentro do
 * instalador. Sem `out/main/index.js` o build falhou e a guarda também para. Nunca imprime o valor, só onde está.
 */
export function conferirSemTokenNoBuild(app) {
  if (!existsSync(join(app, 'out', 'main', 'index.js'))) throw new Error('não achei out/main/index.js: o build não gerou o processo principal')
  const achados = arquivosComToken(app)
  if (achados.length) {
    throw new Error(
      `o build gravou um token do GitHub (${PREFIXO_DO_TOKEN}…) em ${achados.join(', ')}: o instalador o levaria para todo mundo. O app não usa mais token (as releases são públicas); ache de onde ele veio (app/.env.local, variáveis MAIN_VITE_ do terminal), tire e gere de novo`
    )
  }
}
