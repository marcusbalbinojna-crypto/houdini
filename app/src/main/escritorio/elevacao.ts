// A elevação do "Preparar este PC" (M8, Decisões 136 e 137). Um PowerShell sem elevação, com o texto pelo stdin, pede
// o UAC para um segundo PowerShell, que recebe o script inteiro pela linha (`-EncodedCommand`), com o JSON embutido:
// o processo elevado não lê nada do disco que a pessoa possa trocar, nem do Z:, nem do perfil dela.
// U0: T2, casos (a) a (d) (R4, P-U4) em `interpretarElevacao` e nos CODIGO_*; P-U5 em AJUSTAR_ACL.
import { spawn } from 'node:child_process'
import { CAMINHO_DA_TRAVA } from '@shared/escritorio'
import type { SaidaDoComando } from '../comandoCurto'

export const CODIGO_GRAVOU = 0
/** JSON inválido ou qualquer exceção; nada gravado. */
export const CODIGO_ERRO = 2
/** A pasta deixa Usuários gravar, ou não deixa ler; nada gravado. */
export const CODIGO_ACL = 3
/** Decisão 137: só confere. Se o T2 mostrar herança errada em `C:\Program Files`, o ajuste entra atrás desta constante. */
export const AJUSTAR_ACL = false
export const MARCA = 'HOUDINI-ELEVACAO'
export const ESPERA_DA_ELEVACAO_MS = 5 * 60_000

/** Todos, Usuários autenticados, Usuários e Interativo: nenhum pode gravar na pasta da trava. */
const SIDS_COMUNS = ['S-1-1-0', 'S-1-5-11', 'S-1-5-32-545', 'S-1-5-4']
const USUARIOS = 'S-1-5-32-545'
/** Literal de PowerShell entre aspas simples. */
const aspas = (s: string) => `'${s.replace(/'/g, "''")}'`

/**
 * O processo elevado inteiro. Literais: o conteúdo em base64 (UTF-8) e o destino; nada é lido do disco além da ACL
 * da pasta de destino e dos módulos do Windows em `$PSHOME` (Decisão 136). A ordem garante "nada gravado" em todo
 * código diferente de 0: valida o JSON, cria só as pastas que faltam, confere a ACL (fora do esperado: desfaz e sai
 * com 3) e só então grava, primeiro num arquivo ao lado (`.gravando`, que o Claude Code ignora: ele lê só `*.json`) e
 * depois troca pelo definitivo, para nunca deixar um `houdini.json` pela metade (JSON inválido impede o Claude Code de
 * abrir). Qualquer exceção desfaz e sai com 2. Desfazer é apagar o `.gravando` e as pastas que o script criou, só se
 * vazias. Nunca toca em `managed-settings.json`, não instala nada e não usa o Z:.
 */
export function scriptElevado(texto: string, destino: string = CAMINHO_DA_TRAVA): string {
  const b64 = Buffer.from(texto, 'utf8').toString('base64')
  return `$ErrorActionPreference = 'Stop'
# Módulos só da pasta do próprio PowerShell (System32), antes de qualquer cmdlet: nada da pasta Documentos de quem
# confirmou o UAC, onde um programa sem administrador poderia pôr um módulo com o nome de um do Windows.
$env:PSModulePath = $PSHOME + '\\Modules'
$arquivo = ${aspas(destino)}
$pasta = Split-Path -Parent $arquivo
$temp = $arquivo + '.gravando'
$criadas = @()
# Gravação: WriteData, AppendData, Delete, DeleteSubdirectoriesAndFiles, ChangePermissions, TakeOwnership, mais
# GENERIC_WRITE (0x40000000) e GENERIC_ALL (0x10000000) das regras só de herança, que passariam ao houdini.json.
$escrita = [int]([Security.AccessControl.FileSystemRights]'WriteData, AppendData, Delete, DeleteSubdirectoriesAndFiles, ChangePermissions, TakeOwnership') -bor 0x40000000 -bor 0x10000000
# Leitura: ReadData, ou GENERIC_READ (o bit mais alto) de uma regra só de herança.
$leitura = [int][Security.AccessControl.FileSystemRights]::ReadData -bor [int]::MinValue
$comuns = @(${SIDS_COMUNS.map(aspas).join(', ')})
function Desfazer {
  if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
  # Directory.Delete não apaga pasta com conteúdo: só some o que este script criou e deixou vazio.
  foreach ($c in $criadas) { try { [IO.Directory]::Delete($c) } catch {} }
}
try {
  $bytes = [Convert]::FromBase64String('${b64}')
  $null = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
  $faltam = @()
  $p = $pasta
  while (-not (Test-Path -LiteralPath $p)) { $faltam = @($p) + $faltam; $p = Split-Path -Parent $p }
  foreach ($p in $faltam) { New-Item -ItemType Directory -Path $p | Out-Null; $criadas = @($p) + $criadas }
  $grava = $false
  $usuariosLeem = $false
  foreach ($r in (Get-Acl -LiteralPath $pasta).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    if ($r.AccessControlType -ne 'Allow') { continue }
    $sid = $r.IdentityReference.Value
    if ($comuns -notcontains $sid) { continue }
    $direitos = [int]$r.FileSystemRights
    if (($direitos -band $escrita) -ne 0) { $grava = $true }
    if ($sid -eq ${aspas(USUARIOS)} -and ($direitos -band $leitura) -ne 0) { $usuariosLeem = $true }
  }
  if ($grava -or -not $usuariosLeem) {
    Desfazer
    exit ${CODIGO_ACL}
  }
  [IO.File]::WriteAllBytes($temp, $bytes)
  Move-Item -LiteralPath $temp -Destination $arquivo -Force
  exit ${CODIGO_GRAVOU}
} catch {
  Desfazer
  exit ${CODIGO_ERRO}
}
`
}

