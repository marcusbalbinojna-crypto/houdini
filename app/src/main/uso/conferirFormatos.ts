// Conferência dos formatos internos (U4, R6): lê os arquivos reais do Claude Code e do Codex desta máquina (ou as
// pastas que o teste indicar) e diz qual formato e qual campo sumiu. É o corpo do `npm run aceite -- formatos`
// (test/aceite/formatos.test.ts) e do teste que roda a mesma conferência contra uma fixture sintética. Só lê arquivos;
// a única coisa rodada é o `claude agents --json`, e só quando quem chama passa o comando. As mensagens citam nomes de
// campo e caminhos de arquivo, nunca o conteúdo das conversas.
import { type Dirent, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  FORMATOS,
  type Formato,
  faltasNaLinhaDoJournal,
  faltasNaRespostaDoClaude,
  faltasNoAgenteDoDaemon,
  faltasNoJob,
  faltasNoMetaDoSubagente,
  faltasNoRateLimitsDoCodex,
  faltasNoSessionMeta,
  faltasNoTokenCount,
  faltasNoTurnContext
} from '@shared/formatos'

export type OpcoesDaConferencia = {
  /** Pasta do Claude Code (`~/.claude`): `projects/` e `jobs/`. */
  casaDoClaude: string
  /** Pasta do Codex (`~/.codex`): `sessions/`. */
  casaDoCodex: string
  /** Saída do `claude agents --json`; nulo: não rodou (sem `claude`, ou o teste não quer). */
  agentes?: () => string | null
  /** Quantos arquivos recentes de cada tipo ler (padrão: 30 transcrições e 30 rollouts, 150 metas, 20 journals). */
  limites?: Partial<Record<'transcricoes' | 'rollouts' | 'metas' | 'journals', number>>
}

/**
 * Um formato não reconhecido. `campo`: o campo que faltou em `vezes` de `total` itens lidos; `ausente`: nenhum item
 * do tipo esperado em `total` arquivos lidos (o tipo mudou de nome ou o arquivo mudou de lugar).
 */
export type ProblemaDeFormato = { formato: Formato; tipo: 'campo' | 'ausente'; campo: string; vezes: number; total: number; exemplo: string | null }

/** O que foi lido de cada formato, ou por que ficou de fora nesta máquina. */
export type FormatoConferido = { formato: Formato; arquivos: number; itens: number; pulado: string | null }

export type ResultadoDaConferencia = { problemas: ProblemaDeFormato[]; conferidos: FormatoConferido[] }

/** `formato "transcrição do Claude Code (...)": campo "message.usage" sumiu em 12 de 3400 itens (ex.: <arquivo>)`. */
export function mensagemDoProblema(p: ProblemaDeFormato): string {
  const nome = `formato "${FORMATOS[p.formato].nome}"`
  if (p.tipo === 'ausente') return `${nome}: nenhum item com ${p.campo} em ${p.total} arquivo(s) lido(s); o tipo mudou de nome ou o arquivo mudou de lugar${p.exemplo ? ` (ex.: ${p.exemplo})` : ''}`
  return `${nome}: campo "${p.campo}" sumiu em ${p.vezes} de ${p.total} item(ns)${p.exemplo ? ` (ex.: ${p.exemplo})` : ''}. Efeito no app: ${FORMATOS[p.formato].efeito}`
}

const MAX_BYTES_POR_ARQUIVO = 40 * 1024 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i
const META = /^agent-[A-Za-z0-9_-]+\.meta\.json$/
const RUN = /^wf_[A-Za-z0-9_-]+$/

function entradas(pasta: string): Dirent[] {
  try {
    return readdirSync(pasta, { withFileTypes: true })
  } catch {
    return []
  }
}

function tamanhoEMtime(arquivo: string): { tamanho: number; mtime: number } {
  try {
    const s = statSync(arquivo)
    return { tamanho: s.size, mtime: s.mtimeMs }
  } catch {
    return { tamanho: 0, mtime: 0 }
  }
}

