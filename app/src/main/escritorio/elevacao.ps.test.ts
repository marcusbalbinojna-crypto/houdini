// O script elevado de verdade, rodado SEM elevação contra pastas temporárias (Padrão 5): confere os códigos 0, 2 e 3
// chegando a quem chamou e o que fica no disco em cada um. Cada caso monta `<base>\ClaudeCode\managed-settings.d`, com
// `<base>` no papel de C:\Program Files; a ACL de cada pasta é montada com o icacls, na própria pasta temporária (sem
// administrador). Nada roda em C:\Program Files nem pede o UAC. Só no Windows.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { powershellDoWindows } from '../ferramentas/comandos'
import { CODIGO_ACL, CODIGO_ERRO, CODIGO_GRAVOU, MARCA, PODEM_GRAVAR, elevadoEmBase64, interpretarElevacao, rodarPowershell, scriptDeFora } from './elevacao'
import { MODELO_DE_TRAVA } from './trava'

const noWindows = process.platform === 'win32'
const ps = powershellDoWindows()
/** Os do Windows pelo caminho inteiro: no PATH do teste pode haver outro `whoami` (o do Git, por exemplo). */
const system32 = join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const USUARIOS = 'S-1-5-32-545'
const pastas: string[] = []

function pastaNova(): string {
  const p = mkdtempSync(join(tmpdir(), 'houdini-elevacao-'))
  pastas.push(p)
  return p
}

const icacls = (...argumentos: string[]): void => {
  execFileSync(join(system32, 'icacls.exe'), argumentos, { stdio: 'ignore' })
}

