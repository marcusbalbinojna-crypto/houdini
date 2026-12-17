// Entrada da thread do vigia do main (`iniciar.ts`). Roda fora da linha principal: segue viva quando o main para, lê
// o buffer do marcador e grava as paradas em disco daqui mesmo, sem depender do main voltar.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { freemem } from 'node:os'
import { dirname } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { lerDoBuffer } from './marcador'
import { type LinhaDaParada, criarVigia } from './vigia'

export const PASSO_DO_VIGIA_MS = 250
/** Passou disto, o antigo vira `.1` (um só), como o desempenho.jsonl. Paradas são raras: sobra muito. */
export const LIMITE_DAS_PARADAS = 1024 * 1024

export type DadosDaThread = { vigiaDoMain: true; buffer: SharedArrayBuffer; arquivo: string }

export function gravarParada(arquivo: string, linha: LinhaDaParada, limite = LIMITE_DAS_PARADAS): void {
  mkdirSync(dirname(arquivo), { recursive: true })
  if (existsSync(arquivo) && statSync(arquivo).size > limite) renameSync(arquivo, `${arquivo}.1`)
  appendFileSync(arquivo, `${JSON.stringify({ em: new Date().toISOString(), ...linha })}\n`)
}

const mb = (bytes: number): number => Math.round(bytes / 1024 / 1024)

// Só na thread criada por `iniciar.ts` (marcada no workerData): os testes também rodam em threads do Node.
const dados = workerData as Partial<DadosDaThread> | null
if (dados?.vigiaDoMain && dados.buffer && dados.arquivo) {
  const { buffer, arquivo } = dados
  const vigia = criarVigia({
    ler: () => lerDoBuffer(buffer),
    agora: Date.now,
    cpuMs: () => {
      const c = process.cpuUsage()
      return (c.user + c.system) / 1000
    },
    extra: () => ({ memoriaLivreMB: mb(freemem()), rssMB: mb(process.memoryUsage.rss()) }),
    gravar: (linha) => gravarParada(arquivo, linha)
  })
  setInterval(() => vigia.passo(), PASSO_DO_VIGIA_MS)
  // Para o teste de ponta a ponta saber que a thread já está vigiando.
  parentPort?.postMessage('vigiando')
}