/** Os `n` mais recentes, sem os maiores que o teto (só leitura inteira: o aceite não precisa ser incremental). */
function recentes(arquivos: string[], n: number): string[] {
  return arquivos
    .map((a) => ({ a, ...tamanhoEMtime(a) }))
    .filter((x) => x.tamanho > 0 && x.tamanho <= MAX_BYTES_POR_ARQUIVO)
    .sort((x, y) => y.mtime - x.mtime)
    .slice(0, n)
    .map((x) => x.a)
}

/** Linhas inteiras de um arquivo JSONL, já interpretadas; linha que não é JSON fica de fora (pode estar sendo gravada). */
function linhasJson(arquivo: string, filtro?: string): unknown[] {
  let texto: string
  try {
    texto = readFileSync(arquivo, 'utf8')
  } catch {
    return []
  }
  const lidas: unknown[] = []
  for (const linha of texto.slice(0, texto.lastIndexOf('\n') + 1).split('\n')) {
    if (!linha.trim() || (filtro && !linha.includes(filtro))) continue
    try {
      lidas.push(JSON.parse(linha))
    } catch {
      // linha quebrada: não é formato, é arquivo sendo gravado
    }
  }
  return lidas
}

function lerJson(arquivo: string): { ok: true; valor: unknown } | { ok: false } {
  try {
    return { ok: true, valor: JSON.parse(readFileSync(arquivo, 'utf8')) }
  } catch {
    return { ok: false }
  }
}

/** Soma as faltas de um formato: por campo, quantas vezes e o primeiro arquivo onde faltou. */
function contador(formato: Formato) {
  const porCampo = new Map<string, { vezes: number; exemplo: string }>()
  let total = 0
  let arquivos = 0
  return {
    arquivo(): void {
      arquivos += 1
    },
    item(faltas: string[], onde: string): void {
      total += 1
      for (const campo of faltas) {
        const c = porCampo.get(campo) ?? { vezes: 0, exemplo: onde }
        c.vezes += 1
        porCampo.set(campo, c)
      }
    },
    problemas: (): ProblemaDeFormato[] => [...porCampo].map(([campo, c]) => ({ formato, tipo: 'campo' as const, campo, vezes: c.vezes, total, exemplo: c.exemplo })),
    conferido: (pulado: string | null = null): FormatoConferido => ({ formato, arquivos, itens: total, pulado }),
    get total() {
      return total
    },
    get arquivos() {
      return arquivos
    }
  }
}

type Contador = ReturnType<typeof contador>

/** Transcrições principais e pastas de subagentes de todas as pastas de projeto do Claude Code. */
function arquivosDoClaude(casaDoClaude: string): { transcricoes: string[]; metas: string[]; journals: string[] } {
  const projetos = join(casaDoClaude, 'projects')
  const transcricoes: string[] = []
  const metas: string[] = []
  const journals: string[] = []
  for (const p of entradas(projetos)) {
    if (!p.isDirectory()) continue
    const pasta = join(projetos, p.name)
    for (const e of entradas(pasta)) {
      if (e.isFile() && UUID.test(e.name)) transcricoes.push(join(pasta, e.name))
      if (!e.isDirectory()) continue
      const subagentes = join(pasta, e.name, 'subagents')
      for (const s of entradas(subagentes)) if (s.isFile() && META.test(s.name)) metas.push(join(subagentes, s.name))
      for (const run of entradas(join(subagentes, 'workflows'))) {
        if (!run.isDirectory() || !RUN.test(run.name)) continue
        const pastaDoRun = join(subagentes, 'workflows', run.name)
        for (const s of entradas(pastaDoRun)) {
          if (s.isFile() && META.test(s.name)) metas.push(join(pastaDoRun, s.name))
          if (s.isFile() && s.name === 'journal.jsonl') journals.push(join(pastaDoRun, s.name))
        }
      }
    }
  }
  return { transcricoes, metas, journals }
}

