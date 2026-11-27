// Diário do serviço (S4): uma linha JSON por evento em `<dados>\servico\servico.log`, com volta aos 5 MB (o anterior
// fica em `servico.log.1`). Subida, conexões, aberturas, saídas e encerramento; nunca conteúdo de tela, linha de
// comando, ficha nem token. O app lê o fim dele para explicar por que o serviço não subiu.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

export const LIMITE_DO_DIARIO = 5 * 1024 * 1024

export function criarDiario(arquivo: string, agora: () => number = Date.now, limite = LIMITE_DO_DIARIO) {
  let tamanho = -1
  return (evento: string, dados: Record<string, unknown> = {}): void => {
    try {
      if (tamanho < 0) {
        mkdirSync(dirname(arquivo), { recursive: true })
        tamanho = existsSync(arquivo) ? statSync(arquivo).size : 0
      }
      const linha = `${JSON.stringify({ em: new Date(agora()).toISOString(), evento, ...dados })}\n`
      if (tamanho + linha.length > limite) {
        rmSync(`${arquivo}.1`, { force: true })
        renameSync(arquivo, `${arquivo}.1`)
        tamanho = 0
      }
      appendFileSync(arquivo, linha, 'utf8')
      tamanho += Buffer.byteLength(linha)
    } catch {
      // sem diário o serviço segue: ele não pode cair por causa do disco
      tamanho = -1
    }
  }
}

export type Diario = ReturnType<typeof criarDiario>

/** As últimas linhas do diário, para o motivo de "o serviço não subiu". Vazio sem arquivo. */
export function fimDoDiario(arquivo: string, linhas = 8): string {
  try {
    return readFileSync(arquivo, 'utf8').split(/\r?\n/).filter(Boolean).slice(-linhas).join('\n')
  } catch {
    return ''
  }
}
