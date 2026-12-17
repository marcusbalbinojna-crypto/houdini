// Cada conversa nova do app numa branch e worktree próprias: `orq/conversa/<C>` em `.claude/worktrees/conversa-<C>`
// do repositório principal (regra do Marcus: nada de pasta irmã). O trabalho só volta para a branch base no fim, com o
// ok do Marcus (skill orq, "Fechar"). Sem git, com HEAD destacado ou com falha do git, a conversa abre como antes, na
// pasta do projeto.
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, rmdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { lerConversa, listarTasks } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { mesmaPasta, raizDasLeituras } from '../canal/worktrees'
import { emCurso } from '../paradas/marcador'
import type { RegistroDeSessao, WorktreeDoWorker } from './catalogo'

/** Os campos que vão para o registro da conversa (`.claude/orq/conversas/<C>.json`) e para o pedido de abertura. */
export type BranchDaConversa = { branch: string; worktree: string; branchBase: string }

export type ConversaNaBranch = BranchDaConversa & { catalogo: WorktreeDoWorker }

/** Roda o git na pasta e devolve a saída sem espaços nas pontas; lança se o git falhar. */
export type GitSincrono = (pasta: string, args: string[]) => string

export const gitSincrono: GitSincrono = (pasta, args) =>
  emCurso(`git ${args.filter((a) => !a.startsWith('-')).slice(0, 2).join(' ')} em ${pasta}`, () =>
    execFileSync('git', ['-C', pasta, ...args], { windowsHide: true, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  )

/**
 * O git num processo filho sem segurar o main: a conversa nova roda 5 comandos (o `worktree add` faz o checkout do
 * repositório inteiro), e com o `execFileSync` o main ficava parado esse tempo todo (1,3 s às 16:57Z de 17/12, logo
 * depois da conversa C-8b80ee; até 30 s por comando com o git preso). Aceita resposta síncrona (os testes injetam).
 */
export type GitAssincrono = (pasta: string, args: string[]) => string | Promise<string>

export const gitAssincrono: GitAssincrono = (pasta, args) =>
  new Promise((resolve, reject) => {
    execFile('git', ['-C', pasta, ...args], { windowsHide: true, encoding: 'utf8', timeout: 30_000 }, (erro, stdout) => {
      if (erro) reject(erro)
      else resolve(String(stdout).trim())
    })
  })

/** `raizPrincipal` com o git assíncrono. */
export async function raizPrincipalSemTravar(pasta: string, git: GitAssincrono = gitAssincrono): Promise<string> {
  const diretorioComum = await git(pasta, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  const listaPorcelain = await git(pasta, ['worktree', 'list', '--porcelain'])
  let core: string | null = null
  try {
    core = (await git(pasta, [`--git-dir=${diretorioComum}`, 'config', '--get', 'core.worktree'])) || null
  } catch {
    core = null
  }
  return raizDasLeituras({ listaPorcelain, diretorioComum, coreWorktree: () => core })
}

/** Raiz do repositório principal, também quando `pasta` é uma worktree dele ou um submódulo (`raizDasLeituras`). */
export function raizPrincipal(pasta: string, git: GitSincrono = gitSincrono): string {
  const diretorioComum = git(pasta, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  return raizDasLeituras({
    listaPorcelain: git(pasta, ['worktree', 'list', '--porcelain']),
    diretorioComum,
    coreWorktree: () => {
      try {
        return git(pasta, [`--git-dir=${diretorioComum}`, 'config', '--get', 'core.worktree']) || null
      } catch {
        return null
      }
    }
  })
}

/**
 * Só uma pasta `conversa-*` direto em `<raiz principal>/.claude/worktrees` é worktree de conversa: o app só aceita,
 * recria e apaga isso. O caminho vem do registro da conversa e do catálogo, que são arquivos editáveis.
 */
export function ehPastaDeConversa(caminho: string, raiz: string | null | undefined): boolean {
  if (!raiz) return false
  return mesmaPasta(dirname(resolve(caminho)), join(raiz, '.claude', 'worktrees')) && basename(resolve(caminho)).startsWith('conversa-')
}

/**
 * Cria a branch da conversa a partir do HEAD da pasta do projeto e a worktree dela. Nulo, sem tocar em nada: o
 * projeto não é a raiz de um repositório git, ou o HEAD está destacado. Nulo com uma linha no log: o git falhou.
 */
export async function criarConversaNaBranch(pastaDoProjeto: string, conversa: string, log: (m: string) => void, git: GitAssincrono = gitAssincrono): Promise<ConversaNaBranch | null> {
  let topo: string
  let branchBase: string
  try {
    topo = await git(pastaDoProjeto, ['rev-parse', '--show-toplevel'])
  } catch {
    return null
  }
  // Projeto numa subpasta do repositório: a worktree não teria a pasta do projeto na raiz; fica como antes.
  if (!mesmaPasta(topo, pastaDoProjeto)) return null
  try {
    branchBase = await git(pastaDoProjeto, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  } catch {
    return null
  }
  const branch = `orq/conversa/${conversa}`
  try {
    const raiz = await raizPrincipalSemTravar(pastaDoProjeto, git)
    const worktree = join(raiz, '.claude', 'worktrees', `conversa-${conversa}`)
    if (existsSync(worktree)) throw new Error(`já existe ${worktree}`)
    await git(pastaDoProjeto, ['worktree', 'add', worktree, '-b', branch, 'HEAD'])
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
 * Apaga a pasta da worktree da conversa que ficou vazia depois de removida pelo git. Só pasta de conversa da raiz
 * dada (`ehPastaDeConversa`; sem raiz conhecida, nada), pasta de verdade (não link), sem `.git` e sem nada dentro; o
 * `rmdirSync` sem recursão também não apaga pasta com conteúdo.
 */
export function apagarPastaVaziaDaConversa(caminho: string | null | undefined, raiz: string | null | undefined, log: (m: string) => void = () => undefined): boolean {
  if (!caminho || !ehPastaDeConversa(caminho, raiz)) return false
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
 * dentro dela), apaga. A raiz vem do git a partir da pasta do projeto, nunca do `repo` gravado no catálogo (arquivo
 * editável); projeto desconhecido, ou git que falha, não apaga nada. Um processo filho que ainda segure a pasta faz
 * a primeira tentativa falhar: tenta de novo uma vez.
 */
export function apagarPastaVaziaAoEncerrar(
  worktree: WorktreeDoWorker | null | undefined,
  pastaDoProjeto: string | null | undefined,
  log: (m: string) => void,
  esperaMs = 3_000,
  git: GitSincrono = gitSincrono
): void {
  if (!worktree || !pastaDoProjeto || !basename(resolve(worktree.caminho)).startsWith('conversa-')) return
  // Pasta que não está lá, ou que ainda é worktree: nada a fazer, e sem chamar o git.
  if (!existsSync(worktree.caminho) || ehWorktree(worktree.caminho)) return
  let raiz: string
  try {
    raiz = raizPrincipal(pastaDoProjeto, git)
  } catch {
    return
  }
  if (apagarPastaVaziaDaConversa(worktree.caminho, raiz) || !existsSync(worktree.caminho)) return
  setTimeout(() => apagarPastaVaziaDaConversa(worktree.caminho, raiz, log), esperaMs).unref?.()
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

/**
 * Onde retomar o orquestrador de uma conversa. A worktree dela, se ainda existe. Se sumiu mas a branch
 * `orq/conversa/<C>` existe, recria a worktree no mesmo caminho a partir dessa branch: o Claude Code guarda a sessão
 * por pasta, e o `--resume` em outra pasta não a acharia. Sem a branch (ou se o git falhar), a pasta do projeto, com
 * uma linha no log. Conversa sem worktree (sem git, ou aberta antes): a pasta do projeto. Só vale caminho de conversa
 * em `.claude/worktrees` da raiz principal (`ehPastaDeConversa`): fora disso, nem aceita, nem recria, nem apaga.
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
  /** Volta para a pasta do projeto; com a raiz conhecida, apaga a pasta vazia se ela for de conversa. */
  const voltar = (motivo: string, raiz: string | null) => {
    log(`conversa ${conversa ?? '?'}: ${motivo}; retoma na pasta do projeto`)
    apagarPastaVaziaDaConversa(alvo.caminho, raiz, log)
    return { pasta: pastaDoProjeto, worktree: null }
  }
  let repo: string
  try {
    repo = raizPrincipal(pastaDoProjeto, git)
  } catch (erro) {
    // Sem raiz conhecida, nada é apagado.
    return voltar(`não achei a raiz do repositório (${String((erro as Error).message).split(/\r?\n/)[0]})`, null)
  }
  if (!/^orq\/conversa\/C-[a-z0-9]{4,12}$/.test(alvo.branch) || !ehPastaDeConversa(alvo.caminho, repo)) {
    return voltar(`a worktree ${alvo.caminho} não é uma worktree de conversa em ${join(repo, '.claude', 'worktrees')}`, repo)
  }
  if (ehWorktree(alvo.caminho)) return { pasta: alvo.caminho, worktree: { caminho: alvo.caminho, branch: alvo.branch, repo } }
  try {
    git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${alvo.branch}`])
  } catch {
    return voltar(`a worktree ${alvo.caminho} sumiu e a branch ${alvo.branch} não existe mais`, repo)
  }
  try {
    // Pasta vazia deixada por uma remoção: some antes; com conteúdo, o git recusa e cai na pasta do projeto.
    apagarPastaVaziaDaConversa(alvo.caminho, repo, log)
    // Registro de worktree cuja pasta foi apagada à mão impediria o `worktree add` no mesmo caminho.
    git(repo, ['worktree', 'prune'])
    git(repo, ['worktree', 'add', alvo.caminho, alvo.branch])
    log(`conversa ${conversa ?? '?'}: worktree ${alvo.caminho} recriada a partir da branch ${alvo.branch}`)
    return { pasta: alvo.caminho, worktree: { caminho: alvo.caminho, branch: alvo.branch, repo } }
  } catch (erro) {
    return voltar(`não recriei a worktree ${alvo.caminho} (${String((erro as Error).message).split(/\r?\n/)[0]})`, repo)
  }
}

/**
 * A worktree da conversa de um orquestrador (do catálogo ou, sem ela, do registro da conversa) não está mais no disco:
 * retomar a recriaria a partir da branch. A retomada automática depois de reiniciar o app não faz isso sozinha (risco v
 * do mapa): deixa para o Retomar do Marcus.
 */
export function worktreeDaConversaSumiu(r: Pick<RegistroDeSessao, 'papel' | 'worktree' | 'conversa'>, pastaDoProjeto: string | undefined): boolean {
  if (r.papel !== 'orquestrador' || !pastaDoProjeto) return false
  const alvo = worktreeConhecida(pastaDoProjeto, r.conversa, r.worktree)
  return Boolean(alvo && !ehWorktree(alvo.caminho))
}

/**
 * A conversa tem alguma task aberta (nem concluída nem cancelada) no quadro do projeto? Só lê os `task.json`, sem git.
 * Conversa desconhecida conta como aberta (fica a mensagem de sempre); task com arquivo ilegível não tem conversa
 * conhecida e não conta.
 */
export function conversaTemTaskAberta(pastaDoProjeto: string, conversa: string | null): boolean {
  if (!conversa) return true
  try {
    return (listarTasks(pastaDoProjeto) as { conversa?: unknown; estado?: unknown }[]).some(
      (t) => t.conversa === conversa && t.estado !== 'concluida' && t.estado !== 'cancelada'
    )
  } catch {
    return true
  }
}

/**
 * Antes de retomar o orquestrador de uma conversa: a pasta e a worktree que ele deve usar (`pastaDaConversa`), como
 * mudança do catálogo. Nulo quando nada muda ou não é orquestrador. Projeto fora do cadastro: sem raiz para conferir,
 * a worktree do catálogo não é aceita (vira nula, e o encerrar não tem o que apagar); a pasta fica como está.
 */
export function mudancaParaReabrir(
  r: Pick<RegistroDeSessao, 'papel' | 'pasta' | 'worktree' | 'conversa'>,
  pastaDoProjeto: string | undefined,
  log: (m: string) => void = () => undefined,
  git: GitSincrono = gitSincrono
): Partial<RegistroDeSessao> | null {
  if (r.papel !== 'orquestrador') return null
  if (!pastaDoProjeto) return r.worktree ? { worktree: null } : null
  const destino = pastaDaConversa(pastaDoProjeto, r.conversa, r.worktree, log, git)
  return destino.pasta === r.pasta && destino.worktree?.caminho === r.worktree?.caminho ? null : destino
}