function rolloutsDoCodex(casaDoCodex: string): string[] {
  const achados: string[] = []
  const varrer = (pasta: string, nivel: number) => {
    for (const e of entradas(pasta)) {
      if (e.isDirectory() && nivel < 3) varrer(join(pasta, e.name), nivel + 1)
      else if (e.isFile() && /^rollout-.*\.jsonl$/.test(e.name)) achados.push(join(pasta, e.name))
    }
  }
  varrer(join(casaDoCodex, 'sessions'), 0)
  return achados
}

const existe = (pasta: string): boolean => {
  try {
    return statSync(pasta).isDirectory()
  } catch {
    return false
  }
}

export function conferirFormatos(o: OpcoesDaConferencia): ResultadoDaConferencia {
  const limite = { transcricoes: 30, rollouts: 30, metas: 150, journals: 20, ...o.limites }
  const problemas: ProblemaDeFormato[] = []
  const conferidos: FormatoConferido[] = []
  const ausente = (formato: Formato, campo: string, total: number, exemplo: string | null) => problemas.push({ formato, tipo: 'ausente', campo, vezes: total, total, exemplo })
  const fechar = (c: Contador, pulado: string | null = null) => {
    problemas.push(...c.problemas())
    conferidos.push(c.conferido(pulado))
  }

  // ---- Claude Code: transcrições, subagentes, journal ----
  const claude = arquivosDoClaude(o.casaDoClaude)
  const transcricoes = recentes(claude.transcricoes, limite.transcricoes)
  const respostas = contador('transcricao-claude')
  for (const arquivo of transcricoes) {
    respostas.arquivo()
    for (const j of linhasJson(arquivo, '"assistant"')) {
      if ((j as { type?: unknown } | null)?.type === 'assistant') respostas.item(faltasNaRespostaDoClaude(j), arquivo)
    }
  }
  if (!transcricoes.length) ausente('transcricao-claude', '<sessão>.jsonl', 0, join(o.casaDoClaude, 'projects'))
  else if (!respostas.total) ausente('transcricao-claude', 'type "assistant"', transcricoes.length, transcricoes[0])
  fechar(respostas)

  const metas = contador('meta-subagente')
  for (const arquivo of recentes(claude.metas, limite.metas)) {
    metas.arquivo()
    const lido = lerJson(arquivo)
    if (lido.ok) metas.item(faltasNoMetaDoSubagente(lido.valor), arquivo)
  }
  fechar(metas, metas.arquivos ? null : 'nenhum subagente nas transcrições desta máquina')

  const journal = contador('journal-workflow')
  let resultados = 0
  const journals = recentes(claude.journals, limite.journals)
  for (const arquivo of journals) {
    journal.arquivo()
    for (const j of linhasJson(arquivo)) {
      journal.item(faltasNaLinhaDoJournal(j), arquivo)
      if ((j as { type?: unknown } | null)?.type === 'result') resultados += 1
    }
  }
  if (journals.length && journal.total && !resultados) ausente('journal-workflow', 'type "result"', journals.length, journals[0])
  fechar(journal, journal.arquivos ? null : 'nenhum workflow nas transcrições desta máquina')

  // ---- daemon do Claude Code: jobs e `claude agents --json` ----
  const jobs = contador('job-daemon')
  const pastaDosJobs = join(o.casaDoClaude, 'jobs')
  for (const e of entradas(pastaDosJobs)) {
    if (!e.isDirectory()) continue
    const arquivo = join(pastaDosJobs, e.name, 'state.json')
    if (!tamanhoEMtime(arquivo).tamanho) continue
    jobs.arquivo()
    const lido = lerJson(arquivo)
    if (lido.ok) jobs.item(faltasNoJob(lido.valor), arquivo)
  }
  fechar(jobs, jobs.arquivos ? null : 'nenhum job em ~/.claude/jobs (nenhuma sessão foi para o segundo plano)')

  const agentes = contador('agents-daemon')
  const saida = o.agentes?.() ?? null
  if (saida !== null) {
    agentes.arquivo()
    let lista: unknown = null
    try {
      lista = JSON.parse(saida.slice(Math.max(0, saida.indexOf('['))))
    } catch {
      lista = null
    }
    if (!Array.isArray(lista)) agentes.item(['(lista)'], 'claude agents --json')
    else for (const item of lista) agentes.item(faltasNoAgenteDoDaemon(item), 'claude agents --json')
  }
  fechar(agentes, saida === null ? 'o claude agents --json não rodou' : null)

  // ---- Codex: session_meta, turn_context, token_count (consumo e cota) ----
  const todos = rolloutsDoCodex(o.casaDoCodex)
  const rollouts = recentes(todos, limite.rollouts)
  const sessao = contador('session-meta-codex')
  const turnos = contador('turn-context-codex')
  const tokens = contador('token-count-codex')
  const cota = contador('rate-limits-codex')
  for (const arquivo of rollouts) {
    for (const c of [sessao, turnos, tokens, cota]) c.arquivo()
    const linhas = linhasJson(arquivo) as { type?: unknown; payload?: { type?: unknown } }[]
    const primeira = linhas[0]
    if (primeira?.type === 'session_meta') sessao.item(faltasNoSessionMeta(primeira.payload), arquivo)
    else sessao.item(['type "session_meta" na primeira linha'], arquivo)
    for (const j of linhas) {
      if (j?.type === 'turn_context') turnos.item(faltasNoTurnContext(j.payload), arquivo)
      if (j?.type === 'event_msg' && j.payload?.type === 'token_count') {
        tokens.item(faltasNoTokenCount(j.payload), arquivo)
        cota.item(faltasNoRateLimitsDoCodex(j.payload), arquivo)
      }
    }
  }
  const semCodex = existe(join(o.casaDoCodex, 'sessions')) ? null : 'sem ~/.codex/sessions nesta máquina'
  if (!semCodex && !rollouts.length) ausente('token-count-codex', 'rollout-*.jsonl', 0, join(o.casaDoCodex, 'sessions'))
  if (rollouts.length && !turnos.total) ausente('turn-context-codex', 'type "turn_context"', rollouts.length, rollouts[0])
  if (rollouts.length && !tokens.total) ausente('token-count-codex', 'payload.type "token_count"', rollouts.length, rollouts[0])
  for (const c of [sessao, turnos, tokens, cota]) fechar(c, semCodex)

  return { problemas, conferidos }
}

