// Direita da tela de Conversas: a task da sessão escolhida (estratégia, workers, decisões, eventos).
import { GitBranch, Play, Repeat, Workflow } from 'lucide-react'
import { useEffect, useState } from 'react'
import { rotuloDoEffort, rotuloDoModelo } from '@shared/modelos'
import type { Sessao, TaskCartao } from '@shared/protocolo'
import { CartaoDeDecisao, DecisaoRespondida } from '../componentes/CartaoDeDecisao'
import { Lampada } from '../componentes/basicos'
import { mensagemDeErro, useAgora, useOrq } from '../estado'
import { ROTULO_DO_ANDAMENTO, ROTULO_DO_ESTADO, estadoVisivel, rotuloDoWorker, tasksDaSessao, tempoDeIso } from '../util'

const TIPO_DO_EVENTO: Record<string, string> = {
  'task-proposta': 'task proposta',
  'task-confirmada': 'task confirmada',
  'task-concluida': 'task concluída',
  estrategia: 'estratégia',
  fase: 'fase',
  'worker-iniciado': 'worker iniciado',
  'worker-entrega': 'worker entregou',
  'worker-terminou': 'worker parou',
  'worker-movido': 'worker movido',
  'pergunta-respondida': 'pergunta respondida',
  'decisao-criada': 'decisão criada',
  'decisao-respondida': 'você respondeu',
  permissao: 'permissão',
  sessao: 'sessão',
  nota: 'nota',
  agora: 'resumo do agora'
}

/**
 * O que está acontecendo agora na task, escrito pelo orquestrador, com a hora da última atualização.
 * Task sem resumo não mostra nada aqui: o cartão e o painel seguem como eram.
 */
export function ResumoDoAgora({ task, compacto = false }: { task: TaskCartao; compacto?: boolean }) {
  const agora = useAgora()
  const resumo = task.resumoDoAgora
  if (!resumo) return null
  const quando = tempoDeIso(resumo.em, agora)
  const hora = resumo.em && !Number.isNaN(Date.parse(resumo.em)) ? new Date(resumo.em).toLocaleString('pt-BR') : ''
  return (
    <div className={`resumo-agora${compacto ? ' compacto' : ''}`}>
      <p className="texto">{resumo.texto}</p>
      {quando && (
        <span className="quando" title={hora ? `Atualizado em ${hora}` : undefined}>
          {quando === 'agora' ? 'atualizado agora' : `atualizado ${quando}`}
        </span>
      )}
    </div>
  )
}

