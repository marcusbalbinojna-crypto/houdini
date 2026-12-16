// Uma linha da lista lateral, enxuta (pedido do Marcus, 28/11): na primeira, lâmpada, logo da provedora da IA,
// título e tempo; na segunda, só o que pede olho: o aviso para o Marcus, o progresso da task e o modo de gasto quando
// não é o Padrão (orquestrador), ou o resumo do worker (resumoDoWorker.ts). Papel, modelo, agente, código da conversa,
// estado escrito e tasks ficam na dica e no painel; o estado se lê pela cor da lâmpada. Ao lado, o botão de fixar no
// topo, que aparece no hover (pelo teclado, a tecla F na linha). O botão direito (ou Shift+F10) abre o menu da sessão,
// que a ListaDeSessoes monta (MenuDaSessao). No grupo Fixadas, o logo do projeto antes do título e o nome dele na
// dica. Memoizada pelo conteúdo (iguais): só refaz quando a sessão, o tempo ou a seleção mudam de fato; o retrato chega
// inteiro a cada evento, com a sessão e a exibição em objetos novos, e por referência o memo nunca segurava.
import { BellRing, CalendarClock, CheckCheck, Hourglass, Pin, PinOff } from 'lucide-react'
import { memo } from 'react'
import type { MarcaDaSessao, Sessao } from '@shared/protocolo'
import { iguais } from '../../iguais'
import { type Exibicao, type PapelNaLista, papelDaSessao } from '../../util'
import { Lampada } from '../basicos'
import { EtiquetaDoGasto } from '../Gasto'
import { EtiquetaDoOpencode } from '../ModoOpencode'
import { LogoDaProvedora } from '../LogoDaProvedora'
import { LogoDoProjeto } from '../LogoDoProjeto'

const DICA_DO_PAPEL: Record<PapelNaLista, string> = {
  orquestrador: 'Orquestrador: conduz a task e abre os workers',
  worker: 'Worker: executa uma parte da task do orquestrador',
  conversa: 'Conversa avulsa, sem task'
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
  /** Só no grupo Fixadas, onde a linha está fora do grupo do projeto: o nome e o logo (sem logo, as iniciais). */
  projeto?: string
  logoDoProjeto?: string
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
  projeto,
  logoDoProjeto,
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
  const titulo = tituloDoWorker || sessao.titulo || `${sessao.agente} sem título`
  const inteiro = tituloInteiroDoWorker || titulo
  // O que saiu da linha vai para a dica: papel, modelo/agente, código, estado, tasks e o resumo inteiro.
  const estado = [rotulo, sessao.adormecida && 'workspace adormecido'].filter(Boolean).join(' · ')
  const dica = [
    sessao.conversa ? `${inteiro} · ${sessao.conversa}` : inteiro,
    projeto && `Projeto: ${projeto}`,
    sessao.papelNoApp === 'tarefa' ? 'Tarefa programada: aberta pelo relógio das Tarefas, sem task nem branch' : DICA_DO_PAPEL[papel],
    detalheDoWorker || [sessao.agente, modeloDoWorker].filter(Boolean).join(' · '),
    estado,
    nivel === 0 && tasks.length > 0 ? `Task: ${tasks.map((t) => t.titulo).join(', ')}` : '',
    resumoDoWorker
  ]
    .filter(Boolean)
    .join('\n')
  // Gasto só quando foge do comum: o Padrão não ganha etiqueta.
  const gasto = papel === 'orquestrador' && sessao.vinculo?.gasto !== 'padrao' ? sessao.vinculo?.gasto : undefined
  // O Modo OpenCode aparece sempre que ligado, como a etiqueta do gasto fora do Padrão.
  const opencode = papel === 'orquestrador' && sessao.vinculo?.opencode === true
  const semTask = papel === 'orquestrador' && !tasks.length
  const temMeta = Boolean(sessao.marca || totalDeWorkers > 0 || semTask || gasto || opencode || sessao.origem === 'orca')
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
        data-tarefa={sessao.papelNoApp === 'tarefa' || undefined}
        aria-current={atual ? 'true' : undefined}
        aria-keyshortcuts="F Shift+F10"
        onClick={() => aoEscolher(sessao.id)}
        title={dica}
      >
        <Lampada estado={exibicao.estado} rotulo={exibicao.rotulo} />
        <span className="sessao-titulo">
          {projeto && <LogoDoProjeto projeto={{ nome: projeto, logo: logoDoProjeto ?? null }} />}
          <LogoDaProvedora agente={sessao.agente} />
          {sessao.papelNoApp === 'tarefa' && <CalendarClock size={12} className="icone-tarefa" aria-label="Tarefa programada" />}
          {titulo}
        </span>
        <span className="sessao-tempo" title={travada ? `Trabalhando sem sinal novo ${tempo}: pode estar travada` : undefined}>
          {travada && <Hourglass size={11} aria-hidden />}
          {tempo}
          {travada && <span className="sr">, sem sinal novo, pode estar travada</span>}
        </span>
        {/* O estado escrito, só para o leitor de tela: na tela, a cor da lâmpada e a dica. */}
        <span className="sr">, {estado}</span>
        {temMeta && (
          <span className="sessao-meta">
            {sessao.marca && <AvisoDaMarca marca={sessao.marca} />}
            {totalDeWorkers > 0 && <ProgressoDaTask entregues={entregues} total={totalDeWorkers} />}
            {semTask && <span className="sem-task">sem task</span>}
            {/* O modo da conversa, só na linha do orquestrador dela (M11), e só quando não é o Padrão. */}
            <EtiquetaDoGasto gasto={gasto} />
            <EtiquetaDoOpencode ligado={opencode} />
            {sessao.origem === 'orca' && (
              <span className="origem-orca" title="Sessão aberta no Orca">
                Orca
              </span>
            )}
          </span>
        )}
        {resumoDoWorker && <span className="sessao-resumo">{resumoDoWorker}</span>}
      </button>
      {/* Fora do tab: a lista inteira é uma parada só no Tab. Pelo teclado, F na linha faz o mesmo. */}
      <button type="button" className="fixar" tabIndex={-1} aria-pressed={fixada} aria-label={`${fixar}: ${titulo}`} title={`${fixar} (tecla F)`} onClick={() => aoFixar(sessao.id)}>
        {fixada ? <PinOff size={13} aria-hidden /> : <Pin size={13} aria-hidden />}
      </button>
    </div>
  )
}, iguais)
