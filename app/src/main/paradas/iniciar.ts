/// <reference types="electron-vite/node" />
// Liga o vigia do main: a thread (`thread.ts`) e a batida do main a cada 250 ms. Fica num arquivo à parte porque o
// `?modulePath` é do electron-vite e não existe nos testes (como `uso/thread.ts`).
import { Worker } from 'node:worker_threads'
import caminhoDaThread from './thread?modulePath'
import { marcador } from './marcador'
import type { DadosDaThread } from './thread'

export const BATIDA_DO_MAIN_MS = 250
/** Em `userData`, ao lado do desempenho.jsonl e do diário. */
export const ARQUIVO_DAS_PARADAS = 'paradas.jsonl'

/** `arquivo`: onde a thread grava as paradas (`userData/paradas.jsonl`). */
export function iniciarVigiaDoMain(arquivo: string, log: (m: string) => void = () => undefined): { parar(): void } {
  marcador.bater()
  const batida = setInterval(() => marcador.bater(), BATIDA_DO_MAIN_MS)
  batida.unref?.()
  let thread: Worker | null = null
  let parando = false
  try {
    const dados: DadosDaThread = { vigiaDoMain: true, buffer: marcador.buffer, arquivo }
    thread = new Worker(caminhoDaThread, { workerData: dados })
    // A thread não segura o app aberto.
    thread.unref()
    thread.on('error', (erro) => log(`vigia do main: a thread caiu (${erro.message})`))
    // Saída sem o `parar()`: a thread não está mais vigiando, e o diário diz desde quando.
    thread.on('exit', (codigo) => {
      if (!parando) log(`vigia do main: a thread saiu (código ${codigo}); as paradas deixam de ser gravadas até reabrir o app`)
    })
  } catch (erro) {
    log(`vigia do main: não subiu (${(erro as Error).message})`)
  }
  return {
    parar(): void {
      parando = true
      clearInterval(batida)
      void thread?.terminate()
      thread = null
    }
  }
}
