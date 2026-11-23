// O --settings que liga os ganchos do Claude Code ao canal do app (Decisão 14). Soma aos ganchos que o Marcus já
// tem (testado no passo 0: os do Orca e os do app rodaram juntos).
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

export function montarSettings(node: string, gancho: string): Record<string, unknown> {
  const comando = `"${barra(node)}" "${barra(gancho)}"`
  return {
    hooks: Object.fromEntries(
      GANCHOS_DO_APP.map(({ evento, comMatcher }) => [evento, [{ ...(comMatcher ? { matcher: '*' } : {}), hooks: [{ type: 'command', command: comando, timeout: 5 }] }]])
    )
  }
}

/** Grava o arquivo do --settings e devolve o caminho. */
export function gravarSettings(arquivo: string, node: string, gancho: string): string {
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(arquivo, `${JSON.stringify(montarSettings(node, gancho), null, 2)}\n`, 'utf8')
  return arquivo
}
