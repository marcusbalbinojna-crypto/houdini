// Diário em disco das esperas dos avisos guardados ao orquestrador (task envio-pelo-chat-nao-chega-ao-agente): o
// log() do app vai só ao console, que o app instalado não tem. Uma linha JSON por motivo novo de espera de um aviso
// (a recusa do digitarAviso ou a volta do laço que nem tentou), e uma quando ele sai depois de esperar. O motor só
// chama quando o motivo muda: a mesma recusa a cada ciclo não repete.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

export const ARQUIVO_DO_DIARIO_DOS_AVISOS = 'avisos-recusados.jsonl'
/** Passou disto: o antigo vira `.1` (um só), como o diário da atualização. */
export const LIMITE_DO_DIARIO_DOS_AVISOS = 1024 * 1024

export type EntradaDoDiarioDosAvisos = {
  /** `espera`: motivo novo de o aviso não sair; `entregue`: saiu depois de esperar. */
  tipo: 'espera' | 'entregue'
  projetoId: string
  task: string
  /** Id do aviso (A-00N) ou da decisão (D-00N). */
  aviso: string
  /** Terminal do orquestrador; nulo quando a task não tem um vivo. */
  terminal: string | null
  motivo: string
  /** Estado da sessão do orquestrador na hora; nulo sem sessão. */
  estado: string | null
  /** As últimas linhas com texto da tela que a conferência leu, sem o rascunho do Marcus; nulo sem tela. */
  tela: string[] | null
}

export function criarDiarioDosAvisos(arquivo: string, opcoes: { limite?: number; agora?: () => number } = {}): (entrada: EntradaDoDiarioDosAvisos) => void {
  const limite = opcoes.limite ?? LIMITE_DO_DIARIO_DOS_AVISOS
  const agora = opcoes.agora ?? Date.now
  return (entrada) => {
    try {
      mkdirSync(dirname(arquivo), { recursive: true })
      if (existsSync(arquivo) && statSync(arquivo).size > limite) renameSync(arquivo, `${arquivo}.1`)
      appendFileSync(arquivo, `${JSON.stringify({ em: new Date(agora()).toISOString(), ...entrada })}\n`)
    } catch {
      // O diário é ajuda para diagnosticar: disco cheio ou arquivo preso não seguram o aviso.
    }
  }
}
