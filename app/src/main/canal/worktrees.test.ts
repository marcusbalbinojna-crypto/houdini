import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PASTA_SEM_GIT, RecusaDeWorktree, criarWorktree, removerWorktree, validarNome } from './worktrees'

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
