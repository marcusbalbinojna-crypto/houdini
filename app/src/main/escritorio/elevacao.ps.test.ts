// O script elevado de verdade, rodado SEM elevação contra pastas temporárias (Padrão 5): confere os códigos 0, 2 e 3
// chegando a quem chamou e o que fica no disco em cada um. A ACL de cada pasta é montada com o icacls, na própria
// pasta temporária (sem administrador). Nada roda em C:\Program Files nem pede o UAC. Só no Windows.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { powershellDoWindows } from '../ferramentas/comandos'
import { CODIGO_ACL, CODIGO_ERRO, CODIGO_GRAVOU, MARCA, elevadoEmBase64, interpretarElevacao, rodarPowershell, scriptDeFora } from './elevacao'
import { MODELO_DE_TRAVA } from './trava'

const noWindows = process.platform === 'win32'
const ps = powershellDoWindows()
/** Os do Windows pelo caminho inteiro: no PATH do teste pode haver outro `whoami` (o do Git, por exemplo). */
const system32 = join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const pastas: string[] = []

function pastaNova(): string {
  const p = mkdtempSync(join(tmpdir(), 'houdini-elevacao-'))
  pastas.push(p)
  return p
}

/** A conta que roda o teste, para manter controle total da pasta depois de cortar a herança. */
function meuSid(): string {
  const linha = execFileSync(join(system32, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' })
  const sid = /"(S-1-[\d-]+)"/.exec(linha)?.[1]
  if (!sid) throw new Error(`whoami sem SID: ${linha}`)
  return sid
}

/** Sem herança: a conta do teste com controle total e Usuários (S-1-5-32-545) com `direitoDosUsuarios`. */
function aclDaPasta(pasta: string, direitoDosUsuarios: string): void {
  execFileSync(join(system32, 'icacls.exe'), [pasta, '/inheritance:r', '/grant:r', `*${meuSid()}:(OI)(CI)F`, '/grant:r', `*S-1-5-32-545:${direitoDosUsuarios}`], { stdio: 'ignore' })
}

/** O script elevado, sem elevação, como o UAC o rodaria: `-EncodedCommand`. Devolve o código de saída. */
function rodarElevado(texto: string, destino: string): number | null {
  const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', elevadoEmBase64(texto, destino)], { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
  return r.status
}

afterAll(() => {
  for (const p of pastas) rmSync(p, { recursive: true, force: true })
})

describe.skipIf(!noWindows)('script elevado rodado de verdade, sem elevação', () => {
  it('JSON inválido: sai com 2 e não cria nem grava nada (AT-U2-12)', () => {
    const base = pastaNova()
    aclDaPasta(base, '(OI)(CI)RX')
    const destino = join(base, 'managed-settings.d', 'houdini.json')
    expect(rodarElevado('{ "permissions": ', destino)).toBe(CODIGO_ERRO)
    expect(existsSync(join(base, 'managed-settings.d'))).toBe(false)
  }, 60_000)

  it('pasta que Usuários não conseguem ler: sai com 3, sem gravar, e apaga a pasta que criou', () => {
    const base = pastaNova()
    aclDaPasta(base, '(OI)(CI)(IO)(X)')
    const destino = join(base, 'managed-settings.d', 'houdini.json')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destino)).toBe(CODIGO_ACL)
    expect(existsSync(join(base, 'managed-settings.d'))).toBe(false)
  }, 60_000)

  it('falha ao gravar depois de criar as pastas: sai com 2 e apaga as pastas que criou (nada fica)', () => {
    const base = pastaNova()
    aclDaPasta(base, '(OI)(CI)RX')
    // A conta do teste não cria arquivo nas subpastas (só herança): o WriteAllBytes lança depois das pastas criadas.
    execFileSync(join(system32, 'icacls.exe'), [base, '/deny', `*${meuSid()}:(CI)(IO)(WD)`], { stdio: 'ignore' })
    const destino = join(base, 'ClaudeCode', 'managed-settings.d', 'houdini.json')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destino)).toBe(CODIGO_ERRO)
    expect(readdirSync(base)).toEqual([])
  }, 60_000)

  it('pasta que Usuários conseguem gravar: sai com 3, sem gravar, e não apaga a pasta que já existia', () => {
    const base = pastaNova()
    aclDaPasta(base, '(OI)(CI)M')
    const pasta = join(base, 'managed-settings.d')
    mkdirSync(pasta)
    const destino = join(pasta, 'houdini.json')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destino)).toBe(CODIGO_ACL)
    expect(existsSync(pasta)).toBe(true)
    expect(readdirSync(pasta)).toEqual([])
  }, 60_000)

  it('pasta protegida como em C:\\Program Files: sai com 0, grava os bytes sem BOM e não toca no managed-settings.json (AT-U2-8)', () => {
    const base = pastaNova()
    // Usuários leem e executam; a herança para os filhos é só de leitura (como em C:\Program Files).
    aclDaPasta(base, '(OI)(CI)RX')
    const pasta = join(base, 'managed-settings.d')
    mkdirSync(pasta)
    const vizinho = join(base, 'managed-settings.json')
    writeFileSync(vizinho, '{"x":1}')
    const antes = statSync(vizinho).mtimeMs
    const destino = join(pasta, 'houdini.json')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destino)).toBe(CODIGO_GRAVOU)
    const gravado = readFileSync(destino)
    expect(gravado.toString('utf8')).toBe(MODELO_DE_TRAVA.texto)
    expect([...gravado.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf])
    expect(readdirSync(pasta)).toEqual(['houdini.json'])
    expect(readFileSync(vizinho, 'utf8')).toBe('{"x":1}')
    expect(statSync(vizinho).mtimeMs).toBe(antes)
    // De novo, por cima de um arquivo antigo: troca o conteúdo inteiro e não deixa o .gravando.
    writeFileSync(destino, '{"antigo":true,"com":"mais texto do que o modelo novo teria se fosse menor"}')
    expect(rodarElevado('{"permissions":{}}\n', destino)).toBe(CODIGO_GRAVOU)
    expect(readFileSync(destino, 'utf8')).toBe('{"permissions":{}}\n')
    expect(readdirSync(pasta)).toEqual(['houdini.json'])
  }, 60_000)

  it('cria as duas pastas que faltam (ClaudeCode e managed-settings.d) quando a de cima está protegida', () => {
    const base = pastaNova()
    aclDaPasta(base, '(OI)(CI)RX')
    const destino = join(base, 'ClaudeCode', 'managed-settings.d', 'houdini.json')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destino)).toBe(CODIGO_GRAVOU)
    expect(readFileSync(destino, 'utf8')).toBe(MODELO_DE_TRAVA.texto)
  }, 60_000)
})

