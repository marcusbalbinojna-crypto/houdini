// Uma linha da lista lateral: lâmpada, título, tempo e, embaixo, o papel (orquestrador, worker ou conversa),
// o aviso para o Marcus e o estado. Memoizada: só refaz quando a sessão, o tempo ou a seleção mudam.
import { BellRing, Bot, CheckCheck, MessageSquare, Moon, Network } from 'lucide-react'
import { memo } from 'react'
import type { MarcaDaSessao, Sessao } from '@shared/protocolo'
import { type Exibicao, type PapelNaLista, papelDaSessao } from '../../util'
import { Lampada } from '../basicos'

const PAPEL: Record<PapelNaLista, { rotulo: string; dica: string; Icone: typeof Network }> = {
  orquestrador: { rotulo: 'orq', dica: 'Orquestrador: conduz a task e abre os workers', Icone: Network },
  worker: { rotulo: 'worker', dica: 'Worker: executa uma parte da task do orquestrador', Icone: Bot },
  conversa: { rotulo: 'conversa', dica: 'Conversa avulsa, sem task', Icone: MessageSquare }
}

export function EtiquetaDoPapel({ papel }: { papel: PapelNaLista }) {
  const { rotulo, dica, Icone } = PAPEL[papel]
  return (
    <span className="etiqueta-papel" data-papel={papel} title={dica}>
      <Icone size={11} aria-hidden />
      {rotulo}
    </span>
  )
}

const MARCA: Record<MarcaDaSessao, { rotulo: string; Icone: typeof BellRing }> = {
  pedido: { rotulo: 'pedido', Icone: BellRing },
  decisao: { rotulo: 'decisão', Icone: BellRing },
  concluida: { rotulo: 'concluída', Icone: CheckCheck }
}

function AvisoDaMarca({ marca }: { marca: MarcaDaSessao }) {
  const { rotulo, Icone } = MARCA[marca]
  return (
    <span className="marca-aviso" data-marca={marca}>
      <Icone size={11} aria-hidden /> {rotulo}
    </span>
  )
}

type Props = {
  sessao: Sessao
  exibicao: Exibicao
  /** 0: raiz do grupo; 1: worker embaixo do orquestrador. */
  nivel: 0 | 1
  /** O orquestrador tem workers aninhados: a linha desenha o começo do trilho até eles. */
  comWorkers: boolean
  atual: boolean
  tempo: string
  aoEscolher(id: string): void
}

export const LinhaDaSessao = memo(function LinhaDaSessao({ sessao, exibicao, nivel, comWorkers, atual, tempo, aoEscolher }: Props) {
  const papel = papelDaSessao(sessao)
  const tasks = sessao.vinculo?.tasks ?? []
  const titulo = sessao.titulo || `${sessao.agente} sem título`
  // Embaixo do orquestrador, o worker repete a task dele: só o orquestrador e as linhas soltas mostram.
  const mostrarTasks = nivel === 0 && tasks.length > 0
  return (
    <button
      type="button"
      className="sessao"
      data-papel={papel}
      data-nivel={nivel}
      data-com-workers={comWorkers || undefined}
      data-adormecida={(sessao.adormecida && !exibicao.viaWorkers) || undefined}
      data-marca={sessao.marca ?? undefined}
      aria-current={atual ? 'true' : undefined}
      onClick={() => aoEscolher(sessao.id)}
      title={sessao.conversa ? `${titulo} · ${sessao.conversa}` : titulo}
    >
      <Lampada estado={exibicao.estado} rotulo={exibicao.rotulo} />
      <span className="sessao-titulo">{titulo}</span>
      <span className="sessao-tempo">{tempo}</span>
      <span className="sessao-meta">
        {sessao.marca && <AvisoDaMarca marca={sessao.marca} />}
        <EtiquetaDoPapel papel={papel} />
        {papel === 'orquestrador' && !tasks.length && <span className="sem-task">sem task</span>}
        {sessao.conversa && <span className="codigo-conversa">{sessao.conversa}</span>}
        {sessao.origem === 'orca' && (
          <span className="origem-orca" title="Sessão aberta no Orca">
            Orca
          </span>
        )}
        <span>{sessao.agente}</span>
        <span aria-hidden>·</span>
        <span className={exibicao.viaWorkers ? 'via-workers' : undefined}>{exibicao.rotulo}</span>
        {sessao.adormecida && <Moon size={11} aria-label="workspace adormecido" />}
        {mostrarTasks && (
          <>
            <span aria-hidden>·</span>
            <span className="sessao-tasks">{tasks.map((t) => t.titulo).join(', ')}</span>
          </>
        )}
      </span>
    </button>
  )
})
