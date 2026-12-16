// Os subagentes de uma sessão do app, embaixo da linha dela (frente 4 na lista de Conversas): uma linha fina que
// recolhe todos ("5 subagentes, 4 trabalhando") e, aberta, uma linha por subagente na linguagem enxuta da linha da
// sessão: a lâmpada (estado pela cor, com a do Fluxo), a descrição e, no lugar do tempo, o tipo (Explore,
// general-purpose). O estado escrito ("trabalhando", "terminou", "interrompido", os rótulos do Fluxo) fica na dica e
// no leitor de tela. Os que trabalham aparecem todos; dos terminados, os mais recentes, apagados, e o resto num
// "+N terminados". Clicar num deles abre a sessão que o disparou, como no Fluxo. Aberta enquanto algum trabalha;
// quando todos terminam, recolhe sozinha, salvo se o Marcus abriu ou recolheu à mão.
import { ChevronRight } from 'lucide-react'
import { memo, useId, useMemo, useState } from 'react'
import { APARENCIA_DO_SUBAGENTE, type SubagenteDaSessao, subagentesNaLista } from '@shared/subagentes'
import { iguais } from '../../iguais'
import { Lampada } from '../basicos'

type Props = {
  sessao: string
  /** Nome da sessão, para o leitor de tela ("Subagentes de ..."). */
  nome: string
  subagentes: SubagenteDaSessao[] | undefined
  /** 0: embaixo de uma raiz do grupo; 1: embaixo de um worker. */
  nivel: 0 | 1
  /** A sessão (orquestrador) tem workers logo abaixo: o trilho dela passa por aqui até eles. */
  comWorkers: boolean
  aoEscolher(id: string): void
}

// Memo pelo conteúdo (iguais): a lista de subagentes chega nova a cada retrato, e por referência o memo nunca segurava.
export const SubagentesDaSessao = memo(function SubagentesDaSessao({ sessao, nome, subagentes, nivel, comWorkers, aoEscolher }: Props) {
  const id = useId()
  const [escolha, setEscolha] = useState<boolean | null>(null)
  const montado = useMemo(() => subagentesNaLista(subagentes), [subagentes])
  if (!montado) return null
  const aberto = escolha ?? montado.trabalhando > 0
  const lampada = montado.trabalhando ? 'trabalhando' : APARENCIA_DO_SUBAGENTE[montado.linhas[0]?.estado ?? 'terminou'].lampada
  const dicaDosTerminados = montado.maisTerminados
    .slice(0, 20)
    .map((l) => `${l.titulo}: ${l.descricao ?? 'sem descrição'}`)
    .join('\n')
  return (
    <div className="subagentes" data-nivel={nivel} data-com-workers={comWorkers || undefined}>
      <button
        type="button"
        className="alternar-subagentes"
        data-nav=""
        aria-expanded={aberto}
        aria-controls={id}
        aria-label={`Subagentes de ${nome}: ${montado.resumo}`}
        title={aberto ? 'Recolher os subagentes' : 'Mostrar os subagentes'}
        onClick={() => setEscolha(!aberto)}
      >
        <ChevronRight className="grupo-seta" size={12} aria-hidden />
        {!aberto && <Lampada estado={lampada} />}
        <span className="alternar-workers-texto">{montado.resumo}</span>
      </button>
      <ul id={id} className="subagentes-lista" aria-label={`Subagentes de ${nome}`} hidden={!aberto}>
        {montado.linhas.map((l) => {
          const { lampada: estado, rotulo } = APARENCIA_DO_SUBAGENTE[l.estado]
          const descricao = l.descricao ?? 'sem descrição'
          return (
            <li key={l.id}>
              <button
                type="button"
                className="subagente"
                data-nav=""
                data-estado={l.estado}
                title={[descricao, `${l.titulo} · ${rotulo}`].join('\n')}
                aria-label={`Subagente ${l.titulo}: ${descricao}, ${rotulo}. Abre a conversa`}
                onClick={() => aoEscolher(sessao)}
              >
                <Lampada estado={estado} />
                <span className="subagente-descricao">{descricao}</span>
                <span className="subagente-tipo">{l.titulo}</span>
              </button>
            </li>
          )
        })}
        {montado.maisTerminados.length > 0 && (
          <li className="subagentes-mais" title={dicaDosTerminados}>
            +{montado.maisTerminados.length} {montado.maisTerminados.length === 1 ? 'terminado' : 'terminados'}
          </li>
        )}
      </ul>
    </div>
  )
}, iguais)
