// O id da sessão do Claude Code de uma sessão do Orca (Decisão 26). O Orca não o expõe no CLI, e o orcaSessionId
// não é ele (passo 0). O caminho escolhido usa só um comando público do Orca (`agent read`) e a transcrição do
// próprio Claude Code: fica a transcrição que contém a mensagem do usuário e termina com a última do agente.
// Nunca escolhe entre duas: com mais de uma candidata, quem escolhe é o Marcus (S2).
import { open, readFile, readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { CandidataDeTranscricao, Sessao } from '@shared/protocolo'
import { Recusa } from '../recusa'
import { pastaDasTranscricoes } from '../terminais/transcricaoDoApp'
import { type Cli, ErroDoOrca } from './cli'
import { prefixoCortado } from './transcricao'

export const CAUDA_BYTES = 3 * 1024 * 1024
export const LIMITE_DE_ARQUIVOS = 500
const ENTRADAS_LIDAS = 100
const TRECHO_DA_PREVIA = 300
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const SEM_CONVERSA = 'esta sessão ainda não tem conversa; não há o que trazer'

type EntradaDoRead = { kind?: string; role?: string; text?: string }

export type OpcoesDeIdentificar = { casa?: string; limiteDeArquivos?: number }

/** Alvo do Orca igual ao texto da transcrição; cortado pelo Orca ("… (truncated)"), vale o começo. */
export function bate(alvo: string, texto: string): boolean {
  const prefixo = prefixoCortado(alvo)
  return prefixo ? texto.trimStart().startsWith(prefixo) : texto.trim() === alvo.trim()
}

type Registro = { type?: string; isMeta?: boolean; isSidechain?: boolean; message?: { role?: string; content?: unknown } }

const lerRegistro = (linha: string): Registro | null => {
  if (!linha.includes('"content"')) return null
  try {
    return JSON.parse(linha) as Registro
  } catch {
    return null
  }
}

/** Os textos de um registro da conversa principal (sem subagentes, sem registros de sistema). */
function textosDe(registro: Registro, tipo: 'user' | 'assistant'): string[] {
  if (registro.type !== tipo || registro.isMeta || registro.isSidechain) return []
  const corpo = registro.message?.content
  if (typeof corpo === 'string') return corpo.trim() ? [corpo] : []
  if (!Array.isArray(corpo)) return []
  return (corpo as { type?: string; text?: unknown }[]).filter((b) => b?.type === 'text' && typeof b.text === 'string' && b.text.trim()).map((b) => b.text as string)
}

/** As formas que a última mensagem do agente pode ter no `agent read`: o último bloco de texto, ou os blocos juntos. */
export function ultimaDoAgente(conteudo: string): string[] | null {
  const linhas = conteudo.split('\n')
  for (let i = linhas.length - 1; i >= 0; i -= 1) {
    const registro = lerRegistro(linhas[i])
    if (!registro) continue
    const textos = textosDe(registro, 'assistant')
    if (!textos.length) continue
    return [...new Set([textos[textos.length - 1], textos.join('\n'), textos.join('\n\n')])]
  }
  return null
}

/** Mensagens que o Marcus escreveu, na ordem do arquivo. Resultados de ferramenta não contam. */
export function mensagensDoUsuario(conteudo: string): string[] {
  const mensagens: string[] = []
  for (const linha of conteudo.split('\n')) {
    const registro = lerRegistro(linha)
    if (registro) mensagens.push(...textosDe(registro, 'user'))
  }
  return mensagens
}

/**
 * Trecho do alvo como aparece cru no arquivo (JSON sem escapar o que não é preciso), para descartar sem ler o JSON
 * os arquivos que não o contêm. Só o começo, porque o Orca pode ter cortado o fim.
 */
function trechoCru(alvo: string): string {
  const inicio = Array.from((prefixoCortado(alvo) ?? alvo).trim()).slice(0, 60).join('')
  return JSON.stringify(inicio).slice(1, -1)
}

type Arquivo = { caminho: string; mtimeMs: number; tamanho: number }

async function arquivosRecentes(pasta: string, limite: number): Promise<Arquivo[]> {
  let nomes: string[]
  try {
    nomes = (await readdir(pasta)).filter((n) => n.endsWith('.jsonl') && UUID.test(n.slice(0, -'.jsonl'.length)))
  } catch {
    return []
  }
  const arquivos: Arquivo[] = []
  for (const nome of nomes) {
    try {
      const info = await stat(join(pasta, nome))
      if (info.isFile()) arquivos.push({ caminho: join(pasta, nome), mtimeMs: info.mtimeMs, tamanho: info.size })
    } catch {
      // arquivo que sumiu entre a listagem e a leitura
    }
  }
  return arquivos.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, limite)
}

