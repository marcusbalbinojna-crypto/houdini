// Marca do Houdini: o coelho na cartola do ícone do app (app/resources/logo/houdini.png, mix-2 3d), cortado logo abaixo da aba da cartola.
// A arte vem sem a ponta da varinha; a ponta é desenhada aqui e acende no sinal da frota (--marca-sinal), na cor do estado.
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
}

export function MarcaHoudini({ estado, altura, rotulo }: Props) {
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
      <image href={arte} x="0" y="0" width="685" height="735.4" />
      {/* Brilhos do pulso da marca do topo: duas cópias da ponta atrás dela, uma com o halo largo e outra com o curto,
          que se cruzam só por opacidade (P4: animar o drop-shadow redesenhava o filtro a cada quadro). Fora do topo
          trabalhando, não aparecem. */}
      <line className="h-brilho h-brilho-largo" x1="670.4" y1="172" x2="638.3" y2="242" />
      <line className="h-brilho h-brilho-curto" x1="670.4" y1="172" x2="638.3" y2="242" />
      {/* Ponta da varinha, no mesmo eixo da haste da arte (cápsula de 26 de largura). */}
      <line className="h-ponta" x1="670.4" y1="172" x2="638.3" y2="242" />
    </svg>
  )
}
