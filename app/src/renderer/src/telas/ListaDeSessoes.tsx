// Lista das sessões (M1): no topo o que espera o Marcus (nunca some) e as sessões fixadas; depois cada projeto,
// recolhível, com os orquestradores e os workers aninhados embaixo. As encerradas, fechadas e adormecidas não ficam
// aqui: estão na tela Histórico, aberta pelo botão do topo (a antiga seção "Inativas" saiu da lateral). A fixada
// inativa continua nas Fixadas, no fim do grupo e apagada; cada fixada mostra o logo do projeto. O que fica
// recolhido ou fixado é guardado nas preferências.
//
// Teclado: a lista é uma parada só no Tab (foco itinerante). Dentro dela, setas andam linha a linha, Home e End
// vão às pontas, Enter abre a sessão, seta para a direita e para a esquerda abrem e recolhem um grupo, e F fixa
// ou desafixa a sessão no topo. Da busca, seta para baixo entra na lista.
//
// Botão direito numa linha de sessão (ou, com ela focada, a tecla de menu ou Shift+F10) abre o menu dela
// (MenuDaSessao): abrir, retomar, fixar, copiar o código e encerrar, sem precisar selecioná-la antes.
import { Folders, History, Pin, Search } from 'lucide-react'
import { type FocusEvent, type KeyboardEvent, type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Sessao } from '@shared/protocolo'
import { type ApresentacaoDoWorker, apresentarWorker, workerDaSessao } from '@shared/resumoDoWorker'
import { ArvoreDeSessoes, type LinhasDaLista, type ProjetoDaLinha } from '../componentes/lista/ArvoreDeSessoes'
import { MenuDaSessao } from '../componentes/lista/MenuDaSessao'
import { SecaoRecolhivel } from '../componentes/lista/SecaoRecolhivel'
import { type Ancora, teclaDoMenu } from '../componentes/lista/acoesDaSessao'
import { LogoDoProjeto } from '../componentes/LogoDoProjeto'
import { useAgora, useOrq } from '../estado'
import {
  agruparPorProjeto,
  alternarRecolhido,
  estaTravada,
  estadoDoGrupo,
  exibicaoDaSessao,
  filtrarSessoes,
  indiceAoNavegar,
  ordenarFixadas,
  progressoDaSessao,
  projetoDoGrupo,
  rotuloNaLista,
  separarAtivas,
  separarFixadas,
  tempoDesde
} from '../util'

const ACESA = new Set(['working', 'waiting', 'blocked'])

/** Linhas e cabeçalhos que as setas percorrem, na ordem da tela; as de dentro de um grupo recolhido ficam de fora. */
const navegaveis = (raiz: HTMLElement | null): HTMLElement[] =>
  raiz ? [...raiz.querySelectorAll<HTMLElement>('[data-nav]')].filter((el) => !el.closest('[hidden]')) : []

/** O botão da linha de sessão onde o evento nasceu (o da própria linha ou o de fixar ao lado); nulo fora delas. */
const linhaDoAlvo = (alvo: EventTarget | null): HTMLElement | null =>
  alvo instanceof Element ? (alvo.closest('.linha')?.querySelector<HTMLElement>(':scope > [data-sessao]') ?? null) : null

/** O menu aberto: de que sessão, onde, e a linha (o elemento) que recebe o foco de volta. */
type MenuAberto = { sessao: string; ancora: Ancora; linha: HTMLElement; porTeclado: boolean; em: number }

