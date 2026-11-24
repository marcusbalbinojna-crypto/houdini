// Lista de todas as sessões (M1): no topo o que espera o Marcus (nunca some); depois cada projeto, recolhível,
// com os orquestradores e os workers aninhados embaixo; por último a seção "Inativas" (encerradas, fechadas e
// adormecidas), recolhida por padrão. O que fica aberto ou recolhido é guardado nas preferências.
import { Archive, Folders, Search } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import type { Sessao } from '@shared/protocolo'
import { ArvoreDeSessoes, type LinhasDaLista } from '../componentes/lista/ArvoreDeSessoes'
import { SecaoRecolhivel } from '../componentes/lista/SecaoRecolhivel'
import { useAgora, useOrq } from '../estado'
import { agruparPorProjeto, alternarRecolhido, estadoDoGrupo, exibicaoDaSessao, filtrarSessoes, separarAtivas, tempoDesde } from '../util'

const ACESA = new Set(['working', 'waiting', 'blocked'])

export function ListaDeSessoes() {
  const { estado, nav, irPara, lista, mudarLista, abrirProjetos } = useOrq()
  const agora = useAgora()
  const [busca, setBusca] = useState('')
  const todas = useMemo(() => estado?.sessoes ?? [], [estado?.sessoes])
  const sessoes = useMemo(() => filtrarSessoes(todas, busca), [todas, busca])
  const precisam = useMemo(() => sessoes.filter((s) => s.marca), [sessoes])
  const { ativas, inativas } = useMemo(() => separarAtivas(sessoes, todas), [sessoes, todas])
  const gruposAtivos = useMemo(() => agruparPorProjeto(ativas), [ativas])
  const gruposInativos = useMemo(() => agruparPorProjeto(inativas), [inativas])
  const recolhidos = useMemo(() => new Set(lista.projetosRecolhidos), [lista.projetosRecolhidos])

  const exibicoes = useMemo(() => new Map(todas.map((s) => [s.id, exibicaoDaSessao(s, todas)])), [todas])
  const exibicao = useCallback((s: Sessao) => exibicoes.get(s.id) ?? exibicaoDaSessao(s, todas), [exibicoes, todas])
  const tempo = useCallback((s: Sessao) => tempoDesde(s.atualizadaEm || s.desde, agora), [agora])
  const aoEscolher = useCallback((id: string) => irPara({ sessao: id }), [irPara])
  const linhas: LinhasDaLista = useMemo(() => ({ exibicao, tempo, atual: nav.sessao, aoEscolher }), [exibicao, tempo, nav.sessao, aoEscolher])

  const alternarProjeto = useCallback(
    (projeto: string) => mudarLista((l) => ({ ...l, projetosRecolhidos: alternarRecolhido(l.projetosRecolhidos, projeto) })),
    [mudarLista]
  )
  const alternarInativas = useCallback(() => mudarLista((l) => ({ ...l, inativasAbertas: !l.inativasAbertas })), [mudarLista])
  const semResultado = Boolean(busca.trim()) && todas.length > 0 && sessoes.length === 0

  return (
    <aside className="coluna lateral" aria-label="Sessões">
      <div className="cabeca-coluna cabeca-lista">
        <label className="busca">
          <Search size={14} aria-hidden />
          <span className="sr">Buscar sessão</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar título, projeto ou task" />
        </label>
        <button type="button" className="botao pequeno" onClick={() => abrirProjetos(true)} title="Projetos do app: adicionar pasta, renomear, remover">
          <Folders size={13} aria-hidden />
          Projetos
        </button>
      </div>
      <div className="rolagem">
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
            <ArvoreDeSessoes nos={precisam.map((s) => ({ sessao: s, workers: [] }))} linhas={linhas} />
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
                  <span>{grupo.projeto}</span>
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
