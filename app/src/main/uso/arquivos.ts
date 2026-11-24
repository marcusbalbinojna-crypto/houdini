// Onde estão os arquivos de uso: transcrições do Claude Code (e dos subagentes delas), arquivos de sessão do Codex,
// e o começo de cada um (o primeiro pedido cita a task e a conversa; o `session_meta` do Codex diz pasta e hora).
// Só leitura; qualquer erro vira "nada" (formato interno, F11 e F18). As leituras do começo rodam na thread.
import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const AGENTE = /^agent-[A-Za-z0-9_-]+\.jsonl$/
const MAX_SUBAGENTES = 500
const COMECO_BYTES = 64 * 1024
const COMECO_DO_CODEX_BYTES = 1024 * 1024

function nomes(pasta: string): { nome: string; pasta: boolean }[] {
  try {
    return readdirSync(pasta, { withFileTypes: true }).map((d) => ({ nome: d.name, pasta: d.isDirectory() }))
  } catch {
    return []
  }
}

/** Transcrições dos subagentes da sessão (M2): `<sessão>/subagents/agent-*.jsonl` e um nível abaixo (`workflows/wf_*`). */
export function arquivosDaSessao(transcricao: string, sessao: string): string[] {
  if (!UUID.test(sessao)) return []
  const raiz = join(dirname(transcricao), sessao, 'subagents')
  const achados: string[] = []
  const varrer = (pasta: string, nivel: number) => {
    for (const e of nomes(pasta)) {
      if (achados.length >= MAX_SUBAGENTES) return
      if (!e.pasta && AGENTE.test(e.nome)) achados.push(join(pasta, e.nome))
      else if (e.pasta && nivel < 2) varrer(join(pasta, e.nome), nivel + 1)
    }
  }
  varrer(raiz, 0)
  return achados.sort()
}

/** Nome da pasta de transcrições de um caminho: tudo que não é letra ou número vira "-" (como o Claude Code faz). */
export const nomeDaPasta = (caminho: string): string => caminho.replace(/[^a-zA-Z0-9]/g, '-')

/**
 * Pastas de transcrição do projeto e das worktrees dentro dele (`<projeto>/.claude/worktrees/*`), sem diferença de
 * maiúsculas (o Claude Code já gravou "c--" e "C--" para a mesma pasta).
 */
export function pastasDoProjeto(caminhoDoProjeto: string, casa: string): string[] {
  const raiz = join(casa, '.claude', 'projects')
  const nome = nomeDaPasta(caminhoDoProjeto).toLowerCase()
  return nomes(raiz)
    .filter((e) => e.pasta && (e.nome.toLowerCase() === nome || e.nome.toLowerCase().startsWith(`${nome}-`)))
    .map((e) => join(raiz, e.nome))
}

/** Transcrições principais (`<uuid>.jsonl`) das pastas. */
export function transcricoesDasPastas(pastas: string[]): { caminho: string; sessao: string }[] {
  const lista: { caminho: string; sessao: string }[] = []
  for (const pasta of pastas) {
    for (const e of nomes(pasta)) {
      if (e.pasta || !e.nome.endsWith('.jsonl')) continue
      const sessao = basename(e.nome, '.jsonl')
      if (UUID.test(sessao)) lista.push({ caminho: join(pasta, e.nome), sessao })
    }
  }
  return lista
}