let sid: string | null = null
/** A conta que roda o teste, para manter controle total da pasta depois de cortar a herança. */
function meuSid(): string {
  if (sid) return sid
  const linha = execFileSync(join(system32, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' })
  sid = /"(S-1-[\d-]+)"/.exec(linha)?.[1] ?? null
  if (!sid) throw new Error(`whoami sem SID: ${linha}`)
  return sid
}

/** Rodando com nível alto (elevado), as pastas novas nascem com o dono Administradores: o caso do dono não se monta. */
const elevado = noWindows && execFileSync(join(system32, 'whoami.exe'), ['/groups', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).includes('S-1-16-12288')

/** Sem herança: a conta do teste com controle total e Usuários com `direitoDosUsuarios`. */
function aclDaPasta(pasta: string, direitoDosUsuarios: string): void {
  icacls(pasta, '/inheritance:r', '/grant:r', `*${meuSid()}:(OI)(CI)F`, '/grant:r', `*${USUARIOS}:${direitoDosUsuarios}`)
}

/** `<base>` como C:\Program Files: Usuários leem e executam, e a herança para os filhos é só de leitura. */
function baseProtegida(): string {
  const base = pastaNova()
  aclDaPasta(base, '(OI)(CI)RX')
  return base
}

const claudeCode = (base: string) => join(base, 'ClaudeCode')
const dropIns = (base: string) => join(base, 'ClaudeCode', 'managed-settings.d')
const destinoEm = (base: string) => join(dropIns(base), 'houdini.json')

/**
 * Sem elevação, a conta do teste é a dona das pastas temporárias e tem controle total: só aqui ela entra na lista de
 * quem pode gravar. O script de verdade usa o padrão, `PODEM_GRAVAR`.
 */
const comigo = (): string[] => [...PODEM_GRAVAR, meuSid()]

/** O script elevado, sem elevação, como o UAC o rodaria: `-EncodedCommand`. Devolve o código de saída. */
function rodarElevado(texto: string, destino: string, podemGravar: readonly string[] = comigo()): number | null {
  const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', elevadoEmBase64(texto, destino, podemGravar)], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000
  })
  return r.status
}

afterAll(() => {
  for (const p of pastas) {
    // Devolve a herança (a conta do teste volta a ter controle total) antes de apagar; quem é dono pode.
    try {
      icacls(p, '/reset', '/T', '/C', '/Q')
    } catch {
      // segue para o rmSync
    }
    rmSync(p, { recursive: true, force: true })
  }
})

describe.skipIf(!noWindows)('script elevado rodado de verdade, sem elevação', () => {
  it('JSON inválido: sai com 2 e não cria nem grava nada (AT-U2-12)', () => {
    const base = baseProtegida()
    expect(rodarElevado('{ "permissions": ', destinoEm(base))).toBe(CODIGO_ERRO)
    expect(readdirSync(base)).toEqual([])
  }, 60_000)

  it('pasta protegida como em C:\\Program Files: sai com 0, grava os bytes sem BOM e não toca no managed-settings.json (AT-U2-8)', () => {
    const base = baseProtegida()
    mkdirSync(dropIns(base), { recursive: true })
    const vizinho = join(claudeCode(base), 'managed-settings.json')
    writeFileSync(vizinho, '{"x":1}')
    const antes = statSync(vizinho).mtimeMs
    const destino = destinoEm(base)
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destino)).toBe(CODIGO_GRAVOU)
    const gravado = readFileSync(destino)
    expect(gravado.toString('utf8')).toBe(MODELO_DE_TRAVA.texto)
    expect([...gravado.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf])
    expect(readdirSync(dropIns(base))).toEqual(['houdini.json'])
    expect(readFileSync(vizinho, 'utf8')).toBe('{"x":1}')
    expect(statSync(vizinho).mtimeMs).toBe(antes)
    // De novo, por cima de um arquivo antigo: troca o conteúdo inteiro e não deixa o .gravando.
    writeFileSync(destino, '{"antigo":true,"com":"mais texto do que o modelo novo teria se fosse menor"}')
    expect(rodarElevado('{"permissions":{}}\n', destino)).toBe(CODIGO_GRAVOU)
    expect(readFileSync(destino, 'utf8')).toBe('{"permissions":{}}\n')
    expect(readdirSync(dropIns(base))).toEqual(['houdini.json'])
  }, 60_000)

  it('cria as duas pastas que faltam (ClaudeCode e managed-settings.d) e só elas', () => {
    const base = baseProtegida()
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_GRAVOU)
    expect(readFileSync(destinoEm(base), 'utf8')).toBe(MODELO_DE_TRAVA.texto)
    // Sem a pasta de cima delas (o C:\Program Files), não cria a cadeia: sai com 2.
    const solta = join(pastaNova(), 'nao-existe', 'ClaudeCode', 'managed-settings.d', 'houdini.json')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, solta)).toBe(CODIGO_ERRO)
    expect(existsSync(join(solta, '..', '..', '..'))).toBe(false)
  }, 60_000)

  it('pasta criada que Usuários não conseguem ler: sai com 3, sem gravar, e apaga a pasta que criou', () => {
    const base = pastaNova()
    // Usuários leem a base, mas a herança aos filhos é só da conta do teste: a ClaudeCode nova nasce sem leitura.
    aclDaPasta(base, 'RX')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_ACL)
    expect(readdirSync(base)).toEqual([])
  }, 60_000)

  it('M8: a pasta de cima (ClaudeCode) deixa Usuários gravar e a de baixo está certa: sai com 3, sem gravar', () => {
    const base = baseProtegida()
    mkdirSync(claudeCode(base))
    icacls(claudeCode(base), '/grant', `*${USUARIOS}:(OI)(CI)M`)
    mkdirSync(dropIns(base))
    // A de baixo, sozinha, passaria: sem herança da de cima, só leitura para Usuários.
    aclDaPasta(dropIns(base), '(OI)(CI)RX')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_ACL)
    expect(readdirSync(dropIns(base))).toEqual([])
    // A que já existia fica.
    expect(existsSync(claudeCode(base))).toBe(true)
  }, 60_000)

  it('lista do que pode: outro grupo (Convidados) com gravação na pasta de baixo recusa com 3', () => {
    const base = baseProtegida()
    mkdirSync(dropIns(base), { recursive: true })
    icacls(dropIns(base), '/grant', '*S-1-5-32-546:(OI)(CI)W')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_ACL)
    expect(readdirSync(dropIns(base))).toEqual([])
  }, 60_000)

  it('CRIADOR PROPRIETÁRIO em regra só de herança (como em C:\\Program Files) passa', () => {
    // Regra efetiva de CRIADOR PROPRIETÁRIO não se monta: o Windows a troca, ao gravar, por uma regra do dono atual,
    // que a lista já confere. O script recusa a efetiva mesmo assim, se aparecer.
    const base = baseProtegida()
    mkdirSync(dropIns(base), { recursive: true })
    icacls(dropIns(base), '/grant', '*S-1-3-0:(OI)(CI)(IO)F')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_GRAVOU)
  }, 60_000)

  it.skipIf(elevado)('M8: dono fora da lista (a conta que criou a pasta) recusa com 3, mesmo com a ACL certa', () => {
    const base = pastaNova()
    mkdirSync(dropIns(base), { recursive: true })
    // As duas pastas são da conta do teste; a ACL fica como a de C:\Program Files, sem a conta do teste.
    icacls(base, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '/grant:r', '*S-1-5-32-544:(OI)(CI)F', '/grant:r', `*${USUARIOS}:(OI)(CI)RX`)
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base), PODEM_GRAVAR)).toBe(CODIGO_ACL)
    // Com a conta do teste na lista, passa das duas conferências e só falha ao gravar (sem direito): o 3 era o dono.
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base), comigo())).toBe(CODIGO_ERRO)
    expect(readdirSync(dropIns(base))).toEqual([])
  }, 60_000)

  it('junção na pasta de cima: sai com 3 e não cria nada no alvo', () => {
    const base = baseProtegida()
    // O alvo estaria protegido: a junção é o único motivo da recusa.
    const alvo = baseProtegida()
    symlinkSync(alvo, claudeCode(base), 'junction')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_ACL)
    expect(readdirSync(alvo)).toEqual([])
    expect(existsSync(claudeCode(base))).toBe(true)
  }, 60_000)

  it('junção na pasta de baixo (managed-settings.d): sai com 3 e não grava no alvo', () => {
    const base = baseProtegida()
    mkdirSync(claudeCode(base))
    const alvo = baseProtegida()
    symlinkSync(alvo, dropIns(base), 'junction')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_ACL)
    expect(readdirSync(alvo)).toEqual([])
  }, 60_000)

  it('houdini.json que é uma junção (ou pasta): sai com 3 e não grava no alvo', () => {
    const base = baseProtegida()
    mkdirSync(dropIns(base), { recursive: true })
    const alvo = baseProtegida()
    symlinkSync(alvo, destinoEm(base), 'junction')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_ACL)
    expect(readdirSync(alvo)).toEqual([])
    expect(readdirSync(dropIns(base))).toEqual(['houdini.json'])
  }, 60_000)

  it('falha ao gravar depois de criar as pastas: sai com 2 e apaga as pastas que criou (nada fica)', () => {
    const base = baseProtegida()
    // A conta do teste não cria arquivo nas subpastas (só herança): o WriteAllBytes lança depois das pastas criadas.
    icacls(base, '/deny', `*${meuSid()}:(CI)(IO)(WD)`)
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destinoEm(base))).toBe(CODIGO_ERRO)
    expect(readdirSync(base)).toEqual([])
  }, 60_000)

  it('aspas tipográficas e apóstrofo no caminho: o literal não fecha antes e grava no lugar certo', () => {
    const base = baseProtegida()
    const nome = "D\u2019\u00c1vila \u2018x\u2019 'y' \u201Az\u201B"
    mkdirSync(join(base, nome))
    const destino = join(base, nome, 'ClaudeCode', 'managed-settings.d', 'houdini.json')
    expect(rodarElevado(MODELO_DE_TRAVA.texto, destino)).toBe(CODIGO_GRAVOU)
    expect(readFileSync(destino, 'utf8')).toBe(MODELO_DE_TRAVA.texto)
    expect(readdirSync(base)).toEqual([nome])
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
