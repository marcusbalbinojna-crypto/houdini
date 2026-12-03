// Cartão fechado do kanban: título (abre o detalhe), a primeira linha da descrição e o "Mover para…" (M5), que leva o
// cartão para o fim da coluna escolhida. U3 acrescenta prioridade, entregas, etiquetas e prazo; U4, o "Mandar ao
// orquestrador" e a etiqueta de andamento.
import { useState } from 'react'
import { type CartaoDoKanban as Cartao, COLUNAS_DO_KANBAN, TITULO_DA_COLUNA, resumoDaDescricao } from '@shared/kanban'
import { DialogoDoCartao } from './DialogoDoCartao'
import { useKanbanAtual } from './useKanban'

export function CartaoDoKanban({ cartao }: { cartao: Cartao }) {
  const { mudar } = useKanbanAtual()
  const [aberto, setAberto] = useState(false)
  const resumo = resumoDaDescricao(cartao.descricao)
  return (
    <article className="cartao-task cartao-kanban">
      <button type="button" className="titulo-do-cartao" onClick={() => setAberto(true)} title="Abrir o cartão">
        <h3>{cartao.titulo}</h3>
      </button>
      {resumo && <span className="pedido">{resumo}</span>}
      <div className="acoes">
        <select
          className="menu-mover"
          value=""
          aria-label={`Mover "${cartao.titulo}" para outra coluna`}
          title="Mover para outra coluna (vai para o fim dela)"
          onChange={(e) => {
            const destino = COLUNAS_DO_KANBAN.find((c) => c === e.target.value)
            if (destino) void mudar({ tipo: 'mover', id: cartao.id, coluna: destino, posicao: null })
          }}
        >
          <option value="" disabled>
            Mover para…
          </option>
          {COLUNAS_DO_KANBAN.filter((c) => c !== cartao.coluna).map((c) => (
            <option key={c} value={c}>
              {TITULO_DA_COLUNA[c]}
            </option>
          ))}
        </select>
      </div>
      {aberto && <DialogoDoCartao id={cartao.id} fechar={() => setAberto(false)} />}
    </article>
  )
}