describe.skipIf(!noWindows)('o PowerShell pelo stdin (rodarPowershell), sem elevação', () => {
  it('roda um script de linhas completas, como o de fora, e devolve a saída', async () => {
    const r = await rodarPowershell(ps)(`$a = 2\r\ntry { Write-Output "${MARCA} codigo=[$a]" } catch { Write-Output "${MARCA} cancelada" }\r\n\r\n`, 30_000)
    expect(r.estourou).toBe(false)
    expect(interpretarElevacao(r)).toMatchObject({ tipo: 'falhou', codigo: 2 })
  }, 60_000)

  it('o script de fora não tem erro de sintaxe (só analisado pelo parser, sem rodar)', () => {
    // Num arquivo da pasta temporária do teste: a linha de comando não comporta o script inteiro duas vezes codificado.
    const arquivo = join(pastaNova(), 'fora.ps1')
    writeFileSync(arquivo, scriptDeFora(elevadoEmBase64(MODELO_DE_TRAVA.texto)), 'utf8')
    const conferir = `$erros = $null; $null = [System.Management.Automation.Language.Parser]::ParseFile('${arquivo.replace(/'/g, "''")}', [ref]$null, [ref]$erros); Write-Output "erros=$($erros.Count)"`
    const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(conferir, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
    expect(r.error).toBeUndefined()
    expect(r.stdout.trim()).toBe('erros=0')
  }, 60_000)

  it('tempo estourado encerra o PowerShell e marca estourou', async () => {
    const r = await rodarPowershell(ps)('Start-Sleep -Seconds 20\r\n\r\n', 1_500)
    expect(r.estourou).toBe(true)
    expect(interpretarElevacao(r)).toEqual({ tipo: 'sem-codigo' })
  }, 30_000)
})
