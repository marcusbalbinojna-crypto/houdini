// Tela principal (M1): sessões à esquerda, conversa no centro, task à direita. O painel da task recolhe numa faixa
// fina e a largura vai para o centro; aberto ou recolhido fica nas preferências.
// O centro abre no chat da transcrição da sessão, com o terminal de verdade a um clique; sem sessão escolhida, o estado vazio.
import { MarcaHoudini } from '../componentes/MarcaHoudini'
import { useOrq } from '../estado'
import { ConversaNoTerminal } from './ConversaNoTerminal'
import { ListaDeSessoes } from './ListaDeSessoes'
import { PainelDaTask } from './PainelDaTask'

export function Conversas() {
  const { estado, nav, painelAberto } = useOrq()
  const sessao = estado?.sessoes.find((s) => s.id === nav.sessao) ?? null
  return (
    <div className={`conversas${painelAberto ? '' : ' painel-recolhido'}`}>
      <ListaDeSessoes />
      {sessao ? (
        <ConversaNoTerminal sessao={sessao} />
      ) : (
        <main className="coluna">
          <div className="vazio">
            <span className="marca-vazia">
              <MarcaHoudini estado="parado" altura={44} />
            </span>
            <h2>Escolha uma sessão na lista.</h2>
          </div>
        </main>
      )}
      <PainelDaTask sessao={sessao} />
    </div>
  )
}
