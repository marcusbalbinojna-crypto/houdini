// Direita da tela de Conversas: a task da sessão escolhida (estratégia, workers, decisões, eventos). Na sessão do
// orquestrador, a lista das tasks da conversa vem no topo, na ordem da fila (frente 5), e o detalhe da escolhida embaixo.
// O painel recolhe numa faixa fina pelo botão do cabeçalho (ou em Ajustes); a faixa reabre e avisa decisão pendente.
import { GitBranch, ListOrdered, PanelRightClose, PanelRightOpen, Play, Repeat, Workflow } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { filaDaConversa, filaDaTask, situacaoDe, taskEscolhida } from '@shared/fila'
import { type AvisoDeFormato, avisosDoConsumo, dicaDosAvisos } from '@shared/formatos'
import { rotuloDoEffort, rotuloDoModelo } from '@shared/modelos'
import type { Sessao, TaskCartao, WorkerDaTask } from '@shared/protocolo'
import { apresentarWorker } from '@shared/resumoDoWorker'
import {
  type ConsumoDaTask,
  type ConsumoNaTela,
  type TempoHumanoDaTask,
  type Tokens,
  consumoDoWorker,
  dicaDoContexto,
  formatarCusto,
  formatarTokens,
  linhaDeConsumo,
  rotuloDoContexto,
  rotuloDoTempoHumano,
  textoDoWorker,
  totalDeTokens
} from '@shared/uso'
import { AcoesNoComputador } from '../componentes/AcoesNoComputador'
import { CartaoDeDecisao, DecisaoRespondida } from '../componentes/CartaoDeDecisao'
import { FilaDaConversa, linhaDoModo } from '../componentes/FilaDaConversa'
import { SecaoDoPainel } from '../componentes/SecaoDoPainel'
import { SituacaoDaRetomada } from '../componentes/SituacaoDaRetomada'
import { Lampada } from '../componentes/basicos'
import { mensagemDeErro, useAgora, useOrq } from '../estado'
import { useHistoricoDaTask } from '../historicoDaTask'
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
  integracao: 'integração',
  agora: 'resumo do agora',
  'task-criada': 'task criada',
  'task-iniciada': 'task iniciada',
  'task-cancelada': 'task cancelada',
  'fila-movida': 'mudou de lugar na fila'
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
  // Pendente na fila: a estratégia é escolhida quando ela começar; trocar agora mandaria o orquestrador trabalhar nela.
  if (task.estado !== 'confirmada' || situacaoDe(task) === 'pendente') return null
  async function trocar() {
    setEnviando(true)
    try {
      const e = await window.orq.trocarEstrategia(task.projetoId, task.id, nome)
      if (e.aviso === 'entregue') avisar('Estratégia trocada; o orquestrador foi avisado.', 'ok')
      else if (e.aviso === 'pendente') avisar('Estratégia trocada. O aviso ao orquestrador ficou guardado e sai quando ele estiver aberto e parado.', 'atencao')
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
 * A conversa da task foi aberta no app e a sessão do Claude Code dela não está em terminal vivo (não voltou ao reabrir
 * o app, a retomada falhou, ou um /clear trocou a sessão do terminal, AT-T14): oferece retomá-la. Se ela roda em
 * segundo plano no Claude Code, o app para a cópia de lá antes (claude stop).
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
      <div className="motivo-estrategia">
        Os avisos para ele (decisões respondidas, worker parou, troca de estratégia) ficam guardados na pasta da task até ele voltar. Retomar reabre a
        conversa dele num terminal do app; se ela estiver em segundo plano no Claude Code, o app para a cópia de lá antes.
      </div>
      <div className="linha-acoes">
        <button type="button" className="botao pequeno primario" onClick={() => void retomar()} disabled={ocupado}>
          <Play size={13} aria-hidden />
          Retomar o orquestrador
        </button>
      </div>
    </div>
  )
}

