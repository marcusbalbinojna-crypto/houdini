// Entrada da thread de leitura (Decisão 52, M16): lê e interpreta fora da linha principal do processo de fundo e
// devolve só o compacto. Não guarda estado: o serviço de uso é o dono do deslocamento de cada arquivo.
import { parentPort, workerData } from 'node:worker_threads'
import { type MetaDoRollout, metaDoRollout } from './arquivos'
import { type LeituraFeita, type PedidoDeLeitura, lerArquivo } from './leitor'

export type PedidoDaThread = PedidoDeLeitura | { tipo: 'meta'; caminho: string }

export type ResultadoDaThread = LeituraFeita | { tipo: 'meta'; caminho: string; meta: MetaDoRollout | null }

/** O mesmo trabalho da thread, chamado direto (testes, e reserva quando a thread não pôde ser criada). */
export function executarPedidos(pedidos: PedidoDaThread[]): ResultadoDaThread[] {
  return pedidos.map((p): ResultadoDaThread => {
    if (p.tipo === 'claude' || p.tipo === 'codex') return lerArquivo(p)
    return { tipo: 'meta', caminho: p.caminho, meta: metaDoRollout(p.caminho) }
  })
}

// Só na thread criada por `thread.ts` (marcada no workerData): os testes também rodam em threads do Node.
if ((workerData as { varredura?: boolean } | null)?.varredura) parentPort?.on('message', (m: { id: number; pedidos: PedidoDaThread[] }) => {
  try {
    parentPort?.postMessage({ id: m.id, resultados: executarPedidos(m.pedidos) })
  } catch (erro) {
    parentPort?.postMessage({ id: m.id, erro: (erro as Error).message })
  }
})
