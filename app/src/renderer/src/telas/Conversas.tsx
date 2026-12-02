// Tela principal (M1): sessões à esquerda, conversa no centro, task à direita. O painel da task recolhe numa faixa
// fina e a largura vai para o centro; aberto ou recolhido fica nas preferências.
// O centro depende da origem: sessão do app abre no chat da transcrição dela, com o terminal de verdade a um clique;
// sessão do Orca, o chat lido do Orca.
import { useOrq } from '../estado'
import { AreaDaConversa } from './AreaDaConversa'
import { ConversaNoTerminal } from './ConversaNoTerminal'
import { ListaDeSessoes } from './ListaDeSessoes'
import { PainelDaTask } from './PainelDaTask'

export function Conversas() {
  const { estado, nav, painelAberto } = useOrq()
  const sessao = estado?.sessoes.find((s) => s.id === nav.sessao) ?? null
  return (
    <div className={`conversas${painelAberto ? '' : ' painel-recolhido'}`}>
      <ListaDeSessoes />
      {sessao?.origem === 'app' ? <ConversaNoTerminal sessao={sessao} /> : <AreaDaConversa sessao={sessao} />}
      <PainelDaTask sessao={sessao} />
    </div>
  )
}
