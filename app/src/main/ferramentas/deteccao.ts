// O que está instalado: o claude e o codex pelo mesmo `localizarAgente` das sessões; o node e o git pelo `where`. A
// versão sai do `--version` de cada um, com tempo curto. Sem versão legível, a ferramenta conta como instalada.
import { execFileSync } from 'node:child_process'
import { FERRAMENTAS, type IdDaFerramenta, type SituacaoDaFerramenta, versaoDaSaida } from '@shared/ferramentas'
import type { ComandoCurto } from '../comandoCurto'
import { emCurso } from '../paradas/marcador'

export type DepsDaDeteccao = {
  localizarAgente(agente: 'claude' | 'codex'): string | null
  localizarNoPath(nome: 'node' | 'git'): string | null
  comando: ComandoCurto
}

/** O executável no PATH pelo `where`: .exe primeiro, depois .cmd. Nulo quando não acha. */
export function localizarNoPath(nome: string): string | null {
  try {
    const achados = emCurso(`where ${nome}`, () => execFileSync('where', [nome], { encoding: 'utf8', windowsHide: true })).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    return achados.find((a) => /\.exe$/i.test(a)) ?? achados.find((a) => /\.(cmd|bat)$/i.test(a)) ?? null
  } catch {
    return null
  }
}

function localizar(id: IdDaFerramenta, deps: DepsDaDeteccao): string | null {
  return id === 'claude' || id === 'codex' ? deps.localizarAgente(id) : deps.localizarNoPath(id)
}

async function versao(caminho: string, deps: DepsDaDeteccao): Promise<string | null> {
  try {
    const r = await deps.comando(caminho, ['--version'], { tempoMs: 10_000, limiteBytes: 16 * 1024 })
    return versaoDaSaida(`${r.saida}\n${r.erro}`)
  } catch {
    return null
  }
}

/** As quatro, na ordem do painel. As versões são lidas juntas. */
export async function detectarFerramentas(deps: DepsDaDeteccao): Promise<SituacaoDaFerramenta[]> {
  return Promise.all(
    FERRAMENTAS.map(async (id): Promise<SituacaoDaFerramenta> => {
      const caminho = localizar(id, deps)
      if (!caminho) return { id, instalada: false, versao: null, caminho: null }
      return { id, instalada: true, versao: await versao(caminho, deps), caminho }
    })
  )
}
