// Tudo o que o app escreve numa sessão. Texto e teclas só saem de uma ação do Marcus;
// a única exceção é o aviso fixo de decisão respondida, e só para sessão parada (Decisão 6).
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { pastaOrq, registrarConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { PedidoDoAgente, Projeto, Recibo, RespostaDePedido, Sessao, TeclaEspecial } from '@shared/protocolo'
import { TECLAS_ESPECIAIS } from '@shared/protocolo'
import type { Cli } from './cli'
import { lerTela } from './pedidos'

export const PASTA_DE_ANEXOS = join(tmpdir(), 'orquestrador-app', 'anexos')
export const LIMITE_DO_TEXTO = 20_000
export const LIMITE_DE_ANEXOS = 10
const LIMITE_DA_IMAGEM = 20 * 1024 * 1024
const IMAGENS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const SEQUENCIAS: Record<TeclaEspecial, string> = { enter: '\r', esc: '\x1b', cima: '\x1b[A', baixo: '\x1b[B', tab: '\t' }
const ESPERA_DO_MENU_MS = 700

const pausa = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class Recusa extends Error {}

type PodeEnviar = { ok: true; situacao: 'entregue' | 'na-fila' } | { ok: false; motivo: string }

/** A tabela da Decisão 6, para mensagem digitada pelo Marcus. */
export function podeEnviar(sessao: Pick<Sessao, 'estado' | 'terminal' | 'aceitaEscrita' | 'tipo'>): PodeEnviar {
  if (sessao.tipo === 'chat') return { ok: false, motivo: 'Sessões de chat do Orca ainda não recebem mensagem pelo app. Abra no Orca.' }
  if (!sessao.terminal) return { ok: false, motivo: 'A sessão não tem terminal aberto no Orca (workspace adormecido). Abra no Orca para continuar.' }
  if (!sessao.aceitaEscrita) return { ok: false, motivo: 'O terminal desta sessão não aceita escrita agora.' }
  if (sessao.estado === 'waiting' || sessao.estado === 'blocked') {
    return { ok: false, motivo: 'A sessão está parada num pedido. Responda pelo cartão do pedido.' }
  }
  return { ok: true, situacao: sessao.estado === 'working' ? 'na-fila' : 'entregue' }
}

export function textoComAnexos(texto: string, anexos: string[]): string {
  const corpo = texto.trim()
  return anexos.length ? [corpo, ...anexos].filter(Boolean).join('\n') : corpo
}

export function validarAnexos(anexos: unknown): string[] {
  if (!Array.isArray(anexos)) throw new Recusa('lista de anexos inválida')
  if (anexos.length > LIMITE_DE_ANEXOS) throw new Recusa(`no máximo ${LIMITE_DE_ANEXOS} anexos por mensagem`)
  return anexos.map((caminho) => {
    if (typeof caminho !== 'string' || !isAbsolute(caminho) || /[\r\n]/.test(caminho)) throw new Recusa('caminho de anexo inválido')
    if (!existsSync(caminho) || !statSync(caminho).isFile()) throw new Recusa(`anexo não encontrado: ${caminho}`)
    return caminho
  })
}

type ReciboDoCli = { send?: { accepted?: boolean; prompt?: { stages?: string[] } } }

/** Mensagem do Marcus: texto e anexos, com Enter. O recibo diz se o agente já começou o turno. */
export async function enviarMensagem(orca: Cli, sessao: Sessao, texto: string, anexos: string[]): Promise<Recibo> {
  if (typeof texto !== 'string' || texto.length > LIMITE_DO_TEXTO) throw new Recusa('mensagem vazia ou longa demais')
  const caminhos = validarAnexos(anexos)
  const final = textoComAnexos(texto, caminhos)
  if (!final) throw new Recusa('escreva a mensagem ou anexe um arquivo')
  const pode = podeEnviar(sessao)
  if (!pode.ok) return { situacao: 'nao-entregue', motivo: pode.motivo }
  const args = ['terminal', 'send', '--terminal', sessao.terminal as string, '--text', final, '--enter']
  if (pode.situacao === 'entregue') args.push('--wait-submit', '3')
  try {
    const { send } = await orca<ReciboDoCli>(args, 20_000)
    if (!send?.accepted) return { situacao: 'nao-entregue', motivo: 'o terminal recusou a mensagem' }
    const etapas = send.prompt?.stages ?? []
    return { situacao: etapas.includes('turn_started') ? 'entregue' : 'na-fila', motivo: null }
  } catch (erro) {
    return { situacao: 'nao-entregue', motivo: (erro as Error).message }
  }
}

/** O aviso automático: uma linha fixa, só para sessão parada. Lança se não puder entregar. */
export async function enviarAvisoFixo(orca: Cli, sessao: Sessao, texto: string): Promise<void> {
  if (sessao.estado !== 'done') throw new Recusa('o orquestrador não está parado; o aviso sai quando ele parar')
  if (!sessao.terminal || !sessao.aceitaEscrita) throw new Recusa('a sessão do orquestrador não tem terminal aberto no Orca')
  const { send } = await orca<ReciboDoCli>(['terminal', 'send', '--terminal', sessao.terminal, '--text', texto, '--enter'], 20_000)
  if (!send?.accepted) throw new Recusa('o terminal recusou o aviso')
}

export function sequenciaDaTecla(tecla: string): string {
  if (/^[1-9]$/.test(tecla)) return tecla
  if ((TECLAS_ESPECIAIS as readonly string[]).includes(tecla)) return SEQUENCIAS[tecla as TeclaEspecial]
  throw new Recusa(`tecla não permitida: ${tecla}`)
}

/**
 * Responde um pedido do agente (Decisão 5): confere que a tela ainda mostra o menu que o Marcus viu,
 * envia só o dígito e, se o mesmo menu continuar aberto, o Enter.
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
  if (assinatura && antes.menu?.assinatura !== assinatura) {
    return { ok: false, motivo: 'O pedido na tela mudou. Confira as opções de novo.', pedido: antes }
  }
  await orca(['terminal', 'send', '--terminal', sessao.terminal, '--text', sequencia])
  if (/^[1-9]$/.test(tecla) && antes.menu) {
    await pausa(esperaMs)
    const depois = await lerTela(orca, sessao.terminal)
    if (depois.menu?.assinatura === antes.menu.assinatura) {
      await orca(['terminal', 'send', '--terminal', sessao.terminal, '--text', '\r'])
    } else {
      return { ok: true, motivo: null, pedido: depois }
    }
  } else {
    await pausa(esperaMs)
  }
  return { ok: true, motivo: null, pedido: await lerTela(orca, sessao.terminal) }
}

export function gravarImagem(nome: string, tipo: string, bytes: Uint8Array, pasta = PASTA_DE_ANEXOS): string {
  const extensao = IMAGENS[tipo]
  if (!extensao) throw new Recusa(`tipo de imagem não aceito: ${tipo}`)
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > LIMITE_DA_IMAGEM) throw new Recusa('imagem vazia ou maior que 20 MB')
  mkdirSync(pasta, { recursive: true })
  const base = String(nome || 'imagem')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '-')
    .slice(0, 40)
  const arquivo = join(pasta, `${Date.now()}-${randomBytes(3).toString('hex')}-${base || 'imagem'}.${extensao}`)
  writeFileSync(arquivo, bytes)
  return arquivo
}

type LancamentoDoCli = { outcome?: { kind?: string; handle?: string; paneKey?: string } }

export type ConversaAberta = { conversa: string; terminal: string | null; painel: string | null }

export const pedidoDeAbertura = (conversa: string, projeto: Projeto): string =>
  `Use a skill orq. Conversa ${conversa}. Projeto em ${projeto.caminho.replace(/\\/g, '/')}. ` +
  `Leia o pedido do Marcus em .claude/orq/conversas/${conversa}.md e siga a skill.`

/** Abre o orquestrador no projeto. O pedido vai para um arquivo; no terminal entra só a linha fixa. */
export async function novaConversa(orca: Cli, projeto: Projeto, pedido: string): Promise<ConversaAberta> {
  const texto = String(pedido ?? '').trim()
  if (!texto) throw new Recusa('escreva o pedido antes de iniciar a conversa')
  if (texto.length > LIMITE_DO_TEXTO) throw new Recusa('pedido longo demais')
  const conversa = `C-${randomBytes(3).toString('hex')}`
  const pasta = join(pastaOrq(projeto.caminho), 'conversas')
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, `${conversa}.md`), `# Pedido do Marcus\n\n${texto}\n`, 'utf8')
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
