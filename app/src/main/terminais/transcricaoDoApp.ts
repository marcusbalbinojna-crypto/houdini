// A conversa de uma sessão do app no chat: lida da transcrição que o próprio Claude Code grava em
// ~/.claude/projects/<pasta>/<claudeSessionId>.jsonl.
// A leitura é incremental: na primeira vez só a cauda do arquivo, depois só os bytes novos desde a última leitura.
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { EntradaDaConversa } from '@shared/protocolo'
import { type OrigemDe, eventoDoTexto } from './eventosDoChat'

export const LIMITE_DA_CONVERSA = 60

/** Pasta das transcrições do Claude Code para um workspace: o caminho com tudo que não é letra ou número virando "-". */
export function pastaDasTranscricoes(caminhoDoWorkspace: string, casa: string = homedir()): string {
  return join(casa, '.claude', 'projects', caminhoDoWorkspace.replace(/[^a-zA-Z0-9]/g, '-'))
}

/** Primeira leitura (e arquivo que cresceu muito entre duas): só o fim, como a do completador (transcricao.ts). */
export const CAUDA_DO_CHAT = 3 * 1024 * 1024
/** Transcrições lembradas ao mesmo tempo (a aberta, as de antes de um /clear, a sessão vizinha). */
const LEMBRADAS = 8

type Registro = {
  type?: unknown
  isSidechain?: unknown
  isMeta?: unknown
  isCompactSummary?: unknown
  message?: { role?: unknown; content?: unknown }
}

const SAIDA_DE_COMANDO = /^\s*<(local-command-stdout|local-command-stderr|local-command-caveat|bash-stdout|bash-stderr)>/

/**
 * O texto que o Marcus digitou, sem o que o Claude Code embrulha nele: "/comando args" no lugar das marcas de
 * comando, "! cmd" no lugar do modo bash, sem lembretes do sistema. Nulo quando a linha é saída de comando local.
 */
export function textoDoUsuario(bruto: string): string | null {
  if (SAIDA_DE_COMANDO.test(bruto)) return null
  const nome = /<command-name>([\s\S]*?)<\/command-name>/.exec(bruto)?.[1]?.trim()
  if (nome) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(bruto)?.[1]?.trim()
    return args ? `${nome.startsWith('/') ? nome : `/${nome}`} ${args}` : nome.startsWith('/') ? nome : `/${nome}`
  }
  const bash = /<bash-input>([\s\S]*?)<\/bash-input>/.exec(bruto)?.[1]
  if (bash !== undefined) return `! ${bash.trim()}`
  return bruto.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
}

/**
 * Uma linha da transcrição como entrada da conversa; nula se não é mensagem do Marcus nem do agente. Linha do usuário
 * que o Marcus não escreveu (aviso do app, notificação do Claude Code) sai com `evento`; `origemDe` é a memória do
 * motor dos textos que ele digitou nesta sessão (eventosDoChat.ts).
 */
export function entradaDaLinha(linha: string, origemDe?: OrigemDe): EntradaDaConversa | null {
  if (!linha.includes('"message"')) return null
  let r: Registro
  try {
    r = JSON.parse(linha) as Registro
  } catch {
    return null
  }
  // Subagente (fica no Fluxo), mensagem que o Claude Code injeta e o resumo da compactação não são a conversa.
  if (r.isSidechain === true || r.isMeta === true || r.isCompactSummary === true) return null
  if (r.type !== 'user' && r.type !== 'assistant') return null
  const corpo = r.message?.content
  if (r.type === 'assistant') {
    if (typeof corpo === 'string') return corpo.trim() ? { papel: 'assistant', texto: corpo, ferramentas: [] } : null
    if (!Array.isArray(corpo)) return null
    const textos: string[] = []
    const ferramentas: string[] = []
    for (const bloco of corpo as { type?: unknown; text?: unknown; name?: unknown }[]) {
      if (bloco?.type === 'text' && typeof bloco.text === 'string' && bloco.text.trim()) textos.push(bloco.text)
      else if (bloco?.type === 'tool_use' && typeof bloco.name === 'string' && bloco.name) ferramentas.push(bloco.name)
    }
    if (!textos.length && !ferramentas.length) return null
    return { papel: 'assistant', texto: textos.join('\n\n'), ferramentas }
  }
  // Do usuário: só o que o Marcus escreveu. Resultado de ferramenta também chega como "user" e fica de fora.
  const partes: string[] = []
  if (typeof corpo === 'string') {
    const texto = textoDoUsuario(corpo)
    if (texto) partes.push(texto)
  } else if (Array.isArray(corpo)) {
    for (const bloco of corpo as { type?: unknown; text?: unknown }[]) {
      if (bloco?.type === 'text' && typeof bloco.text === 'string') {
        const texto = textoDoUsuario(bloco.text)
        if (texto) partes.push(texto)
      } else if (bloco?.type === 'image') partes.push('[imagem]')
    }
  }
  const texto = partes.join('\n')
  if (!texto) return null
  const evento = eventoDoTexto(texto, origemDe?.(texto) ?? null)
  return evento ? { papel: 'user', texto, ferramentas: [], evento } : { papel: 'user', texto, ferramentas: [] }
}

/**
 * Junta uma entrada nova ao fim da lista. Ferramentas sem texto do agente vão para a entrada anterior do agente: as
 * linhas de uma mesma resposta (o texto e cada chamada de ferramenta vêm em linhas separadas) e as chamadas seguidas
 * ocupam uma entrada só, e o limite de 60 conta mensagens, não chamadas de ferramenta.
 */
