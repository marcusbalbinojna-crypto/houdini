// Quadro (M6): tasks de todos os projetos em colunas por andamento; projeto e fase do SDD como etiquetas. A pendente
// na fila da conversa tem coluna própria, na ordem da fila; a task rápida vira um cartão de uma linha (frente 5).
import { BellRing, MessagesSquare, Workflow } from 'lucide-react'
import { useMemo, useState } from 'react'
import { COLUNAS } from '@shared/andamento'
import { filaDaTask } from '@shared/fila'
import type { Andamento, ConversaSemTask, ProjetoNaTela, TaskCartao } from '@shared/protocolo'
import { Lampada } from '../componentes/basicos'
import { EtiquetaDoGasto } from '../componentes/Gasto'
import { EtiquetaDoOpencode } from '../componentes/ModoOpencode'
import { LogoDoProjeto } from '../componentes/LogoDoProjeto'
import { useAgora, useOrq } from '../estado'
import { tempoDeIso } from '../util'
import { linhaDoModo } from '../componentes/FilaDaConversa'
import { ResumoDoAgora } from './PainelDaTask'

/** Etiqueta do projeto num cartão: o logo (ou as iniciais) antes do nome. */
function EtiquetaDoProjeto({ projetoId, nome, projetos }: { projetoId: string; nome: string; projetos: ProjetoNaTela[] | undefined }) {
  return (
    <span className="etiqueta projeto" title={nome}>
      <LogoDoProjeto projeto={projetos?.find((p) => p.id === projetoId)} nome={nome} />
      <span className="etiqueta-texto">{nome}</span>
    </span>
  )
}

function CartaoTask({ task }: { task: TaskCartao }) {
  const { estado, irPara } = useOrq()
  const pendentes = task.decisoes.filter((d) => !d.resposta && !d.erro).length
  const semAviso = task.decisoes.filter((d) => d.resposta && !d.avisadaEm).length
  const orquestradorAberto = Boolean(task.orquestrador && estado?.sessoes.some((s) => s.id === task.orquestrador))
  const abrir = () => (orquestradorAberto ? irPara({ tela: 'conversas', sessao: task.orquestrador }) : irPara({ tela: 'fluxo', task: task.chave }))
  return (
    <article className={`cartao-task${task.andamento === 'esperando' || task.andamento === 'a-confirmar' ? ' atencao' : ''}`}>
      <div className="linha">
        <EtiquetaDoProjeto projetoId={task.projetoId} nome={task.projeto} projetos={estado?.projetos} />
        {task.fase && (
          <span className="etiqueta fase" title={`Fase do SDD: ${task.fase}`}>
            SDD · {task.fase}
          </span>
        )}
        <EtiquetaDoGasto gasto={task.gasto} />
        <EtiquetaDoOpencode ligado={task.opencode} />
      </div>
      <button type="button" onClick={abrir} style={{ all: 'unset', cursor: 'pointer' }} aria-label={`Abrir ${task.titulo}`}>
        <h3>{task.titulo}</h3>
      </button>
      {task.andamento === 'na-fila' && linhaDoModo(task) && <span className="modo-fila">{linhaDoModo(task)}</span>}
      {task.erro ? (
        <span className="motivo">{task.erro}</span>
      ) : task.resumoDoAgora ? (
        <ResumoDoAgora task={task} compacto />
      ) : (
        <span className="pedido">{task.pedido}</span>
      )}
      <div className="linha">
        <span className="lampadas" title="Orquestrador e workers">
          <Lampada estado={orquestradorAberto ? (task.orquestradorEstado ?? 'fechada') : 'fechada'} rotulo="orquestrador" />
          {task.workers.map((w) => (
            <Lampada key={w.chave} estado={w.entrega && w.estado !== 'working' ? 'feito' : w.estado} rotulo={`worker ${w.agente}`} />
          ))}
        </span>
        {task.workers.length > 0 && <span>{task.workers.length === 1 ? '1 worker' : `${task.workers.length} workers`}</span>}
        {pendentes > 0 && (
          <span className="etiqueta atencao">
            <BellRing size={11} aria-hidden /> {pendentes} {pendentes === 1 ? 'decisão' : 'decisões'}
          </span>
        )}
        {semAviso > 0 &&
          (task.orquestradorEstado === 'working' ? (
            <span className="etiqueta" title="O orquestrador está trabalhando; o aviso da resposta sai sozinho quando ele parar">
              aviso na fila
            </span>
          ) : (
            <span className="etiqueta atencao" title="Você respondeu; o orquestrador ainda não recebeu o aviso da resposta">
              aviso pendente
            </span>
          ))}
      </div>
      {task.estrategia && (
        <div className="linha" title={`Estratégia: ${task.estrategia.rotulo}`}>
          {task.estrategia.rotulo}
        </div>
      )}
      <div className="acoes">
        {orquestradorAberto && (
          <button type="button" className="botao pequeno" onClick={() => irPara({ tela: 'conversas', sessao: task.orquestrador })} title="Abrir a conversa com o orquestrador">
            <MessagesSquare size={13} aria-hidden />
            Conversa
          </button>
        )}
        <button type="button" className="botao pequeno fantasma" onClick={() => irPara({ tela: 'fluxo', task: task.chave })} title="Ver o mapa da task: orquestrador e workers">
          <Workflow size={13} aria-hidden />
          Fluxo
        </button>
      </div>
    </article>
  )
}

