// Uma decisão do orquestrador (ou a confirmação de uma task), respondida ali mesmo (M4).
import { BellRing, Check, LoaderCircle, Send } from 'lucide-react'
import { useState } from 'react'
import type { DecisaoCartao, TaskCartao } from '@shared/protocolo'
import { mensagemDeErro, useAgora, useOrq } from '../estado'
import { tempoDeIso } from '../util'

const CATEGORIA: Record<string, string> = {
  escopo: 'escopo',
  irreversivel: 'difícil de desfazer',
  tecnica: 'escolha técnica',
  'sem-fonte': 'sem resposta nos documentos'
}

export function CartaoDeDecisao({ task, decisao }: { task: Pick<TaskCartao, 'projetoId' | 'id' | 'titulo' | 'projeto'>; decisao: DecisaoCartao }) {
  const { avisar } = useOrq()
  const agora = useAgora()
  const [livre, setLivre] = useState('')
  const [enviando, setEnviando] = useState<string | null>(null)
  const confirmacao = decisao.tipo === 'confirmar-task'
  const alvo = { projetoId: task.projetoId, task: task.id, id: decisao.id }

  async function responder(resposta: string) {
    const texto = resposta.trim()
    if (!texto || enviando) return
    setEnviando(texto)
    try {
      const entrega = await window.orq.responderDecisao(alvo, texto)
      if (!entrega.gravada) avisar(entrega.motivo ?? 'A resposta não foi gravada.', 'erro')
      else if (entrega.aviso === 'entregue') avisar(`Resposta gravada em ${decisao.id}; o orquestrador foi avisado.`, 'ok')
      else avisar(`Resposta gravada em ${decisao.id}. O aviso sai quando o orquestrador parar: ${entrega.motivo ?? ''}`, 'atencao')
      setLivre('')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setEnviando(null)
    }
  }

  if (decisao.erro) {
    return (
      <div className="cartao">
        <div className="cartao-cabeca">
          <span className="etiqueta erro">{decisao.id}</span>
          <span className="motivo">Arquivo de decisão ilegível: {decisao.erro}</span>
        </div>
      </div>
    )
  }

  return (
    <section className="cartao atencao" aria-label={`${confirmacao ? 'Confirmação' : 'Decisão'} ${decisao.id}`}>
      <div className="cartao-cabeca">
        <BellRing size={14} color="var(--esperando)" aria-hidden />
        <span className="rotulo">{confirmacao ? 'Confirmar a task' : 'Decisão do orquestrador'}</span>
        <span className="etiqueta mono">{decisao.id}</span>
        {!confirmacao && decisao.categoria && <span className="etiqueta">{CATEGORIA[decisao.categoria] ?? decisao.categoria}</span>}
        <span className="dica" style={{ marginLeft: 'auto' }}>
          {tempoDeIso(decisao.criadaEm, agora)}
        </span>
      </div>
      <p className="pergunta">{decisao.pergunta}</p>
      {decisao.origem && <p className="dica" style={{ margin: '-4px 0 10px' }}>Quem perguntou: {decisao.origem}</p>}
      <div className="opcoes">
        {decisao.opcoes.map((opcao, i) => (
          <button key={opcao} type="button" className="opcao" disabled={Boolean(enviando)} onClick={() => void responder(opcao)}>
            <span className="tecla">{enviando === opcao ? <LoaderCircle size={13} className="girando" /> : confirmacao ? <Check size={13} /> : i + 1}</span>
            <span>{opcao}</span>
          </button>
        ))}
      </div>
      <form
        className="resposta-livre"
        onSubmit={(e) => {
          e.preventDefault()
          void responder(livre)
        }}
      >
        <label className="sr" htmlFor={`livre-${task.id}-${decisao.id}`}>
          {confirmacao ? 'Pedir ajuste no entendimento' : 'Outra resposta'}
        </label>
        <input
          id={`livre-${task.id}-${decisao.id}`}
          value={livre}
          onChange={(e) => setLivre(e.target.value)}
          placeholder={confirmacao ? 'Ou escreva o ajuste no entendimento…' : 'Ou escreva outra resposta…'}
          maxLength={4000}
          disabled={Boolean(enviando)}
        />
        <button type="submit" className="botao" disabled={!livre.trim() || Boolean(enviando)}>
          <Send size={14} aria-hidden />
          Responder
        </button>
      </form>
    </section>
  )
}

/** Decisão já respondida: mostra a resposta e, se o aviso ainda não saiu, deixa avisar de novo. */
export function DecisaoRespondida({
  task,
  decisao
}: {
  task: Pick<TaskCartao, 'projetoId' | 'id' | 'orquestradorEstado'>
  decisao: DecisaoCartao
}) {
  const { avisar } = useOrq()
  const [enviando, setEnviando] = useState(false)
  async function reavisar() {
    setEnviando(true)
    try {
      const entrega = await window.orq.reavisarDecisao({ projetoId: task.projetoId, task: task.id, id: decisao.id })
      if (entrega.aviso === 'entregue') avisar('Orquestrador avisado.', 'ok')
      else avisar(entrega.motivo ?? 'O aviso ficou pendente.', 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setEnviando(false)
    }
  }
  return (
    <div className="respondida">
      <span className="mono">{decisao.id}</span> · {decisao.pergunta}
      <div style={{ marginTop: 4 }}>
        Resposta: <b>{decisao.resposta}</b>
      </div>
      {!decisao.avisadaEm && task.orquestradorEstado === 'working' && (
        <div className="linha-acoes" style={{ marginTop: 6 }}>
          <span className="etiqueta">aviso na fila</span>
          <span className="motivo">sai sozinho quando o orquestrador parar</span>
        </div>
      )}
      {!decisao.avisadaEm && task.orquestradorEstado !== 'working' && (
        <div className="linha-acoes" style={{ marginTop: 6 }}>
          <span className="etiqueta atencao">aviso pendente</span>
          {decisao.esperaDoAviso && <span className="motivo">{decisao.esperaDoAviso.motivo}</span>}
          <button type="button" className="botao pequeno" onClick={() => void reavisar()} disabled={enviando}>
            Avisar de novo
          </button>
        </div>
      )}
    </div>
  )
}