function TrocarEstrategia({ task }: { task: TaskCartao }) {
  const { estado, avisar } = useOrq()
  const [nome, setNome] = useState(task.estrategia?.nome ?? '')
  const [enviando, setEnviando] = useState(false)
  useEffect(() => setNome(task.estrategia?.nome ?? ''), [task.estrategia?.nome])
  if (task.estado !== 'confirmada') return null
  async function trocar() {
    setEnviando(true)
    try {
      const e = await window.orq.trocarEstrategia(task.projetoId, task.id, nome)
      if (e.aviso === 'entregue') avisar('Estratégia trocada; o orquestrador foi avisado.', 'ok')
      else avisar(`Estratégia gravada, mas o orquestrador não foi avisado: ${e.motivo ?? ''}`, 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setEnviando(false)
    }
  }
  return (
    <div className="trocar">
      <label className="sr" htmlFor={`estrategia-${task.chave}`}>
        Trocar estratégia
      </label>
      <select id={`estrategia-${task.chave}`} value={nome} onChange={(e) => setNome(e.target.value)}>
        {!task.estrategia && <option value="">Escolha…</option>}
        {(estado?.estrategias ?? []).map((e) => (
          <option key={e.nome} value={e.nome}>
            {e.rotulo}
          </option>
        ))}
      </select>
      <button type="button" className="botao pequeno" disabled={!nome || nome === task.estrategia?.nome || enviando} onClick={() => void trocar()}>
        <Repeat size={13} aria-hidden />
        Trocar
      </button>
    </div>
  )
}

/**
 * A conversa da task foi aberta no app e a sessão do Claude Code dela não está em terminal vivo (o app saiu, ou um
 * /clear trocou a sessão do terminal, AT-T14): oferece retomá-la. Nada é retomado sozinho.
 */
function RetomarOrquestrador({ task }: { task: TaskCartao }) {
  const { irPara, avisar } = useOrq()
  const [ocupado, setOcupado] = useState(false)
  async function retomar() {
    setOcupado(true)
    try {
      const { sessao } = await window.orq.retomarOrquestrador(task.projetoId, task.id)
      irPara({ tela: 'conversas', sessao })
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <div className="estrategia" role="status">
      <strong>O orquestrador desta task não está aberto.</strong>
      <div className="motivo-estrategia">Os avisos de decisão ficam na fila até ele voltar. Retomar reabre a conversa dele num terminal do app.</div>
      <div className="linha-acoes">
        <button type="button" className="botao pequeno primario" onClick={() => void retomar()} disabled={ocupado}>
          <Play size={13} aria-hidden />
          Retomar o orquestrador
        </button>
      </div>
    </div>
  )
}

export function DetalheDaTask({ task, mostrarCartoes = true }: { task: TaskCartao; mostrarCartoes?: boolean }) {
  const { estado, irPara } = useOrq()
  const agora = useAgora()
  const pendentes = task.decisoes.filter((d) => !d.resposta && !d.erro)
  const respondidas = task.decisoes.filter((d) => d.resposta)
  const comAvisoPendente = respondidas.filter((d) => !d.avisadaEm)
  const recentes = [...comAvisoPendente, ...respondidas.filter((d) => d.avisadaEm).slice(-3).reverse()]
  const vivas = new Set((estado?.sessoes ?? []).map((s) => s.id))

  if (task.erro) {
    return (
      <div className="painel-task">
        <h2>{task.titulo}</h2>
        <p className="motivo">{task.erro}</p>
      </div>
    )
  }

  return (
    <div className="painel-task">
      <div className="secao">
        <div className="linha-etiquetas">
          <span className={`etiqueta${task.andamento === 'esperando' ? ' atencao' : task.andamento === 'em-andamento' ? ' ok' : ''}`}>{ROTULO_DO_ANDAMENTO[task.andamento]}</span>
          <span className="etiqueta projeto">{task.projeto}</span>
          {task.fase && <span className="etiqueta fase">SDD · {task.fase}</span>}
        </div>
        <h2>{task.titulo}</h2>
        <div className="linha-acoes" style={{ marginTop: 0 }}>
          <button type="button" className="botao pequeno" onClick={() => irPara({ tela: 'fluxo', task: task.chave })}>
            <Workflow size={13} aria-hidden />
            Ver fluxo
          </button>
          {task.orquestrador && vivas.has(task.orquestrador) && (
            <button type="button" className="botao pequeno fantasma" onClick={() => irPara({ tela: 'conversas', sessao: task.orquestrador })}>
              Conversa do orquestrador
            </button>
          )}
        </div>
        {task.orquestradorRetomavel && <RetomarOrquestrador task={task} />}
      </div>

      {task.resumoDoAgora && (
        <div className="secao">
          <span className="rotulo">Agora</span>
          <ResumoDoAgora task={task} />
        </div>
      )}

      {mostrarCartoes && pendentes.length > 0 && (
        <div className="secao">
          <span className="rotulo">Esperando você</span>
          {pendentes.map((d) => (
            <CartaoDeDecisao key={d.id} task={task} decisao={d} />
          ))}
        </div>
      )}

      <div className="secao">
        <span className="rotulo">Estratégia</span>
        <div className="estrategia">
          <strong>{task.estrategia?.rotulo ?? (task.estado === 'proposta' ? 'Escolhida depois da confirmação' : 'Ainda não escolhida')}</strong>
          {task.estrategia?.motivo && <div className="motivo-estrategia">{task.estrategia.motivo}</div>}
          <TrocarEstrategia task={task} />
        </div>
      </div>

      <div className="secao">
        <span className="rotulo">Pedido</span>
        <p>{task.pedido}</p>
        {task.criterios.length > 0 && (
          <ul className="criterios" aria-label="Critérios de aceite">
            {task.criterios.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="secao">
        <span className="rotulo">
          Workers <span className="contador">{task.workers.length}</span>
        </span>
        {!task.workers.length && <p className="dica">Nenhum worker registrado.</p>}
        <div className="workers">
          {task.workers.map((w) => {
            const aberta = w.sessao !== null && vivas.has(w.sessao)
            return (
              <button key={w.chave} type="button" className="worker" disabled={!aberta} onClick={() => aberta && irPara({ tela: 'conversas', sessao: w.sessao })}>
                <Lampada estado={w.entrega && w.estado !== 'working' ? 'feito' : w.estado} rotulo={rotuloDoWorker(w.estado)} />
                <span className="worker-nome">
                  {w.agente}
                  {/* Modelo e effort do worker (Decisões 37 e 41); o id completo na dica (S2). Worker do Orca: nada. */}
                  {w.modelo && (
                    <>
                      <span className="worker-modelo" title={w.modelo.id ?? 'o modelo da configuração do Claude Code'}>
                        {rotuloDoModelo(w.modelo.id)}
                      </span>
                      <span className="worker-effort">{rotuloDoEffort(w.modelo.effort)}</span>
                    </>
                  )}
                </span>
                <span className="dica">{w.entrega ? w.entrega.status : rotuloDoWorker(w.estado)}</span>
                <span className="worker-resumo">{w.entrega?.resumo || w.resumo}</span>
                {w.modelo?.motivo && <span className="worker-motivo">{w.modelo.motivo}</span>}
              </button>
            )
          })}
        </div>
      </div>

      {recentes.length > 0 && (
        <div className="secao">
          <span className="rotulo">Decisões respondidas</span>
          {recentes.map((d) => (
            <DecisaoRespondida key={d.id} task={task} decisao={d} />
          ))}
        </div>
      )}

      <div className="secao">
        <span className="rotulo">Eventos</span>
        <ol className="eventos">
          {[...task.eventos]
            .reverse()
            .slice(0, 14)
            .map((e, i) => (
              <li key={`${e.em}-${i}`} className="evento" data-ator={e.ator}>
                <span className="tipo">{TIPO_DO_EVENTO[e.tipo] ?? e.tipo}</span>
                <span className="quando">{tempoDeIso(e.em, agora)}</span>
                {e.texto && <span className="texto">{e.texto}</span>}
              </li>
            ))}
        </ol>
      </div>
    </div>
  )
}

export function PainelDaTask({ sessao }: { sessao: Sessao | null }) {
  const { estado } = useOrq()
  const tasks = tasksDaSessao(sessao, estado?.tasks ?? [])
  const [escolhida, setEscolhida] = useState<string | null>(null)
  const atual = tasks.find((t) => t.chave === escolhida) ?? tasks.find((t) => t.estado !== 'concluida') ?? tasks[0]
  const conversaSemTask = sessao ? estado?.conversas.find((c) => c.sessao === sessao.id) : undefined

  return (
    <aside className="coluna lateral" aria-label="Task">
      <div className="cabeca-coluna">
        <GitBranch size={15} aria-hidden color="var(--texto-3)" />
        <span className="rotulo">{sessao?.vinculo?.papel === 'worker' ? 'Task deste worker' : 'Task'}</span>
        {/* Sempre que a sessão tem task, mesmo uma só: a aba marcada diz qual task o painel mostra. */}
        {tasks.length > 0 && (
          <div className="abas-task" role="group" aria-label="Tasks da sessão">
            {tasks.map((t) => (
              <button
                key={t.chave}
                type="button"
                className={`botao pequeno${t.chave === atual?.chave ? '' : ' fantasma'}`}
                aria-pressed={t.chave === atual?.chave}
                onClick={() => setEscolhida(t.chave)}
                title={t.titulo}
              >
                {t.titulo.slice(0, 18)}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="rolagem">
        {!sessao && <div className="vazio">A task da sessão escolhida aparece aqui.</div>}
        {/* Os cartões ficam na conversa quando a sessão é o orquestrador da task; nas outras, aqui (M4). */}
        {sessao && atual && <DetalheDaTask task={atual} mostrarCartoes={atual.orquestrador !== sessao.id} />}
        {sessao && !atual && conversaSemTask && (
          <div className="painel-task">
            <span className="etiqueta atencao" style={{ alignSelf: 'flex-start' }}>
              ainda sem task
            </span>
            <p className="dica">O orquestrador está lendo o pedido. A proposta de task aparece como cartão para você confirmar.</p>
            <div className="secao">
              <span className="rotulo">Pedido · {conversaSemTask.id}</span>
              <p>{conversaSemTask.pedido}</p>
            </div>
          </div>
        )}
        {sessao && !atual && !conversaSemTask && (
          <div className="painel-task">
            <span className="rotulo">Sessão avulsa</span>
            <p className="dica">Esta sessão não pertence a nenhuma task do registro. Ela foi aberta direto no Orca.</p>
            <div className="secao">
              <span className="rotulo">Detalhes</span>
              <p>
                {sessao.agente} · {sessao.projeto} · {sessao.workspace}
                <br />
                {ROTULO_DO_ESTADO[estadoVisivel(sessao)]}
              </p>
            </div>
            {sessao.ultimaMensagem && (
              <div className="secao">
                <span className="rotulo">Última mensagem</span>
                <p>{sessao.ultimaMensagem.slice(0, 600)}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
