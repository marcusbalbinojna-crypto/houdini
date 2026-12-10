// O cartão "Permitir *X* nesta conversa?" (DESIGN_COMPUTER_USE_NO_APP, C5, C6, C7, S2, Decisão 148): no topo da
// conversa dona da chave, acima das decisões. Mostra o ícone e o caminho do executável, a janela alvo e a sessão que
// pediu. Permitir vale nesta conversa até o Houdini reiniciar; Sempre permitir grava na lista dos Ajustes; sem resposta
// em 5 min, conta como negado.
import { AppWindow } from 'lucide-react'
import { useState } from 'react'
import type { PedidoDeAprovacao, RespostaDoCartao } from '@shared/computer'
import { mensagemDeErro, useOrq } from '../estado'

export function CartaoDeApp({ pedido }: { pedido: PedidoDeAprovacao }) {
  const { avisar } = useOrq()
  const [ocupado, setOcupado] = useState(false)
  // Cliente remoto (Decisão 148): a chave leva o título da janela, e tudo o que aparecer nela fica ao alcance.
  const remoto = pedido.app.executavel.includes('|')
  async function responder(resposta: RespostaDoCartao): Promise<void> {
    setOcupado(true)
    try {
      const r = await window.orq.responderCartaoDoComputer(pedido.id, resposta)
      if (!r.ok) avisar(r.motivo ?? 'Não deu para responder este pedido.', 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <section className="cartao atencao cartao-de-app" aria-label={`Permitir ${pedido.app.nome} nesta conversa?`}>
      <div className="cartao-de-app-corpo">
        {pedido.icone ? <img className="cartao-de-app-icone" src={pedido.icone} alt="" width={32} height={32} /> : <AppWindow className="cartao-de-app-icone" size={32} aria-hidden />}
        <div className="cartao-de-app-texto">
          <p className="cartao-de-app-pergunta">
            Permitir <b>{pedido.app.nome}</b> nesta conversa?
          </p>
          {remoto && <p className="cartao-de-app-alerta">Tudo o que aparecer nesta janela remota poderá ser clicado e digitado.</p>}
          <dl className="cartao-de-app-detalhes">
            <dt>App</dt>
            <dd className="mono" title={pedido.app.caminho ?? undefined}>
              {pedido.app.caminho ?? pedido.app.executavel}
            </dd>
            {pedido.janela && (
              <>
                <dt>Janela</dt>
                <dd>{pedido.janela}</dd>
              </>
            )}
            {pedido.quem && (
              <>
                <dt>Pedido por</dt>
                <dd>{pedido.quem}</dd>
              </>
            )}
          </dl>
        </div>
      </div>
      <div className="acoes">
        <button type="button" className="botao primario pequeno" disabled={ocupado} onClick={() => void responder('permitir')} title="Vale nesta conversa até o Houdini reiniciar">
          Permitir
        </button>
        <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => void responder('sempre')} title="Entra na lista dos Ajustes e vale em todas as conversas">
          Sempre permitir este app
        </button>
        <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => void responder('negar')}>
          Negar
        </button>
      </div>
    </section>
  )
}
