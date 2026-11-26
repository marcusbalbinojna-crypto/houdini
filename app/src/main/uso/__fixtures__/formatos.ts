// Fixture sintética dos formatos internos (U4): uma `~/.claude` e uma `~/.codex` de mentira, com uma transcrição, um
// subagente, um journal de workflow, um job do daemon e um rollout do Codex, no formato real (gerar.ts). Nenhum texto
// de conversa nem dado de cliente: só ids, horários e números inventados. `mexer` altera o texto de um arquivo antes
// de gravar, para o teste renomear um campo e ver a conferência falhar.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RATE_LIMITS_DO_CODEX, linhaDoAssistente, linhaDoUsuario, rollout } from './gerar'

export type ArquivoDaFixture = 'transcricao' | 'meta' | 'journal' | 'job' | 'rollout'

const SESSAO = '11111111-2222-4333-8444-555555555555'

/** O `claude agents --json` com uma sessão interativa e uma de segundo plano. */
export const AGENTES_DO_DAEMON = JSON.stringify([
  { cwd: 'C:/projeto-ficticio', kind: 'interactive', startedAt: 1795000000000, sessionId: SESSAO, name: 'sessao', pid: 1234, status: 'busy' },
  { id: '66666666', cwd: 'C:/projeto-ficticio', kind: 'background', startedAt: 1795000000000, sessionId: '66666666-7777-4888-9999-000000000000', name: 'bg', state: 'working' }
])

export function escreverFormatos(raiz: string, mexer: Partial<Record<ArquivoDaFixture, (texto: string) => string>> = {}): { casaDoClaude: string; casaDoCodex: string } {
  const casaDoClaude = join(raiz, 'claude')
  const casaDoCodex = join(raiz, 'codex')
  const gravar = (qual: ArquivoDaFixture, caminho: string, texto: string) => {
    mkdirSync(join(caminho, '..'), { recursive: true })
    writeFileSync(caminho, (mexer[qual] ?? ((t: string) => t))(texto), 'utf8')
  }
  const projeto = join(casaDoClaude, 'projects', 'C--projeto-ficticio')
  const linhas = [linhaDoUsuario('pedido de teste'), linhaDoAssistente({ id: 'msg_1', requestId: 'req_1', uso: { input: 10, output: 5, cacheRead: 100, cacheCreate: 20, cache1h: 20 } })]
  gravar('transcricao', join(projeto, `${SESSAO}.jsonl`), `${linhas.join('\n')}\n`)
  const subagentes = join(projeto, SESSAO, 'subagents')
  gravar('meta', join(subagentes, 'agent-a1b2c3.meta.json'), JSON.stringify({ agentType: 'Explore', description: 'procura de teste', toolUseId: 'toolu_1', spawnDepth: 1, finished: true }))
  const run = join(subagentes, 'workflows', 'wf_teste-1')
  gravar(
    'journal',
    join(run, 'journal.jsonl'),
    `${[{ type: 'launched' }, { type: 'started', key: 'k1', agentId: 'd4e5f6', label: 'revisar', phase: 'Revisar' }, { type: 'result', key: 'k1', agentId: 'd4e5f6', result: 'ok' }].map((l) => JSON.stringify(l)).join('\n')}\n`
  )
  gravar('job', join(casaDoClaude, 'jobs', '66666666', 'state.json'), JSON.stringify({ template: 'bg', sessionId: '66666666-7777-4888-9999-000000000000', resumeSessionId: SESSAO, cwd: 'C:/projeto-ficticio', interactiveLineage: true, state: 'working' }))
  const codex = rollout({ cwd: 'C:/projeto-ficticio', ts: '2026-11-26T10:00:00.000Z', pedido: 'pedido de teste', totais: [{ input: 1000, cached: 400, output: 50 }], rateLimits: RATE_LIMITS_DO_CODEX })
  const pastaDoDia = join(casaDoCodex, 'sessions', '2026', '11', '26')
  mkdirSync(pastaDoDia, { recursive: true })
  gravar('rollout', join(pastaDoDia, 'rollout-2026-11-26T10-00-00-teste.jsonl'), `${codex.join('\n')}\n`)
  return { casaDoClaude, casaDoCodex }
}
