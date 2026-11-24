// A coluna do quadro de cada task, vista pelo que precisa da atenção do Marcus primeiro. Portado do plugin.
import type { Andamento, DecisaoCartao, EstadoDoWorker, EstadoSessao, SituacaoNaFila, TaskCartao } from './protocolo'

export const COLUNAS: { andamento: Andamento; titulo: string }[] = [
  { andamento: 'a-confirmar', titulo: 'A confirmar' },
  { andamento: 'esperando', titulo: 'Esperando você' },
  { andamento: 'em-andamento', titulo: 'Em andamento' },
  // Pendente na fila da conversa (frente 5): aceita, esperando a vez. Antes ela cairia em "Parada".
  { andamento: 'na-fila', titulo: 'Na fila' },
  { andamento: 'parada', titulo: 'Parada' },
  { andamento: 'concluida', titulo: 'Concluída' }
]

export const precisaDoMarcus = (estado: EstadoSessao | EstadoDoWorker | null | undefined): boolean =>
  estado === 'blocked' || estado === 'waiting'

export type BaseDoAndamento = {
  estado: TaskCartao['estado']
  /** Situação na fila; ausente vale como antes da fila (a task confirmada está em andamento). */
  situacao?: SituacaoNaFila
  decisoes: Pick<DecisaoCartao, 'resposta' | 'avisadaEm' | 'erro'>[]
  /** Avisos guardados para o orquestrador e ainda não entregues (worker parou, interrompido, estratégia). */
  avisosPendentes?: unknown[]
  orquestradorEstado: EstadoSessao | null
  workers: { estado: EstadoDoWorker }[]
}

export function andamentoDe(task: BaseDoAndamento): Andamento {
  if (task.estado === 'concluida' || task.estado === 'cancelada') return 'concluida'
  if (task.estado === 'proposta') return 'a-confirmar'
  const validas = task.decisoes.filter((d) => !d.erro)
  const pendente = validas.some((d) => !d.resposta)
  // Pendente na fila: o orquestrador e os workers da conversa cuidam de outra task; o estado deles não é desta.
  if (task.situacao === 'pendente') return pendente ? 'esperando' : 'na-fila'
  // Aviso na fila de um orquestrador que está trabalhando sai sozinho quando ele parar: não depende do Marcus. Com o
  // orquestrador fora (encerrado, em segundo plano) ou num pedido, a resposta de decisão e os avisos guardados esperam.
  const avisoPreso =
    task.orquestradorEstado !== 'working' && (validas.some((d) => d.resposta && !d.avisadaEm) || (task.avisosPendentes?.length ?? 0) > 0)
  if (pendente || avisoPreso || precisaDoMarcus(task.orquestradorEstado) || task.workers.some((w) => precisaDoMarcus(w.estado))) {
    return 'esperando'
  }
  if (task.orquestradorEstado === 'working' || task.workers.some((w) => w.estado === 'working')) return 'em-andamento'
  return 'parada'
}
