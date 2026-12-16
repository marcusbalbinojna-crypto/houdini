// As mensagens da conversa, ao vivo, coladas no fim enquanto o Marcus não rola para cima. Serve aos dois centros:
// a sessão do Orca (AreaDaConversa) e o chat da sessão do app (ConversaNoTerminal).
import { TriangleAlert, Wrench } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { type Agente, ROTULO_DO_AGENTE } from '@shared/modelos'
import type { Conversa, EntradaDaConversa, Sessao } from '@shared/protocolo'
import { chavesDosBlocos, contarFerramentas, emBlocos } from '../util'
import { Lampada, Markdown } from './basicos'
import { LinhaDeEvento } from './LinhaDeEvento'

const SEM_ENTRADAS: EntradaDaConversa[] = []

export function MensagensDaConversa({ sessao, conversa }: { sessao: Sessao; conversa: Conversa | null }) {
  const rolagem = useRef<HTMLDivElement>(null)
  const colado = useRef(true)
  const daSessao = conversa?.sessao === sessao.id ? conversa : null
  const entradas = daSessao?.entradas ?? SEM_ENTRADAS
  // A conversa só troca de objeto quando o motor manda uma leitura nova; os retratos do estado no meio não refazem nada.
  const blocos = useMemo(() => emBlocos(entradas), [entradas])
  const chaves = useMemo(() => chavesDosBlocos(blocos), [blocos])

  useEffect(() => {
    colado.current = true
  }, [sessao.id])

  useLayoutEffect(() => {
    const el = rolagem.current
    if (el && colado.current) el.scrollTop = el.scrollHeight
  }, [entradas.length, sessao.id, daSessao?.lidaEm])

  return (
    <div
      className="mensagens"
      ref={rolagem}
      onScroll={(e) => {
        const el = e.currentTarget
        colado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
      }}
      aria-live="polite"
    >
      {daSessao?.erro && (
        <div className="faixa erro" style={{ borderRadius: 7, border: 0 }}>
          <TriangleAlert size={14} aria-hidden />
          Não foi possível ler a conversa agora: {daSessao.erro}
        </div>
      )}
      {entradas.length >= 60 && <span className="nota-limite">mostrando as últimas 60 entradas</span>}
      {!entradas.length && !daSessao?.erro && <div className="vazio">{daSessao ? 'Nenhuma mensagem nesta conversa ainda.' : 'Lendo a conversa…'}</div>}
      {/* Chave pelo conteúdo (chavesDosBlocos): a entrada nova não empurra as outras, e o Markdown delas não é refeito. */}
      {blocos.map((bloco, i) =>
        bloco.tipo === 'evento' ? (
          <LinhaDeEvento key={chaves[i]} evento={bloco.evento} texto={bloco.texto} />
        ) : bloco.tipo === 'ferramentas' ? (
          <div key={chaves[i]} className="ferramentas" aria-label="Ferramentas usadas">
            <Wrench size={12} aria-hidden />
            {contarFerramentas(bloco.nomes).map((f, j) => (
              <span key={j} className="ferramenta">
                {f.nome}
                {f.vezes > 1 ? ` ×${f.vezes}` : ''}
              </span>
            ))}
          </div>
        ) : (
          <Fragment key={chaves[i]}>
            {bloco.entrada.papel === 'user' ? (
              <div className="msg marcus">
                <span className="rotulo quem">Você</span>
                {bloco.entrada.texto}
              </div>
            ) : (
              <div className="msg agente">
                {/* O nome da IA como se escreve ("Claude"), não o id ("claude"): o rótulo agora é em frase. */}
                <span className="rotulo quem">{ROTULO_DO_AGENTE[sessao.agente as Agente] ?? sessao.agente}</span>
                <Markdown texto={bloco.entrada.texto} />
              </div>
            )}
          </Fragment>
        )
      )}
      {sessao.estado === 'working' && (
        <div className="trabalhando-agora">
          <Lampada estado="working" />
          trabalhando…
        </div>
      )}
    </div>
  )
}
