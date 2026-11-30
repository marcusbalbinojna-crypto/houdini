import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { pastaDoDia } from '../uso/arquivos'
import type { RegistroDeSessao } from './catalogo'
import { argumentosDeRetomadaExterna, idDaSessaoExterna, idDoCodexPelosRollouts, idNoLogDoAgy, logDoAgy, nomeDoAgente } from './sessaoExterna'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const pasta = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-sessao-externa-'))
  pastas.push(p)
  return p
}

const CODEX_ID = '019a0b1c-2d3e-7f40-8a5b-6c7d8e9f0a1b'
const AGY_ID = '9ef80dcb-50b7-4b9f-8d91-ce693b6455be'

/** Arquivo de sessão do Codex interativo: session_meta e o pedido do usuário. */
function gravarRollout(casa: string, o: { id: string; cwd: string; ts: string; pedido: string }): string {
  const arquivo = join(pastaDoDia(casa, new Date(o.ts)), `rollout-${o.ts.replace(/[:.]/g, '-')}-${o.id}.jsonl`)
  mkdirSync(dirname(arquivo), { recursive: true })
  const linhas = [
    { timestamp: o.ts, type: 'session_meta', payload: { id: o.id, cwd: o.cwd, timestamp: o.ts } },
    { timestamp: o.ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>x</environment_context>' }] } },
    { timestamp: o.ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: o.pedido }] } }
  ]
  writeFileSync(arquivo, `${linhas.map((l) => JSON.stringify(l)).join('\n')}\n`)
  return arquivo
}

/** Log do agy como o `--log-file` grava: a linha da conversa criada no meio de outras. */
function gravarLogDoAgy(arquivo: string, id: string): void {
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(
    arquivo,
    [
      'I1125 00:45:13.603584       1 server.go:315] Creating CLI server backend: product=antigravity workspaceDirs=[C:\\w]',
      `I1125 00:45:16.169181       1 server.go:1269] Created conversation ${id} (backend=BACKEND_TYPE_UNSPECIFIED)`,
      `I1125 00:45:16.200000       1 server.go:1851] Sending user message to conversation ${id}`
    ].join('\n')
  )
}

const registro = (mudanca: Partial<RegistroDeSessao>): RegistroDeSessao => ({
  id: 'T-0000000b',
  agente: 'codex',
  papel: 'worker',
  projetoId: 'r1',
  projeto: 'projeto',
  pasta: 'C:\\w',
  claudeSessionId: null,
  sessoesAnteriores: [],
  transcricao: null,
  titulo: 'Eco',
  task: 'importar',
  conversa: null,
  orquestrador: 'T-0000000f',
  worktree: null,
  estado: 'working',
  ultimaMensagem: '',
  criadaEm: '2026-11-24T10:00:00.000Z',
  atualizadaEm: '2026-11-24T10:00:00.000Z',
  encerradaEm: null,
  codigoSaida: null,
  ...mudanca
})

describe('linha de retomada do Codex e do agy', () => {
  it('Codex: codex resume com -m e -c antes do id, sem pedido', () => {
    expect(argumentosDeRetomadaExterna('codex', CODEX_ID, { modelo: 'gpt-6.2-sol', effort: 'high' })).toEqual(['resume', '-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort=high', CODEX_ID])
    expect(argumentosDeRetomadaExterna('codex', CODEX_ID, { modelo: null, effort: null })).toEqual(['resume', CODEX_ID])
    // O log é só do agy.
    expect(argumentosDeRetomadaExterna('codex', CODEX_ID, { modelo: null, effort: null }, 'C:/x.log')).toEqual(['resume', CODEX_ID])
  })

  it('agy: --conversation com o id, --model, --effort e o --log-file, sem -i', () => {
    expect(argumentosDeRetomadaExterna('agy', AGY_ID, { modelo: 'gemini-4-neon-high', effort: 'low' }, 'C:/dados/agy/T-1.log')).toEqual([
      '--conversation',
      AGY_ID,
      '--model',
      'gemini-4-neon-high',
      '--effort',
      'low',
      '--log-file',
      'C:/dados/agy/T-1.log'
    ])
    expect(argumentosDeRetomadaExterna('agy', AGY_ID, { modelo: null, effort: null })).toEqual(['--conversation', AGY_ID])
  })

  it('OpenCode: --standalone e --session com o id gravado, sem modelo nem effort na linha (vão na config)', () => {
    const id = 'ses_01a22daf848bAbCdEfGhIjKlMn'
    expect(argumentosDeRetomadaExterna('opencode', id, { modelo: 'opencode-go/glm-5.3', effort: null }, 'C:/x.log')).toEqual(['--standalone', '--session', id])
  })

  it('o nome de cada agente externo; o OpenCode não vira Antigravity por exclusão', () => {
    expect(nomeDoAgente('codex')).toBe('Codex')
    expect(nomeDoAgente('agy')).toBe('Antigravity')
    expect(nomeDoAgente('opencode')).toBe('OpenCode')
  })
})

