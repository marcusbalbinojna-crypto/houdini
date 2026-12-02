import { describe, expect, it } from 'vitest'
import { CAMINHO_DA_TRAVA } from '@shared/escritorio'
import type { SaidaDoComando } from '../comandoCurto'
import { CODIGO_ACL, CODIGO_ERRO, CODIGO_GRAVOU, ESPERA_DA_ELEVACAO_MS, MARCA, elevadoEmBase64, elevarEGravar, interpretarElevacao, scriptDeFora, scriptElevado } from './elevacao'
import { MODELO_DE_TRAVA } from './trava'

const saida = (texto: string, extra: Partial<SaidaDoComando> = {}): SaidaDoComando => ({ codigo: 0, saida: texto, erro: '', estourou: false, ...extra })

describe('o script elevado (M8, Decisão 136)', () => {
  const script = scriptElevado(MODELO_DE_TRAVA.texto)

  it('não lê nada da pessoa: sem Z:, sem variável de ambiente, sem perfil, sem arquivo de fora', () => {
    expect(script).not.toMatch(/Z:/i)
    // A única variável de ambiente é a que ele mesmo fixa: os módulos só do System32, antes do primeiro cmdlet.
    const modulos = "$env:PSModulePath = $PSHOME + '\\Modules'"
    expect(script.split('\n').filter((l) => /\$env:/i.test(l))).toEqual([modulos])
    expect(script.indexOf(modulos)).toBeLessThan(script.indexOf('Split-Path'))
    expect(script).not.toMatch(/USERPROFILE|APPDATA|LOCALAPPDATA|HOMEPATH/i)
    // Nenhuma leitura de arquivo: o conteúdo vem do literal em base64.
    expect(script).not.toMatch(/Get-Content|ReadAll|Import-|\. \$|-File\b|Invoke-Expression|\biex\b/i)
  })

  it('o base64 embutido decodifica para o texto do modelo, sem BOM', () => {
    const b64 = /FromBase64String\('([A-Za-z0-9+/=]+)'\)/.exec(script)?.[1] ?? ''
    const bytes = Buffer.from(b64, 'base64')
    expect(bytes.toString('utf8')).toBe(MODELO_DE_TRAVA.texto)
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf])
  })

  it('AT-U2-8: nunca toca em managed-settings.json; só grava o destino (por um .gravando ao lado)', () => {
    expect(script).not.toContain('managed-settings.json')
    expect(script).toContain(`$arquivo = 'C:\\Program Files\\ClaudeCode\\managed-settings.d\\houdini.json'`)
    expect(script).toContain("$temp = $arquivo + '.gravando'")
    expect(script.match(/WriteAllBytes\(/g)).toHaveLength(1)
    expect(script).toContain('[IO.File]::WriteAllBytes($temp, $bytes)')
    expect(script).toContain('Move-Item -LiteralPath $temp -Destination $arquivo -Force')
    // O que ele apaga: o .gravando e as pastas que ele mesmo criou, só vazias (Directory.Delete sem recursão).
    expect([...script.matchAll(/Remove-Item -LiteralPath (\$\w+)/g)].map((m) => m[1])).toEqual(['$temp'])
    expect([...script.matchAll(/\[IO\.Directory\]::Delete\(([^)]*)\)/g)].map((m) => m[1])).toEqual(['$c'])
    expect(script).toContain('foreach ($c in $criadas)')
    expect(script).toContain('$criadas = @($p) + $criadas')
    expect(script).not.toMatch(/-Recurse/i)
    expect(script).not.toMatch(/\bSet-Acl\b|\bicacls\b|\btakeown\b/i)
  })

  it('a ordem: valida o JSON, cria as pastas, confere a ACL e só depois grava (nada gravado em 2 e 3)', () => {
    const pos = (trecho: string) => {
      const i = script.indexOf(trecho)
      expect(i, trecho).toBeGreaterThanOrEqual(0)
      return i
    }
    expect(pos('ConvertFrom-Json')).toBeLessThan(pos('New-Item'))
    expect(pos('New-Item')).toBeLessThan(pos('Get-Acl'))
    expect(pos('Get-Acl')).toBeLessThan(pos(`exit ${CODIGO_ACL}`))
    expect(pos(`exit ${CODIGO_ACL}`)).toBeLessThan(pos('WriteAllBytes'))
    expect(pos('WriteAllBytes')).toBeLessThan(pos(`exit ${CODIGO_GRAVOU}`))
    // Os dois caminhos sem gravação desfazem antes de sair: a ACL (3) e qualquer exceção (2).
    expect(pos('} catch {\n  Desfazer\n')).toBeLessThan(pos(`exit ${CODIGO_ERRO}`))
    expect(script).toContain(`    Desfazer\n    exit ${CODIGO_ACL}`)
    expect(script).toContain("$ErrorActionPreference = 'Stop'")
  })

  it('confere a ACL por SID (Todos, Usuários autenticados, Usuários, Interativo), não pelo nome em português', () => {
    expect(script).toContain("@('S-1-1-0', 'S-1-5-11', 'S-1-5-32-545', 'S-1-5-4')")
    expect(script).toContain('[Security.Principal.SecurityIdentifier]')
    expect(script).not.toMatch(/Usu[aá]rios|Users|BUILTIN/)
  })

  it('aspas simples no destino são dobradas', () => {
    expect(scriptElevado('{}', "C:\\x'y\\houdini.json")).toContain("$arquivo = 'C:\\x''y\\houdini.json'")
  })

  it('o -EncodedCommand é o script em UTF-16LE e cabe na linha de comando do Windows', () => {
    const b64 = elevadoEmBase64(MODELO_DE_TRAVA.texto)
    expect(Buffer.from(b64, 'base64').toString('utf16le')).toBe(script)
    // 32 767 caracteres na linha inteira; o resto da linha (caminho e opções) cabe com folga no que sobra.
    expect(b64.length).toBeLessThan(30_000)
    expect(elevadoEmBase64('{}', CAMINHO_DA_TRAVA)).toBe(Buffer.from(scriptElevado('{}'), 'utf16le').toString('base64'))
  })
})

