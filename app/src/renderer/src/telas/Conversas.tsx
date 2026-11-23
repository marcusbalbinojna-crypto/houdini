// Tela principal (M1): sessões à esquerda, conversa no centro, task à direita.
// O centro depende da origem: terminal de verdade para sessão do app, chat lido do Orca para sessão do Orca.
import { useOrq } from '../estado'
import { AreaDaConversa } from './AreaDaConversa'
import { ConversaNoTerminal } from './ConversaNoTerminal'
import { ListaDeSessoes } from './ListaDeSessoes'
import { PainelDaTask } from './PainelDaTask'

export function Conversas() {
  const { estado, nav } = useOrq()
  const sessao = estado?.sessoes.find((s) => s.id === nav.sessao) ?? null
  return (
    <div className="conversas">
      <ListaDeSessoes />
      {sessao?.origem === 'app' ? <ConversaNoTerminal sessao={sessao} /> : <AreaDaConversa sessao={sessao} />}
      <PainelDaTask sessao={sessao} />
    </div>
  )
}
