import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Projeto } from '@shared/protocolo'
import { criarCatalogo } from './catalogo'
import { apagarPastaVaziaAoEncerrar, apagarPastaVaziaDaConversa, criarConversaNaBranch, mudancaParaReabrir, pastaDaConversa } from './conversaNaBranch'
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
  /** Conversa aberta num repositório, com um commit na branch dela e o terminal já encerrado. */
  async function conversaEncerrada() {
    const p = repo()
    const m = await montar(p)
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x')
    const worktree = join(p, '.claude', 'worktrees', `conversa-${conversa}`)
    writeFileSync(join(worktree, 'da-conversa.txt'), 'c')
    g(worktree, 'add', '.')
    g(worktree, 'commit', '-q', '-m', 'na conversa')
    m.processos[0].sair(0)
    return { p, m, conversa, sessao, worktree, branch: `orq/conversa/${conversa}` }
  }

  it('reabre na worktree enquanto ela existe', async () => {
    const c = await conversaEncerrada()
    c.m.app.retomar(c.sessao)
    mesma(c.m.processos[1].cwd, c.worktree)
    expect(c.m.processos[1].args[0]).toBe('--resume')
  })

  it('worktree removida com a branch viva: recria no mesmo caminho a partir da branch e retoma lá', async () => {
    const c = await conversaEncerrada()
    g(c.p, 'worktree', 'remove', c.worktree)
    c.m.app.retomar(c.sessao)
    mesma(c.m.processos[1].cwd, c.worktree)
    expect(g(c.worktree, 'symbolic-ref', '--short', 'HEAD')).toBe(c.branch)
    expect(existsSync(join(c.worktree, 'da-conversa.txt'))).toBe(true)
    expect(c.m.logs.some((l) => l.includes('recriada'))).toBe(true)
    expect(c.m.app.sessoes()[0].workspace).toBe(c.branch)
  })

  it('pasta vazia deixada pela remoção (em uso no Windows): recria a worktree nela', async () => {
    const c = await conversaEncerrada()
    g(c.p, 'worktree', 'remove', c.worktree)
    mkdirSync(c.worktree)
    c.m.app.retomar(c.sessao)
    mesma(c.m.processos[1].cwd, c.worktree)
    expect(existsSync(join(c.worktree, 'da-conversa.txt'))).toBe(true)
  })

  it('pasta da worktree apagada à mão (o registro do git ficou): recria do mesmo jeito', async () => {
    const c = await conversaEncerrada()
    rmSync(c.worktree, { recursive: true, force: true })
    c.m.app.retomar(c.sessao)
    mesma(c.m.processos[1].cwd, c.worktree)
    expect(existsSync(join(c.worktree, 'da-conversa.txt'))).toBe(true)
  })

  it('worktree e branch removidas: retoma na pasta do projeto, com uma linha no log', async () => {
    const c = await conversaEncerrada()
    g(c.p, 'worktree', 'remove', c.worktree)
    g(c.p, 'branch', '-D', c.branch)
    c.m.app.retomar(c.sessao)
    mesma(c.m.processos[1].cwd, c.p)
    expect(c.m.logs.some((l) => l.includes(c.conversa) && l.includes('não existe mais') && l.includes('pasta do projeto'))).toBe(true)
    expect(c.m.app.sessoes()[0].workspace).not.toContain('orq/conversa')
  })

  it('pasta da worktree com conteúdo e sem .git: não recria por cima, retoma na pasta do projeto e não apaga nada', async () => {
    const c = await conversaEncerrada()
    g(c.p, 'worktree', 'remove', c.worktree)
    mkdirSync(c.worktree)
    writeFileSync(join(c.worktree, 'meu.txt'), 'não apagar')
    c.m.app.retomar(c.sessao)
    mesma(c.m.processos[1].cwd, c.p)
    expect(readFileSync(join(c.worktree, 'meu.txt'), 'utf8')).toBe('não apagar')
    expect(c.m.logs.some((l) => l.includes('não recriei'))).toBe(true)
  })

  it('retomarConversa com o terminal livre: recria a worktree a partir da branch', async () => {
    const c = await conversaEncerrada()
    const claude = c.m.app.sessoes()[0].claudeSessionId as string
    g(c.p, 'worktree', 'remove', c.worktree)
    c.m.app.retomarConversa(c.m.projeto, c.conversa, claude)
    mesma(c.m.processos[1].cwd, c.worktree)
  })

  it('retomarConversa sem terminal no catálogo: usa, ou recria, a worktree gravada no registro da conversa', async () => {
    const c = await conversaEncerrada()
    const segundo = await montar(c.p)
    segundo.app.retomarConversa(segundo.projeto, c.conversa, 'outra-sessao')
    mesma(segundo.processos[0].cwd, c.worktree)
    segundo.processos[0].sair(0)
    g(c.p, 'worktree', 'remove', c.worktree)
    const terceiro = await montar(c.p)
    terceiro.app.retomarConversa(terceiro.projeto, c.conversa, 'mais-outra')
    mesma(terceiro.processos[0].cwd, c.worktree)
    expect(terceiro.app.sessoes()[0].workspace).toBe(c.branch)
  })

  it('registro editado apontando para fora de .claude/worktrees: não recria nada lá', () => {
    const p = repo()
    const fora = join(pastaTemporaria(), 'fora')
    mkdirSync(join(p, '.claude', 'orq', 'conversas'), { recursive: true })
    writeFileSync(join(p, '.claude', 'orq', 'conversas', 'C-abc123.json'), JSON.stringify({ id: 'C-abc123', branch: 'orq/conversa/C-abc123', worktree: fora }))
    g(p, 'branch', 'orq/conversa/C-abc123')
    const logs: string[] = []
    expect(pastaDaConversa(p, 'C-abc123', null, (l) => logs.push(l))).toEqual({ pasta: p, worktree: null })
    expect(existsSync(fora)).toBe(false)
    expect(logs).toHaveLength(1)
  })

  it('mudancaParaReabrir: só orquestrador; conversa sem worktree fica na pasta do projeto', () => {
    const p = repo()
    expect(mudancaParaReabrir({ papel: 'worker', pasta: join(p, 'sumiu'), worktree: null, conversa: null }, p)).toBeNull()
    expect(mudancaParaReabrir({ papel: 'orquestrador', pasta: p, worktree: null, conversa: 'C-abc123' }, p)).toBeNull()
    expect(mudancaParaReabrir({ papel: 'orquestrador', pasta: join(p, 'sumiu'), worktree: null, conversa: null }, p)).toEqual({ pasta: p, worktree: null })
  })
})

