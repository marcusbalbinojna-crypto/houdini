// Sessão do próprio CLI de um worker do Codex, do agy ou do OpenCode: qual é, e a linha que a retoma depois que o app
// reiniciou. O Claude Code abre com o id que o app escolhe (`--session-id`), e o OpenCode também (`--session ses_...`,
// que cria a sessão com esse id; gravado no registro na abertura). O Codex e o agy escolhem o deles, e o app descobre:
//   Codex: o arquivo de sessão em `~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl` da mesma pasta, aberto na hora do
//          registro e com o pedido do app (a mesma ligação do tracker de uso, `ligarCodex`). Retoma com
//          `codex resume <id>`.
//   agy:   o app abre o agy com `--log-file <pasta>/<terminal>.log`; o log daquele processo diz
//          "Created conversation <id>". Retoma com `agy --conversation <id>`.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Agente } from '@shared/modelos'
import { metaDoRollout, rolloutsDoDia } from '../uso/arquivos'
import { ligarCodex } from '../uso/ligacoes'
import type { RegistroDeSessao } from './catalogo'
import { argumentosDoOpencode } from './opencode'

export type AgenteExterno = Exclude<Agente, 'claude'>

export const casaPadraoDoCodex = (): string => process.env.CODEX_HOME || join(homedir(), '.codex')

/** O log do agy de um terminal do app (`--log-file`), de onde sai o id da conversa. */
export const logDoAgy = (pasta: string, terminal: string): string => join(pasta, `${terminal}.log`)

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/** O id da conversa no log do agy: a primeira linha "Created conversation <id>". Nulo: sem arquivo ou sem a linha. */
export function idNoLogDoAgy(caminho: string): string | null {
  let texto: string
  try {
    texto = readFileSync(caminho, 'utf8')
  } catch {
    return null
  }
  const m = new RegExp(`Created conversation (${UUID.source})`, 'i').exec(texto)
  return m ? m[1].toLowerCase() : null
}

const UM_DIA_MS = 24 * 60 * 60_000

/**
 * O id da sessão do Codex de um worker do app, pelos arquivos de sessão do dia em que ele abriu (e do seguinte, se a
 * abertura foi perto da meia-noite). Nulo: nenhum arquivo bate.
 */
export function idDoCodexPelosRollouts(r: RegistroDeSessao, casaDoCodex: string): string | null {
  const criadoEm = Date.parse(r.criadaEm)
  if (!Number.isFinite(criadoEm)) return null
  const dias = new Set([new Date(criadoEm - UM_DIA_MS), new Date(criadoEm), new Date(criadoEm + UM_DIA_MS)].map((d) => d.toDateString()))
  const caminhos = [...dias].flatMap((d) => rolloutsDoDia(casaDoCodex, new Date(d)))
  const achado = ligarCodex(
    r,
    caminhos.map((caminho) => ({ caminho, meta: metaDoRollout(caminho) }))
  )
  return achado?.id || null
}

/** O id da sessão do CLI do worker: o gravado no registro, ou o descoberto agora. Nulo: não achado. */
export function idDaSessaoExterna(r: RegistroDeSessao, onde: { casaDoCodex: string; logsDoAgy: string | null }): string | null {
  if (r.agente === 'claude') return null
  if (r.sessaoDoAgente) return r.sessaoDoAgente
  if (r.agente === 'codex') return idDoCodexPelosRollouts(r, onde.casaDoCodex)
  // OpenCode: o id é escolhido pelo app e gravado na abertura; sem ele não há o que descobrir.
  if (r.agente === 'opencode') return null
  return onde.logsDoAgy ? idNoLogDoAgy(logDoAgy(onde.logsDoAgy, r.id)) : null
}

/**
 * Linha que retoma a sessão do Codex, do agy ou do OpenCode, sem pedido (abre parado, esperando). Modelo e effort como na abertura
 * (`argumentosDoAgenteExterno`), já conferidos contra o catálogo do agente.
 * Codex: `codex resume -m <modelo> -c model_reasoning_effort=<nível> <id>`.
 * agy: `agy --conversation <id> --model <modelo> --effort <nível> [--log-file <log>]`.
 * OpenCode: `opencode --standalone --session <id>`; o modelo vai na config do ambiente, como na abertura.
 */
export function argumentosDeRetomadaExterna(agente: AgenteExterno, id: string, escolha: { modelo: string | null; effort: string | null }, log: string | null = null): string[] {
  if (agente === 'opencode') return argumentosDoOpencode(id)
  if (agente === 'codex') {
    const args = ['resume']
    if (escolha.modelo) args.push('-m', escolha.modelo)
    if (escolha.effort) args.push('-c', `model_reasoning_effort=${escolha.effort}`)
    args.push(id)
    return args
  }
  const args = ['--conversation', id]
  if (escolha.modelo) args.push('--model', escolha.modelo)
  if (escolha.effort) args.push('--effort', escolha.effort)
  if (log) args.push('--log-file', log)
  return args
}

export const nomeDoAgente = (agente: AgenteExterno): string => ({ codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' })[agente]
