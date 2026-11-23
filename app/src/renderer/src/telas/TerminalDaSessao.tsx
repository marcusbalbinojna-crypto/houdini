// Terminal de verdade no centro da conversa (M1, M10, Decisão 15): o retrato vem do espelho do processo de fundo,
// depois só os bytes novos desta sessão. As teclas vão direto ao agente; menus e permissões são respondidos aqui.
import { FitAddon } from '@xterm/addon-fit'
import { type ITheme, Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { type DragEvent, useEffect, useRef, useState } from 'react'
import type { AparenciaDoTerminal } from '@shared/protocolo'
import { mensagemDeErro, useOrq } from '../estado'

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

const APARENCIA_PADRAO: AparenciaDoTerminal = { fonte: 'Cascadia Mono', tamanho: 14, tema: 'tango-dark' }

/** Caminho com espaço vai entre aspas, para o agente ler como um argumento só. */
const caminhoParaDigitar = (caminho: string) => (/\s/.test(caminho) ? `"${caminho}"` : caminho)

export function TerminalDaSessao({ sessao, somenteLeitura }: { sessao: string; somenteLeitura: boolean }) {
  const { avisar } = useOrq()
  const caixa = useRef<HTMLDivElement>(null)
  const [aparencia, setAparencia] = useState<AparenciaDoTerminal | null>(null)
  const [arrastando, setArrastando] = useState(false)
  const leitura = useRef(somenteLeitura)
  leitura.current = somenteLeitura

  useEffect(() => {
    let vivo = true
    window.orq
      .aparencia()
      .then((a) => vivo && setAparencia(a))
      .catch(() => vivo && setAparencia(APARENCIA_PADRAO))
    return () => {
      vivo = false
    }
  }, [])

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
    const soltar = window.orq.aoReceberDoTerminal(sessao, (dados) => {
      if (!esperandoRetrato) term.write(dados)
    })
    window.orq
      .anexarTerminal(sessao, term.cols, term.rows)
      .then((retrato) => {
        if (!vivo) return
        term.write(retrato)
        esperandoRetrato = false
        term.focus()
      })
      .catch((erro) => {
        esperandoRetrato = false
        if (vivo) term.write(`\r\n\x1b[31m${mensagemDeErro(erro)}\x1b[0m\r\n`)
      })

    // Ctrl+C com texto selecionado copia; sem seleção, vai ao agente (interromper). Ctrl+V cola pelo navegador.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'c' && term.hasSelection()) {
        void navigator.clipboard.writeText(term.getSelection())
        term.clearSelection()
        return false
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'v') return false
      return true
    })
    const teclas = term.onData((texto) => {
      if (leitura.current) return
      window.orq.escreverNoTerminal(sessao, texto).catch((erro) => avisar(mensagemDeErro(erro), 'erro'))
    })

    // Colar imagem: vira arquivo temporário e o caminho é digitado (S2). Texto colado segue pelo xterm.
    const colar = (e: ClipboardEvent) => {
      const imagens = [...(e.clipboardData?.items ?? [])].filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
      if (!imagens.length || leitura.current) return
      e.preventDefault()
      e.stopPropagation()
      void (async () => {
        for (const item of imagens) {
          const arquivo = item.getAsFile()
          if (!arquivo) continue
          try {
            const caminho = await window.orq.anexarImagem(arquivo.name || 'imagem-colada.png', arquivo.type, new Uint8Array(await arquivo.arrayBuffer()))
            await window.orq.escreverNoTerminal(sessao, `${caminhoParaDigitar(caminho)} `)
          } catch (erro) {
            avisar(mensagemDeErro(erro), 'erro')
          }
        }
      })()
    }
    elemento.addEventListener('paste', colar, true)

    let espera: ReturnType<typeof setTimeout> | null = null
    const observador = new ResizeObserver(() => {
      if (espera) clearTimeout(espera)
      espera = setTimeout(() => {
        if (!vivo) return
        ajuste.fit()
        void window.orq.redimensionarTerminal(sessao, term.cols, term.rows).catch(() => undefined)
      }, 60)
    })
    observador.observe(elemento)

    return () => {
      vivo = false
      if (espera) clearTimeout(espera)
      soltar()
      teclas.dispose()
      observador.disconnect()
      elemento.removeEventListener('paste', colar, true)
      void window.orq.desanexarTerminal(sessao).catch(() => undefined)
      term.dispose()
    }
  }, [sessao, aparencia, avisar])

  function soltarArquivos(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setArrastando(false)
    if (somenteLeitura) return
    const caminhos = [...e.dataTransfer.files].map((f) => window.orq.caminhoDoArquivo(f)).filter(Boolean)
    if (caminhos.length) void window.orq.escreverNoTerminal(sessao, `${caminhos.map(caminhoParaDigitar).join(' ')} `).catch((erro) => avisar(mensagemDeErro(erro), 'erro'))
  }

  return (
    <div
      className={`terminal-do-app${arrastando ? ' arrastando' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        if (!somenteLeitura) setArrastando(true)
      }}
      onDragLeave={() => setArrastando(false)}
      onDrop={soltarArquivos}
    >
      <div className="xterm-caixa" ref={caixa} aria-label="Terminal da sessão" />
    </div>
  )
}
