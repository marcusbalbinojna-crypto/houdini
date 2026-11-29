// Lista de todas as sessões (M1): no topo o que espera o Marcus (nunca some) e as sessões fixadas; depois cada
// projeto, recolhível, com os orquestradores e os workers aninhados embaixo; por último a seção "Inativas"
// (encerradas, fechadas e adormecidas), recolhida por padrão. O que fica aberto, recolhido ou fixado é guardado
// nas preferências.
//
// Teclado: a lista é uma parada só no Tab (foco itinerante). Dentro dela, setas andam linha a linha, Home e End
// vão às pontas, Enter abre a sessão, seta para a direita e para a esquerda abrem e recolhem um grupo, e F fixa
// ou desafixa a sessão no topo. Da busca, seta para baixo entra na lista.
import { Archive, Folders, Pin, Search } from 'lucide-react'
import { type FocusEvent, type KeyboardEvent, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Sessao } from '@shared/protocolo'
import { type ApresentacaoDoWorker, apresentarWorker, workerDaSessao } from '@shared/resumoDoWorker'
import { ArvoreDeSessoes, type LinhasDaLista } from '../componentes/lista/ArvoreDeSessoes'
import { SecaoRecolhivel } from '../componentes/lista/SecaoRecolhivel'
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

export function ListaDeSessoes() {
  const { estado, nav, irPara, lista, mudarLista, abrirProjetos } = useOrq()
  const agora = useAgora()
  const [busca, setBusca] = useState('')
  const todas = useMemo(() => estado?.sessoes ?? [], [estado?.sessoes])
  const sessoes = useMemo(() => filtrarSessoes(todas, busca), [todas, busca])
  const precisam = useMemo(() => sessoes.filter((s) => s.marca), [sessoes])
  const fixadas = useMemo(() => separarFixadas(sessoes, lista.fixadas), [sessoes, lista.fixadas])
  const { ativas, inativas } = useMemo(() => separarAtivas(fixadas.resto, todas), [fixadas.resto, todas])
  const ordemDosProjetos = useMemo(() => (estado?.projetos ?? []).map((p) => p.nome), [estado?.projetos])
  const gruposAtivos = useMemo(() => agruparPorProjeto(ativas, ordemDosProjetos), [ativas, ordemDosProjetos])
  const gruposInativos = useMemo(() => agruparPorProjeto(inativas, ordemDosProjetos), [inativas, ordemDosProjetos])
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
  const alternarInativas = useCallback(() => mudarLista((l) => ({ ...l, inativasAbertas: !l.inativasAbertas })), [mudarLista])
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
    for (const el of rolagem.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? []) el.tabIndex = el === ativo ? 0 : -1
  })

  const aoFocar = useCallback((e: FocusEvent<HTMLDivElement>) => {
    const alvo = e.target
    if (!alvo.hasAttribute('data-nav')) return
    if (foco.current && foco.current !== alvo) foco.current.tabIndex = -1
    foco.current = alvo
    alvo.tabIndex = 0
  }, [])

  const aoTeclar = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const alvo = e.target as HTMLElement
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
    [alternarFixada]
  )

  const daBuscaParaLista = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowDown') return
    const primeiro = navegaveis(rolagem.current)[0]
    if (!primeiro) return
    e.preventDefault()
    primeiro.focus()
  }, [])

  const semResultado = Boolean(busca.trim()) && todas.length > 0 && sessoes.length === 0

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
        <button type="button" className="botao pequeno" onClick={() => abrirProjetos(true)} title="Projetos do app: adicionar pasta, renomear, remover">
          <Folders size={13} aria-hidden />
          Projetos
        </button>
      </div>
      {/* Os itens (botões) é que recebem o foco; aqui só se ouvem as teclas e o foco que sobe deles. */}
      <div className="rolagem" ref={rolagem} onKeyDown={aoTeclar} onFocus={aoFocar}>
        {!estado && <div className="vazio">Carregando…</div>}
        {estado && !estado.sessoes.length && (
          <div className="vazio">
            <h2>Nenhuma sessão aberta</h2>
            <p>{estado.projetos.length ? 'Abra uma conversa nova num dos projetos.' : 'Adicione a pasta de um projeto em Projetos e abra uma conversa nova.'}</p>
          </div>
        )}
        {semResultado && <p className="lista-sem-resultado">Nenhuma sessão com “{busca.trim()}”.</p>}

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
            <ArvoreDeSessoes nos={fixadas.nos} linhas={linhas} />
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

        {inativas.length > 0 && (
          <SecaoRecolhivel
            tom="inativas"
            titulo="Inativas"
            contador={inativas.length}
            aberta={lista.inativasAbertas}
            aoAlternar={alternarInativas}
            icone={<Archive size={12} aria-hidden />}
            dica="Encerradas, fechadas e adormecidas"
          >
            {gruposInativos.map((grupo) => (
              <div key={grupo.projeto} className="subgrupo">
                <h3 className="subgrupo-titulo">
                  <span className="subgrupo-nome">
                    <LogoDoProjeto projeto={projetoDoGrupo(grupo.projeto, estado?.projetos)} nome={grupo.projeto} />
                    <span className="etiqueta-texto">{grupo.projeto}</span>
                  </span>
                  <span className="contador">{grupo.total}</span>
                </h3>
                <ArvoreDeSessoes nos={grupo.nos} linhas={linhas} />
              </div>
            ))}
          </SecaoRecolhivel>
        )}
      </div>
    </aside>
  )
}
