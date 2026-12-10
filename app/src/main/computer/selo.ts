// O selo do app (Decisão 151): `<userData>\computer\selo.bin`, cifrado com o `safeStorage` (DPAPI do usuário no
// Windows), com o que o app adota ao abrir: o "Sempre permitir", o Parar e, na U4, o hash de cada Tarefa. Um programa
// que escreve nos arquivos do app não refaz o selo por um caminho de shell; sem selo legível, vale o lado fechado.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** O `safeStorage` do Electron na forma assíncrona (a síncrona sai no Electron 46), injetado para os testes. */
export type CifraDoSelo = {
  isAsyncEncryptionAvailable(): Promise<boolean>
  encryptStringAsync(texto: string): Promise<Buffer>
  decryptStringAsync(dados: Buffer): Promise<{ result: string; shouldReEncrypt?: boolean }>
}

/** Uma Tarefa no selo (U4): o hash dos campos que dizem o que roda e o `conferidoAte` que vale. */
export type TarefaNoSelo = { hash: string; conferidoAte: string | null }

export type Selo = {
  v: 1
  /** As chaves do "Sempre permitir" (`calc`, `mstsc|dominio`). */
  semprePermitidos: string[]
  /** Ausente num selo gravado antes da U4: a primeira abertura dela adota as Tarefas do arquivo uma vez. */
  tarefas?: Record<string, TarefaNoSelo>
  /**
   * As chaves do computer use que o app ligou (M1): `conversa:<pasta do projeto>\n<C-xxxxxx>` e `sessao:<terminal>`. O
   * `C-xxxxxx.json` e o `sessoes.json` ficam ao alcance do agente e sozinhos não ligam nada. Ausente: nenhuma.
   */
  computerLigado?: string[]
  /** Os terminais que o app abriu com o `--mcp-config` dele (M1), com a programada na Tarefa (nulo nas outras). */
  computerEmVigor?: Record<string, string | null>
  pararTudo: boolean
  parados: string[]
}

export const SELO_VAZIO: Selo = { v: 1, semprePermitidos: [], pararTudo: false, parados: [] }

const listaDeTextos = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null)

/** O JSON decifrado como selo, ou nulo se o formato não serve (vale como "sem selo legível"). */
export function validarSelo(valor: unknown): Selo | null {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null
  const s = valor as Record<string, unknown>
  const semprePermitidos = listaDeTextos(s.semprePermitidos)
  const parados = listaDeTextos(s.parados)
  if (s.v !== 1 || !semprePermitidos || !parados || typeof s.pararTudo !== 'boolean') return null
  const selo: Selo = { v: 1, semprePermitidos, pararTudo: s.pararTudo, parados }
  if (s.tarefas !== undefined) {
    if (!s.tarefas || typeof s.tarefas !== 'object' || Array.isArray(s.tarefas)) return null
    const tarefas: Record<string, TarefaNoSelo> = {}
    for (const [id, t] of Object.entries(s.tarefas as Record<string, unknown>)) {
      const tarefa = t as Record<string, unknown> | null
      if (!tarefa || typeof tarefa.hash !== 'string') return null
      tarefas[id] = { hash: tarefa.hash, conferidoAte: typeof tarefa.conferidoAte === 'string' ? tarefa.conferidoAte : null }
    }
    selo.tarefas = tarefas
  }
  if (s.computerLigado !== undefined) {
    const ligado = listaDeTextos(s.computerLigado)
    if (!ligado) return null
    selo.computerLigado = ligado
  }
  if (s.computerEmVigor !== undefined) {
    const v = s.computerEmVigor
    if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.values(v).every((p) => p === null || typeof p === 'string')) return null
    selo.computerEmVigor = { ...(v as Record<string, string | null>) }
  }
  return selo
}

/** Lê o selo. Nulo ("sem selo legível") para arquivo ausente, estragado, que não decifra ou sem cifra disponível. */
export async function lerSelo(arquivo: string, cifra: CifraDoSelo): Promise<Selo | null> {
  try {
    if (!(await cifra.isAsyncEncryptionAvailable())) return null
    if (!existsSync(arquivo)) return null
    const { result } = await cifra.decryptStringAsync(readFileSync(arquivo))
    return validarSelo(JSON.parse(result))
  } catch {
    return null
  }
}

/** Grava o selo cifrado por `tmp` + `rename`. Lança sem cifra disponível ou se não gravar. */
export async function gravarSelo(arquivo: string, cifra: CifraDoSelo, selo: Selo): Promise<void> {
  if (!(await cifra.isAsyncEncryptionAvailable())) throw new Error('o safeStorage não está disponível para cifrar o selo')
  const dados = await cifra.encryptStringAsync(JSON.stringify(selo))
  mkdirSync(dirname(arquivo), { recursive: true })
  const temporario = `${arquivo}.${process.pid}.tmp`
  writeFileSync(temporario, dados)
  try {
    renameSync(temporario, arquivo)
  } catch (erro) {
    rmSync(temporario, { force: true })
    throw erro
  }
}

/** JSON com as chaves em ordem, em qualquer profundidade: o mesmo conteúdo dá sempre o mesmo texto. */
function canonico(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(canonico)
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(
      Object.keys(valor as Record<string, unknown>)
        .sort()
        .map((k) => [k, canonico((valor as Record<string, unknown>)[k])])
    )
  }
  return valor
}

/** Os campos de uma Tarefa que dizem o que roda; os `disparos` e o `conferidoAte` ficam de fora. */
export const CAMPOS_DA_PROGRAMADA = ['nome', 'pedido', 'projeto', 'cron', 'gasto', 'computerUse', 'apps', 'atalhosDeSistema', 'tempoMaximo', 'ativa'] as const

/** SHA-256 do JSON canônico dos campos que dizem o que a Tarefa roda (Decisão 151). Campo ausente vale como nulo. */
export function hashDaProgramada(programada: Record<string, unknown>): string {
  const campos = Object.fromEntries(CAMPOS_DA_PROGRAMADA.map((c) => [c, programada[c] === undefined ? null : programada[c]]))
  return createHash('sha256').update(JSON.stringify(canonico(campos))).digest('hex')
}

/**
 * O selo na memória do app, com as gravações em fila: cada quem muda só os seus campos (o "Sempre permitir", o Parar,
 * as Tarefas) e o arquivo sai inteiro. `gravar` devolve falso quando não gravou (fica no log).
 */
export function criarSelo(deps: { arquivo: string; cifra: CifraDoSelo; log: (mensagem: string) => void }) {
  let atual: Selo | null = null
  let fila: Promise<unknown> = Promise.resolve()
  return {
    arquivo: deps.arquivo,
    /** Lê do disco e guarda na memória. Nulo: sem selo legível. */
    async ler(): Promise<Selo | null> {
      atual = await lerSelo(deps.arquivo, deps.cifra)
      return atual
    },
    atual: (): Selo | null => atual,
    gravar(mudanca: Partial<Omit<Selo, 'v'>>): Promise<boolean> {
      const vez = fila.then(async () => {
        const novo: Selo = { ...(atual ?? SELO_VAZIO), ...mudanca, v: 1 }
        try {
          await gravarSelo(deps.arquivo, deps.cifra, novo)
          atual = novo
          return true
        } catch (erro) {
          deps.log(`computer use: não gravei o selo (${(erro as Error).message})`)
          return false
        }
      })
      fila = vez
      return vez
    }
  }
}

export type SeloDoApp = ReturnType<typeof criarSelo>
