// Tudo o que o app escreve numa sessão. Texto e teclas só saem de uma ação do Marcus;
// a única exceção é o aviso fixo de decisão respondida, e só para sessão parada (Decisão 6).
import { randomBytes } from 'node:crypto'
import { registrarConversa } from '../../../../skill/orq/scripts/registro.mjs'
import type { PedidoDoAgente, Projeto, Recibo, RespostaDePedido, Sessao, TeclaEspecial } from '@shared/protocolo'
import { TECLAS_ESPECIAIS } from '@shared/protocolo'
import { menuAberto } from '@shared/menu'
import { podeEnviar } from '@shared/regras'
import { LIMITE_DO_TEXTO, gravarPedido, pedidoDeAbertura, textoComAnexos, validarAnexos, validarPedido } from '../pedido'
import { Recusa } from '../recusa'
import { type Cli, ErroDoOrca } from './cli'
import { lerTela } from './pedidos'

const SEQUENCIAS: Record<TeclaEspecial, string> = { enter: '\r', esc: '\x1b', cima: '\x1b[A', baixo: '\x1b[B', tab: '\t' }
const ESPERA_DO_MENU_MS = 700

const pausa = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export { podeEnviar }

type ReciboDoCli = { send?: { accepted?: boolean; prompt?: { stages?: string[] } } }

/**
 * Argumentos do `terminal send`. O texto vai sempre como `--text=<valor>`: separado, um texto que começa com
 * "--" (uma mensagem "--help", por exemplo) é lido pelo CLI como opção e não chega à sessão (testado em 23/11/2026).
 */
export const argsDeEnvio = (terminal: string, texto: string, ...extras: string[]): string[] => [
  'terminal',
  'send',
  '--terminal',
  terminal,
  `--text=${texto}`,
  ...extras
]

/**
 * Confere a tela antes de um envio com Enter: o estado da lista do Orca atrasa, e um Enter que cai num menu
 * ou pedido de permissão aberto confirma a opção destacada. Devolve o motivo para não enviar, ou null.
 */
async function telaImpedeEnter(orca: Cli, terminal: string): Promise<string | null> {
  try {
    const tela = await lerTela(orca, terminal)
    if (!tela.assinatura) return 'Não foi possível conferir a tela do terminal antes de enviar. Tente de novo em instantes.'
    if (menuAberto(tela.linhas)) return 'A sessão acabou de abrir um pedido no terminal. Responda pelo cartão do pedido.'
    return null
  } catch (erro) {
    return `Não foi possível conferir a tela do terminal antes de enviar: ${(erro as Error).message}`
  }
}

/** Mensagem do Marcus: texto e anexos, com Enter. O recibo diz se o agente já começou o turno. */
export async function enviarMensagem(orca: Cli, sessao: Sessao, texto: string, anexos: string[]): Promise<Recibo> {
  if (typeof texto !== 'string' || texto.length > LIMITE_DO_TEXTO) throw new Recusa('mensagem vazia ou longa demais')
  const caminhos = validarAnexos(anexos)
  const final = textoComAnexos(texto, caminhos)
  if (!final) throw new Recusa('escreva a mensagem ou anexe um arquivo')
  const pode = podeEnviar(sessao)
  if (!pode.ok) return { situacao: 'nao-entregue', motivo: pode.motivo }
  const terminal = sessao.terminal as string
  const impedimento = await telaImpedeEnter(orca, terminal)
  if (impedimento) return { situacao: 'nao-entregue', motivo: impedimento }
  const args = argsDeEnvio(terminal, final, '--enter')
  if (pode.situacao === 'entregue') args.push('--wait-submit', '3')
  try {
    const { send } = await orca<ReciboDoCli>(args, 20_000)
    if (!send?.accepted) return { situacao: 'nao-entregue', motivo: 'o terminal recusou a mensagem' }
    const etapas = send.prompt?.stages ?? []
    return { situacao: etapas.includes('turn_started') ? 'entregue' : 'na-fila', motivo: null }
  } catch (erro) {
    const incerto = erro instanceof ErroDoOrca && erro.codigo === 'tempo-esgotado'
    return {
      situacao: 'nao-entregue',
      motivo: incerto
        ? 'O Orca não confirmou a entrega a tempo. Confira a conversa antes de enviar de novo: a mensagem pode ter chegado.'
        : (erro as Error).message
    }
  }
}

