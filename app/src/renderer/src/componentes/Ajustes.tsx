// Ajustes (engrenagem do topo): as escolhas de como o app se apresenta, em linguagem simples. Cada escolha grava na
// hora nas preferências; não há botão de salvar. Hoje: a vista com que as sessões abrem e o painel lateral da task.
import { MessageSquare, PanelRightClose, PanelRightOpen, TerminalSquare, X } from 'lucide-react'
import { type ReactNode, useEffect, useId } from 'react'
import { useOrq } from '../estado'

type Opcao<T extends string> = { valor: T; titulo: string; texto: string; icone: ReactNode }

/** Grupo de opções em cartões: um rádio de verdade por opção, para teclado e leitor de tela. */
function Escolha<T extends string>({ titulo, dica, valor, opcoes, aoMudar }: { titulo: string; dica: string; valor: T; opcoes: Opcao<T>[]; aoMudar(valor: T): void }) {
  const id = useId()
  return (
    <fieldset className="ajuste">
      <legend className="ajuste-titulo">{titulo}</legend>
      <p className="ajuste-dica" id={`${id}-dica`}>
        {dica}
      </p>
      <div className="ajuste-opcoes">
        {opcoes.map((o) => (
          <label key={o.valor} className="ajuste-opcao">
            <input type="radio" name={id} value={o.valor} checked={valor === o.valor} onChange={() => aoMudar(o.valor)} aria-describedby={`${id}-dica`} />
            <span className="ajuste-icone" aria-hidden>
              {o.icone}
            </span>
            <span className="ajuste-texto">
              <span className="ajuste-nome">{o.titulo}</span>
              <span className="ajuste-explica">{o.texto}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Ajustes() {
  const { abrirAjustes, vistaPadrao, mudarVistaPadrao, painelAberto, abrirPainel } = useOrq()

  useEffect(() => {
    const fechar = (e: KeyboardEvent) => e.key === 'Escape' && abrirAjustes(false)
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [abrirAjustes])

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && abrirAjustes(false)}>
      <div className="dialogo ajustes" role="dialog" aria-modal="true" aria-labelledby="titulo-ajustes">
        <header>
          <h2 id="titulo-ajustes">Ajustes</h2>
          <button type="button" className="botao fantasma icone" onClick={() => abrirAjustes(false)} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <Escolha
            titulo="Abrir sessões em"
            dica="Como uma conversa aparece quando você a abre. Dá para trocar em cada conversa pelo botão Chat | Terminal; a troca feita lá vale só para ela."
            valor={vistaPadrao}
            aoMudar={mudarVistaPadrao}
            opcoes={[
              { valor: 'chat', titulo: 'Chat', texto: 'As mensagens e um campo para escrever.', icone: <MessageSquare size={18} /> },
              { valor: 'terminal', titulo: 'Terminal', texto: 'A tela original do Claude Code.', icone: <TerminalSquare size={18} /> }
            ]}
          />
          <Escolha
            titulo="Painel da task, à direita"
            dica="O resumo da task da conversa aberta. Recolhido, sobra mais espaço para a conversa; ele volta pelo botão na borda direita."
            valor={painelAberto ? 'aberto' : 'recolhido'}
            aoMudar={(v) => abrirPainel(v === 'aberto')}
            opcoes={[
              { valor: 'aberto', titulo: 'Mostrar', texto: 'O painel fica ao lado da conversa.', icone: <PanelRightOpen size={18} /> },
              { valor: 'recolhido', titulo: 'Recolher', texto: 'Só uma faixa fina na borda.', icone: <PanelRightClose size={18} /> }
            ]}
          />
          <p className="dica">As escolhas ficam gravadas e valem na próxima vez que você abrir o app.</p>
        </div>
      </div>
    </div>
  )
}
