// A linha do `claude` no PC preparado (U3, DESIGN_HOUDINI_NO_ESCRITORIO, Padrão 8 e Decisões 142 e 143): o que sai
// dos argumentos extras, o `--add-dir` da raiz quando a sessão roda numa worktree e a leitura das pastas das outras
// pessoas negada no `--settings` da sessão. Só age com o modo escritório ligado e o PC preparado: quem chama
// (`sessoesDoApp.ts`) passa por aqui só com `escritorioNaLinha()` não nulo, e com ele nulo a linha é a de sempre.
import { readdirSync } from 'node:fs'
import { win32 } from 'node:path'
import { motivoParaRecusarNome } from '@shared/nomeDaPessoa'
import type { WorktreeDoWorker } from '../terminais/catalogo'
import { caminhoNaRegra } from './caminhoNaRegra'

/** Opções que levam valor: na forma `--opção=valor` ou com o valor no item seguinte. */
const COM_VALOR = ['--permission-mode', '--add-dir', '--settings']
/** A família do bypass de permissões, sem valor. `--allow-dangerously-skip-permissions` entra pela Decisão 143. */
const SOZINHAS = ['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions']

/** Teto de regras de M15 por sessão: um `pastaBase` com milhares de pastas não vira um `--settings` gigante. */
const LIMITE_DE_REGRAS = 200

/**
 * M13 (Decisão 143): tira dos argumentos extras o bypass de permissões, o `--permission-mode`, o `--add-dir` e o
 * `--settings`, nas formas com `=` e com o valor no item seguinte (quando ele não começa com `-`). Comparação sem
 * diferenciar maiúsculas. A ordem dos mantidos é a original; cada ignorado sai como estava (o par, com espaço).
 */
export function filtrarExtras(extras: readonly string[]): { mantidos: string[]; ignorados: string[] } {
  const mantidos: string[] = []
  const ignorados: string[] = []
  for (let i = 0; i < extras.length; i++) {
    const x = extras[i]
    const nome = x.split('=')[0].toLowerCase()
    if (SOZINHAS.includes(nome) || (COM_VALOR.includes(nome) && x.includes('='))) {
      ignorados.push(x)
      continue
    }
    if (COM_VALOR.includes(nome)) {
      const seguinte = extras[i + 1]
      ignorados.push(seguinte !== undefined && !seguinte.startsWith('-') ? `${x} ${extras[++i]}` : x)
      continue
    }
    mantidos.push(x)
  }
  return { mantidos, ignorados }
}

/**
 * Caminho do Windows para comparar: barras invertidas, sem `..`, sem barra no fim, minúsculo. `Z:\` e `Z:` viram `z:`
 * (sem a barra, o `normalize` leria `Z:` como "a pasta atual da unidade" e devolveria `Z:.`).
 */
const normal = (caminho: string): string => {
  const barras = caminho.replace(/\//g, '\\')
  return win32
    .normalize(/^[A-Za-z]:$/.test(barras) ? `${barras}\\` : barras)
    .replace(/\\+$/, '')
    .toLowerCase()
}

/**
 * M12: a sessão que roda numa worktree do app (conversa na branch ou worker) recebe a raiz do projeto, para gravar o
 * brief e o `registro.md` em `<projeto>/.claude/orq/tasks/...`. Nunca uma raiz de unidade (`Z:\`), nem a pasta base
 * nem uma pasta acima dela: aí devolve `[]`, como sem worktree. U0: T5, ponto 4b (P-U11): com `=`, como o
 * `--disallowedTools=` do orquestrador (separada, a flag engoliria o pedido).
 */
export function addDirDaSessao(worktree: WorktreeDoWorker | null, pastaBase: string): string[] {
  if (!worktree?.repo) return []
  const raiz = normal(worktree.repo)
  const base = normal(pastaBase)
  if (/^[a-z]:$/.test(raiz) || base === raiz || base.startsWith(`${raiz}\\`)) return []
  return [`--add-dir=${worktree.repo}`]
}

/**
 * M15 (A4): `Read(<pastaBase>/<outra>/**)` para cada subpasta de `pastaBase` que não é a da pessoa, na forma de
 * caminho das regras (`caminhoNaRegra`, R3). Subpasta com nome que a regra do nome recusa (parênteses, colchetes,
 * chaves, reservado) fica fora das regras e volta em `puladas`, para o log. Nunca lança: `pastaBase` ilegível dá
 * `regras: []` e o motivo, que vai ao log, e a sessão abre sem negar a leitura das outras pessoas (AT-U3-8). Passando
 * de `LIMITE_DE_REGRAS`, as que sobram voltam em `alemDoLimite`, também para o log.
 */
export function regrasDasOutrasPessoas(
  pastaBase: string,
  pessoa: string,
  listar: (pasta: string) => string[]
): { regras: string[]; motivo: string | null; puladas: string[]; alemDoLimite: string[] } {
  let nomes: string[]
  try {
    nomes = listar(pastaBase)
  } catch (erro) {
    return { regras: [], motivo: `não consegui listar ${pastaBase} (${(erro as Error).message}); a sessão abre sem negar a leitura das outras pessoas`, puladas: [], alemDoLimite: [] }
  }
  const outras = nomes.filter((n) => n.toLowerCase() !== pessoa.toLowerCase())
  const puladas = outras.filter((n) => motivoParaRecusarNome(n) !== null)
  const aceitas = outras.filter((n) => motivoParaRecusarNome(n) === null)
  const regras = aceitas.slice(0, LIMITE_DE_REGRAS).map((n) => `Read(${caminhoNaRegra(win32.join(pastaBase, n))}**)`)
  return { regras, motivo: null, puladas, alemDoLimite: aceitas.slice(LIMITE_DE_REGRAS) }
}

/** Só as pastas de `pasta` (arquivos soltos na pasta base não são de ninguém). Lança se não conseguir ler. */
export const listarSubpastas = (pasta: string): string[] =>
  readdirSync(pasta, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
