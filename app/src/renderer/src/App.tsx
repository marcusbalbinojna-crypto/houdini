// Casca: barra do topo com as três telas, faixa de status, avisos globais, a tela aberta e o rodapé com a cota.
import { CircleAlert, Plus, RefreshCw, Server, Settings, ShieldAlert, TriangleAlert, Wrench, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type AcaoDaAtualizacao, textoDaAtualizacao } from '@shared/atualizacao'
import { faixaDoEscritorio } from '@shared/faixaDoEscritorio'
import { avisoDeAusentes, obrigatoriasAusentes } from '@shared/ferramentas'
import type { EstadoDaAtualizacao, EstadoDoServico } from '@shared/protocolo'
import { avisoDoServico, textoDoServico } from '@shared/servico'
import { limiteDoFable, textoDoLimiteDoFable } from '@shared/uso'
import { Ajustes } from './componentes/Ajustes'
import { AvisoDeFormato, ChipDeCota, ChipDoFable, ChipDoTempoHumano } from './componentes/Cota'
import { FaixaDoMouse } from './componentes/FaixaDoMouse'
import { Ferramentas } from './componentes/Ferramentas'
import { MarcaHoudini, resumoDaFrota } from './componentes/MarcaHoudini'
import { NovaConversa } from './componentes/NovaConversa'
import { PrepararEstePc } from './componentes/PrepararEstePc'
import { PrimeiroUso } from './componentes/PrimeiroUso'
import { Projetos } from './componentes/Projetos'
import { TELAS, mensagemDeErro, useAgora, useOrq } from './estado'
import { vigiarFocoDaJanela } from './pausaDasAnimacoes'
import { Conversas } from './telas/Conversas'
import { Fluxo } from './telas/Fluxo'
import { Historico } from './telas/Historico'
import { Kanban } from './telas/Kanban'
import { Tarefas } from './telas/Tarefas'
import { Quadro } from './telas/Quadro'

function ChipDoServico({ servico }: { servico: EstadoDoServico | null | undefined }) {
  if (!servico) return null
  const { texto, alerta, dica } = textoDoServico(servico)
  return (
    <span className={`chip-servico${alerta ? ' alerta' : ''}`} title={dica || undefined}>
      <Server size={11} aria-hidden />
      {texto}
    </span>
  )
}

/**
 * A versão e a atualização (Decisão 111, D-013): o último item da faixa de status do topo, onde aparece o Orca. Não
 * encolhe nem some na janela estreita: a faixa corta pela esquerda, e o botão fica sempre à vista.
 */
