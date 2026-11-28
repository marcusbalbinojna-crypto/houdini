// Lista das tasks da conversa no painel da direita (frente 5, Decisão 72): abertas na ordem da fila, com subir,
// descer e cancelar; concluídas e canceladas recolhidas numa linha; "Fila parada" com o botão "Seguir a fila".
// Cada clique vai ao main, que lê o registro na hora: a tela nunca grava nem calcula a ordem nova.
import { ChevronDown, ChevronRight, ChevronUp, Play, X } from 'lucide-react'
import { useState } from 'react'
import { acoesDaLinha, filaDaTask, filaParada, situacaoDe } from '@shared/fila'
import type { Sessao, SituacaoNaFila, TaskCartao } from '@shared/protocolo'
import { mensagemDeErro, useAgora, useOrq } from '../estado'
import { ROTULO_DA_SITUACAO } from '../util'

const TOM_DA_SITUACAO: Record<SituacaoNaFila, string> = {
  'a-confirmar': ' atencao',
  pendente: '',
  'em-andamento': ' ok',
  concluida: '',
  cancelada: ''
}

/** "fila · motivo" ou "paralelo · motivo", quando a task já tem modo (M4). */
export const linhaDoModo = (task: Pick<TaskCartao, 'fila' | 'criadaEm'>): string | null => {
  const { modo, motivo } = filaDaTask(task)
  return modo ? [modo, motivo].filter(Boolean).join(' · ') : null
}

type Props = {
  projetoId: string
  conversa: string
  orquestrador: Sessao | null
  abertas: TaskCartao[]
  recolhidas: TaskCartao[]
  escolhida: string | undefined
  aoEscolher(chave: string): void
}

