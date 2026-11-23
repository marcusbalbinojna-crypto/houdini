// Lista de todas as sessões (M1): primeiro o que espera o Marcus; depois cada projeto, com os orquestradores
// e os workers recuados embaixo, e as sessões abertas direto.
import { BellRing, CheckCheck, Folders, Moon, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Sessao } from '@shared/protocolo'
import { Lampada } from '../componentes/basicos'
import { useAgora, useOrq } from '../estado'
import { ROTULO_DO_ESTADO, agruparPorProjeto, estadoVisivel, filtrarSessoes, tempoDesde } from '../util'

function LinhaDaSessao({ sessao, recuado, atual, agora, aoEscolher }: { sessao: Sessao; recuado: boolean; atual: boolean; agora: number; aoEscolher(): void }) {
  const estado = estadoVisivel(sessao)
  const papel = sessao.vinculo?.papel
  const tasks = sessao.vinculo?.tasks ?? []
  return (
    <button
      type="button"
      className={`sessao${recuado ? ' recuada' : ''}${sessao.adormecida ? ' adormecida' : ''}`}
      aria-current={atual}
      data-marca={sessao.marca ?? undefined}
      onClick={aoEscolher}
      title={sessao.conversa ? `${sessao.titulo} · ${sessao.conversa}` : sessao.titulo}
    >
      <Lampada estado={estado} rotulo={ROTULO_DO_ESTADO[estado]} />
      <span className="sessao-titulo">{sessao.titulo || `${sessao.agente} sem título`}</span>
      <span className="sessao-tempo">{tempoDesde(sessao.atualizadaEm || sessao.desde, agora)}</span>
      <span className="sessao-meta">
        {sessao.marca === 'pedido' && (
          <span className="marca-aviso">
            <BellRing size={11} aria-hidden /> pedido
          </span>
        )}
        {sessao.marca === 'decisao' && (
          <span className="marca-aviso">
            <BellRing size={11} aria-hidden /> decisão
          </span>
        )}
        {sessao.marca === 'concluida' && (
          <span className="marca-aviso concluida">
            <CheckCheck size={11} aria-hidden /> concluída
          </span>
        )}
        {sessao.conversa && <span className="codigo-conversa">{sessao.conversa}</span>}
        {sessao.origem === 'orca' && <span className="origem-orca">Orca</span>}
        {papel === 'orquestrador' && <span className="papel">orq</span>}
        {papel === 'orquestrador' && !tasks.length && <span className="sem-task">ainda sem task</span>}
        {papel === 'worker' && <span className="papel">worker</span>}
        <span>{sessao.agente}</span>
        <span>·</span>
        <span>{ROTULO_DO_ESTADO[estado]}</span>
        {sessao.adormecida && <Moon size={11} aria-label="workspace adormecido" />}
        {tasks[0] && (
          <>
            <span>·</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{tasks.map((t) => t.titulo).join(', ')}</span>
          </>
        )}
      </span>
    </button>
  )
}

export function ListaDeSessoes() {
  const { estado, nav, irPara, abrirProjetos } = useOrq()
  const agora = useAgora()
  const [busca, setBusca] = useState('')
  const sessoes = useMemo(() => filtrarSessoes(estado?.sessoes ?? [], busca), [estado?.sessoes, busca])
  const precisam = sessoes.filter((s) => s.marca)
  const grupos = useMemo(() => agruparPorProjeto(sessoes), [sessoes])
  const escolher = (id: string) => irPara({ sessao: id })

  return (
    <aside className="coluna lateral" aria-label="Sessões">
      <div className="cabeca-coluna">
        <label className="busca">
          <Search size={14} aria-hidden />
          <span className="sr">Buscar sessão</span>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por título, projeto ou task" />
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
        {precisam.length > 0 && (
          <section className="grupo precisa" aria-label="Precisa de você">
            <div className="grupo-titulo">
              <span className="rotulo">Precisa de você</span>
              <span className="contador">{precisam.length}</span>
            </div>
            {precisam.map((s) => (
              <LinhaDaSessao key={`p-${s.id}`} sessao={s} recuado={false} atual={nav.sessao === s.id} agora={agora} aoEscolher={() => escolher(s.id)} />
            ))}
          </section>
        )}
        {grupos.map((grupo) => (
          <section key={grupo.projeto} className="grupo" aria-label={grupo.projeto}>
            <div className="grupo-titulo">
              <span className="rotulo">{grupo.projeto}</span>
              <span className="contador">{grupo.itens.length}</span>
            </div>
            {grupo.itens.map(({ sessao, recuado }) => (
              <LinhaDaSessao key={sessao.id} sessao={sessao} recuado={recuado} atual={nav.sessao === sessao.id} agora={agora} aoEscolher={() => escolher(sessao.id)} />
            ))}
          </section>
        ))}
      </div>
    </aside>
  )
}
