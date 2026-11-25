// Fluxo (M7): mapa em nodes da task escolhida, ao vivo e só de leitura. Clicar num node abre a conversa ou a decisão.
import { Background, BackgroundVariant, type Edge, Handle, type Node, type NodeProps, Position, ReactFlow, useReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Bot, Layers, Network, Sparkle, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { type AlvoDoNode, type EstadoDoNode, type NodeDoFluxo, type TipoDeNode, montarFluxo, posicionar } from '@shared/fluxo'
import { CartaoDeDecisao, DecisaoRespondida } from '../componentes/CartaoDeDecisao'
import { MarcaHoudini } from '../componentes/MarcaHoudini'
import { Lampada } from '../componentes/basicos'
import { useOrq } from '../estado'
import { ROTULO_DO_ANDAMENTO } from '../util'

// O orquestrador não tem ícone do lucide: leva a marca do Houdini (o H conduz, a travessa é o sinal), ver Etapa.
const TIPO: Record<TipoDeNode, { rotulo: string; Icone: typeof Bot | null }> = {
  orquestrador: { rotulo: 'Orquestrador', Icone: null },
  worker: { rotulo: 'Worker', Icone: Bot },
  subagente: { rotulo: 'Subagente', Icone: Sparkle },
  'grupo-subagentes': { rotulo: 'Subagentes', Icone: Layers },
  workflow: { rotulo: 'Workflow', Icone: Network }
}

const ROTULO_DO_NODE: Record<EstadoDoNode, string> = {
  trabalhando: 'trabalhando',
  esperando: 'esperando você',
  parado: 'parado',
  feito: 'feito',
  fechado: 'fechado',
  pendente: 'pendente'
}

type NoDoMapa = Node<NodeDoFluxo & Record<string, unknown>, 'etapa'>

function Etapa({ data }: NodeProps<NoDoMapa>) {
  const { Icone, rotulo } = TIPO[data.tipo]
  return (
    <div className={`node${data.alvo ? ' clicavel' : ''}`} data-estado={data.estado} data-tipo={data.tipo} title={data.dica}>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <div className="node-cabeca">
        {Icone ? (
          <Icone size={13} aria-hidden color="var(--texto-3)" />
        ) : (
          <MarcaHoudini estado={data.estado === 'trabalhando' || data.estado === 'esperando' ? data.estado : 'parado'} altura={15} />
        )}
        <span className="tipo">{rotulo}</span>
        <span className="estado">{data.rotuloDoEstado ?? ROTULO_DO_NODE[data.estado]}</span>
        <Lampada estado={data.estado} />
      </div>
      <h4>{data.titulo}</h4>
      <p>{data.texto}</p>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  )
}

const tiposDeNode = { etapa: Etapa }

const ENQUADRAMENTO = { padding: 0.2, maxZoom: 1.1 }

/**
 * O `fitView` do ReactFlow só enquadra na montagem. Subagentes entram e saem do mapa ao vivo (frente 4): quando o
 * conjunto de nodes muda, enquadra de novo, para o orquestrador e os workers não saírem da tela (AT-S09).
 */
function Enquadrar({ ids }: { ids: string }) {
  const { fitView } = useReactFlow()
  useEffect(() => {
    void fitView(ENQUADRAMENTO)
  }, [ids, fitView])
  return null
}

export function Fluxo() {
  const { estado, nav, irPara } = useOrq()
  const [decisaoAberta, setDecisaoAberta] = useState<Extract<AlvoDoNode, { tipo: 'decisao' }> | null>(null)
  const tasks = useMemo(
    () => [...(estado?.tasks ?? [])].filter((t) => !t.erro).sort((a, b) => Number(a.estado === 'concluida') - Number(b.estado === 'concluida') || (b.criadaEm > a.criadaEm ? 1 : -1)),
    [estado?.tasks]
  )
  const task = tasks.find((t) => t.chave === nav.task) ?? null
  const sessoes = estado?.sessoes ?? []
  const consumo = task ? estado?.uso?.tasks[task.chave] : undefined
  const pendentes = task ? task.decisoes.filter((d) => !d.resposta && !d.erro) : []

  // A gaveta guarda só o id da decisão: ao trocar de task, fecha, para não mostrar a D-001 da outra.
  useEffect(() => setDecisaoAberta(null), [nav.task])

  const { nodes, edges } = useMemo(() => {
    if (!task) return { nodes: [] as NoDoMapa[], edges: [] as Edge[] }
    const fluxo = posicionar(montarFluxo(task, sessoes, Date.now(), consumo))
    return {
      nodes: fluxo.nodes.map((n): NoDoMapa => ({ id: n.id, type: 'etapa', position: fluxo.posicoes[n.id], data: n, draggable: false, connectable: false })),
      edges: fluxo.setas.map(
        (s): Edge => ({
          id: s.id,
          source: s.de,
          target: s.para,
          animated: fluxo.nodes.find((n) => n.id === s.para)?.estado === 'trabalhando',
          focusable: false
        })
      )
    }
  }, [task, sessoes, consumo])

  const decisao = decisaoAberta && task ? task.decisoes.find((d) => d.id === decisaoAberta.id) : undefined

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
          {!tasks.length && <div className="vazio">Nenhuma task no registro dos projetos.</div>}
          {tasks.map((t) => (
            <button key={t.chave} type="button" className="item-task" aria-current={t.chave === nav.task} onClick={() => irPara({ task: t.chave })}>
              <Lampada estado={t.andamento === 'esperando' || t.andamento === 'a-confirmar' ? 'esperando' : t.andamento === 'em-andamento' ? 'trabalhando' : t.andamento === 'concluida' ? 'feito' : 'parado'} />
              <span className="t">{t.titulo}</span>
              <span className="m">
                {t.projeto} · {ROTULO_DO_ANDAMENTO[t.andamento]}
              </span>
            </button>
          ))}
        </div>
      </aside>
      <section className="palco" aria-label="Mapa da task">
        {!task && (
          <div className="vazio">
            <span className="marca-vazia">
              <MarcaHoudini estado="parado" altura={44} />
            </span>
            <h2>Escolha uma task</h2>
            <p>O mapa mostra o orquestrador, os workers e os subagentes deles, com o estado de cada um ao vivo.</p>
          </div>
        )}
        {task && (
          <>
            <ReactFlow
              key={task.chave}
              nodes={nodes}
              edges={edges}
              nodeTypes={tiposDeNode}
              fitView
              fitViewOptions={ENQUADRAMENTO}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              edgesFocusable={false}
              forceColorMode="dark"
              minZoom={0.3}
              proOptions={{ hideAttribution: true }}
              onNodeClick={(_, node) => {
                const alvo = node.data.alvo
                if (alvo?.tipo === 'sessao') irPara({ tela: 'conversas', sessao: alvo.sessao })
                if (alvo?.tipo === 'decisao') setDecisaoAberta(alvo)
              }}
            >
              <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#2a2e38" />
              <Enquadrar ids={nodes.map((n) => n.id).join(' ')} />
            </ReactFlow>
            {pendentes.length > 0 && !decisao && (
              <div className="pendentes-fluxo" role="status">
                <span className="rotulo">Esperando você</span>
                {pendentes.map((d) => (
                  <button key={d.id} type="button" className="botao pequeno atencao" onClick={() => setDecisaoAberta({ tipo: 'decisao', projetoId: task.projetoId, task: task.id, id: d.id })}>
                    {d.id}
                  </button>
                ))}
              </div>
            )}
            <div className="legenda" aria-hidden>
              <span>
                <Lampada estado="trabalhando" /> trabalhando
              </span>
              <span>
                <Lampada estado="esperando" /> esperando você
              </span>
              <span>
                <Lampada estado="feito" /> feito
              </span>
              <span>
                <Lampada estado="fechado" /> fechado
              </span>
            </div>
            {decisao && (
              <div className="gaveta">
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
                  <button type="button" className="botao fantasma icone" onClick={() => setDecisaoAberta(null)} aria-label="Fechar decisão">
                    <X size={16} />
                  </button>
                </div>
                {decisao.resposta ? <DecisaoRespondida task={task} decisao={decisao} /> : <CartaoDeDecisao task={task} decisao={decisao} />}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
