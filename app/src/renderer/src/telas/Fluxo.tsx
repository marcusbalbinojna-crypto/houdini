// Fluxo (M7): mapa em nodes da task escolhida, ao vivo e só de leitura. Clicar num node (ou Enter nele) abre a conversa
// dele; as decisões da task, pendentes e respondidas, abrem pela faixa de cima, numa gaveta.
import { Background, BackgroundVariant, Controls, type Edge, ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type AlvoDoNode, type ItemDaFaixa, alvoDoOrquestrador, faixaDaTask, ligacaoDaSeta, montarFluxo, posicionar } from '@shared/fluxo'
import type { Andamento } from '@shared/protocolo'
import { CartaoDeDecisao, DecisaoRespondida } from '../componentes/CartaoDeDecisao'
import { MarcaHoudini } from '../componentes/MarcaHoudini'
import { ContextoDoMapa, Degrau, Etapa, LEGENDA, type NoDoMapa } from '../componentes/NodeDoFluxo'
import { Lampada } from '../componentes/basicos'
import { useAgora, useOrq } from '../estado'
import { ROTULO_DO_ANDAMENTO } from '../util'
import { reaproveitar } from './mapaEstavel'

const tiposDeNode = { etapa: Etapa }
const tiposDeSeta = { degrau: Degrau }
const SEM_NODES: NoDoMapa[] = []
const SEM_SETAS: Edge[] = []

const ENQUADRAMENTO = { padding: 0.2, maxZoom: 1.1 }

const ROTULOS_DO_MAPA = {
  'controls.ariaLabel': 'Zoom do mapa',
  'controls.zoomIn.ariaLabel': 'Aproximar',
  'controls.zoomOut.ariaLabel': 'Afastar',
  'controls.fitView.ariaLabel': 'Enquadrar o mapa'
}

/**
 * Uma task da lista ao lado do mapa. Só textos e o estado, sem o cartão (que chega novo a cada retrato): com centenas
 * de tasks, o memo deixa de refazer a lista inteira a cada evento do motor.
 */
const ItemDaTask = memo(function ItemDaTask({
  chave,
  titulo,
  projeto,
  andamento,
  atual,
  aoEscolher
}: {
  chave: string
  titulo: string
  projeto: string
  andamento: Andamento
  atual: boolean
  aoEscolher(chave: string): void
}) {
  return (
    <button type="button" className="item-task" aria-current={atual} onClick={() => aoEscolher(chave)}>
      <Lampada estado={andamento === 'esperando' || andamento === 'a-confirmar' ? 'esperando' : andamento === 'em-andamento' ? 'trabalhando' : andamento === 'concluida' ? 'feito' : 'parado'} />
      <span className="t">{titulo}</span>
      <span className="m">
        {projeto} · {ROTULO_DO_ANDAMENTO[andamento]}
      </span>
    </button>
  )
})

