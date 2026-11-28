// Centro da tela de Conversas: a conversa da sessão escolhida, ao vivo, com os cartões que esperam o Marcus.
import { ArrowDownToLine, BellRing, ChevronDown, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import type { Sessao } from '@shared/protocolo'
import { CartaoDeDecisao } from '../componentes/CartaoDeDecisao'
import { CartaoDePedido } from '../componentes/CartaoDePedido'
import { MarcaHoudini } from '../componentes/MarcaHoudini'
import { MensagensDaConversa } from '../componentes/MensagensDaConversa'
import { TrazerParaOApp } from '../componentes/TrazerParaOApp'
import { Lampada } from '../componentes/basicos'
import { useAgora, useOrq } from '../estado'
import { ROTULO_DO_ESTADO, estadoVisivel, tasksDaSessao, tempoDesde } from '../util'
import { Compositor } from './Compositor'

export function AreaDaConversa({ sessao }: { sessao: Sessao | null }) {
  const { estado, conversa, avisar } = useOrq()
  const agora = useAgora()
  const [expandida, setExpandida] = useState<string | null>(null)
  const [trazendo, setTrazendo] = useState<string | null>(null)

  if (!sessao) {
    return (
      <main className="coluna">
        <div className="vazio">
          <span className="marca-vazia">
            <MarcaHoudini estado="parado" altura={44} />
          </span>
          <h2>Escolha uma sessão</h2>
          <p>A conversa aparece aqui e você responde sem ir ao Orca. Sessões que esperam você ficam no topo da lista.</p>
        </div>
      </main>
    )
  }

  const visivel = estadoVisivel(sessao)
  const pendentes = tasksDaSessao(sessao, estado?.tasks ?? []).flatMap((t) =>
    sessao.vinculo?.papel === 'orquestrador' ? t.decisoes.filter((d) => !d.resposta && !d.erro).map((d) => ({ task: t, decisao: d })) : []
  )
  const pedidoAberto = sessao.estado === 'waiting' || sessao.estado === 'blocked'
  // "Trazer para o app" (Decisão 30): o motor diz se o botão aparece, se está ativo e por quê.
  const trazer = sessao.trazer ?? null
  const dicaDoTrazer = trazer?.motivo && (!trazer.visivel || !trazer.pode) ? trazer.motivo.charAt(0).toUpperCase() + trazer.motivo.slice(1) : null

  async function abrirNoOrca() {
    if (!sessao) return
    const r = await window.orq.abrirNoOrca(sessao.id)
    if (!r.ok) avisar(r.motivo ?? 'Não foi possível abrir no Orca.', 'erro')
  }

  return (
    <main className="coluna" aria-label="Conversa">
      <header className="cabeca-conversa">
        <Lampada estado={visivel} rotulo={ROTULO_DO_ESTADO[visivel]} />
        <div className="titulo">
          <h1 title={sessao.titulo}>{sessao.titulo || `${sessao.agente} sem título`}</h1>
          <div className="sub">
            <span className="etiqueta projeto">{sessao.projeto}</span>
            <span>{sessao.agente}</span>
            <span>·</span>
            <span>{sessao.workspace}</span>
            <span>·</span>
            <span>
              {ROTULO_DO_ESTADO[visivel]} · atualizada {tempoDesde(sessao.atualizadaEm || sessao.desde, agora)}
            </span>
          </div>
          {dicaDoTrazer && (
            <div className="dica dica-trazer">
              {trazer?.visivel ? 'Trazer para o app: ' : ''}
              {dicaDoTrazer}
            </div>
          )}
        </div>
        {trazer?.visivel && (
          <button
            type="button"
            className="botao pequeno"
            onClick={() => setTrazendo(sessao.id)}
            disabled={!trazer.pode}
            title={trazer.pode ? 'Fecha esta sessão no Orca e retoma a mesma conversa num terminal do app' : (dicaDoTrazer ?? undefined)}
          >
            <ArrowDownToLine size={13} aria-hidden />
            Trazer para o app
          </button>
        )}
        <button type="button" className="botao pequeno" onClick={() => void abrirNoOrca()} title={sessao.adormecida ? 'Abre o workspace no Orca' : 'Mostra este terminal no Orca'}>
          <ExternalLink size={13} aria-hidden />
          Abrir no Orca
        </button>
      </header>

      <MensagensDaConversa sessao={sessao} conversa={conversa} />

      <div className="rodape-conversa">
        {/* Chaves diferentes das do campo: iguais, o React deixava o cartão na tela depois de o pedido ser respondido. */}
        {pedidoAberto && <CartaoDePedido key={`pedido/${sessao.id}`} sessao={sessao} />}
        {pendentes.map(({ task, decisao }) => {
          const chave = `${task.chave}/${decisao.id}`
          const aberta = (expandida && pendentes.some((p) => `${p.task.chave}/${p.decisao.id}` === expandida) ? expandida : `${pendentes[0].task.chave}/${pendentes[0].decisao.id}`) === chave
          return aberta ? (
            <CartaoDeDecisao key={chave} task={task} decisao={decisao} />
          ) : (
            <button key={chave} type="button" className="cartao atencao recolhido" onClick={() => setExpandida(chave)} aria-label={`Abrir ${decisao.id}`}>
              <BellRing size={13} color="var(--esperando)" aria-hidden />
              <span className="etiqueta mono">{decisao.id}</span>
              <span className="resumo-decisao">{decisao.pergunta}</span>
              <ChevronDown size={14} aria-hidden />
            </button>
          )
        })}
        {/* key: cada sessão tem o seu campo; um envio lento para A nunca devolve o texto no campo de B. */}
        <Compositor key={`campo/${sessao.id}`} sessao={sessao} />
      </div>
      {trazendo === sessao.id && <TrazerParaOApp sessao={sessao} aoFechar={() => setTrazendo(null)} />}
    </main>
  )
}
