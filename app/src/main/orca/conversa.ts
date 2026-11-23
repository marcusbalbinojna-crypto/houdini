// A conversa da sessão aberta na tela, lida da transcrição do agente (`agent read`), não da tela do terminal.
import type { Conversa, EntradaDaConversa } from '@shared/protocolo'
import type { Cli } from './cli'

export type LeituraDoCli = {
  orcaSessionId?: string
  state?: string
  entries?: { kind?: string; role?: string; text?: string; tools?: { name?: string }[] }[]
}

export const LIMITE_DA_CONVERSA = 60

export function paraConversa(sessao: string, leitura: LeituraDoCli, agora: number): Conversa {
  const entradas: EntradaDaConversa[] = (leitura.entries ?? []).map((e) => ({
    papel: e.role === 'user' || e.role === 'assistant' ? e.role : 'outro',
    texto: String(e.text ?? ''),
    ferramentas: (e.tools ?? []).map((t) => String(t.name ?? '')).filter(Boolean)
  }))
  return { sessao, entradas, estado: typeof leitura.state === 'string' ? leitura.state : null, lidaEm: agora, erro: null }
}

export async function lerConversa(orca: Cli, sessao: string, agora: () => number = Date.now): Promise<Conversa> {
  const leitura = await orca<LeituraDoCli>(['agent', 'read', sessao, '--limit', String(LIMITE_DA_CONVERSA)])
  return paraConversa(sessao, leitura, agora())
}