/** Pergunta ou consulta respondida no mesmo turno (Q1): uma linha em "Concluída", que abre a conversa. */
function CartaoRapido({ task }: { task: TaskCartao }) {
  const { estado, irPara } = useOrq()
  const orquestradorAberto = Boolean(task.orquestrador && estado?.sessoes.some((s) => s.id === task.orquestrador))
  return (
    <button
      type="button"
      className="cartao-task rapida"
      onClick={() => (orquestradorAberto ? irPara({ tela: 'conversas', sessao: task.orquestrador }) : irPara({ tela: 'fluxo', task: task.chave }))}
      title={`${task.titulo} · ${task.projeto}`}
    >
      <span className="etiqueta">rápida</span>
      <span className="titulo-rapida">{task.titulo}</span>
    </button>
  )
}

function CartaoSemTask({ conversa }: { conversa: ConversaSemTask }) {
  const { estado, irPara } = useOrq()
  const agora = useAgora()
  return (
    <article className="cartao-task">
      <div className="linha">
        <EtiquetaDoProjeto projetoId={conversa.projetoId} nome={conversa.projeto} projetos={estado?.projetos} />
        <span className="etiqueta atencao">ainda sem task</span>
        <EtiquetaDoGasto gasto={conversa.gasto} />
        <EtiquetaDoOpencode ligado={conversa.opencode} />
      </div>
      <span className="pedido">{conversa.pedido || conversa.id}</span>
      <div className="linha">
        <span className="mono">{conversa.id}</span>
        <span>{tempoDeIso(conversa.iniciadaEm, agora)}</span>
      </div>
      {conversa.sessao && (
        <div className="acoes">
          <button type="button" className="botao pequeno" onClick={() => irPara({ tela: 'conversas', sessao: conversa.sessao })}>
            <MessagesSquare size={13} aria-hidden />
            Conversa
          </button>
        </div>
      )}
    </article>
  )
}

export function Quadro() {
  const { estado } = useOrq()
  const [projeto, setProjeto] = useState('')
  const tasks = useMemo(() => (estado?.tasks ?? []).filter((t) => !projeto || t.projetoId === projeto), [estado?.tasks, projeto])
  const conversas = (estado?.conversas ?? []).filter((c) => !projeto || c.projetoId === projeto)
  // "Na fila" vai na ordem da fila (a próxima no topo); as outras, da mais nova para a mais velha.
  const porColuna = (andamento: Andamento) =>
    tasks
      .filter((t) => t.andamento === andamento)
      .sort((a, b) => (andamento === 'na-fila' ? filaDaTask(a).ordem - filaDaTask(b).ordem : b.criadaEm > a.criadaEm ? 1 : -1))
  const projetosComTask = (estado?.projetos ?? []).filter((p) => (estado?.tasks ?? []).some((t) => t.projetoId === p.id) || (estado?.conversas ?? []).some((c) => c.projetoId === p.id))

  return (
    <div className="quadro">
      <div className="quadro-barra">
        <span className="rotulo">Tasks de todos os projetos</span>
        {/* Quadro vazio: diz de onde vêm as tasks em vez de seis colunas com "Nada aqui" sem explicação. */}
        {!(estado?.tasks ?? []).length && !(estado?.conversas ?? []).length && (
          <span className="dica">Nenhuma task ainda. Abra uma Nova conversa (Ctrl+N) e peça algo: a task aparece aqui.</span>
        )}
        <label className="sr" htmlFor="filtro-projeto">
          Filtrar por projeto
        </label>
        <select id="filtro-projeto" value={projeto} onChange={(e) => setProjeto(e.target.value)} style={{ marginLeft: 'auto' }}>
          <option value="">Todos os projetos</option>
          {projetosComTask.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </select>
      </div>
      <div className="colunas">
        {COLUNAS.map(({ andamento, titulo }) => {
          const lista = porColuna(andamento)
          const extra = andamento === 'a-confirmar' ? conversas : []
          return (
            <section key={andamento} className={`coluna-quadro${andamento === 'esperando' && lista.length ? ' destaque' : ''}`} aria-label={titulo}>
              <header>
                <span className="rotulo">{titulo}</span>
                <span className="contador">{lista.length + extra.length}</span>
              </header>
              <div className="cartoes">
                {extra.map((c) => (
                  <CartaoSemTask key={c.chave} conversa={c} />
                ))}
                {lista.map((t) => (filaDaTask(t).rapida ? <CartaoRapido key={t.chave} task={t} /> : <CartaoTask key={t.chave} task={t} />))}
                {!lista.length && !extra.length && <span className="dica" style={{ padding: 6 }}>Nada aqui.</span>}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
