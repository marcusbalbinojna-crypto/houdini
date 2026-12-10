// Histórico de sessões (pedido do Marcus, 10/12: "uma forma melhor de acessar o histórico"): as encerradas, fechadas
// e adormecidas, que antes ficavam recolhidas na seção "Inativas" do fim da lista lateral. Abre pelo botão Histórico
// do topo da lateral, como o diálogo Projetos. Busca, projeto e período combinam (filtrarHistorico); a mais recente
// em cima, pela última atividade da sessão (horaNoHistorico).
//
// Cada linha abre a sessão (o mesmo que clicar nela na lateral) e, quando dá, retoma, pelo mesmo caminho do menu da
// sessão (useEncerrarRetomar). O botão direito, a tecla de menu ou Shift+F10 abrem o próprio MenuDaSessao. Abrir uma
// sessão, por aqui ou pelo menu, fecha o Histórico.
//
// Teclado: a busca recebe o foco ao abrir; seta para baixo entra na lista; setas, Home e End andam pelas linhas; Enter
// abre; Esc fecha.
import { History, Play, Search, X } from 'lucide-react'
import { type KeyboardEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ProjetoNaTela, Sessao } from '@shared/protocolo'
import { apresentarWorker, workerDaSessao } from '@shared/resumoDoWorker'
import { useEncerrarRetomar } from '../componentes/encerrarRetomar'
import { LogoDaProvedora } from '../componentes/LogoDaProvedora'
import { LogoDoProjeto } from '../componentes/LogoDoProjeto'
import { MenuDaSessao } from '../componentes/lista/MenuDaSessao'
import { type Ancora, acoesDaSessao, teclaDoMenu } from '../componentes/lista/acoesDaSessao'
import { useAgora, useOrq } from '../estado'
import {
  PERIODOS_DO_HISTORICO,
  type PeriodoDoHistorico,
  ROTULO_DO_ESTADO,
  agruparPorProjeto,
  alternarRecolhido,
  estadoVisivel,
  filtrarHistorico,
  horaNoHistorico,
  indiceAoNavegar,
  projetoDoGrupo,
  sessoesDoHistorico,
  tempoDesde
} from '../util'

/** As linhas que as setas percorrem, na ordem da tela. */
const linhasDa = (raiz: HTMLElement | null): HTMLElement[] => (raiz ? [...raiz.querySelectorAll<HTMLElement>('[data-sessao]')] : [])

type MenuAberto = { sessao: string; ancora: Ancora; linha: HTMLElement; porTeclado: boolean; em: number }

type PropsDaLinha = {
  sessao: Sessao
  titulo: string
  projeto: ProjetoNaTela | undefined
  agora: number
  atual: boolean
  aoAbrir(id: string): void
}

function LinhaDoHistorico({ sessao, titulo, projeto, agora, atual, aoAbrir }: PropsDaLinha) {
  const { ocupado, retomar } = useEncerrarRetomar(sessao.id)
  // O Retomar só aparece onde o menu da sessão o oferece, com as mesmas travas e a mesma dica.
  const retomada = acoesDaSessao(sessao, { fixada: false, atual, confirmandoEncerrar: false, ocupado }).find((a) => a.id === 'retomar')
  const hora = horaNoHistorico(sessao)
  const quando = hora ? new Date(hora).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
  const estado = ROTULO_DO_ESTADO[estadoVisivel(sessao)]
  return (
    <li className="linha-historico">
      <button
        type="button"
        className="historico-sessao"
        data-sessao={sessao.id}
        aria-current={atual ? 'true' : undefined}
        aria-keyshortcuts="Shift+F10"
        onClick={() => aoAbrir(sessao.id)}
        title={[sessao.conversa ? `${titulo} · ${sessao.conversa}` : titulo, quando].filter(Boolean).join('\n')}
      >
        <LogoDoProjeto projeto={projeto} nome={sessao.projeto} tamanho="medio" />
        <span className="historico-titulo">
          <LogoDaProvedora agente={sessao.agente} />
          <span className="etiqueta-texto">{titulo}</span>
        </span>
        <span className="historico-tempo">{tempoDesde(hora, agora)}</span>
        <span className="historico-meta">
          <span className="etiqueta-texto">{sessao.projeto}</span> · {estado}
        </span>
      </button>
      {retomada && (
        <button
          type="button"
          className="botao pequeno"
          disabled={retomada.desabilitada}
          title={retomada.dica}
          onClick={() => void retomar().then(() => aoAbrir(sessao.id))}
        >
          <Play size={12} aria-hidden />
          {retomada.rotulo}
          <span className="sr">: {titulo}</span>
        </button>
      )}
    </li>
  )
}

