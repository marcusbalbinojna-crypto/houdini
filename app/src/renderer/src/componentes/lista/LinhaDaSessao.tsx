// Uma linha da lista lateral: lâmpada, título, tempo e, embaixo, o papel (orquestrador, worker ou conversa),
// o progresso da task (orquestrador), o aviso para o Marcus e o estado com o tempo nele. Na linha de um worker, o
// título é o papel dele, a etiqueta do papel traz o modelo ("Opus 5.5 · high") e uma terceira linha discreta diz o
// resumo (resumoDoWorker.ts). Ao lado, o botão de fixar no topo, que aparece no hover (pelo teclado, a tecla F na
// linha). Memoizada: só refaz quando a sessão, o tempo ou a seleção mudam.
import { BellRing, Bot, CheckCheck, Hourglass, MessageSquare, Moon, Network, Pin, PinOff } from 'lucide-react'
import { memo } from 'react'
import type { MarcaDaSessao, Sessao } from '@shared/protocolo'
import { type Exibicao, type PapelNaLista, papelDaSessao } from '../../util'
import { Lampada } from '../basicos'
import { EtiquetaDoGasto } from '../Gasto'

const PAPEL: Record<PapelNaLista, { rotulo: string; dica: string; Icone: typeof Network }> = {
  orquestrador: { rotulo: 'orq', dica: 'Orquestrador: conduz a task e abre os workers', Icone: Network },
  worker: { rotulo: 'worker', dica: 'Worker: executa uma parte da task do orquestrador', Icone: Bot },
  conversa: { rotulo: 'conversa', dica: 'Conversa avulsa, sem task', Icone: MessageSquare }
}

/**
 * O papel em etiqueta, com ícone e texto (nunca só a cor). No worker, `modelo` toma o lugar da palavra "worker"
 * ("Opus 5.5 · high"; sem modelo conhecido, o agente), que fica para o leitor de tela e a dica.
 */
