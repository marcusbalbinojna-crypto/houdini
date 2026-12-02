// Erro do updater → frase para o Marcus (Decisão 106, "Tratamento de erros" do DESIGN_ATUALIZACAO_DO_APP). Todo
// texto que sai daqui passou por `semToken` (o feed não usa token, mas um texto de fora pode trazer um). O provedor
// público do GitHub embrulha as falhas da consulta num código só, com a mensagem original dentro
// (GitHubProvider.js:173): 401, 404 e rede são separados pelo texto. O que não for reconhecido mostra a primeira linha
// da mensagem original (A-A12).
import type { EtapaDaAtualizacao } from '@shared/protocolo'

/**
 * Token do GitHub (fine-grained, clássico, de app) ou o valor depois de "token"/"bearer" num cabeçalho. O `[_]` deixa o
 * padrão fora do texto que a guarda do release procura no out/main: o prefixo do token fine-grained não aparece no app.
 */
const PADROES_DE_TOKEN = [/github[_]pat_[A-Za-z0-9_]+/g, /\bgh[pousr]_[A-Za-z0-9]+/g, /\b(authorization["']?\s*[:=]\s*["']?(?:token|bearer)\s+)[^\s"',}]+/gi]

/** Troca por `[token]` qualquer token do GitHub no texto, e também os valores exatos passados (o token em uso). */
export function semToken(texto: string, conhecidos: readonly (string | null | undefined)[] = []): string {
  let r = texto
  for (const valor of conhecidos) if (valor && valor.length >= 8) r = r.split(valor).join('[token]')
  r = r.replace(PADROES_DE_TOKEN[0], '[token]').replace(PADROES_DE_TOKEN[1], '[token]')
  return r.replace(PADROES_DE_TOKEN[2], '$1[token]')
}

type ErroDoUpdater = { message?: unknown; code?: unknown; statusCode?: unknown; stack?: unknown }

function textoDe(erro: unknown): string {
  if (erro && typeof erro === 'object') {
    const e = erro as ErroDoUpdater
    return [e.message, e.stack].filter((x) => typeof x === 'string').join('\n')
  }
  return String(erro)
}

function codigoDe(erro: unknown): string {
  return erro && typeof erro === 'object' && typeof (erro as ErroDoUpdater).code === 'string' ? ((erro as ErroDoUpdater).code as string) : ''
}

/** O status HTTP: do `HttpError` ou do texto embrulhado ("HttpError: 401 Unauthorized"). */
export function statusHttp(erro: unknown): number | null {
  if (erro && typeof erro === 'object' && typeof (erro as ErroDoUpdater).statusCode === 'number') return (erro as ErroDoUpdater).statusCode as number
  const m = /HttpError: (\d{3})\b/.exec(textoDe(erro)) ?? /HTTP_ERROR_(\d{3})\b/.exec(codigoDe(erro))
  return m ? Number(m[1]) : null
}

const REDE = /net::ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|CONNECTION_\w+|NETWORK_\w+|ADDRESS_UNREACHABLE|TIMED_OUT|PROXY_\w+|TUNNEL_CONNECTION_FAILED|SSL_PROTOCOL_ERROR|EMPTY_RESPONSE)|\b(ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE)\b|Request timed out|socket hang up/i

/** Falha passageira: sem conexão, ou o GitHub fora do ar (5xx). Numa consulta automática, repete quieta. */
export function ehFalhaDeRede(erro: unknown): boolean {
  if (REDE.test(textoDe(erro)) || REDE.test(codigoDe(erro))) return true
  const s = statusHttp(erro)
  return s !== null && s >= 500 && s <= 599
}

const INCOMPLETA = new Set(['ERR_UPDATER_CHANNEL_FILE_NOT_FOUND', 'ERR_UPDATER_ASSET_NOT_FOUND', 'ERR_UPDATER_NO_FILES_PROVIDED', 'ERR_UPDATER_INVALID_UPDATE_INFO', 'ERR_UPDATER_NO_CHECKSUM'])

export type Contexto = { origem: 'github' | 'local'; dono?: string; repo?: string; tokens?: readonly (string | null | undefined)[] }

/** A primeira linha da mensagem original, sem token, até 200 caracteres. */
function primeiraLinha(erro: unknown, tokens: Contexto['tokens']): string {
  const bruto = erro && typeof erro === 'object' && typeof (erro as ErroDoUpdater).message === 'string' ? ((erro as ErroDoUpdater).message as string) : String(erro)
  const linha = semToken(bruto, tokens).split(/\r?\n/).find((l) => l.trim()) ?? 'erro desconhecido'
  return linha.trim().slice(0, 200)
}

/** A frase para o Marcus. `etapa` muda só o que faz sentido dizer (gravar o instalador é coisa do download). */
export function motivoDe(erro: unknown, etapa: EtapaDaAtualizacao, ctx: Contexto): string {
  const texto = textoDe(erro)
  const codigo = codigoDe(erro)
  const onde = ctx.origem === 'local' ? 'o feed local' : 'o GitHub'
  if (ehFalhaDeRede(erro)) {
    const s = statusHttp(erro)
    if (s !== null && s >= 500) return `${ctx.origem === 'local' ? 'O feed local' : 'O GitHub'} não respondeu agora (HTTP ${s}); tente de novo mais tarde`
    return `Sem conexão com ${onde}`
  }
  const s = statusHttp(erro)
  if (s === 401) {
    if (ctx.origem === 'local') return 'O feed local recusou a consulta (HTTP 401)'
    return `O GitHub recusou a consulta (HTTP 401): as releases de ${ctx.dono ?? '?'}/${ctx.repo ?? '?'} deveriam ser públicas`
  }
  if (s === 403 && /rate limit|x-ratelimit-remaining"?:\s*"?0\b/i.test(texto)) return 'Limite de consultas do GitHub atingido; o app tenta de novo na próxima consulta'
  if (codigo === 'ERR_CHECKSUM_MISMATCH' || /checksum mismatch/i.test(texto)) return 'O arquivo baixado não confere com a release; baixe de novo'
  if (INCOMPLETA.has(codigo)) return 'A release mais recente está incompleta'
  if (s === 404) {
    if (ctx.origem === 'local') return 'O feed local não tem a release'
    return `Repositório ou release não encontrados: ${ctx.dono ?? '?'}/${ctx.repo ?? '?'} não é público, ou ainda não há release publicada`
  }
  if (etapa === 'download') {
    const m = /\b(EACCES|EPERM|ENOSPC|EBUSY|EROFS|EMFILE)\b/.exec(`${codigo}\n${texto}`)
    if (m) return `Não consegui gravar o instalador: ${m[1]}`
  }
  return `Falha na atualização: ${primeiraLinha(erro, ctx.tokens)}`
}
