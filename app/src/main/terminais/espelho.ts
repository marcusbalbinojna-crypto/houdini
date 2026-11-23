// Espelho da tela de um terminal do app (Decisão 15): um terminal sem tela no processo de fundo, alimentado pela
// saída do agente. Devolve a tela inteira ao trocar de conversa e o texto da tela para conferir antes de um aviso.
import { SerializeAddon } from '@xterm/addon-serialize'
import { Terminal } from '@xterm/headless'

export const ROLAGEM = 5_000

export type Espelho = {
  escrever(dados: string): void
  redimensionar(cols: number, rows: number): void
  /** A tela inteira, com cores e rolagem, para escrever num xterm. Espera a saída pendente ser processada. */
  retrato(): Promise<string>
  /** Texto das linhas visíveis, depois de processada a saída pendente. */
  linhas(): Promise<string[]>
  descartar(): void
}

export function criarEspelho(cols: number, rows: number): Espelho {
  const terminal = new Terminal({ cols, rows, scrollback: ROLAGEM, allowProposedApi: true })
  const serializador = new SerializeAddon()
  terminal.loadAddon(serializador)
  // O xterm processa a escrita depois; sem esperar, o retrato sai sem o que acabou de chegar.
  const processado = () => new Promise<void>((resolve) => terminal.write('', resolve))
  return {
    escrever: (dados) => terminal.write(dados),
    redimensionar: (c, r) => terminal.resize(Math.max(2, c), Math.max(1, r)),
    async retrato() {
      await processado()
      return serializador.serialize({ scrollback: ROLAGEM })
    },
    async linhas() {
      await processado()
      const tela = terminal.buffer.active
      const linhas: string[] = []
      for (let i = tela.viewportY; i < tela.viewportY + terminal.rows; i += 1) linhas.push(tela.getLine(i)?.translateToString(true) ?? '')
      return linhas
    },
    descartar: () => terminal.dispose()
  }
}