export function ListaDeSessoes() {
  const { estado, nav, irPara, lista, mudarLista, abrirProjetos, abrirHistorico } = useOrq()
  const agora = useAgora()
  const [busca, setBusca] = useState('')
  const todas = useMemo(() => estado?.sessoes ?? [], [estado?.sessoes])
  const sessoes = useMemo(() => filtrarSessoes(todas, busca), [todas, busca])
  const precisam = useMemo(() => sessoes.filter((s) => s.marca), [sessoes])
  const fixadas = useMemo(() => separarFixadas(sessoes, lista.fixadas), [sessoes, lista.fixadas])
  const nosFixados = useMemo(() => ordenarFixadas(fixadas.nos, todas), [fixadas.nos, todas])
  const projetoDaFixada = useCallback(
    (s: Sessao): ProjetoDaLinha => ({ nome: s.projeto, logo: projetoDoGrupo(s.projeto, estado?.projetos)?.logo ?? null }),
    [estado?.projetos]
  )
  // As inativas ficam para a tela Histórico (sessoesDoHistorico, pelo mesmo critério).
  const { ativas } = useMemo(() => separarAtivas(fixadas.resto, todas), [fixadas.resto, todas])
  const ordemDosProjetos = useMemo(() => (estado?.projetos ?? []).map((p) => p.nome), [estado?.projetos])
  const gruposAtivos = useMemo(() => agruparPorProjeto(ativas, ordemDosProjetos), [ativas, ordemDosProjetos])
  const recolhidos = useMemo(() => new Set(lista.projetosRecolhidos), [lista.projetosRecolhidos])
  const totalFixadas = fixadas.nos.reduce((n, no) => n + 1 + no.workers.length, 0)

  const exibicoes = useMemo(() => new Map(todas.map((s) => [s.id, exibicaoDaSessao(s, todas)])), [todas])
  const exibicao = useCallback((s: Sessao) => exibicoes.get(s.id) ?? exibicaoDaSessao(s, todas), [exibicoes, todas])
  const progressos = useMemo(() => {
    const tasks = estado?.tasks ?? []
    return new Map(todas.filter((s) => s.vinculo?.papel === 'orquestrador').map((s) => [s.id, progressoDaSessao(s, tasks)]))
  }, [todas, estado?.tasks])
  // Título e resumo de cada worker, da mesma fonte que o painel e o Fluxo usam (resumoDoWorker.ts).
  const apresentacoes = useMemo(() => {
    const tasks = estado?.tasks ?? []
    const mapa = new Map<string, ApresentacaoDoWorker>()
    for (const s of todas) {
      if (s.vinculo?.papel !== 'worker') continue
      const w = workerDaSessao(s.id, tasks)
      if (w) mapa.set(s.id, apresentarWorker(w))
    }
    return mapa
  }, [todas, estado?.tasks])

  const alternarProjeto = useCallback(
    (projeto: string) => mudarLista((l) => ({ ...l, projetosRecolhidos: alternarRecolhido(l.projetosRecolhidos, projeto) })),
    [mudarLista]
  )
  const alternarWorkers = useCallback(
    (id: string) => mudarLista((l) => ({ ...l, orquestradoresRecolhidos: alternarRecolhido(l.orquestradoresRecolhidos, id) })),
    [mudarLista]
  )
  // A linha fixada (ou desafixada) muda de grupo e é montada de novo: o foco vai atrás dela.
  const focarSessao = useRef<string | null>(null)
  const alternarFixada = useCallback(
    (id: string) => {
      focarSessao.current = id
      mudarLista((l) => ({ ...l, fixadas: alternarRecolhido(l.fixadas, id) }))
    },
    [mudarLista]
  )

  const aoEscolher = useCallback((id: string) => irPara({ sessao: id }), [irPara])
  const linhas: LinhasDaLista = useMemo(
    () => ({
      exibicao,
      rotulo: (s) => rotuloNaLista(s, exibicao(s), agora),
      tempo: (s) => tempoDesde(s.atualizadaEm || s.desde, agora),
      travada: (s) => estaTravada(s, agora),
      progresso: (s) => progressos.get(s.id) ?? null,
      worker: (s) => apresentacoes.get(s.id) ?? null,
      atual: nav.sessao,
      fixadas: new Set(lista.fixadas),
      recolhidos: new Set(lista.orquestradoresRecolhidos),
      aoEscolher,
      aoFixar: alternarFixada,
      aoAlternarWorkers: alternarWorkers
    }),
    [exibicao, agora, progressos, apresentacoes, nav.sessao,lista.fixadas, lista.orquestradoresRecolhidos, aoEscolher, alternarFixada, alternarWorkers]
  )

  // Foco itinerante: só um item da lista fica no Tab (o último focado, senão a sessão aberta, senão o primeiro).
  // Refeito quando muda o que a lista desenha (as linhas, os grupos recolhidos e a sessão aberta), não a cada render:
  // a conversa, os avisos e o relógio re-renderizam a lista sem mexer nos itens, e a varredura do DOM era à toa.
  const rolagem = useRef<HTMLDivElement>(null)
  const foco = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const itens = navegaveis(rolagem.current)
    if (focarSessao.current) {
      const id = focarSessao.current
      focarSessao.current = null
      // A mesma sessão pode estar também em "Precisa de você", acima: a do grupo novo é a última.
      const nova = itens.filter((el) => el.dataset.sessao === id).at(-1)
      if (nova && document.activeElement !== nova && rolagem.current?.contains(document.activeElement ?? null) !== true) {
        foco.current = nova
        nova.focus()
      }
    }
    const ativo = (foco.current && itens.includes(foco.current) ? foco.current : null) ?? itens.find((el) => el.getAttribute('aria-current') === 'true') ?? itens[0]
    // Também os de dentro de um grupo recolhido: ao abrir, não ganham uma parada no Tab cada um.
    // Só escreve o que muda: regravar o mesmo valor em todas as linhas também conta como mudança no DOM.
    for (const el of rolagem.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? []) {
      const tab = el === ativo ? 0 : -1
      if (el.tabIndex !== tab) el.tabIndex = tab
    }
  }, [precisam, nosFixados, gruposAtivos, recolhidos, lista.fixadas, lista.orquestradoresRecolhidos, nav.sessao])

  const aoFocar = useCallback((e: FocusEvent<HTMLDivElement>) => {
    const alvo = e.target
    if (!alvo.hasAttribute('data-nav')) return
    if (foco.current && foco.current !== alvo) foco.current.tabIndex = -1
    foco.current = alvo
    alvo.tabIndex = 0
  }, [])

  // Menu de botão direito: um por vez; abrir noutra linha troca. Pelo teclado, nasce no pé da linha.
  const [menu, setMenu] = useState<MenuAberto | null>(null)
  const menuAberto = useRef(menu)
  menuAberto.current = menu
  const abrirMenuPeloTeclado = useCallback((linha: HTMLElement) => {
    const r = linha.getBoundingClientRect()
    setMenu({ sessao: linha.dataset.sessao ?? '', ancora: { x: r.left + 24, y: r.bottom, topo: r.top }, linha, porTeclado: true, em: Date.now() })
  }, [])
  const aoMenuDeContexto = useCallback((e: MouseEvent<HTMLDivElement>) => {
    const linha = linhaDoAlvo(e.target)
    if (!linha?.dataset.sessao) return
    e.preventDefault()
    const sessao = linha.dataset.sessao
    // A tecla de menu também solta um "contextmenu" depois do keydown: o menu que ela abriu fica onde está.
    const m = menuAberto.current
    if (m?.porTeclado && m.sessao === sessao && Date.now() - m.em < 1000) return
    setMenu({ sessao, ancora: { x: e.clientX, y: e.clientY }, linha, porTeclado: false, em: Date.now() })
  }, [])
  const fecharMenu = useCallback((devolverFoco: boolean) => {
    const linha = menuAberto.current?.linha
    setMenu(null)
    if (devolverFoco && linha?.isConnected) linha.focus()
  }, [])

  const aoTeclar = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const alvo = e.target as HTMLElement
      if (alvo.dataset.sessao && teclaDoMenu(e)) {
        e.preventDefault()
        abrirMenuPeloTeclado(alvo)
        return
      }
      if (!alvo.hasAttribute('data-nav') || e.ctrlKey || e.metaKey || e.altKey) return
      const itens = navegaveis(rolagem.current)
      const proximo = indiceAoNavegar(e.key, itens.indexOf(alvo), itens.length)
      if (proximo !== null) {
        e.preventDefault()
        itens[proximo]?.focus()
        itens[proximo]?.scrollIntoView({ block: 'nearest' })
        return
      }
      const expandido = alvo.getAttribute('aria-expanded')
      if ((e.key === 'ArrowRight' && expandido === 'false') || (e.key === 'ArrowLeft' && expandido === 'true')) {
        e.preventDefault()
        alvo.click()
        return
      }
      if ((e.key === 'f' || e.key === 'F') && alvo.dataset.sessao) {
        e.preventDefault()
        alternarFixada(alvo.dataset.sessao)
      }
    },
    [alternarFixada, abrirMenuPeloTeclado]
  )

  const daBuscaParaLista = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowDown') return
    const primeiro = navegaveis(rolagem.current)[0]
    if (!primeiro) return
    e.preventDefault()
    primeiro.focus()
  }, [])

  // A sessão do menu, do retrato de agora (o estado muda com o menu aberto); se ela sair da lista, o menu some.
  const menuDaSessao = menu ? todas.find((s) => s.id === menu.sessao) : undefined
  useEffect(() => {
    if (menu && !menuDaSessao) setMenu(null)
  }, [menu, menuDaSessao])

  // Nada à vista com sessões no app: todas no Histórico, ou a busca só acha as de lá.
  const nadaAVista = todas.length > 0 && precisam.length + fixadas.nos.length + ativas.length === 0

  return (
    <aside className="coluna lateral" aria-label="Sessões">
      <div className="cabeca-coluna cabeca-lista">
        <label className="busca">
          <Search size={14} aria-hidden />
          <span className="sr">Buscar sessão</span>
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={daBuscaParaLista}
            placeholder="Buscar título, projeto ou task"
          />
        </label>
        <div className="acoes-lista">
          <button type="button" className="botao pequeno" onClick={() => abrirProjetos(true)} title="Projetos do app: adicionar pasta, renomear, remover">
            <Folders size={13} aria-hidden />
            Projetos
          </button>
          <button type="button" className="botao pequeno" onClick={() => abrirHistorico(true)} title="Sessões encerradas, fechadas e adormecidas">
            <History size={13} aria-hidden />
            Histórico
          </button>
        </div>
      </div>
      {/* Os itens (botões) é que recebem o foco; aqui só se ouvem as teclas e o foco que sobe deles. */}
      <div className="rolagem" ref={rolagem} onKeyDown={aoTeclar} onFocus={aoFocar} onContextMenu={aoMenuDeContexto}>
        {!estado && <div className="vazio">Carregando…</div>}
        {estado && !estado.sessoes.length && (
          <div className="vazio">
            <h2>Nenhuma sessão aberta</h2>
            <p>{estado.projetos.length ? 'Abra uma conversa nova num dos projetos.' : 'Adicione a pasta de um projeto em Projetos e abra uma conversa nova.'}</p>
          </div>
        )}
        {nadaAVista && <p className="lista-sem-resultado">{busca.trim() ? `Nenhuma sessão ativa com “${busca.trim()}”.` : 'Nenhuma sessão ativa.'}</p>}

        {precisam.length > 0 && (
          <section className="grupo" data-tom="precisa" aria-labelledby="titulo-precisa">
            <h2 className="grupo-cabeca grupo-fixo" id="titulo-precisa">
              <span className="rotulo">Precisa de você</span>
              <span className="contador">{precisam.length}</span>
            </h2>
            <ArvoreDeSessoes nos={precisam.map((s) => ({ sessao: s, workers: [] }))} linhas={linhas} comSubagentes={false} />
          </section>
        )}

        {fixadas.nos.length > 0 && (
          <section className="grupo" data-tom="fixadas" aria-labelledby="titulo-fixadas">
            <h2 className="grupo-cabeca grupo-fixo" id="titulo-fixadas">
              <span className="rotulo">
                <Pin size={11} aria-hidden />
                Fixadas
              </span>
              <span className="contador">{totalFixadas}</span>
            </h2>
            <ArvoreDeSessoes nos={nosFixados} linhas={linhas} projetoDaRaiz={projetoDaFixada} />
          </section>
        )}

        {gruposAtivos.map((grupo) => {
          const aberto = !recolhidos.has(grupo.projeto)
          const urgente = aberto ? null : estadoDoGrupo(grupo, exibicao)
          return (
            <SecaoRecolhivel
              key={grupo.projeto}
              tom="projeto"
              titulo={grupo.projeto}
              contador={grupo.total}
              aberta={aberto}
              aoAlternar={() => alternarProjeto(grupo.projeto)}
              icone={<LogoDoProjeto projeto={projetoDoGrupo(grupo.projeto, estado?.projetos)} nome={grupo.projeto} />}
              lampada={urgente && ACESA.has(urgente) ? urgente : null}
            >
              <ArvoreDeSessoes nos={grupo.nos} linhas={linhas} />
            </SecaoRecolhivel>
          )
        })}
      </div>
      {menuDaSessao && menu && (
        <MenuDaSessao
          // Um menu novo a cada abertura: a confirmação do Encerrar não passa de uma sessão para outra.
          key={`${menu.sessao}/${menu.em}`}
          sessao={menuDaSessao}
          titulo={apresentacoes.get(menuDaSessao.id)?.titulo || menuDaSessao.titulo || `${menuDaSessao.agente} sem título`}
          ancora={menu.ancora}
          fixada={lista.fixadas.includes(menuDaSessao.id)}
          atual={nav.sessao === menuDaSessao.id}
          aoFixar={alternarFixada}
          aoFechar={fecharMenu}
        />
      )}
    </aside>
  )
}
