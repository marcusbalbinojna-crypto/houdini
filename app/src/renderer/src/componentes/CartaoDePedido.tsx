// Pedido do agente no terminal (M3): pergunta e opções lidas da tela; sem menu reconhecido, a tela crua e teclas.
// Toda tecla leva a assinatura da tela mostrada: se a tela mudou, o motor recusa e o cartão mostra a nova.
import { ExternalLink, LoaderCircle, RefreshCw, TerminalSquare } from 'lucide-react'
import { useState } from 'react'
import type { Sessao, TeclaEspecial } from '@shared/protocolo'
import { mensagemDeErro, useOrq } from '../estado'

const ESPECIAIS: { tecla: TeclaEspecial; rotulo: string }[] = [
  { tecla: 'enter', rotulo: 'Enter' },
  { tecla: 'esc', rotulo: 'Esc' },
  { tecla: 'cima', rotulo: '↑' },
  { tecla: 'baixo', rotulo: '↓' },
  { tecla: 'tab', rotulo: 'Tab' }
]

export function CartaoDePedido({ sessao }: { sessao: Sessao }) {
  const { avisar } = useOrq()
  const [enviando, setEnviando] = useState<string | null>(null)
  const [motivo, setMotivo] = useState<string | null>(null)
  const pedido = sessao.pedido
  const menu = pedido?.menu ?? null
  const assinatura = pedido?.assinatura ?? null
  const bloqueado = Boolean(enviando) || !assinatura

  async function responder(tecla: string) {
    if (enviando || !assinatura) return
    setEnviando(tecla)
    setMotivo(null)
    try {
      const r = await window.orq.responderPedido(sessao.id, tecla, assinatura)
      if (!r.ok) setMotivo(r.motivo)
    } catch (erro) {
      setMotivo(mensagemDeErro(erro))
    } finally {
      setEnviando(null)
    }
  }

  async function reler() {
    setEnviando('reler')
    setMotivo(null)
    try {
      await window.orq.lerPedido(sessao.id)
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setEnviando(null)
    }
  }

  async function abrirNoOrca() {
    const r = await window.orq.abrirNoOrca(sessao.id)
    if (!r.ok) avisar(r.motivo ?? 'Não foi possível abrir no Orca.', 'erro')
  }

  return (
    <section className="cartao atencao" aria-label="Pedido do agente" aria-live="polite">
      <div className="cartao-cabeca">
        <TerminalSquare size={14} color="var(--esperando)" aria-hidden />
        <span className="rotulo">Pedido do agente</span>
        <button type="button" className="botao fantasma pequeno" style={{ marginLeft: 'auto' }} onClick={() => void reler()} disabled={Boolean(enviando)}>
          <RefreshCw size={13} aria-hidden className={enviando === 'reler' ? 'girando' : undefined} />
          Ler a tela de novo
        </button>
      </div>

      {!pedido && <p className="dica">Lendo a tela do terminal…</p>}
      {pedido?.aviso && (
        <p className="motivo" style={{ margin: '0 0 8px' }}>
          {pedido.aviso}
        </p>
      )}

      {pedido && menu && (
        <>
          {menu.pergunta && <p className="pergunta">{menu.pergunta}</p>}
          <div className="opcoes">
            {menu.opcoes.map((opcao) => (
              <button key={opcao.tecla} type="button" className="opcao" disabled={bloqueado} onClick={() => void responder(opcao.tecla)}>
                <span className="tecla">{enviando === opcao.tecla ? <LoaderCircle size={13} className="girando" /> : opcao.tecla}</span>
                <span>{opcao.rotulo}</span>
                {opcao.detalhe && <span className="detalhe">{opcao.detalhe}</span>}
              </button>
            ))}
          </div>
        </>
      )}

      {pedido && !menu && (
        <>
          {assinatura && (
            <p className="dica" style={{ margin: '0 0 8px' }}>
              O app não reconheceu as opções. Esta é a tela do terminal; responda com as teclas.
            </p>
          )}
          {pedido.linhas.length > 0 && <pre className="tela-crua">{pedido.linhas.join('\n')}</pre>}
          {assinatura && (
            <div className="teclas">
              {['1', '2', '3', '4'].map((t) => (
                <button key={t} type="button" className="botao pequeno mono" disabled={bloqueado} onClick={() => void responder(t)}>
                  {t}
                </button>
              ))}
              {ESPECIAIS.map(({ tecla, rotulo }) => (
                <button key={tecla} type="button" className="botao pequeno mono" disabled={bloqueado} onClick={() => void responder(tecla)} aria-label={`Tecla ${tecla}`}>
                  {rotulo}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {pedido && (motivo || !assinatura) && (
        <div className="linha-acoes">
          {motivo && <span className="motivo">{motivo}</span>}
          <button type="button" className="botao pequeno" onClick={() => void abrirNoOrca()}>
            <ExternalLink size={13} aria-hidden />
            Abrir no Orca
          </button>
        </div>
      )}
    </section>
  )
}
