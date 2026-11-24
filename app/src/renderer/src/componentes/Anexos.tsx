// Anexos de um campo de texto (M8), usados pelo Compositor e pela Nova conversa: colar imagem, arrastar arquivo,
// escolher arquivo e chips com botão de tirar. O que sai daqui são caminhos absolutos; o motor confere cada um.
import { Paperclip, X } from 'lucide-react'
import { type ClipboardEvent, type CSSProperties, type DragEvent, useCallback, useRef, useState } from 'react'
import { mensagemDeErro, useOrq } from '../estado'
import { nomeDoArquivo } from '../util'

/** O mesmo limite que o motor aplica (LIMITE_DE_ANEXOS em main/orca/envio.ts). */
export const LIMITE_DE_ANEXOS = 10

export function useAnexos() {
  const { avisar } = useOrq()
  const [anexos, setAnexos] = useState<string[]>([])
  const [arrastando, setArrastando] = useState(false)

  const juntar = useCallback(
    (caminhos: string[]) => setAnexos((atuais) => [...new Set([...atuais, ...caminhos.filter(Boolean)])].slice(0, LIMITE_DE_ANEXOS)),
    []
  )
  const tirar = useCallback((caminho: string) => setAnexos((atuais) => atuais.filter((a) => a !== caminho)), [])

  /** Imagem na área de transferência (um print do Win+Shift+S só traz image/png): grava no %TEMP% e vira anexo. */
  async function colar(e: ClipboardEvent<HTMLElement>) {
    const imagens = [...e.clipboardData.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
    if (!imagens.length) return
    e.preventDefault()
    for (const item of imagens) {
      const arquivo = item.getAsFile()
      if (!arquivo) continue
      try {
        const caminho = await window.orq.anexarImagem(arquivo.name || 'imagem-colada.png', arquivo.type, new Uint8Array(await arquivo.arrayBuffer()))
        juntar([caminho])
      } catch (erro) {
        avisar(mensagemDeErro(erro), 'erro')
      }
    }
  }

  /** Props de arrastar e soltar para o contêiner do campo. Com `ativo` falso, o soltar é ignorado. */
  const soltura = (ativo = true) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!ativo) return
      e.preventDefault()
      setArrastando(true)
    },
    onDragLeave: () => setArrastando(false),
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault()
      setArrastando(false)
      if (ativo) juntar([...e.dataTransfer.files].map((f) => window.orq.caminhoDoArquivo(f)))
    }
  })

  return { anexos, setAnexos, juntar, tirar, colar, arrastando, soltura }
}

export function ChipsDeAnexos({ anexos, tirar, style }: { anexos: string[]; tirar: (caminho: string) => void; style?: CSSProperties }) {
  if (!anexos.length) return null
  return (
    <div className="anexos" aria-label="Anexos" style={style}>
      {anexos.map((a) => (
        <span key={a} className="anexo" title={a}>
          <Paperclip size={12} aria-hidden />
          <span>{nomeDoArquivo(a)}</span>
          <button type="button" onClick={() => tirar(a)} aria-label={`Tirar ${nomeDoArquivo(a)}`}>
            <X size={12} />
          </button>
        </span>
      ))}
    </div>
  )
}

/** Botão de clipe com o seletor de arquivos do Windows escondido atrás dele. */
export function BotaoDeAnexar({ juntar, disabled }: { juntar: (caminhos: string[]) => void; disabled?: boolean }) {
  const seletor = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={seletor}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          juntar([...(e.target.files ?? [])].map((f) => window.orq.caminhoDoArquivo(f)))
          e.target.value = ''
        }}
      />
      <button type="button" className="botao fantasma icone" onClick={() => seletor.current?.click()} disabled={disabled} aria-label="Anexar arquivo" title="Anexar arquivo">
        <Paperclip size={16} />
      </button>
    </>
  )
}
