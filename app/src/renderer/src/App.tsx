// Casca: barra do topo com as três telas, faixa de status, avisos globais, a tela aberta e o rodapé com a cota.
import { CircleAlert, Plus, PlugZap, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { limiteDoFable, textoDoLimiteDoFable } from '@shared/uso'
import { ChipDeCota, ChipDoFable } from './componentes/Cota'
import { NovaConversa } from './componentes/NovaConversa'
import { Projetos } from './componentes/Projetos'
import { TELAS, mensagemDeErro, useAgora, useOrq } from './estado'
import { Conversas } from './telas/Conversas'
import { Fluxo } from './telas/Fluxo'
import { Quadro } from './telas/Quadro'

function FaixaDeStatus() {
  const { estado } = useOrq()
  if (!estado) return <div className="faixa-status">conectando…</div>
  const trabalhando = estado.sessoes.filter((s) => s.estado === 'working').length
  const esperando = estado.sessoes.filter((s) => s.marca === 'pedido' || s.marca === 'decisao').length
  const tasksAbertas = estado.tasks.filter((t) => t.estado !== 'concluida' && t.estado !== 'cancelada').length
  return (
    <div className="faixa-status" aria-live="polite">
      <span className="opcional">
        ORCA <b>{estado.orca.aberto ? (estado.orca.versao ?? 'aberto') : 'fechado'}</b>
      </span>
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
    </div>
  )
}

/**
 * Recarregar a cota (como o do Orca): passada local na hora e consulta do Fable fora do ciclo de 15 min, sem furar
 * os limites (uma consulta por vez, nada durante a espera de um 429). Gira até a consulta terminar; clique durante
 * o giro não dispara nada novo.
 */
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
      <ChipDeCota provedor="claude" nome="Claude" />
      <ChipDoFable />
      <ChipDeCota provedor="codex" nome="Codex" />
      <BotaoDeRecarregar />
    </footer>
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
      {!estado.orca.aberto && (
        <div className="faixa erro" role="alert">
          <PlugZap size={15} aria-hidden />
          O Orca não está aberto: as sessões dele não aparecem aqui.
        </div>
      )}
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
  const { toasts, fecharToast } = useOrq()
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tom}`} role={t.tom === 'erro' ? 'alert' : 'status'}>
          {t.tom === 'erro' && <CircleAlert size={15} color="var(--erro)" aria-hidden />}
          <p>{t.texto}</p>
          <button type="button" className="botao fantasma icone pequeno" onClick={() => fecharToast(t.id)} aria-label="Fechar aviso">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

export function App() {
  const { nav, irPara, novaConversaAberta, abrirNovaConversa, projetosAbertos } = useOrq()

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
        <div className="marca">
          <span className="marca-sinal" aria-hidden>
            <i />
            <i />
            <i />
            <i />
          </span>
          Orquestrador
        </div>
        <nav className="abas" role="tablist" aria-label="Telas">
          {TELAS.map((t) => (
            <button key={t.tela} type="button" role="tab" className="aba" aria-selected={nav.tela === t.tela} onClick={() => irPara({ tela: t.tela })}>
              {t.titulo}
              <kbd>Ctrl {t.tecla}</kbd>
            </button>
          ))}
        </nav>
        <FaixaDeStatus />
        <button type="button" className="botao primario" onClick={() => abrirNovaConversa(true)} title="Nova conversa (Ctrl+N)">
          <Plus size={15} aria-hidden />
          Nova conversa
        </button>
      </header>
      <AvisosGlobais />
      <div style={{ minHeight: 0 }}>
        {nav.tela === 'conversas' && <Conversas />}
        {nav.tela === 'quadro' && <Quadro />}
        {nav.tela === 'fluxo' && <Fluxo />}
      </div>
      <Rodape />
      {novaConversaAberta && <NovaConversa />}
      {projetosAbertos && <Projetos />}
      <Toasts />
    </div>
  )
}