describe('o script de fora (sem elevação)', () => {
  const fora = scriptDeFora('QUJD')

  it('pede o UAC ao PowerShell do System32 com o script pela linha e escreve a marca', () => {
    expect(fora.split('\r\n')[0]).toBe("$env:PSModulePath = $PSHOME + '\\Modules'")
    expect(fora).toContain("Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'")
    expect(fora).toContain('Start-Process -FilePath $ps -Verb RunAs -Wait -PassThru -WindowStyle Hidden')
    expect(fora).toContain("'-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','QUJD'")
    expect(fora).toContain(`Write-Output "${MARCA} codigo=[$($p.ExitCode)]"`)
    expect(fora).toContain(`Write-Output "${MARCA} cancelada $($_.Exception.Message)"`)
    expect(fora).not.toMatch(/-File\b|Out-File|Set-Content|\$env:(TEMP|TMP|USERPROFILE|APPDATA)/i)
  })

  it('cada linha é um comando completo e o texto termina com linha em branco (-Command - lê linha a linha)', () => {
    expect(fora.endsWith('\r\n\r\n')).toBe(true)
    for (const linha of fora.split('\r\n')) expect(linha.trimEnd()).not.toMatch(/[{(]$/)
  })
})

describe('o fim da elevação (P-U4)', () => {
  it('cancelada, gravou, falhou com motivo, sem código', () => {
    expect(interpretarElevacao(saida(`${MARCA} cancelada A operação foi cancelada pelo usuário.`))).toEqual({ tipo: 'cancelada' })
    expect(interpretarElevacao(saida(`algo antes\r\n${MARCA} codigo=[0]\r\n`))).toEqual({ tipo: 'gravou' })
    const dois = interpretarElevacao(saida(`${MARCA} codigo=[2]`))
    expect(dois).toMatchObject({ tipo: 'falhou', codigo: 2 })
    expect(dois.tipo === 'falhou' && dois.motivo).toBe('O script falhou e nada foi gravado (código 2).')
    const tres = interpretarElevacao(saida(`${MARCA} codigo=[3]`))
    expect(tres.tipo === 'falhou' && tres.motivo).toMatch(/não está protegida como esperado.*nada foi gravado/)
    expect(interpretarElevacao(saida(`${MARCA} codigo=[]`))).toEqual({ tipo: 'sem-codigo' })
    expect(interpretarElevacao(saida(''))).toEqual({ tipo: 'sem-codigo' })
    expect(interpretarElevacao(saida(`${MARCA} codigo=[0]`, { estourou: true }))).toEqual({ tipo: 'sem-codigo' })
  })

  it('elevarEGravar manda o script de fora com o elevado do texto e espera até 5 minutos', async () => {
    const pedidos: { script: string; tempo: number }[] = []
    const fim = await elevarEGravar(MODELO_DE_TRAVA.texto, async (script, tempo) => {
      pedidos.push({ script, tempo })
      return saida(`${MARCA} codigo=[0]`)
    })
    expect(fim).toEqual({ tipo: 'gravou' })
    expect(pedidos).toHaveLength(1)
    expect(pedidos[0].tempo).toBe(ESPERA_DA_ELEVACAO_MS)
    expect(pedidos[0].script).toBe(scriptDeFora(elevadoEmBase64(MODELO_DE_TRAVA.texto)))
  })
})
