// Campo de mensagem (M2) com anexos (M8): colar imagem, arrastar ou escolher arquivo.
// Desativado pelo mesmo motivo que o motor recusaria (Decisão 6).
import { CircleCheck, Clock, LoaderCircle, Paperclip, SendHorizontal, TriangleAlert, X } from 'lucide-react'
import { type ClipboardEvent, type DragEvent, useEffect, useRef, useState } from 'react'
import type { Recibo, Sessao } from '@shared/protocolo'
import { podeEnviar } from '@shared/regras'
import { mensagemDeErro, useOrq } from '../estado'
import { nomeDoArquivo } from '../util'

const RECIBO: Record<Recibo['situacao'], string> = {
  entregue: 'Entregue: o agente começou o turno',
  'na-fila': 'Aceita pelo terminal; o agente ainda não começou o turno',
  'nao-entregue': 'Não entregue'
}

export function Compositor({ sessao }: { sessao: Sessao }) {
  const { avisar } = useOrq()
  const [texto, setTexto] = useState('')
  const [anexos, setAnexos] = useState<string[]>([])
  const [enviando, setEnviando] = useState(false)
  const [recibo, setRecibo] = useState<Recibo | null>(null)
  const [arrastando, setArrastando] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)
  const seletor = useRef<HTMLInputElement>(null)
  const pode = podeEnviar(sessao)

  useEffect(() => {
    setTexto('')
    setAnexos([])
    setRecibo(null)
  }, [sessao.id])

  useEffect(() => {
    const el = campo.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [texto])

  const juntar = (caminhos: string[]) => setAnexos((atuais) => [...new Set([...atuais, ...caminhos.filter(Boolean)])].slice(0, 10))

  async function colar(e: ClipboardEvent<HTMLTextAreaElement>) {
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

  function soltar(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setArrastando(false)
    juntar([...e.dataTransfer.files].map((f) => window.orq.caminhoDoArquivo(f)))
  }

  async function enviar() {
    if (!pode.ok || enviando || (!texto.trim() && !anexos.length)) return
    const mensagem = texto
    const lista = anexos
    setEnviando(true)
    setRecibo(null)
    setTexto('')
    setAnexos([])
    try {
      const r = await window.orq.enviar(sessao.id, mensagem, lista)
      setRecibo(r)
      if (r.situacao === 'nao-entregue') {
        // Nada é reenviado sozinho: a mensagem volta para o campo, com o motivo.
        setTexto(mensagem)
        setAnexos(lista)
      }
    } catch (erro) {
      setTexto(mensagem)
      setAnexos(lista)
      setRecibo({ situacao: 'nao-entregue', motivo: mensagemDeErro(erro) })
    } finally {
      setEnviando(false)
      campo.current?.focus()
    }
  }

  return (
    <div
      className={`compositor${arrastando ? ' arrastando' : ''}${pode.ok ? '' : ' desativado'}`}
      onDragOver={(e) => {
        if (!pode.ok) return
        e.preventDefault()
        setArrastando(true)
      }}
      onDragLeave={() => setArrastando(false)}
      onDrop={(e) => (pode.ok ? soltar(e) : e.preventDefault())}
    >
      {anexos.length > 0 && (
        <div className="anexos" aria-label="Anexos">
          {anexos.map((a) => (
            <span key={a} className="anexo" title={a}>
              <Paperclip size={12} aria-hidden />
              <span>{nomeDoArquivo(a)}</span>
              <button type="button" onClick={() => setAnexos((l) => l.filter((x) => x !== a))} aria-label={`Tirar ${nomeDoArquivo(a)}`}>
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <label className="sr" htmlFor="mensagem">
        Mensagem para a sessão
      </label>
      <textarea
        id="mensagem"
        ref={campo}
        rows={1}
        value={texto}
        disabled={!pode.ok}
        onChange={(e) => setTexto(e.target.value)}
        onPaste={(e) => void colar(e)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void enviar()
          }
        }}
        placeholder={pode.ok ? `Mensagem para ${sessao.agente}… (Enter envia, Shift+Enter quebra a linha; cole imagens aqui)` : pode.motivo}
        maxLength={20000}
      />
      <div className="compositor-base">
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
        <button type="button" className="botao fantasma icone" onClick={() => seletor.current?.click()} disabled={!pode.ok} aria-label="Anexar arquivo" title="Anexar arquivo">
          <Paperclip size={16} />
        </button>
        {recibo && (
          <span className={`recibo ${recibo.situacao}`} role="status">
            {recibo.situacao === 'entregue' && <CircleCheck size={13} aria-hidden />}
            {recibo.situacao === 'na-fila' && <Clock size={13} aria-hidden />}
            {recibo.situacao === 'nao-entregue' && <TriangleAlert size={13} aria-hidden />}
            {RECIBO[recibo.situacao]}
            {recibo.motivo ? `: ${recibo.motivo}` : ''}
          </span>
        )}
        {!recibo && pode.ok && pode.situacao === 'na-fila' && <span className="dica">A sessão está trabalhando: a mensagem entra na fila do agente.</span>}
        <span className="espaco" />
        <button type="button" className="botao primario" onClick={() => void enviar()} disabled={!pode.ok || enviando || (!texto.trim() && !anexos.length)}>
          {enviando ? <LoaderCircle size={14} className="girando" aria-hidden /> : <SendHorizontal size={14} aria-hidden />}
          Enviar
        </button>
      </div>
    </div>
  )
}
