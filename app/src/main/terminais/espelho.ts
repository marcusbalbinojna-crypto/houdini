// Espelho da tela de um terminal (Decisões 15 e 92): um terminal sem tela, alimentado pela saída do agente. Devolve a
// tela inteira ao trocar de conversa e o texto da tela para conferir antes de um aviso. O serviço de terminais tem um
// por terminal (a tela mora lá) e o app guarda uma cópia que continua exatamente de onde o retrato do serviço parou.
// Não importa nada do Electron: o serviço o usa no Node comum (Decisão 101).
import { SerializeAddon } from '@xterm/addon-serialize'
import { Terminal } from '@xterm/headless'

export const ROLAGEM = 5_000

/** A tela num instante da saída: o texto do retrato, até onde ele vai e o tamanho do espelho naquele instante. */
export type RetratoComPosicao = { texto: string; ate: number; cols: number; rows: number }

export type Espelho = {
  escrever(dados: string): void
  /**
   * Muda o tamanho depois da saída já recebida: a mudança vale no mesmo ponto da saída em que foi pedida, como no
   * PTY. Assim dois espelhos alimentados pela mesma saída redimensionam no mesmo lugar (Decisão 92).
   */
  redimensionar(cols: number, rows: number): void
  /** A tela inteira, com cores e rolagem, para escrever num xterm. Espera a saída pendente ser processada. */
  retrato(): Promise<string>
  /**
   * O retrato e até onde ele vai na saída do agente (caracteres desde a abertura), cortado no instante do pedido:
   * tudo o que chegou antes está nele, nada do que chegou depois. Quem transmite a tela manda depois só o que veio a
   * partir de `ate`, sem perder nem repetir bytes. Leva o tamanho do espelho no ponto do corte (P7).
   */
  retratoComPosicao(): Promise<RetratoComPosicao>
  /** Tamanho atual (o último pedido, mesmo que ainda na fila da saída). */
  tamanho(): { cols: number; rows: number }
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

/**
 * `inicio`: o espelho nasce com a tela de outro (o retrato do serviço, num terminal reanexado) e conta a saída a
 * partir de `ate`, para `recebidos()` e o corte do retrato seguirem na mesma régua do serviço. Precisa nascer no
 * tamanho em que o retrato foi tirado: em outro tamanho o texto reflui e as linhas mudam (P7).
 */
export function criarEspelho(cols: number, rows: number, inicio?: { texto: string; ate: number }): Espelho {
  const terminal = new Terminal({ cols: Math.max(2, cols), rows: Math.max(1, rows), scrollback: ROLAGEM, allowProposedApi: true })
  const serializador = new SerializeAddon()
  terminal.loadAddon(serializador)
  // O xterm processa a escrita depois; sem esperar, o retrato sai sem o que acabou de chegar.
  const processado = () => new Promise<void>((resolve) => terminal.write('', resolve))
  const codificacao = rastrearCodificacaoDoMouse(terminal)
  if (inicio?.texto) terminal.write(inicio.texto)
  let recebidos = inicio?.ate ?? 0
  let tamanho = { cols: terminal.cols, rows: terminal.rows }
  return {
    escrever: (dados) => {
      recebidos += dados.length
      terminal.write(dados)
    },
    redimensionar: (c, r) => {
      const novo = { cols: Math.max(2, c), rows: Math.max(1, r) }
      tamanho = novo
      // Na fila da escrita: vale depois do que já chegou e antes do que vier, no mesmo ponto da saída.
      terminal.write('', () => terminal.resize(novo.cols, novo.rows))
    },
    async retrato() {
      await processado()
      return serializador.serialize({ scrollback: ROLAGEM }) + codificacao.sequencia()
    },
    retratoComPosicao() {
      // O corte é o instante do pedido: a chamada vazia entra na fila depois de tudo o que chegou até agora, e o
      // retrato é tirado quando ela é processada, antes de qualquer pedaço que chegue depois.
      const ate = recebidos
      return new Promise((resolve) => {
        terminal.write('', () => resolve({ texto: serializador.serialize({ scrollback: ROLAGEM }) + codificacao.sequencia(), ate, cols: terminal.cols, rows: terminal.rows }))
      })
    },
    tamanho: () => tamanho,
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
    descartar: () => {
      codificacao.dispose()
      terminal.dispose()
    }
  }
}

/**
 * A codificação do mouse que o agente pediu (DECSET 1006 SGR, 1016 SGR em pixels). O serializador grava o protocolo
 * do mouse (?1000h, ?1002h, ?1003h) mas não a codificação: o xterm que recebia o retrato ficava com o mouse ligado na
 * codificação antiga, a roda saía por `onBinary` (que o app não escuta) e não rolava nada até o agente reenviar os
 * modos. Segue as mesmas regras do xterm: 1006h e 1016h trocam a codificação, 1006l e 1016l voltam à antiga, RIS
 * (ESC c) zera tudo. O DECSTR (CSI ! p) não mexe no mouse no xterm, então também não mexe aqui.
 */
function rastrearCodificacaoDoMouse(terminal: Terminal): { sequencia(): string; dispose(): void } {
  let codificacao: 'antiga' | 'sgr' | 'sgr-pixels' = 'antiga'
  const modos = (params: (number | number[])[], ligar: boolean) => {
    for (const p of params) {
      if (p === 1006) codificacao = ligar ? 'sgr' : 'antiga'
      else if (p === 1016) codificacao = ligar ? 'sgr-pixels' : 'antiga'
    }
    // Falso: o xterm trata o modo normalmente; aqui só se observa.
    return false
  }
  const ganchos = [
    terminal.parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => modos(params, true)),
    terminal.parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => modos(params, false)),
    terminal.parser.registerEscHandler({ final: 'c' }, () => {
      codificacao = 'antiga'
      return false
    })
  ]
  return {
    sequencia: () => (codificacao === 'sgr' ? '[?1006h' : codificacao === 'sgr-pixels' ? '[?1016h' : ''),
    dispose: () => ganchos.forEach((g) => g.dispose())
  }
}
