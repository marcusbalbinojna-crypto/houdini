// O `agent read` do Orca corta cada mensagem em cerca de 1.200 caracteres ("… (truncated)") e não tem opção
// para aumentar. Para sessões do Claude Code, o texto inteiro está na transcrição que o próprio Claude grava em
// ~/.claude/projects/<pasta>/<sessão>.jsonl. Este módulo só lê esses arquivos; sem achar, a mensagem fica cortada.
import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Conversa, EntradaDaConversa } from '@shared/protocolo'

export const MARCA_DE_CORTE = '… (truncated)'
const PREFIXO_MINIMO = 80
const CAUDA_BYTES = 3 * 1024 * 1024
const ARQUIVOS_RECENTES = 12
const LISTAGEM_VALE_MS = 5_000
const RESOLVIDAS_MAX = 400

/** O trecho que sobrou de uma mensagem cortada; nulo se a mensagem está inteira. */
export function prefixoCortado(texto: string): string | null {
  if (!texto.endsWith(MARCA_DE_CORTE)) return null
  const prefixo = texto.slice(0, texto.length - MARCA_DE_CORTE.length).trimEnd()
  return prefixo.length >= PREFIXO_MINIMO ? prefixo : null
}

/** Pasta das transcrições do Claude Code para um workspace: o caminho com tudo que não é letra ou número virando "-". */
export function pastaDasTranscricoes(caminhoDoWorkspace: string, casa: string = homedir()): string {
  return join(casa, '.claude', 'projects', caminhoDoWorkspace.replace(/[^a-zA-Z0-9]/g, '-'))
}

/** Os textos de mensagens (do usuário e do agente) de um trecho de transcrição, na ordem do arquivo. */
export function textosDaTranscricao(conteudo: string): string[] {
  const textos: string[] = []
  for (const linha of conteudo.split('\n')) {
    if (!linha.includes('"content"')) continue
    let registro: { message?: { content?: unknown } }
    try {
      registro = JSON.parse(linha)
    } catch {
      continue
    }
    const corpo = registro.message?.content
    if (typeof corpo === 'string') textos.push(corpo)
    else if (Array.isArray(corpo)) {
      for (const bloco of corpo as { type?: string; text?: unknown }[]) {
        if (bloco?.type === 'text' && typeof bloco.text === 'string' && bloco.text) textos.push(bloco.text)
      }
    }
  }
  return textos
}

/** O texto inteiro mais recente que começa pelo trecho cortado. */
export function textoInteiro(prefixo: string, textos: string[]): string | null {
  for (let i = textos.length - 1; i >= 0; i -= 1) {
    const candidato = textos[i].trimStart()
    if (candidato.length > prefixo.length && candidato.startsWith(prefixo)) return candidato
  }
  return null
}

type Arquivo = { caminho: string; mtimeMs: number; tamanho: number }

function lerCauda(arquivo: Arquivo): string {
  const inicio = Math.max(0, arquivo.tamanho - CAUDA_BYTES)
  const buffer = Buffer.alloc(arquivo.tamanho - inicio)
  const fd = openSync(arquivo.caminho, 'r')
  try {
    readSync(fd, buffer, 0, buffer.length, inicio)
  } finally {
    closeSync(fd)
  }
  const texto = buffer.toString('utf8')
  // Começando no meio do arquivo, a primeira linha vem pela metade.
  return inicio > 0 ? texto.slice(texto.indexOf('\n') + 1) : texto
}

export function criarCompletador(opcoes: { casa?: string; agora?: () => number } = {}) {
  const agora = opcoes.agora ?? Date.now
  const listagens = new Map<string, { em: number; arquivos: Arquivo[] }>()
  const caudas = new Map<string, { mtimeMs: number; tamanho: number; textos: string[] }>()
  const resolvidas = new Map<string, string>()

  function recentes(pasta: string): Arquivo[] {
    const guardada = listagens.get(pasta)
    if (guardada && agora() - guardada.em < LISTAGEM_VALE_MS) return guardada.arquivos
    let arquivos: Arquivo[] = []
    try {
      arquivos = readdirSync(pasta)
        .filter((nome) => nome.endsWith('.jsonl'))
        .map((nome) => {
          const caminho = join(pasta, nome)
          const info = statSync(caminho)
          return { caminho, mtimeMs: info.mtimeMs, tamanho: info.size }
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, ARQUIVOS_RECENTES)
    } catch {
      arquivos = []
    }
    listagens.set(pasta, { em: agora(), arquivos })
    return arquivos
  }

  function textosDe(arquivo: Arquivo): string[] {
    const guardada = caudas.get(arquivo.caminho)
    if (guardada && guardada.mtimeMs === arquivo.mtimeMs && guardada.tamanho === arquivo.tamanho) return guardada.textos
    let textos: string[] = []
    try {
      textos = textosDaTranscricao(lerCauda(arquivo))
    } catch {
      textos = []
    }
    caudas.set(arquivo.caminho, { mtimeMs: arquivo.mtimeMs, tamanho: arquivo.tamanho, textos })
    return textos
  }

  /** Troca as mensagens cortadas pelo texto inteiro, quando a transcrição do workspace o tem. */
  return function completar(conversa: Conversa, caminhoDoWorkspace: string): Conversa {
    let mudou = false
    const entradas: EntradaDaConversa[] = conversa.entradas.map((entrada) => {
      const prefixo = prefixoCortado(entrada.texto)
      if (!prefixo) return entrada
      const chave = `${conversa.sessao}\n${prefixo}`
      let inteiro = resolvidas.get(chave) ?? null
      if (!inteiro) {
        for (const arquivo of recentes(pastaDasTranscricoes(caminhoDoWorkspace, opcoes.casa))) {
          inteiro = textoInteiro(prefixo, textosDe(arquivo))
          if (inteiro) break
        }
        if (inteiro) {
          if (resolvidas.size >= RESOLVIDAS_MAX) resolvidas.clear()
          resolvidas.set(chave, inteiro)
        }
      }
      if (!inteiro) return entrada
      mudou = true
      return { ...entrada, texto: inteiro }
    })
    return mudou ? { ...conversa, entradas } : conversa
  }
}

export type Completador = ReturnType<typeof criarCompletador>
