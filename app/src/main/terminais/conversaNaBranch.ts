// Cada conversa nova do app numa branch e worktree próprias: `orq/conversa/<C>` em `.claude/worktrees/conversa-<C>`
// do repositório principal (regra do Marcus: nada de pasta irmã). O trabalho só volta para a branch base no fim, com o
// ok do Marcus (skill orq, "Fechar"). Sem git, com HEAD destacado ou com falha do git, a conversa abre como antes, na
// pasta do projeto.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { lerConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { RegistroDeSessao, WorktreeDoWorker } from './catalogo'

/** Os campos que vão para o registro da conversa (`.claude/orq/conversas/<C>.json`) e para o pedido de abertura. */
export type BranchDaConversa = { branch: string; worktree: string; branchBase: string }

export type ConversaNaBranch = BranchDaConversa & { catalogo: WorktreeDoWorker }

/** Roda o git na pasta e devolve a saída sem espaços nas pontas; lança se o git falhar. */
export type GitSincrono = (pasta: string, args: string[]) => string

export const gitSincrono: GitSincrono = (pasta, args) =>
  execFileSync('git', ['-C', pasta, ...args], { windowsHide: true, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const mesmaPasta = (a: string, b: string): boolean => {
  const n = (p: string) => resolve(p).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b)
}

/** Raiz do repositório principal (o pai do diretório git comum), também quando `pasta` é uma worktree. */
export function raizPrincipal(pasta: string, git: GitSincrono = gitSincrono): string {
  return dirname(git(pasta, ['rev-parse', '--path-format=absolute', '--git-common-dir']))
}

/**
 * Cria a branch da conversa a partir do HEAD da pasta do projeto e a worktree dela. Nulo, sem tocar em nada: o
 * projeto não é a raiz de um repositório git, ou o HEAD está destacado. Nulo com uma linha no log: o git falhou.
 */
export function criarConversaNaBranch(pastaDoProjeto: string, conversa: string, log: (m: string) => void, git: GitSincrono = gitSincrono): ConversaNaBranch | null {
  let topo: string
  let branchBase: string
  try {
    topo = git(pastaDoProjeto, ['rev-parse', '--show-toplevel'])
  } catch {
    return null
  }
  // Projeto numa subpasta do repositório: a worktree não teria a pasta do projeto na raiz; fica como antes.
  if (!mesmaPasta(topo, pastaDoProjeto)) return null
  try {
    branchBase = git(pastaDoProjeto, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  } catch {
    return null
  }
  const branch = `orq/conversa/${conversa}`
  try {
    const raiz = raizPrincipal(pastaDoProjeto, git)
    const worktree = join(raiz, '.claude', 'worktrees', `conversa-${conversa}`)
    if (existsSync(worktree)) throw new Error(`já existe ${worktree}`)
    git(pastaDoProjeto, ['worktree', 'add', worktree, '-b', branch, 'HEAD'])
    return { branch, worktree, branchBase, catalogo: { caminho: worktree, branch, repo: raiz } }
  } catch (erro) {
    log(`conversa ${conversa}: não criei a branch e a worktree próprias, abre na pasta do projeto (${String((erro as Error).message).split(/\r?\n/)[0]})`)
    return null
  }
}

/** Os campos do registro da conversa, sem o que é só do catálogo. */
export const camposDoRegistro = (c: ConversaNaBranch | null): BranchDaConversa | null => (c ? { branch: c.branch, worktree: c.worktree, branchBase: c.branchBase } : null)

/**
 * Onde reabrir o orquestrador: a worktree que ele tinha, se ainda existe; senão a pasta do projeto. Vale o `.git` e não
 * só a pasta: no Windows, remover a worktree em que o orquestrador roda tira os arquivos e o registro do git e deixa a
 * pasta vazia (ela está em uso).
 */
export const pastaParaRetomar = (pastaAnterior: string | null | undefined, pastaDoProjeto: string): string =>
  pastaAnterior && existsSync(join(pastaAnterior, '.git')) ? pastaAnterior : pastaDoProjeto

/** Orquestrador cuja worktree da conversa foi removida: volta para a pasta do projeto, sem a worktree no catálogo. */
export function mudancaParaReabrir(r: Pick<RegistroDeSessao, 'papel' | 'pasta'>, pastaDoProjeto: string | undefined): Partial<RegistroDeSessao> | null {
  if (r.papel !== 'orquestrador' || !pastaDoProjeto) return null
  const pasta = pastaParaRetomar(r.pasta, pastaDoProjeto)
  return pasta === r.pasta ? null : { pasta, worktree: null }
}

/** Pasta de uma conversa sem terminal no catálogo: a worktree gravada no registro dela, se ainda existe. */
export function pastaDaConversa(pastaDoProjeto: string, conversa: string): string {
  let worktree: unknown = null
  try {
    worktree = (lerConversa(pastaDoProjeto, conversa) as { worktree?: unknown } | null)?.worktree ?? null
  } catch {
    // registro ilegível: pasta do projeto
  }
  return pastaParaRetomar(typeof worktree === 'string' ? worktree : null, pastaDoProjeto)
}
