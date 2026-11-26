import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RATE_LIMITS_DO_CODEX, linhaDoAssistente, rollout } from '../main/uso/__fixtures__/gerar'
import {
  type AvisoDeFormato,
  avisosDoConsumo,
  dicaDosAvisos,
  faltasNaLinhaDoJournal,
  faltasNaRespostaDoClaude,
  faltasNaStatusline,
  faltasNoAgenteDoDaemon,
  faltasNoJob,
  faltasNoMetaDoSubagente,
  faltasNoRateLimitsDoCodex,
  faltasNoSessionMeta,
  faltasNoTokenCount,
  faltasNoTurnContext,
  textoDoAviso
} from './formatos'

const FIXTURES = join(__dirname, '..', 'main', 'uso', '__fixtures__')
const json = (nome: string) => JSON.parse(readFileSync(join(FIXTURES, nome), 'utf8')) as Record<string, unknown>
/** Copia `o` trocando o nome de uma chave em qualquer nível (o jeito como um formato muda de verdade). */
const renomear = (o: unknown, de: string, para: string): unknown => JSON.parse(JSON.stringify(o).replaceAll(`"${de}":`, `"${para}":`))

describe('formato desconhecido (U4): resposta do Claude', () => {
  const linha = JSON.parse(linhaDoAssistente({ id: 'm1', requestId: 'r1', uso: { input: 1, output: 2, cacheRead: 3, cacheCreate: 4, cache1h: 4 } }))

  it('a linha no formato atual é reconhecida', () => {
    expect(faltasNaRespostaDoClaude(linha)).toEqual([])
  })

  it('cada campo que a soma usa, renomeado, aparece pelo caminho', () => {
    expect(faltasNaRespostaDoClaude(renomear(linha, 'usage', 'uso'))).toEqual(['message.usage'])
    expect(faltasNaRespostaDoClaude(renomear(linha, 'model', 'modelo'))).toEqual(['message.model'])
    expect(faltasNaRespostaDoClaude(renomear(linha, 'input_tokens', 'in'))).toEqual(['message.usage.input_tokens'])
    expect(faltasNaRespostaDoClaude(renomear(linha, 'cache_read_input_tokens', 'lido'))).toEqual(['message.usage.cache_read_input_tokens'])
    expect(faltasNaRespostaDoClaude(renomear(linha, 'ephemeral_1h_input_tokens', 'uma_hora'))).toEqual(['message.usage.cache_creation.ephemeral_1h_input_tokens'])
    expect(faltasNaRespostaDoClaude(renomear(linha, 'timestamp', 'ts'))).toEqual(['timestamp'])
    expect(faltasNaRespostaDoClaude(renomear(renomear(linha, 'id', 'ident'), 'uuid', 'u'))).toEqual(['message.id'])
  })

  it('sem falso alarme: resposta <synthetic>, sem message.id mas com uuid, e transcrição antiga sem cache_creation', () => {
    expect(faltasNaRespostaDoClaude({ type: 'assistant', message: { model: '<synthetic>', content: [] } })).toEqual([])
    expect(faltasNaRespostaDoClaude(JSON.parse(linhaDoAssistente({ id: null, uso: { output: 1 } })))).toEqual([])
    const antiga = JSON.parse(JSON.stringify(linha))
    delete antiga.message.usage.cache_creation
    expect(faltasNaRespostaDoClaude(antiga)).toEqual([])
  })
})

describe('formato desconhecido (U4): Codex', () => {
  const linhas = rollout({ cwd: 'C:/x', ts: '2026-11-26T10:00:00.000Z', totais: [{ input: 10, cached: 4, output: 2 }], rateLimits: RATE_LIMITS_DO_CODEX }).map((l) => JSON.parse(l))
  const tokenCount = linhas.find((l) => l.payload?.type === 'token_count').payload
  const turno = linhas.find((l) => l.type === 'turn_context').payload
  const meta = linhas[0].payload

  it('no formato atual: nada falta', () => {
    expect(faltasNoTokenCount(tokenCount)).toEqual([])
    expect(faltasNoRateLimitsDoCodex(tokenCount)).toEqual([])
    expect(faltasNoTurnContext(turno)).toEqual([])
    expect(faltasNoSessionMeta(meta)).toEqual([])
  })

  it('consumo: info nula é normal; info ou total sumidos, não', () => {
    expect(faltasNoTokenCount({ ...tokenCount, info: null })).toEqual([])
    expect(faltasNoTokenCount(renomear(tokenCount, 'info', 'informacao'))).toEqual(['payload.info'])
    expect(faltasNoTokenCount(renomear(tokenCount, 'total_token_usage', 'total'))).toEqual(['payload.info.total_token_usage'])
    expect(faltasNoTokenCount(renomear(tokenCount, 'cached_input_tokens', 'cache'))).toEqual(['payload.info.total_token_usage.cached_input_tokens'])
  })

  it('cota: janela nula e limite de outro produto não contam; janela sem uso, sem tamanho ou sem reset contam', () => {
    expect(faltasNoRateLimitsDoCodex({ ...tokenCount, rate_limits: { limit_id: 'premium', primary: null, secondary: null } })).toEqual([])
    expect(faltasNoRateLimitsDoCodex({ ...tokenCount, rate_limits: { ...RATE_LIMITS_DO_CODEX, primary: null } })).toEqual([])
    expect(faltasNoRateLimitsDoCodex({ ...tokenCount, rate_limits: null })).toEqual([])
    expect(faltasNoRateLimitsDoCodex(renomear(tokenCount, 'rate_limits', 'limites'))).toEqual(['payload.rate_limits'])
    expect(faltasNoRateLimitsDoCodex(renomear(renomear(tokenCount, 'primary', 'p'), 'secondary', 's'))).toEqual(['payload.rate_limits.primary'])
    expect(faltasNoRateLimitsDoCodex(renomear(tokenCount, 'window_minutes', 'janela'))).toEqual(['payload.rate_limits.primary.window_minutes', 'payload.rate_limits.secondary.window_minutes'])
    // As formas alternativas que `cotaDoCodex` já aceita continuam reconhecidas.
    const alternativa = { ...tokenCount, rate_limits: { limit_id: 'codex', primary: { used_percent: 1, window_duration_mins: 300, resets_in_seconds: 60 } } }
    expect(faltasNoRateLimitsDoCodex(alternativa)).toEqual([])
  })

  it('modelo e começo da sessão', () => {
    expect(faltasNoTurnContext(renomear(turno, 'model', 'modelo'))).toEqual(['payload.model'])
    expect(faltasNoSessionMeta(renomear(meta, 'cwd', 'pasta'))).toEqual(['payload.cwd'])
  })
})