export function acrescentar(lista: EntradaDaConversa[], entrada: EntradaDaConversa): void {
  const ultima = lista[lista.length - 1]
  if (entrada.papel === 'assistant' && !entrada.texto.trim() && ultima?.papel === 'assistant') {
    ultima.ferramentas.push(...entrada.ferramentas)
    return
  }
  lista.push({ ...entrada, ferramentas: [...entrada.ferramentas] })
}

/** As entradas de um trecho de transcrição, na ordem do arquivo. */
export function entradasDaTranscricao(conteudo: string, origemDe?: OrigemDe): EntradaDaConversa[] {
  const lista: EntradaDaConversa[] = []
  for (const linha of conteudo.split('\n')) {
    const entrada = entradaDaLinha(linha, origemDe)
    if (entrada) acrescentar(lista, entrada)
  }
  return lista
}

/** `pular`: a leitura começou no meio do arquivo e a primeira linha, que veio pela metade, ainda não terminou. */
type Lida = { posicao: number; resto: Buffer; pular: boolean; entradas: EntradaDaConversa[] }

export type LeituraDoChat = { entradas: EntradaDaConversa[]; mudou: boolean }

function lerTrecho(caminho: string, inicio: number, fim: number): Buffer {
  const buffer = Buffer.alloc(fim - inicio)
  const fd = openSync(caminho, 'r')
  try {
    let lidos = 0
    while (lidos < buffer.length) {
      const n = readSync(fd, buffer, lidos, buffer.length - lidos, inicio + lidos)
      if (n <= 0) break
      lidos += n
    }
    return lidos < buffer.length ? buffer.subarray(0, lidos) : buffer
  } finally {
    closeSync(fd)
  }
}

/**
 * Leitor com memória por arquivo: lembra até onde leu e a linha que ficou pela metade (guardada em bytes, para não
 * partir um caractere ao meio). Arquivo que encolheu (reescrito) é lido de novo pela cauda. Arquivo que ainda não
 * existe (a sessão acabou de abrir) é uma conversa vazia, sem erro.
 */
export function criarLeitorDoChat(opcoes: { limite?: number; caudaBytes?: number } = {}) {
  const limite = opcoes.limite ?? LIMITE_DA_CONVERSA
  const cauda = opcoes.caudaBytes ?? CAUDA_DO_CHAT
  const lidas = new Map<string, Lida>()

  function lembrar(caminho: string, lida: Lida): void {
    lidas.delete(caminho)
    lidas.set(caminho, lida)
    while (lidas.size > LEMBRADAS) lidas.delete(lidas.keys().next().value as string)
  }

  return {
    /** `origemDe`: a memória dos textos que o app digitou na sessão; a classificação vale na hora em que a linha é lida. */
    ler(caminho: string, origemDe?: OrigemDe): LeituraDoChat {
      let tamanho: number
      try {
        tamanho = statSync(caminho).size
      } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') throw erro
        const tinha = lidas.get(caminho)
        lidas.delete(caminho)
        return { entradas: [], mudou: Boolean(tinha?.entradas.length) }
      }
      let lida = lidas.get(caminho)
      let mudou = false
      // Primeira vez, arquivo que encolheu (reescrito) ou que cresceu demais entre duas leituras: recomeça pela cauda.
      if (!lida || tamanho < lida.posicao || tamanho - lida.posicao > cauda) {
        const posicao = Math.max(0, tamanho - cauda)
        lida = { posicao, resto: Buffer.alloc(0), pular: posicao > 0, entradas: [] }
        mudou = true
      }
      if (tamanho > lida.posicao) {
        const novos = lerTrecho(caminho, lida.posicao, tamanho)
        lida.posicao += novos.length
        let bytes = lida.resto.length ? Buffer.concat([lida.resto, novos]) : novos
        if (lida.pular) {
          const quebra = bytes.indexOf(0x0a)
          bytes = quebra < 0 ? Buffer.alloc(0) : bytes.subarray(quebra + 1)
          lida.pular = quebra < 0
        }
        const ultimaQuebra = bytes.lastIndexOf(0x0a)
        // Copiado: o resto não segura o buffer inteiro da leitura na memória.
        lida.resto = Buffer.from(bytes.subarray(ultimaQuebra + 1))
        if (ultimaQuebra >= 0) {
          const antes = lida.entradas.length
          const ultimaAntes = JSON.stringify(lida.entradas[antes - 1] ?? null)
          for (const linha of bytes.subarray(0, ultimaQuebra).toString('utf8').split('\n')) {
            const entrada = entradaDaLinha(linha, origemDe)
            if (entrada) acrescentar(lida.entradas, entrada)
          }
          if (lida.entradas.length !== antes || JSON.stringify(lida.entradas[antes - 1] ?? null) !== ultimaAntes) mudou = true
          // Folga além do limite, para não cortar a cada linha; a tela só recebe as últimas `limite`.
          if (lida.entradas.length > limite * 2) lida.entradas = lida.entradas.slice(-limite)
        }
      }
      lembrar(caminho, lida)
      // Cópias: a próxima leitura junta ferramentas na última entrada, e quem recebeu esta não pode ver mudar.
      return { entradas: lida.entradas.slice(-limite).map((e) => ({ ...e, ferramentas: [...e.ferramentas] })), mudou }
    },
    /** Esquece o que leu de um arquivo: a próxima leitura recomeça pela cauda. */
    esquecer(caminho: string): void {
      lidas.delete(caminho)
    }
  }
}

export type LeitorDoChat = ReturnType<typeof criarLeitorDoChat>
