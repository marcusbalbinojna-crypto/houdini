// Campo de mensagem (M2) com anexos (M8): colar imagem, arrastar ou escolher arquivo.
// Desativado pelo mesmo motivo que o motor recusaria (Decisão 6). Na sessão do app, o texto vai ao terminal dela.
import { CircleCheck, Clock, LoaderCircle, SendHorizontal, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Recibo, Sessao } from '@shared/protocolo'
import { podeEnviar, podeEnviarNoApp } from '@shared/regras'
import { BotaoDeAnexar, ChipsDeAnexos, useAnexos } from '../componentes/Anexos'
import { mensagemDeErro } from '../estado'

const RECIBO: Record<Recibo['situacao'], string> = {
  entregue: 'Entregue: o agente começou o turno',
  'na-fila': 'Aceita pelo terminal; o agente ainda não começou o turno',
  'nao-entregue': 'Não entregue'
}

export function Compositor({ sessao }: { sessao: Sessao }) {
  const [texto, setTexto] = useState('')
  const { anexos, setAnexos, juntar, tirar, colar, arrastando, soltura } = useAnexos()
  const [enviando, setEnviando] = useState(false)
  const [recibo, setRecibo] = useState<Recibo | null>(null)
  const campo = useRef<HTMLTextAreaElement>(null)
  const pode = sessao.origem === 'app' ? podeEnviarNoApp(sessao) : podeEnviar(sessao)

  useEffect(() => {
    setTexto('')
    setAnexos([])
    setRecibo(null)
  }, [sessao.id, setAnexos])

  useEffect(() => {
    const el = campo.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [texto])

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
    <div className={`compositor${arrastando ? ' arrastando' : ''}${pode.ok ? '' : ' desativado'}`} {...soltura(pode.ok)}>
      <ChipsDeAnexos anexos={anexos} tirar={tirar} />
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
        <BotaoDeAnexar juntar={juntar} disabled={!pode.ok} />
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
