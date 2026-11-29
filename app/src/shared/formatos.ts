// Formatos internos do Claude Code e do Codex que o app lê (U4, R6 e P7). Cada conferência recebe o objeto já lido e
// devolve os campos que faltam (lista vazia: formato reconhecido). As mesmas regras servem ao aceite, que lê os
// arquivos reais desta máquina (`npm run aceite -- formatos`), e às leituras do app, que avisam no rodapé quando um
// formato não é reconhecido, em vez de mostrar zero. Regras conferidas em 26/11/2026 contra os arquivos desta máquina:
// 8.541 respostas do Claude, 926 `token_count` do Codex, 389 `.meta.json`, 4 journals de workflow, 9 jobs do daemon e
// 19 linhas do `claude agents --json`, todos reconhecidos. Só o que o app usa entra: campo novo não é aviso.

export type Formato =
  | 'transcricao-claude'
  | 'token-count-codex'
  | 'rate-limits-codex'
  | 'turn-context-codex'
  | 'session-meta-codex'
  | 'statusline'
  | 'statusline-contexto'
  | 'meta-subagente'
  | 'journal-workflow'
  | 'job-daemon'
  | 'agents-daemon'

/** Nome do formato (onde ele mora) e o que o app deixa de mostrar direito quando não o reconhece. */
export const FORMATOS: Record<Formato, { nome: string; efeito: string }> = {
  'transcricao-claude': { nome: 'transcrição do Claude Code (<sessão>.jsonl, linha "assistant")', efeito: 'o consumo do Claude pode aparecer menor ou zerado' },
  'token-count-codex': { nome: 'sessão do Codex (rollout-*.jsonl, evento token_count)', efeito: 'o consumo do Codex pode aparecer menor ou zerado' },
  'rate-limits-codex': { nome: 'cota do Codex (rate_limits do token_count)', efeito: 'a cota do Codex fica sem dado' },
  'turn-context-codex': { nome: 'modelo do Codex (turn_context do rollout-*.jsonl)', efeito: 'o custo do Codex fica sem preço' },
  'session-meta-codex': { nome: 'começo da sessão do Codex (session_meta do rollout-*.jsonl)', efeito: 'o worker do Codex não é ligado à task' },
  statusline: { nome: 'statusline do Claude Code (rate_limits)', efeito: 'a cota do Claude fica sem dado' },
  'statusline-contexto': { nome: 'statusline do Claude Code (context_window)', efeito: 'o Fluxo e o painel ficam sem o contexto usado por sessão' },
  'meta-subagente': { nome: 'subagente do Claude Code (agent-<id>.meta.json)', efeito: 'o Fluxo mostra o subagente sem tipo nem descrição' },
  'journal-workflow': { nome: 'journal de workflow (subagents/workflows/wf_*/journal.jsonl)', efeito: 'agente de workflow que terminou continua como trabalhando' },
  'job-daemon': { nome: 'job do daemon do Claude Code (~/.claude/jobs/<id>/state.json)', efeito: 'o app não percebe a sessão que foi para o segundo plano' },
  'agents-daemon': { nome: 'lista do daemon (claude agents --json)', efeito: 'o app não sabe quais sessões rodam em segundo plano' }
}

type Objeto = Record<string, unknown>

const objeto = (v: unknown): Objeto | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Objeto) : null)
const numero = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v)
const texto = (v: unknown): boolean => typeof v === 'string'

/** Campos de `o` (com o prefixo `onde`) que não são número. */
const semNumero = (o: Objeto, onde: string, campos: string[]): string[] => campos.filter((c) => !numero(o[c])).map((c) => `${onde}${c}`)

/**
 * Linha `type: "assistant"` da transcrição do Claude Code (a que `respostaDoClaude` soma). A de modelo `<synthetic>`
 * (erro de API, aviso do próprio Claude Code) não tem uso e não é conferida. `cache_creation.ephemeral_1h_input_tokens`
 * só é exigido quando `cache_creation` existe: transcrição antiga, de antes do cache de 1 h, não traz o objeto.
 */
