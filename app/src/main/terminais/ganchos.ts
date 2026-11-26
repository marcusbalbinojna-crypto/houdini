// O --settings que liga os ganchos do Claude Code ao canal do app (Decisão 14). Soma aos ganchos que o Marcus já
// tem (testado no passo 0: os do Orca e os do app rodaram juntos). Com o tracker de uso (Decisão 55), leva também a
// statusline do app, que vale só nas sessões abertas pelo app e vence a global (a do Orca) só nelas: nada é gravado
// fora da pasta de dados do app (M12). Os workers do Claude abrem com um segundo arquivo, que soma a leitura de
// segredos negada (U1 de AJUSTES_ORQUESTRACAO, Decisão 2); a trava de comandos fica no próprio gancho.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { GANCHOS_DO_APP } from '@shared/estadoPorGancho'

/** Caminhos com barra normal: o Claude Code roda o comando do gancho num shell que aceita os dois formatos. */
const barra = (caminho: string) => caminho.replace(/\\/g, '/')

export function localizarNode(): string | null {
  try {
    return execFileSync('where', ['node'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).find((l) => /node\.exe$/i.test(l.trim()))?.trim() ?? null
  } catch {
    return null
  }
}

export function montarSettings(node: string, gancho: string, statusline?: string | null): Record<string, unknown> {
  const comando = `"${barra(node)}" "${barra(gancho)}"`
  return {
    hooks: Object.fromEntries(
      GANCHOS_DO_APP.map(({ evento, comMatcher }) => [evento, [{ ...(comMatcher ? { matcher: '*' } : {}), hooks: [{ type: 'command', command: comando, timeout: 5 }] }]])
    ),
    // Sem refreshInterval: roda a cada resposta, no /compact e quando uma janela da cota chega ao reset (F4).
    ...(statusline ? { statusLine: { type: 'command', command: `"${barra(node)}" "${barra(statusline)}"`, padding: 0 } } : {})
  }
}

/**
 * Leitura negada só nos workers do Claude abertos pelo app (U1 de AJUSTES_ORQUESTRACAO: P6, premissa 5 e D-004). Só
 * `//` (raiz de qualquer disco; no Windows o caminho vira POSIX antes de casar) e `~/`, que não dependem da pasta do
 * arquivo: `/` simples ancoraria em `<userData>`. `//**` pega o `.env` do projeto quando o worker roda numa worktree em
 * `<projeto>/.claude/worktrees/`. A regra pega a ferramenta Read e os comandos que o Claude Code reconhece como leitura
 * (`cat`, `head`, `tail`, `sed`, `tee`, redirecionamento); não pega interpretador, `grep -r` nem PowerShell.
 */
export const SEGREDOS_DO_WORKER = [
  'Read(//**/.env)',
  'Read(//**/.env.*)',
  'Read(~/.ssh/**)',
  'Read(~/.codex/auth.json)',
  'Read(~/.claude/.credentials.json)',
  'Read(~/.claude/settings.json)',
  'Read(~/.claude/settings.backup.json)',
  'Read(//**/.claude/settings.local.json)'
] as const

/**
 * O --settings dos workers do Claude: os mesmos ganchos e statusline do comum, mais a leitura de segredos negada. Sem
 * node, só as permissões: os segredos não dependem do gancho (a trava de comandos, que mora no gancho, aí fica de fora).
 */
export function montarSettingsDoWorker(node: string | null, gancho: string, statusline?: string | null): Record<string, unknown> {
  return { ...(node ? montarSettings(node, gancho, statusline) : {}), permissions: { deny: [...SEGREDOS_DO_WORKER] } }
}

function gravarJson(arquivo: string, conteudo: Record<string, unknown>): string {
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(arquivo, `${JSON.stringify(conteudo, null, 2)}\n`, 'utf8')
  return arquivo
}

/** Grava o arquivo do --settings e devolve o caminho. */
export function gravarSettings(arquivo: string, node: string, gancho: string, statusline?: string | null): string {
  return gravarJson(arquivo, montarSettings(node, gancho, statusline))
}

/** Grava o arquivo do --settings dos workers e devolve o caminho. */
export function gravarSettingsDoWorker(arquivo: string, node: string | null, gancho: string, statusline?: string | null): string {
  return gravarJson(arquivo, montarSettingsDoWorker(node, gancho, statusline))
}
