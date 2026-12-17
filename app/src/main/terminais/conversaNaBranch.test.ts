import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Projeto } from '@shared/protocolo'
import { criarCatalogo } from './catalogo'
import { apagarPastaVaziaAoEncerrar, apagarPastaVaziaDaConversa, criarConversaNaBranch, mudancaParaReabrir, pastaDaConversa, raizPrincipal } from './conversaNaBranch'
import type { ProcessoDeTerminal, Spawn } from './gerente'
import { type DepsDasSessoesDoApp, type SessoesDoApp, criarSessoesDoApp } from './sessoesDoApp'
import { concluirTask, criarTask } from '../../../../plugin/skill/orq/scripts/registro.mjs'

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

async function montar(caminho: string, catalogo?: ReturnType<typeof criarCatalogo>, deps: Partial<DepsDasSessoesDoApp> = {}) {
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
    catalogo: catalogo ?? criarCatalogo(join(dados, 'sessoes.json')),
    settings: null,
    emitirDados: () => undefined,
    aoMudar: () => undefined,
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    vinculoDoTerminal: () => null,
    registrarEvento: () => undefined,
    argumentosExtras: () => [],
    limiteDeWorkers: () => 8,
    log: (m) => logs.push(m),
    ...deps
  })
  abertos.push(app)
  const registro = (conversa: string) => JSON.parse(readFileSync(join(caminho, '.claude', 'orq', 'conversas', `${conversa}.json`), 'utf8'))
  return { app, projeto, processos, logs, registro }
}