describe('id da sessão do agy pelo log', () => {
  it('a linha "Created conversation"', () => {
    const arquivo = join(pasta(), 'T-1.log')
    gravarLogDoAgy(arquivo, AGY_ID)
    expect(idNoLogDoAgy(arquivo)).toBe(AGY_ID)
  })

  it('sem arquivo ou sem a linha: nulo', () => {
    const p = pasta()
    expect(idNoLogDoAgy(join(p, 'nao-existe.log'))).toBeNull()
    writeFileSync(join(p, 'T-2.log'), 'I1125 Print mode: starting (conversationID="")\n')
    expect(idNoLogDoAgy(join(p, 'T-2.log'))).toBeNull()
  })
})

describe('id da sessão do Codex pelos arquivos de sessão', () => {
  it('mesma pasta, hora da abertura e o pedido do app', () => {
    const casa = pasta()
    gravarRollout(casa, { id: CODEX_ID, cwd: 'C:\\w', ts: '2026-11-24T10:00:05.000Z', pedido: 'Você é um worker da task importar (Eco). Leia o brief.' })
    // Outra pasta, outro pedido e outra hora: não servem.
    gravarRollout(casa, { id: 'outra-pasta', cwd: 'C:\\outra', ts: '2026-11-24T10:00:05.000Z', pedido: 'Você é um worker da task importar (Eco).' })
    gravarRollout(casa, { id: 'outro-pedido', cwd: 'C:\\w', ts: '2026-11-24T10:00:04.000Z', pedido: 'Você é um worker da task exportar (Eco).' })
    gravarRollout(casa, { id: 'muito-depois', cwd: 'C:\\w', ts: '2026-11-24T11:00:00.000Z', pedido: 'Você é um worker da task importar (Eco).' })
    expect(idDoCodexPelosRollouts(registro({}), casa)).toBe(CODEX_ID)
  })

  it('nenhum arquivo bate: nulo', () => {
    expect(idDoCodexPelosRollouts(registro({}), pasta())).toBeNull()
  })
})

describe('idDaSessaoExterna', () => {
  it('o gravado no registro vale antes de procurar', () => {
    expect(idDaSessaoExterna(registro({ sessaoDoAgente: 'gravado' }), { casaDoCodex: pasta(), logsDoAgy: null })).toBe('gravado')
  })

  it('agy: pelo log do terminal; sem a pasta dos logs, nulo', () => {
    const logs = pasta()
    gravarLogDoAgy(logDoAgy(logs, 'T-0000000c'), AGY_ID)
    const agy = registro({ id: 'T-0000000c', agente: 'agy' })
    expect(idDaSessaoExterna(agy, { casaDoCodex: pasta(), logsDoAgy: logs })).toBe(AGY_ID)
    expect(idDaSessaoExterna(agy, { casaDoCodex: pasta(), logsDoAgy: null })).toBeNull()
  })

  it('OpenCode: o id gravado na abertura; sem ele, nulo (nada a descobrir, nem log do agy)', () => {
    const logs = pasta()
    gravarLogDoAgy(logDoAgy(logs, 'T-0000000d'), AGY_ID)
    expect(idDaSessaoExterna(registro({ id: 'T-0000000d', agente: 'opencode', sessaoDoAgente: 'ses_01a22daf848bAbCdEfGhIjKlMn' }), { casaDoCodex: pasta(), logsDoAgy: logs })).toBe('ses_01a22daf848bAbCdEfGhIjKlMn')
    expect(idDaSessaoExterna(registro({ id: 'T-0000000d', agente: 'opencode' }), { casaDoCodex: pasta(), logsDoAgy: logs })).toBeNull()
  })

  it('Claude Code: nulo (usa o claudeSessionId)', () => {
    expect(idDaSessaoExterna(registro({ agente: 'claude', claudeSessionId: 'x' }), { casaDoCodex: pasta(), logsDoAgy: null })).toBeNull()
  })
})
