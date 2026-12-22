// O que o Marcus manda para uma sessão: texto e anexos de uma mensagem, e o pedido que abre uma conversa nova.
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { pastaOrq } from '../../../skill/orq/scripts/registro.mjs'
import type { Projeto } from '@shared/protocolo'
import { type Gasto, fraseDoGasto } from '@shared/gasto'
import { FRASE_DO_MODO_OPENCODE, FRASE_DO_ORQUESTRADOR_NO_OPENCODE } from '@shared/modoOpencode'
import { Recusa } from './recusa'

export const PASTA_DE_ANEXOS = join(tmpdir(), 'orquestrador-app', 'anexos')
export const LIMITE_DO_TEXTO = 20_000
export const LIMITE_DE_ANEXOS = 10
const LIMITE_DA_IMAGEM = 20 * 1024 * 1024
const IMAGENS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }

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
 * Grava `.claude/orq/conversas/<conversa>.md`. Os anexos são copiados para `conversas/<conversa>/anexos/` (o `%TEMP%`
 * pode ser limpo antes de uma retomada, e o Read dentro do projeto não pede permissão) e listados no fim do pedido, um
 * caminho absoluto por linha. Se uma cópia falha, nada fica gravado.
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
