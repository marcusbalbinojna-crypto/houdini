// Worktree de worker (Decisão 20): em `.claude/worktrees` do projeto, numa branch própria, removida ao fim sem
// apagar a branch. Aplica a regra do Marcus sem depender de o agente lembrar dela.
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, rmdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { WorktreeDoWorker } from '../terminais/catalogo'

export class RecusaDeWorktree extends Error {}

const NOME = /^[a-z0-9][a-z0-9-]{0,39}$/

export const PASTA_SEM_GIT = 'a pasta do projeto não é repositório git; workers com worktree não abrem nela'

function git(pasta: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', pasta, ...args], { windowsHide: true, encoding: 'utf8', timeout: 60_000 }, (erro, stdout, stderr) => {
      if (erro) reject(new RecusaDeWorktree((stderr || erro.message).trim()))
      else resolve(stdout)
    })
  })
}

export function validarNome(nome: string): string {
  if (!NOME.test(nome)) throw new RecusaDeWorktree('nome de worktree aceita só letras minúsculas, números e hífen (até 40)')
  return nome
}

export const mesmaPasta = (a: string, b: string): boolean => {
  const n = (p: string) => resolve(p).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b)
}

/** As três leituras do git de que a raiz principal depende; `coreWorktree` só é pedido no caso do submódulo. */
export type LeiturasDaRaiz = { listaPorcelain: string; diretorioComum: string; coreWorktree: () => string | null }

/**
 * Raiz do repositório principal, também quando a pasta é uma worktree dele: a primeira entrada de
 * `git worktree list --porcelain`. Num submódulo o git (2.54) lista ali o próprio diretório git (`.git/modules/<sub>`):
 * nesse caso a raiz é o `core.worktree` desse diretório. Sem nenhum dos dois, lança.
 */
export function raizDasLeituras(l: LeiturasDaRaiz): string {
  const linha = l.listaPorcelain.split(/\r?\n/).find((x) => x.startsWith('worktree '))
  const entrada = linha ? linha.slice('worktree '.length).trim() : ''
  if (entrada && !mesmaPasta(entrada, l.diretorioComum)) return resolve(entrada)
  const core = l.coreWorktree()
  if (!core) throw new RecusaDeWorktree(`não achei a pasta de trabalho do repositório de ${l.diretorioComum}`)
  return resolve(l.diretorioComum, core)
}

/**
 * Cria a worktree a partir do HEAD da pasta do orquestrador (a branch da conversa, quando ele roda na worktree dela).
 * Fica em `.claude/worktrees` do repositório principal (`raizDasLeituras`), nunca aninhada dentro de outra worktree.
 */
export async function criarWorktree(pastaDoOrquestrador: string, task: string, nome: string): Promise<WorktreeDoWorker> {
  validarNome(nome)
  // Pasta adicionada no app pode não ser repositório git (S3): conversa abre nela, worker com worktree não.
  const listaPorcelain = await git(pastaDoOrquestrador, ['worktree', 'list', '--porcelain']).catch((erro: Error) => {
    throw /not a git repository|não é um repositório git/i.test(erro.message) ? new RecusaDeWorktree(PASTA_SEM_GIT) : erro
  })
  const diretorioComum = (await git(pastaDoOrquestrador, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim()
  // Sem `core.worktree` (o caso comum) o git sai com erro: vale nulo.
  const core = (await git(pastaDoOrquestrador, [`--git-dir=${diretorioComum}`, 'config', '--get', 'core.worktree']).catch(() => '')).trim() || null
  let raiz: string
  try {
    raiz = raizDasLeituras({ listaPorcelain, diretorioComum, coreWorktree: () => core })
  } catch {
    // Diretório git separado (`--separate-git-dir`): a lista traz o próprio diretório git e não há `core.worktree`.
    // Vale a pasta de trabalho, como antes.
    raiz = resolve((await git(pastaDoOrquestrador, ['rev-parse', '--show-toplevel'])).trim())
  }
  const caminho = join(raiz, '.claude', 'worktrees', `${task}-${nome}`.slice(0, 80))
  if (existsSync(caminho)) throw new RecusaDeWorktree(`já existe uma worktree em ${caminho}`)
  const branch = `orq/${task}/${nome}`
  await git(pastaDoOrquestrador, ['worktree', 'add', caminho, '-b', branch, 'HEAD'])
  return { caminho, branch, repo: raiz }
}

/**
 * Junções `node_modules` na raiz da worktree e nas subpastas de primeiro nível (`app/node_modules`): o
 * `git worktree remove` as seguiria e apagaria o `node_modules` do repositório principal. Só desfaz o link.
 */
export function desfazerJuncoesNodeModules(caminho: string): void {
  const candidatos = [join(caminho, 'node_modules')]
  for (const item of readdirSync(caminho, { withFileTypes: true })) {
    if (item.isDirectory() && item.name !== '.git' && item.name !== 'node_modules') candidatos.push(join(caminho, item.name, 'node_modules'))
  }
  for (const modulos of candidatos) {
    let link = false
    try {
      link = lstatSync(modulos).isSymbolicLink()
    } catch {
      continue
    }
    if (link) rmdirSync(modulos)
  }
}

/**
 * Remove a pasta e mantém a branch, para o orquestrador conferir e integrar. Mudança não commitada impede a remoção.
 * As junções `node_modules` são desfeitas antes (`desfazerJuncoesNodeModules`).
 */
export async function removerWorktree(worktree: WorktreeDoWorker): Promise<void> {
  if (!existsSync(worktree.caminho)) return
  const pendente = (await git(worktree.caminho, ['status', '--porcelain'])).trim()
  if (pendente) throw new RecusaDeWorktree(`a worktree tem mudanças não commitadas; commite ou descarte antes de remover:\n${pendente.slice(0, 500)}`)
  desfazerJuncoesNodeModules(worktree.caminho)
  await git(worktree.repo, ['worktree', 'remove', worktree.caminho])
}
