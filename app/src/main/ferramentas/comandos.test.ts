import { describe, expect, it } from 'vitest'
import { comandoDeInstalar, comandoDeLogin, powershellDoWindows } from './comandos'

const PS = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'

describe('linha do instalador', () => {
  it('o PowerShell pelo caminho inteiro, sem depender do PATH', () => {
    expect(powershellDoWindows({ SystemRoot: 'C:\\Windows' })).toBe(PS)
    expect(powershellDoWindows({ windir: 'D:\\Win' })).toBe('D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  })

  it('cada uma roda o instalador oficial num PowerShell sem perfil, mostrando a linha antes', () => {
    const esperado: Record<string, string> = {
      claude: 'irm https://claude.ai/install.ps1 | iex',
      codex: 'irm https://chatgpt.com/codex/install.ps1 | iex',
      node: 'winget install --id OpenJS.NodeJS.LTS -e',
      git: 'winget install --id Git.Git -e --source winget'
    }
    for (const [id, linha] of Object.entries(esperado)) {
      const c = comandoDeInstalar(id as 'claude', PS)
      expect(c.comando).toBe(PS)
      expect(c.argumentos.slice(0, 5)).toEqual(['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command'])
      expect(c.argumentos).toHaveLength(6)
      // Sem `exit $LASTEXITCODE`: o código de saída é o do PowerShell (0 ou 1), como diz `comandoDeInstalar`.
      expect(c.argumentos[5]).toBe(`Write-Host '> ${linha}' -ForegroundColor DarkGray; ${linha}`)
    }
  })
})

describe('linha do login', () => {
  it('o claude abre sem argumento (pede o login na primeira abertura); o Codex com "login"', () => {
    expect(comandoDeLogin('claude', 'C:/u/.local/bin/claude.exe')).toEqual({ comando: 'C:/u/.local/bin/claude.exe', argumentos: [] })
    expect(comandoDeLogin('codex', 'C:/npm/codex.cmd')).toEqual({ comando: 'C:/npm/codex.cmd', argumentos: ['login'] })
  })
})
