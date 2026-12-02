// Os canais do painel Ferramentas. Sem Electron aqui: o `ipc.ts` passa o `ipcMain.handle` com o tratamento de erro
// dele, e os testes passam um registro falso. A tela só diz qual ferramenta e qual terminal; a linha que roda sai do
// motor (`comandos.ts`).
import type { Ferramentas } from './servico'
import { RecusaDeFerramenta } from './servico'

export type Registrar = (canal: string, fn: (...args: never[]) => unknown) => void

const ID_DO_TERMINAL = /^F-(claude|codex|node|git)-\d{1,9}$/
/** Uma escrita é o que o xterm manda por tecla ou colagem (o mesmo limite dos terminais das sessões). */
const LIMITE_DA_ESCRITA = 64 * 1024

function exigir(condicao: unknown, mensagem: string): asserts condicao {
  if (!condicao) throw new RecusaDeFerramenta(mensagem)
}

function terminalValido(valor: unknown): string {
  exigir(typeof valor === 'string' && ID_DO_TERMINAL.test(valor), 'terminal do painel inválido')
  return valor as string
}

function tamanho(valor: unknown, minimo: number, maximo: number): number {
  exigir(typeof valor === 'number' && Number.isFinite(valor), 'tamanho inválido')
  return Math.max(minimo, Math.min(maximo, Math.floor(valor as number)))
}

export const CANAIS_DAS_FERRAMENTAS = [
  'ferramentas.retrato',
  'ferramentas.detectar',
  'ferramentas.instalar',
  'ferramentas.login',
  'ferramentas.atualizar',
  'ferramentas.terminal.anexar',
  'ferramentas.terminal.desanexar',
  'ferramentas.terminal.escrever',
  'ferramentas.terminal.redimensionar',
  'ferramentas.terminal.encerrar'
] as const

export function registrarPonteDasFerramentas(registrar: Registrar, f: Ferramentas): void {
  registrar('ferramentas.retrato', () => f.retrato())
  // "Conferir de novo": sempre relê o PATH do registro antes.
  registrar('ferramentas.detectar', () => f.detectar(true))
  // O id é conferido no motor contra a lista fixa (`ehFerramenta` e `temLogin`).
  registrar('ferramentas.instalar', (id: unknown) => f.instalar(id))
  registrar('ferramentas.login', (id: unknown) => f.login(id))
  // Modo escritório: só o Claude Code, conferido no motor.
  registrar('ferramentas.atualizar', (id: unknown) => f.atualizar(id))
  registrar('ferramentas.terminal.anexar', (dados: { terminal?: unknown; cols?: unknown; rows?: unknown }) =>
    f.anexar(terminalValido(dados?.terminal), tamanho(dados?.cols, 20, 500), tamanho(dados?.rows, 5, 300))
  )
  registrar('ferramentas.terminal.desanexar', (terminal: unknown) => f.desanexar(terminalValido(terminal)))
  registrar('ferramentas.terminal.escrever', (dados: { terminal?: unknown; texto?: unknown }) => {
    const texto = dados?.texto
    exigir(typeof texto === 'string' && texto.length <= LIMITE_DA_ESCRITA, 'texto inválido')
    return f.escrever(terminalValido(dados?.terminal), texto as string)
  })
  registrar('ferramentas.terminal.redimensionar', (dados: { terminal?: unknown; cols?: unknown; rows?: unknown }) =>
    f.redimensionar(terminalValido(dados?.terminal), tamanho(dados?.cols, 20, 500), tamanho(dados?.rows, 5, 300))
  )
  registrar('ferramentas.terminal.encerrar', (terminal: unknown) => f.encerrar(terminalValido(terminal)))
}
