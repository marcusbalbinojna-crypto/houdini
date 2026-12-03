// Fim de um arraste do kanban (DESIGN_KANBAN_DE_PROJETOS, Decisão 120): traduz o que o @dnd-kit deixou no cartão
// arrastado na operação `mover` (Decisão 118), a mesma do "Mover para…". Puro, sem DOM: os tipos abaixo são só a parte
// do `SortableDraggable` e do `Droppable` do @dnd-kit/dom que a função lê, para o teste montar os casos à mão.
import { COLUNAS_DO_KANBAN, type ColunaDoKanban, type OperacaoDoKanban } from '@shared/kanban'

type Id = string | number

/** O cartão arrastado. `sortable` só existe no `SortableDraggable` (o `isSortable` do @dnd-kit confere o mesmo). */
export type OrigemDoArraste = {
  id: Id
  sortable?: { initialGroup: Id | undefined; group: Id | undefined; initialIndex: number; index: number }
}

/** Onde o cartão foi solto: outro cartão (sortable) ou a lista de uma coluna (`useDroppable`, id = coluna). */
export type AlvoDoArraste = { id: Id; sortable?: unknown }

export const TIPO_DO_CARTAO = 'cartao'

const ehColuna = (valor: Id | undefined): valor is ColunaDoKanban => (COLUNAS_DO_KANBAN as readonly unknown[]).includes(valor)

/**
 * A operação do arraste, ou `null` quando nada muda. O grupo do sortable é a coluna; o índice final é a `posicao` da
 * Decisão 118 (índice na coluna de destino, sem o próprio cartão).
 *
 * Coluna vazia: o reordenar otimista do @dnd-kit só age quando o alvo é outro cartão, então soltar na lista de uma
 * coluna (alvo que não é sortable) deixa o grupo do cartão como estava. Nesse caso o destino é a coluna do alvo, no fim
 * dela; se a coluna do alvo é a mesma em que o cartão já aparece, vale o índice que a tela mostra.
 */
export function operacaoDoArraste(source: OrigemDoArraste | null, target: AlvoDoArraste | null = null): OperacaoDoKanban | null {
  const s = source?.sortable
  if (!source || !s) return null
  if (typeof source.id !== 'string') return null
  if (!ehColuna(s.initialGroup) || !ehColuna(s.group)) return null
  const id = source.id
  if (target && !target.sortable && target.id !== s.group) {
    if (!ehColuna(target.id)) return null
    return { tipo: 'mover', id, coluna: target.id, posicao: null }
  }
  if (s.initialGroup === s.group && s.initialIndex === s.index) return null
  return { tipo: 'mover', id, coluna: s.group, posicao: Math.max(0, s.index) }
}