export function Fluxo() {
  const { estado, nav, irPara } = useOrq()
  const agora = useAgora()
  const [decisaoAberta, setDecisaoAberta] = useState<string | null>(null)
  const [comRespondidas, setComRespondidas] = useState(false)
  const palco = useRef<HTMLElement>(null)
  const gaveta = useRef<HTMLDivElement>(null)
  const tasks = useMemo(
    () => [...(estado?.tasks ?? [])].filter((t) => !t.erro).sort((a, b) => Number(a.estado === 'concluida') - Number(b.estado === 'concluida') || b.criadaEm.localeCompare(a.criadaEm)),
    [estado?.tasks]
  )
  const task = tasks.find((t) => t.chave === nav.task) ?? null
  const sessoes = estado?.sessoes ?? []
  const consumo = task ? estado?.uso?.tasks[task.chave] : undefined

  // A gaveta guarda só o id da decisão: ao trocar de task, fecha, para não mostrar a D-001 da outra.
  useEffect(() => {
    setDecisaoAberta(null)
    setComRespondidas(false)
  }, [nav.task])

  // O mapa só muda quando o retrato muda; o relógio (`agora`) entra só na dica, pelo contexto, sem refazer posições.
  // O retrato chega inteiro a cada evento, com objetos novos: o node e a seta que não mudaram voltam como eram (pela
  // chave estável, o id), e o React Flow não refaz nada deles; sem mudança nenhuma, as próprias listas de antes.
  const mapaAnterior = useRef<{ nodes: NoDoMapa[]; edges: Edge[] }>({ nodes: [], edges: [] })
  const { nodes, edges } = useMemo(() => {
    if (!task) return { nodes: SEM_NODES, edges: SEM_SETAS }
    const fluxo = posicionar(montarFluxo(task, sessoes, Date.now(), consumo))
    const doNode = new Map(fluxo.nodes.map((n) => [n.id, n]))
    const novos = fluxo.nodes.map((n): NoDoMapa => ({ id: n.id, type: 'etapa', position: fluxo.posicoes[n.id], data: n, draggable: false, connectable: false }))
    const novas = fluxo.setas.map((s): Edge => {
      const de = doNode.get(s.de)
      const para = doNode.get(s.para)
      const ligacao = de && para ? ligacaoDaSeta(de.tipo, para.tipo) : { de: 'baixo', para: 'topo' }
      return { id: s.id, source: s.de, target: s.para, sourceHandle: ligacao.de, targetHandle: ligacao.para, type: 'degrau', animated: para?.estado === 'trabalhando', focusable: false }
    })
    return { nodes: reaproveitar(mapaAnterior.current.nodes, novos), edges: reaproveitar(mapaAnterior.current.edges, novas) }
  }, [task, sessoes, consumo])
  useEffect(() => {
    mapaAnterior.current = { nodes, edges }
  }, [nodes, edges])

  const abrir = useCallback((alvo: NonNullable<AlvoDoNode>) => irPara({ tela: 'conversas', sessao: alvo.sessao }), [irPara])
  const escolherTask = useCallback((chave: string) => irPara({ task: chave }), [irPara])
  const contexto = useMemo(() => ({ abrir, agora }), [abrir, agora])

  const faixa = task ? faixaDaTask(task, alvoDoOrquestrador(task, sessoes)) : { esperando: [], respondidas: [] }
  const decisao = decisaoAberta && task ? task.decisoes.find((d) => d.id === decisaoAberta && !d.erro) : undefined

  const usarItem = (item: ItemDaFaixa) => (item.tipo === 'decisao' ? setDecisaoAberta(item.id) : irPara({ tela: 'conversas', sessao: item.sessao }))

  const fecharGaveta = useCallback(() => {
    const id = decisaoAberta
    setDecisaoAberta(null)
    // O foco volta ao botão da faixa que abriu a gaveta (ou ao primeiro dela, se a decisão mudou de lado).
    requestAnimationFrame(() => {
      const faixaNaTela = palco.current?.querySelector('.pendentes-fluxo')
      const botao = faixaNaTela?.querySelector<HTMLElement>(`[data-decisao="${id}"]`) ?? faixaNaTela?.querySelector<HTMLElement>('button')
      botao?.focus()
    })
  }, [decisaoAberta])

  // Gaveta aberta: o foco vai para o primeiro controle da decisão (de novo quando ela passa a respondida); Esc fecha.
  const respondida = Boolean(decisao?.resposta)
  useEffect(() => {
    if (!decisao) return
    const corpo = gaveta.current
    const primeiro = corpo?.querySelector<HTMLElement>('.gaveta-corpo button:not(:disabled), .gaveta-corpo input:not(:disabled)') ?? corpo?.querySelector<HTMLElement>('button')
    primeiro?.focus()
    // `decisao` muda de objeto a cada retrato: só o id e a resposta contam aqui.
  }, [decisao?.id, respondida])
  useEffect(() => {
    if (!decisao) return
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') fecharGaveta()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [decisao, fecharGaveta])

  const comFaixa = (faixa.esperando.length > 0 || faixa.respondidas.length > 0) && !decisao

  return (
    <div className="fluxo">
      <aside className="lista-tasks" aria-label="Tasks">
        <div className="cabeca-coluna">
          <span className="rotulo">Tasks</span>
          <span className="contador" style={{ marginLeft: 'auto' }}>
            {tasks.length}
          </span>
        </div>
        <div className="rolagem">
          {!tasks.length && (
            <div className="vazio">
              <h2>Nenhuma task ainda</h2>
              <p>Abra uma Nova conversa (Ctrl+N) e peça algo. A task aparece aqui quando o orquestrador a criar.</p>
            </div>
          )}
          {tasks.map((t) => (
            <ItemDaTask key={t.chave} chave={t.chave} titulo={t.titulo} projeto={t.projeto} andamento={t.andamento} atual={t.chave === nav.task} aoEscolher={escolherTask} />
          ))}
        </div>
      </aside>
      <section className="palco" aria-label="Mapa da task" ref={palco}>
        {!task && (
          <div className="vazio">
            <span className="marca-vazia">
              <MarcaHoudini estado="parado" altura={44} />
            </span>
            {/* Sem task nenhuma, "Escolha uma task" mandaria escolher o que não existe: a lista ao lado diz como criar. */}
            <h2>{tasks.length ? 'Escolha uma task' : 'Nenhuma task para mostrar'}</h2>
            <p>O mapa mostra o orquestrador, os workers e os subagentes deles, com o estado de cada um ao vivo.</p>
          </div>
        )}
        {task && (
          <>
            <ContextoDoMapa.Provider value={contexto}>
              {/*
                Enquadra só ao montar, e a `key` remonta ao trocar de task: subagente que entra ou sai não mexe no zoom
                que o Marcus escolheu. Para ver tudo de novo, o botão de enquadrar dos controles.
              */}
              <ReactFlow
                key={task.chave}
                nodes={nodes}
                edges={edges}
                nodeTypes={tiposDeNode}
                edgeTypes={tiposDeSeta}
                fitView
                fitViewOptions={ENQUADRAMENTO}
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                elementsSelectable={false}
                edgesFocusable={false}
                forceColorMode="dark"
                minZoom={0.3}
                ariaLabelConfig={ROTULOS_DO_MAPA}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#2a2e38" />
                <Controls showInteractive={false} fitViewOptions={ENQUADRAMENTO} position="bottom-right" />
              </ReactFlow>
            </ContextoDoMapa.Provider>
            {comFaixa && (
              <div className="pendentes-fluxo" role="status" aria-label="Decisões da task" data-esperando={faixa.esperando.length > 0 || undefined}>
                <span className="rotulo">{faixa.esperando.length ? 'Esperando você' : 'Decisões'}</span>
                {faixa.esperando.map((item) => (
                  <button key={item.tipo === 'decisao' ? item.id : 'conversa'} type="button" className="botao pequeno atencao" data-decisao={item.tipo === 'decisao' ? item.id : undefined} onClick={() => usarItem(item)}>
                    {item.rotulo}
                  </button>
                ))}
                {faixa.respondidas.length > 0 && (
                  <button type="button" className="botao pequeno fantasma" aria-expanded={comRespondidas} onClick={() => setComRespondidas((v) => !v)}>
                    {faixa.respondidas.length} {faixa.respondidas.length === 1 ? 'respondida' : 'respondidas'}
                  </button>
                )}
                {comRespondidas &&
                  faixa.respondidas.map((item) => (
                    <button key={item.rotulo} type="button" className="botao pequeno" data-decisao={item.tipo === 'decisao' ? item.id : undefined} onClick={() => usarItem(item)}>
                      {item.rotulo}
                    </button>
                  ))}
              </div>
            )}
            <div className="legenda" aria-hidden>
              {LEGENDA.map(([estadoDoNode, rotulo]) => (
                <span key={estadoDoNode}>
                  <Lampada estado={estadoDoNode} /> {rotulo}
                </span>
              ))}
            </div>
            {decisao && (
              <div className="gaveta" role="dialog" aria-label={`${decisao.tipo === 'confirmar-task' ? 'Confirmação' : 'Decisão'} ${decisao.id}`} ref={gaveta}>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
                  <button type="button" className="botao fantasma icone" onClick={fecharGaveta} aria-label="Fechar decisão" title="Fechar (Esc)">
                    <X size={16} />
                  </button>
                </div>
                <div className="gaveta-corpo">{decisao.resposta ? <DecisaoRespondida task={task} decisao={decisao} /> : <CartaoDeDecisao task={task} decisao={decisao} />}</div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
