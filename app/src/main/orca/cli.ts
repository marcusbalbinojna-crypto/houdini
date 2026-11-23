// Único ponto que executa o orca.exe. Uma chamada por vez: consultas não se acumulam.
// Sempre com lista de argumentos e --json, nunca por shell: texto do Marcus não vira linha de comando.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export class ErroDoOrca extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string
  ) {
    super(mensagem)
  }
}

export type Execucao = { stdout: string; falha: string | null; estourou: boolean }

/** Roda o executável e devolve a saída. Trocável nos testes. */
export type Executor = (args: string[], limiteMs: number) => Promise<Execucao>

/** `ORCA_EXE` troca o caminho; senão, a instalação padrão do Orca; por fim, o PATH. */
export function caminhoDoOrca(): string {
  if (process.env.ORCA_EXE) return process.env.ORCA_EXE
  const local = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  const padrao = join(local, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
  return existsSync(padrao) ? padrao : 'orca.exe'
}

export const executorReal: Executor = (args, limiteMs) =>
  new Promise((resolve) => {
    execFile(
      caminhoDoOrca(),
      args,
      { windowsHide: true, timeout: limiteMs, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' },
      (erro, stdout) => {
        const estourou = Boolean(erro && (erro as NodeJS.ErrnoException & { killed?: boolean }).killed)
        resolve({ stdout: String(stdout ?? ''), falha: erro ? erro.message : null, estourou })
      }
    )
  })

export type Cli = <T>(args: string[], limiteMs?: number) => Promise<T>

export function criarCli(executar: Executor = executorReal): Cli {
  let fila: Promise<unknown> = Promise.resolve()

  async function chamar<T>(args: string[], limiteMs: number): Promise<T> {
    const { stdout, falha, estourou } = await executar([...args, '--json'], limiteMs)
    if (estourou) throw new ErroDoOrca('tempo-esgotado', `o Orca não respondeu em ${Math.round(limiteMs / 1000)} s`)
    let resposta: { ok?: boolean; result?: unknown; error?: { code?: string; message?: string } }
    try {
      resposta = JSON.parse(stdout.replace(/^﻿/, ''))
    } catch {
      throw new ErroDoOrca('sem-resposta', falha ?? 'o Orca não respondeu')
    }
    if (resposta.ok) return resposta.result as T
    throw new ErroDoOrca(resposta.error?.code ?? 'erro', resposta.error?.message ?? falha ?? 'o Orca recusou o pedido')
  }

  return <T>(args: string[], limiteMs = 15_000): Promise<T> => {
    const chamada = () => chamar<T>(args, limiteMs)
    const proxima = fila.then(chamada, chamada)
    fila = proxima.catch(() => undefined)
    return proxima
  }
}

/** Erro que significa "o Orca não está aí", e não "este pedido foi recusado". */
export function orcaIndisponivel(erro: unknown): boolean {
  if (!(erro instanceof ErroDoOrca)) return false
  return (
    erro.codigo === 'sem-resposta' ||
    erro.codigo === 'tempo-esgotado' ||
    /runtime|not running|unreachable|ECONNREFUSED|não está aberto/i.test(`${erro.codigo} ${erro.message}`)
  )
}