/** O que o app fez com o orquestrador da task que foi para o segundo plano ou não voltou ao reabrir (D-002, D-003). */
function situacaoDoOrquestrador(task: TaskCartao, sessoes: Sessao[]) {
  if (!task.conversa) return null
  return sessoes.find((s) => s.origem === 'app' && s.papelNoApp === 'orquestrador' && s.projetoId === task.projetoId && s.conversa === task.conversa && s.retomada)?.retomada ?? null
}

const horaCurta = (ms: number): string => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * Avisos ao orquestrador guardados na pasta da task e ainda não entregues (D-005), com o motivo da espera do primeiro
 * (os outros saem depois dele): um aviso preso não fica esperando sem ninguém saber por quê.
 */
function AvisosGuardados({ task }: { task: TaskCartao }) {
  const avisos = task.avisosPendentes ?? []
  if (!avisos.length) return null
  const espera = avisos[0].espera
  return (
    <div className="estrategia avisos-guardados" role="status">
      <strong>{avisos.length === 1 ? '1 aviso guardado para o orquestrador' : `${avisos.length} avisos guardados para o orquestrador`}</strong>
      <div className="motivo-estrategia">
        {espera ? `Esperando desde ${horaCurta(espera.desde)}: ${espera.motivo}.` : 'Saem sozinhos, um por vez, quando ele estiver aberto e parado.'}
      </div>
      <ul>
        {avisos.map((a) => (
          <li key={a.id}>{a.texto}</li>
        ))}
      </ul>
    </div>
  )
}

// ---- consumo (tracker de uso, Q2 a) ----

const tokensCurtos = (t: Tokens): string => `${formatarTokens(totalDeTokens(t))} tokens`

/**
 * Uma linha "a · b · c" com cada parte inteira: quebra só entre as partes, nunca no meio de "6,2 mil saída" nem com
 * reticências. O texto é o mesmo de `linhaDeConsumo`; só a quebra muda.
 */
function LinhaEmPartes({ texto }: { texto: string }) {
  return (
    <span className="linha-em-partes">
      {texto.split(' · ').map((parte, i, partes) => (
        <Fragment key={`${i}-${parte}`}>
          {i > 0 && ' '}
          <span className="parte">{i < partes.length - 1 ? `${parte} ·` : parte}</span>
        </Fragment>
      ))}
    </span>
  )
}

function LinhaDoPapel({ nome, tokens, consumo, nota }: { nome: string; tokens: Tokens; consumo?: ConsumoNaTela | null; nota?: string }) {
  return (
    <li className="consumo-linha">
      <span className="consumo-nome">{nome}</span>
      <span className="consumo-valor">
        {tokensCurtos(tokens)}
        {consumo && consumo.custo !== null && <span className="consumo-custo"> · ≈ {formatarCusto(consumo.custo)}</span>}
        {nota && <span className="consumo-nota"> · {nota}</span>}
      </span>
    </li>
  )
}

/** "humano: ~1,5 h" ao lado do consumo, com o motivo da estimativa na dica. */
function TempoHumanoNaLinha({ tempo }: { tempo: TempoHumanoDaTask }) {
  const dica = `Tempo humano estimado pelo orquestrador: uma pessoa desenvolvedora experiente no projeto, sem IA.${tempo.motivo ? `\n${tempo.motivo}` : ''}`
  return (
    <span className="consumo-humano" title={dica}>
      {rotuloDoTempoHumano(tempo)}
    </span>
  )
}

/**
 * Bloco "Consumo" do painel (M5, M6, S1): total com custo a preço de API, por papel (orquestrador, workers,
 * subagentes; "conversa, sem task" à parte), por modelo, e os workers do Orca. "lendo…" na primeira leitura;
 * "parcial" quando falta transcrição ou preço (Decisão 57). Com a estimativa da conclusão, "humano: ~X h" ao lado
 * do total e do resumo recolhido; task sem ela não mostra nada a mais.
 */
