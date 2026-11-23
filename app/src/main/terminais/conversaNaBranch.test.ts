import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Projeto } from '@shared/protocolo'
import { criarCatalogo } from './catalogo'
import { criarConversaNaBranch, mudancaParaReabrir, pastaDaConversa, pastaParaRetomar } from './conversaNaBranch'
import type { ProcessoDeTerminal, Spawn } from './gerente'
import { type SessoesDoApp, criarSessoesDoApp } from './sessoesDoApp'

const pastas: string[] = []
const abertos: SessoesDoApp[] = []
afterEach(() => {
  for (const a of abertos.splice(0)) a.fechar()
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const g = (p: string, ...a: string[]) => execFileSync('git', ['-C', p, ...a], { windowsHide: true, encoding: 'utf8' }).trim()

function pastaTemporaria(): string {
  const p = mkdtempSync(join(tmpdir(), 'orq-conversa-'))
  pastas.push(p)
  return p
}

function repo(): string {
  const p = pastaTemporaria()
  g(p, 'init', '-q', '-b', 'main')
  g(p, 'config', 'user.email', 'teste@exemplo.invalid')
  g(p, 'config', 'user.name', 'Teste')
  writeFileSync(join(p, 'a.txt'), 'a')
  g(p, 'add', '.')
  g(p, 'commit', '-q', '-m', 'inicio')
  return p
}

const mesma = (a: string, b: string) => expect(resolve(a).toLowerCase()).toBe(resolve(b).toLowerCase())

type Falso = { args: string[]; cwd: string; sair(c: number): void }

async function montar(caminho: string) {
  const dados = pastaTemporaria()
  const projeto: Projeto = { id: 'r1', nome: 'projeto', caminho }
  const processos: Falso[] = []
  const logs: string[] = []
  const spawn: Spawn = (_arquivo, args, opcoes) => {
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const f: Falso = { args, cwd: opcoes.cwd, sair: (c) => aoSair({ exitCode: c }) }
    processos.push(f)
    const p: ProcessoDeTerminal = { onData: () => undefined, onExit: (o) => (aoSair = o), write: () => undefined, resize: () => undefined, kill: () => f.sair(1) }
    return p
  }
  const app = await criarSessoesDoApp({
    spawn,
    catalogo: criarCatalogo(join(dados, 'sessoes.json')),
    settings: null,
    emitirDados: () => undefined,
    aoMudar: () => undefined,
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    vinculoDoTerminal: () => null,
    orquestradorDaTask: () => null,
    registrarEvento: () => undefined,
    argumentosExtras: () => [],
    limiteDeWorkers: () => 8,
    log: (m) => logs.push(m)
  })
  abertos.push(app)
  const registro = (conversa: string) => JSON.parse(readFileSync(join(caminho, '.claude', 'orq', 'conversas', `${conversa}.json`), 'utf8'))
  return { app, projeto, processos, logs, registro }
}

describe('conversa nova numa branch e worktree próprias', () => {
  it('repositório com branch: cria orq/conversa/<C> e a worktree em .claude/worktrees, abre nela e grava no registro', async () => {
    const p = repo()
    const m = await montar(p)
    const { conversa } = m.app.novaConversa(m.projeto, 'Importar as notas')
    const worktree = join(p, '.claude', 'worktrees', `conversa-${conversa}`)
    expect(existsSync(join(worktree, 'a.txt'))).toBe(true)
    expect(g(worktree, 'symbolic-ref', '--short', 'HEAD')).toBe(`orq/conversa/${conversa}`)
    expect(g(p, 'symbolic-ref', '--short', 'HEAD')).toBe('main')
    mesma(m.processos[0].cwd, worktree)
    const r = m.registro(conversa)
    expect(r).toMatchObject({ branch: `orq/conversa/${conversa}`, branchBase: 'main' })
    mesma(r.worktree, worktree)
    const pedido = m.processos[0].args[m.processos[0].args.length - 1]
    expect(pedido).toContain(`Projeto em ${p.replace(/\\/g, '/')}.`)
    expect(pedido).toContain(`na branch orq/conversa/${conversa}`)
    expect(pedido).toContain('branch base main')
    expect(pedido).toContain(`${p.replace(/\\/g, '/')}/.claude/orq/conversas/${conversa}.md`)
    expect(m.app.sessoes()[0].workspace).toBe(`orq/conversa/${conversa}`)
  })

  it('pasta sem git: abre na pasta do projeto, sem branch', async () => {
    const p = pastaTemporaria()
    const m = await montar(p)
    const { conversa } = m.app.novaConversa(m.projeto, 'x')
    mesma(m.processos[0].cwd, p)
    expect(m.registro(conversa).branch).toBeUndefined()
    expect(existsSync(join(p, '.claude', 'worktrees'))).toBe(false)
    expect(m.processos[0].args[m.processos[0].args.length - 1]).toContain(`Leia o pedido do Marcus em .claude/orq/conversas/${conversa}.md`)
    expect(m.logs).toEqual([])
  })

  it('HEAD destacado: abre na pasta do projeto, sem branch', async () => {
    const p = repo()
    g(p, 'checkout', '-q', '--detach')
    const m = await montar(p)
    const { conversa } = m.app.novaConversa(m.projeto, 'x')
    mesma(m.processos[0].cwd, p)
    expect(m.registro(conversa).branch).toBeUndefined()
    expect(g(p, 'branch', '--list', 'orq/*')).toBe('')
  })

  it('git falha ao criar a worktree: abre na pasta do projeto, com uma linha no log', async () => {
    const p = repo()
    mkdirSync(join(p, '.claude'))
    writeFileSync(join(p, '.claude', 'worktrees'), 'um arquivo no lugar da pasta')
    const m = await montar(p)
    const { conversa } = m.app.novaConversa(m.projeto, 'x')
    mesma(m.processos[0].cwd, p)
    expect(m.registro(conversa).branch).toBeUndefined()
    expect(m.logs.some((l) => l.includes(conversa) && l.includes('pasta do projeto'))).toBe(true)
  })

  it('branch que já existe: não cria nada e cai no comportamento antigo', () => {
    const p = repo()
    g(p, 'branch', 'orq/conversa/C-abc123')
    const logs: string[] = []
    expect(criarConversaNaBranch(p, 'C-abc123', (l) => logs.push(l))).toBeNull()
    expect(logs).toHaveLength(1)
    expect(existsSync(join(p, '.claude', 'worktrees', 'conversa-C-abc123'))).toBe(false)
  })

  it('projeto numa subpasta do repositório: comportamento antigo', () => {
    const p = repo()
    mkdirSync(join(p, 'sub'))
    expect(criarConversaNaBranch(join(p, 'sub'), 'C-abc123', () => undefined)).toBeNull()
  })

  it('git injetado que falha no worktree add: nulo e log', () => {
    const logs: string[] = []
    const git = (_: string, args: string[]) => {
      if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return 'C:/repo'
      if (args[0] === 'symbolic-ref') return 'main'
      if (args[0] === 'rev-parse') return 'C:/repo/.git'
      throw new Error('fatal: sem espaço')
    }
    expect(criarConversaNaBranch('C:/repo', 'C-abc123', (l) => logs.push(l), git)).toBeNull()
    expect(logs[0]).toContain('fatal: sem espaço')
  })
})

describe('retomar a conversa', () => {
  it('reabre na worktree enquanto ela existe; removida, na pasta do projeto', async () => {
    const p = repo()
    const m = await montar(p)
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x')
    const worktree = join(p, '.claude', 'worktrees', `conversa-${conversa}`)
    m.processos[0].sair(0)
    m.app.retomar(sessao)
    mesma(m.processos[1].cwd, worktree)
    m.processos[1].sair(0)
    g(p, 'worktree', 'remove', worktree)
    m.app.retomar(sessao)
    mesma(m.processos[2].cwd, p)
    expect(m.app.sessoes()[0].workspace).not.toContain('orq/conversa')
  })

  it('retomarConversa com o terminal livre: mesma regra da pasta', async () => {
    const p = repo()
    const m = await montar(p)
    const { conversa } = m.app.novaConversa(m.projeto, 'x')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.processos[0].sair(0)
    g(p, 'worktree', 'remove', join(p, '.claude', 'worktrees', `conversa-${conversa}`))
    m.app.retomarConversa(m.projeto, conversa, claude)
    mesma(m.processos[1].cwd, p)
  })

  it('retomarConversa sem terminal no catálogo: usa a worktree gravada no registro da conversa', async () => {
    const p = repo()
    const primeiro = await montar(p)
    const { conversa } = primeiro.app.novaConversa(primeiro.projeto, 'x')
    const worktree = join(p, '.claude', 'worktrees', `conversa-${conversa}`)
    const segundo = await montar(p)
    segundo.app.retomarConversa(segundo.projeto, conversa, 'outra-sessao')
    mesma(segundo.processos[0].cwd, worktree)
    mesma(pastaDaConversa(p, conversa), worktree)
    g(p, 'worktree', 'remove', worktree)
    mesma(pastaDaConversa(p, conversa), p)
  })

  it('worktree removida com a pasta vazia deixada para trás (em uso no Windows): reabre na pasta do projeto', async () => {
    const p = repo()
    const m = await montar(p)
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x')
    const worktree = join(p, '.claude', 'worktrees', `conversa-${conversa}`)
    m.processos[0].sair(0)
    g(p, 'worktree', 'remove', worktree)
    mkdirSync(worktree)
    m.app.retomar(sessao)
    mesma(m.processos[1].cwd, p)
  })

  it('pastaParaRetomar e mudancaParaReabrir', () => {
    const p = repo()
    expect(pastaParaRetomar(p, 'x')).toBe(p)
    expect(pastaParaRetomar(join(p, 'sumiu'), p)).toBe(p)
    expect(pastaParaRetomar(null, p)).toBe(p)
    expect(mudancaParaReabrir({ papel: 'orquestrador', pasta: join(p, 'sumiu') }, p)).toEqual({ pasta: p, worktree: null })
    expect(mudancaParaReabrir({ papel: 'orquestrador', pasta: p }, p)).toBeNull()
    expect(mudancaParaReabrir({ papel: 'worker', pasta: join(p, 'sumiu') }, p)).toBeNull()
  })
})
