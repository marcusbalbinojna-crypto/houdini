// Casca: barra do topo com as três telas, faixa de status, avisos globais e a tela aberta.
import { CircleAlert, Plus, PlugZap, TriangleAlert, X } from 'lucide-react'
import { useEffect } from 'react'
import { ALERTA_DE_COTA, type Provedor, cotaNaTela, curtoDaJanela, idade, textoDaJanela } from '@shared/uso'
import { NovaConversa } from './componentes/NovaConversa'
import { Projetos } from './componentes/Projetos'
import { TELAS, mensagemDeErro, useAgora, useOrq } from './estado'
import { Conversas } from './telas/Conversas'
import { Fluxo } from './telas/Fluxo'
import { Quadro } from './telas/Quadro'

/**
 * Chip de cota de um provedor (tracker de uso, Q2 a): 5 h e semana, por extenso quando não há dado (Decisão 57); a
 * dica traz reset, idade da leitura, conta e plano. Alerta a partir de 80% em qualquer janela.
 */
function ChipDeCota({ provedor, nome }: { provedor: Provedor; nome: string }) {
  const { estado } = useOrq()
  const agora = useAgora()
  const uso = estado?.uso
  if (!uso) return null
  const cota = cotaNaTela(uso.cotas, provedor, agora, uso.semNode)
  const alerta = [cota.cincoHoras, cota.semana].some((j) => j.tipo === 'valor' && j.usadoPct >= ALERTA_DE_COTA)
  const dica = [
    `${nome}${cota.plano ? ` · plano ${cota.plano}` : ''}`,
    `5 horas: ${textoDaJanela(cota.cincoHoras, agora, provedor)}`,
    `semana: ${textoDaJanela(cota.semana, agora, provedor)}`,
    cota.lidaEm ? `última leitura ${idade(cota.lidaEm, agora)}${cota.conta ? ` · conta ${cota.conta}` : ''}` : 'nenhuma leitura ainda'
  ].join('\n')
  const iguais = cota.cincoHoras.tipo === 'semDado' && cota.semana.tipo === 'semDado' && curtoDaJanela(cota.cincoHoras) === curtoDaJanela(cota.semana)
  return (
    <span className={`chip-cota${alerta ? ' alerta' : ''}`} title={dica} aria-label={dica.replace(/\n/g, '; ')} data-provedor={provedor}>
      {nome}
      {iguais ? (
        <b className="sem-dado">{curtoDaJanela(cota.semana)}</b>
      ) : (
        <>
          <span>
            5h <b className={cota.cincoHoras.tipo === 'semDado' ? 'sem-dado' : undefined}>{curtoDaJanela(cota.cincoHoras)}</b>
          </span>
          <span>
            sem. <b className={cota.semana.tipo === 'semDado' ? 'sem-dado' : undefined}>{curtoDaJanela(cota.semana)}</b>
          </span>
        </>
      )}
    </span>
  )
}

function FaixaDeStatus() {
  const { estado } = useOrq()
  if (!estado) return <div className="faixa-status">conectando…</div>
  const trabalhando = estado.sessoes.filter((s) => s.estado === 'working').length
  const esperando = estado.sessoes.filter((s) => s.marca === 'pedido' || s.marca === 'decisao').length
  const tasksAbertas = estado.tasks.filter((t) => t.estado !== 'concluida' && t.estado !== 'cancelada').length
  return (
    <div className="faixa-status" aria-live="polite">
      <ChipDeCota provedor="claude" nome="Claude" />
      <ChipDeCota provedor="codex" nome="Codex" />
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
      {novaConversaAberta && <NovaConversa />}
      {projetosAbertos && <Projetos />}
      <Toasts />
    </div>
  )
}
