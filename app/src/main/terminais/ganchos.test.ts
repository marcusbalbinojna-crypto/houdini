import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarCanal } from '../canal/servidor'
import { gravarSettingsDaGeracao, montarSettings, settingsDaGeracao } from './ganchos'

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

// ---- statusline do tracker de uso (Decisão 55) ----

const STATUSLINE = resolve(__dirname, '..', '..', '..', 'scripts', 'statusline.cjs')
const AMOSTRA_DA_STATUSLINE = readFileSync(resolve(__dirname, '..', 'uso', '__fixtures__', 'statusline-com-cota.json'), 'utf8')

/** Roda o statusline.cjs de verdade, como o Claude Code roda, e guarda o que ele escreve na saída padrão. */
function rodarStatusline(env: Record<string, string>, entrada: string): Promise<{ codigo: number | null; saida: string; ms: number }> {
  return new Promise((done) => {
    const inicio = Date.now()
    let saida = ''
    const p = spawn(process.execPath, [STATUSLINE], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
    p.stdout.on('data', (d) => (saida += d))
    p.stderr.on('data', (d) => (saida += d))
    p.on('exit', (codigo) => done({ codigo, saida, ms: Date.now() - inicio }))
    p.stdin.end(entrada)
  })
}

describe('statusline do app (tracker de uso)', () => {
  it('o --settings ganha statusLine com o comando do app, sem refreshInterval, só quando pedido (M12)', () => {
    const com = montarSettings('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs', 'C:\\app\\scripts\\statusline.cjs') as { statusLine?: Record<string, unknown>; hooks: object }
    expect(com.statusLine).toEqual({ type: 'command', command: '"C:/node/node.exe" "C:/app/scripts/statusline.cjs"', padding: 0 })
    expect(Object.keys(montarSettings('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs'))).toEqual(['hooks'])
  })

  it('repassa só session_id, version, model.id, rate_limits e a conta; a saída padrão fica vazia (M13, AT-U11)', async () => {
    const recebidos: [string, string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: () => undefined, aoComando: async () => null, aoStatusline: (t, conta, dados) => recebidos.push([t, conta, dados]) })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    const r = await rodarStatusline({ ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha, CLAUDE_CONFIG_DIR: 'C:\\contas\\a' }, AMOSTRA_DA_STATUSLINE)
    expect(r.codigo).toBe(0)
    expect(r.saida).toBe('')
    expect(recebidos).toEqual([
      [
        'T-0000abcd',
        'C:\\contas\\a',
        { session_id: 'd10158fa-c82d-4d48-9568-f0cfeb778827', version: '2.1.331', model: 'claude-haiku-5-5', rate_limits: { five_hour: { used_percentage: 12, resets_at: 1795548000 }, seven_day: { used_percentage: 90, resets_at: 1795590000 } } }
      ]
    ])
  })

  it('sem o app no ar ou fora de um terminal do app: sai com 0, rápido e sem imprimir', async () => {
    const semApp = await rodarStatusline({ ORQ_APP_CANAL: join('\\\\.\\pipe', 'orquestrador-app-nao-existe'), ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: 'x' }, AMOSTRA_DA_STATUSLINE)
    expect(semApp).toMatchObject({ codigo: 0, saida: '' })
    expect(semApp.ms).toBeLessThan(2000)
    const fora = await rodarStatusline({ ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '' }, AMOSTRA_DA_STATUSLINE)
    expect(fora).toMatchObject({ codigo: 0, saida: '' })
    const quebrado = await rodarStatusline({ ORQ_APP_CANAL: join('\\\\.\\pipe', 'x'), ORQ_APP_TERMINAL: 'T-1', ORQ_APP_FICHA: 'x' }, 'não é json')
    expect(quebrado).toMatchObject({ codigo: 0, saida: '' })
  })
})

describe('--settings da geração (Decisão 97)', () => {
  const pastas: string[] = []
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })
  const geracao = () => {
    const p = mkdtempSync(join(tmpdir(), 'orq-geracao-'))
    pastas.push(p)
    return p
  }

  it('fica na pasta da geração, com o hash do conteúdo no nome, apontando para os scripts dela', () => {
    const pasta = geracao()
    const { arquivo, conteudo } = settingsDaGeracao(pasta, 'C:\\node\\node.exe')
    expect(arquivo).toMatch(/[\\/]ganchos-[0-9a-f]{8}\.json$/)
    expect(arquivo.startsWith(pasta)).toBe(true)
    expect(conteudo).toContain(`${pasta.replace(/\\/g, '/')}/scripts/gancho.cjs`)
    expect(conteudo).toContain(`${pasta.replace(/\\/g, '/')}/scripts/statusline.cjs`)
    expect(gravarSettingsDaGeracao(pasta, 'C:\\node\\node.exe')).toBe(arquivo)
    expect(readFileSync(arquivo, 'utf8')).toBe(conteudo)
  })

  it('nunca regrava um arquivo que existe; outro Node dá outro arquivo, e o antigo fica', () => {
    const pasta = geracao()
    const primeiro = gravarSettingsDaGeracao(pasta, 'C:\\node\\node.exe')
    writeFileSync(primeiro, 'o agente vivo está lendo este')
    expect(gravarSettingsDaGeracao(pasta, 'C:\\node\\node.exe')).toBe(primeiro)
    expect(readFileSync(primeiro, 'utf8')).toBe('o agente vivo está lendo este')
    const segundo = gravarSettingsDaGeracao(pasta, 'D:\\outro\\node.exe')
    expect(segundo).not.toBe(primeiro)
    expect(existsSync(primeiro)).toBe(true)
  })
})
