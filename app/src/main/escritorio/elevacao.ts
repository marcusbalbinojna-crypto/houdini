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
/** Uma das duas pastas não está protegida (dono, quem grava, junção ou leitura); nada gravado. */
export const CODIGO_ACL = 3
/** Decisão 137: só confere. Se o T2 mostrar herança errada em `C:\Program Files`, o ajuste entra atrás desta constante. */
export const AJUSTAR_ACL = false
export const MARCA = 'HOUDINI-ELEVACAO'
export const ESPERA_DA_ELEVACAO_MS = 5 * 60_000

/**
 * M8: quem pode gravar nas duas pastas da trava (`ClaudeCode` e `managed-settings.d`) e ser dono delas: SISTEMA,
 * Administradores e TrustedInstaller. Qualquer outro SID com direito de gravação, em regra efetiva ou só de herança,
 * recusa. O dono precisa ser um destes: o dono muda as permissões sem precisar de direito nenhum.
 */
export const PODEM_GRAVAR: readonly string[] = ['S-1-5-18', 'S-1-5-32-544', 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464']
/** CRIADOR PROPRIETÁRIO: aceito só em regra só de herança (vale para quem cria dentro, que já precisa poder gravar ali). */
const CRIADOR_PROPRIETARIO = 'S-1-3-0'
const USUARIOS = 'S-1-5-32-545'

/**
 * Literal de PowerShell entre aspas simples. O PowerShell trata as aspas tipográficas (U+2018 a U+201B) como aspas
 * simples: dentro do literal, cada uma é dobrada como o apóstrofo, senão fecharia o texto ali.
 */
export const aspas = (s: string): string => `'${s.replace(/['‘’‚‛]/g, (c) => c + c)}'`

/**
 * O processo elevado inteiro. Literais: o conteúdo em base64 (UTF-8) e o destino; nada é lido do disco além dos
 * atributos e da ACL das duas pastas e dos módulos do Windows em `$PSHOME` (Decisão 136). A ordem garante "nada
 * gravado" em todo código diferente de 0: valida o JSON; depois, para a pasta de cima (`ClaudeCode`) e a de baixo
 * (`managed-settings.d`), nesta ordem, cria a que falta e confere que ela está protegida (diretório comum, sem junção
 * nem outro ponto de nova análise; dono e quem grava só em `podemGravar`; Usuários leem) antes de criar qualquer coisa
 * dentro dela (fora do esperado: desfaz e sai com 3); só então grava, primeiro num arquivo ao lado (`.gravando`, que o
 * Claude Code ignora: ele lê só `*.json`) e depois troca pelo definitivo, para nunca deixar um `houdini.json` pela
 * metade (JSON inválido impede o Claude Code de abrir). Qualquer exceção desfaz e sai com 2. Desfazer é apagar o
 * `.gravando` e as pastas que o script criou, só se vazias. Nunca toca em `managed-settings.json`, não instala nada e
 * não usa o Z:. `podemGravar` muda só nos testes (sem elevação, a conta do teste é a dona das pastas temporárias).
 */
export function scriptElevado(texto: string, destino: string = CAMINHO_DA_TRAVA, podemGravar: readonly string[] = PODEM_GRAVAR): string {
  const b64 = Buffer.from(texto, 'utf8').toString('base64')
  return `$ErrorActionPreference = 'Stop'
# Módulos só da pasta do próprio PowerShell (System32), antes de qualquer cmdlet: nada da pasta Documentos de quem
# confirmou o UAC, onde um programa sem administrador poderia pôr um módulo com o nome de um do Windows.
$env:PSModulePath = $PSHOME + '\\Modules'
$arquivo = ${aspas(destino)}
$pasta = Split-Path -Parent $arquivo
$cima = Split-Path -Parent $pasta
$temp = $arquivo + '.gravando'
$criadas = @()
# Gravação: WriteData, AppendData, Delete, DeleteSubdirectoriesAndFiles, ChangePermissions, TakeOwnership, mais
# GENERIC_WRITE (0x40000000) e GENERIC_ALL (0x10000000) das regras só de herança, que passariam ao houdini.json.
$escrita = [int]([Security.AccessControl.FileSystemRights]'WriteData, AppendData, Delete, DeleteSubdirectoriesAndFiles, ChangePermissions, TakeOwnership') -bor 0x40000000 -bor 0x10000000
# Leitura: ReadData, ou GENERIC_READ (o bit mais alto) de uma regra só de herança.
$leitura = [int][Security.AccessControl.FileSystemRights]::ReadData -bor [int]::MinValue
$podem = @(${podemGravar.map(aspas).join(', ')})
function Desfazer {
  if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
  # Directory.Delete não apaga pasta com conteúdo: só some o que este script criou e deixou vazio.
  foreach ($c in $criadas) { try { [IO.Directory]::Delete($c) } catch {} }
}
function Protegida($p) {
  $item = Get-Item -LiteralPath $p -Force
  if (-not $item.PSIsContainer) { return $false }
  # Junção, link simbólico ou outro ponto de nova análise: a gravação iria para outro lugar.
  if (([int]$item.Attributes -band [int][IO.FileAttributes]::ReparsePoint) -ne 0) { return $false }
  $acl = Get-Acl -LiteralPath $p
  if ($podem -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value) { return $false }
  $usuariosLeem = $false
  foreach ($r in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    if ($r.AccessControlType -ne 'Allow') { continue }
    $sid = $r.IdentityReference.Value
    $direitos = [int]$r.FileSystemRights
    if ($sid -eq ${aspas(USUARIOS)} -and ($direitos -band $leitura) -ne 0) { $usuariosLeem = $true }
    if (($direitos -band $escrita) -eq 0) { continue }
    if ($podem -contains $sid) { continue }
    if ($sid -eq ${aspas(CRIADOR_PROPRIETARIO)} -and ([int]$r.PropagationFlags -band [int][Security.AccessControl.PropagationFlags]::InheritOnly) -ne 0) { continue }
    return $false
  }
  return $usuariosLeem
}
try {
  $bytes = [Convert]::FromBase64String('${b64}')
  $null = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
  # Só as duas pastas da trava são criadas; a de cima delas (C:\\Program Files) precisa existir.
  if (-not (Test-Path -LiteralPath (Split-Path -Parent $cima) -PathType Container)) { throw 'sem a pasta de cima' }
  foreach ($p in @($cima, $pasta)) {
    if (-not (Test-Path -LiteralPath $p)) { New-Item -ItemType Directory -Path $p | Out-Null; $criadas = @($p) + $criadas }
    if (-not (Protegida $p)) {
      Desfazer
      exit ${CODIGO_ACL}
    }
  }
  if (Test-Path -LiteralPath $arquivo) {
    $atual = Get-Item -LiteralPath $arquivo -Force
    if ($atual.PSIsContainer -or ([int]$atual.Attributes -band [int][IO.FileAttributes]::ReparsePoint) -ne 0) {
      Desfazer
      exit ${CODIGO_ACL}
    }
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
export const elevadoEmBase64 = (texto: string, destino: string = CAMINHO_DA_TRAVA, podemGravar: readonly string[] = PODEM_GRAVAR): string =>
  Buffer.from(scriptElevado(texto, destino, podemGravar), 'utf16le').toString('base64')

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
      ? 'A pasta C:\\Program Files\\ClaudeCode ou a managed-settings.d não está protegida como esperado (dono, quem grava, junção ou leitura de Usuários): nada foi gravado.'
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