describe('formato desconhecido (U4): statusline, subagentes e daemon', () => {
  it('statusline: as amostras reais passam; a janela renomeada não', () => {
    for (const nome of ['statusline-com-cota.json', 'statusline-so-semana.json']) expect(faltasNaStatusline(json(nome).rate_limits), nome).toEqual([])
    const comCota = json('statusline-com-cota.json').rate_limits
    expect(faltasNaStatusline(renomear(renomear(comCota, 'five_hour', '5h'), 'seven_day', '7d'))).toEqual(['rate_limits.five_hour'])
    expect(faltasNaStatusline(renomear(comCota, 'used_percentage', 'pct'))).toEqual(['rate_limits.five_hour.used_percentage', 'rate_limits.seven_day.used_percentage'])
  })

  it('meta do subagente e linha do journal', () => {
    expect(faltasNoMetaDoSubagente({ agentType: 'Explore', description: 'x', finished: true })).toEqual([])
    expect(faltasNoMetaDoSubagente({ agentType: 'workflow-subagent', description: 'x' })).toEqual([])
    expect(faltasNoMetaDoSubagente({ type: 'Explore', description: 'x' })).toEqual(['agentType'])
    expect(faltasNaLinhaDoJournal({ type: 'launched' })).toEqual([])
    expect(faltasNaLinhaDoJournal({ type: 'result', agentId: 'a1', result: 'ok' })).toEqual([])
    expect(faltasNaLinhaDoJournal({ type: 'result', agent: 'a1' })).toEqual(['agentId'])
    expect(faltasNaLinhaDoJournal({ kind: 'result' })).toEqual(['type'])
  })

  it('job e lista do daemon: state ou status, um dos dois', () => {
    expect(faltasNoJob({ template: 'bg', sessionId: 's', cwd: 'C:/x' })).toEqual([])
    expect(faltasNoJob({ template: 'bg', session: 's', cwd: 'C:/x' })).toEqual(['sessionId'])
    expect(faltasNoAgenteDoDaemon({ sessionId: 's', kind: 'interactive', cwd: 'C:/x', status: 'busy' })).toEqual([])
    expect(faltasNoAgenteDoDaemon({ sessionId: 's', kind: 'background', cwd: 'C:/x', state: 'working', id: 'abc' })).toEqual([])
    expect(faltasNoAgenteDoDaemon({ sessionId: 's', kind: 'background', cwd: 'C:/x' })).toEqual(['state'])
  })
})

describe('texto do aviso', () => {
  const aviso: AvisoDeFormato = { formato: 'transcricao-claude', campos: ['message.usage'], vezes: 3, origem: 'C:/t/s.jsonl', vistoEm: 0 }

  it('diz o formato, o campo e o efeito, e a dica diz o que fazer', () => {
    expect(textoDoAviso(aviso)).toBe('transcrição do Claude Code (<sessão>.jsonl, linha "assistant") sem message.usage: o consumo do Claude pode aparecer menor ou zerado')
    const dica = dicaDosAvisos([aviso])
    expect(dica).toContain('(3 vezes; última em C:/t/s.jsonl)')
    expect(dica).toContain('npm run aceite -- formatos')
  })

  it('o painel da task só marca o consumo pelos formatos de que o consumo sai', () => {
    const cota: AvisoDeFormato = { ...aviso, formato: 'statusline', campos: ['rate_limits.five_hour'] }
    expect(avisosDoConsumo([aviso, cota]).map((a) => a.formato)).toEqual(['transcricao-claude'])
    expect(avisosDoConsumo(undefined)).toEqual([])
  })
})
