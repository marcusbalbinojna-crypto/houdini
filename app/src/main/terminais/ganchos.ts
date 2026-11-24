// O --settings que liga os ganchos do Claude Code ao canal do app (Decisão 14). Soma aos ganchos que o Marcus já
// tem (testado no passo 0: os do Orca e os do app rodaram juntos). Com o tracker de uso (Decisão 55), leva também a
// statusline do app, que vale só nas sessões abertas pelo app e vence a global (a do Orca) só nelas: nada é gravado
// fora da pasta de dados do app (M12).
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

/** Grava o arquivo do --settings e devolve o caminho. */
export function gravarSettings(arquivo: string, node: string, gancho: string, statusline?: string | null): string {
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(arquivo, `${JSON.stringify(montarSettings(node, gancho, statusline), null, 2)}\n`, 'utf8')
  return arquivo
}
