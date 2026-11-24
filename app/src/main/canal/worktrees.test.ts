import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PASTA_SEM_GIT, RecusaDeWorktree, criarWorktree, raizDasLeituras, removerWorktree, validarNome } from './worktrees'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) {
    try {
      execFileSync('git', ['-C', p, 'worktree', 'prune'], { windowsHide: true })
    } catch {}
    rmSync(p, { recursive: true, force: true })
  }
})

function repo(): string {
  const p = mkdtempSync(join(tmpdir(), 'orq-wt-'))
  pastas.push(p)
  const g = (...a: string[]) => execFileSync('git', ['-C', p, ...a], { windowsHide: true })
  g('init', '-q', '-b', 'main')
  g('config', 'user.email', 'teste@exemplo.invalid')
  g('config', 'user.name', 'Teste')
  writeFileSync(join(p, 'a.txt'), 'a')
  g('add', '.')
  g('commit', '-q', '-m', 'inicio')
  return p
}

const branches = (p: string) => execFileSync('git', ['-C', p, 'branch', '--list'], { encoding: 'utf8' })

describe('worktree de worker', () => {
  it('cria em .claude/worktrees com branch própria; remove a pasta e mantém a branch (AT-T11)', async () => {
    const p = repo()
    const wt = await criarWorktree(p, 'importar', 'mapa')
    expect(wt.caminho.replace(/\\/g, '/')).toMatch(/\.claude\/worktrees\/importar-mapa$/)
    expect(wt.branch).toBe('orq/importar/mapa')
    expect(existsSync(join(wt.caminho, 'a.txt'))).toBe(true)
    await removerWorktree(wt)
    expect(existsSync(wt.caminho)).toBe(false)
    expect(branches(p)).toContain('orq/importar/mapa')
  })

  it('não remove worktree com mudança não commitada', async () => {
    const p = repo()
    const wt = await criarWorktree(p, 'importar', 'suja')
    writeFileSync(join(wt.caminho, 'novo.txt'), 'x')
    await expect(removerWorktree(wt)).rejects.toThrow(/não commitadas/)
    expect(existsSync(wt.caminho)).toBe(true)
  })

  it('desfaz a junção node_modules antes de remover, sem apagar o node_modules do repositório', async () => {
    const p = repo()
    mkdirSync(join(p, 'node_modules'))
    writeFileSync(join(p, 'node_modules', 'pacote.js'), 'x')
    writeFileSync(join(p, '.gitignore'), 'node_modules\n')
    execFileSync('git', ['-C', p, 'add', '.gitignore'])
    execFileSync('git', ['-C', p, 'commit', '-q', '-m', 'ignore'])
    const wt = await criarWorktree(p, 'importar', 'juncao')
    symlinkSync(join(p, 'node_modules'), join(wt.caminho, 'node_modules'), 'junction')
    await removerWorktree(wt)
    expect(existsSync(join(p, 'node_modules', 'pacote.js'))).toBe(true)
  })

  it('a partir da worktree da conversa: parte da branch dela e fica em .claude/worktrees do repositório principal', async () => {
    const p = repo()
    const conversa = join(p, '.claude', 'worktrees', 'conversa-C-abc123')
    execFileSync('git', ['-C', p, 'worktree', 'add', conversa, '-b', 'orq/conversa/C-abc123', 'HEAD'], { windowsHide: true })
    writeFileSync(join(conversa, 'da-conversa.txt'), 'c')
    execFileSync('git', ['-C', conversa, 'add', '.'])
    execFileSync('git', ['-C', conversa, 'commit', '-q', '-m', 'na conversa'])
    const wt = await criarWorktree(conversa, 'importar', 'mapa')
    expect(resolve(wt.caminho).toLowerCase()).toBe(resolve(p, '.claude', 'worktrees', 'importar-mapa').toLowerCase())
    expect(resolve(wt.repo).toLowerCase()).toBe(resolve(p).toLowerCase())
    expect(existsSync(join(wt.caminho, 'da-conversa.txt'))).toBe(true)
    await removerWorktree(wt)
    expect(existsSync(wt.caminho)).toBe(false)
  })

  it('desfaz a junção app/node_modules (subpasta de primeiro nível) antes de remover', async () => {
    const p = repo()
    mkdirSync(join(p, 'app', 'node_modules'), { recursive: true })
    writeFileSync(join(p, 'app', 'node_modules', 'pacote.js'), 'x')
    writeFileSync(join(p, 'app', 'index.js'), 'x')
    writeFileSync(join(p, '.gitignore'), 'node_modules\n')
    execFileSync('git', ['-C', p, 'add', '.'])
    execFileSync('git', ['-C', p, 'commit', '-q', '-m', 'app'])
    const wt = await criarWorktree(p, 'importar', 'subpasta')
    symlinkSync(join(p, 'app', 'node_modules'), join(wt.caminho, 'app', 'node_modules'), 'junction')
    await removerWorktree(wt)
    expect(existsSync(wt.caminho)).toBe(false)
    expect(existsSync(join(p, 'app', 'node_modules', 'pacote.js'))).toBe(true)
  })

  it('num submódulo: a worktree do worker fica em .claude/worktrees do submódulo, não em .git/modules', async () => {
    const base = mkdtempSync(join(tmpdir(), 'orq-wt-sub-'))
    pastas.push(base)
    const g = (p: string, ...a: string[]) => execFileSync('git', ['-C', p, ...a], { windowsHide: true })
    const origem = join(base, 'origem')
    const sup = join(base, 'sup')
    for (const d of [origem, sup]) {
      mkdirSync(d)
      g(d, 'init', '-q', '-b', 'main')
      g(d, '-c', 'user.email=t@e.invalid', '-c', 'user.name=T', 'commit', '-q', '--allow-empty', '-m', 'i')
    }
    g(sup, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', origem, 'sub')
    const sub = join(sup, 'sub')
    const wt = await criarWorktree(sub, 'importar', 'mapa')
    expect(resolve(wt.caminho).toLowerCase()).toBe(resolve(sub, '.claude', 'worktrees', 'importar-mapa').toLowerCase())
    expect(resolve(wt.repo).toLowerCase()).toBe(resolve(sub).toLowerCase())
    expect(existsSync(join(sup, '.git', 'modules', '.claude'))).toBe(false)
    await removerWorktree(wt)
    expect(existsSync(wt.caminho)).toBe(false)
  })

  it('com --separate-git-dir: a worktree do worker fica em .claude/worktrees da pasta de trabalho (rev-parse --show-toplevel)', async () => {
    const base = mkdtempSync(join(tmpdir(), 'orq-wt-sep-'))
    pastas.push(base)
    const p = join(base, 'trabalho')
    const gd = join(base, 'gd')
    execFileSync('git', ['init', '-q', '-b', 'main', `--separate-git-dir=${gd}`, p], { windowsHide: true })
    execFileSync('git', ['-C', p, '-c', 'user.email=t@e.invalid', '-c', 'user.name=T', 'commit', '-q', '--allow-empty', '-m', 'i'], { windowsHide: true })
    const wt = await criarWorktree(p, 'importar', 'mapa')
    expect(resolve(wt.caminho).toLowerCase()).toBe(resolve(p, '.claude', 'worktrees', 'importar-mapa').toLowerCase())
    expect(resolve(wt.repo).toLowerCase()).toBe(resolve(p).toLowerCase())
    expect(existsSync(join(gd, '.claude'))).toBe(false)
    await removerWorktree(wt)
    expect(existsSync(wt.caminho)).toBe(false)
  })

  it('raizDasLeituras: primeira entrada da lista; no submódulo (a lista traz o diretório git), o core.worktree', () => {
    const lista = (p: string) => `worktree ${p}\nHEAD abc\nbranch refs/heads/main\n\nworktree ${p}/.claude/worktrees/x\nHEAD abc\n`
    expect(raizDasLeituras({ listaPorcelain: lista('C:/r'), diretorioComum: 'C:/r/.git', coreWorktree: () => null })).toBe(resolve('C:/r'))
    expect(raizDasLeituras({ listaPorcelain: lista('C:/s/.git/modules/sub'), diretorioComum: 'C:/s/.git/modules/sub', coreWorktree: () => '../../../sub' })).toBe(resolve('C:/s/sub'))
    expect(() => raizDasLeituras({ listaPorcelain: lista('C:/s/.git/modules/sub'), diretorioComum: 'C:/s/.git/modules/sub', coreWorktree: () => null })).toThrow(RecusaDeWorktree)
  })

  it('nome só com letras minúsculas, números e hífen', () => {
    expect(validarNome('mapa-2')).toBe('mapa-2')
    for (const ruim of ['../fora', 'Mapa', 'a b', '', '-x', 'a'.repeat(41)]) expect(() => validarNome(ruim)).toThrow(RecusaDeWorktree)
  })

  it('pasta sem git: recusa com a mensagem de que workers com worktree não abrem nela (AT-S08)', async () => {
    const p = mkdtempSync(join(tmpdir(), 'orq-sem-git-'))
    pastas.push(p)
    const erro = await criarWorktree(p, 'importar', 'eco').catch((e) => e)
    expect(erro).toBeInstanceOf(RecusaDeWorktree)
    expect(erro.message).toBe(PASTA_SEM_GIT)
    expect(existsSync(join(p, '.claude'))).toBe(false)
  })
})
