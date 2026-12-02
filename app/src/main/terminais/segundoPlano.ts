// Segundo plano do Claude Code (`/background`, `/bg`, `claude --bg`): a conversa sai do terminal e passa a rodar no
// daemon do Claude Code, com outro id de sessão. O app percebe pelo daemon (o state.json do job em ~/.claude/jobs e o
// `claude agents --json`), nunca só por "o id mudou": o /clear e as sessões "spare" que o daemon pré-aquece (e que
// herdam o terminal, com os ganchos do app) também trocam o id.
import { execFile } from 'node:child_process'
import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { mensagemDeAgenteAusente } from '@shared/ferramentas'
import { ambienteLimpo, comandoDeAbertura } from './gerente'

/** O que interessa do `~/.claude/jobs/<id curto>/state.json`. */
export type JobDoDaemon = {
  template: string | null
  sessionId: string | null
  resumeSessionId: string | null
  cwd: string | null
  /** O job nasceu de uma sessão interativa (o `/bg` digitado num terminal). */
  interactiveLineage: boolean
}

/** Uma linha do `claude agents --json`. `id` é o id curto que o `claude stop` aceita (só nas de segundo plano). */
export type AgenteDoDaemon = { id: string | null; sessionId: string; kind: string; state: string | null; cwd: string | null }

export type SaidaDoComando = { codigo: number | null; saida: string }

export type Daemon = {
  /** Job do daemon com este id de sessão, ou nulo (não existe, ilegível). */
  lerJob(claudeSessionId: string): JobDoDaemon | null
  /** As sessões que o `claude agents --json` lista agora. Nulo: o comando falhou e não dá para saber. */
  agentes(): Promise<AgenteDoDaemon[] | null>
  /** `claude stop <id curto>`: para a sessão de segundo plano; a conversa fica guardada. */
  parar(idCurto: string): Promise<SaidaDoComando>
}

/** O daemon nomeia o job pelos 8 primeiros caracteres do id da sessão (`daemonShort`). */
export const idCurto = (claudeSessionId: string): string => claudeSessionId.slice(0, 8)

const ID_DE_SESSAO = /^[0-9a-f][0-9a-f-]{7,63}$/i

const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor ? valor : null)

/** Mesma pasta no Windows: sem diferença de maiúsculas, barras ou barra final. */
export function mesmaPasta(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const normal = (p: string) => resolve(p).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? normal(a).toLowerCase() === normal(b).toLowerCase() : normal(a) === normal(b)
}

export function lerJobDe(casa: string, claudeSessionId: string): JobDoDaemon | null {
  if (!ID_DE_SESSAO.test(claudeSessionId)) return null
  try {
    const bruto = JSON.parse(readFileSync(join(casa, 'jobs', idCurto(claudeSessionId), 'state.json'), 'utf8')) as Record<string, unknown>
    if (!bruto || typeof bruto !== 'object') return null
    return {
      template: texto(bruto.template),
      sessionId: texto(bruto.sessionId),
      resumeSessionId: texto(bruto.resumeSessionId),
      cwd: texto(bruto.cwd),
      interactiveLineage: bruto.interactiveLineage === true
    }
  } catch {
    return null
  }
}

/** Só o fim da transcrição: a marca do handoff é das últimas linhas, e a transcrição pode ter dezenas de MB. */
const FIM_DA_TRANSCRICAO = 256 * 1024

