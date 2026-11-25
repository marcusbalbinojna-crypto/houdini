// Um comando curto de um agente instalado (`agy models`, `agy --version`, `agy -p /usage`, `codex debug models`): sem
// janela, sem entrada, com tempo e tamanho de saída limitados. Nunca um prompt (gastaria cota).
import { spawn } from 'node:child_process'
import { comandoDeAbertura } from './terminais/gerente'

export type SaidaDoComando = { codigo: number | null; saida: string; erro: string; estourou: boolean }

export type ComandoCurto = (executavel: string, argumentos: string[], opcoes?: { tempoMs?: number; limiteBytes?: number; env?: Record<string, string> }) => Promise<SaidaDoComando>

export const comandoCurto: ComandoCurto = (executavel, argumentos, opcoes = {}) =>
  new Promise((resolve) => {
    const tempoMs = opcoes.tempoMs ?? 15_000
    const limite = opcoes.limiteBytes ?? 512 * 1024
    const { arquivo, argumentos: args } = comandoDeAbertura(executavel, argumentos)
    let saida = ''
    let erro = ''
    let estourou = false
    let fim = false
    const terminar = (codigo: number | null) => {
      if (fim) return
      fim = true
      clearTimeout(relogio)
      resolve({ codigo, saida, erro, estourou })
    }
    let filho: ReturnType<typeof spawn>
    try {
      filho = spawn(arquivo, args, { env: opcoes.env ? { ...process.env, ...opcoes.env } : process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      resolve({ codigo: null, saida: '', erro: (e as Error).message, estourou: false })
      return
    }
    const relogio = setTimeout(() => {
      estourou = true
      filho.kill()
      terminar(null)
    }, tempoMs)
    filho.stdout?.setEncoding('utf8')
    filho.stderr?.setEncoding('utf8')
    filho.stdout?.on('data', (pedaco: string) => {
      saida += pedaco
      if (saida.length > limite) {
        estourou = true
        filho.kill()
      }
    })
    filho.stderr?.on('data', (pedaco: string) => {
      if (erro.length < 16_384) erro += pedaco
    })
    filho.on('error', (e) => {
      erro += e.message
      terminar(null)
    })
    filho.on('close', (codigo) => terminar(codigo))
  })
