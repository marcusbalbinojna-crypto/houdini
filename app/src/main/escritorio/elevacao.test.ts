import { describe, expect, it } from 'vitest'
import { CAMINHO_DA_TRAVA } from '@shared/escritorio'
import type { SaidaDoComando } from '../comandoCurto'
import { CODIGO_ACL, CODIGO_ERRO, CODIGO_GRAVOU, ESPERA_DA_ELEVACAO_MS, MARCA, PODEM_GRAVAR, aspas, elevadoEmBase64, elevarEGravar, interpretarElevacao, scriptDeFora, scriptElevado } from './elevacao'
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

  it('a ordem: valida o JSON; cria e confere a pasta de cima antes da de baixo; só depois grava (nada gravado em 2 e 3)', () => {
    // Só o corpo: as funções de cima (Desfazer, Protegida) são definições, não passos.
    const corpo = script.slice(script.indexOf('\ntry {'))
    const pos = (trecho: string) => {
      const i = corpo.indexOf(trecho)
      expect(i, trecho).toBeGreaterThanOrEqual(0)
      return i
    }
    expect(pos('ConvertFrom-Json')).toBeLessThan(pos('foreach ($p in @($cima, $pasta))'))
    // Em cada pasta: cria se falta e confere antes de passar à seguinte (nada é criado dentro de pasta não conferida).
    expect(pos('foreach ($p in @($cima, $pasta))')).toBeLessThan(pos('New-Item -ItemType Directory -Path $p'))
    expect(pos('New-Item -ItemType Directory -Path $p')).toBeLessThan(pos('if (-not (Protegida $p))'))
    expect(pos('if (-not (Protegida $p))')).toBeLessThan(pos(`exit ${CODIGO_ACL}`))
    expect(pos(`exit ${CODIGO_ACL}`)).toBeLessThan(pos('WriteAllBytes'))
    expect(pos('WriteAllBytes')).toBeLessThan(pos(`exit ${CODIGO_GRAVOU}`))
    expect(corpo.match(/New-Item/g)).toHaveLength(1)
    // Só as duas pastas: a de cima delas precisa existir (o New-Item não cria a cadeia toda).
    expect(pos("Test-Path -LiteralPath (Split-Path -Parent $cima) -PathType Container")).toBeLessThan(pos('New-Item'))
    // Todo caminho sem gravação desfaz antes de sair: a ACL e o arquivo de destino estranho (3) e qualquer exceção (2).
    expect(pos('} catch {\n  Desfazer\n')).toBeLessThan(pos(`exit ${CODIGO_ERRO}`))
    expect(corpo.match(new RegExp(`exit ${CODIGO_ACL}`, 'g'))).toHaveLength(2)
    expect(corpo.match(new RegExp(`Desfazer\\n\\s+exit ${CODIGO_ACL}`, 'g'))).toHaveLength(2)
    expect(script).toContain("$ErrorActionPreference = 'Stop'")
  })

  it('M8: dono e quem grava só SISTEMA, Administradores e TrustedInstaller, por SID; Usuários leem', () => {
    expect(PODEM_GRAVAR).toEqual(['S-1-5-18', 'S-1-5-32-544', 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'])
    expect(script).toContain(`$podem = @(${PODEM_GRAVAR.map((s) => `'${s}'`).join(', ')})`)
    expect(script).toContain('if ($podem -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value) { return $false }')
    expect(script).toContain('$acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])')
    // Lista do que pode, não do que não pode: qualquer outro SID com gravação recusa.
    expect(script).toContain('if ($podem -contains $sid) { continue }')
    // CRIADOR PROPRIETÁRIO só em regra só de herança.
    expect(script).toContain("if ($sid -eq 'S-1-3-0' -and ([int]$r.PropagationFlags -band [int][Security.AccessControl.PropagationFlags]::InheritOnly) -ne 0) { continue }")
    expect(script).toContain("if ($sid -eq 'S-1-5-32-545' -and ($direitos -band $leitura) -ne 0) { $usuariosLeem = $true }")
    expect(script).not.toMatch(/Usu[aá]rios|Users|BUILTIN|Administra/)
  })

  it('recusa junção e outro ponto de nova análise nas duas pastas e no arquivo de destino', () => {
    expect(script).toContain('if (([int]$item.Attributes -band [int][IO.FileAttributes]::ReparsePoint) -ne 0) { return $false }')
    expect(script).toContain('if (-not $item.PSIsContainer) { return $false }')
    expect(script).toContain('if ($atual.PSIsContainer -or ([int]$atual.Attributes -band [int][IO.FileAttributes]::ReparsePoint) -ne 0) {')
  })

  it('aspas: o apóstrofo e as aspas tipográficas (U+2018 a U+201B) são dobrados no literal', () => {
    expect(aspas("x'y")).toBe("'x''y'")
    expect(aspas('a\u2018b\u2019c\u201Ad\u201Be')).toBe("'a\u2018\u2018b\u2019\u2019c\u201A\u201Ad\u201B\u201Be'")
    expect(aspas('sem nada')).toBe("'sem nada'")
    expect(scriptElevado('{}', "C:\\x'y\\houdini.json")).toContain("$arquivo = 'C:\\x''y\\houdini.json'")
    expect(scriptElevado('{}', 'C:\\D\u2019Ávila\\houdini.json')).toContain("$arquivo = 'C:\\D\u2019\u2019Ávila\\houdini.json'")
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
