// Os canais da tela Tarefas (T1). Sem Electron aqui: o `index.ts` passa o registro com o tratamento de erro do
// `ipc.ts`, e os testes passam um registro falso. A tela manda só o id e os campos; quem valida é o processo principal.
import type { Resultado } from '@shared/protocolo'
import type { SalvamentoDaTarefa } from '@shared/tarefas'
import { RecusaDaTarefa } from './armazem'
import type { Tarefas } from './servico'

export type Registrar = (canal: string, fn: (...args: never[]) => unknown) => void

const ID_DA_PROGRAMADA = /^P-[0-9a-f]{6}$/

function idValido(valor: unknown): string {
  if (typeof valor !== 'string' || !ID_DA_PROGRAMADA.test(valor)) throw new RecusaDaTarefa('Tarefa inválida')
  return valor
}

export const CANAIS_DAS_TAREFAS = ['tarefas.salvar', 'tarefas.pausar', 'tarefas.rodarAgora', 'tarefas.reconfirmar', 'tarefas.apagar', 'tarefas.verAviso'] as const

export function registrarPonteDasTarefas(registrar: Registrar, t: Tarefas): void {
  registrar('tarefas.salvar', (pedido: { id?: unknown; dados?: unknown }): SalvamentoDaTarefa => {
    const id = pedido?.id === null || pedido?.id === undefined ? null : idValido(pedido.id)
    return t.salvar(id, pedido?.dados)
  })
  registrar('tarefas.pausar', (pedido: { id?: unknown; ativa?: unknown }): Resultado => {
    if (typeof pedido?.ativa !== 'boolean') throw new RecusaDaTarefa('pedido inválido')
    return t.pausar(idValido(pedido.id), pedido.ativa)
  })
  registrar('tarefas.rodarAgora', (pedido: { id?: unknown }): Resultado => t.rodarAgora(idValido(pedido?.id)))
  registrar('tarefas.reconfirmar', (pedido: { id?: unknown }): Resultado => t.reconfirmar(idValido(pedido?.id)))
  registrar('tarefas.apagar', (pedido: { id?: unknown }): Resultado => t.apagar(idValido(pedido?.id)))
  registrar('tarefas.verAviso', (): void => t.verAviso())
}
