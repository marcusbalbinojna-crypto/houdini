// Regras de envio que motor e telas compartilham: a tela desativa o campo pelo mesmo motivo que o motor recusa.
import type { Sessao } from './protocolo'

export type PodeEnviar = { ok: true; situacao: 'entregue' | 'na-fila' } | { ok: false; motivo: string }

/** A tabela da Decisão 6, para mensagem digitada pelo Marcus. */
export function podeEnviar(sessao: Pick<Sessao, 'estado' | 'terminal' | 'aceitaEscrita' | 'tipo'> & { fechada?: boolean }): PodeEnviar {
  if (sessao.fechada) return { ok: false, motivo: 'A sessão foi fechada no Orca. A conversa continua legível aqui; para continuar, retome-a no Orca.' }
  if (sessao.tipo === 'chat') return { ok: false, motivo: 'Sessões de chat do Orca ainda não recebem mensagem pelo app. Abra no Orca.' }
  if (!sessao.terminal) return { ok: false, motivo: 'A sessão não tem terminal aberto no Orca (workspace adormecido). Abra no Orca para continuar.' }
  if (!sessao.aceitaEscrita) return { ok: false, motivo: 'O terminal desta sessão não aceita escrita agora.' }
  if (sessao.estado === 'waiting' || sessao.estado === 'blocked') {
    return { ok: false, motivo: 'A sessão está parada num pedido. Responda pelo cartão do pedido.' }
  }
  return { ok: true, situacao: sessao.estado === 'working' ? 'na-fila' : 'entregue' }
}
