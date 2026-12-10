// Centro da tela de Conversas para sessão do app (Decisão 21). Abre na vista escolhida para a sessão, senão na padrão
// de Ajustes (terminal até o Marcus trocar): o chat, lido da transcrição do Claude Code, com o campo de mensagem que
// digita no terminal da sessão, ou o terminal de verdade. Pedido de permissão ou pergunta do Claude Code só se responde no terminal: o chat avisa e leva até lá.
// Nas duas vistas ficam as decisões do orquestrador (faixa recolhível) e a situação da retomada. O cabeçalho mostra só
// título, papel e modelo; projeto, código, estado, gasto e encerrar ficam no menu ⋯ (MenuDaConversa).
import { BellRing, ChevronDown, ChevronUp, Hand, MessageSquare, Play, Power, TerminalSquare } from 'lucide-react'
import { useState } from 'react'
import { VALE_AO_RETOMAR } from '@shared/computer'
import { type Agente, ROTULO_DO_AGENTE, rotuloDoModelo } from '@shared/modelos'
import type { Sessao } from '@shared/protocolo'
import { modeloCurto, workerDaSessao } from '@shared/resumoDoWorker'
import { SwitchDoComputer } from '../componentes/AcoesNoComputador'
import { CartaoDeApp } from '../componentes/CartaoDeApp'
import { CartaoDeDecisao } from '../componentes/CartaoDeDecisao'
import { useEncerrarRetomar } from '../componentes/encerrarRetomar'
import { TrocarGasto } from '../componentes/Gasto'
import { LogoDaProvedora } from '../componentes/LogoDaProvedora'
import { MenuDaConversa } from '../componentes/MenuDaConversa'
import { EtiquetaDoOpencode } from '../componentes/ModoOpencode'
import { SituacaoDaRetomada } from '../componentes/SituacaoDaRetomada'
import { MensagensDaConversa } from '../componentes/MensagensDaConversa'
import { Lampada } from '../componentes/basicos'
import { RETOMAR_EXPLICA } from '../componentes/lista/acoesDaSessao'
import { mensagemDeErro, useAgora, useOrq } from '../estado'
import { ROTULO_DO_ESTADO, estadoVisivel, tasksDaSessao, temChat, tempoDesde, vistaDaSessao } from '../util'
import { Compositor } from './Compositor'
import { TerminalDaSessao } from './TerminalDaSessao'

/**
 * Computer use (DESIGN_COMPUTER_USE_NO_APP, C1, C10, R4), no cabeçalho: com o servidor no ar, o "Parar o computer use"
 * desta sessão à vista; sem subir com a chave ligada, o motivo. A chave e os "Atalhos de sistema" ficam no menu ⋯.
 */
