// Casca: barra do topo com as três telas, faixa de status, avisos globais, a tela aberta e o rodapé com a cota.
import { CircleAlert, Plus, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { limiteDoFable, textoDoLimiteDoFable } from '@shared/uso'
import { AvisoDeFormato, ChipDeCota, ChipDoFable } from './componentes/Cota'
import { MarcaHoudini, resumoDaFrota } from './componentes/MarcaHoudini'
import { NovaConversa } from './componentes/NovaConversa'
import { Projetos } from './componentes/Projetos'
import { TELAS, mensagemDeErro, useAgora, useOrq } from './estado'
import { Conversas } from './telas/Conversas'
import { Fluxo } from './telas/Fluxo'
import { Quadro } from './telas/Quadro'

function FaixaDeStatus() {
  const { estado } = useOrq()
  if (!estado) return <div className="faixa-status">conectando…</div>
  const { trabalhando, esperando, tasksAbertas } = resumoDaFrota(estado)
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
/** Marca do topo: a travessa acende na cor do estado da frota; o mesmo estado está escrito na faixa ao lado. */
function MarcaDoTopo() {
  const { estado } = useOrq()
  const resumo = estado ? resumoDaFrota(estado) : null
  return (
    <div className="marca">
      <MarcaHoudini estado={resumo?.estado ?? 'parado'} altura={24} rotulo={resumo ? `Houdini: ${resumo.texto}` : 'Houdini: conectando'} />
      Houdini
    </div>
  )
}

/** Primeiro instante do app, antes do primeiro retrato: a marca com a travessa balançando. */
function Conectando() {
  return (
    <div className="vazio" role="status">
      <span className="marca-vazia balanca">
        <MarcaHoudini estado="trabalhando" altura={44} />
      </span>
      <h2>Conectando…</h2>
      <p className="dica">A travessa balança enquanto espera.</p>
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
  const { estado, nav, irPara, novaConversaAberta, abrirNovaConversa, projetosAbertos } = useOrq()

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
      </div>
      <Rodape />
      {novaConversaAberta && <NovaConversa />}
      {projetosAbertos && <Projetos />}
      <Toasts />
    </div>
  )
}
