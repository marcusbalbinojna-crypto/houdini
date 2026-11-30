// Tudo o que o app escreve numa sessão. Texto e teclas só saem de uma ação do Marcus;
// a única exceção é o aviso fixo de decisão respondida, e só para sessão parada (Decisão 6).
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { pastaOrq, registrarConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { PedidoDoAgente, Projeto, Recibo, RespostaDePedido, Sessao, TeclaEspecial } from '@shared/protocolo'
import { TECLAS_ESPECIAIS } from '@shared/protocolo'
import { type Gasto, fraseDoGasto } from '@shared/gasto'
import { FRASE_DO_MODO_OPENCODE, FRASE_DO_ORQUESTRADOR_NO_OPENCODE } from '@shared/modoOpencode'
import { menuAberto } from '@shared/menu'
import { podeEnviar } from '@shared/regras'
import { type Cli, ErroDoOrca } from './cli'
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

export { podeEnviar }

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

const barras = (p: string): string => p.replace(/\\/g, '/')

/**
 * A linha que abre o orquestrador. "Projeto em" é sempre a pasta principal (o registro `.claude/orq` mora lá). Com
 * branch própria, o orquestrador roda na worktree da conversa: a linha diz a branch, a worktree e a branch base, e o
 * caminho do pedido vai completo, porque a pasta dele não é a do projeto.
 */
export function pedidoDeAbertura(
  conversa: string,
  projeto: Projeto,
  naBranch?: { branch: string; worktree: string; branchBase: string } | null,
  gasto?: Gasto | null,
  opencode = false,
  orquestradorNoOpencode = false
): string {
  const raiz = barras(projeto.caminho)
  // Com modo de gasto, a frase vem logo antes de "Leia o pedido" (Decisão 77); sem, a linha é a de sempre. O Modo
  // OpenCode vem logo depois dela, também antes de "Leia o pedido", e por último a do orquestrador no OpenCode (ensaio).
  const modo = `${gasto ? `${fraseDoGasto(gasto)} ` : ''}${opencode ? `${FRASE_DO_MODO_OPENCODE} ` : ''}${orquestradorNoOpencode ? `${FRASE_DO_ORQUESTRADOR_NO_OPENCODE} ` : ''}`
  if (!naBranch) return `Use a skill orq. Conversa ${conversa}. Projeto em ${raiz}. ${modo}Leia o pedido do Marcus em .claude/orq/conversas/${conversa}.md e siga a skill.`
  return (
    `Use a skill orq. Conversa ${conversa}. Projeto em ${raiz}. ` +
    `Você roda na worktree ${barras(naBranch.worktree)}, na branch ${naBranch.branch}, criada a partir da branch base ${naBranch.branchBase}. ` +
    `${modo}Leia o pedido do Marcus em ${raiz}/.claude/orq/conversas/${conversa}.md e siga a skill.`
  )
}

export type PedidoValidado = { texto: string; anexos: string[] }

/**
 * Confere o pedido de uma conversa nova antes de gravar qualquer coisa: anexos válidos e texto, que só pode faltar
 * quando há anexo (um print sozinho já é pedido).
 */
export function validarPedido(pedido: unknown, anexos: unknown = []): PedidoValidado {
  const texto = String(pedido ?? '').trim()
  if (texto.length > LIMITE_DO_TEXTO) throw new Recusa('pedido longo demais')
  const caminhos = validarAnexos(anexos)
  if (!texto && !caminhos.length) throw new Recusa('escreva o pedido ou anexe um arquivo antes de iniciar a conversa')
  return { texto, anexos: caminhos }
}

/** Seção que fecha o `.md` do pedido quando há anexos; `pedidoDaConversa` (titulos.ts) corta a partir dela. */
export const SECAO_DE_ANEXOS = '## Anexos'

/**
 * Grava `.claude/orq/conversas/<conversa>.md`, nos dois caminhos (terminais do app e Orca). Os anexos são copiados
 * para `conversas/<conversa>/anexos/` (o `%TEMP%` pode ser limpo antes de uma retomada, e o Read dentro do projeto
 * não pede permissão) e listados no fim do pedido, um caminho absoluto por linha. Se uma cópia falha, nada fica gravado.
 */
export function gravarPedido(pastaDoProjeto: string, conversa: string, { texto, anexos }: PedidoValidado): string {
  const pasta = join(pastaOrq(pastaDoProjeto), 'conversas')
  mkdirSync(pasta, { recursive: true })
  const copias: string[] = []
  if (anexos.length) {
    const destino = join(pasta, conversa, 'anexos')
    try {
      mkdirSync(destino, { recursive: true })
      anexos.forEach((origem, i) => {
        const copia = join(destino, `${i + 1}-${basename(origem)}`)
        copyFileSync(origem, copia)
        copias.push(barras(copia))
      })
    } catch (erro) {
      rmSync(join(pasta, conversa), { recursive: true, force: true })
      throw new Recusa(`não consegui copiar o anexo: ${(erro as Error).message}`)
    }
  }
  const secao = copias.length ? `\n${SECAO_DE_ANEXOS}\n\n${copias.map((c) => `- ${c}`).join('\n')}\n` : ''
  const arquivo = join(pasta, `${conversa}.md`)
  writeFileSync(arquivo, `# Pedido do Marcus\n\n${texto ? `${texto}\n${secao}` : secao.trimStart()}`, 'utf8')
  return arquivo
}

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
