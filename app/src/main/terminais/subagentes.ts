// Leitura dos subagentes na transcrição do Claude Code (F7, F8 e passo 0 do build): ao lado de <sessão>.jsonl fica
// <sessão>/subagents/agent-<id>.meta.json, e os agentes de Workflow ficam em subagents/workflows/wf_<run>/, com um
// journal.jsonl que diz quais terminaram (o .meta.json deles não ganha "finished"). Só leitura; qualquer erro vira
// "nada" (Decisão 43: formato interno, pode mudar). Campo que o app usa e sumiu vira aviso no rodapé (U4).
import { type Dirent, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { faltasNaLinhaDoJournal, faltasNoMetaDoSubagente } from '@shared/formatos'
import type { MetaDoSubagente, SubagenteNaTranscricao } from '@shared/subagentes'
import { anotarFormato } from '../uso/formatos'

const MAX_ARQUIVOS = 200
const MAX_META_BYTES = 64 * 1024
const MAX_JOURNAL_BYTES = 512 * 1024
const MAX_WORKFLOWS = 50
const ID_DE_AGENTE = /^[a-z0-9]+$/i
const META = /^agent-([a-z0-9]+)\.meta\.json$/i
const RUN = /^wf_[A-Za-z0-9_-]+$/

/** <pasta do projeto>/<sessão>.jsonl → <pasta do projeto>/<sessão>/subagents (F7). */
export function pastaDosSubagentes(transcricao: string | null | undefined, claudeSessionId: string | null | undefined): string | null {
  if (!transcricao || !claudeSessionId || !/^[0-9a-f-]{36}$/i.test(claudeSessionId)) return null
  return join(dirname(transcricao), claudeSessionId, 'subagents')
}

function lerJson(arquivo: string): { meta: MetaDoSubagente; criadoEm: number; mudadoEm: number } | null {
  try {
    const info = statSync(arquivo)
    if (!info.isFile() || info.size > MAX_META_BYTES) return null
    const meta = JSON.parse(readFileSync(arquivo, 'utf8')) as unknown
    anotarFormato('meta-subagente', faltasNoMetaDoSubagente(meta), arquivo)
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null
    return { meta: meta as MetaDoSubagente, criadoEm: info.birthtimeMs || info.mtimeMs, mudadoEm: info.mtimeMs }
  } catch {
    return null
  }
}

function entradas(pasta: string): Dirent[] {
  try {
    return readdirSync(pasta, { withFileTypes: true })
  } catch {
    return []
  }
}

const runsDeWorkflow = (pasta: string): string[] =>
  entradas(join(pasta, 'workflows'))
    .filter((d) => d.isDirectory() && RUN.test(d.name))
    .map((d) => d.name)
    .slice(0, MAX_WORKFLOWS)

/** Agentes do workflow com resultado no journal.jsonl. */
function terminadosDoWorkflow(pastaDoRun: string): Set<string> {
  const feitos = new Set<string>()
  try {
    const arquivo = join(pastaDoRun, 'journal.jsonl')
    if (statSync(arquivo).size > MAX_JOURNAL_BYTES) return feitos
    for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
      if (!linha.trim()) continue
      try {
        const j = JSON.parse(linha) as { type?: string; agentId?: string }
        anotarFormato('journal-workflow', faltasNaLinhaDoJournal(j), arquivo)
        if (j.type === 'result' && typeof j.agentId === 'string') feitos.add(j.agentId)
      } catch {
        // linha quebrada: ignora
      }
    }
  } catch {
    // sem journal
  }
  return feitos
}

/**
 * O .meta.json de um subagente (primeiro nível ou de um workflow), o run do workflow quando for o caso, e se já
 * terminou (`finished`, ou resultado no journal do workflow).
 */
export function lerMeta(pasta: string | null, agentId: string): { meta: MetaDoSubagente; workflow: string | null; terminou: boolean } | null {
  // agentId só com [a-z0-9]: o nome do arquivo nunca sai da pasta.
  if (!pasta || !ID_DE_AGENTE.test(agentId)) return null
  const nome = `agent-${agentId}.meta.json`
  const direto = lerJson(join(pasta, nome))
  if (direto) return { meta: direto.meta, workflow: null, terminou: direto.meta.finished === true }
  for (const run of runsDeWorkflow(pasta)) {
    const lido = lerJson(join(pasta, 'workflows', run, nome))
    if (lido) return { meta: lido.meta, workflow: run, terminou: terminadosDoWorkflow(join(pasta, 'workflows', run)).has(agentId) }
  }
  return null
}

/**
 * Início e fim pela transcrição do subagente (agent-<id>.jsonl): criada no início e escrita até o fim. O .meta.json
 * não serve para isso: o Claude Code o regrava quando o subagente termina (visto no aceite: criação = fim, e a dica
 * mostrava "durou 0 s"). Sem o .jsonl, ficam os instantes do .meta.json.
 */
function instantes(dir: string, agentId: string, reserva: { criadoEm: number; mudadoEm: number }): { criadoEm: number; mudadoEm: number } {
  try {
    const info = statSync(join(dir, `agent-${agentId}.jsonl`))
    if (!info.isFile()) return reserva
    return { criadoEm: info.birthtimeMs || reserva.criadoEm, mudadoEm: info.mtimeMs || reserva.mudadoEm }
  } catch {
    return reserva
  }
}

/** Todos os subagentes da pasta (até 200 arquivos, 64 KiB cada). Pasta inexistente ou ilegível: lista vazia. */
export function lerTodosOsMetas(pasta: string | null): SubagenteNaTranscricao[] {
  if (!pasta) return []
  const lidos: SubagenteNaTranscricao[] = []
  const lerDe = (dir: string, workflow: string | null, terminados: Set<string> | null) => {
    for (const d of entradas(dir)) {
      if (lidos.length >= MAX_ARQUIVOS) return
      const m = d.isFile() ? META.exec(d.name) : null
      if (!m) continue
      const lido = lerJson(join(dir, d.name))
      if (!lido) continue
      const terminou = terminados ? terminados.has(m[1]) : lido.meta.finished === true
      lidos.push({ agentId: m[1], meta: lido.meta, workflow, terminou, ...instantes(dir, m[1], lido) })
    }
  }
  lerDe(pasta, null, null)
  for (const run of runsDeWorkflow(pasta)) {
    const pastaDoRun = join(pasta, 'workflows', run)
    lerDe(pastaDoRun, run, terminadosDoWorkflow(pastaDoRun))
  }
  return lidos
}
