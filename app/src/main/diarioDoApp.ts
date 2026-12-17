// Diário em disco do main (mapa do congelamento, seção 5 A e seção 6): o log() do app ia só ao console, que o app
// instalado não tem, e o app não escutava a queda do processo de GPU nem da tela. Uma linha JSON por evento em
// `userData/diario-do-app.jsonl`: as mensagens do log(), o `child-process-gone` do app (com `type` e `reason`), o
// `render-process-gone` e o `unresponsive`/`responsive` da janela, e cada degrau do vigia de quadros. Com teto: passou
// do limite, o antigo vira `.1` (um só), como os outros diários.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

export const ARQUIVO_DO_DIARIO_DO_APP = 'diario-do-app.jsonl'
/** Passou disto: o antigo vira `.1`. No máximo ~2 MB no disco. */
export const LIMITE_DO_DIARIO_DO_APP = 1024 * 1024
/** Um texto maior que isto (uma pilha enorme, um erro com o estado dentro) é cortado: uma linha não enche o diário. */
export const TETO_DO_TEXTO = 4_000

export type DiarioDoApp = {
  /** Uma linha `{ em, tipo, ...dados }`. Disco cheio ou arquivo preso não seguram o app. */
  registrar(tipo: string, dados?: Record<string, unknown>): void
  /** Atalho do log() do main: `{ em, tipo: 'log', mensagem }`. */
  log(mensagem: string): void
}

const cortar = (valor: unknown): unknown => (typeof valor === 'string' && valor.length > TETO_DO_TEXTO ? `${valor.slice(0, TETO_DO_TEXTO)}…` : valor)

export function criarDiarioDoApp(arquivo: string, opcoes: { limite?: number; agora?: () => number } = {}): DiarioDoApp {
  const limite = opcoes.limite ?? LIMITE_DO_DIARIO_DO_APP
  const agora = opcoes.agora ?? Date.now
  function registrar(tipo: string, dados: Record<string, unknown> = {}): void {
    try {
      const linha: Record<string, unknown> = { em: new Date(agora()).toISOString(), tipo }
      for (const [chave, valor] of Object.entries(dados)) if (chave !== 'em' && chave !== 'tipo') linha[chave] = cortar(valor)
      mkdirSync(dirname(arquivo), { recursive: true })
      if (existsSync(arquivo) && statSync(arquivo).size > limite) renameSync(arquivo, `${arquivo}.1`)
      appendFileSync(arquivo, `${JSON.stringify(linha)}\n`)
    } catch {
      // O diário é ajuda para diagnosticar: nada aqui derruba o app.
    }
  }
  return { registrar, log: (mensagem) => registrar('log', { mensagem }) }
}