export function EtiquetaDoPapel({ papel, modelo, detalhe }: { papel: PapelNaLista; modelo?: string; detalhe?: string }) {
  const { rotulo, dica, Icone } = PAPEL[papel]
  const titulo = detalhe ? [dica, detalhe].join('\n') : dica
  return (
    <span className="etiqueta-papel" data-papel={papel} data-com-modelo={modelo ? true : undefined} title={titulo}>
      <Icone size={11} aria-hidden />
      {modelo ? (
        <>
          <span className="sr">{rotulo}: </span>
          <span className="etiqueta-papel-texto">{modelo}</span>
        </>
      ) : (
        rotulo
      )}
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

function ProgressoDaTask({ entregues, total }: { entregues: number; total: number }) {
  const texto = `${entregues} de ${total} ${total === 1 ? 'worker entregou' : 'workers entregaram'}`
  return (
    <span className="progresso-task" title={texto} data-completo={entregues === total || undefined}>
      {/* Dentro do botão da linha, o nome acessível vem do texto: a barra e o "2/3" são só visuais. */}
      <progress value={entregues} max={total} aria-hidden />
      <span aria-hidden>
        {entregues}/{total}
      </span>
      <span className="sr">{texto}</span>
    </span>
  )
}

type Props = {
  sessao: Sessao
  /** Worker de uma task: título curto (o papel), o inteiro para a dica, agente e modelo, e o resumo de agora. */
  tituloDoWorker?: string
  tituloInteiroDoWorker?: string
  detalheDoWorker?: string
  /** Modelo e effort sem o agente ("Opus 5.5 · high"), na etiqueta do papel; sem modelo conhecido, ausente. */
  modeloDoWorker?: string
  resumoDoWorker?: string
  exibicao: Exibicao
  /** O rótulo do estado como a linha mostra, com o tempo nele ("trabalhando há 12 min"). */
  rotulo: string
  /** 0: raiz do grupo; 1: worker embaixo do orquestrador. */
  nivel: 0 | 1
  /** O orquestrador tem workers aninhados: a linha desenha o começo do trilho até eles. */
  comWorkers: boolean
  atual: boolean
  tempo: string
  /** Trabalhando sem sinal novo há muito tempo (LIMITE_DE_TRAVADA_MS): destaque discreto no tempo. */
  travada: boolean
  /** Orquestrador: workers da task em curso que já entregaram, de quantos. Zero no total, sem barra. */
  entregues: number
  totalDeWorkers: number
  fixada: boolean
  aoEscolher(id: string): void
  aoFixar(id: string): void
}

export const LinhaDaSessao = memo(function LinhaDaSessao({
  sessao,
  tituloDoWorker,
  tituloInteiroDoWorker,
  detalheDoWorker,
  modeloDoWorker,
  resumoDoWorker,
  exibicao,
  rotulo,
  nivel,
  comWorkers,
  atual,
  tempo,
  travada,
  entregues,
  totalDeWorkers,
  fixada,
  aoEscolher,
  aoFixar
}: Props) {
  const papel = papelDaSessao(sessao)
  const tasks = sessao.vinculo?.tasks ?? []
  // Worker sem papel: o título já é o agente (e o modelo), então a linha de baixo não o repete.
  const tituloEhOAgente = Boolean(tituloDoWorker) && !detalheDoWorker
  const titulo = tituloDoWorker || sessao.titulo || `${sessao.agente} sem título`
  const inteiro = tituloInteiroDoWorker || titulo
  const dica = [sessao.conversa ? `${inteiro} · ${sessao.conversa}` : inteiro, resumoDoWorker].filter(Boolean).join('\n')
  // Embaixo do orquestrador, o worker repete a task dele: só o orquestrador e as linhas soltas mostram.
  const mostrarTasks = nivel === 0 && tasks.length > 0
  const fixar = fixada ? 'Desafixar do topo' : 'Fixar no topo'
  return (
    <div className="linha" data-fixada={fixada || undefined}>
      <button
        type="button"
        className="sessao"
        data-nav=""
        data-sessao={sessao.id}
        data-papel={papel}
        data-nivel={nivel}
        data-com-workers={comWorkers || undefined}
        data-adormecida={(sessao.adormecida && !exibicao.viaWorkers) || undefined}
        data-travada={travada || undefined}
        data-marca={sessao.marca ?? undefined}
        aria-current={atual ? 'true' : undefined}
        aria-keyshortcuts="F"
        onClick={() => aoEscolher(sessao.id)}
        title={dica}
      >
        <Lampada estado={exibicao.estado} rotulo={exibicao.rotulo} />
        <span className="sessao-titulo">{titulo}</span>
        <span className="sessao-tempo" title={travada ? `Trabalhando sem sinal novo ${tempo}: pode estar travada` : undefined}>
          {travada && <Hourglass size={11} aria-hidden />}
          {tempo}
          {travada && <span className="sr">, sem sinal novo, pode estar travada</span>}
        </span>
        <span className="sessao-meta">
          {sessao.marca && <AvisoDaMarca marca={sessao.marca} />}
          <EtiquetaDoPapel papel={papel} modelo={modeloDoWorker} detalhe={detalheDoWorker} />
          {totalDeWorkers > 0 && <ProgressoDaTask entregues={entregues} total={totalDeWorkers} />}
          {papel === 'orquestrador' && !tasks.length && <span className="sem-task">sem task</span>}
          {/* O modo da conversa, só na linha do orquestrador dela (M11); conversa sem modo, nada (D-008). */}
          {papel === 'orquestrador' && <EtiquetaDoGasto gasto={sessao.vinculo?.gasto} />}
          {sessao.conversa && <span className="codigo-conversa">{sessao.conversa}</span>}
          {sessao.origem === 'orca' && (
            <span className="origem-orca" title="Sessão aberta no Orca">
              Orca
            </span>
          )}
          {/* Sem o modelo na etiqueta, o agente antes do estado; com ele, o agente vai por último e encolhe primeiro. */}
          {!modeloDoWorker && !tituloEhOAgente && (
            <>
              <span>{sessao.agente}</span>
              <span aria-hidden>·</span>
            </>
          )}
          <span className={exibicao.viaWorkers ? 'sessao-estado via-workers' : 'sessao-estado'} data-estado={exibicao.estado}>
            {rotulo}
          </span>
          {sessao.adormecida && <Moon size={11} aria-label="workspace adormecido" />}
          {modeloDoWorker && (
            <>
              <span aria-hidden>·</span>
              <span className="sessao-detalhe">{sessao.agente}</span>
            </>
          )}
          {mostrarTasks && (
            <>
              <span aria-hidden>·</span>
              <span className="sessao-tasks">{tasks.map((t) => t.titulo).join(', ')}</span>
            </>
          )}
        </span>
        {resumoDoWorker && <span className="sessao-resumo">{resumoDoWorker}</span>}
      </button>
      {/* Fora do tab: a lista inteira é uma parada só no Tab. Pelo teclado, F na linha faz o mesmo. */}
      <button type="button" className="fixar" tabIndex={-1} aria-pressed={fixada} aria-label={`${fixar}: ${titulo}`} title={`${fixar} (tecla F)`} onClick={() => aoFixar(sessao.id)}>
        {fixada ? <PinOff size={13} aria-hidden /> : <Pin size={13} aria-hidden />}
      </button>
    </div>
  )
})
