// O --settings que liga os ganchos do Claude Code ao canal do app (Decisão 14). Soma aos ganchos que o Marcus já
// tem (testado no passo 0: os do Orca e os do app rodaram juntos). Com o tracker de uso (Decisão 55), leva também a
// statusline do app, que vale só nas sessões abertas pelo app e vence a global (a do Orca) só nelas: nada é gravado
// fora da pasta de dados do app (M12).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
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

/** Grava o arquivo do --settings e devolve o caminho. Só no modo "app": regravado a cada abertura. */
export function gravarSettings(arquivo: string, node: string, gancho: string, statusline?: string | null): string {
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(arquivo, `${JSON.stringify(montarSettings(node, gancho, statusline), null, 2)}\n`, 'utf8')
  return arquivo
}

/**
 * O --settings de um terminal do serviço (Decisão 97): na pasta da geração do serviço vivo, apontando para os scripts
 * dela, com o nome `ganchos-<8 hex do SHA-256 do conteúdo>.json`. Função pura: o caminho sai antes de o arquivo existir.
 */
export function settingsDaGeracao(pasta: string, node: string): { arquivo: string; conteudo: string } {
  const conteudo = `${JSON.stringify(montarSettings(node, join(pasta, 'scripts', 'gancho.cjs'), join(pasta, 'scripts', 'statusline.cjs')), null, 2)}\n`
  return { arquivo: join(pasta, `ganchos-${createHash('sha256').update(conteudo).digest('hex').slice(0, 8)}.json`), conteudo }
}

/**
 * Grava o --settings da geração se ele ainda não existe e devolve o caminho. Nunca regrava: o Claude Code lê o arquivo
 * só ao abrir a sessão (P6) e um agente vivo nunca vê o dele mudar. Um caminho de Node novo dá outro arquivo.
 */
export function gravarSettingsDaGeracao(pasta: string, node: string): string {
  const { arquivo, conteudo } = settingsDaGeracao(pasta, node)
  if (existsSync(arquivo)) return arquivo
  const temporario = `${arquivo}.${process.pid}.tmp`
  writeFileSync(temporario, conteudo, 'utf8')
  try {
    renameSync(temporario, arquivo)
  } catch (erro) {
    rmSync(temporario, { force: true })
    if (!existsSync(arquivo)) throw erro
  }
  return arquivo
}