function ComputerNaCabeca({ sessao }: { sessao: Sessao }) {
  const { estado, avisar } = useOrq()
  const [ocupado, setOcupado] = useState(false)
  const c = sessao.computer
  if (!c || sessao.encerrada) return null
  if (c.naoSubiu && !c.emVigor) {
    return (
      <span className="etiqueta atencao" title={`O computer use não subiu nesta sessão: ${c.naoSubiu}`}>
        computer use não subiu
      </span>
    )
  }
  if (!c.emVigor) return null
  const tudoParado = estado?.computer?.pararTudo === true
  async function alternar(): Promise<void> {
    setOcupado(true)
    try {
      const r = c?.parado ? await window.orq.retomarComputer(sessao.id) : await window.orq.pararComputer(sessao.id)
      if (!r.ok) avisar(r.motivo ?? 'Não deu para mudar o computer use desta sessão.', 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <>
      {tudoParado && (
        <span className="etiqueta atencao" title="O computer use está parado em todas as sessões, pelo ícone perto do relógio. Retome por lá.">
          computer use parado
        </span>
      )}
      <button
        type="button"
        className={`botao pequeno${c.parado ? '' : ' atencao'}`}
        onClick={() => void alternar()}
        disabled={ocupado}
        title={c.parado ? 'O agente desta sessão volta a poder controlar os apps aprovados' : 'O agente desta sessão para de controlar apps até você retomar; a ação em curso termina'}
      >
        {c.parado ? <Play size={13} aria-hidden /> : <Hand size={13} aria-hidden />}
        {c.parado ? 'Retomar o computer use' : 'Parar o computer use'}
      </button>
    </>
  )
}

/** A chave "Computer use" da conversa (Decisão 143: grava e nunca reabre o processo) e os "Atalhos de sistema" (R4). */
function ComputerNoMenu({ sessao }: { sessao: Sessao }) {
  const { estado, avisar } = useOrq()
  const [ocupado, setOcupado] = useState(false)
  const c = sessao.computer
  if (!c) return null
  const indisponivel = estado?.computer?.indisponivel ?? null
  async function rodar(acao: () => Promise<{ ok: boolean; motivo: string | null }>): Promise<void> {
    setOcupado(true)
    try {
      const r = await acao()
      if (!r.ok) avisar(r.motivo ?? 'Não deu para mudar o computer use.', 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  const mudou = !sessao.encerrada && c.ligado !== c.emVigor
  // O worker segue a chave da conversa do orquestrador (C7): só a etiqueta, sem a chave.
  const doWorker = sessao.papelNoApp === 'worker'
  return (
    <div className="menu-conversa-secao menu-conversa-computer">
      {doWorker ? (
        c.ligado && (
          <span className="etiqueta" title="Herdado da conversa do orquestrador: muda pela chave dele">
            computer use
          </span>
        )
      ) : (
        <SwitchDoComputer ligado={c.ligado} mudar={(v) => void rodar(() => window.orq.mudarComputerUse(sessao.id, v))} desativado={ocupado || (!c.ligado && Boolean(indisponivel))} />
      )}
      {mudou && <span className="dica">{VALE_AO_RETOMAR}</span>}
      {!doWorker && !c.ligado && indisponivel && <span className="dica">{indisponivel}</span>}
      {c.emVigor && !sessao.encerrada && (
        <SwitchDoComputer
          rotulo="Atalhos de sistema"
          dica="Ligado: o agente pode usar Alt+F4, Win+R e outros atalhos do Windows nesta sessão. Volta a desligar quando a sessão encerra."
          ligado={c.atalhos}
          mudar={(v) => void rodar(() => window.orq.atalhosDoComputer(sessao.id, v))}
          desativado={ocupado}
        />
      )}
    </div>
  )
}

export function ConversaNoTerminal({ sessao }: { sessao: Sessao }) {
  const { estado, conversa, vistas, mudarVista, vistaPadrao } = useOrq()
  const agora = useAgora()
  const [faixaAberta, setFaixaAberta] = useState(true)
  // Encerrar (segundo clique em até 4 s) e Retomar, os mesmos do menu de botão direito da lista.
  const { confirmarEncerrar, ocupado, retomar, encerrar } = useEncerrarRetomar(sessao.id)
  const [expandida, setExpandida] = useState<string | null>(null)
  const visivel = estadoVisivel(sessao)
  const comChat = temChat(sessao)
  const vista = vistaDaSessao(sessao, vistas, vistaPadrao)
  // Permissão ou pergunta do Claude Code: só se responde no terminal (o chat não digita por cima de um menu).
  const esperandoNoTerminal = !sessao.encerrada && (sessao.estado === 'waiting' || sessao.estado === 'blocked')
  // O app está trazendo esta sessão de volta do segundo plano (claude stop e --resume): o Retomar espera.
  const trazendo = sessao.retomada?.tipo === 'trazendo'
  // Viva num serviço de terminais de outra versão: o Retomar abriria a conversa duas vezes (Decisão 91).
  const emOutroServico = sessao.retomada?.tipo === 'em-outro-servico'
  // Reanexada do serviço depois de reiniciar o app, sem ganchos nem orq.mjs (onda 1, M11, AT-S16).
  const semLigacao = sessao.retomada?.tipo === 'sem-ligacao'
  // O modelo ao lado do título: o do orquestrador vem da abertura do processo; o do worker, da task dele.
  const worker = sessao.vinculo?.papel === 'worker' ? workerDaSessao(sessao.id, estado?.tasks ?? []) : null
  const modelo = worker?.modelo
    ? modeloCurto(worker)
    : sessao.abertura?.modelo
      ? [rotuloDoModelo(sessao.abertura.modelo), sessao.abertura.effort].filter(Boolean).join(' · ')
      : null
  // C5: os cartões "Permitir *X* nesta conversa?" desta conversa (a dona da chave) e os pedidos desta própria sessão.
  const cartoesDeApp = (estado?.computer?.pendentes ?? []).filter((p) => p.tipo === 'conversa' && (p.dona === sessao.id || p.sessao === sessao.id))
  const pendentes =
    sessao.vinculo?.papel === 'orquestrador'
      ? tasksDaSessao(sessao, estado?.tasks ?? []).flatMap((t) => t.decisoes.filter((d) => !d.resposta && !d.erro).map((d) => ({ task: t, decisao: d })))
      : []

  return (
    <main className={`coluna${vista === 'terminal' ? ' conversa-terminal' : ''}`} aria-label={vista === 'terminal' ? 'Terminal da sessão' : 'Conversa'}>
      <header className="cabeca-conversa">
        <Lampada estado={visivel} rotulo={ROTULO_DO_ESTADO[visivel]} />
        <div className="titulo em-linha">
          <h1 title={sessao.conversa ? `${sessao.titulo} · ${sessao.conversa}` : sessao.titulo}>
            <LogoDaProvedora agente={sessao.agente} tamanho={14} />
            <span className="titulo-texto">{sessao.titulo || `${sessao.agente} sem título`}</span>
          </h1>
          {/* Ao lado do título, só o papel e o modelo; o resto foi para o menu ⋯ (pedido do Marcus, 29/11). */}
          {sessao.vinculo?.papel && <span className="papel-na-cabeca" data-papel={sessao.vinculo.papel}>{sessao.vinculo.papel}</span>}
          {modelo && <span className="modelo-na-cabeca">{modelo}</span>}
          {semLigacao && (
            <span className="etiqueta atencao" title={sessao.retomada?.texto}>
              sem ligação com o app
            </span>
          )}
        </div>
        <ComputerNaCabeca sessao={sessao} />
        {comChat && (
          <div className="alternar-vista" role="group" aria-label="Vista da sessão">
            <button type="button" aria-pressed={vista === 'chat'} onClick={() => mudarVista(sessao.id, 'chat')} title="As mensagens da conversa, com o campo para escrever">
              <MessageSquare size={13} aria-hidden />
              Chat
            </button>
            <button type="button" aria-pressed={vista === 'terminal'} onClick={() => mudarVista(sessao.id, 'terminal')} title="O terminal da sessão, como no Claude Code">
              <TerminalSquare size={13} aria-hidden />
              Terminal
              {esperandoNoTerminal && <span className="ponto-esperando" aria-label="esperando você" />}
            </button>
          </div>
        )}
        {/* Encerrada, o Retomar fica à vista: é o que a faixa de baixo manda clicar. A explicação também no
            aria-description, que a faixa só traz no title: chega a quem usa o teclado. */}
        {sessao.encerrada && (
          <button
            type="button"
            className="botao primario pequeno"
            onClick={() => void retomar()}
            disabled={ocupado || trazendo || emOutroServico}
            title={emOutroServico ? 'A sessão segue viva num serviço de terminais de outra versão: encerre os terminais dele para retomar aqui' : RETOMAR_EXPLICA}
            aria-description={emOutroServico ? undefined : RETOMAR_EXPLICA}
          >
            <Play size={13} aria-hidden />
            Retomar
          </button>
        )}
        <MenuDaConversa>
          <dl className="menu-conversa-info">
            <dt>Projeto</dt>
            <dd>{sessao.projeto}</dd>
            {sessao.conversa && (
              <>
                <dt>Conversa</dt>
                <dd className="mono">{sessao.conversa}</dd>
              </>
            )}
            <dt>Agente</dt>
            <dd>{ROTULO_DO_AGENTE[sessao.agente as Agente] ?? sessao.agente} · terminal do app</dd>
            <dt>Estado</dt>
            <dd>
              {ROTULO_DO_ESTADO[visivel]}
              {sessao.estadoAproximado ? ' (aproximado)' : ''} · {tempoDesde(sessao.desde || sessao.atualizadaEm, agora)}
            </dd>
            <dt>Pasta</dt>
            <dd className="mono quebra" title={sessao.workspace}>
              {sessao.workspace}
            </dd>
          </dl>
          {sessao.vinculo?.papel === 'orquestrador' && sessao.vinculo.conversa && (
            <div className="menu-conversa-secao">
              <span className="menu-conversa-rotulo">Modo de gasto</span>
              <TrocarGasto
                projetoId={sessao.vinculo.projetoId}
                conversa={sessao.vinculo.conversa}
                gasto={sessao.vinculo.gasto ?? null}
                avisoPendente={Boolean(sessao.vinculo.avisoDeGastoPendente)}
              />
              {/* O Modo OpenCode é escolhido na abertura e não troca no meio: só a etiqueta. */}
              <EtiquetaDoOpencode ligado={sessao.vinculo.opencode} />
            </div>
          )}
          <ComputerNoMenu sessao={sessao} />
          {!sessao.encerrada && (
            <button type="button" className={`botao pequeno menu-conversa-encerrar${confirmarEncerrar ? ' atencao' : ''}`} onClick={() => void encerrar()} title="Encerra o processo do agente neste terminal">
              <Power size={13} aria-hidden />
              {confirmarEncerrar ? 'Confirmar encerrar' : 'Encerrar'}
            </button>
          )}
        </MenuDaConversa>
      </header>

      {cartoesDeApp.length > 0 && (
        <div className="cartoes-de-app" aria-label="Apps esperando você">
          {cartoesDeApp.map((p) => (
            <CartaoDeApp key={p.id} pedido={p} />
          ))}
        </div>
      )}
      {pendentes.length > 0 && (
        <section className="faixa-decisoes" aria-label="Decisões esperando você">
          <button type="button" className="faixa-decisoes-cabeca" onClick={() => setFaixaAberta((v) => !v)} aria-expanded={faixaAberta}>
            <BellRing size={13} color="var(--esperando)" aria-hidden />
            <span className="rotulo">
              {pendentes.length} {pendentes.length === 1 ? 'decisão esperando você' : 'decisões esperando você'}
            </span>
            {faixaAberta ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
          </button>
          {faixaAberta && (
            <div className="faixa-decisoes-corpo">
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
            </div>
          )}
        </section>
      )}

      {sessao.retomada && (
        <div className="faixa-retomada">
          <SituacaoDaRetomada situacao={sessao.retomada} />
        </div>
      )}
      {sessao.encerrada && !trazendo && !emOutroServico && (
        // Curto na faixa; o como funciona (cópia em segundo plano, tela vazia depois de reiniciar) fica na dica.
        <div
          className="faixa atencao"
          role="status"
          title={
            vista === 'terminal'
              ? 'A tela abaixo é a última desde que o app abriu (vazia se ele foi reiniciado). "Retomar" reabre a conversa do Claude Code neste terminal e, se ela estiver em segundo plano no Claude Code, para a cópia de lá antes.'
              : 'A conversa abaixo é só leitura. "Retomar" reabre a conversa do Claude Code no terminal do app e, se ela estiver em segundo plano no Claude Code, para a cópia de lá antes.'
          }
        >
          {vista === 'terminal'
            ? 'Esta sessão foi encerrada. A tela abaixo é a última que o app viu. Clique em Retomar para continuar.'
            : 'Esta sessão foi encerrada e a conversa abaixo é só leitura. Clique em Retomar para continuar.'}
        </div>
      )}

      {vista === 'terminal' ? (
        // A chave muda quando a sessão encerra ou volta: o terminal reanexa ao processo novo.
        <TerminalDaSessao key={`${sessao.id}/${sessao.encerrada ? 'encerrada' : 'viva'}`} sessao={sessao.id} somenteLeitura={sessao.encerrada} />
      ) : (
        <>
          <MensagensDaConversa sessao={sessao} conversa={conversa} />
          <div className="rodape-conversa">
            {esperandoNoTerminal && (
              <div className="cartao atencao esperando-no-terminal" role="status">
                <BellRing size={14} color="var(--esperando)" aria-hidden />
                <span className="texto">
                  <b>Esperando você no terminal.</b> O Claude pediu uma permissão ou fez uma pergunta que só se responde lá.
                </span>
                <button type="button" className="botao primario pequeno" onClick={() => mudarVista(sessao.id, 'terminal')}>
                  <TerminalSquare size={13} aria-hidden />
                  Ir para o terminal
                </button>
              </div>
            )}
            {/* key: cada sessão tem o seu campo; um envio lento para A nunca devolve o texto no campo de B. */}
            <Compositor key={`campo/${sessao.id}`} sessao={sessao} />
          </div>
        </>
      )}
    </main>
  )
}
