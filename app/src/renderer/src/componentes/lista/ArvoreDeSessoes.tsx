// Os nós de um grupo: cada orquestrador com os workers dele numa sublista ligada por um trilho, e as sessões soltas.
// Com um worker ou mais, uma linha fina abre a sublista e recolhe os workers numa só ("5 workers, 2 trabalhando").
// Embaixo de cada sessão com subagentes, os dela (SubagentesDaSessao), antes dos workers. No grupo Fixadas, cada
// raiz mostra o logo do projeto dela (`projetoDaRaiz`) e a fixada inativa fica apagada.
import { ChevronRight } from 'lucide-react'
import { useId } from 'react'
import type { Sessao } from '@shared/protocolo'
import { type ApresentacaoDoWorker, resumoNaLista } from '@shared/resumoDoWorker'
import { type Exibicao, MINIMO_PARA_RECOLHER_WORKERS, type NoDaLista, resumoDosWorkers } from '../../util'
import { Lampada } from '../basicos'
import { LinhaDaSessao } from './LinhaDaSessao'
import { SubagentesDaSessao } from './SubagentesDaSessao'

export type LinhasDaLista = {
  exibicao(s: Sessao): Exibicao
  rotulo(s: Sessao): string
  tempo(s: Sessao): string
  travada(s: Sessao): boolean
  progresso(s: Sessao): { entregues: number; total: number } | null
  /** Sessão de worker de uma task: título, modelo e resumo (resumoDoWorker.ts). Nula nas outras. */
  worker(s: Sessao): ApresentacaoDoWorker | null
  atual: string | null
  fixadas: ReadonlySet<string>
  /** Orquestradores com os workers recolhidos, pelo id da sessão. */
  recolhidos: ReadonlySet<string>
  aoEscolher(id: string): void
  aoFixar(id: string): void
  aoAlternarWorkers(id: string): void
}

/** O projeto de uma sessão raiz, para as linhas fora do grupo do próprio projeto (Fixadas). */
export type ProjetoDaLinha = { nome: string; logo: string | null }

type PropsDaLinha = { sessao: Sessao; nivel: 0 | 1; comWorkers: boolean; comSubagentes: boolean; linhas: LinhasDaLista; projeto?: ProjetoDaLinha }

function Linha({ sessao, nivel, comWorkers, comSubagentes, linhas, projeto }: PropsDaLinha) {
  const progresso = nivel === 0 ? linhas.progresso(sessao) : null
  const worker = linhas.worker(sessao)
  return (
    <>
      <LinhaDaSessao
        sessao={sessao}
        // Em textos soltos, não no objeto: a linha é memoizada e o objeto muda a cada retrato.
        tituloDoWorker={worker?.titulo}
        tituloInteiroDoWorker={worker?.tituloInteiro}
        detalheDoWorker={worker?.detalhe ?? undefined}
        // O modelo vai na etiqueta só quando o título é o papel: sem papel, o título já é "agente · modelo".
        modeloDoWorker={worker?.detalhe ? (worker.modelo ?? undefined) : undefined}
        // Sem a terceira linha quando o resumo só repetiria o título (nem o "Começando…").
        resumoDoWorker={worker ? (resumoNaLista(worker) ?? undefined) : undefined}
        projeto={projeto?.nome}
        logoDoProjeto={projeto?.logo ?? undefined}
        exibicao={linhas.exibicao(sessao)}
        rotulo={linhas.rotulo(sessao)}
        nivel={nivel}
        comWorkers={comWorkers}
        atual={linhas.atual === sessao.id}
        tempo={linhas.tempo(sessao)}
        travada={linhas.travada(sessao)}
        entregues={progresso?.entregues ?? 0}
        totalDeWorkers={progresso?.total ?? 0}
        fixada={linhas.fixadas.has(sessao.id)}
        aoEscolher={linhas.aoEscolher}
        aoFixar={linhas.aoFixar}
      />
      {comSubagentes && (
        <SubagentesDaSessao
          sessao={sessao.id}
          nome={worker?.titulo || sessao.titulo || sessao.agente}
          subagentes={sessao.subagentes}
          nivel={nivel}
          comWorkers={comWorkers}
          aoEscolher={linhas.aoEscolher}
        />
      )}
    </>
  )
}

function WorkersDoOrquestrador({ orq, workers, linhas }: { orq: Sessao; workers: Sessao[]; linhas: LinhasDaLista }) {
  const id = useId()
  const recolhivel = workers.length >= MINIMO_PARA_RECOLHER_WORKERS
  const aberto = !recolhivel || !linhas.recolhidos.has(orq.id)
  const resumo = recolhivel ? resumoDosWorkers(workers, linhas.exibicao) : null
  const nome = orq.titulo || 'orquestrador'
  return (
    <>
      {resumo && (
        <button
          type="button"
          className="alternar-workers"
          data-nav=""
          aria-expanded={aberto}
          aria-controls={id}
          aria-label={`Workers de ${nome}: ${resumo.texto}`}
          title={aberto ? 'Recolher os workers numa linha' : 'Mostrar os workers'}
          onClick={() => linhas.aoAlternarWorkers(orq.id)}
        >
          <ChevronRight className="grupo-seta" size={12} aria-hidden />
          {!aberto && <Lampada estado={resumo.estado} />}
          <span className="alternar-workers-texto">{aberto ? (workers.length === 1 ? '1 worker' : `${workers.length} workers`) : resumo.texto}</span>
        </button>
      )}
      <ul id={id} className="ramos" aria-label={`Workers de ${nome}`} hidden={!aberto}>
        {workers.map((w) => (
          <li key={w.id} className="ramo">
            <Linha sessao={w} nivel={1} comWorkers={false} comSubagentes linhas={linhas} />
          </li>
        ))}
      </ul>
    </>
  )
}

type PropsDaArvore = {
  nos: NoDaLista[]
  linhas: LinhasDaLista
  /** Falso em "Precisa de você", onde a sessão aparece de novo e os subagentes ficam no grupo dela. */
  comSubagentes?: boolean
  /** Só no grupo Fixadas: o projeto de cada raiz. Os workers aninhados não repetem. */
  projetoDaRaiz?(s: Sessao): ProjetoDaLinha
}

export function ArvoreDeSessoes({ nos, linhas, comSubagentes = true, projetoDaRaiz }: PropsDaArvore) {
  return (
    <ul className="arvore">
      {nos.map(({ sessao, workers, inativa }) => (
        <li key={sessao.id} className="no" data-inativa={inativa || undefined}>
          <Linha
            sessao={sessao}
            nivel={0}
            comWorkers={workers.length > 0}
            comSubagentes={comSubagentes}
            linhas={linhas}
            projeto={projetoDaRaiz?.(sessao)}
          />
          {workers.length > 0 && <WorkersDoOrquestrador orq={sessao} workers={workers} linhas={linhas} />}
        </li>
      ))}
    </ul>
  )
}
