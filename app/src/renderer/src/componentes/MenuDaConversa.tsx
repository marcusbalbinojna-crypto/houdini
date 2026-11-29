// O menu ⋯ do cabeçalho da conversa: guarda o que não precisa ficar à vista (projeto, código, agente, estado, pasta,
// modo de gasto e encerrar). Abre por clique ou teclado; fecha com Esc (o foco volta ao botão) ou com clique fora.
// É um painel e não um role="menu": tem um select dentro, e o Tab percorre os campos como num formulário.
import { MoreHorizontal } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'

export function MenuDaConversa({ children }: { children: ReactNode }) {
  const [aberto, setAberto] = useState(false)
  const id = useId()
  const raiz = useRef<HTMLDivElement>(null)
  const botao = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!aberto) return
    // O primeiro campo do painel recebe o foco, para o teclado seguir dali.
    raiz.current?.querySelector<HTMLElement>('.menu-conversa-painel select, .menu-conversa-painel button')?.focus()
    const fora = (e: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false)
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setAberto(false)
      botao.current?.focus()
    }
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', tecla, true)
    return () => {
      document.removeEventListener('mousedown', fora)
      document.removeEventListener('keydown', tecla, true)
    }
  }, [aberto])

  return (
    <div className="menu-conversa" ref={raiz}>
      <button
        ref={botao}
        type="button"
        className="botao-icone"
        aria-label="Mais opções da conversa"
        title="Mais opções"
        aria-haspopup="dialog"
        aria-expanded={aberto}
        aria-controls={id}
        onClick={() => setAberto((v) => !v)}
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {aberto && (
        <div id={id} className="menu-conversa-painel" role="dialog" aria-label="Opções da conversa">
          {children}
        </div>
      )}
    </div>
  )
}