describe('conversa nova numa branch e worktree próprias', () => {
  it('repositório com branch: cria orq/conversa/<C> e a worktree em .claude/worktrees, abre nela e grava no registro', async () => {
    const p = repo()
    const m = await montar(p)
    const { conversa } = await m.app.novaConversa(m.projeto, 'Importar as notas')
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

  it('o git da conversa nova não segura o main: o laço de eventos segue rodando enquanto a worktree é criada', async () => {
    const p = repo()
    const m = await montar(p)
    // Com o `execFileSync`, os 5 comandos do git rodavam de uma vez só e nenhum timer disparava no meio
    // (1,3 s de main parado às 16:57Z de 17/12, logo depois da conversa C-8b80ee).
    let batidas = 0
    const relogio = setInterval(() => (batidas += 1), 5)
    try {
      const { conversa } = await m.app.novaConversa(m.projeto, 'x')
      expect(existsSync(join(p, '.claude', 'worktrees', `conversa-${conversa}`, 'a.txt'))).toBe(true)
      expect(batidas).toBeGreaterThan(0)
    } finally {
      clearInterval(relogio)
    }
  })

  it('pasta sem git: abre na pasta do projeto, sem branch', async () => {
    const p = pastaTemporaria()
    const m = await montar(p)
    const { conversa } = await m.app.novaConversa(m.projeto, 'x')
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
    const { conversa } = await m.app.novaConversa(m.projeto, 'x')
    mesma(m.processos[0].cwd, p)
    expect(m.registro(conversa).branch).toBeUndefined()
    expect(g(p, 'branch', '--list', 'orq/*')).toBe('')
  })

  it('git falha ao criar a worktree: abre na pasta do projeto, com uma linha no log', async () => {
    const p = repo()
    mkdirSync(join(p, '.claude'))
    writeFileSync(join(p, '.claude', 'worktrees'), 'um arquivo no lugar da pasta')
    const m = await montar(p)
    const { conversa } = await m.app.novaConversa(m.projeto, 'x')
    mesma(m.processos[0].cwd, p)
    expect(m.registro(conversa).branch).toBeUndefined()
    expect(m.logs.some((l) => l.includes(conversa) && l.includes('pasta do projeto'))).toBe(true)
  })

  it('branch que já existe: não cria nada e cai no comportamento antigo', async () => {
    const p = repo()
    g(p, 'branch', 'orq/conversa/C-abc123')
    const logs: string[] = []
    expect(await criarConversaNaBranch(p, 'C-abc123', (l) => logs.push(l))).toBeNull()
    expect(logs).toHaveLength(1)
    expect(existsSync(join(p, '.claude', 'worktrees', 'conversa-C-abc123'))).toBe(false)
  })

  it('projeto numa subpasta do repositório: comportamento antigo', async () => {
    const p = repo()
    mkdirSync(join(p, 'sub'))
    expect(await criarConversaNaBranch(join(p, 'sub'), 'C-abc123', () => undefined)).toBeNull()
  })

  it('git injetado que falha no worktree add: nulo e log', async () => {
    const logs: string[] = []
    const git = (_: string, args: string[]) => {
      if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return 'C:/repo'
      if (args[0] === 'symbolic-ref') return 'main'
      if (args[0] === 'rev-parse') return 'C:/repo/.git'
      throw new Error('fatal: sem espaço')
    }
    expect(await criarConversaNaBranch('C:/repo', 'C-abc123', (l) => logs.push(l), git)).toBeNull()
    expect(logs[0]).toContain('fatal: sem espaço')
  })
})

describe('retomar a conversa', () => {
  /** Conversa aberta num repositório, com um commit na branch dela e o terminal já encerrado. */
  async function conversaEncerrada() {
    const p = repo()
    const m = await montar(p)
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x')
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

  /** Registro da conversa C-abc123 apontando para `worktree`, com a branch dada. */
  function registroEditado(p: string, worktree: string, branch: string): void {
    mkdirSync(join(p, '.claude', 'orq', 'conversas'), { recursive: true })
    writeFileSync(join(p, '.claude', 'orq', 'conversas', 'C-abc123.json'), JSON.stringify({ id: 'C-abc123', branch, worktree }))
  }

  for (const branch of ['orq/conversa/C-abc123', 'main']) {
    it(`registro editado apontando para pasta vazia fora de .claude/worktrees (branch ${branch}): não recria e a pasta continua existindo`, () => {
      const p = repo()
      const fora = join(pastaTemporaria(), 'conversa-C-abc123')
      mkdirSync(fora)
      registroEditado(p, fora, branch)
      if (branch !== 'main') g(p, 'branch', branch)
      const logs: string[] = []
      expect(pastaDaConversa(p, 'C-abc123', null, (l) => logs.push(l))).toEqual({ pasta: p, worktree: null })
      expect(existsSync(fora)).toBe(true)
      expect(readdirSync(fora)).toEqual([])
      expect(logs).toHaveLength(1)
    })
  }

  it('registro editado apontando para uma pasta vazia de .claude/worktrees que não é conversa-*: continua existindo', () => {
    const p = repo()
    const outra = join(p, '.claude', 'worktrees', 'importar-mapa')
    mkdirSync(outra, { recursive: true })
    registroEditado(p, outra, 'orq/conversa/C-abc123')
    g(p, 'branch', 'orq/conversa/C-abc123')
    expect(pastaDaConversa(p, 'C-abc123', null, () => undefined)).toEqual({ pasta: p, worktree: null })
    expect(existsSync(outra)).toBe(true)
  })

  it('registro editado apontando para uma worktree viva fora de .claude/worktrees: não a aceita', () => {
    const p = repo()
    const fora = join(pastaTemporaria(), 'conversa-C-abc123')
    g(p, 'worktree', 'add', '-q', fora, '-b', 'orq/conversa/C-abc123', 'HEAD')
    registroEditado(p, fora, 'orq/conversa/C-abc123')
    expect(pastaDaConversa(p, 'C-abc123', null, () => undefined)).toEqual({ pasta: p, worktree: null })
    expect(existsSync(join(fora, 'a.txt'))).toBe(true)
  })

  it('git falha antes de conhecer a raiz: retoma na pasta do projeto e não apaga nada', () => {
    const p = repo()
    const vazia = join(p, '.claude', 'worktrees', 'conversa-C-abc123')
    mkdirSync(vazia, { recursive: true })
    const logs: string[] = []
    const falha = () => {
      throw new Error('fatal: git quebrado')
    }
    expect(pastaDaConversa(p, 'C-abc123', { caminho: vazia, branch: 'orq/conversa/C-abc123', repo: p }, (l) => logs.push(l), falha)).toEqual({ pasta: p, worktree: null })
    expect(existsSync(vazia)).toBe(true)
    expect(logs[0]).toContain('git quebrado')
  })

  it('mudancaParaReabrir: só orquestrador; conversa sem worktree fica na pasta do projeto', () => {
    const p = repo()
    expect(mudancaParaReabrir({ papel: 'worker', pasta: join(p, 'sumiu'), worktree: null, conversa: null }, p)).toBeNull()
    expect(mudancaParaReabrir({ papel: 'orquestrador', pasta: p, worktree: null, conversa: 'C-abc123' }, p)).toBeNull()
    expect(mudancaParaReabrir({ papel: 'orquestrador', pasta: join(p, 'sumiu'), worktree: null, conversa: null }, p)).toEqual({ pasta: p, worktree: null })
  })
})

describe('retomada ao abrir o app com a worktree da conversa removida', () => {
  /**
   * Orquestrador de uma conversa com uma task (concluída ou não), vivo quando o app sai; depois o app reabre no mesmo
   * catálogo. `antesDeReabrir` mexe na worktree entre a saída e a abertura.
   */
  async function reiniciar(concluida: boolean, antesDeReabrir: (worktree: string, p: string) => void) {
    const p = repo()
    const arquivo = join(pastaTemporaria(), 'sessoes.json')
    const m = await montar(p, criarCatalogo(arquivo))
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x')
    const worktree = join(p, '.claude', 'worktrees', `conversa-${conversa}`)
    const { task } = criarTask(p, { titulo: 'Tarefa', pedido: 'fazer', criterios: ['feito'], conversa }) as { task: { id: string } }
    if (concluida) concluirTask(p, task.id)
    m.app.encerrarTodos()
    antesDeReabrir(worktree, p)
    const reaberto = await montar(p, criarCatalogo(arquivo), { pausa: async () => undefined })
    const resumo = await reaberto.app.retomarOQueEstavaAberto()
    const registradas = () => g(p, 'worktree', 'list', '--porcelain')
    return { p, conversa, sessao, worktree, reaberto, resumo, registradas }
  }
  const removerDeixandoVazia = (worktree: string, p: string) => {
    g(p, 'worktree', 'remove', worktree)
    mkdirSync(worktree)
  }

  it('conversa sem task aberta, pasta vazia deixada pela remoção: não retoma, não recria e não convida ao Retomar', async () => {
    const r = await reiniciar(true, removerDeixandoVazia)
    expect(r.resumo).toEqual({ retomadas: [], naoRetomadas: [{ id: r.sessao, motivo: `a conversa ${r.conversa} não tem task aberta e a worktree dela foi removida` }] })
    expect(r.reaberto.processos).toHaveLength(0)
    // Nada no git: a worktree não voltou ao registro e a pasta continua vazia, sem `.git`.
    expect(r.registradas()).not.toContain(`conversa-${r.conversa}`)
    expect(existsSync(join(r.p, '.git', 'worktrees', `conversa-${r.conversa}`))).toBe(false)
    expect(readdirSync(r.worktree)).toEqual([])
    expect(r.reaberto.logs.some((l) => l.includes('recriada'))).toBe(false)
    const faixa = r.reaberto.app.sessoes()[0].retomada
    expect(faixa).toMatchObject({ tipo: 'nao-retomada', texto: `Estava aberta quando o app saiu e não foi retomada ao abrir: a conversa ${r.conversa} não tem task aberta e a worktree dela foi removida.` })
    expect(faixa?.texto).not.toContain('Retomar')
  })

  it('conversa sem task aberta, pasta ausente: o mesmo motivo, e a pasta não é criada', async () => {
    const r = await reiniciar(true, (worktree, p) => g(p, 'worktree', 'remove', worktree))
    expect(r.resumo.naoRetomadas).toEqual([{ id: r.sessao, motivo: `a conversa ${r.conversa} não tem task aberta e a worktree dela foi removida` }])
    expect(r.reaberto.processos).toHaveLength(0)
    expect(existsSync(r.worktree)).toBe(false)
    expect(r.registradas()).not.toContain(`conversa-${r.conversa}`)
  })

  it('conversa com task aberta e worktree no lugar: retoma nela', async () => {
    const r = await reiniciar(false, () => undefined)
    expect(r.resumo).toEqual({ retomadas: [r.sessao], naoRetomadas: [] })
    mesma(r.reaberto.processos[0].cwd, r.worktree)
    expect(r.reaberto.processos[0].args[0]).toBe('--resume')
  })

  it('conversa com task aberta e worktree removida: não recria sozinha (risco v) e a faixa aponta o Retomar', async () => {
    const r = await reiniciar(false, removerDeixandoVazia)
    expect(r.resumo.naoRetomadas).toEqual([{ id: r.sessao, motivo: 'a worktree da conversa foi removida; "Retomar" a recria a partir da branch' }])
    expect(r.reaberto.processos).toHaveLength(0)
    expect(r.registradas()).not.toContain(`conversa-${r.conversa}`)
  })
})

describe('pasta vazia da worktree da conversa', () => {
  it('o terminal do orquestrador encerra com a pasta vazia e sem .git: o app apaga a pasta', async () => {
    const p = repo()
    const m = await montar(p)
    const { conversa } = await m.app.novaConversa(m.projeto, 'x')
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
    const a = (await m.app.novaConversa(m.projeto, 'a')).conversa
    const b = (await m.app.novaConversa(m.projeto, 'b')).conversa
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

  it('apagarPastaVaziaDaConversa: só pasta conversa-* vazia em .claude/worktrees da raiz dada', () => {
    const p = repo()
    const worktrees = join(p, '.claude', 'worktrees')
    const vazia = join(worktrees, 'conversa-C-abc123')
    const naoConversa = join(worktrees, 'importar-mapa')
    const fora = join(p, 'conversa-C-abc123')
    for (const d of [vazia, naoConversa, fora]) mkdirSync(d, { recursive: true })
    expect(apagarPastaVaziaDaConversa(p, p)).toBe(false)
    expect(apagarPastaVaziaDaConversa(join(worktrees, 'conversa-nao-existe'), p)).toBe(false)
    expect(apagarPastaVaziaDaConversa(null, p)).toBe(false)
    expect(apagarPastaVaziaDaConversa(vazia, null)).toBe(false)
    expect(apagarPastaVaziaDaConversa(naoConversa, p)).toBe(false)
    expect(apagarPastaVaziaDaConversa(fora, p)).toBe(false)
    for (const d of [vazia, naoConversa, fora]) expect(existsSync(d)).toBe(true)
    expect(apagarPastaVaziaDaConversa(vazia, p)).toBe(true)
    expect(existsSync(vazia)).toBe(false)
    expect(existsSync(join(p, 'a.txt'))).toBe(true)
  })

  it('apagarPastaVaziaAoEncerrar não apaga pasta vazia fora de .claude/worktrees vinda do catálogo', () => {
    const p = repo()
    const fora = join(pastaTemporaria(), 'conversa-C-abc123')
    mkdirSync(fora)
    apagarPastaVaziaAoEncerrar({ caminho: fora, branch: 'orq/conversa/C-abc123', repo: p }, p, () => undefined, 10)
    apagarPastaVaziaAoEncerrar({ caminho: fora, branch: 'orq/conversa/C-abc123', repo: dirname(dirname(dirname(fora))) }, p, () => undefined, 10)
    expect(existsSync(fora)).toBe(true)
  })
})

describe('catálogo forjado', () => {
  /** Catálogo com um orquestrador encerrado cuja worktree aponta para `<X>/.claude/worktrees/conversa-C-zzz999`, com `repo: <X>`. */
  function catalogoForjado(projetoId: string, pasta: string) {
    const x = pastaTemporaria()
    const alvo = join(x, '.claude', 'worktrees', 'conversa-C-zzz999')
    mkdirSync(alvo, { recursive: true })
    const catalogo = criarCatalogo(join(pastaTemporaria(), 'sessoes.json'))
    catalogo.criar({
      id: 'T-forjado',
      agente: 'claude',
      papel: 'orquestrador',
      projetoId,
      projeto: 'p',
      pasta,
      claudeSessionId: 'sessao-forjada',
      titulo: 'Conversa C-zzz999',
      task: null,
      conversa: 'C-zzz999',
      orquestrador: null,
      worktree: { caminho: alvo, branch: 'orq/conversa/C-zzz999', repo: x }
    })
    return { catalogo, alvo }
  }

  it('projeto fora do cadastro: retomar tira a worktree do catálogo e, ao encerrar, a pasta continua existindo', async () => {
    const p = repo()
    const { catalogo, alvo } = catalogoForjado('sumido', p)
    const m = await montar(p, catalogo)
    m.app.retomar('T-forjado')
    expect(catalogo.obter('T-forjado')?.worktree).toBeNull()
    m.processos[0].sair(0)
    await new Promise((r) => setTimeout(r, 50))
    expect(existsSync(alvo)).toBe(true)
  })

  it('projeto cadastrado e repo forjado no catálogo: a raiz vem do git do projeto; ao encerrar, a pasta continua existindo', async () => {
    const p = repo()
    const { catalogo, alvo } = catalogoForjado('r1', p)
    const m = await montar(p, catalogo)
    m.app.retomar('T-forjado')
    mesma(m.processos[0].cwd, p)
    expect(catalogo.obter('T-forjado')?.worktree).toBeNull()
    m.processos[0].sair(0)
    expect(existsSync(alvo)).toBe(true)
  })

  it('apagarPastaVaziaAoEncerrar tira a raiz do git da pasta do projeto, não do repo da worktree', () => {
    const p = repo()
    const x = pastaTemporaria()
    const alvo = join(x, '.claude', 'worktrees', 'conversa-C-zzz999')
    mkdirSync(alvo, { recursive: true })
    const forjada = { caminho: alvo, branch: 'orq/conversa/C-zzz999', repo: x }
    apagarPastaVaziaAoEncerrar(forjada, p, () => undefined, 10)
    apagarPastaVaziaAoEncerrar(forjada, undefined, () => undefined, 10)
    expect(existsSync(alvo)).toBe(true)
    const legitima = join(p, '.claude', 'worktrees', 'conversa-C-abc123')
    mkdirSync(legitima, { recursive: true })
    apagarPastaVaziaAoEncerrar({ caminho: legitima, branch: 'orq/conversa/C-abc123', repo: x }, p, () => undefined, 10)
    expect(existsSync(legitima)).toBe(false)
  })
})

describe('submódulo', () => {
  it('a conversa num submódulo fica em .claude/worktrees do submódulo, não em .git/modules', async () => {
    const base = pastaTemporaria()
    const origem = join(base, 'origem')
    mkdirSync(origem)
    g(origem, 'init', '-q', '-b', 'main')
    g(origem, '-c', 'user.email=t@e.invalid', '-c', 'user.name=T', 'commit', '-q', '--allow-empty', '-m', 'i')
    const sup = join(base, 'sup')
    mkdirSync(sup)
    g(sup, 'init', '-q', '-b', 'main')
    g(sup, '-c', 'user.email=t@e.invalid', '-c', 'user.name=T', 'commit', '-q', '--allow-empty', '-m', 'i')
    g(sup, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', origem, 'sub')
    const sub = join(sup, 'sub')
    g(sub, 'checkout', '-q', '-b', 'trabalho')
    mesma(raizPrincipal(sub), sub)
    const c = await criarConversaNaBranch(sub, 'C-abc123', () => undefined)
    expect(c).not.toBeNull()
    mesma(c!.worktree, join(sub, '.claude', 'worktrees', 'conversa-C-abc123'))
    mesma(c!.catalogo.repo, sub)
    expect(existsSync(join(sup, '.git', 'modules', '.claude'))).toBe(false)
    // De dentro da worktree da conversa, a raiz continua sendo o submódulo.
    mesma(raizPrincipal(c!.worktree), sub)
  })
})

describe.runIf(process.platform === 'win32')('pasta vazia presa por outro processo (Windows)', () => {
  it('a primeira tentativa falha enquanto um processo está na pasta; a segunda, depois que ele sai, apaga', async () => {
    const raiz = repo()
    const vazia = join(raiz, '.claude', 'worktrees', 'conversa-C-abc123')
    mkdirSync(vazia, { recursive: true })
    const preso = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1500)'], { cwd: vazia, windowsHide: true })
    await new Promise((r) => setTimeout(r, 300))
    const logs: string[] = []
    apagarPastaVaziaAoEncerrar({ caminho: vazia, branch: 'orq/conversa/C-abc123', repo: raiz }, raiz, (l) => logs.push(l), 2_500)
    expect(existsSync(vazia)).toBe(true)
    await new Promise((r) => preso.on('exit', r))
    await new Promise((r) => setTimeout(r, 2_800))
    expect(existsSync(vazia)).toBe(false)
  }, 10_000)
})
