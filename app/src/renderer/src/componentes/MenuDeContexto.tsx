// Menu de contexto (botão direito ou tecla de menu), junto ao ponteiro ou à linha. É um role="menu" de verdade, ao
// contrário do painel ⋯ do cabeçalho (MenuDaConversa): só itens de ação. Setas sobem e descem (dando a volta), Home e
// End vão às pontas, Enter ou Espaço ativam, Esc e Tab fecham e devolvem o foco a quem abriu; clique fora, roda do
// mouse fora e janela redimensionada fecham sem mexer no foco. Fica num portal, em posição fixa, sem sair da janela.
import type { LucideIcon } from 'lucide-react'
import { Fragment, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type Ancora, type Ponto, posicionarMenu } from './lista/acoesDaSessao'

export type ItemDoMenu = {
  id: string
  rotulo: string
  Icone: LucideIcon
  desabilitado?: boolean
  dica?: string
  atencao?: boolean
  /** Separador antes do item. */
  separado?: boolean
}

type Props = {
  /** Nome acessível do menu ("Ações de <sessão>"). */
  rotulo: string
  itens: ItemDoMenu[]
  ancora: Ancora
  aoEscolher(id: string): void
  /** `devolverFoco`: Esc ou Tab (o foco volta a quem abriu); falso no clique fora, roda do mouse ou janela. */
  aoFechar(devolverFoco: boolean): void
}

const itensDo = (raiz: HTMLElement | null): HTMLElement[] => (raiz ? [...raiz.querySelectorAll<HTMLElement>('[role="menuitem"]')] : [])

export function MenuDeContexto({ rotulo, itens, ancora, aoEscolher, aoFechar }: Props) {
  const raiz = useRef<HTMLDivElement>(null)
  const [posicao, setPosicao] = useState<Ponto | null>(null)
  const fechar = useRef(aoFechar)
  fechar.current = aoFechar

  // Mede antes de pintar e encaixa na janela: perto da borda de baixo, abre para cima. De novo quando um rótulo muda
  // ("Confirmar encerrar" é mais largo).
  const rotulos = itens.map((i) => i.rotulo).join('|')
  useLayoutEffect(() => {
    const el = raiz.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setPosicao(posicionarMenu(ancora, { largura: width, altura: height }, { largura: window.innerWidth, altura: window.innerHeight }))
  }, [ancora, rotulos])

  // Ao abrir, o foco vai ao primeiro item que age. Só depois de posicionado: escondido (visibility), o focus() não pega.
  const posicionado = posicao !== null
  useEffect(() => {
    if (!posicionado) return
    const lista = itensDo(raiz.current)
    ;(lista.find((el) => el.getAttribute('aria-disabled') !== 'true') ?? lista[0])?.focus()
  }, [ancora, posicionado])

  useEffect(() => {
    const dentro = (alvo: EventTarget | null) => alvo instanceof Node && raiz.current?.contains(alvo) === true
    const fora = (e: Event) => {
      if (!dentro(e.target)) fechar.current(false)
    }
    const janela = () => fechar.current(false)
    // Captura: o clique fora fecha antes de a outra linha abrir o dela (botão direito noutra linha troca de menu).
    // A roda, e não o evento "scroll": esse chega atrasado da rolagem que trouxe a linha à vista e fecharia o menu
    // recém-aberto. A barra de rolagem fecha pelo mousedown.
    document.addEventListener('mousedown', fora, true)
    document.addEventListener('wheel', fora, { capture: true, passive: true })
    window.addEventListener('resize', janela)
    window.addEventListener('blur', janela)
    return () => {
      document.removeEventListener('mousedown', fora, true)
      document.removeEventListener('wheel', fora, { capture: true })
      window.removeEventListener('resize', janela)
      window.removeEventListener('blur', janela)
    }
  }, [])

  function aoTeclar(e: KeyboardEvent<HTMLDivElement>) {
    const lista = itensDo(raiz.current)
    const i = lista.indexOf(document.activeElement as HTMLElement)
    const ir = (n: number) => {
      e.preventDefault()
      lista[(n + lista.length) % lista.length]?.focus()
    }
    // Nada daqui sobe para a lista (setas, F, Enter): o menu é um mundo à parte enquanto aberto.
    e.stopPropagation()
    if (e.key === 'ArrowDown') ir(i + 1)
    else if (e.key === 'ArrowUp') ir(i < 0 ? -1 : i - 1)
    else if (e.key === 'Home') ir(0)
    else if (e.key === 'End') ir(-1)
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      fechar.current(true)
    }
  }

  return createPortal(
    <div
      ref={raiz}
      className="menu-contexto"
      role="menu"
      aria-label={rotulo}
      aria-orientation="vertical"
      tabIndex={-1}
      style={{ left: posicao?.x ?? ancora.x, top: posicao?.y ?? ancora.y, visibility: posicao ? undefined : 'hidden' }}
      onKeyDown={aoTeclar}
      // O menu nativo não aparece por cima do nosso (nem pela tecla de menu com o foco num item).
      onContextMenu={(e) => e.preventDefault()}
    >
      {itens.map(({ id, rotulo: texto, Icone, desabilitado, dica, atencao, separado }) => (
        <Fragment key={id}>
          {separado && <div className="menu-contexto-separador" role="separator" />}
          <button
            type="button"
            role="menuitem"
            className="menu-contexto-item"
            tabIndex={-1}
            aria-disabled={desabilitado || undefined}
            data-atencao={atencao || undefined}
            title={dica}
            onClick={() => {
              if (!desabilitado) aoEscolher(id)
            }}
            // O ponteiro leva o foco junto: setas seguem de onde o mouse está, como num menu nativo.
            onMouseMove={(e) => {
              if (document.activeElement !== e.currentTarget) e.currentTarget.focus()
            }}
          >
            <Icone size={14} aria-hidden />
            <span className="menu-contexto-rotulo">{texto}</span>
          </button>
        </Fragment>
      ))}
    </div>,
    document.body
  )
}
