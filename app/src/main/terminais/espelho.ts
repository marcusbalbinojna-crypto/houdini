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
  /**
   * O retrato e até onde ele vai na saída do agente (caracteres desde a abertura). O que veio depois de `ate` não
   * está no retrato: quem transmite a tela manda só isso, sem perder nem repetir bytes.
   */
  retratoComPosicao(): Promise<{ texto: string; ate: number }>
  /** Caracteres recebidos desde a abertura. */
  recebidos(): number
  /** Texto das linhas visíveis, depois de processada a saída pendente. */
  linhas(): Promise<string[]>
  /**
   * As mesmas linhas, com o texto apagado (SGR 2, "dim") trocado por espaços, nas mesmas posições. O Claude Code
   * desenha em apagado a sugestão do próximo pedido e o texto de exemplo do campo de entrada: não é rascunho.
   */
  linhasSemApagado(): Promise<string[]>
  descartar(): void
}

export function criarEspelho(cols: number, rows: number): Espelho {
  const terminal = new Terminal({ cols, rows, scrollback: ROLAGEM, allowProposedApi: true })
  const serializador = new SerializeAddon()
  terminal.loadAddon(serializador)
  // O xterm processa a escrita depois; sem esperar, o retrato sai sem o que acabou de chegar.
  const processado = () => new Promise<void>((resolve) => terminal.write('', resolve))
  let recebidos = 0
  // O xterm processa a escrita em fatias; o callback de cada pedaço diz exatamente o que já está na tela.
  let processados = 0
  return {
    escrever: (dados) => {
      recebidos += dados.length
      terminal.write(dados, () => {
        processados += dados.length
      })
    },
    redimensionar: (c, r) => terminal.resize(Math.max(2, c), Math.max(1, r)),
    async retrato() {
      await processado()
      return serializador.serialize({ scrollback: ROLAGEM })
    },
    async retratoComPosicao() {
      await processado()
      return { texto: serializador.serialize({ scrollback: ROLAGEM }), ate: processados }
    },
    recebidos: () => recebidos,
    async linhas() {
      await processado()
      const tela = terminal.buffer.active
      const linhas: string[] = []
      for (let i = tela.viewportY; i < tela.viewportY + terminal.rows; i += 1) linhas.push(tela.getLine(i)?.translateToString(true) ?? '')
      return linhas
    },
    async linhasSemApagado() {
      await processado()
      const tela = terminal.buffer.active
      const celula = tela.getNullCell()
      const linhas: string[] = []
      for (let i = tela.viewportY; i < tela.viewportY + terminal.rows; i += 1) {
        const linha = tela.getLine(i)
        if (!linha) {
          linhas.push('')
          continue
        }
        let texto = ''
        for (let x = 0; x < linha.length; x += 1) {
          linha.getCell(x, celula)
          // Célula de continuação de um caractere largo: o translateToString também não a conta.
          if (celula.getWidth() === 0) continue
          const chars = celula.getChars() || ' '
          texto += celula.isDim() ? ' '.repeat(chars.length) : chars
        }
        linhas.push(texto.trimEnd())
      }
      return linhas
    },
    descartar: () => terminal.dispose()
  }
}
