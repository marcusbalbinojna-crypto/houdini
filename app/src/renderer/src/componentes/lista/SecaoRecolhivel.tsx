// Seção da lista lateral com cabeçalho que abre e recolhe (projeto ou "Inativas"). O corpo recolhido sai da
// árvore de acessibilidade com `hidden`; o cabeçalho é um botão com aria-expanded ligado ao corpo.
import { ChevronRight } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import { Lampada } from '../basicos'

type Props = {
  titulo: string
  contador: number
  aberta: boolean
  aoAlternar(): void
  /** Aparência: grupo de projeto ou a seção das inativas. */
  tom: 'projeto' | 'inativas'
  icone?: ReactNode
  /** Recolhida, a seção mostra o estado mais urgente de dentro (trabalhando, esperando você). */
  lampada?: string | null
  dica?: string
  children: ReactNode
}

export function SecaoRecolhivel({ titulo, contador, aberta, aoAlternar, tom, icone, lampada, dica, children }: Props) {
  const id = useId()
  const corpo = `${id}-corpo`
  const nome = `${titulo}, ${contador === 1 ? '1 sessão' : `${contador} sessões`}`
  return (
    <section className="grupo" data-tom={tom} aria-label={titulo}>
      <h2 className="grupo-cabeca">
        <button type="button" className="grupo-alternar" data-nav="" aria-expanded={aberta} aria-controls={corpo} aria-label={nome} onClick={aoAlternar} title={dica}>
          <ChevronRight className="grupo-seta" size={13} aria-hidden />
          {icone}
          <span className="rotulo">{titulo}</span>
          {!aberta && lampada && <Lampada estado={lampada} />}
          <span className="contador" aria-hidden>
            {contador}
          </span>
        </button>
      </h2>
      <div id={corpo} className="grupo-corpo" hidden={!aberta}>
        {children}
      </div>
    </section>
  )
}