/** O aviso automático: uma linha fixa, só para sessão parada e sem pedido na tela. Lança se não puder entregar. */
export async function enviarAvisoFixo(orca: Cli, sessao: Sessao, texto: string): Promise<void> {
  if (sessao.estado !== 'done') throw new Recusa('o orquestrador não está parado; o aviso sai quando ele parar')
  if (!sessao.terminal || !sessao.aceitaEscrita) throw new Recusa('a sessão do orquestrador não tem terminal aberto no Orca')
  const impedimento = await telaImpedeEnter(orca, sessao.terminal)
  if (impedimento) throw new Recusa(impedimento)
  const { send } = await orca<ReciboDoCli>(argsDeEnvio(sessao.terminal, texto, '--enter'), 20_000)
  if (!send?.accepted) throw new Recusa('o terminal recusou o aviso')
}

export function sequenciaDaTecla(tecla: string): string {
  if (/^[1-9]$/.test(tecla)) return tecla
  if ((TECLAS_ESPECIAIS as readonly string[]).includes(tecla)) return SEQUENCIAS[tecla as TeclaEspecial]
  throw new Recusa(`tecla não permitida: ${tecla}`)
}

async function enviarTecla(orca: Cli, terminal: string, sequencia: string): Promise<boolean> {
  const { send } = await orca<ReciboDoCli>(argsDeEnvio(terminal, sequencia))
  return send?.accepted === true
}

/**
 * Responde um pedido do agente (Decisão 5). Toda tecla exige a assinatura da tela que o Marcus viu, e só sai
 * se a tela atual for a mesma: um pedido novo que abriu depois não recebe a resposta do anterior. Para um menu
 * reconhecido, envia só o dígito e, se o mesmo menu continuar aberto na tela desenhada, o Enter.
 */
export async function responderPedido(
  orca: Cli,
  sessao: Sessao,
  tecla: string,
  assinatura: string | null,
  esperaMs = ESPERA_DO_MENU_MS
): Promise<RespostaDePedido> {
  const sequencia = sequenciaDaTecla(tecla)
  if (sessao.estado !== 'waiting' && sessao.estado !== 'blocked') {
    return { ok: false, motivo: 'A sessão não está mais esperando um pedido.', pedido: null }
  }
  if (!sessao.terminal) return { ok: false, motivo: 'A sessão não tem terminal aberto no Orca.', pedido: null }
  const antes: PedidoDoAgente = await lerTela(orca, sessao.terminal)
  if (!antes.assinatura) return { ok: false, motivo: antes.aviso ?? 'A tela não pôde ser lida.', pedido: antes }
  if (!assinatura || antes.assinatura !== assinatura) {
    return { ok: false, motivo: 'A tela do terminal mudou desde que você a viu. Confira o pedido de novo.', pedido: antes }
  }
  if (!(await enviarTecla(orca, sessao.terminal, sequencia))) {
    return { ok: false, motivo: 'O terminal recusou a tecla.', pedido: antes }
  }
  await pausa(esperaMs)
  const depois = await lerTela(orca, sessao.terminal)
  if (/^[1-9]$/.test(tecla) && antes.menu && depois.assinatura && depois.menu?.assinatura === antes.menu.assinatura) {
    if (!(await enviarTecla(orca, sessao.terminal, '\r'))) return { ok: false, motivo: 'O terminal recusou o Enter.', pedido: depois }
    await pausa(esperaMs)
    return { ok: true, motivo: null, pedido: await lerTela(orca, sessao.terminal) }
  }
  return { ok: true, motivo: null, pedido: depois }
}

type LancamentoDoCli = { outcome?: { kind?: string; handle?: string; paneKey?: string } }

export type ConversaAberta = { conversa: string; terminal: string | null; painel: string | null }

/** Abre o orquestrador no projeto. O pedido vai para um arquivo; no terminal entra só a linha fixa. */
export async function novaConversa(orca: Cli, projeto: Projeto, pedido: string, anexos: string[] = []): Promise<ConversaAberta> {
  const validado = validarPedido(pedido, anexos)
  const conversa = `C-${randomBytes(3).toString('hex')}`
  gravarPedido(projeto.caminho, conversa, validado)
  registrarConversa(projeto.caminho, conversa, { agente: 'claude', origem: 'app', sessionId: null })
  const { outcome } = await orca<LancamentoDoCli>(
    ['agent', 'launch', '--agent', 'claude', '--worktree', `path:${projeto.caminho}`, '--surface', 'terminal', '--prompt', pedidoDeAbertura(conversa, projeto)],
    60_000
  )
  const terminal = outcome?.handle ?? null
  const painel = outcome?.paneKey ?? null
  registrarConversa(projeto.caminho, conversa, { terminalId: terminal, paneKey: painel })
  return { conversa, terminal, painel }
}
