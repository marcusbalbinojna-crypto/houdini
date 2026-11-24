// Regras puras da lista da conversa no painel (frente 5, Decisão 72): o que fica aberto, o que recolhe, que botões
// cada linha tem e quando a fila está parada. A situação de cada task já vem derivada pelo registro (`situacaoNaFila`).
import type { EstadoSessao, FilaDaTask, SituacaoNaFila, TaskCartao } from './protocolo'

/** O que o painel precisa de cada task: o cartão inteiro serve, e os testes montam só isto. */
export type TaskNaFila = Pick<TaskCartao, 'chave' | 'projetoId' | 'id' | 'conversa' | 'estado' | 'situacao' | 'fila' | 'criadaEm' | 'erro'>

/** Situações sempre visíveis no painel (M11). Concluídas e canceladas ficam na linha recolhida. */
export const SITUACOES_ABERTAS: readonly SituacaoNaFila[] = ['a-confirmar', 'pendente', 'em-andamento']

/** Fila parada (S3): pendentes, nenhuma em andamento e o orquestrador parado há mais que isto. */
export const PARADA_DA_FILA_MS = 120_000

/**
 * A situação do cartão. Sem o campo (retrato de formato antigo), vale a regra de antes da fila, a mesma que o
 * registro aplica à task sem `fila`: proposta é a confirmar, confirmada está em andamento (M13).
 */
export function situacaoDe(task: Pick<TaskCartao, 'estado' | 'situacao'>): SituacaoNaFila {
  if (task.situacao) return task.situacao
  return task.estado === 'proposta' ? 'a-confirmar' : task.estado === 'confirmada' ? 'em-andamento' : task.estado
}

/** A fila do cartão. Sem o campo, a ordem é a da criação e o resto fica vazio, como o registro normaliza (`filaDe`). */
export function filaDaTask(task: Pick<TaskCartao, 'fila' | 'criadaEm'>): FilaDaTask {
  return (
    task.fila ?? { ordem: Date.parse(task.criadaEm) || 0, origem: null, trecho: null, modo: null, motivo: null, iniciadaEm: null, rapida: false, cancelamento: null }
  )
}

/** Ordem da fila: a mesma do registro (`compararNaFila`): ordem, depois criação, depois id. */
export function compararNaFila(a: TaskNaFila, b: TaskNaFila): number {
  return filaDaTask(a).ordem - filaDaTask(b).ordem || a.criadaEm.localeCompare(b.criadaEm) || a.id.localeCompare(b.id)
}

/**
 * As tasks da conversa, separadas: abertas (a confirmar, pendente, em andamento) na ordem da fila; recolhidas
 * (concluídas e canceladas, inclusive as tasks rápidas) da mais nova para a mais velha.
 */
export function filaDaConversa<T extends TaskNaFila>(tasks: T[], projetoId: string, conversa: string): { abertas: T[]; recolhidas: T[] } {
  const daConversa = tasks.filter((t) => !t.erro && t.projetoId === projetoId && t.conversa === conversa)
  const abertas = daConversa.filter((t) => SITUACOES_ABERTAS.includes(situacaoDe(t))).sort(compararNaFila)
  // Recolhidas pela criação, não pela ordem da fila: uma pendente movida e depois cancelada não sai do lugar dela.
  const recolhidas = daConversa
    .filter((t) => !SITUACOES_ABERTAS.includes(situacaoDe(t)))
    .sort((a, b) => b.criadaEm.localeCompare(a.criadaEm) || compararNaFila(b, a))
  return { abertas, recolhidas }
}

export type AcoesDaLinha = { subir: boolean; descer: boolean; cancelar: boolean }

/**
 * Botões de uma linha aberta (M7, AT-F16, Q3): subir e descer só numa pendente com outra pendente do lado; cancelar
 * só pendente e a confirmar. Em andamento não tem nenhum: cancela-se pedindo ao orquestrador na conversa.
 */
export function acoesDaLinha(task: TaskNaFila, abertas: TaskNaFila[]): AcoesDaLinha {
  const situacao = situacaoDe(task)
  const cancelar = situacao === 'pendente' || situacao === 'a-confirmar'
  if (situacao !== 'pendente') return { subir: false, descer: false, cancelar }
  const pendentes = abertas.filter((t) => situacaoDe(t) === 'pendente')
  const posicao = pendentes.findIndex((t) => t.chave === task.chave)
  return { subir: posicao > 0, descer: posicao >= 0 && posicao < pendentes.length - 1, cancelar }
}

/**
 * "Fila parada" (S3): há pendente, nada em andamento e o orquestrador da conversa está parado (`done`) há mais de
 * dois minutos. Sem orquestrador aberto, não: o "Seguir a fila" não teria em quem digitar.
 */
export function filaParada(abertas: TaskNaFila[], orquestrador: { estado: EstadoSessao; desde: number } | null, agora: number): boolean {
  if (!abertas.some((t) => situacaoDe(t) === 'pendente')) return false
  if (abertas.some((t) => situacaoDe(t) === 'em-andamento')) return false
  return orquestrador?.estado === 'done' && agora - orquestrador.desde > PARADA_DA_FILA_MS
}

/**
 * A task cujo detalhe o painel mostra: a escolhida pelo Marcus, se ainda está na conversa; senão a primeira em
 * andamento, senão a primeira aberta, senão a mais recente das recolhidas.
 */
export function taskEscolhida<T extends TaskNaFila>(abertas: T[], recolhidas: T[], escolhida: string | null): T | undefined {
  return (
    [...abertas, ...recolhidas].find((t) => t.chave === escolhida) ??
    abertas.find((t) => situacaoDe(t) === 'em-andamento') ??
    abertas[0] ??
    recolhidas[0]
  )
}
