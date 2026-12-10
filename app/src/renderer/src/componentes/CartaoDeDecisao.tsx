// Uma decisão do orquestrador (ou a confirmação de uma task, ou a de uma Tarefa proposta), respondida ali mesmo (M4).
import { BellRing, CalendarClock, Check, LoaderCircle, Pencil, Send, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { OPCAO_CONFIRMAR_TAREFA, OPCAO_RECUSAR_TAREFA, type PropostaDeTarefa } from '@shared/propostaDeTarefa'
import type { DecisaoCartao, TaskCartao } from '@shared/protocolo'
import { proximos } from '@shared/tarefas'
import { mensagemDeErro, useAgora, useOrq } from '../estado'
import { tempoDeIso } from '../util'
import { textoDoHorario } from './FormularioDaTarefa'

const CATEGORIA: Record<string, string> = {
  escopo: 'escopo',
  irreversivel: 'difícil de desfazer',
  tecnica: 'escolha técnica',
  'sem-fonte': 'sem resposta nos documentos'
}

type TaskDoCartao = Pick<TaskCartao, 'projetoId' | 'id' | 'titulo' | 'projeto'>

export function CartaoDeDecisao({ task, decisao }: { task: TaskDoCartao; decisao: DecisaoCartao }) {
  if (decisao.tipo === 'confirmar-tarefa' && !decisao.erro) return <CartaoDaTarefaProposta task={task} decisao={decisao} />
  return <CartaoDeDecisaoComum task={task} decisao={decisao} />
}

function CartaoDeDecisaoComum({ task, decisao }: { task: TaskDoCartao; decisao: DecisaoCartao }) {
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

/**
 * "Confirmar a Tarefa" (T14): a Tarefa programada que o orquestrador propôs, com rótulo e cor diferentes do "Confirmar
 * a task". Confirmar cria a Tarefa, já ativa, com o que o cartão mostra (ou o que o Marcus editou aqui); recusar não
 * cria nada; o texto livre volta ao orquestrador como pedido de ajuste.
 */
function CartaoDaTarefaProposta({ task, decisao }: { task: TaskDoCartao; decisao: DecisaoCartao }) {
  const { avisar } = useOrq()
  const agora = useAgora()
  const proposta = decisao.tarefa ?? null
  const [editando, setEditando] = useState(false)
  const [nome, setNome] = useState(proposta?.nome ?? '')
  const [horario, setHorario] = useState(proposta?.horario ?? '')
  const [pedido, setPedido] = useState(proposta?.pedido ?? '')
  const [livre, setLivre] = useState('')
  const [enviando, setEnviando] = useState<string | null>(null)
  const alvo = { projetoId: task.projetoId, task: task.id, id: decisao.id }
  const atual: PropostaDeTarefa | null = proposta && (editando ? { ...proposta, nome, horario, pedido } : proposta)
  const seguintes = useMemo(() => (atual ? proximos(atual.horario, new Date(), 3) : []), [atual?.horario])
  const projeto = proposta && proposta.projetoId !== task.projetoId ? proposta.projetoId : task.projeto

  async function responder(resposta: string, tarefa?: PropostaDeTarefa) {
    const texto = resposta.trim()
    if (!texto || enviando) return
    setEnviando(texto)
    try {
      const entrega = await window.orq.responderDecisao(alvo, texto, tarefa)
      if (!entrega.gravada) avisar(entrega.motivo ?? 'A resposta não foi gravada.', 'erro')
      else if (resposta === OPCAO_CONFIRMAR_TAREFA) avisar(`Tarefa criada e ativa. ${entrega.aviso === 'entregue' ? 'O orquestrador foi avisado.' : 'O aviso ao orquestrador sai quando ele parar.'}`, 'ok')
      else if (entrega.aviso === 'entregue') avisar(`Resposta gravada em ${decisao.id}; o orquestrador foi avisado.`, 'ok')
      else avisar(`Resposta gravada em ${decisao.id}. O aviso sai quando o orquestrador parar: ${entrega.motivo ?? ''}`, 'atencao')
      setLivre('')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setEnviando(null)
    }
  }

  const girando = (opcao: string) => (enviando === opcao ? <LoaderCircle size={13} className="girando" aria-hidden /> : null)

  return (
    <section className="cartao tarefa-proposta" aria-label={`Confirmar a Tarefa ${decisao.id}`}>
      <div className="cartao-cabeca">
        <CalendarClock size={14} color="var(--tarefa)" aria-hidden />
        <span className="rotulo">Confirmar a Tarefa</span>
        <span className="etiqueta mono">{decisao.id}</span>
        <span className="dica" style={{ marginLeft: 'auto' }}>
          {tempoDeIso(decisao.criadaEm, agora)}
        </span>
      </div>
      {!atual ? (
        <p className="motivo">A proposta desta Tarefa está ilegível. Recuse e peça ao orquestrador para propor de novo.</p>
      ) : (
        <dl className="proposta-tarefa">
          <dt>Nome</dt>
          <dd>
            {editando ? (
              <input aria-label="Nome da Tarefa" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} disabled={Boolean(enviando)} />
            ) : (
              <b>{atual.nome}</b>
            )}
          </dd>
          <dt>Projeto</dt>
          <dd>{projeto}</dd>
          <dt>Horário</dt>
          <dd>
            {editando ? (
              <input aria-label="Horário (cron de 5 campos)" className="mono" value={horario} onChange={(e) => setHorario(e.target.value)} disabled={Boolean(enviando)} />
            ) : (
              <span className="mono">{atual.horario}</span>
            )}
            <span className="dica"> Próximos: {seguintes.length ? seguintes.map(textoDoHorario).join(' · ') : 'nenhum'}</span>
          </dd>
          <dt>Pedido</dt>
          <dd>
            {editando ? (
              <textarea aria-label="Pedido da Tarefa" value={pedido} onChange={(e) => setPedido(e.target.value)} rows={4} maxLength={20_000} disabled={Boolean(enviando)} />
            ) : (
              <p className="pedido">{atual.pedido}</p>
            )}
          </dd>
          <dt>Computer use</dt>
          <dd>{atual.computerUse ? `sim · ${atual.apps.length ? atual.apps.map((a) => a.nome).join(', ') : 'sem apps na lista'}` : 'não'}</dd>
        </dl>
      )}
      {atual && <p className="dica">Confirmada, a Tarefa já fica ativa. Gasto, tempo máximo e atalhos ficam no padrão; mude depois na tela Tarefas.</p>}
      <div className="linha-acoes">
        {atual && (
          <button type="button" className="botao primario" disabled={Boolean(enviando)} onClick={() => void responder(OPCAO_CONFIRMAR_TAREFA, atual)}>
            {girando(OPCAO_CONFIRMAR_TAREFA) ?? <Check size={14} aria-hidden />}
            {editando ? 'Confirmar com as mudanças' : OPCAO_CONFIRMAR_TAREFA}
          </button>
        )}
        {proposta && (
          <button
            type="button"
            className="botao fantasma"
            disabled={Boolean(enviando)}
            onClick={() => {
              if (editando) {
                setNome(proposta.nome)
                setHorario(proposta.horario)
                setPedido(proposta.pedido)
              }
              setEditando(!editando)
            }}
          >
            {editando ? <X size={14} aria-hidden /> : <Pencil size={14} aria-hidden />}
            {editando ? 'Desfazer as mudanças' : 'Editar antes'}
          </button>
        )}
        <button type="button" className="botao" disabled={Boolean(enviando)} onClick={() => void responder(OPCAO_RECUSAR_TAREFA)}>
          {girando(OPCAO_RECUSAR_TAREFA)}
          {OPCAO_RECUSAR_TAREFA}
        </button>
      </div>
      <form
        className="resposta-livre"
        onSubmit={(e) => {
          e.preventDefault()
          void responder(livre)
        }}
      >
        <label className="sr" htmlFor={`livre-${task.id}-${decisao.id}`}>
          Pedir ajuste ao orquestrador
        </label>
        <input
          id={`livre-${task.id}-${decisao.id}`}
          value={livre}
          onChange={(e) => setLivre(e.target.value)}
          placeholder="Ou peça um ajuste ao orquestrador (nada é criado)…"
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
