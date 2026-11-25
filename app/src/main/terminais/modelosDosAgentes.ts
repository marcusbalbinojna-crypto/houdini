// Catálogo de modelos do Codex e do agy instalados, lido na hora de abrir um worker (task
// codex-e-antigravity-modelos-uso-e-reset). Codex: `~/.codex/models_cache.json` (o próprio Codex mantém) ou, sem ele,
// `codex debug models`. agy: `agy models`. Nenhum dos dois roda prompt nem gasta cota. A leitura fica guardada por um
// tempo; se falhar, vale a lista fixa de `@shared/modelos`.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { type Agente, CATALOGO_FIXO, type CatalogoDoAgente, type ModeloDoAgente, catalogoDoAgy, catalogoDoCodex } from '@shared/modelos'
import type { ComandoCurto } from '../comandoCurto'

type Externo = Exclude<Agente, 'claude'>

export type DepsDoCatalogoDeModelos = {
  comando: ComandoCurto
  localizar(agente: Externo): string | null
  /** Pasta do Codex (`CODEX_HOME`, padrão `~/.codex`). */
  casaDoCodex?: string
  lerArquivo?: (caminho: string) => string
  agora?: () => number
  /** Quanto tempo uma leitura boa vale. */
  validadeMs?: number
}

export const VALIDADE_DO_CATALOGO_MS = 10 * 60_000

export function criarCatalogoDeModelos(deps: DepsDoCatalogoDeModelos) {
  const agora = deps.agora ?? Date.now
  const validade = deps.validadeMs ?? VALIDADE_DO_CATALOGO_MS
  const casa = deps.casaDoCodex ?? process.env.CODEX_HOME ?? join(homedir(), '.codex')
  const lerArquivo = deps.lerArquivo ?? ((c: string) => readFileSync(c, 'utf8'))
  const guardados = new Map<Externo, { catalogo: CatalogoDoAgente; em: number }>()

  async function lerCodex(): Promise<ModeloDoAgente[] | null> {
    try {
      const lidos = catalogoDoCodex(JSON.parse(lerArquivo(join(casa, 'models_cache.json'))))
      if (lidos) return lidos
    } catch {
      // sem cache: pergunta ao codex
    }
    const codex = deps.localizar('codex')
    if (!codex) return null
    const r = await deps.comando(codex, ['debug', 'models'], { tempoMs: 15_000 })
    if (r.codigo !== 0 || r.estourou) return null
    try {
      return catalogoDoCodex(JSON.parse(r.saida))
    } catch {
      return null
    }
  }

  async function lerAgy(): Promise<ModeloDoAgente[] | null> {
    const agy = deps.localizar('agy')
    if (!agy) return null
    const r = await deps.comando(agy, ['models'], { tempoMs: 20_000, env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } })
    if (r.codigo !== 0 || r.estourou) return null
    return catalogoDoAgy(r.saida)
  }

  return {
    async de(agente: Externo): Promise<CatalogoDoAgente> {
      const guardado = guardados.get(agente)
      if (guardado && agora() - guardado.em < validade) return guardado.catalogo
      const modelos = await (agente === 'codex' ? lerCodex() : lerAgy()).catch(() => null)
      if (!modelos) return CATALOGO_FIXO[agente]
      const catalogo: CatalogoDoAgente = { agente, modelos, fonte: 'lido' }
      guardados.set(agente, { catalogo, em: agora() })
      return catalogo
    }
  }
}
