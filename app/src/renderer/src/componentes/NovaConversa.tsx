// Nova conversa em qualquer projeto (M5): escolhe o projeto, escreve o pedido; o motor abre o orquestrador com a skill orq.
import { LoaderCircle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { mensagemDeErro, useOrq } from '../estado'

export function NovaConversa() {
  const { estado, nav, irPara, avisar, abrirNovaConversa } = useOrq()
  const projetos = estado?.projetos ?? []
  const sugerido = estado?.sessoes.find((s) => s.id === nav.sessao)?.projetoId ?? projetos[0]?.id ?? ''
  const [projeto, setProjeto] = useState(sugerido)
  const [pedido, setPedido] = useState('')
  const [enviando, setEnviando] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    campo.current?.focus()
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') abrirNovaConversa(false)
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [abrirNovaConversa])

  // Com os terminais do app no ar, a conversa abre no app (M2): o Orca não precisa estar aberto.
  const bloqueio = !estado
    ? 'Carregando…'
    : !estado.terminaisDoApp && !estado.orca.aberto
      ? 'O Orca não está aberto.'
      : estado.skill.estado !== 'ok'
      ? (estado.skill.aviso ?? 'A skill orq precisa ser instalada.')
      : null

  async function abrir() {
    if (!pedido.trim() || !projeto || bloqueio || enviando) return
    setEnviando(true)
    try {
      const { conversa, sessao } = await window.orq.novaConversa(projeto, pedido)
      const nome = projetos.find((p) => p.id === projeto)?.nome ?? 'o projeto'
      abrirNovaConversa(false)
      if (sessao) irPara({ tela: 'conversas', sessao })
      else avisar(`Conversa ${conversa} aberta em ${nome}. Ela aparece na lista em instantes.`, 'ok')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && abrirNovaConversa(false)}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="titulo-nova">
        <header>
          <h2 id="titulo-nova">Nova conversa</h2>
          <button type="button" className="botao fantasma icone" onClick={() => abrirNovaConversa(false)} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <div className="campo">
            <label className="rotulo" htmlFor="nova-projeto">
              Projeto
            </label>
            <select id="nova-projeto" value={projeto} onChange={(e) => setProjeto(e.target.value)}>
              {projetos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label className="rotulo" htmlFor="nova-pedido">
              Pedido
            </label>
            <textarea
              id="nova-pedido"
              ref={campo}
              value={pedido}
              onChange={(e) => setPedido(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void abrir()
              }}
              placeholder="O que você quer que seja feito? O orquestrador lê, devolve o entendimento e espera a sua confirmação antes de começar."
              maxLength={20000}
            />
            <span className="dica">O pedido fica em .claude/orq/conversas do projeto. O orquestrador abre {estado?.terminaisDoApp ? 'num terminal do app' : 'no Orca'} com a skill orq.</span>
          </div>
        </div>
        <footer>
          {bloqueio && <span className="motivo" style={{ marginRight: 'auto' }}>{bloqueio}</span>}
          <button type="button" className="botao fantasma" onClick={() => abrirNovaConversa(false)}>
            Cancelar
          </button>
          <button type="button" className="botao primario" onClick={() => void abrir()} disabled={!pedido.trim() || !projeto || Boolean(bloqueio) || enviando}>
            {enviando && <LoaderCircle size={14} className="girando" aria-hidden />}
            Abrir conversa
            <kbd className="mono" style={{ opacity: 0.6, fontSize: 11 }}>
              Ctrl+Enter
            </kbd>
          </button>
        </footer>
      </div>
    </div>
  )
}
