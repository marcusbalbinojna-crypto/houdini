import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Projeto } from '@shared/protocolo'
import type { VinculoDoOrquestrador } from '../canal/workers'
import { criarCatalogo } from './catalogo'
import type { ProcessoDeTerminal, Spawn } from './gerente'
import { type SessoesDoApp, criarSessoesDoApp } from './sessoesDoApp'

const pastas: string[] = []
const abertos: SessoesDoApp[] = []
afterEach(() => {
  for (const a of abertos.splice(0)) a.fechar()
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

type Falso = { args: string[]; env: Record<string, string>; escritas: string[]; produzir(d: string): void; sair(c: number): void }

async function montar(vinculo: (t: string, k: string) => VinculoDoOrquestrador | null = () => null, agora?: () => number) {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-sessoes-'))
  pastas.push(caminho)
  const projeto: Projeto = { id: 'r1', nome: 'projeto', caminho }
  const processos: Falso[] = []
  const spawn: Spawn = (_arquivo, args, opcoes) => {
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const f: Falso = { args, env: opcoes.env, escritas: [], produzir: (d) => aoDado(d), sair: (c) => aoSair({ exitCode: c }) }
    processos.push(f)
    const p: ProcessoDeTerminal = { onData: (o) => (aoDado = o), onExit: (o) => (aoSair = o), write: (d) => f.escritas.push(d), resize: () => undefined, kill: () => f.sair(1) }
    return p
  }
  const eventos: [string, Record<string, string>][] = []
  let mudancas = 0
  const app = await criarSessoesDoApp({
    spawn,
    catalogo: criarCatalogo(join(caminho, 'dados', 'sessoes.json')),
    settings: join(caminho, 'dados', 'ganchos.json'),
    emitirDados: () => undefined,
    aoMudar: () => {
      mudancas += 1
    },
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    vinculoDoTerminal: vinculo,
    registrarEvento: (_, task, e) => eventos.push([task, e]),
    argumentosExtras: () => [],
    limiteDeWorkers: () => 8,
    agora
  })
  abertos.push(app)
  return { app, projeto, processos, eventos, mudancas: () => mudancas }
}

function enviar(caminho: string, mensagem: unknown): Promise<{ ok: boolean; resultado?: unknown; motivo?: string }> {
  return new Promise((resolve, reject) => {
    const s = connect(caminho, () => s.write(`${JSON.stringify(mensagem)}\n`))
    let resto = ''
    s.setEncoding('utf8')
    s.on('data', (c) => (resto += c))
    s.on('end', () => resolve(JSON.parse(resto)))
    s.on('error', reject)
  })
}

const gancho = (app: SessoesDoApp, id: string, evento: Record<string, unknown>) => {
  const env = app.ambienteDoTerminal(id)!
  return enviar(env.ORQ_APP_CANAL, { tipo: 'gancho', terminal: id, ficha: env.ORQ_APP_FICHA, evento })
}

describe('sessões do app', () => {
  it('nova conversa: grava o pedido e a sessão do Claude Code na conversa; abre com --session-id, --settings e o pedido por último', async () => {
    const m = await montar()
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'Importar as notas do mês')
    const gravada = JSON.parse(readFileSync(join(m.projeto.caminho, '.claude', 'orq', 'conversas', `${conversa}.json`), 'utf8'))
    expect(gravada).toMatchObject({ origem: 'app', terminalApp: sessao })
    const args = m.processos[0].args
    expect(args.slice(0, 2)).toEqual(['--session-id', gravada.claudeSessionId])
    expect(args.slice(2, 4)).toEqual(['--settings', join(m.projeto.caminho, 'dados', 'ganchos.json')])
    expect(args[args.length - 1]).toContain(`Use a skill orq. Conversa ${conversa}.`)
    expect(args[args.length - 1]).not.toContain('Importar as notas')
    expect(m.processos[0].env).toMatchObject({ ORQ_APP_TERMINAL: sessao })
    expect(m.app.sessoes()[0]).toMatchObject({ id: sessao, origem: 'app', encerrada: false, estado: 'working', claudeSessionId: gravada.claudeSessionId })
  })

  it('ganchos mudam o estado; Stop guarda a última mensagem; /clear troca a sessão e guarda a anterior', async () => {
    const m = await montar()
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
    const inicial = m.app.sessoes()[0].claudeSessionId
    await gancho(m.app, sessao, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    expect(m.app.sessoes()[0].estado).toBe('waiting')
    await gancho(m.app, sessao, { hook_event_name: 'Stop', last_assistant_message: 'pronto e inteiro' })
    expect(m.app.sessoes()[0]).toMatchObject({ estado: 'done', ultimaMensagem: 'pronto e inteiro' })
    await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source: 'clear', session_id: 'sessao-nova' })
    expect(m.app.sessoes()[0].claudeSessionId).toBe('sessao-nova')
    expect(inicial).not.toBe('sessao-nova')
    expect(m.mudancas()).toBeGreaterThan(0)
  })

  it('permissão recusada com Esc (sem gancho): o pedido some da tela e a sessão volta a parada', async () => {
    let tempo = 1_000_000
    const m = await montar(undefined, () => tempo)
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    m.processos[0].produzir('Do you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\nEsc to cancel')
    tempo += 5_000
    expect(await m.app.atualizarAproximados()).toBe(false)
    expect(m.app.sessoes()[0].estado).toBe('waiting')
    m.processos[0].produzir('\x1b[2J\x1b[H  ⎿  Interrupted · What should Claude do instead?\r\n❯ ')
    await m.app.atualizarAproximados()
    expect(m.app.sessoes()[0].estado).toBe('waiting')
    tempo += 2_500
    expect(await m.app.atualizarAproximados()).toBe(true)
    expect(m.app.sessoes()[0].estado).toBe('done')
  })

  it('gancho com ficha de outro terminal é recusado', async () => {
    const m = await montar()
    const a = m.app.novaConversa(m.projeto, 'a').sessao
    const b = m.app.novaConversa(m.projeto, 'b').sessao
    const envA = m.app.ambienteDoTerminal(a)!
    const r = await enviar(envA.ORQ_APP_CANAL, { tipo: 'gancho', terminal: b, ficha: envA.ORQ_APP_FICHA, evento: { hook_event_name: 'Stop' } })
    expect(r.ok).toBe(false)
    expect(m.app.sessoes().find((s) => s.id === b)?.estado).toBe('working')
  })

  it('aviso fixo só com o terminal parado e sem pedido na tela', async () => {
    const m = await montar()
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/não está parado/)
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('Qual cor?\r\n❯ 1. Azul\r\n  2. Verde\r\nEnter to select · Esc to cancel')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/pedido aberto/)
    m.processos[0].produzir('\x1b[2J\x1b[H❯ ')
    await m.app.digitarAviso(sessao, 'aviso')
    expect(m.processos[0].escritas).toEqual(['aviso', '\r'])
  })

  it('worker parado sem o orquestrador esperar: grava worker-terminou e enfileira o aviso; sai só com o orquestrador parado', async () => {
    let orq = ''
    let vinculo: VinculoDoOrquestrador | null = null
    const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null))
    orq = m.app.novaConversa(m.projeto, 'x').sessao
    vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, pasta: m.projeto.caminho }
    mkdirSync(join(m.projeto.caminho, 'briefs'), { recursive: true })
    writeFileSync(join(m.projeto.caminho, 'briefs', 'b.md'), '# b')
    const envOrq = m.app.ambienteDoTerminal(orq)!
    const aberto = await enviar(envOrq.ORQ_APP_CANAL, { tipo: 'worker', comando: 'abrir', terminal: orq, ficha: envOrq.ORQ_APP_FICHA, task: 'importar', papel: 'Eco', brief: 'briefs/b.md' })
    expect(aberto.ok, aberto.motivo).toBe(true)
    const w = (aberto.resultado as { id: string }).id
    expect(m.eventos[0]).toEqual(['importar', expect.objectContaining({ tipo: 'worker-iniciado', workerApp: w })])
    expect(m.processos[1].args[m.processos[1].args.length - 1]).toContain('Leia o brief em')

    // O worker começa trabalhando (o SessionStart da abertura não o marca como parado) e para.
    await gancho(m.app, w, { hook_event_name: 'SessionStart', source: 'startup' })
    expect(m.app.sessoes().find((s) => s.id === w)?.estado).toBe('working')
    await gancho(m.app, w, { hook_event_name: 'Stop', last_assistant_message: 'feito' })
    expect(m.eventos.some(([, e]) => e.tipo === 'worker-terminou' && e.workerApp === w)).toBe(true)

    // Orquestrador trabalhando: o aviso fica na fila. Parado e sem pedido na tela: sai.
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas).toEqual([])
    await gancho(m.app, orq, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas[0]).toBe(`Worker ${w} da task importar parou. Rode "orq.mjs worker ler --id ${w}" e continue.`)
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas).toHaveLength(2)
  })

  it('processo que sai: sessão encerrada; retomar abre com --resume a mesma sessão do Claude Code', async () => {
    const m = await montar()
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.processos[0].sair(0)
    expect(m.app.sessoes()[0]).toMatchObject({ encerrada: true })
    expect(() => m.app.escrever(sessao, 'x')).toThrow(/encerrada/)
    m.app.retomar(sessao)
    expect(m.processos[1].args.slice(0, 2)).toEqual(['--resume', claude])
    expect(m.app.sessoes()[0].encerrada).toBe(false)
    expect(() => m.app.retomar(sessao)).toThrow(/já está aberta/)
  })
})