export function Historico() {
  const { estado, nav, irPara, lista, mudarLista, abrirHistorico } = useOrq()
  const agora = useAgora()
  const [busca, setBusca] = useState('')
  const [projeto, setProjeto] = useState<string | null>(null)
  const [periodo, setPeriodo] = useState<PeriodoDoHistorico>('tudo')

  const todas = useMemo(() => estado?.sessoes ?? [], [estado?.sessoes])
  const historico = useMemo(() => sessoesDoHistorico(todas, lista.fixadas), [todas, lista.fixadas])
  // Só os projetos que têm sessão aqui, na ordem do cadastro, como na lateral.
  const projetos = useMemo(
    () => agruparPorProjeto(historico, (estado?.projetos ?? []).map((p) => p.nome)).map((g) => g.projeto),
    [historico, estado?.projetos]
  )
  // O projeto escolhido que saiu do histórico (a sessão foi retomada) volta a "todos".
  const projetoValido = projeto !== null && projetos.includes(projeto) ? projeto : null
  const visiveis = useMemo(() => filtrarHistorico(historico, { busca, projeto: projetoValido, periodo }, agora), [historico, busca, projetoValido, periodo, agora])

  // Título de worker da mesma fonte que a lateral e o menu (resumoDoWorker.ts).
  const tituloDe = useCallback(
    (s: Sessao) => {
      const w = s.vinculo?.papel === 'worker' ? workerDaSessao(s.id, estado?.tasks ?? []) : null
      return (w && apresentarWorker(w).titulo) || s.titulo || `${s.agente} sem título`
    },
    [estado?.tasks]
  )

  const fechar = useCallback(() => abrirHistorico(false), [abrirHistorico])
  const abrir = useCallback(
    (id: string) => {
      irPara({ tela: 'conversas', sessao: id })
      fechar()
    },
    [irPara, fechar]
  )
  // Abrir pelo menu da sessão (ou por uma notificação) muda a sessão aberta: o Histórico sai da frente.
  const sessaoAoAbrir = useRef(nav.sessao)
  useEffect(() => {
    if (nav.sessao !== sessaoAoAbrir.current) fechar()
  }, [nav.sessao, fechar])

  const [menu, setMenu] = useState<MenuAberto | null>(null)
  const menuAberto = useRef(menu)
  menuAberto.current = menu

  useEffect(() => {
    const aoTeclar = (e: globalThis.KeyboardEvent) => {
      // Com o menu aberto, o Esc é dele.
      if (e.key === 'Escape' && !menuAberto.current) fechar()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [fechar])

  const rolagem = useRef<HTMLUListElement>(null)
  const aoMenuDeContexto = useCallback((e: MouseEvent<HTMLUListElement>) => {
    const linha = e.target instanceof Element ? e.target.closest('.linha-historico')?.querySelector<HTMLElement>('[data-sessao]') : null
    if (!linha?.dataset.sessao) return
    e.preventDefault()
    const sessao = linha.dataset.sessao
    // A tecla de menu também solta um "contextmenu" depois do keydown: o menu que ela abriu fica onde está.
    const m = menuAberto.current
    if (m?.porTeclado && m.sessao === sessao && Date.now() - m.em < 1000) return
    setMenu({ sessao, ancora: { x: e.clientX, y: e.clientY }, linha, porTeclado: false, em: Date.now() })
  }, [])
  const aoTeclarNaLista = useCallback((e: KeyboardEvent<HTMLUListElement>) => {
    const alvo = e.target as HTMLElement
    if (!alvo.dataset.sessao || e.ctrlKey || e.metaKey || e.altKey) return
    if (teclaDoMenu(e)) {
      e.preventDefault()
      const r = alvo.getBoundingClientRect()
      setMenu({ sessao: alvo.dataset.sessao, ancora: { x: r.left + 24, y: r.bottom, topo: r.top }, linha: alvo, porTeclado: true, em: Date.now() })
      return
    }
    const linhas = linhasDa(rolagem.current)
    const proxima = indiceAoNavegar(e.key, linhas.indexOf(alvo), linhas.length)
    if (proxima === null) return
    e.preventDefault()
    linhas[proxima]?.focus()
    linhas[proxima]?.scrollIntoView({ block: 'nearest' })
  }, [])
  const daBuscaParaLista = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowDown') return
    const primeira = linhasDa(rolagem.current)[0]
    if (!primeira) return
    e.preventDefault()
    primeira.focus()
  }, [])
  const fecharMenu = useCallback((devolverFoco: boolean) => {
    const linha = menuAberto.current?.linha
    setMenu(null)
    if (devolverFoco && linha?.isConnected) linha.focus()
  }, [])
  const alternarFixada = useCallback((id: string) => mudarLista((l) => ({ ...l, fixadas: alternarRecolhido(l.fixadas, id) })), [mudarLista])

  // A sessão do menu, do retrato de agora; se ela sair do histórico (retomada, fixada), o menu some.
  const menuDaSessao = menu ? historico.find((s) => s.id === menu.sessao) : undefined
  useEffect(() => {
    if (menu && !menuDaSessao) setMenu(null)
  }, [menu, menuDaSessao])

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && fechar()}>
      <div className="dialogo largo historico" role="dialog" aria-modal="true" aria-labelledby="titulo-historico">
        <header>
          <h2 id="titulo-historico">
            <History size={16} aria-hidden />
            Histórico
            <span className="contador">{visiveis.length}</span>
          </h2>
          <button type="button" className="botao fantasma icone" onClick={fechar} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="filtros-historico">
          <label className="busca">
            <Search size={14} aria-hidden />
            <span className="sr">Buscar no histórico</span>
            <input
              type="search"
              // Abre pronto para digitar, como a busca da lateral.
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={daBuscaParaLista}
              placeholder="Buscar título, projeto ou task"
            />
          </label>
          {projetos.length > 1 && (
            <select aria-label="Projeto" value={projetoValido ?? ''} onChange={(e) => setProjeto(e.target.value || null)}>
              <option value="">Todos os projetos</option>
              {projetos.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}
          <div className="seletor-periodo" role="radiogroup" aria-label="Período">
            {PERIODOS_DO_HISTORICO.map((p) => (
              <label key={p.periodo} data-marcado={periodo === p.periodo || undefined}>
                <input type="radio" name="periodo-historico" value={p.periodo} checked={periodo === p.periodo} onChange={() => setPeriodo(p.periodo)} />
                {p.rotulo}
              </label>
            ))}
          </div>
        </div>
        <div className="corpo">
          {!historico.length && <div className="vazio">Nenhuma sessão encerrada, fechada ou adormecida.</div>}
          {historico.length > 0 && !visiveis.length && <p className="lista-sem-resultado">Nenhuma sessão com esses filtros.</p>}
          {visiveis.length > 0 && (
            <ul className="lista-historico" ref={rolagem} onKeyDown={aoTeclarNaLista} onContextMenu={aoMenuDeContexto}>
              {visiveis.map((s) => (
                <LinhaDoHistorico
                  key={s.id}
                  sessao={s}
                  titulo={tituloDe(s)}
                  projeto={projetoDoGrupo(s.projeto, estado?.projetos)}
                  agora={agora}
                  atual={nav.sessao === s.id}
                  aoAbrir={abrir}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
      {menuDaSessao && menu && (
        <MenuDaSessao
          key={`${menu.sessao}/${menu.em}`}
          sessao={menuDaSessao}
          titulo={tituloDe(menuDaSessao)}
          ancora={menu.ancora}
          fixada={lista.fixadas.includes(menuDaSessao.id)}
          atual={nav.sessao === menuDaSessao.id}
          aoFixar={alternarFixada}
          aoFechar={fecharMenu}
        />
      )}
    </div>
  )
}
