// Node e seta do mapa do Fluxo (M7). O node abre a conversa pelo clique e pelo teclado (Enter e Espaço, como um
// botão) e mostra a dica num balão próprio ao passar o mouse ou focar, que o leitor de tela também lê: o `title`
// nativo não abria no foco nem quebrava as linhas (revisão do Fluxo, P1 e P14).
import { BaseEdge, type EdgeProps, Handle, type Node, type NodeProps, NodeToolbar, Position, getSmoothStepPath } from '@xyflow/react'
import { Bot, Layers, Network, Sparkle } from 'lucide-react'
import { type KeyboardEvent, createContext, useContext, useId, useState } from 'react'
import { type AlvoDoNode, ENTRE_NIVEIS, type EstadoDoNode, type NodeDoFluxo, TRONCO, type TipoDeNode, dicaNoMomento } from '@shared/fluxo'
import { ROTULO_DO_NODE } from '../util'
import { MarcaHoudini } from './MarcaHoudini'
import { LogoDoOpencode } from './ModoOpencode'
import { Lampada } from './basicos'

// O orquestrador não tem ícone do lucide: leva a marca do Houdini (o coelho na cartola; a ponta da varinha é o sinal), ver Etapa.
export const TIPO: Record<TipoDeNode, { rotulo: string; Icone: typeof Bot | null }> = {
  orquestrador: { rotulo: 'Orquestrador', Icone: null },
  worker: { rotulo: 'Worker', Icone: Bot },
  subagente: { rotulo: 'Subagente', Icone: Sparkle },
  'grupo-subagentes': { rotulo: 'Subagentes', Icone: Layers },
  workflow: { rotulo: 'Workflow', Icone: Network }
}

/** A legenda do mapa: todos os estados de node, com os rótulos da lista de Conversas. */
export const LEGENDA: [EstadoDoNode, string][] = [
  ['trabalhando', ROTULO_DO_NODE.trabalhando],
  ['esperando', ROTULO_DO_NODE.esperando],
  ['parado', ROTULO_DO_NODE.parado],
  ['feito', ROTULO_DO_NODE.feito],
  ['fechado', `${ROTULO_DO_NODE.fechado} ou encerrada`]
]

/** O que o node precisa da tela: abrir a conversa e o relógio dela (o "começou há" da dica anda com ele). */
export const ContextoDoMapa = createContext<{ abrir: (alvo: NonNullable<AlvoDoNode>) => void; agora: number }>({ abrir: () => undefined, agora: 0 })

export type NoDoMapa = Node<NodeDoFluxo & Record<string, unknown>, 'etapa'>

export const rotuloDoEstado = (node: Pick<NodeDoFluxo, 'estado' | 'rotuloDoEstado'>): string => node.rotuloDoEstado ?? ROTULO_DO_NODE[node.estado]

/** O nome que o leitor de tela lê no foco: "Worker claude · Haiku 5.5, trabalhando. Abre a conversa". */
export function rotuloAcessivel(node: Pick<NodeDoFluxo, 'tipo' | 'titulo' | 'estado' | 'rotuloDoEstado' | 'alvo'>): string {
  return `${TIPO[node.tipo].rotulo} ${node.titulo}, ${rotuloDoEstado(node)}${node.alvo ? '. Abre a conversa' : ''}`
}

/** Enter e Espaço abrem o node, como num botão; Esc fecha a dica. */
export function acaoDaTecla(tecla: string): 'abrir' | 'fechar-dica' | null {
  if (tecla === 'Enter' || tecla === ' ') return 'abrir'
  if (tecla === 'Escape') return 'fechar-dica'
  return null
}

const DO_SUBAGENTE = new Set<TipoDeNode>(['subagente', 'grupo-subagentes', 'workflow'])

