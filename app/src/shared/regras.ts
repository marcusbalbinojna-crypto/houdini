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

/**
 * A mesma tabela para a sessão do app no chat: o texto vai ao terminal dela, digitado como o Marcus faria. Pedido de
 * permissão ou pergunta do Claude Code só se responde no terminal; o chat não digita por cima. O motor confere de
 * novo na hora, pela tela (terminal ainda abrindo, rascunho no campo, menu aberto).
 */
export function podeEnviarNoApp(sessao: Pick<Sessao, 'estado' | 'encerrada' | 'agente' | 'retomada'>): PodeEnviar {
  if (sessao.retomada?.tipo === 'trazendo') return { ok: false, motivo: 'O app está trazendo esta sessão de volta do segundo plano. Espere ela voltar para enviar.' }
  if (sessao.retomada?.tipo === 'em-outro-servico') return { ok: false, motivo: 'A sessão segue viva num serviço de terminais de outra versão: o app não escreve nela.' }
  if (sessao.encerrada) return { ok: false, motivo: 'A sessão está encerrada, sem terminal vivo. Use "Retomar" para continuar a conversa.' }
  if (sessao.agente !== 'claude') return { ok: false, motivo: 'O chat só envia para sessões do Claude Code. Use o terminal.' }
  if (sessao.estado === 'waiting' || sessao.estado === 'blocked') {
    return { ok: false, motivo: 'O Claude está esperando você no terminal (permissão ou pergunta). Responda por lá.' }
  }
  return { ok: true, situacao: sessao.estado === 'working' ? 'na-fila' : 'entregue' }
}

/**
 * O texto do chat como chega ao campo do Claude Code. Com quebra de linha ou tab, vai como colagem (bracketed paste):
 * digitado solto, a quebra enviaria a mensagem pela metade e o tab abriria o autocompletar. Teclas de controle que o
 * Marcus não teria como digitar no campo saem.
 */
export function textoParaOTerminal(texto: string): string {
  const limpo = texto
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .trim()
  return /[\n\t]/.test(limpo) ? `\x1b[200~${limpo}\x1b[201~` : limpo
}