function LinhaAberta({ task, abertas, escolhida, aoEscolher }: { task: TaskCartao; abertas: TaskCartao[]; escolhida: boolean; aoEscolher(): void }) {
  const { avisar } = useOrq()
  const [confirmando, setConfirmando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const acoes = acoesDaLinha(task, abertas)
  const situacao = situacaoDe(task)
  const modo = linhaDoModo(task)

  async function mover(direcao: 'subir' | 'descer') {
    setOcupado(true)
    try {
      const r = await window.orq.moverNaFila(task.projetoId, task.id, direcao)
      if (!r.ok) avisar(r.motivo ?? 'A ordem não mudou.', 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }

  async function cancelar() {
    setOcupado(true)
    try {
      const { aviso } = await window.orq.cancelarNaFila(task.projetoId, task.id)
      if (!aviso || aviso.aviso === 'entregue') avisar(`Task cancelada: ${task.titulo}`, 'ok')
      else if (aviso.aviso === 'pendente') avisar(`Task cancelada. O aviso ao orquestrador sai depois: ${aviso.motivo ?? 'ele não está parado'}.`, 'ok')
      else avisar(`Task cancelada, mas o orquestrador não foi avisado: ${aviso.motivo ?? ''}`, 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
      setConfirmando(false)
    }
  }

  return (
    <li className={`linha-fila${escolhida ? ' escolhida' : ''}`} data-situacao={situacao}>
      <button type="button" className="linha-fila-corpo" onClick={aoEscolher} aria-current={escolhida ? 'true' : undefined} title={task.titulo}>
        <span className={`etiqueta${TOM_DA_SITUACAO[situacao]}`}>{ROTULO_DA_SITUACAO[situacao]}</span>
        <span className="linha-fila-titulo">{task.titulo}</span>
        {modo && <span className="linha-fila-modo">{modo}</span>}
      </button>
      {confirmando ? (
        <div className="linha-fila-acoes confirmar" role="group" aria-label={`Cancelar ${task.titulo}?`}>
          <span className="dica">Cancelar?</span>
          <button type="button" className="botao pequeno atencao" disabled={ocupado} onClick={() => void cancelar()}>
            Sim
          </button>
          <button type="button" className="botao pequeno fantasma" disabled={ocupado} onClick={() => setConfirmando(false)}>
            Não
          </button>
        </div>
      ) : (
        (acoes.subir || acoes.descer || acoes.cancelar) && (
          <div className="linha-fila-acoes" role="group" aria-label={`Ações de ${task.titulo}`}>
            {situacao === 'pendente' && (
              <>
                <button type="button" className="botao pequeno icone fantasma" disabled={!acoes.subir || ocupado} onClick={() => void mover('subir')} title="Subir na fila" aria-label="Subir na fila">
                  <ChevronUp size={14} aria-hidden />
                </button>
                <button type="button" className="botao pequeno icone fantasma" disabled={!acoes.descer || ocupado} onClick={() => void mover('descer')} title="Descer na fila" aria-label="Descer na fila">
                  <ChevronDown size={14} aria-hidden />
                </button>
              </>
            )}
            {acoes.cancelar && (
              <button type="button" className="botao pequeno icone fantasma" disabled={ocupado} onClick={() => setConfirmando(true)} title="Cancelar a task" aria-label="Cancelar a task">
                <X size={14} aria-hidden />
              </button>
            )}
          </div>
        )
      )}
      {situacao === 'em-andamento' && escolhida && <span className="linha-fila-dica dica">Para cancelar, peça ao orquestrador na conversa.</span>}
    </li>
  )
}

function FilaParada({ projetoId, conversa }: { projetoId: string; conversa: string }) {
  const { avisar } = useOrq()
  const [ocupado, setOcupado] = useState(false)
  async function seguir() {
    setOcupado(true)
    try {
      const e = await window.orq.seguirFila(projetoId, conversa)
      if (e.aviso === 'entregue') avisar('O orquestrador foi avisado para seguir a fila.', 'ok')
      else avisar(`O orquestrador não foi avisado: ${e.motivo ?? ''}`, 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <div className="fila-parada" role="status">
      <span>
        <strong>Fila parada.</strong> Há task pendente e nada em andamento.
      </span>
      <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => void seguir()}>
        <Play size={13} aria-hidden />
        Seguir a fila
      </button>
    </div>
  )
}

export function FilaDaConversa({ projetoId, conversa, orquestrador, abertas, recolhidas, escolhida, aoEscolher }: Props) {
  const agora = useAgora()
  const [abertasRecolhidas, setAbertasRecolhidas] = useState(false)
  const parada = filaParada(abertas, orquestrador, agora)
  const total = abertas.length + recolhidas.length
  if (!total) return null

  return (
    <div className="fila-conversa" aria-label={`Tasks da conversa ${conversa}`}>
      {parada && <FilaParada projetoId={projetoId} conversa={conversa} />}
      {abertas.length > 0 && (
        <ol className="lista-fila">
          {abertas.map((t) => (
            <LinhaAberta key={t.chave} task={t} abertas={abertas} escolhida={t.chave === escolhida} aoEscolher={() => aoEscolher(t.chave)} />
          ))}
        </ol>
      )}
      {recolhidas.length > 0 && (
        <div className="fila-recolhidas">
          <button type="button" className="linha-recolhida" aria-expanded={abertasRecolhidas} onClick={() => setAbertasRecolhidas((v) => !v)}>
            {abertasRecolhidas ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
            <span className="linha-recolhida-num">{recolhidas.length}</span> {recolhidas.length === 1 ? 'concluída ou cancelada' : 'concluídas ou canceladas'}
          </button>
          {abertasRecolhidas && (
            <ol className="lista-fila recolhida">
              {recolhidas.map((t) => {
                const situacao = situacaoDe(t)
                return (
                  <li key={t.chave} className={`linha-fila${t.chave === escolhida ? ' escolhida' : ''}`} data-situacao={situacao}>
                    <button type="button" className="linha-fila-corpo" onClick={() => aoEscolher(t.chave)} aria-current={t.chave === escolhida ? 'true' : undefined} title={t.titulo}>
                      <span className="etiqueta">{ROTULO_DA_SITUACAO[situacao]}</span>
                      <span className="linha-fila-titulo">{t.titulo}</span>
                      {filaDaTask(t).rapida && <span className="linha-fila-modo">rápida</span>}
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}
