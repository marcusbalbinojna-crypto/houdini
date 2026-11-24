/// <reference types="electron-vite/node" />
// A thread de leitura (Decisão 52, Padrão 4): uma só, criada sob demanda e encerrada depois de 60 s parada. Fica
// num arquivo à parte porque o `?modulePath` é do electron-vite (F20) e não existe nos testes.
import { Worker } from 'node:worker_threads'
import caminhoDaVarredura from './varredura?modulePath'
import type { PedidoDaThread, ResultadoDaThread } from './varredura'

const PARADA_MS = 60_000

export function criarThreadDeLeitura(log: (m: string) => void = () => undefined) {
  let atual: Worker | null = null
  let desligar: ReturnType<typeof setTimeout> | null = null
  let proximo = 1
  const esperando = new Map<number, { resolve: (r: ResultadoDaThread[]) => void; reject: (e: Error) => void }>()

  function falharTodos(erro: Error): void {
    for (const e of esperando.values()) e.reject(erro)
    esperando.clear()
  }

  function thread(): Worker {
    if (!atual) {
      const w = new Worker(caminhoDaVarredura, { workerData: { varredura: true } })
      w.on('message', (m: { id: number; resultados?: ResultadoDaThread[]; erro?: string }) => {
        const e = esperando.get(m.id)
        if (!e) return
        esperando.delete(m.id)
        if (m.erro) e.reject(new Error(m.erro))
        else e.resolve(m.resultados ?? [])
      })
      w.on('error', (erro) => {
        log(`uso: thread caiu (${erro.message})`)
        if (atual === w) atual = null
        falharTodos(erro)
      })
      w.on('exit', () => {
        if (atual === w) atual = null
        falharTodos(new Error('a thread de leitura saiu'))
      })
      atual = w
    }
    if (desligar) clearTimeout(desligar)
    desligar = setTimeout(() => {
      if (esperando.size) return
      void atual?.terminate()
      atual = null
    }, PARADA_MS)
    desligar.unref?.()
    return atual
  }

  return {
    ler(pedidos: PedidoDaThread[]): Promise<ResultadoDaThread[]> {
      return new Promise((resolve, reject) => {
        const id = proximo++
        esperando.set(id, { resolve, reject })
        thread().postMessage({ id, pedidos })
      })
    },
    fechar(): void {
      if (desligar) clearTimeout(desligar)
      void atual?.terminate()
      atual = null
    }
  }
}
