// Os nós de um grupo: cada orquestrador com os workers dele numa sublista ligada por um trilho, e as sessões soltas.
import type { Sessao } from '@shared/protocolo'
import type { Exibicao, NoDaLista } from '../../util'
import { LinhaDaSessao } from './LinhaDaSessao'

export type LinhasDaLista = {
  exibicao(s: Sessao): Exibicao
  tempo(s: Sessao): string
  atual: string | null
  aoEscolher(id: string): void
}

export function ArvoreDeSessoes({ nos, linhas }: { nos: NoDaLista[]; linhas: LinhasDaLista }) {
  const { exibicao, tempo, atual, aoEscolher } = linhas
  return (
    <ul className="arvore">
      {nos.map(({ sessao, workers }) => (
        <li key={sessao.id} className="no">
          <LinhaDaSessao
            sessao={sessao}
            exibicao={exibicao(sessao)}
            nivel={0}
            comWorkers={workers.length > 0}
            atual={atual === sessao.id}
            tempo={tempo(sessao)}
            aoEscolher={aoEscolher}
          />
          {workers.length > 0 && (
            <ul className="ramos" aria-label={`Workers de ${sessao.titulo || 'orquestrador'}`}>
              {workers.map((w) => (
                <li key={w.id} className="ramo">
                  <LinhaDaSessao sessao={w} exibicao={exibicao(w)} nivel={1} comWorkers={false} atual={atual === w.id} tempo={tempo(w)} aoEscolher={aoEscolher} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}
