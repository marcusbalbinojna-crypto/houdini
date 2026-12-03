// Cartão fechado do kanban: título (abre o detalhe), a primeira linha da descrição e o "Mover para…" (M5), que leva o
// cartão para o fim da coluna escolhida. U3 acrescenta prioridade, entregas, etiquetas e prazo; U4, o "Mandar ao
// orquestrador" e a etiqueta de andamento.
import { CalendarDays, ListChecks } from 'lucide-react'
import { useState } from 'react'
import {
  type CartaoDoKanban as Cartao,
  COLUNAS_DO_KANBAN,
  ROTULO_DA_PRIORIDADE,
  TITULO_DA_COLUNA,
  chipDoPrazo,
  dataLocal,
  progressoDasEntregas,
  resumoDaDescricao
} from '@shared/kanban'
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
      <CamposDoCartao cartao={cartao} />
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

const DICA_DO_PRAZO = { venceu: 'Prazo vencido', hoje: 'Prazo hoje', amanha: 'Prazo amanhã', data: 'Prazo' } as const

/** Prioridade, entregas, prazo e etiquetas (M13). Campo vazio não desenha nada; nenhum preenchido, nem a linha (AT-K17). */
function CamposDoCartao({ cartao }: { cartao: Cartao }) {
  const { feitas, total } = progressoDasEntregas(cartao.entregas)
  const prazo = chipDoPrazo(cartao.prazo, dataLocal())
  const etiquetas = cartao.etiquetas ?? []
  const prioridade = cartao.prioridade ?? null
  if (!prioridade && !total && !prazo && !etiquetas.length) return null
  return (
    <div className="linha campos-do-cartao">
      {prioridade && (
        <span className={`prioridade prioridade-${prioridade}`} title={`Prioridade ${ROTULO_DA_PRIORIDADE[prioridade].toLowerCase()}`}>
          {ROTULO_DA_PRIORIDADE[prioridade]}
        </span>
      )}
      {total > 0 && (
        <span className={`progresso-entregas${feitas === total ? ' completo' : ''}`} title={`${feitas} de ${total} entregas feitas`}>
          <ListChecks size={13} aria-hidden />
          {feitas}/{total}
        </span>
      )}
      {prazo && (
        <span className={`chip-prazo ${prazo.tipo}`} title={`${DICA_DO_PRAZO[prazo.tipo]}: ${prazo.data}`}>
          <CalendarDays size={12} aria-hidden />
          {prazo.rotulo}
        </span>
      )}
      {etiquetas.map((e) => (
        <span key={e} className="etiqueta etiqueta-livre" title={e}>
          {e}
        </span>
      ))}
    </div>
  )
}
