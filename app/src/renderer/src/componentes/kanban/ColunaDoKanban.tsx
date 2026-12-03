// Uma das quatro colunas fixas do kanban (M3): título, contador, "+" com o campo de título e a lista de cartões.
// U2 (M10): cada cartão é arrastável e a lista da coluna aceita o cartão mesmo vazia (Decisão 120).
import { useDroppable } from '@dnd-kit/react'
import { useSortable } from '@dnd-kit/react/sortable'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { type CartaoDoKanban as Cartao, type ColunaDoKanban as Coluna, LIMITE_DO_TITULO, TITULO_DA_COLUNA, cartoesDaColuna, novoIdDeCartao } from '@shared/kanban'
import { TIPO_DO_CARTAO } from './arrastar'
import './arrastar.css'
import { CartaoDoKanban } from './CartaoDoKanban'
import { useKanbanAtual } from './useKanban'

/**
 * Prioridade da lista como alvo (`CollisionPriority` do @dnd-kit/abstract). Com cartões, `Low` (1): com o ponteiro
 * sobre um cartão, o alvo é o cartão, não a coluna. Vazia, `Normal` (2), a mesma dos cartões: senão as setas do
 * teclado nunca escolhem a coluna vazia enquanto houver um cartão naquela direção.
 */
const prioridadeDaColuna = (vazia: boolean): number => (vazia ? 2 : 1)

/**
 * O `<li>` do cartão é o elemento arrastável: com o foco nele (Tab), Enter ou Espaço pega, as setas movem, Enter,
 * Espaço ou Tab soltam e Esc devolve. O grupo do sortable é a coluna; o índice, a posição na coluna.
 */
function CartaoArrastavel({ cartao, indice }: { cartao: Cartao; indice: number }) {
  const { ref, isDragSource } = useSortable({ id: cartao.id, index: indice, group: cartao.coluna, type: TIPO_DO_CARTAO, accept: TIPO_DO_CARTAO })
  return (
    <li ref={ref} tabIndex={0} data-cartao={cartao.id} className={isDragSource ? 'cartao-arrastavel arrastando' : 'cartao-arrastavel'} aria-label={cartao.titulo}>
      <CartaoDoKanban cartao={cartao} />
    </li>
  )
}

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
  const { ref, isDropTarget } = useDroppable({ id: coluna, type: 'coluna', accept: TIPO_DO_CARTAO, collisionPriority: prioridadeDaColuna(!cartoes.length) })
  return (
    <section className={isDropTarget ? 'coluna-quadro coluna-kanban alvo-do-arraste' : 'coluna-quadro coluna-kanban'} aria-label={titulo}>
      <header>
        <span className="rotulo">{titulo}</span>
        <span className="contador" aria-label={`${cartoes.length} ${cartoes.length === 1 ? 'cartão' : 'cartões'}`}>
          {cartoes.length}
        </span>
        <button type="button" className="botao fantasma icone pequeno" onClick={() => setCriando(true)} title={`Novo cartão em ${titulo}`} aria-label={`Novo cartão em ${titulo}`}>
          <Plus size={14} aria-hidden />
        </button>
      </header>
      <ul className="cartoes" ref={ref}>
        {cartoes.map((c, indice) => (
          <CartaoArrastavel key={c.id} cartao={c} indice={indice} />
        ))}
        {criando && <NovoCartao coluna={coluna} fechar={() => setCriando(false)} />}
        {!cartoes.length && !criando && <li className="coluna-vazia dica">Nenhum cartão. Use + para criar.</li>}
      </ul>
    </section>
  )
}
