// O PATH que um instalador acabou de gravar. O winget e os instaladores nativos mudam o PATH no registro (Machine e
// User), e o processo do app continua com o PATH de quando abriu: o `where` não acharia nada novo. Antes de detectar,
// o app relê os dois do registro e monta o PATH dele de novo, como um terminal novo faria. Os terminais que o app
// abre depois herdam o PATH novo (o gerente lê o `process.env` na hora de abrir).
import type { ComandoCurto } from '../comandoCurto'

const SEPARADOR = '--orq-path--'

/**
 * Lê os dois pelo .NET, que já devolve o REG_EXPAND_SZ expandido, em UTF-8 (o `reg query` sai na página de código do
 * console e estraga pastas com acento).
 */
export const LEITURA_DO_PATH = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetEnvironmentVariable('Path', 'Machine'); '${SEPARADOR}'; [Environment]::GetEnvironmentVariable('Path', 'User')`

/** As duas partes da saída da leitura; nulo se o separador não veio (a leitura falhou). */
export function partesDaLeitura(saida: string): { maquina: string; usuario: string } | null {
  const linhas = saida.split(/\r?\n/)
  const meio = linhas.findIndex((l) => l.trim() === SEPARADOR)
  if (meio < 0) return null
  const juntar = (trecho: string[]) => trecho.map((l) => l.trim()).filter(Boolean).join(';')
  return { maquina: juntar(linhas.slice(0, meio)), usuario: juntar(linhas.slice(meio + 1)) }
}

/** `%VAR%` que sobrou sem expandir, pelo ambiente do app (sem diferença de maiúsculas). Desconhecida fica como está. */
export function expandirVariaveis(texto: string, env: NodeJS.ProcessEnv): string {
  const chaves = new Map(Object.keys(env).map((k) => [k.toUpperCase(), k]))
  return texto.replace(/%([^%;]+)%/g, (todo, nome: string) => {
    const chave = chaves.get(nome.toUpperCase())
    const valor = chave ? env[chave] : undefined
    return typeof valor === 'string' ? valor : todo
  })
}

const normalizar = (pasta: string) => pasta.trim().replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/**
 * Máquina, depois usuário (a ordem do Windows), depois o que só o processo tinha (o que o `npm run dev` põe na frente,
 * por exemplo). Sem repetir pasta: barra final, barra normal e maiúsculas não contam.
 */
export function juntarPath(maquina: string, usuario: string, atual: string): string {
  const vistas = new Set<string>()
  const saida: string[] = []
  for (const pasta of [maquina, usuario, atual].flatMap((p) => p.split(';'))) {
    const chave = normalizar(pasta)
    if (!chave || vistas.has(chave)) continue
    vistas.add(chave)
    saida.push(pasta.trim())
  }
  return saida.join(';')
}

/** A chave do PATH no objeto de ambiente ("Path" no Windows); sem nenhuma, "Path". */
function chaveDoPath(env: NodeJS.ProcessEnv): string {
  return Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'Path'
}

/**
 * Relê o PATH do registro e o põe no `env` (o `process.env` do app). Falso quando a leitura falhou: o PATH fica como
 * estava, e a detecção segue com ele.
 */
export async function atualizarPathDoRegistro(comando: ComandoCurto, powershell: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const r = await comando(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', LEITURA_DO_PATH], { tempoMs: 15_000, limiteBytes: 256 * 1024 })
  const partes = r.codigo === 0 ? partesDaLeitura(r.saida) : null
  if (!partes) return false
  const chave = chaveDoPath(env)
  env[chave] = juntarPath(expandirVariaveis(partes.maquina, env), expandirVariaveis(partes.usuario, env), env[chave] ?? '')
  return true
}
