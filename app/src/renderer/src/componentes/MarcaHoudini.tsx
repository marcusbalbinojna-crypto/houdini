// Marca do Houdini: o coelho na cartola do ícone do app (app/resources/logo/houdini.png, mix-2 3d), cortado logo abaixo da aba da cartola.
// A arte vem sem a ponta da varinha; a ponta é desenhada aqui e acende no sinal da frota (--marca-sinal), na cor do estado.
import { useId } from 'react'
import type { Estado } from '@shared/protocolo'
import arte from './marca-houdini.png'

export type EstadoDaFrota = 'trabalhando' | 'esperando' | 'parado'

export interface ResumoDaFrota {
  trabalhando: number
  esperando: number
  tasksAbertas: number
  estado: EstadoDaFrota
  texto: string
}

/** Contagens da faixa de status e o sinal da marca: âmbar se alguém espera o Marcus, senão verde se há trabalho, senão cinza. */
export function resumoDaFrota(estado: Pick<Estado, 'sessoes' | 'tasks'>): ResumoDaFrota {
  const trabalhando = estado.sessoes.filter((s) => s.estado === 'working').length
  const esperando = estado.sessoes.filter((s) => s.marca === 'pedido' || s.marca === 'decisao').length
  const tasksAbertas = estado.tasks.filter((t) => t.estado !== 'concluida' && t.estado !== 'cancelada').length
  const sinal: EstadoDaFrota = esperando > 0 ? 'esperando' : trabalhando > 0 ? 'trabalhando' : 'parado'
  const texto = sinal === 'esperando' ? `${esperando} esperando você` : sinal === 'trabalhando' ? `${trabalhando} trabalhando` : 'tudo parado'
  return { trabalhando, esperando, tasksAbertas, estado: sinal, texto }
}

interface Props {
  estado: EstadoDaFrota
  /** Altura em px; a largura acompanha a proporção da marca. */
  altura: number
  /** Texto para leitor de tela; sem ele a marca é decorativa. */
  rotulo?: string
  /** Pulso da ponta enquanto a frota trabalha. Só a marca do topo pulsa. */
  pulso?: boolean
}

/** A ponta da varinha, no mesmo eixo da haste da arte (cápsula de 26 de largura). */
const PONTA = { x1: '670.4', y1: '172', x2: '638.3', y2: '242' } as const
/** Região dos halos, em unidades da arte: a ponta com folga de 3 desvios do desfoque largo (30) para cada lado. */
const REGIAO_DO_HALO = { filterUnits: 'userSpaceOnUse', x: '520', y: '60', width: '270', height: '300', colorInterpolationFilters: 'sRGB' } as const

/**
 * Halo sem o corpo: a sombra que o `drop-shadow(0 0 <desvio>px <cor com a opacidade>)` faz da ponta (o Chromium usa o
 * raio como desvio do desfoque), sem a ponta por cima. A cor vem do CSS (`.h-halo-cor`, o sinal da frota).
 */
function FiltroDoHalo({ id, desvio, opacidade }: { id: string; desvio: number; opacidade: number }) {
  return (
    <filter id={id} {...REGIAO_DO_HALO}>
      <feGaussianBlur in="SourceAlpha" stdDeviation={desvio} result="contorno" />
      <feFlood className="h-halo-cor" floodOpacity={opacidade} />
      <feComposite in2="contorno" operator="in" />
    </filter>
  )
}

export function MarcaHoudini({ estado, altura, rotulo, pulso = false }: Props) {
  const id = useId().replace(/[^\w-]/g, '')
  return (
    <svg
      className="h-marca"
      data-estado={estado}
      style={{ height: altura }}
      viewBox="0 0 685 735"
      role={rotulo ? 'img' : undefined}
      aria-label={rotulo}
      aria-hidden={rotulo ? undefined : true}
    >
      {pulso && (
        <defs>
          <FiltroDoHalo id={`h-halo-largo-${id}`} desvio={30} opacidade={0.7} />
          <FiltroDoHalo id={`h-halo-curto-${id}`} desvio={10} opacidade={0.35} />
        </defs>
      )}
      <image href={arte} x="0" y="0" width="685" height="735.4" />
      {/* Pulso da marca do topo (P4): atrás da ponta, o halo largo e o curto, só o halo, sem o corpo da linha, que se
          cruzam por opacidade. Animar o drop-shadow redesenhava o filtro a cada quadro; e uma cópia inteira da ponta
          somava cobertura nas bordas suavizadas e clareava a ponta. Fora do topo trabalhando, não aparecem. */}
      {pulso && (
        <>
          <g className="h-brilho h-brilho-largo">
            <line className="h-halo" filter={`url(#h-halo-largo-${id})`} {...PONTA} />
          </g>
          <g className="h-brilho h-brilho-curto">
            <line className="h-halo" filter={`url(#h-halo-curto-${id})`} {...PONTA} />
          </g>
        </>
      )}
      <line className="h-ponta" {...PONTA} />
    </svg>
  )
}
