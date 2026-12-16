// Terminal de verdade no centro da conversa (M1, M10, Decisão 15): o retrato vem do espelho do processo de fundo,
// depois só os bytes novos desta sessão. As teclas vão direto ao agente; menus e permissões são respondidos aqui.
// Área de transferência como no Windows Terminal (fatia 1 da etapa 2): Ctrl+C com seleção, Ctrl+Shift+C/V, botão
// direito, OSC 52 do agente, print colado como anexo do agente e arquivos (colados ou soltos) como caminhos colados.
import { FitAddon } from '@xterm/addon-fit'
import { type ITheme, Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react'
import { teclaDeColarImagem, textoDeCaminhos, textoDoOsc52 } from '@shared/areaDeTransferencia'
import type { AparenciaDoTerminal } from '@shared/protocolo'
import { mensagemDeErro, useOrq } from '../estado'
import { aparenciaDoTerminal } from './aparenciaDoTerminal'

/** Tango Dark, como no Orca do Marcus. */
const TANGO_DARK: ITheme = {
  background: '#0b0c0e',
  foreground: '#d3d7cf',
  cursor: '#ffffff',
  cursorAccent: '#0b0c0e',
  selectionBackground: 'rgba(124, 200, 242, 0.32)',
  black: '#000000',
  red: '#cc0000',
  green: '#4e9a06',
  yellow: '#c4a000',
  blue: '#3465a4',
  magenta: '#75507b',
  cyan: '#06989a',
  white: '#d3d7cf',
  brightBlack: '#555753',
  brightRed: '#ef2929',
  brightGreen: '#8ae234',
  brightYellow: '#fce94f',
  brightBlue: '#729fcf',
  brightMagenta: '#ad7fa8',
  brightCyan: '#34e2e2',
  brightWhite: '#eeeeec'
}

/**
 * Por onde o xterm fala com o processo. Padrão: o terminal da sessão do app. O painel Ferramentas passa o dele (o
 * instalador ou o login), com a mesma tela, as mesmas teclas e a mesma área de transferência.
 */
export type PonteDoTerminal = {
  anexar(cols: number, rows: number): Promise<string>
  desanexar(): Promise<void>
  aoReceber(ouvinte: (dados: string) => void): () => void
  escrever(texto: string): Promise<void>
  redimensionar(cols: number, rows: number): Promise<void>
}

const ponteDaSessao = (sessao: string): PonteDoTerminal => ({
  anexar: (cols, rows) => window.orq.anexarTerminal(sessao, cols, rows),
  desanexar: () => window.orq.desanexarTerminal(sessao),
  aoReceber: (ouvinte) => window.orq.aoReceberDoTerminal(sessao, ouvinte),
  escrever: (texto) => window.orq.escreverNoTerminal(sessao, texto),
  redimensionar: (cols, rows) => window.orq.redimensionarTerminal(sessao, cols, rows)
})

export function TerminalDaSessao({ sessao, somenteLeitura, ponte: outraPonte, rotulo = 'Terminal da sessão' }: { sessao: string; somenteLeitura: boolean; ponte?: PonteDoTerminal; rotulo?: string }) {
  const { avisar, estado } = useOrq()
  const ponte = useMemo(() => outraPonte ?? ponteDaSessao(sessao), [outraPonte, sessao])
  const caixa = useRef<HTMLDivElement>(null)
  // Já lida numa montagem anterior: o xterm nasce no primeiro efeito, sem a ida e volta ao processo principal.
  const [aparencia, setAparencia] = useState<AparenciaDoTerminal | null>(() => aparenciaDoTerminal.agora())
  const [arrastando, setArrastando] = useState(false)
  const leitura = useRef(somenteLeitura)
  leitura.current = somenteLeitura
  // Qual agente roda aqui decide a tecla de colar imagem; lido na hora, sem refazer o terminal.
  const agente = useRef<string | null>(null)
  agente.current = estado?.sessoes.find((s) => s.id === sessao)?.agente ?? null
  // Cola no terminal como o xterm cola (bracketed paste quando o agente pede). Nulo enquanto não há terminal.
  const colarTexto = useRef<((texto: string) => void) | null>(null)

  useEffect(() => {
    if (aparencia) return
    let vivo = true
    void aparenciaDoTerminal.obter().then((a) => vivo && setAparencia(a))
    return () => {
      vivo = false
    }
  }, [aparencia])

  useEffect(() => {
    const elemento = caixa.current
    if (!elemento || !aparencia) return
    const term = new Terminal({
      fontFamily: `'${aparencia.fonte}', 'JetBrains Mono', Consolas, monospace`,
      fontSize: aparencia.tamanho,
      theme: TANGO_DARK,
      scrollback: 5000,
      cursorBlink: true,
      allowProposedApi: false,
      macOptionIsMeta: false
    })
    const ajuste = new FitAddon()
    term.loadAddon(ajuste)
    term.open(elemento)
    ajuste.fit()
    let vivo = true
    // Bytes que chegam antes da resposta do retrato já estão nele (o processo de fundo só os manda antes de
    // tirá-lo, e a resposta chega depois deles): são descartados. Depois do retrato, só bytes novos.
    let esperandoRetrato = true
    const soltar = ponte.aoReceber((dados) => {
      if (!esperandoRetrato) term.write(dados)
    })
    ponte
      .anexar(term.cols, term.rows)
      .then((retrato) => {
        if (!vivo) return
        term.write(retrato)
        // Sessão encerrada: ninguém recebe o mouse, então o retrato não pode deixá-lo ligado, senão a roda não rola
        // o histórico. Só no xterm daqui; nada vai ao agente.
        if (leitura.current) term.write('\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l')
        esperandoRetrato = false
        term.focus()
      })
      .catch((erro) => {
        esperandoRetrato = false
        if (vivo) term.write(`\r\n\x1b[31m${mensagemDeErro(erro)}\x1b[0m\r\n`)
      })

    const copiar = (texto: string) => void window.orq.copiarTexto(texto).catch((erro) => avisar(mensagemDeErro(erro), 'erro'))
    // Texto que o agente mandou copiar e cuja seleção ainda está na tela dele (some com tecla ou clique esquerdo).
    let selecaoDoAgente: string | null = null

    // O Claude Code liga o mouse do terminal: o arrasto seleciona dentro dele (o xterm fica sem seleção) e, ao
    // soltar, ele copia por OSC 52. Sem isto o xterm ignorava o pedido e o texto só chegava à área de transferência
    // no Ctrl+C seguinte, que o Claude trata como copiar: era o "Ctrl+C duas vezes".
    const osc52 = term.parser.registerOscHandler(52, (corpo) => {
      const texto = textoDoOsc52(corpo)
      if (texto) {
        selecaoDoAgente = texto
        copiar(texto)
      }
      return true
    })

    /** Copia a seleção do xterm (sem mouse do agente, ou com Shift+arrasto). Falso quando não há seleção. */
    const copiarSelecao = (): boolean => {
      if (!term.hasSelection()) return false
      const texto = term.getSelection()
      term.clearSelection()
      if (texto) copiar(texto)
      return true
    }
    /** Cola como o Ctrl+V do sistema: o evento paste abaixo decide entre texto, print e arquivos. */
    const colarDaArea = () => {
      if (leitura.current) return
      term.focus()
      void window.orq.colarDaArea().catch((erro) => avisar(mensagemDeErro(erro), 'erro'))
    }
    colarTexto.current = (texto) => {
      if (!leitura.current && texto) term.paste(texto)
    }

    // Ctrl+C com seleção copia; sem seleção vai ao agente (interromper, ou copiar a seleção dele). Ctrl+Shift+C
    // copia. Ctrl+V cola pelo navegador (evento paste, uma vez só); Ctrl+Shift+V cola pelo mesmo caminho.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return true
      const tecla = e.key.toLowerCase()
      if (tecla === 'c') {
        if (e.shiftKey) {
          e.preventDefault()
          if (!copiarSelecao() && selecaoDoAgente) copiar(selecaoDoAgente)
          return false
        }
        if (copiarSelecao()) {
          e.preventDefault()
          return false
        }
        return true
      }
      if (tecla === 'v') {
        if (e.shiftKey) {
          e.preventDefault()
          colarDaArea()
        }
        return false
      }
      return true
    })
    const teclas = term.onData((texto) => {
      if (leitura.current) return
      selecaoDoAgente = null
      ponte.escrever(texto).catch((erro) => avisar(mensagemDeErro(erro), 'erro'))
    })

    // Colar: arquivos copiados no Explorer viram os caminhos originais colados; um print (imagem sem arquivo) vai
    // ao agente pela tecla dele de colar imagem, que o anexa ([Image #1] no Claude). Texto segue pelo xterm.
    const aoColar = (e: ClipboardEvent) => {
      const dados = e.clipboardData
      if (!dados) return
      if (leitura.current) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const arquivos = [...dados.files]
      const caminhos = arquivos.map((f) => window.orq.caminhoDoArquivo(f)).filter(Boolean)
      if (caminhos.length) {
        e.preventDefault()
        e.stopPropagation()
        term.paste(textoDeCaminhos(caminhos))
        return
      }
      // Excel, Word e navegadores põem texto e imagem juntos: o texto ganha, como no Windows Terminal.
      const imagens = arquivos.filter((f) => f.type.startsWith('image/'))
      if (!imagens.length || dados.getData('text/plain')) return
      e.preventDefault()
      e.stopPropagation()
      const tecla = teclaDeColarImagem(agente.current)
      if (tecla) {
        ponte.escrever(tecla).catch((erro) => avisar(mensagemDeErro(erro), 'erro'))
        return
      }
      void colarImagensComoArquivo(imagens)
    }
    elemento.addEventListener('paste', aoColar, true)

    // Botão direito: copia a seleção (a do xterm ou a do agente); sem seleção, cola. Não chega ao agente.
    const aoApertarMouse = (e: MouseEvent) => {
      if (e.button === 0) selecaoDoAgente = null
      if (e.button !== 2) return
      e.preventDefault()
      e.stopPropagation()
      if (copiarSelecao()) return
      if (selecaoDoAgente) {
        copiar(selecaoDoAgente)
        selecaoDoAgente = null
        return
      }
      colarDaArea()
    }
    const engolirDireito = (e: MouseEvent) => {
      if (e.button !== 2) return
      e.preventDefault()
      e.stopPropagation()
    }
    elemento.addEventListener('mousedown', aoApertarMouse, true)
    elemento.addEventListener('mouseup', engolirDireito, true)
    elemento.addEventListener('contextmenu', engolirDireito, true)

    let espera: ReturnType<typeof setTimeout> | null = null
    const observador = new ResizeObserver(() => {
      if (espera) clearTimeout(espera)
      espera = setTimeout(() => {
        if (!vivo) return
        ajuste.fit()
        void ponte.redimensionar(term.cols, term.rows).catch(() => undefined)
      }, 60)
    })
    observador.observe(elemento)

    return () => {
      vivo = false
      colarTexto.current = null
      if (espera) clearTimeout(espera)
      soltar()
      teclas.dispose()
      osc52.dispose()
      observador.disconnect()
      elemento.removeEventListener('paste', aoColar, true)
      elemento.removeEventListener('mousedown', aoApertarMouse, true)
      elemento.removeEventListener('mouseup', engolirDireito, true)
      elemento.removeEventListener('contextmenu', engolirDireito, true)
      void ponte.desanexar().catch(() => undefined)
      term.dispose()
    }
  }, [ponte, aparencia, avisar])

  /** Imagem sem lugar no disco (print, ou arrastada de um navegador): vira arquivo temporário e o caminho é colado. */
  async function colarImagensComoArquivo(imagens: File[]) {
    const caminhos: string[] = []
    for (const imagem of imagens) {
      try {
        caminhos.push(await window.orq.anexarImagem(imagem.name || 'imagem-colada.png', imagem.type, new Uint8Array(await imagem.arrayBuffer())))
      } catch (erro) {
        avisar(mensagemDeErro(erro), 'erro')
      }
    }
    colarTexto.current?.(textoDeCaminhos(caminhos))
  }

  // Arrastar: os caminhos originais entram como colagem, como no Windows Terminal; o Claude anexa as imagens.
  function soltarArquivos(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setArrastando(false)
    if (somenteLeitura) return
    const arquivos = [...e.dataTransfer.files]
    const caminhos = arquivos.map((f) => window.orq.caminhoDoArquivo(f))
    const semCaminho = arquivos.filter((_, i) => !caminhos[i])
    colarTexto.current?.(textoDeCaminhos(caminhos))
    const imagens = semCaminho.filter((f) => f.type.startsWith('image/'))
    if (imagens.length) void colarImagensComoArquivo(imagens)
    if (semCaminho.length > imagens.length) avisar('Arquivo sem lugar no disco: salve-o numa pasta e arraste de lá.', 'erro')
  }

  return (
    <div
      className={`terminal-do-app${arrastando ? ' arrastando' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = somenteLeitura ? 'none' : 'copy'
        if (!somenteLeitura) setArrastando(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false)
      }}
      onDrop={soltarArquivos}
    >
      <div className="xterm-caixa" ref={caixa} aria-label={rotulo} />
    </div>
  )
}
