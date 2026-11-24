import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarCanal } from '../canal/servidor'
import { montarSettings } from './ganchos'

const GANCHO = resolve(__dirname, '..', '..', '..', 'scripts', 'gancho.cjs')

describe('--settings dos ganchos', () => {
  it('tem todos os eventos que o app usa, com matcher "*" onde o evento filtra, e o comando com barras normais', () => {
    const s = montarSettings('C:\\Program Files\\nodejs\\node.exe', 'C:\\app\\scripts\\gancho.cjs') as { hooks: Record<string, { matcher?: string; hooks: { command: string }[] }[]> }
    // Frente 4 (M1): SubagentStart e SubagentStop entram na lista, sem matcher (pegam todos os tipos).
    expect(Object.keys(s.hooks)).toEqual(['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'Notification', 'Stop', 'StopFailure', 'SessionEnd', 'SubagentStart', 'SubagentStop'])
    expect(s.hooks.PermissionRequest[0].matcher).toBe('*')
    expect(s.hooks.Stop[0].matcher).toBeUndefined()
    expect(s.hooks.SubagentStart[0].matcher).toBeUndefined()
    expect(s.hooks.SubagentStop[0].matcher).toBeUndefined()
    expect(s.hooks.Stop[0].hooks[0].command).toBe('"C:/Program Files/nodejs/node.exe" "C:/app/scripts/gancho.cjs"')
  })
})

const fechar: (() => void)[] = []
afterEach(() => {
  for (const f of fechar.splice(0)) f()
})

/** Roda o gancho.cjs de verdade, como o Claude Code roda: JSON na entrada padrão. */
function rodarGancho(env: Record<string, string>, entrada: string): Promise<{ codigo: number | null; ms: number }> {
  return new Promise((done) => {
    const inicio = Date.now()
    const p = spawn(process.execPath, [GANCHO], { env: { ...process.env, ...env }, stdio: ['pipe', 'ignore', 'ignore'] })
    p.on('exit', (codigo) => done({ codigo, ms: Date.now() - inicio }))
    p.stdin.end(entrada)
  })
}

describe('gancho.cjs', () => {
  it('repassa o evento ao canal com a ficha e sai com 0', async () => {
    const recebidos: [string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: (t, e) => recebidos.push([t, e]), aoComando: async () => null })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    const r = await rodarGancho({ ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha }, JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: 'ok' }))
    expect(r.codigo).toBe(0)
    expect(recebidos).toEqual([['T-0000abcd', { hook_event_name: 'Stop', last_assistant_message: 'ok' }]])
  })

  it('SubagentStop com resposta final de 400 KB chega ao canal, sem a resposta (M11, AT-S11, Decisão 47)', async () => {
    const recebidos: [string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: (t, e) => recebidos.push([t, e]), aoComando: async () => null })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    const evento = { hook_event_name: 'SubagentStop', agent_id: 'a3f440b19301453fd', agent_type: 'general-purpose', last_assistant_message: 'ABCDEFGHIJ\n'.repeat(40_000) }
    expect(JSON.stringify(evento).length).toBeGreaterThan(256 * 1024)
    const r = await rodarGancho({ ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha }, JSON.stringify(evento))
    expect(r.codigo).toBe(0)
    expect(recebidos).toEqual([['T-0000abcd', { hook_event_name: 'SubagentStop', agent_id: 'a3f440b19301453fd', agent_type: 'general-purpose' }]])
  })

  it('SubagentStart passa como veio (só o SubagentStop perde a resposta final)', async () => {
    const recebidos: [string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: (t, e) => recebidos.push([t, e]), aoComando: async () => null })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    await rodarGancho({ ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha }, JSON.stringify({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' }))
    expect(recebidos).toEqual([['T-0000abcd', { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' }]])
  })

  it('sem o app no ar, não bloqueia o agente: sai com 0 rápido', async () => {
    const r = await rodarGancho({ ORQ_APP_CANAL: join('\\\\.\\pipe', 'orquestrador-app-nao-existe'), ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: 'x' }, '{"hook_event_name":"Stop"}')
    expect(r.codigo).toBe(0)
    expect(r.ms).toBeLessThan(2000)
  })

  it('fora de um terminal do app, não faz nada', async () => {
    const r = await rodarGancho({ ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '' }, '{}')
    expect(r.codigo).toBe(0)
  })
})
