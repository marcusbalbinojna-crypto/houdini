// Onde estão os arquivos de uso: transcrições do Claude Code (e dos subagentes delas), arquivos de sessão do Codex,
// e o começo dos do Codex (o `session_meta` diz pasta e hora, e vem o primeiro pedido).
// Só leitura; qualquer erro vira "nada" (formato interno, F11 e F18). As leituras do começo rodam na thread.
import { readdirSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { percorrerLinhas } from './leitor'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const AGENTE = /^agent-[A-Za-z0-9_-]+\.jsonl$/
const MAX_SUBAGENTES = 500
/** Até onde procurar o primeiro pedido de um arquivo de sessão do Codex. */
const COMECO_DO_CODEX_BYTES = 1024 * 1024
/** Leitura do disco em pedaços pequenos: o pedido costuma estar nos primeiros KiB e a leitura para nele. */
const PEDACO_DO_COMECO = 64 * 1024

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

/**
 * Linhas inteiras do começo de `caminho`, uma a uma, até `aoLer` devolver `true` ou passar de `limite` bytes. Uma
 * linha longa no começo é atravessada e não esconde as seguintes (R5). Devolve falso se não havia nenhuma linha inteira.
 */
function percorrerComeco(caminho: string, limite: number, aoLer: (linha: string) => boolean | void): boolean {
  try {
    return percorrerLinhas(caminho, 0, (linha) => aoLer(linha), { limite, pedaco: PEDACO_DO_COMECO }).bytes > 0
  } catch {
    return false
  }
}

/** Começo de um arquivo de sessão do Codex: id, pasta, hora e o primeiro pedido (A-U8, passo 0 do build). */
export type MetaDoRollout = { id: string; cwd: string; criadaEm: number; pedido: string }

/**
 * O `codex exec` grava o pedido como `event_msg` `user_message`; o Codex interativo (`codex-tui`, 0.147.0) grava
 * como `response_item` `message` com `role: user`, depois de blocos do próprio Codex (`<environment_context>`,
 * `# AGENTS.md instructions`). Vale o primeiro texto que não é desses blocos, em qualquer das duas formas.
 */
export function metaDoRollout(caminho: string): MetaDoRollout | null {
  let meta = null as MetaDoRollout | null
  let semMeta = false
  percorrerComeco(caminho, COMECO_DO_CODEX_BYTES, (linha) => {
    let j: { type?: unknown; timestamp?: unknown; payload?: Record<string, unknown> }
    try {
      j = JSON.parse(linha)
    } catch {
      return
    }
    const p = j.payload ?? {}
    if (!meta) {
      if (j.type !== 'session_meta') {
        semMeta = true
        return true
      }
      meta = {
        id: typeof p.id === 'string' ? p.id : '',
        cwd: typeof p.cwd === 'string' ? p.cwd : '',
        criadaEm: Date.parse(String(p.timestamp ?? j.timestamp)) || 0,
        pedido: ''
      }
      return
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
    if (!pedido || pedido.startsWith('<') || pedido.startsWith('# AGENTS.md')) return
    meta.pedido = pedido.slice(0, 600)
    return true
  })
  return semMeta ? null : meta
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