export function Etapa({ data }: NodeProps<NoDoMapa>) {
  const { abrir, agora } = useContext(ContextoDoMapa)
  const [comDica, setComDica] = useState(false)
  const idDaDica = useId()
  const { Icone, rotulo } = TIPO[data.tipo]
  const dica = dicaNoMomento(data, agora)
  const alvo = data.alvo

  function aoTeclar(evento: KeyboardEvent<HTMLDivElement>) {
    const acao = acaoDaTecla(evento.key)
    if (acao === 'abrir' && alvo) {
      evento.preventDefault()
      abrir(alvo)
    }
    if (acao === 'fechar-dica') setComDica(false)
  }

  // O node em si não recebe foco do React Flow (`nodesFocusable={false}`): quem recebe é este div, que abre e tem nome.
  return (
    <>
      <div
        className={`node${alvo ? ' clicavel' : ''}`}
        data-estado={data.estado}
        data-tipo={data.tipo}
        tabIndex={0}
        role={alvo ? 'button' : 'group'}
        aria-label={rotuloAcessivel(data)}
        aria-describedby={idDaDica}
        onClick={alvo ? () => abrir(alvo) : undefined}
        onKeyDown={aoTeclar}
        onMouseEnter={() => setComDica(true)}
        onMouseLeave={() => setComDica(false)}
        onFocus={() => setComDica(true)}
        onBlur={() => setComDica(false)}
      >
        <Handle type="target" id="topo" position={Position.Top} isConnectable={false} />
        {DO_SUBAGENTE.has(data.tipo) && <Handle type="target" id="esquerda" position={Position.Left} isConnectable={false} />}
        <div className="node-cabeca">
          {Icone ? (
            <Icone size={13} aria-hidden color="var(--texto-3)" />
          ) : (
            <MarcaHoudini estado={data.estado === 'trabalhando' || data.estado === 'esperando' ? data.estado : 'parado'} altura={15} />
          )}
          <span className="tipo">{rotulo}</span>
          {data.opencode && <LogoDoOpencode tamanho={12} titulo="Modo OpenCode: os workers abrem no OpenCode Go" />}
          <span className="estado">{rotuloDoEstado(data)}</span>
          <Lampada estado={data.estado} />
        </div>
        {/* Contexto usado pela sessão, da statusline, na ponta da linha do título (a cabeça não tem espaço com "esperando
            você"); sem dado (Orca, Codex, agy, antes da primeira resposta), o título fica sozinho, como antes. */}
        {data.contexto ? (
          <div className="node-titulo">
            <h4>{data.titulo}</h4>
            <span className="node-ctx">{data.contexto}</span>
          </div>
        ) : (
          <h4>{data.titulo}</h4>
        )}
        {/* Worker com papel: agente, modelo e effort numa linha menor; o título é o papel (resumoDoWorker.ts). */}
        {data.detalhe && <span className="node-detalhe">{data.detalhe}</span>}
        {/* Sem texto (o resumo só repetiria o título), sem linha; "Começando…" em tom apagado. */}
        {data.texto && <p className={data.textoApagado ? 'apagado' : undefined}>{data.texto}</p>}
        <Handle type="source" id="baixo" position={Position.Bottom} isConnectable={false} />
        {/* O tronco da lista de subagentes, perto da borda esquerda; no orquestrador a lista fica ao lado (fluxo.ts, posicionar). */}
        <Handle type="source" id="tronco" position={Position.Bottom} isConnectable={false} style={{ left: TRONCO }} />
        {data.tipo === 'orquestrador' && <Handle type="source" id="lado" position={Position.Right} isConnectable={false} />}
      </div>
      <span id={idDaDica} className="sr">
        {dica}
      </span>
      {/* Fora da escala do zoom: a dica fica legível com o mapa afastado. O leitor de tela lê a cópia acima. */}
      <NodeToolbar isVisible={comDica} position={Position.Right} align="start" offset={10} className="dica-do-node" aria-hidden>
        {dica}
      </NodeToolbar>
    </>
  )
}

/**
 * Seta em degraus. Do orquestrador para o worker, dobra só logo acima do worker, embaixo da lista de subagentes do
 * orquestrador, que fica ao lado dele; do pai para o subagente, desce pelo tronco e entra pela esquerda.
 */
export function Degrau({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, style }: EdgeProps) {
  const [caminho] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 6,
    ...(targetPosition === Position.Top ? { centerY: targetY - ENTRE_NIVEIS / 2 } : {})
  })
  return <BaseEdge path={caminho} markerEnd={markerEnd} style={style} />
}
