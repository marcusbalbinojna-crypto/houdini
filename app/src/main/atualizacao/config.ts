// De onde vem a versão nova (Decisão 113): função pura sobre o que o app sabe ao abrir. O arquivo local
// (`atualizacao.local.json`, na pasta de dados, nunca escrito pelo app) troca o token (renovação, Decisão 106) ou
// aponta o feed para um servidor de ensaio, e só em 127.0.0.1 (M15).
import { readFileSync } from 'node:fs'
import { DONO_A_DEFINIR } from './feed'

export const ARQUIVO_LOCAL = 'atualizacao.local.json'

export type FeedResolvido =
  | { tipo: 'desligada'; motivo: string }
  /** Configuração que impede consultar: nenhuma chamada de rede. */
  | { tipo: 'erro'; motivo: string }
  | { tipo: 'local'; url: string }
  | { tipo: 'github'; dono: string; repo: string; token: string }

/** O que o arquivo local trouxe: os campos crus, ou o motivo de não ter conseguido lê-lo. */
export type Local = { token?: unknown; feed?: unknown } | { invalido: string } | null

const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):(\d{2,5})\/$/

/** `http://127.0.0.1:<porta>/` ou `http://localhost:<porta>/`, com a barra no fim e a porta de 1 a 65535. */
export function ehLocal(url: unknown): url is string {
  if (typeof url !== 'string') return false
  const m = LOCAL.exec(url)
  return Boolean(m && Number(m[2]) >= 1 && Number(m[2]) <= 65535)
}

export const MOTIVOS_DO_FEED = {
  desenvolvimento: 'atualização desligada em desenvolvimento',
  captura: 'atualização desligada na captura de teste',
  feedForaDoLocal: `${ARQUIVO_LOCAL}: o feed só pode apontar para http://127.0.0.1:<porta>/`,
  semEndereco: 'o endereço das releases não foi configurado neste build',
  semToken: 'este build não tem o token de leitura das releases'
} as const

export function resolverFeed(e: { empacotado: boolean; captura: boolean; dono: string; repo: string; tokenDoBuild: string | null | undefined; local: Local }): FeedResolvido {
  if (!e.empacotado) return { tipo: 'desligada', motivo: MOTIVOS_DO_FEED.desenvolvimento }
  if (e.captura) return { tipo: 'desligada', motivo: MOTIVOS_DO_FEED.captura }
  if (e.local && 'invalido' in e.local) return { tipo: 'erro', motivo: e.local.invalido }
  const feed = e.local?.feed
  if (feed !== undefined) {
    if (!ehLocal(feed)) return { tipo: 'erro', motivo: MOTIVOS_DO_FEED.feedForaDoLocal }
    return { tipo: 'local', url: feed }
  }
  if (!e.dono || e.dono === DONO_A_DEFINIR || !e.repo) return { tipo: 'erro', motivo: MOTIVOS_DO_FEED.semEndereco }
  const doArquivo = typeof e.local?.token === 'string' ? e.local.token.trim() : ''
  const token = doArquivo || (e.tokenDoBuild ?? '').trim()
  if (!token) return { tipo: 'erro', motivo: MOTIVOS_DO_FEED.semToken }
  return { tipo: 'github', dono: e.dono, repo: e.repo, token }
}

/** Lê o arquivo local. Ausente: nulo. Ilegível ou fora do formato: o motivo, e o app não consulta. */
export function lerLocal(caminho: string): Local {
  let texto: string
  try {
    texto = readFileSync(caminho, 'utf8')
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return null
    return { invalido: `${ARQUIVO_LOCAL}: não consegui ler o arquivo (${(erro as NodeJS.ErrnoException).code ?? 'erro'})` }
  }
  try {
    const valor = JSON.parse(texto.replace(/^﻿/, '')) as unknown
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return { invalido: `${ARQUIVO_LOCAL}: o arquivo não é um objeto JSON` }
    const { token, feed } = valor as Record<string, unknown>
    return { ...(token !== undefined ? { token } : {}), ...(feed !== undefined ? { feed } : {}) }
  } catch {
    return { invalido: `${ARQUIVO_LOCAL}: o arquivo não é um JSON válido` }
  }
}