export function faltasNaRespostaDoClaude(linha: unknown): string[] {
  const l = objeto(linha)
  if (!l) return ['(linha)']
  const m = objeto(l.message)
  if (!m) return ['message']
  if (!texto(m.model)) return ['message.model']
  if (m.model === '<synthetic>') return []
  const faltas: string[] = []
  if (!texto(m.id) && !texto(l.uuid)) faltas.push('message.id')
  if (!texto(l.timestamp)) faltas.push('timestamp')
  const u = objeto(m.usage)
  if (!u) return [...faltas, 'message.usage']
  faltas.push(...semNumero(u, 'message.usage.', ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']))
  const criacao = objeto(u.cache_creation)
  if (criacao && !numero(criacao.ephemeral_1h_input_tokens)) faltas.push('message.usage.cache_creation.ephemeral_1h_input_tokens')
  return faltas
}

/**
 * `payload` do evento `token_count` do Codex, parte do consumo. `info: null` é normal (o primeiro evento da sessão,
 * antes de qualquer resposta); a chave sumida não.
 */
export function faltasNoTokenCount(payload: unknown): string[] {
  const p = objeto(payload)
  if (!p) return ['payload']
  if (!('info' in p)) return ['payload.info']
  if (p.info === null) return []
  const info = objeto(p.info)
  if (!info) return ['payload.info']
  const total = objeto(info.total_token_usage)
  if (!total) return ['payload.info.total_token_usage']
  return semNumero(total, 'payload.info.total_token_usage.', ['input_tokens', 'cached_input_tokens', 'output_tokens'])
}

/** Uma janela do `rate_limits` do Codex: uso, tamanho e reset, em qualquer das formas que `cotaDoCodex` aceita. */
function faltasNaJanelaDoCodex(j: Objeto, onde: string): string[] {
  const faltas: string[] = []
  if (!numero(j.used_percent)) faltas.push(`${onde}.used_percent`)
  if (!numero(j.window_minutes) && !numero(j.window_duration_mins)) faltas.push(`${onde}.window_minutes`)
  if (!numero(j.resets_at) && !numero(j.resets_in_seconds)) faltas.push(`${onde}.resets_at`)
  return faltas
}

/**
 * `payload` do `token_count`, parte da cota. Limite de outro produto (`limit_id` diferente de "codex", como o
 * "premium", que vem com as janelas nulas) não é lido e não é conferido. Janela nula é "não informada"; as duas
 * chaves sumidas, não.
 */
export function faltasNoRateLimitsDoCodex(payload: unknown): string[] {
  const p = objeto(payload)
  if (!p) return ['payload']
  if (!('rate_limits' in p)) return ['payload.rate_limits']
  if (p.rate_limits === null) return []
  const r = objeto(p.rate_limits)
  if (!r) return ['payload.rate_limits']
  if (texto(r.limit_id) && r.limit_id && r.limit_id !== 'codex') return []
  if (!('primary' in r) && !('secondary' in r)) return ['payload.rate_limits.primary']
  const faltas: string[] = []
  for (const chave of ['primary', 'secondary']) {
    const j = objeto(r[chave])
    if (j) faltas.push(...faltasNaJanelaDoCodex(j, `payload.rate_limits.${chave}`))
  }
  return faltas
}

/** `payload` do `turn_context` do Codex: o modelo em uso, que decide o preço. */
export function faltasNoTurnContext(payload: unknown): string[] {
  const p = objeto(payload)
  if (!p) return ['payload']
  return texto(p.model) ? [] : ['payload.model']
}

/** `payload` do `session_meta`, primeira linha do arquivo de sessão do Codex: id, pasta e hora. */
export function faltasNoSessionMeta(payload: unknown): string[] {
  const p = objeto(payload)
  if (!p) return ['payload']
  return ['id', 'cwd', 'timestamp'].filter((c) => !texto(p[c])).map((c) => `payload.${c}`)
}

/**
 * `rate_limits` da statusline do Claude Code. Ausente é normal (começo da sessão, conta de API) e não chega aqui.
 * Presente, precisa de ao menos uma das janelas, e cada uma com uso e reset.
 */
export function faltasNaStatusline(rateLimits: unknown): string[] {
  const r = objeto(rateLimits)
  if (!r) return ['rate_limits']
  if (!('five_hour' in r) && !('seven_day' in r)) return ['rate_limits.five_hour']
  const faltas: string[] = []
  for (const chave of ['five_hour', 'seven_day']) {
    const j = objeto(r[chave])
    if (j) faltas.push(...semNumero(j, `rate_limits.${chave}.`, ['used_percentage', 'resets_at']))
  }
  return faltas
}

/**
 * `context_window` da statusline do Claude Code, como o `statusline.cjs` repassa: o tamanho da janela e o percentual
 * usado. O bloco vem em toda statusline; `used_percentage` nulo é normal (antes da primeira resposta, depois de um
 * /clear). O bloco sumido, ou um dos dois campos sumido, não.
 */
export function faltasNoContextoDaStatusline(contextWindow: unknown): string[] {
  const c = objeto(contextWindow)
  if (!c) return ['context_window']
  const faltas: string[] = []
  if (!numero(c.used_percentage) && c.used_percentage !== null) faltas.push('context_window.used_percentage')
  if (!numero(c.context_window_size)) faltas.push('context_window.context_window_size')
  return faltas
}

/** `agent-<id>.meta.json`: tipo e descrição do subagente. `finished` não entra: os de workflow não o têm. */
export function faltasNoMetaDoSubagente(meta: unknown): string[] {
  const m = objeto(meta)
  if (!m) return ['(arquivo)']
  return ['agentType', 'description'].filter((c) => !texto(m[c]))
}

/** Linha do `journal.jsonl` de um workflow: o tipo, e o agente de cada resultado (é o que diz quem terminou). */
export function faltasNaLinhaDoJournal(linha: unknown): string[] {
  const l = objeto(linha)
  if (!l) return ['(linha)']
  if (!texto(l.type)) return ['type']
  return l.type === 'result' && !texto(l.agentId) ? ['agentId'] : []
}

/** `~/.claude/jobs/<id>/state.json`: o que `lerJobDe` usa para reconhecer o `/bg` de um terminal. */
export function faltasNoJob(state: unknown): string[] {
  const s = objeto(state)
  if (!s) return ['(arquivo)']
  return ['template', 'sessionId', 'cwd'].filter((c) => !texto(s[c]))
}

/** Uma linha do `claude agents --json`. O `id` curto só vem nas de segundo plano; `state` ou `status`, um dos dois. */
export function faltasNoAgenteDoDaemon(item: unknown): string[] {
  const a = objeto(item)
  if (!a) return ['(item)']
  const faltas = ['sessionId', 'kind', 'cwd'].filter((c) => !texto(a[c]))
  if (!texto(a.state) && !texto(a.status)) faltas.push('state')
  return faltas
}

// ---- aviso no app ----

/** Um formato que a leitura em uso não reconheceu: o que faltou, quantas vezes e onde foi a última. */
export type AvisoDeFormato = {
  formato: Formato
  /** Campos que faltaram (a união das vezes em que o formato não foi reconhecido). */
  campos: string[]
  vezes: number
  /** Arquivo (ou terminal) da última vez. */
  origem: string | null
  vistoEm: number
}

/** Formatos de que sai o consumo de uma task: não reconhecidos, o painel da task marca o número como suspeito. */
export const FORMATOS_DO_CONSUMO: readonly Formato[] = ['transcricao-claude', 'token-count-codex', 'turn-context-codex']

export const avisosDoConsumo = (avisos: AvisoDeFormato[] | null | undefined): AvisoDeFormato[] =>
  (avisos ?? []).filter((a) => FORMATOS_DO_CONSUMO.includes(a.formato))

/** "transcrição do Claude Code (...) sem message.usage: o consumo do Claude pode aparecer menor ou zerado". */
export function textoDoAviso(a: AvisoDeFormato): string {
  const f = FORMATOS[a.formato]
  return `${f.nome} sem ${a.campos.join(', ')}: ${f.efeito}`
}

/** Dica completa do aviso no rodapé: um formato por parágrafo, com a origem e o que fazer. */
export function dicaDosAvisos(avisos: AvisoDeFormato[]): string {
  const linhas = avisos.map((a) => `• ${textoDoAviso(a)} (${a.vezes} ${a.vezes === 1 ? 'vez' : 'vezes'}${a.origem ? `; última em ${a.origem}` : ''})`)
  return [
    'O Claude Code ou o Codex mudou um formato que o app lê:',
    ...linhas,
    'Os números afetados podem estar errados. Confira com "npm run aceite -- formatos" na pasta app do orquestrador.'
  ].join('\n')
}
