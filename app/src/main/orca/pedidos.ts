// A tela de quem parou num pedido do agente: as linhas que o terminal mostra e, se reconhecido, o menu.
import { assinaturaDaTela, lerMenu } from '@shared/menu'
import type { PedidoDoAgente } from '@shared/protocolo'
import type { Cli } from './cli'

type LeituraDaTela = { terminal?: { tail?: string[]; source?: string } }

export const TELA_INDISPONIVEL = 'O Orca não conseguiu desenhar a tela deste terminal; responda pelo Orca.'

/** `desenhada`: o Orca devolveu a tela como aparece (`source: screen`), e não a saída acumulada. */
export function paraPedido(linhas: string[], agora: number, desenhada = true): PedidoDoAgente {
  const limpas = [...linhas]
  while (limpas.length && !limpas[limpas.length - 1].trim()) limpas.pop()
  const visiveis = limpas.slice(-30)
  if (!desenhada) return { linhas: visiveis, menu: null, assinatura: null, aviso: TELA_INDISPONIVEL, lidoEm: agora }
  const menu = lerMenu(limpas)
  return { linhas: visiveis, menu, assinatura: menu ? menu.assinatura : assinaturaDaTela(visiveis), aviso: null, lidoEm: agora }
}

export async function lerTela(orca: Cli, terminal: string, agora: () => number = Date.now): Promise<PedidoDoAgente> {
  const { terminal: tela } = await orca<LeituraDaTela>(['terminal', 'read', '--terminal', terminal, '--screen'])
  // Sem o campo `source`, o Orca é anterior a ele e devolve a tela; "screen-unavailable" é saída acumulada.
  const desenhada = tela?.source === undefined || tela.source === 'screen'
  return paraPedido(Array.isArray(tela?.tail) ? tela.tail.map(String) : [], agora(), desenhada)
}

export const pedidoIlegivel = (motivo: string, agora: number): PedidoDoAgente => ({
  linhas: [],
  menu: null,
  assinatura: null,
  aviso: `Não foi possível ler a tela: ${motivo}`,
  lidoEm: agora
})