function lerComeco(caminho: string, limite: number): string {
  let fd: number | null = null
  try {
    fd = openSync(caminho, 'r')
    const buf = Buffer.allocUnsafe(limite)
    const n = readSync(fd, buf, 0, limite, 0)
    const texto = buf.toString('utf8', 0, n)
    // Só linhas inteiras.
    const fim = texto.lastIndexOf('\n')
    return fim < 0 ? '' : texto.slice(0, fim)
  } catch {
    return ''
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

/** O que o primeiro pedido de uma transcrição cita (pistas 4 e 5 da Decisão 51), e quando ela começou. */
/** `achou`: o primeiro pedido estava no começo lido (uma transcrição recém-aberta pode ainda não ter). */
export type Citacao = { criadaEm: number; tasks: string[]; conversas: string[]; achou: boolean }

const TASK_NA_PASTA = /orq\/tasks\/([a-z0-9][a-z0-9-]{0,63})\//g
const TASK_NA_ETIQUETA = /\[orq:([a-z0-9][a-z0-9-]{0,63})\]/g
/** O mesmo formato que o registro aceita (`registrarConversa`). */
const CONVERSA = /\bC-[a-z0-9]{4,12}\b/g

function textoDaMensagem(conteudo: unknown): string {
  if (typeof conteudo === 'string') return conteudo
  if (!Array.isArray(conteudo)) return ''
  return conteudo
    .filter((b) => b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string')
    .map((b) => (b as { text: string }).text)
    .join('\n')
}

export function citacoesDoTexto(texto: string): { tasks: string[]; conversas: string[] } {
  const limpo = texto.replace(/\\\\/g, '/').replace(/\\/g, '/')
  const tasks = new Set<string>()
  for (const m of limpo.matchAll(TASK_NA_PASTA)) tasks.add(m[1])
  for (const m of limpo.matchAll(TASK_NA_ETIQUETA)) tasks.add(m[1])
  return { tasks: [...tasks], conversas: [...new Set(limpo.match(CONVERSA) ?? [])] }
}

/** Lê até 64 KiB do começo: o primeiro pedido do usuário (texto, sem mensagens do próprio Claude Code). */
export function citacao(caminho: string): Citacao | null {
  const texto = lerComeco(caminho, COMECO_BYTES)
  if (!texto) return null
  let criadaEm = 0
  for (const linha of texto.split('\n')) {
    let j: { type?: unknown; timestamp?: unknown; isMeta?: unknown; message?: { content?: unknown } }
    try {
      j = JSON.parse(linha)
    } catch {
      continue
    }
    if (!criadaEm && typeof j.timestamp === 'string') criadaEm = Date.parse(j.timestamp) || 0
    if (j.type !== 'user' || j.isMeta === true) continue
    const pedido = textoDaMensagem(j.message?.content).trim()
    if (!pedido || pedido.startsWith('<')) continue
    return { criadaEm, ...citacoesDoTexto(pedido), achou: true }
  }
  return { criadaEm, tasks: [], conversas: [], achou: false }
}

/** Começo de um arquivo de sessão do Codex: id, pasta, hora e o primeiro pedido (A-U8, passo 0 do build). */
export type MetaDoRollout = { id: string; cwd: string; criadaEm: number; pedido: string }

/**
 * O `codex exec` grava o pedido como `event_msg` `user_message`; o Codex interativo (`codex-tui`, 0.147.0) grava
 * como `response_item` `message` com `role: user`, depois de blocos do próprio Codex (`<environment_context>`,
 * `# AGENTS.md instructions`). Vale o primeiro texto que não é desses blocos, em qualquer das duas formas.
 */
export function metaDoRollout(caminho: string): MetaDoRollout | null {
  const texto = lerComeco(caminho, COMECO_DO_CODEX_BYTES)
  if (!texto) return null
  let meta: MetaDoRollout | null = null
  for (const linha of texto.split('\n')) {
    let j: { type?: unknown; timestamp?: unknown; payload?: Record<string, unknown> }
    try {
      j = JSON.parse(linha)
    } catch {
      continue
    }
    const p = j.payload ?? {}
    if (!meta) {
      if (j.type !== 'session_meta') return null
      meta = {
        id: typeof p.id === 'string' ? p.id : '',
        cwd: typeof p.cwd === 'string' ? p.cwd : '',
        criadaEm: Date.parse(String(p.timestamp ?? j.timestamp)) || 0,
        pedido: ''
      }
      continue
    }
    let pedido = ''
    if (j.type === 'event_msg' && p.type === 'user_message' && typeof p.message === 'string') pedido = p.message
    else if (j.type === 'response_item' && p.type === 'message' && p.role === 'user' && Array.isArray(p.content)) {
      pedido = (p.content as { type?: unknown; text?: unknown }[])
        .filter((b) => typeof b?.text === 'string')
        .map((b) => b.text as string)
        .join('\n')
    }
    pedido = pedido.trim()
    if (!pedido || pedido.startsWith('<') || pedido.startsWith('# AGENTS.md')) continue
    meta.pedido = pedido.slice(0, 600)
    return meta
  }
  return meta
}

const dois = (v: number) => String(v).padStart(2, '0')

/** Pasta do dia em `sessions/AAAA/MM/DD` (o Codex usa a data local). */
export const pastaDoDia = (casaDoCodex: string, dia: Date): string =>
  join(casaDoCodex, 'sessions', String(dia.getFullYear()), dois(dia.getMonth() + 1), dois(dia.getDate()))

export function rolloutsDoDia(casaDoCodex: string, dia: Date): string[] {
  const pasta = pastaDoDia(casaDoCodex, dia)
  return nomes(pasta)
    .filter((e) => !e.pasta && /^rollout-.*\.jsonl$/.test(e.nome))
    .map((e) => join(pasta, e.nome))
}

/**
 * Os `quantos` arquivos de sessão mais recentes (primeira leitura da cota do Codex): o mais recente de todos pode
 * não ter nenhum `token_count` (um `codex exec` interrompido), e a cota é a do último que tem.
 */
export function rolloutsMaisRecentes(casaDoCodex: string, quantos: number): string[] {
  const desc = (pasta: string) =>
    nomes(pasta)
      .filter((e) => e.pasta && /^\d+$/.test(e.nome))
      .map((e) => e.nome)
      .sort()
      .reverse()
  const sessoes = join(casaDoCodex, 'sessions')
  const achados: string[] = []
  for (const ano of desc(sessoes)) {
    for (const mes of desc(join(sessoes, ano))) {
      for (const dia of desc(join(sessoes, ano, mes))) {
        const pasta = join(sessoes, ano, mes, dia)
        const arquivos = nomes(pasta)
          .filter((e) => !e.pasta && /^rollout-.*\.jsonl$/.test(e.nome))
          .map((e) => join(pasta, e.nome))
          .map((a) => ({ a, m: mtime(a) }))
          .sort((x, y) => y.m - x.m)
          .map((x) => x.a)
        achados.push(...arquivos)
        if (achados.length >= quantos) return achados.slice(0, quantos)
      }
    }
  }
  return achados
}

export const rolloutMaisRecente = (casaDoCodex: string): string | null => rolloutsMaisRecentes(casaDoCodex, 1)[0] ?? null

export function mtime(caminho: string): number {
  try {
    return statSync(caminho).mtimeMs
  } catch {
    return 0
  }
}
