// Amostras para os testes do tracker de uso, no formato das transcrições reais (Claude Code 2.1.331, F11 e F12) e do
// arquivo de sessão do Codex (0.147.0, F18). Só `usage`, ids e horários: nenhum texto de mensagem real.
// Geradas por código para cada teste ter a própria cópia numa pasta temporária (o serviço lê e acompanha o tamanho).
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export type Uso = { input?: number; output?: number; cacheRead?: number; cacheCreate?: number; cache1h?: number }

/** Uma linha `assistant` como o Claude Code grava (um bloco de conteúdo por linha, `usage` repetido). */
export function linhaDoAssistente(o: { id?: string | null; requestId?: string | null; uuid?: string; modelo?: string; ts?: string; uso?: Uso; sidechain?: boolean; sessao?: string }): string {
  const u = o.uso ?? {}
  const message: Record<string, unknown> = {
    model: o.modelo ?? 'claude-opus-5-5',
    role: 'assistant',
    type: 'message',
    content: [{ type: 'text', text: '…' }],
    stop_reason: 'tool_use',
    usage: {
      input_tokens: u.input ?? 0,
      output_tokens: u.output ?? 0,
      cache_read_input_tokens: u.cacheRead ?? 0,
      cache_creation_input_tokens: u.cacheCreate ?? 0,
      cache_creation: { ephemeral_5m_input_tokens: (u.cacheCreate ?? 0) - (u.cache1h ?? 0), ephemeral_1h_input_tokens: u.cache1h ?? 0 },
      service_tier: 'standard'
    }
  }
  if (o.id !== null) message.id = o.id ?? `msg_${Math.random().toString(36).slice(2)}`
  const linha: Record<string, unknown> = {
    type: 'assistant',
    uuid: o.uuid ?? `u-${Math.random().toString(36).slice(2)}`,
    timestamp: o.ts ?? '2026-11-24T12:00:00.000Z',
    sessionId: o.sessao ?? '00000000-0000-4000-8000-000000000000',
    isSidechain: Boolean(o.sidechain),
    message
  }
  if (o.requestId !== null) linha.requestId = o.requestId ?? `req_${Math.random().toString(36).slice(2)}`
  return JSON.stringify(linha)
}

/** Primeira linha do usuário (o pedido que abre a sessão). */
export const linhaDoUsuario = (texto: string, ts = '2026-11-24T11:59:00.000Z'): string =>
  JSON.stringify({ type: 'user', uuid: `u-${Math.random().toString(36).slice(2)}`, timestamp: ts, message: { role: 'user', content: texto } })

export function gravarLinhas(caminho: string, linhas: string[], fimDeLinha = true): void {
  mkdirSync(dirname(caminho), { recursive: true })
  writeFileSync(caminho, linhas.join('\n') + (fimDeLinha ? '\n' : ''), 'utf8')
}

/** Rollout do Codex: `session_meta`, pedido (na forma do exec ou do interativo), `turn_context` e `token_count`. */
export function rollout(o: {
  id?: string
  cwd: string
  ts: string
  pedido?: string
  formaInterativa?: boolean
  modelo?: string
  totais?: { input: number; cached: number; output: number; reasoning?: number; ts?: string }[]
  rateLimits?: unknown
}): string[] {
  const linhas: string[] = [
    JSON.stringify({ timestamp: o.ts, type: 'session_meta', payload: { id: o.id ?? 'rollout-1', timestamp: o.ts, cwd: o.cwd, originator: o.formaInterativa ? 'codex-tui' : 'codex_exec', cli_version: '0.147.0', base_instructions: { text: 'x' } } })
  ]
  if (o.pedido !== undefined) {
    if (o.formaInterativa) {
      linhas.push(JSON.stringify({ timestamp: o.ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n  <cwd>x</cwd>\n</environment_context>' }] } }))
      linhas.push(JSON.stringify({ timestamp: o.ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: o.pedido }] } }))
    } else linhas.push(JSON.stringify({ timestamp: o.ts, type: 'event_msg', payload: { type: 'user_message', message: o.pedido } }))
  }
  linhas.push(JSON.stringify({ timestamp: o.ts, type: 'turn_context', payload: { model: o.modelo ?? 'gpt-5.6-sol', effort: 'medium' } }))
  for (const t of o.totais ?? []) {
    const total = { input_tokens: t.input, cached_input_tokens: t.cached, output_tokens: t.output, reasoning_output_tokens: t.reasoning ?? 0, total_tokens: t.input + t.output }
    linhas.push(
      JSON.stringify({
        timestamp: t.ts ?? o.ts,
        type: 'event_msg',
        payload: { type: 'token_count', info: { total_token_usage: total, last_token_usage: total, model_context_window: 258400 }, rate_limits: o.rateLimits ?? null }
      })
    )
  }
  return linhas
}

/** O `rate_limits` real de F18 (Codex 0.147.0, plano team). */
export const RATE_LIMITS_DO_CODEX = {
  limit_id: 'codex',
  limit_name: null,
  primary: { used_percent: 3, window_minutes: 300, resets_at: 1795144996 },
  secondary: { used_percent: 44, window_minutes: 10080, resets_at: 1795590000 },
  credits: null,
  plan_type: 'team',
  rate_limit_reached_type: null
}