function ItemDaAtualizacao({ atualizacao }: { atualizacao: EstadoDaAtualizacao | null | undefined }) {
  const { avisar } = useOrq()
  const [ocupado, setOcupado] = useState(false)
  if (!atualizacao) return null
  const t = textoDaAtualizacao(atualizacao)
  async function fazer(faz: AcaoDaAtualizacao) {
    if (ocupado) return
    setOcupado(true)
    try {
      const r = faz === 'procurar' ? await window.orq.procurarAtualizacao() : faz === 'baixar' ? await window.orq.baixarAtualizacao() : await window.orq.reiniciarParaAtualizar()
      // Motivo nulo: o Marcus cancelou a pergunta. O resultado de cada etapa aparece no próprio item.
      if (!r.ok && r.motivo) avisar(r.motivo, 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <span className={`item-atualizacao ${t.tom}`} title={t.dica}>
      {t.procurarNoClique ? (
        <button type="button" className="versao" onClick={() => void fazer('procurar')} disabled={ocupado} aria-label={`Houdini ${t.texto}: procurar atualização agora`}>
          {t.texto}
        </button>
      ) : (
        t.texto && (
          <span className="texto">
            <span className={t.textoCurto ? 'longo' : undefined}>{t.texto}</span>
            {t.textoCurto && <span className="curto">{t.textoCurto}</span>}
          </span>
        )
      )}
      {t.feedLocal && <span className="feed-local">feed local</span>}
      {t.acao && (
        <button type="button" className={`botao pequeno${t.tom === 'destaque' ? ' primario' : ''}`} onClick={() => t.acao && void fazer(t.acao.faz)} disabled={ocupado}>
          {t.acao.rotulo}
        </button>
      )}
    </span>
  )
}

function FaixaDeStatus() {
  const { estado } = useOrq()
  if (!estado) return <div className="faixa-status">conectando…</div>
  const { trabalhando, esperando, tasksAbertas } = resumoDaFrota(estado)
  return (
    <div className="faixa-status" aria-live="polite">
      <ChipDoServico servico={estado.servico} />
      <span className="opcional-media">
        <b>{estado.sessoes.length}</b> sessões
      </span>
      <span>
        <b>{trabalhando}</b> trabalhando
      </span>
      <span className="opcional">
        <b>{tasksAbertas}</b> tasks abertas
      </span>
      <span className={esperando ? 'alerta' : undefined}>
        <b>{esperando}</b> esperando você
      </span>
      <ItemDaAtualizacao atualizacao={estado.atualizacao} />
    </div>
  )
}

/**
 * Recarregar a cota (como o do Orca): passada local na hora e consulta do Fable fora do ciclo de 15 min, sem furar
 * os limites (uma consulta por vez, nada durante a espera de um 429). Gira até a consulta terminar; clique durante
 * o giro não dispara nada novo.
 */
/** Marca do topo: a ponta da varinha acende na cor do estado da frota; o mesmo estado está escrito na faixa ao lado. */
function MarcaDoTopo() {
  const { estado } = useOrq()
  const resumo = estado ? resumoDaFrota(estado) : null
  return (
    <div className="marca">
      <MarcaHoudini estado={resumo?.estado ?? 'parado'} altura={44} rotulo={resumo ? `Houdini: ${resumo.texto}` : 'Houdini: conectando'} pulso />
      Houdini
    </div>
  )
}

/** Primeiro instante do app, antes do primeiro retrato: a marca balançando. */
function Conectando() {
  return (
    <div className="vazio" role="status">
      <span className="marca-vazia balanca">
        <MarcaHoudini estado="trabalhando" altura={44} />
      </span>
      <h2>Conectando…</h2>
      <p className="dica">O coelho balança enquanto espera.</p>
    </div>
  )
}

function BotaoDeRecarregar() {
  const { estado, avisar } = useOrq()
  const agora = useAgora()
  const [girando, setGirando] = useState(false)
  if (!estado?.uso) return null
  const limite = limiteDoFable(estado.uso.fable, agora)
  const dica = limite ? `Recarregar a cota\n${textoDoLimiteDoFable(limite)}` : 'Recarregar a cota'
  async function recarregar() {
    if (girando) return
    setGirando(true)
    try {
      const r = await window.orq.recarregarCota()
      if (r.fable === 'limite' && r.ate) avisar(textoDoLimiteDoFable(r.ate), 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setGirando(false)
    }
  }
  return (
    <button type="button" className="recarregar-cota" title={dica} aria-label="Recarregar a cota" aria-busy={girando} onClick={recarregar}>
      <RefreshCw size={12} aria-hidden className={girando ? 'girando' : undefined} />
    </button>
  )
}

/** Barra fina do rodapé, em todas as telas, com os chips de cota à direita (como a status bar do Orca). */
function Rodape() {
  return (
    <footer className="rodape" aria-label="Cota dos provedores">
      <AvisoDeFormato />
      <ChipDeCota provedor="claude" nome="Claude" />
      <ChipDoFable />
      <ChipDeCota provedor="codex" nome="Codex" />
      <ChipDeCota provedor="agy" nome="Antigravity" />
      <ChipDoTempoHumano />
      <BotaoDeRecarregar />
    </footer>
  )
}

/**
 * U4 (D-009 a, D-020): os terminais seguem num serviço que não é o desta versão (anterior, ou de outro protocolo), e o
 * que fazer. A ação pergunta no processo principal; "Depois" esconde até a situação mudar.
 */
function AvisoDoServico() {
  const { estado, avisar } = useOrq()
  const [escondido, setEscondido] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const emOutroServico = estado?.sessoes.filter((s) => s.retomada?.tipo === 'em-outro-servico').length ?? 0
  const aviso = avisoDoServico(estado?.servico, estado?.atualizacao, emOutroServico)
  if (!aviso || aviso.chave === escondido) return null
  async function trocar() {
    if (ocupado) return
    setOcupado(true)
    try {
      const r = await window.orq.trocarServicoDeTerminais()
      // Motivo nulo: o Marcus disse "Agora não" na pergunta.
      if (!r.ok && r.motivo) avisar(r.motivo, 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <div className={`faixa ${aviso.tom}`} role="status">
      <Server size={15} aria-hidden />
      <span className="faixa-texto">{aviso.texto}</span>
      {aviso.acao && (
        <button type="button" className="botao pequeno" onClick={() => void trocar()} disabled={ocupado}>
          {aviso.acao}
        </button>
      )}
      {aviso.acao && (
        <button type="button" className="botao pequeno fantasma" onClick={() => setEscondido(aviso.chave)}>
          Depois
        </button>
      )}
    </div>
  )
}

/**
 * Modo escritório (U2, Decisão 140): "Este PC não está preparado", com o motivo da última tentativa, e o botão que
 * abre o "Preparar este PC". Com o modo desligado o retrato não tem `escritorio` e nada aparece. Só avisa: nenhuma
 * sessão depende dela (A8). O diálogo fica aberto até a pessoa fechar, mesmo quando a faixa some com o sucesso.
 */
function AvisoDoEscritorio() {
  const { estado } = useOrq()
  const [aberto, setAberto] = useState(false)
  const fechar = useCallback(() => setAberto(false), [])
  const faixa = faixaDoEscritorio(estado?.escritorio)
  const trava = estado?.escritorio?.trava ?? null
  return (
    <>
      {faixa && (
        <div className={`faixa ${faixa.tom}`} role="status">
          <ShieldAlert size={15} aria-hidden />
          <span className="faixa-texto">{faixa.texto}</span>
          <button type="button" className="botao pequeno" onClick={() => setAberto(true)}>
            {faixa.botao}
          </button>
        </div>
      )}
      {aberto && trava && <PrepararEstePc trava={trava} aoFechar={fechar} />}
    </>
  )
}

/**
 * Modo escritório no PC preparado (U3, M13, Decisão 143): os argumentos extras da preferência que as sessões abrem
 * sem. Uma faixa só, informativa, para todas as sessões; some quando não há nada ignorado ou o modo está desligado.
 */
function AvisoDosArgumentos() {
  const { estado } = useOrq()
  const ignorados = estado?.escritorio?.argumentosIgnorados ?? []
  if (!ignorados.length) return null
  return (
    <div className="faixa info" role="status">
      <ShieldAlert size={15} aria-hidden />
      <span className="faixa-texto">Neste PC preparado o Houdini abre as sessões sem: {ignorados.join(', ')}.</span>
    </div>
  )
}

/** Falta uma obrigatória (Claude Code, Node ou Git): a faixa diz qual e abre o painel Ferramentas. */
function AvisoDeFerramentas() {
  const { ferramentas, abrirFerramentas, ferramentasAbertas } = useOrq()
  const aviso = avisoDeAusentes(obrigatoriasAusentes(ferramentas))
  if (!aviso || ferramentasAbertas) return null
  return (
    <div className="faixa atencao" role="status">
      <Wrench size={15} aria-hidden />
      <span className="faixa-texto">{aviso}</span>
      <button type="button" className="botao pequeno" onClick={() => abrirFerramentas(true)}>
        Abrir Ferramentas
      </button>
    </div>
  )
}

/**
 * Botão fixo do topo, ao lado de "Nova conversa": o painel é do app inteiro, não de uma tela (como "Projetos" é da
 * lista). O ponto âmbar aparece quando falta uma obrigatória.
 */
function BotaoDeFerramentas() {
  const { ferramentas, abrirFerramentas } = useOrq()
  const faltam = obrigatoriasAusentes(ferramentas).length > 0
  return (
    <button
      type="button"
      className={`botao fantasma botao-ferramentas${faltam ? ' falta' : ''}`}
      onClick={() => abrirFerramentas(true)}
      title={faltam ? 'Ferramentas: falta algo neste PC' : 'Ferramentas: Claude Code, Codex, Node e Git'}
    >
      <Wrench size={15} aria-hidden />
      Ferramentas
      {faltam && <span className="ponto-de-falta" aria-label="falta algo" />}
    </button>
  )
}

/** Engrenagem do topo: abre Ajustes (vista com que as sessões abrem, painel da task). Só ícone, com nome para o leitor de tela. */
function BotaoDeAjustes() {
  const { abrirAjustes } = useOrq()
  return (
    <button type="button" className="botao fantasma icone botao-ajustes" onClick={() => abrirAjustes(true)} title="Ajustes" aria-label="Ajustes">
      <Settings size={16} aria-hidden />
    </button>
  )
}

function AvisosGlobais() {
  const { estado, avisar } = useOrq()
  if (!estado) return <div className="avisos-globais" />
  async function instalar() {
    try {
      const r = await window.orq.instalarSkill()
      avisar(r.mensagem, r.ok ? 'ok' : 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    }
  }
  return (
    <div className="avisos-globais">
      <FaixaDoMouse />
      <AvisoDoEscritorio />
      <AvisoDosArgumentos />
      <AvisoDeFerramentas />
      <AvisoDoServico />
      {estado.skill.aviso && (
        <div className="faixa atencao" role="status">
          <TriangleAlert size={15} aria-hidden />
          {estado.skill.aviso}
          <button type="button" className="botao pequeno" onClick={() => void instalar()}>
            Instalar a skill
          </button>
        </div>
      )}
    </div>
  )
}

function Toasts() {
  const { toasts, fecharToast, abrirFerramentas } = useOrq()
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tom}`} role={t.tom === 'erro' ? 'alert' : 'status'}>
          {t.tom === 'erro' && <CircleAlert size={15} color="var(--erro)" aria-hidden />}
          <p>{t.texto}</p>
          {t.acao === 'ferramentas' && (
            <button
              type="button"
              className="botao pequeno"
              onClick={() => {
                fecharToast(t.id)
                abrirFerramentas(true)
              }}
            >
              Abrir Ferramentas
            </button>
          )}
          <button type="button" className="botao fantasma icone pequeno" onClick={() => fecharToast(t.id)} aria-label="Fechar aviso">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

/** Na primeira abertura depois de uma atualização, diz de qual versão veio (S4). Uma vez por execução. */
function useAvisoDeAtualizado(): void {
  const { estado, avisar } = useOrq()
  const avisado = useRef(false)
  const de = estado?.atualizacao?.atualizadaDe
  const versao = estado?.atualizacao?.versao
  useEffect(() => {
    if (!de || !versao || avisado.current) return
    avisado.current = true
    avisar(`Houdini atualizado da v${de} para a v${versao}.`, 'ok')
  }, [de, versao, avisar])
}

export function App() {
  const { estado, nav, irPara, novaConversaAberta, abrirNovaConversa, projetosAbertos, historicoAberto, ferramentasAbertas, ajustesAbertos } = useOrq()
  useAvisoDeAtualizado()
  // Janela sem foco ou escondida: as animações infinitas param (P4, pausaDasAnimacoes.ts).
  useEffect(() => vigiarFocoDaJanela(window, document), [])

  useEffect(() => {
    const atalho = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return
      const tela = TELAS.find((t) => t.tecla === e.key)
      if (tela) {
        e.preventDefault()
        irPara({ tela: tela.tela })
      }
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault()
        abrirNovaConversa(true)
      }
    }
    window.addEventListener('keydown', atalho)
    return () => window.removeEventListener('keydown', atalho)
  }, [irPara, abrirNovaConversa])

  return (
    <div className="app">
      <header className="topo">
        <MarcaDoTopo />
        <nav className="abas" role="tablist" aria-label="Telas">
          {TELAS.map((t) => (
            <button key={t.tela} type="button" role="tab" className="aba" aria-selected={nav.tela === t.tela} onClick={() => irPara({ tela: t.tela })}>
              {t.titulo}
              <kbd>Ctrl {t.tecla}</kbd>
            </button>
          ))}
        </nav>
        <FaixaDeStatus />
        <BotaoDeFerramentas />
        <BotaoDeAjustes />
        <button type="button" className="botao primario" onClick={() => abrirNovaConversa(true)} title="Nova conversa (Ctrl+N)">
          <Plus size={15} aria-hidden />
          Nova conversa
        </button>
      </header>
      <AvisosGlobais />
      <div style={{ minHeight: 0 }}>
        {!estado && <Conectando />}
        {estado && nav.tela === 'conversas' && <Conversas />}
        {estado && nav.tela === 'quadro' && <Quadro />}
        {estado && nav.tela === 'fluxo' && <Fluxo />}
        {estado && nav.tela === 'kanban' && <Kanban />}
        {estado && nav.tela === 'tarefas' && <Tarefas />}
      </div>
      <Rodape />
      {novaConversaAberta && <NovaConversa />}
      {projetosAbertos && <Projetos />}
      {estado && historicoAberto && <Historico />}
      {ferramentasAbertas && <Ferramentas />}
      {ajustesAbertos && <Ajustes />}
      {estado?.escritorio?.pessoa.primeiroUso && <PrimeiroUso pessoa={estado.escritorio.pessoa} />}
      <Toasts />
    </div>
  )
}
