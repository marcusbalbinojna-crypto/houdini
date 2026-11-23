// Sessão travada esperando o Marcus: mostra o trecho da tela e leva ao terminal certo.
// Permitir e negar pelo quadro (nível 2 do design) não está implementado: o teste que o libera não foi feito.
import type { OrcaWorkerApi } from 'orca/worker'

const LINHAS_DO_TRECHO = 14

export async function lerTrecho(orca: OrcaWorkerApi, terminalId: string): Promise<string[] | null> {
  try {
    const { lines } = await orca.host.call('terminal.read', { terminalId, maxLines: 60 })
    return lines.filter((linha) => linha.trim()).slice(-LINHAS_DO_TRECHO)
  } catch (erro) {
    orca.log(`trecho ${terminalId}: ${String(erro)}`)
    return null
  }
}

export async function irParaTerminal(orca: OrcaWorkerApi, terminalId: string): Promise<{ focado: boolean }> {
  const { focused } = await orca.host.call('terminal.focus', { terminalId })
  return { focado: focused }
}
