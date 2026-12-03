// Uma das quatro colunas fixas do kanban (M3): título, contador, "+" com o campo de título e a lista de cartões.
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { type ColunaDoKanban as Coluna, LIMITE_DO_TITULO, TITULO_DA_COLUNA, cartoesDaColuna, novoIdDeCartao } from '@shared/kanban'
import { CartaoDoKanban } from './CartaoDoKanban'
import { useKanbanAtual } from './useKanban'

/** Campo de título do cartão novo: Enter cria no fim da coluna e deixa o campo aberto para o próximo; Esc cancela. */
function NovoCartao({ coluna, fechar }: { coluna: Coluna; fechar(): void }) {
  const { mudar } = useKanbanAtual()
  const [titulo, setTitulo] = useState('')
  const criar = () => {
    const limpo = titulo.trim()
    if (!limpo) return fechar()
    setTitulo('')
    void mudar({ tipo: 'criar', id: novoIdDeCartao(), coluna, titulo: limpo })
  }
  return (
    <li className="novo-cartao">
      <input
        type="text"
        autoFocus
        value={titulo}
        maxLength={LIMITE_DO_TITULO}
        placeholder="Título do cartão"
        aria-label={`Título do cartão novo em ${TITULO_DA_COLUNA[coluna]}`}
        onChange={(e) => setTitulo(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            criar()
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            fechar()
          }
        }}
        onBlur={() => !titulo.trim() && fechar()}
      />
      <span className="dica">Enter cria · Esc cancela</span>
    </li>
  )
}

export function ColunaDoKanban({ coluna }: { coluna: Coluna }) {
  const { kanban } = useKanbanAtual()
  const [criando, setCriando] = useState(false)
  const cartoes = cartoesDaColuna(kanban, coluna)
  const titulo = TITULO_DA_COLUNA[coluna]
  return (
    <section className="coluna-quadro coluna-kanban" aria-label={titulo}>
      <header>
        <span className="rotulo">{titulo}</span>
        <span className="contador" aria-label={`${cartoes.length} ${cartoes.length === 1 ? 'cartão' : 'cartões'}`}>
          {cartoes.length}
        </span>
        <button type="button" className="botao fantasma icone pequeno" onClick={() => setCriando(true)} title={`Novo cartão em ${titulo}`} aria-label={`Novo cartão em ${titulo}`}>
          <Plus size={14} aria-hidden />
        </button>
      </header>
      <ul className="cartoes">
        {cartoes.map((c) => (
          <li key={c.id}>
            <CartaoDoKanban cartao={c} />
          </li>
        ))}
        {criando && <NovoCartao coluna={coluna} fechar={() => setCriando(false)} />}
        {!cartoes.length && !criando && <li className="coluna-vazia dica">Nenhum cartão. Use + para criar.</li>}
      </ul>
    </section>
  )
}
