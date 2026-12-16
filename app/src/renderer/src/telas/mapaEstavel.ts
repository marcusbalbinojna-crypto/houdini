// Nodes e setas do Fluxo estáveis entre retratos (S3 e). O retrato chega inteiro a cada evento do motor e o mapa era
// refeito com objetos novos, e o React Flow refazia os nodes internos e redesenhava todos. Puro.
import { iguais } from '../iguais'

/**
 * A lista nova com os itens da anterior reaproveitados pela chave estável (o `id` do node ou da seta) quando o
 * conteúdo é o mesmo: o React Flow reconhece o objeto de antes e não refaz o node. Sem mudança nenhuma (mesmos itens,
 * na mesma ordem), devolve a própria lista anterior, e o mapa nem recebe lista nova.
 */
export function reaproveitar<T extends { id: string }>(anteriores: readonly T[], novos: readonly T[]): T[] {
  if (!anteriores.length) return novos as T[]
  const porId = new Map(anteriores.map((item) => [item.id, item]))
  let igualATudo = anteriores.length === novos.length
  const lista = novos.map((novo, i) => {
    const antes = porId.get(novo.id)
    if (antes && iguais(antes, novo)) {
      if (anteriores[i] !== antes) igualATudo = false
      return antes
    }
    igualATudo = false
    return novo
  })
  return igualATudo ? (anteriores as T[]) : lista
}