describe('pasta vazia da worktree da conversa', () => {
  it('o terminal do orquestrador encerra com a pasta vazia e sem .git: o app apaga a pasta', async () => {
    const p = repo()
    const m = await montar(p)
    const { conversa } = m.app.novaConversa(m.projeto, 'x')
    const worktree = join(p, '.claude', 'worktrees', `conversa-${conversa}`)
    g(p, 'worktree', 'remove', worktree)
    mkdirSync(worktree)
    m.processos[0].sair(0)
    expect(existsSync(worktree)).toBe(false)
    expect(existsSync(join(p, '.claude', 'worktrees'))).toBe(true)
  })

  it('pasta com conteúdo, ou ainda worktree, fica', async () => {
    const p = repo()
    const m = await montar(p)
    const a = m.app.novaConversa(m.projeto, 'a').conversa
    const b = m.app.novaConversa(m.projeto, 'b').conversa
    const comConteudo = join(p, '.claude', 'worktrees', `conversa-${a}`)
    const viva = join(p, '.claude', 'worktrees', `conversa-${b}`)
    g(p, 'worktree', 'remove', comConteudo)
    mkdirSync(comConteudo)
    writeFileSync(join(comConteudo, 'meu.txt'), 'x')
    m.processos[0].sair(0)
    m.processos[1].sair(0)
    expect(existsSync(join(comConteudo, 'meu.txt'))).toBe(true)
    expect(existsSync(join(viva, 'a.txt'))).toBe(true)
  })

  it('apagarPastaVaziaDaConversa recusa pasta com conteúdo, com .git e caminho inexistente', () => {
    const p = repo()
    const vazia = join(p, 'vazia')
    mkdirSync(vazia)
    expect(apagarPastaVaziaDaConversa(p)).toBe(false)
    expect(apagarPastaVaziaDaConversa(join(p, 'nao-existe'))).toBe(false)
    expect(apagarPastaVaziaDaConversa(null)).toBe(false)
    expect(apagarPastaVaziaDaConversa(vazia)).toBe(true)
    expect(existsSync(vazia)).toBe(false)
    expect(existsSync(join(p, 'a.txt'))).toBe(true)
  })
})

describe.runIf(process.platform === 'win32')('pasta vazia presa por outro processo (Windows)', () => {
  it('a primeira tentativa falha enquanto um processo está na pasta; a segunda, depois que ele sai, apaga', async () => {
    const vazia = join(pastaTemporaria(), 'conversa-C-abc123')
    mkdirSync(vazia)
    const preso = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1500)'], { cwd: vazia, windowsHide: true })
    await new Promise((r) => setTimeout(r, 300))
    const logs: string[] = []
    apagarPastaVaziaAoEncerrar(vazia, (l) => logs.push(l), 2_500)
    expect(existsSync(vazia)).toBe(true)
    await new Promise((r) => preso.on('exit', r))
    await new Promise((r) => setTimeout(r, 2_800))
    expect(existsSync(vazia)).toBe(false)
  }, 10_000)
})
