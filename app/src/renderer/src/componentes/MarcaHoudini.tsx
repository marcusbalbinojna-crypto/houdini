// Marca do Houdini: o H de duas hastes em cápsula e a travessa solta (app/resources/logo/houdini.svg, conceito 1).
// As hastes são --texto; a travessa é o sinal da frota (--marca-sinal), na cor do estado.
import type { Estado } from '@shared/protocolo'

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
      viewBox="48 36 160 184"
      role={rotulo ? 'img' : undefined}
      aria-label={rotulo}
      aria-hidden={rotulo ? undefined : true}
    >
      <rect className="h-haste" x="52" y="40" width="32" height="176" rx="16" />
      <rect className="h-haste" x="172" y="40" width="32" height="176" rx="16" />
      <g transform="rotate(-30 128 128)">
        <rect className="h-travessa" x="94" y="116" width="68" height="24" rx="12" />
      </g>
    </svg>
  )
}