function fimDoArquivo(arquivo: string): string | null {
  let fd: number | null = null
  try {
    fd = openSync(arquivo, 'r')
    const tamanho = fstatSync(fd).size
    const quanto = Math.min(tamanho, FIM_DA_TRANSCRICAO)
    const buffer = Buffer.alloc(quanto)
    readSync(fd, buffer, 0, quanto, tamanho - quanto)
    return buffer.toString('utf8')
  } catch {
    return null
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

/**
 * A sessão `de` passou para o segundo plano com outro id: o Claude Code grava no fim da transcrição antiga
 * `{"type":"continued-in","sessionId":"<de>","continuedInSessionId":"<novo>"}` (visto na C-b09190; o /clear não grava
 * essa marca). Devolve o id novo, ou nulo.
 */
export function continuacaoDe(pastaDasTranscricoes: string, de: string): string | null {
  if (!ID_DE_SESSAO.test(de)) return null
  const fim = fimDoArquivo(join(pastaDasTranscricoes, `${de}.jsonl`))
  if (!fim) return null
  let achado: string | null = null
  for (const linha of fim.split('\n')) {
    if (!linha.includes('"continued-in"')) continue
    try {
      const l = JSON.parse(linha) as Record<string, unknown>
      const novo = texto(l.continuedInSessionId)
      if (l.type === 'continued-in' && l.sessionId === de && novo && ID_DE_SESSAO.test(novo) && novo !== de) achado = novo
    } catch {
      // linha cortada no começo do pedaço lido
    }
  }
  return achado
}

/** Segue as marcas `continued-in` a partir de `de` (até 5 saltos): o id em que a conversa está agora. */
export function idAtualPelasTranscricoes(pastaDasTranscricoes: string, de: string): string {
  let atual = de
  const vistos = new Set([de])
  for (let i = 0; i < 5; i += 1) {
    const proximo = continuacaoDe(pastaDasTranscricoes, atual)
    if (!proximo || vistos.has(proximo)) break
    vistos.add(proximo)
    atual = proximo
  }
  return atual
}

/**
 * O id novo é o `/bg` deste terminal? Exige o job "bg" do daemon com esse id, na pasta do terminal, e ligado à
 * sessão anterior: pela marca `continued-in` da transcrição antiga ou, sem ela, por ter nascido de uma sessão
 * interativa. Sessão "spare" do daemon (pré-aquecida, sem job) e /clear (sem job) não passam.
 */
export function ehSegundoPlanoDoTerminal(job: JobDoDaemon | null, novo: string, pasta: string, continuouEm: string | null): boolean {
  if (!job || job.template !== 'bg') return false
  if (job.sessionId !== novo && job.resumeSessionId !== novo) return false
  if (!mesmaPasta(job.cwd, pasta)) return false
  return continuouEm === novo || job.interactiveLineage
}

const TERMINADOS = new Set(['done', 'failed', 'stopped', 'killed', 'exited', 'settled'])

/** A sessão roda em segundo plano agora: o `claude agents` a lista como background e ela não terminou. */
export function emSegundoPlano(agentes: AgenteDoDaemon[], claudeSessionId: string): AgenteDoDaemon | null {
  return agentes.find((a) => a.kind === 'background' && a.sessionId === claudeSessionId && !TERMINADOS.has(a.state ?? '')) ?? null
}

/** A lista do `claude agents --json`; nulo se a saída não for uma lista. */
export function lerAgentes(saida: string): AgenteDoDaemon[] | null {
  let bruto: unknown
  try {
    bruto = JSON.parse(saida.slice(saida.indexOf('[')))
  } catch {
    return null
  }
  if (!Array.isArray(bruto)) return null
  return bruto
    .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object' && typeof (a as Record<string, unknown>).sessionId === 'string')
    .map((a) => ({ id: texto(a.id), sessionId: a.sessionId as string, kind: String(a.kind ?? ''), state: texto(a.state) ?? texto(a.status), cwd: texto(a.cwd) }))
}

export type ExecutarComando = (comando: string, argumentos: string[], limiteMs: number) => Promise<SaidaDoComando>

/** O processo de verdade: sem janela, sem as variáveis do canal do app, com saída e erro juntos, e prazo. */
export const executarComando: ExecutarComando = (comando, argumentos, limiteMs) =>
  new Promise((resolver) => {
    const { arquivo, argumentos: args } = comandoDeAbertura(comando, argumentos)
    const env = ambienteLimpo(process.env, {})
    for (const chave of Object.keys(env)) if (/^ORQ_APP_/i.test(chave)) delete env[chave]
    execFile(arquivo, args, { env, windowsHide: true, timeout: limiteMs, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }, (erro, stdout, stderr) => {
      const saida = [stdout, stderr].filter(Boolean).join('\n').trim()
      if (!erro) return resolver({ codigo: 0, saida })
      const codigo = typeof (erro as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? ((erro as unknown as { code: number }).code) : null
      resolver({ codigo, saida: saida || erro.message })
    })
  })

const LIMITE_DO_AGENTS_MS = 20_000
const LIMITE_DO_STOP_MS = 30_000

/** Daemon do Claude Code de verdade: lê `~/.claude/jobs` e roda o `claude` instalado. */
export function criarDaemon(opcoes: { claude: () => string | null; casa?: string; executar?: ExecutarComando }): Daemon {
  const casa = opcoes.casa ?? join(homedir(), '.claude')
  const executar = opcoes.executar ?? executarComando
  return {
    lerJob: (claudeSessionId) => lerJobDe(casa, claudeSessionId),
    async agentes() {
      const claude = opcoes.claude()
      if (!claude) return null
      const r = await executar(claude, ['agents', '--json'], LIMITE_DO_AGENTS_MS)
      return r.codigo === 0 ? lerAgentes(r.saida) : null
    },
    async parar(id) {
      const claude = opcoes.claude()
      if (!claude) return { codigo: null, saida: mensagemDeAgenteAusente('claude') }
      if (!/^[0-9a-z-]{4,64}$/i.test(id)) return { codigo: null, saida: `id de sessão inválido: ${id}` }
      return executar(claude, ['stop', id], LIMITE_DO_STOP_MS)
    }
  }
}