/**
 * Formatos que o app lê e que esta conferência não lê, e por quê (o slice U4 registra a decisão). A statusline e o
 * evento de gancho chegam pelo stdin de cada sessão e não ficam em disco; o `/usage` do agy vai à rede e, numa versão
 * que o trate como prompt, gasta cota; as transcrições lidas pelo "Trazer para o app" são as mesmas `<sessão>.jsonl`.
 */
export const FORA_DA_CONFERENCIA = [
  'statusline do Claude Code (rate_limits e context_window): chega pelo stdin da sessão, não fica em disco; o app avisa ao receber (U4), um aviso para a cota e outro para o contexto usado, e o teste usa as amostras de __fixtures__',
  'evento de gancho (hook_event_name, tool_name, agent_id): chega pelo stdin, não fica em disco; coberto pela amostra test/amostras/ganchos-subagentes.json',
  'resposta do agy -p /usage: consulta a rede e, numa versão que a trate como prompt, gasta cota; coberta por __fixtures__/agy-usage.json, e o chip já diz "a consulta falhou" em vez de zero',
  'transcrições lidas pelo "Trazer para o app" (orca/identificar.ts, orca/transcricao.ts): são as mesmas <sessão>.jsonl, só os blocos de texto do usuário e do assistente'
] as const
