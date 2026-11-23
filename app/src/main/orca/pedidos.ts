// A tela de quem parou num pedido do agente: as linhas que o terminal mostra e, se reconhecido, o menu.
import { lerMenu } from '@shared/menu'
import type { PedidoDoAgente } from '@shared/protocolo'
import type { Cli } from './cli'

type LeituraDaTela = { terminal?: { tail?: string[]; source?: string } }

export function paraPedido(linhas: string[], agora: number): PedidoDoAgente {
  const limpas = [...linhas]
  while (limpas.length && !limpas[limpas.length - 1].trim()) limpas.pop()
  return { linhas: limpas.slice(-30), menu: lerMenu(limpas), lidoEm: agora }
}

export async function lerTela(orca: Cli, terminal: string, agora: () => number = Date.now): Promise<PedidoDoAgente> {
  const { terminal: tela } = await orca<LeituraDaTela>(['terminal', 'read', '--terminal', terminal, '--screen'])
  return paraPedido(Array.isArray(tela?.tail) ? tela.tail.map(String) : [], agora())
}