function BlocoDeConsumo({
  consumo,
  parado,
  formatos,
  tempoHumano
}: {
  consumo: ConsumoDaTask | undefined
  parado: boolean
  formatos: AvisoDeFormato[]
  tempoHumano: TempoHumanoDaTask | null
}) {
  // Formato não reconhecido (U4): o número pode estar menor ou zerado; a dica diz qual formato e qual campo.
  const estranhos = avisosDoConsumo(formatos)
  const etiquetaDoFormato = estranhos.length ? (
    <span className="etiqueta atencao" title={dicaDosAvisos(estranhos)}>
      formato desconhecido
    </span>
  ) : null
  const humano = tempoHumano ? rotuloDoTempoHumano(tempoHumano) : null
  if (!consumo) {
    return (
      <SecaoDoPainel secao="consumo" titulo="Consumo" className="consumo" extra={etiquetaDoFormato} resumo={humano}>
        {tempoHumano && (
          <p className="consumo-total">
            <TempoHumanoNaLinha tempo={tempoHumano} />
          </p>
        )}
        <p className="dica">{parado ? 'Leitura de uso parada: a thread de leitura caiu três vezes.' : 'Nenhuma transcrição ligada a esta task.'}</p>
      </SecaoDoPainel>
    )
  }
  const { total } = consumo
  const doOrca = Object.entries(consumo.porWorker).filter(([, w]) => w.origem === 'orca')
  const somaDasPartes = totalDeTokens(consumo.workers) + totalDeTokens(consumo.subagentes) + (consumo.orquestrador ? totalDeTokens(consumo.orquestrador.tokens) : 0)
  const linhaDoTotal = linhaDeConsumo({ ...total, parcial: false })
  // Recolhida: só o total em tokens e o custo; a linha inteira (saída, entrada, cache) fica dentro.
  const resumoCurto = `${tokensCurtos(total.tokens)}${total.custo !== null ? ` · ≈ ${formatarCusto(total.custo)}` : ''}${humano ? ` · ${humano}` : ''}`
  const etiquetas =
    consumo.lendo || total.parcial || parado || etiquetaDoFormato ? (
      <span className="consumo-etiquetas">
        {consumo.lendo && <span className="etiqueta">lendo…</span>}
        {total.parcial && (
          <span className="etiqueta atencao" title="Há parte sem transcrição achada (worker fora do catálogo, transcrição apagada ou worker do Orca sem a pasta da task no pedido).">
            parcial
          </span>
        )}
        {parado && <span className="etiqueta erro">leitura de uso parada</span>}
        {etiquetaDoFormato}
      </span>
    ) : null
  return (
    <SecaoDoPainel
      secao="consumo"
      titulo="Consumo"
      className="consumo"
      extra={etiquetas}
      resumo={totalDeTokens(total.tokens) > 0 ? resumoCurto : humano}>
      <p className="consumo-total" title={`Soma das partes: ${somaDasPartes} tokens`}>
        <b>
          <LinhaEmPartes texto={linhaDoTotal} />
        </b>
        {tempoHumano && (
          <>
            {' · '}
            <TempoHumanoNaLinha tempo={tempoHumano} />
          </>
        )}
      </p>
      <ul className="consumo-lista" aria-label="Consumo por papel">
        {consumo.orquestrador ? (
          <LinhaDoPapel nome={`orquestrador${consumo.orquestradorOrigem === 'orca' ? ' (Orca)' : ''}`} tokens={consumo.orquestrador.tokens} consumo={consumo.orquestrador} />
        ) : (
          <li className="consumo-linha">
            <span className="consumo-nome">orquestrador</span>
            <span className="consumo-valor consumo-nota">sem transcrição</span>
          </li>
        )}
        <LinhaDoPapel nome="workers" tokens={consumo.workers} />
        <LinhaDoPapel nome="subagentes" tokens={consumo.subagentes} />
        {consumo.semTask && <LinhaDoPapel nome="conversa, sem task" tokens={consumo.semTask.tokens} consumo={consumo.semTask} nota="fora do total" />}
      </ul>
      {total.porModelo.length > 0 && (
        <ul className="consumo-lista" aria-label="Consumo por modelo">
          {total.porModelo.map((m) => (
            <li key={m.modelo} className="consumo-linha">
              <span className="consumo-nome" title={m.modelo}>
                {rotuloDoModelo(m.modelo)}
              </span>
              <span className="consumo-valor">
                {tokensCurtos(m.tokens)} · {m.custo === null ? <span className="consumo-nota">sem preço</span> : `≈ ${formatarCusto(m.custo)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {doOrca.length > 0 && (
        <ul className="consumo-lista" aria-label="Workers do Orca">
          {doOrca.map(([chave, w]) => (
            <li key={chave} className="consumo-linha">
              <span className="consumo-nome">{w.rotulo}</span>
              <span className="consumo-valor">{w.semTranscricao ? 'sem transcrição' : `${tokensCurtos(w.tokens)}${w.custo !== null ? ` · ≈ ${formatarCusto(w.custo)}` : ''}`}</span>
            </li>
          ))}
        </ul>
      )}
    </SecaoDoPainel>
  )
}

/** Linha de consumo de um worker do app, com os modelos usados e a marca quando diferem do pedido (S2). */
function ConsumoDoWorkerNaLista({ worker, consumo }: { worker: WorkerDaTask; consumo: ConsumoDaTask | undefined }) {
  const c = consumoDoWorker(consumo, worker)
  if (!c) return null
  const usados = c.porModelo.map((m) => m.modelo)
  const pedido = worker.modelo?.id ?? null
  const outros = pedido ? usados.filter((m) => m !== pedido) : []
  return (
    <span className="worker-consumo">
      {textoDoWorker(c)}
      {usados.length > 0 && (
        <span className={`worker-usados${outros.length ? ' difere' : ''}`} title={outros.length ? `Pedido: ${pedido}. Também usou: ${outros.join(', ')} (subagente com modelo fixo, por exemplo).` : undefined}>
          {' '}
          · usou {usados.map(rotuloDoModelo).join(', ')}
          {outros.length > 0 && ' (difere do pedido)'}
        </span>
      )}
    </span>
  )
}

export function DetalheDaTask({ task, mostrarCartoes = true }: { task: TaskCartao; mostrarCartoes?: boolean }) {
  const { estado, irPara } = useOrq()
  const agora = useAgora()
  // Os eventos não vêm no estado (S2 d): o painel pede os desta task, e de novo quando a versão do histórico muda.
  const historico = useHistoricoDaTask(task)
  const pendentes = task.decisoes.filter((d) => !d.resposta && !d.erro)
  const respondidas = task.decisoes.filter((d) => d.resposta)
  const comAvisoPendente = respondidas.filter((d) => !d.avisadaEm)
  const recentes = [...comAvisoPendente, ...respondidas.filter((d) => d.avisadaEm).slice(-3).reverse()]
  const vivas = new Set((estado?.sessoes ?? []).map((s) => s.id))
  /** Contexto usado por sessão, da statusline (só as vivas do Claude que já mandaram uma). */
  const contextos = new Map((estado?.sessoes ?? []).flatMap((s) => (s.contexto ? [[s.id, s.contexto] as const] : [])))
  const consumo = estado?.uso?.tasks[task.chave]
  const situacao = situacaoDe(task)
  const fila = filaDaTask(task)
  const modo = linhaDoModo(task)
  const retomada = situacaoDoOrquestrador(task, estado?.sessoes ?? [])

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
      {/* Cabeça da task: o título primeiro; estado, projeto e fila embaixo, em tom de metadado. */}
      <div className="secao cabeca-task">
        <h2>{task.titulo}</h2>
        <div className="meta-task">
          <div className="linha-etiquetas">
            <span className={`etiqueta${task.andamento === 'esperando' ? ' atencao' : task.andamento === 'em-andamento' ? ' ok' : ''}`}>{ROTULO_DO_ANDAMENTO[task.andamento]}</span>
            {situacao === 'cancelada' && <span className="etiqueta erro">cancelada</span>}
            {fila.rapida && <span className="etiqueta">rápida</span>}
            <span className="etiqueta projeto">{task.projeto}</span>
            {task.fase && <span className="etiqueta fase">SDD · {task.fase}</span>}
          </div>
          {modo && <div className="modo-fila">{modo}</div>}
          {fila.cancelamento && (
            <div className="modo-fila">
              cancelada {fila.cancelamento.por === 'marcus' ? 'por você' : 'pelo orquestrador'}
              {fila.cancelamento.motivo ? ` · ${fila.cancelamento.motivo}` : ''}
            </div>
          )}
        </div>
        <div className="linha-acoes acoes-task">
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
        {retomada && <SituacaoDaRetomada situacao={retomada} />}
        {/* Trazendo de volta do segundo plano: o app já está retomando; o botão volta se falhar. */}
        {task.orquestradorRetomavel && retomada?.tipo !== 'trazendo' && <RetomarOrquestrador task={task} />}
        <AvisosGuardados task={task} />
      </div>

      {task.resumoDoAgora && (
        <SecaoDoPainel secao="agora" titulo="Agora">
          <ResumoDoAgora task={task} />
        </SecaoDoPainel>
      )}

      {/* Fora das seções recolhíveis de propósito: decisão pendente nunca fica escondida. */}
      {mostrarCartoes && pendentes.length > 0 && (
        <div className="secao">
          <span className="rotulo">Esperando você</span>
          {pendentes.map((d) => (
            <CartaoDeDecisao key={d.id} task={task} decisao={d} />
          ))}
        </div>
      )}

      <SecaoDoPainel secao="estrategia" titulo="Estratégia" resumo={task.estrategia?.rotulo}>
        <div className="estrategia">
          <strong>
            {task.estrategia?.rotulo ??
              (task.estado === 'proposta' ? 'Escolhida depois da confirmação' : situacao === 'pendente' ? 'Escolhida quando a task começar' : 'Ainda não escolhida')}
          </strong>
          {task.estrategia?.motivo && <div className="motivo-estrategia">{task.estrategia.motivo}</div>}
          <TrocarEstrategia task={task} />
        </div>
      </SecaoDoPainel>

      <SecaoDoPainel secao="pedido" titulo="O que foi pedido">
        {/* As palavras do Marcus que criaram a task sem cartão (Decisão 67): texto, nunca HTML. */}
        {fila.trecho && (
          <blockquote className="trecho" title="O que você escreveu na conversa">
            “{fila.trecho}”
          </blockquote>
        )}
        <p>{task.pedido}</p>
        {task.criterios.length > 0 && (
          <ul className="criterios" aria-label="Critérios de aceite">
            {task.criterios.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
      </SecaoDoPainel>

      {estado?.uso && <BlocoDeConsumo consumo={consumo} parado={estado.uso.parado} formatos={estado.uso.formatos ?? []} tempoHumano={task.tempoHumano ?? null} />}

      <SecaoDoPainel
        secao="workers"
        titulo="Workers"
        extra={<span className="contador">{task.workers.length}</span>}>
        {!task.workers.length && <p className="dica">Nenhum worker registrado.</p>}
        <div className="workers">
          {task.workers.map((w) => {
            const aberta = w.sessao !== null && vivas.has(w.sessao)
            // Título e resumo da mesma fonte que a lista e o Fluxo usam (resumoDoWorker.ts).
            const ap = apresentarWorker(w)
            const ctx = w.sessao !== null ? contextos.get(w.sessao) : undefined
            const nome = (
              <span className={`worker-nome${ap.detalhe ? ' secundario' : ''}`}>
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
                {/* Contexto usado pela sessão do worker, da statusline; sem dado (Orca, Codex, agy), nada. */}
                {ctx && (
                  <span className="worker-ctx" title={dicaDoContexto(ctx)}>
                    {rotuloDoContexto(ctx)}
                  </span>
                )}
              </span>
            )
            return (
              <button key={w.chave} type="button" className="worker" disabled={!aberta} onClick={() => aberta && irPara({ tela: 'conversas', sessao: w.sessao })}>
                <Lampada estado={w.entrega && w.estado !== 'working' ? 'feito' : w.estado} rotulo={rotuloDoWorker(w.estado)} />
                {/* Com papel, o título é ele e agente, modelo e effort descem para a linha de baixo; sem papel, como antes. */}
                {ap.detalhe ? (
                  <span className="worker-titulo" title={ap.tituloInteiro !== ap.titulo ? ap.tituloInteiro : undefined}>
                    {ap.titulo}
                  </span>
                ) : (
                  nome
                )}
                <span className="dica">{w.entrega ? w.entrega.status : rotuloDoWorker(w.estado)}</span>
                {ap.detalhe && nome}
                {/* Resumo que só repetiria o título: "Começando…" apagado trabalhando, nada parado. */}
                {ap.resumo && <span className={`worker-resumo${ap.origemDoResumo === 'comecando' ? ' apagado' : ''}`}>{ap.resumo}</span>}
                {w.modelo?.motivo && <span className="worker-motivo">{w.modelo.motivo}</span>}
                <ConsumoDoWorkerNaLista worker={w} consumo={consumo} />
              </button>
            )
          })}
        </div>
      </SecaoDoPainel>

      {/* Computer use (C9): as ações do orquestrador e dos workers desta task, com a coluna "sessão". */}
      <AcoesNoComputador sessoes={(estado?.sessoes ?? []).filter((s) => s.id === task.orquestrador || task.workers.some((w) => w.sessao === s.id))} />

      {recentes.length > 0 && (
        <SecaoDoPainel secao="respondidas" titulo="Decisões respondidas" resumo={respondidas.length}>
          {recentes.map((d) => (
            <DecisaoRespondida key={d.id} task={task} decisao={d} />
          ))}
        </SecaoDoPainel>
      )}

      <SecaoDoPainel secao="eventos" titulo="Histórico" resumo={task.historico.quantos}>
        <ol className="eventos">
          {[...historico]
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
      </SecaoDoPainel>
    </div>
  )
}

export function PainelDaTask({ sessao }: { sessao: Sessao | null }) {
  const { estado, painelAberto, abrirPainel } = useOrq()
  const [escolhida, setEscolhida] = useState<string | null>(null)
  // Recolher e reabrir pelos botões do painel levam o foco ao botão que desfaz (o outro some da tela). Pelo Ajustes, não.
  const botaoDaFaixa = useRef<HTMLButtonElement>(null)
  const botaoDeRecolher = useRef<HTMLButtonElement>(null)
  const focarDepois = useRef(false)
  useEffect(() => {
    if (!focarDepois.current) return
    focarDepois.current = false
    ;(painelAberto ? botaoDeRecolher : botaoDaFaixa).current?.focus()
  }, [painelAberto])
  const alternarPainel = (aberto: boolean) => {
    focarDepois.current = true
    abrirPainel(aberto)
  }
  // Sessão do orquestrador: a lista é a da conversa, lida de todas as tasks (vale também com o terminal encerrado).
  const vinculo = sessao?.vinculo
  const conversa = vinculo?.papel === 'orquestrador' && vinculo.conversa ? vinculo.conversa : null
  const daFila = conversa && vinculo ? filaDaConversa(estado?.tasks ?? [], vinculo.projetoId, conversa) : null
  const tasks = daFila ? [...daFila.abertas, ...daFila.recolhidas] : tasksDaSessao(sessao, estado?.tasks ?? [])
  const atual = daFila
    ? taskEscolhida(daFila.abertas, daFila.recolhidas, escolhida)
    : (tasks.find((t) => t.chave === escolhida) ?? tasks.find((t) => t.estado !== 'concluida') ?? tasks[0])
  const conversaSemTask = sessao ? estado?.conversas.find((c) => c.sessao === sessao.id) : undefined
  const orquestrador = sessao && !sessao.encerrada && !sessao.fechada ? sessao : null

  // Decisões que o painel mostraria em cartão (não as da conversa do orquestrador): a faixa recolhida avisa delas.
  const decisoesPendentes = sessao ? tasks.filter((t) => t.orquestrador !== sessao.id).reduce((n, t) => n + t.decisoes.filter((d) => !d.resposta && !d.erro).length, 0) : 0
  const titulo = vinculo?.papel === 'worker' ? 'Task deste worker' : daFila ? 'Tasks da conversa' : 'Task'

  if (!painelAberto) {
    const aviso = decisoesPendentes === 1 ? '1 decisão esperando você' : `${decisoesPendentes} decisões esperando você`
    return (
      <aside className="coluna lateral painel-lateral recolhido" aria-label={titulo}>
        <button
          type="button"
          ref={botaoDaFaixa}
          className={`faixa-reabrir${decisoesPendentes ? ' com-aviso' : ''}`}
          onClick={() => alternarPainel(true)}
          title={decisoesPendentes ? `Mostrar o painel da task: ${aviso}` : 'Mostrar o painel da task'}
          aria-label={decisoesPendentes ? `Mostrar o painel da task (${aviso})` : 'Mostrar o painel da task'}
        >
          <PanelRightOpen size={16} aria-hidden />
          {decisoesPendentes > 0 && <span className="contador-aviso">{decisoesPendentes}</span>}
          <span className="faixa-rotulo">{titulo}</span>
        </button>
      </aside>
    )
  }

  return (
    <aside className="coluna lateral painel-lateral" aria-label="Task">
      <div className="cabeca-coluna">
        {daFila ? <ListOrdered size={15} aria-hidden color="var(--texto-3)" /> : <GitBranch size={15} aria-hidden color="var(--texto-3)" />}
        <span className="titulo-painel">{titulo}</span>
        {daFila && (
          <span className="contador" title={`${daFila.abertas.length} abertas, ${daFila.recolhidas.length} concluídas ou canceladas`}>
            {daFila.abertas.length}
          </span>
        )}
        {/* Mais de uma task na sessão: as abas dizem qual o painel mostra. Com uma só, o título dela já está logo abaixo. */}
        {!daFila && tasks.length > 1 && (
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
        <button ref={botaoDeRecolher} type="button" className="botao fantasma icone pequeno recolher-painel" onClick={() => alternarPainel(false)} title="Recolher o painel" aria-label="Recolher o painel da task">
          <PanelRightClose size={16} aria-hidden />
        </button>
      </div>
      <div className="rolagem">
        {!sessao && <div className="vazio">A task da sessão escolhida aparece aqui.</div>}
        {daFila && conversa && vinculo && (
          <FilaDaConversa
            projetoId={vinculo.projetoId}
            conversa={conversa}
            orquestrador={orquestrador}
            abertas={daFila.abertas}
            recolhidas={daFila.recolhidas}
            escolhida={atual?.chave}
            aoEscolher={setEscolhida}
          />
        )}
        {/* Os cartões ficam na conversa quando a sessão é o orquestrador da task; nas outras, aqui (M4). */}
        {sessao && atual && <DetalheDaTask task={atual} mostrarCartoes={atual.orquestrador !== sessao.id} />}
        {sessao && !atual && conversaSemTask && (
          <div className="painel-task">
            <span className="etiqueta atencao" style={{ alignSelf: 'flex-start' }}>
              ainda sem task
            </span>
            <p className="dica">O orquestrador está lendo o pedido. A task aparece aqui assim que ele a criar.</p>
            <div className="secao">
              <span className="rotulo">O que foi pedido · {conversaSemTask.id}</span>
              <p>{conversaSemTask.pedido}</p>
            </div>
            {/* Computer use (C9): sem task, só a sessão aberta. */}
            <AcoesNoComputador sessoes={[sessao]} />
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
            <AcoesNoComputador sessoes={[sessao]} />
          </div>
        )}
      </div>
    </aside>
  )
}
