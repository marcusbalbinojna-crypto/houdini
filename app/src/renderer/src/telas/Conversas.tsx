// Tela principal (M1): sessões à esquerda, conversa no centro, task à direita.
import { useOrq } from '../estado'
import { AreaDaConversa } from './AreaDaConversa'
import { ListaDeSessoes } from './ListaDeSessoes'
import { PainelDaTask } from './PainelDaTask'

export function Conversas() {
  const { estado, nav } = useOrq()
  const sessao = estado?.sessoes.find((s) => s.id === nav.sessao) ?? null
  return (
    <div className="conversas">
      <ListaDeSessoes />
      <AreaDaConversa sessao={sessao} />
      <PainelDaTask sessao={sessao} />
    </div>
  )
}
