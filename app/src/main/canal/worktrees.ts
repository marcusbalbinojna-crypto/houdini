// Worktree de worker (Decisão 20): em `.claude/worktrees` do projeto, numa branch própria, removida ao fim sem
// apagar a branch. Aplica a regra do Marcus sem depender de o agente lembrar dela.
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, rmdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { WorktreeDoWorker } from '../terminais/catalogo'

export class RecusaDeWorktree extends Error {}

const NOME = /^[a-z0-9][a-z0-9-]{0,39}$/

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

/**
 * Cria a worktree a partir do HEAD da pasta do orquestrador (a branch da conversa, quando ele roda na worktree dela).
 * Fica em `.claude/worktrees` do repositório principal, nunca aninhada dentro de outra worktree: a raiz é o pai do
 * diretório git comum, que numa worktree aponta para o `.git` do principal.
 */
export async function criarWorktree(pastaDoOrquestrador: string, task: string, nome: string): Promise<WorktreeDoWorker> {
  validarNome(nome)
  const raiz = dirname((await git(pastaDoOrquestrador, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim())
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
