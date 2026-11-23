// Cada conversa nova do app numa branch e worktree próprias: `orq/conversa/<C>` em `.claude/worktrees/conversa-<C>`
// do repositório principal (regra do Marcus: nada de pasta irmã). O trabalho só volta para a branch base no fim, com o
// ok do Marcus (skill orq, "Fechar"). Sem git, com HEAD destacado ou com falha do git, a conversa abre como antes, na
// pasta do projeto.
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, rmdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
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
 * Tem `.git`: é uma worktree de verdade. No Windows, remover a worktree em que o orquestrador roda tira os arquivos e
 * o registro do git e deixa a pasta vazia (ela está em uso): por isso vale o `.git`, não só a pasta existir.
 */
const ehWorktree = (pasta: string): boolean => existsSync(join(pasta, '.git'))

/**
 * Apaga a pasta da worktree da conversa que ficou vazia depois de removida pelo git. Só pasta de verdade (não link),
 * sem `.git` e sem nada dentro; o `rmdirSync` sem recursão também não apaga pasta com conteúdo.
 */
export function apagarPastaVaziaDaConversa(caminho: string | null | undefined, log: (m: string) => void = () => undefined): boolean {
  if (!caminho) return false
  try {
    if (!lstatSync(caminho).isDirectory() || ehWorktree(caminho) || readdirSync(caminho).length > 0) return false
    rmdirSync(caminho)
    return true
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') log(`pasta vazia da conversa ${caminho} não foi apagada: ${(erro as Error).message}`)
    return false
  }
}

/**
 * O terminal do orquestrador encerrou: se a pasta da worktree da conversa ficou vazia (o orquestrador a removeu de
 * dentro dela), apaga. Um processo filho que ainda segure a pasta faz a primeira tentativa falhar: tenta de novo uma vez.
 */
export function apagarPastaVaziaAoEncerrar(caminho: string | null | undefined, log: (m: string) => void, esperaMs = 3_000): void {
  if (!caminho || apagarPastaVaziaDaConversa(caminho)) return
  if (!existsSync(caminho)) return
  setTimeout(() => apagarPastaVaziaDaConversa(caminho, log), esperaMs).unref?.()
}

/** A worktree da conversa pelo catálogo ou, sem ela, pelo registro da conversa (`branch` e `worktree`). */
function worktreeConhecida(pastaDoProjeto: string, conversa: string | null, doCatalogo: WorktreeDoWorker | null): { caminho: string; branch: string } | null {
  if (doCatalogo) return doCatalogo
  if (!conversa) return null
  try {
    const r = lerConversa(pastaDoProjeto, conversa) as { worktree?: unknown; branch?: unknown } | null
    if (typeof r?.worktree === 'string' && typeof r.branch === 'string') return { caminho: r.worktree, branch: r.branch }
  } catch {
    // registro ilegível: sem worktree conhecida
  }
  return null
}

const dentroDe = (pasta: string, raiz: string): boolean => {
  const r = relative(resolve(raiz), resolve(pasta))
  return Boolean(r) && !r.startsWith('..') && !isAbsolute(r)
}

/**
 * Onde retomar o orquestrador de uma conversa. A worktree dela, se ainda existe. Se sumiu mas a branch
 * `orq/conversa/<C>` existe, recria a worktree no mesmo caminho a partir dessa branch: o Claude Code guarda a sessão
 * por pasta, e o `--resume` em outra pasta não a acharia. Sem a branch (ou se o git falhar), a pasta do projeto, com
 * uma linha no log. Conversa sem worktree (sem git, ou aberta antes): a pasta do projeto.
 */
export function pastaDaConversa(
  pastaDoProjeto: string,
  conversa: string | null,
  doCatalogo: WorktreeDoWorker | null,
  log: (m: string) => void,
  git: GitSincrono = gitSincrono
): { pasta: string; worktree: WorktreeDoWorker | null } {
  const alvo = worktreeConhecida(pastaDoProjeto, conversa, doCatalogo)
  if (!alvo) return { pasta: pastaDoProjeto, worktree: null }
  let repo = doCatalogo?.repo ?? null
  // A worktree da conversa é <repo>/.claude/worktrees/conversa-<C>: o repositório fica três pastas acima.
  if (ehWorktree(alvo.caminho)) return { pasta: alvo.caminho, worktree: { caminho: alvo.caminho, branch: alvo.branch, repo: repo ?? dirname(dirname(dirname(alvo.caminho))) } }
  const voltar = (motivo: string) => {
    log(`conversa ${conversa ?? '?'}: ${motivo}; retoma na pasta do projeto`)
    apagarPastaVaziaDaConversa(alvo.caminho, log)
    return { pasta: pastaDoProjeto, worktree: null }
  }
  try {
    repo = raizPrincipal(pastaDoProjeto, git)
    // Só recria worktree de conversa, em `.claude/worktrees` do repositório principal: o registro é um arquivo editável.
    if (!/^orq\/conversa\/C-[a-z0-9]{4,12}$/.test(alvo.branch) || !dentroDe(alvo.caminho, join(repo, '.claude', 'worktrees'))) {
      return voltar(`a worktree ${alvo.caminho} sumiu e não é uma worktree de conversa que o app recria`)
    }
    try {
      git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${alvo.branch}`])
    } catch {
      return voltar(`a worktree ${alvo.caminho} sumiu e a branch ${alvo.branch} não existe mais`)
    }
    // Pasta vazia deixada por uma remoção: some antes; com conteúdo, o git recusa e cai na pasta do projeto.
    apagarPastaVaziaDaConversa(alvo.caminho, log)
    // Registro de worktree cuja pasta foi apagada à mão impediria o `worktree add` no mesmo caminho.
    git(repo, ['worktree', 'prune'])
    git(repo, ['worktree', 'add', alvo.caminho, alvo.branch])
    log(`conversa ${conversa ?? '?'}: worktree ${alvo.caminho} recriada a partir da branch ${alvo.branch}`)
    return { pasta: alvo.caminho, worktree: { caminho: alvo.caminho, branch: alvo.branch, repo } }
  } catch (erro) {
    return voltar(`não recriei a worktree ${alvo.caminho} (${String((erro as Error).message).split(/\r?\n/)[0]})`)
  }
}

/**
 * Antes de retomar o orquestrador de uma conversa: a pasta e a worktree que ele deve usar (`pastaDaConversa`), como
 * mudança do catálogo. Nulo quando nada muda ou não é orquestrador.
 */
export function mudancaParaReabrir(
  r: Pick<RegistroDeSessao, 'papel' | 'pasta' | 'worktree' | 'conversa'>,
  pastaDoProjeto: string | undefined,
  log: (m: string) => void = () => undefined,
  git: GitSincrono = gitSincrono
): Partial<RegistroDeSessao> | null {
  if (r.papel !== 'orquestrador' || !pastaDoProjeto) return null
  const destino = pastaDaConversa(pastaDoProjeto, r.conversa, r.worktree, log, git)
  return destino.pasta === r.pasta && destino.worktree?.caminho === r.worktree?.caminho ? null : destino
}
