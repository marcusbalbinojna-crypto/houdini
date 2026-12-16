// O histórico do painel da task (S2 d do mapa dos travamentos). Os eventos não vêm mais no estado: eram 3,7 MB dos
// 5,7 MB de cada envio, e só o painel os mostra. O painel pede os da task à vista quando abre (`eventosDaTask`) e pede
// de novo quando a versão do `historico` do cartão muda. Resposta de um pedido que ficou para trás é descartada.
import { useEffect, useMemo, useState } from 'react'
import type { EventoTask, HistoricoDaTask, TaskCartao } from '@shared/protocolo'

type TaskDoHistorico = Pick<TaskCartao, 'projetoId' | 'id' | 'historico'>

/** O que chegou da última busca: de qual task e de qual versão. */
export type HistoricoLido = { chave: string; versao: string; eventos: EventoTask[] }

const chaveDe = (task: TaskDoHistorico): string => `${task.projetoId}/${task.id}`

/**
 * Uma busca por task e versão. `seguir` é chamado com a task à vista: só pede quando a task ou a versão mudou, e só
 * entrega a resposta do pedido mais recente. Erro entrega nulo (o painel mostra a lista vazia).
 */
export function criarBuscaDoHistorico(
  buscar: (projetoId: string, task: string) => Promise<HistoricoDaTask | null>,
  aoChegar: (lido: HistoricoLido | null) => void
) {
  let pedido = 0
  let alvo: { chave: string; versao: string } | null = null
  return {
    seguir(task: TaskDoHistorico): void {
      const chave = chaveDe(task)
      if (alvo?.chave === chave && alvo.versao === task.historico.versao) return
      alvo = { chave, versao: task.historico.versao }
      const vez = ++pedido
      buscar(task.projetoId, task.id).then(
        (h) => {
          if (vez === pedido) aoChegar(h ? { chave, versao: h.versao, eventos: h.eventos } : null)
        },
        () => {
          if (vez === pedido) aoChegar(null)
        }
      )
    }
  }
}

/**
 * Os eventos que o painel mostra da task: os lidos desta task (enquanto a versão nova não chega, ficam os da anterior,
 * sem piscar). Outra task, ou nada lido ainda: lista vazia.
 */
export function eventosParaOPainel(lido: HistoricoLido | null, task: TaskDoHistorico): EventoTask[] {
  return lido && lido.chave === chaveDe(task) ? lido.eventos : []
}

export function useHistoricoDaTask(task: TaskDoHistorico): EventoTask[] {
  const [lido, setLido] = useState<HistoricoLido | null>(null)
  const busca = useMemo(() => criarBuscaDoHistorico((projetoId, id) => window.orq.eventosDaTask(projetoId, id), setLido), [])
  const { projetoId, id } = task
  const { quantos, versao } = task.historico
  useEffect(() => {
    busca.seguir({ projetoId, id, historico: { quantos, versao } })
  }, [busca, projetoId, id, quantos, versao])
  return eventosParaOPainel(lido, task)
}
