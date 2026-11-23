// Worktree de worker (Decisão 20): em `.claude/worktrees` do projeto, numa branch própria, removida ao fim sem
// apagar a branch. Aplica a regra do Marcus sem depender de o agente lembrar dela.
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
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

/** Cria a worktree a partir do HEAD da pasta do orquestrador. */
export async function criarWorktree(pastaDoOrquestrador: string, task: string, nome: string): Promise<WorktreeDoWorker> {
  validarNome(nome)
  // Pasta adicionada no app pode não ser repositório git (S3): conversa abre nela, worker com worktree não.
  const raiz = (
    await git(pastaDoOrquestrador, ['rev-parse', '--show-toplevel']).catch((erro: Error) => {
      throw /not a git repository|não é um repositório git/i.test(erro.message) ? new RecusaDeWorktree(PASTA_SEM_GIT) : erro
    })
  ).trim()
  const caminho = join(raiz, '.claude', 'worktrees', `${task}-${nome}`.slice(0, 80))
  if (existsSync(caminho)) throw new RecusaDeWorktree(`já existe uma worktree em ${caminho}`)
  const branch = `orq/${task}/${nome}`
  await git(pastaDoOrquestrador, ['worktree', 'add', caminho, '-b', branch, 'HEAD'])
  return { caminho, branch, repo: raiz }
}

/**
 * Remove a pasta e mantém a branch, para o orquestrador conferir e integrar. Mudança não commitada impede a remoção.
 * Uma junção `node_modules` é desfeita antes: o `git worktree remove` a seguiria e apagaria o do repositório.
 */
export async function removerWorktree(worktree: WorktreeDoWorker): Promise<void> {
  if (!existsSync(worktree.caminho)) return
  const pendente = (await git(worktree.caminho, ['status', '--porcelain'])).trim()
  if (pendente) throw new RecusaDeWorktree(`a worktree tem mudanças não commitadas; commite ou descarte antes de remover:\n${pendente.slice(0, 500)}`)
  const modulos = join(worktree.caminho, 'node_modules')
  if (existsSync(modulos) && lstatSync(modulos).isSymbolicLink()) rmdirSync(modulos)
  await git(worktree.repo, ['worktree', 'remove', worktree.caminho])
}