async function lerCauda(arquivo: Arquivo): Promise<string> {
  const inicio = Math.max(0, arquivo.tamanho - CAUDA_BYTES)
  const buffer = Buffer.alloc(arquivo.tamanho - inicio)
  const fd = await open(arquivo.caminho, 'r')
  try {
    await fd.read(buffer, 0, buffer.length, inicio)
  } finally {
    await fd.close()
  }
  const texto = buffer.toString('utf8')
  return inicio > 0 ? texto.slice(texto.indexOf('\n') + 1) : texto
}

const previa = (texto: string): string => {
  const limpo = texto.replace(/\s+/g, ' ').trim()
  return limpo.length > TRECHO_DA_PREVIA ? `${limpo.slice(0, TRECHO_DA_PREVIA)}…` : limpo
}

/** A pasta onde a sessão roda: o que vem depois de `::` no worktreeId do Orca. */
export const pastaDaSessao = (sessao: Pick<Sessao, 'worktreeId'>): string => sessao.worktreeId.split('::').slice(1).join('::')

/**
 * Candidatas a transcrição da sessão do Orca, da mais nova para a mais antiga. `pista`: o `sessionId` que o plugin
 * gravou na conversa `orq`; ela só põe a candidata dela na frente, e precisa ter passado nos mesmos filtros.
 * Lança `Recusa` quando a sessão não tem conversa ou o Orca não a devolve.
 */
export async function identificar(orca: Cli, sessao: Pick<Sessao, 'id' | 'worktreeId'>, pista: string | null, opcoes: OpcoesDeIdentificar = {}): Promise<CandidataDeTranscricao[]> {
  let entradas: EntradaDoRead[]
  try {
    const lido = await orca<{ entries?: EntradaDoRead[] }>(['agent', 'read', `orca_session_id:${sessao.id}`, '--limit', String(ENTRADAS_LIDAS)], 15_000)
    entradas = lido.entries ?? []
  } catch (erro) {
    if (erro instanceof ErroDoOrca && /no_transcript/i.test(erro.codigo)) throw new Recusa(SEM_CONVERSA)
    throw new Recusa(`não consegui ler a conversa desta sessão no Orca (${(erro as Error).message}); ela continua no Orca`)
  }
  const mensagens = entradas.filter((e) => e.kind === 'message' && typeof e.text === 'string' && e.text.trim())
  const u = mensagens.find((e) => e.role === 'user')?.text
  const a = mensagens.findLast((e) => e.role === 'assistant')?.text
  if (!u || !a) throw new Recusa(SEM_CONVERSA)

  const pasta = pastaDasTranscricoes(pastaDaSessao(sessao), opcoes.casa)
  const cruDoAgente = trechoCru(a)
  const cruDoUsuario = trechoCru(u)
  const candidatas: CandidataDeTranscricao[] = []
  for (const arquivo of await arquivosRecentes(pasta, opcoes.limiteDeArquivos ?? LIMITE_DE_ARQUIVOS)) {
    try {
      // Primeiro filtro, barato: a cauda termina com a última mensagem do agente.
      const cauda = await lerCauda(arquivo)
      if (!cauda.includes(cruDoAgente)) continue
      const formas = ultimaDoAgente(cauda)
      if (!formas || !formas.some((f) => bate(a, f))) continue
      // Segundo filtro, só nas que passaram: o arquivo inteiro tem a mensagem do usuário.
      const inteiro = await readFile(arquivo.caminho, 'utf8')
      if (!inteiro.includes(cruDoUsuario)) continue
      const doUsuario = mensagensDoUsuario(inteiro)
      if (!doUsuario.some((m) => bate(u, m))) continue
      candidatas.push({
        claudeSessionId: basename(arquivo.caminho, '.jsonl'),
        modificadaEm: arquivo.mtimeMs,
        primeira: previa(doUsuario[0] ?? ''),
        ultima: previa(formas[0])
      })
    } catch {
      // transcrição ilegível agora (sendo escrita, apagada): fica de fora
    }
  }
  if (!pista) return candidatas
  return [...candidatas.filter((c) => c.claudeSessionId === pista), ...candidatas.filter((c) => c.claudeSessionId !== pista)]
}