/**
 * O PowerShell sem elevação, lido do stdin: pede o UAC e escreve a marca com o código. Cada linha é um comando
 * completo e o texto termina com uma linha em branco: com `-Command -`, um bloco de várias linhas só roda depois de
 * uma linha em branco (conferido no PowerShell 5.1).
 */
export function scriptDeFora(elevadoEmBase64: string): string {
  return [
    `$env:PSModulePath = $PSHOME + '\\Modules'`,
    `$ps = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'`,
    `try { $p = Start-Process -FilePath $ps -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${elevadoEmBase64}'; Write-Output "${MARCA} codigo=[$($p.ExitCode)]" } catch { Write-Output "${MARCA} cancelada $($_.Exception.Message)" }`,
    '',
    ''
  ].join('\r\n')
}

/** O script elevado pronto para o `-EncodedCommand`: base64 de UTF-16LE. */
export const elevadoEmBase64 = (texto: string, destino: string = CAMINHO_DA_TRAVA): string => Buffer.from(scriptElevado(texto, destino), 'utf16le').toString('base64')

export type FimDaElevacao = { tipo: 'gravou' } | { tipo: 'cancelada' } | { tipo: 'falhou'; codigo: number; motivo: string } | { tipo: 'sem-codigo' }

/**
 * U0: T2 (P-U4). Cancelar o UAC é uma exceção do `Start-Process` (linha `cancelada`); o código do script vem em
 * `$p.ExitCode`. Sem código (`[]`), sem a marca ou tempo estourado: `sem-codigo`, e a conferência do arquivo decide.
 */
export function interpretarElevacao(saida: SaidaDoComando): FimDaElevacao {
  if (saida.estourou) return { tipo: 'sem-codigo' }
  if (saida.saida.includes(`${MARCA} cancelada`)) return { tipo: 'cancelada' }
  const m = new RegExp(`${MARCA} codigo=\\[(\\d*)\\]`).exec(saida.saida)
  if (!m || m[1] === '') return { tipo: 'sem-codigo' }
  const codigo = Number(m[1])
  if (codigo === CODIGO_GRAVOU) return { tipo: 'gravou' }
  const motivo =
    codigo === CODIGO_ACL
      ? 'A pasta C:\\Program Files\\ClaudeCode não está protegida como esperado (Usuários conseguiriam gravar nela, ou não conseguem ler): nada foi gravado.'
      : `O script falhou e nada foi gravado (código ${codigo}).`
  return { tipo: 'falhou', codigo, motivo }
}

/** `powershell.exe -NoProfile -NonInteractive -Command -` com `script` no stdin. */
export type RodarPowershell = (script: string, tempoMs: number) => Promise<SaidaDoComando>

/** O `RodarPowershell` de verdade. `powershell`: o caminho inteiro (`powershellDoWindows()`), sem depender do PATH. */
export function rodarPowershell(powershell: string): RodarPowershell {
  return (script, tempoMs) =>
    new Promise((resolve) => {
      let saida = ''
      let erro = ''
      let estourou = false
      let fim = false
      const terminar = (codigo: number | null) => {
        if (fim) return
        fim = true
        clearTimeout(relogio)
        resolve({ codigo, saida, erro, estourou })
      }
      let filho: ReturnType<typeof spawn>
      try {
        filho = spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      } catch (e) {
        resolve({ codigo: null, saida: '', erro: (e as Error).message, estourou: false })
        return
      }
      const relogio = setTimeout(() => {
        estourou = true
        filho.kill()
        terminar(null)
      }, tempoMs)
      filho.stdout?.setEncoding('utf8')
      filho.stderr?.setEncoding('utf8')
      filho.stdout?.on('data', (pedaco: string) => {
        if (saida.length < 64 * 1024) saida += pedaco
      })
      filho.stderr?.on('data', (pedaco: string) => {
        if (erro.length < 16 * 1024) erro += pedaco
      })
      filho.on('error', (e) => {
        erro += e.message
        terminar(null)
      })
      filho.on('close', (codigo) => terminar(codigo))
      filho.stdin?.on('error', () => undefined)
      filho.stdin?.end(script, 'utf8')
    })
}

/** M8: monta os dois scripts, pede o UAC e lê o fim. Quem chama confere o arquivo depois (M9). */
export async function elevarEGravar(texto: string, rodar: RodarPowershell): Promise<FimDaElevacao> {
  return interpretarElevacao(await rodar(scriptDeFora(elevadoEmBase64(texto)), ESPERA_DA_ELEVACAO_MS))
}
