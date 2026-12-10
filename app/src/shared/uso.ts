// Tracker de uso (frente 6): tipos e regras puras. Consumo das transcrições do Claude Code e dos arquivos de sessão
// do Codex (Decisões 50, 53, 54 e 56); cota pela statusline e pelo `rate_limits` do Codex (Decisões 55 a 58); a
// semana do Fable pelo endpoint OAuth (D-003).
// Os dois lados (processo de fundo e telas) leem este arquivo.
import { type AvisoDeFormato, avisosDoConsumo } from './formatos'
import { chaveDePreco, custoDe, modeloBase } from './precos'

/**
 * Tokens somados. Um tipo só para Claude e Codex (as somas de uma task juntam os dois):
 * - Claude: `entrada` = input_tokens, `cacheLido` = cache_read, `cacheGravado5m`/`cacheGravado1h` = cache_creation;
 * - Codex: `entrada` = input − cached_input (no Codex o cache está dentro da entrada), `cacheLido` = cached_input,
 *   `saida` = output_tokens; `raciocinio` = reasoning_output_tokens, que já está dentro da saída (só informativo).
 */
export type Tokens = { entrada: number; saida: number; cacheLido: number; cacheGravado5m: number; cacheGravado1h: number; raciocinio: number }

export const CAMPOS_DE_TOKENS = ['entrada', 'saida', 'cacheLido', 'cacheGravado5m', 'cacheGravado1h', 'raciocinio'] as const

export const zero = (): Tokens => ({ entrada: 0, saida: 0, cacheLido: 0, cacheGravado5m: 0, cacheGravado1h: 0, raciocinio: 0 })

export function somar(a: Tokens, b: Tokens): Tokens {
  const r = zero()
  for (const c of CAMPOS_DE_TOKENS) r[c] = a[c] + b[c]
  return r
}

/** Campo a campo, o quanto `novo` passa do já contado (nunca negativo). */
export function diferencaPositiva(novo: Tokens, contado: Tokens): Tokens {
  const r = zero()
  for (const c of CAMPOS_DE_TOKENS) r[c] = Math.max(0, novo[c] - contado[c])
  return r
}

export function maior(a: Tokens, b: Tokens): Tokens {
  const r = zero()
  for (const c of CAMPOS_DE_TOKENS) r[c] = Math.max(a[c], b[c])
  return r
}

export const ehZero = (t: Tokens): boolean => CAMPOS_DE_TOKENS.every((c) => t[c] === 0)

/** Total de tokens processados (o raciocínio já está na saída). */
export const totalDeTokens = (t: Tokens): number => t.entrada + t.saida + t.cacheLido + t.cacheGravado5m + t.cacheGravado1h

/** Entrada total de uma resposta (decide a faixa de contexto longo do preço). */
export const entradaTotal = (t: Tokens): number => t.entrada + t.cacheLido + t.cacheGravado5m + t.cacheGravado1h

export type PorModelo = Record<string, Tokens>

export function somarNoModelo(porModelo: PorModelo, modelo: string, t: Tokens): void {
  porModelo[modelo] = somar(porModelo[modelo] ?? zero(), t)
}

export function juntarModelos(a: PorModelo, b: PorModelo): PorModelo {
  const r: PorModelo = { ...a }
  for (const [m, t] of Object.entries(b)) somarNoModelo(r, m, t)
  return r
}

export const totalDosModelos = (p: PorModelo): Tokens => Object.values(p).reduce(somar, zero())

// ---- respostas do Claude (M1, M3, M6) ----

/** Resposta compacta: `modelo` já é a chave de preço (com "|longo" na faixa longa). `hash` identifica a resposta. */
export type RespostaLida = { hash: string; ts: number; modelo: string; tokens: Tokens }

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

/** FNV-1a de 64 bits, 16 hex: guarda a chave da resposta sem guardar o texto dela (Decisão 53). */
export function hashCurto(texto: string): string {
  let h = 0xcbf29ce484222325n
  for (let i = 0; i < texto.length; i += 1) {
    h ^= BigInt(texto.charCodeAt(i))
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return h.toString(16).padStart(16, '0')
}

/** `message.id` + `requestId`; sem `requestId`, `message.id`; sem os dois, `uuid` (M3). */
export function chaveDaResposta(l: { message?: { id?: unknown }; requestId?: unknown; uuid?: unknown }): string | null {
  const id = typeof l?.message?.id === 'string' && l.message.id ? l.message.id : null
  if (id) return typeof l.requestId === 'string' && l.requestId ? `msg:${id}:${l.requestId}` : `msg:${id}`
  return typeof l?.uuid === 'string' && l.uuid ? `uuid:${l.uuid}` : null
}

/** Linha da transcrição → resposta, ou nulo (não é resposta do assistente, é `<synthetic>`, ou não tem chave). */
export function respostaDoClaude(linha: unknown): RespostaLida | null {
  const l = linha as { type?: unknown; timestamp?: unknown; message?: { model?: unknown; usage?: Record<string, unknown> } } | null
  if (!l || typeof l !== 'object' || l.type !== 'assistant') return null
  const modelo = typeof l.message?.model === 'string' ? l.message.model : ''
  if (!modelo || modelo === '<synthetic>') return null
  const chave = chaveDaResposta(l as never)
  if (!chave) return null
  const u = l.message?.usage ?? {}
  const gravado = n(u.cache_creation_input_tokens)
  const umaHora = Math.min(n((u.cache_creation as Record<string, unknown> | undefined)?.ephemeral_1h_input_tokens), gravado)
  const tokens: Tokens = { entrada: n(u.input_tokens), saida: n(u.output_tokens), cacheLido: n(u.cache_read_input_tokens), cacheGravado5m: gravado - umaHora, cacheGravado1h: umaHora, raciocinio: 0 }
  return { hash: hashCurto(chave), ts: Date.parse(String(l.timestamp)) || 0, modelo: chaveDePreco(modelo, entradaTotal(tokens)), tokens }
}

// ---- Codex (M9, Decisão 56) ----

/** Totais acumulados do `total_token_usage` do Codex, crus. */
export type TotaisDoCodex = { entrada: number; emCache: number; saida: number; raciocinio: number }

export function totaisDoCodex(u: unknown): TotaisDoCodex | null {
  if (!u || typeof u !== 'object') return null
  const o = u as Record<string, unknown>
  return { entrada: n(o.input_tokens), emCache: n(o.cached_input_tokens), saida: n(o.output_tokens), raciocinio: n(o.reasoning_output_tokens) }
}

/**
 * Diferença entre o total atual e o anterior. Compactação (F16): o acumulado cai; nada conta e o atual vira a base.
 * O mesmo total repetido (evento reenviado) dá zero.
 */
export function deltaDoCodex(anterior: TotaisDoCodex | null, atual: TotaisDoCodex): { soma: Tokens; base: TotaisDoCodex } {
  const a = anterior ?? { entrada: 0, emCache: 0, saida: 0, raciocinio: 0 }
  const d = { entrada: atual.entrada - a.entrada, emCache: atual.emCache - a.emCache, saida: atual.saida - a.saida, raciocinio: atual.raciocinio - a.raciocinio }
  if (Object.values(d).some((v) => v < 0)) return { soma: zero(), base: atual }
  return { soma: { ...zero(), entrada: Math.max(0, d.entrada - d.emCache), cacheLido: d.emCache, saida: d.saida, raciocinio: d.raciocinio }, base: atual }
}

// ---- cota (M8 a M11, Decisões 55 a 58) ----

/** `agy`: Antigravity, lido pelo `agy -p /usage` (task codex-e-antigravity-modelos-uso-e-reset). */
export type Provedor = 'claude' | 'codex' | 'agy'

/** Leitura crua de uma janela: o número, ou "a fonte respondeu sem esta janela". */
export type LeituraDeJanela = { tipo: 'valor'; usadoPct: number; zeraEm: number; lidaEm: number } | { tipo: 'naoInformada'; lidaEm: number }

/** Última leitura de cota de uma conta. É o que fica gravado em `uso.json` e vai no retrato (contrato da frente 7). */
export type LeituraDeCota = {
  provedor: Provedor
  /** `claude:<pasta de configuração>`, `codex:<CODEX_HOME>` (Decisão 58) ou `agy` (a conta em que o agy está logado). */
  conta: string
  plano: string | null
  lidaEm: number
  fonte: 'statusline' | 'codex' | 'agy'
  /** Terminal da statusline, arquivo do Codex ou versão do agy que deu a leitura. */
  origem: string | null
  cincoHoras: LeituraDeJanela
  semana: LeituraDeJanela
}

/** Os três últimos são só do Fable (D-003). */
export type MotivoSemDado = 'sem-leitura' | 'nao-informou' | 'zerou' | 'sem-node' | 'sem-login' | 'token-vencido' | 'limite' | MotivoDoAgy

/** O que a tela mostra de uma janela (Decisão 57). "Sem dado" é um estado, nunca 0%. */
export type JanelaDeCota = { tipo: 'valor'; usadoPct: number; zeraEm: number; lidaEm: number } | { tipo: 'semDado'; motivo: MotivoSemDado; zerouEm?: number }

export function janelaNaTela(l: LeituraDeJanela | null | undefined, agora: number): JanelaDeCota {
  if (!l) return { tipo: 'semDado', motivo: 'sem-leitura' }
  if (l.tipo === 'naoInformada') return { tipo: 'semDado', motivo: 'nao-informou' }
  if (l.zeraEm <= agora) return { tipo: 'semDado', motivo: 'zerou', zerouEm: l.zeraEm }
  return { tipo: 'valor', usadoPct: l.usadoPct, zeraEm: l.zeraEm, lidaEm: l.lidaEm }
}

export type CotaDaConta = { provedor: Provedor; conta: string | null; plano: string | null; lidaEm: number | null; cincoHoras: JanelaDeCota; semana: JanelaDeCota }

/** A cota de um provedor na tela: a conta com a leitura mais recente; sem nenhuma, "sem dado". */
export function cotaNaTela(leituras: LeituraDeCota[], provedor: Provedor, agora: number, semNode = false): CotaDaConta {
  const l = leituras.filter((x) => x.provedor === provedor).sort((a, b) => b.lidaEm - a.lidaEm)[0]
  if (!l) {
    const motivo: MotivoSemDado = provedor === 'claude' && semNode ? 'sem-node' : 'sem-leitura'
    return { provedor, conta: null, plano: null, lidaEm: null, cincoHoras: { tipo: 'semDado', motivo }, semana: { tipo: 'semDado', motivo } }
  }
  return { provedor, conta: l.conta, plano: l.plano, lidaEm: l.lidaEm, cincoHoras: janelaNaTela(l.cincoHoras, agora), semana: janelaNaTela(l.semana, agora) }
}

const normalizarPasta = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** Conta do Claude pela pasta de configuração da sessão; a padrão (`~/.claude`) com o mesmo nome em qualquer forma. */
export function contaDoClaude(configDir: string | null | undefined, casa: string): string {
  const pasta = configDir ? normalizarPasta(configDir) : ''
  return !pasta || pasta === normalizarPasta(`${casa}/.claude`) ? 'claude:~/.claude' : `claude:${pasta}`
}

export function contaDoCodex(codexHome: string | null | undefined, casa: string): string {
  const pasta = codexHome ? normalizarPasta(codexHome) : ''
  return !pasta || pasta === normalizarPasta(`${casa}/.codex`) ? 'codex:~/.codex' : `codex:${pasta}`
}

const pct = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : null)
const epoch = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? (v < 1e12 ? v * 1000 : v) : null)

function janelaDaStatusline(j: unknown, agora: number): LeituraDeJanela {
  const o = j && typeof j === 'object' ? (j as Record<string, unknown>) : null
  const usado = pct(o?.used_percentage)
  const zera = epoch(o?.resets_at)
  return usado !== null && zera !== null ? { tipo: 'valor', usadoPct: usado, zeraEm: zera, lidaEm: agora } : { tipo: 'naoInformada', lidaEm: agora }
}

/**
 * Statusline recebida (Decisão 55). Sem o objeto `rate_limits` (início de sessão, conta de API): nada muda. Com
 * ele, cada janela presente vira leitura; ausente vira "a sessão não informou".
 */
export function lerStatusline(anterior: LeituraDeCota | null, conta: string, rateLimits: unknown, agora: number, terminal: string | null): LeituraDeCota | null {
  if (!rateLimits || typeof rateLimits !== 'object' || Array.isArray(rateLimits)) return anterior
  const r = rateLimits as Record<string, unknown>
  return {
    provedor: 'claude',
    conta,
    plano: anterior?.plano ?? null,
    lidaEm: agora,
    fonte: 'statusline',
    origem: terminal,
    cincoHoras: janelaDaStatusline(r.five_hour, agora),
    semana: janelaDaStatusline(r.seven_day, agora)
  }
}

/**
 * Contexto usado por uma sessão do Claude Code, pela statusline: `usadoPct` é o `context_window.used_percentage` (só a
 * entrada da resposta mais recente: input, cache gravado e cache lido) e `janela`, o `context_window_size` em tokens.
 */
export type ContextoDaSessao = { usadoPct: number; janela: number | null }

/**
 * O `context_window` repassado pelo `statusline.cjs`. Sem o bloco, ou com o percentual nulo (começo da sessão, antes
 * da primeira resposta, ou logo depois de um /clear): sem dado.
 */
export function contextoDaStatusline(contextWindow: unknown): ContextoDaSessao | null {
  const c = contextWindow && typeof contextWindow === 'object' && !Array.isArray(contextWindow) ? (contextWindow as Record<string, unknown>) : null
  const usado = pct(c?.used_percentage)
  if (usado === null) return null
  const janela = c?.context_window_size
  return { usadoPct: usado, janela: typeof janela === 'number' && Number.isFinite(janela) && janela > 0 ? janela : null }
}

/** "ctx 37%": o rótulo discreto do Fluxo e do painel. */
export const rotuloDoContexto = (c: ContextoDaSessao): string => `ctx ${Math.round(c.usadoPct)}%`

/** "37% da janela de 200 mil tokens usados na resposta mais recente": a dica do rótulo. */
export function dicaDoContexto(c: ContextoDaSessao): string {
  const janela = c.janela ? ` da janela de ${formatarTokens(c.janela)} tokens` : ' da janela de contexto'
  return `${Math.round(c.usadoPct)}%${janela} usados na resposta mais recente`
}

// ---- Antigravity (agy): cota pelo `agy -p /usage --output-format json`, como o Orca faz ----

/** Abaixo disto o agy não tem o comando /usage no modo `-p` (o Orca exige o mesmo). */
export const VERSAO_MINIMA_DO_AGY = '1.1.11'

/** Por que a última consulta ao agy não trouxe a cota. Nulo quando deu certo. */
export type MotivoDoAgy = 'sem-agy' | 'agy-antigo' | 'agy-sem-login' | 'agy-falhou' | 'agy-virou-prompt'

/**
 * Estado do leitor do agy (fica fora de `LeituraDeCota`: uma consulta que falha não apaga a última leitura boa, que
 * segue em `cotas`). `bloqueadaNaVersao`: nesta versão o `/usage` foi tratado como prompt (gastou cota); o app não
 * pergunta mais até o agy mudar de versão.
 */
export type EstadoDoAgy = { tentadaEm: number; motivo: MotivoDoAgy | null; versao: string | null; bloqueadaNaVersao: string | null }

/** "agy 1.5.16", "1.5.16" ou "v1.5.16 (abc)": o primeiro x.y.z. Nulo sem versão legível. */
export function versaoDoAgy(saida: string): string | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(saida)
  return m ? `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}` : null
}

/** A versão é a mínima ou mais nova (comparação numérica por parte). */
export function versaoAtende(versao: string, minima: string = VERSAO_MINIMA_DO_AGY): boolean {
  const a = versao.split('.').map(Number)
  const b = minima.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  return true
}

/** Saída do agy que diz "faça login" (as frases que o Orca reconhece). */
const SEM_LOGIN_DO_AGY = /not logged in|agy login|authentication required|unauthenticated|permission_denied|\b401\b|\b403\b/i

export type RespostaDoUsage = { tipo: 'cota'; cota: LeituraDeCota } | { tipo: 'erro'; motivo: Exclude<MotivoDoAgy, 'sem-agy' | 'agy-antigo'>; detalhe: string }

type BaldeDoAgy = { usadoPct: number; minutos: number; zeraEm: number }

/**
 * A resposta do `agy -p /usage --output-format json` (formato que o parser do Orca espera): a primeira linha que
 * começa com `{` e é JSON. `{ status: "SUCCESS", command: { name: "usage", data: { groups: [{ buckets: [{ id,
 * window: "5h" | "weekly", remaining_fraction, reset_time, disabled }] }] } } }`. Usado = (1 - remaining_fraction) * 100;
 * O /usage real (agy 1.5.16) traz `conversation_id: ""` e `num_turns: 0`: só vira prompt com id preenchido e sem `command`.
 * Reset em 1970 (grupo nunca usado) conta como sem horário.
 * 5 horas e semana: o balde de cada janela com mais uso (um por grupo de modelos). Resposta com `num_turns` ou
 * `conversation_id` é de um prompt, não do comando: a versão gasta cota com /usage e o app para de perguntar.
 */
export function cotaDoAgy(saida: string, erro: string, agora: number, versao: string | null): RespostaDoUsage {
  let json: Record<string, unknown> | null = null
  for (const linha of saida.split(/\r?\n/)) {
    const t = linha.trim()
    if (!t.startsWith('{')) continue
    try {
      const v = JSON.parse(t)
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        json = v as Record<string, unknown>
        break
      }
    } catch {
      // linha que começa com { mas não é JSON: a próxima
    }
  }
  const detalhe = (erro || saida).trim().split(/\r?\n/)[0]?.slice(0, 200) ?? ''
  if (!json) return { tipo: 'erro', motivo: SEM_LOGIN_DO_AGY.test(`${saida}\n${erro}`) ? 'agy-sem-login' : 'agy-falhou', detalhe }
  if ((typeof json.num_turns === 'number' && json.num_turns > 0) || (typeof json.conversation_id === 'string' && json.conversation_id !== '' && !json.command)) {
    return { tipo: 'erro', motivo: 'agy-virou-prompt', detalhe: 'o /usage foi respondido como prompt' }
  }
  if (json.status !== 'SUCCESS') {
    const texto = typeof json.error === 'string' ? json.error : JSON.stringify(json.error ?? json.status ?? '')
    return { tipo: 'erro', motivo: SEM_LOGIN_DO_AGY.test(texto) ? 'agy-sem-login' : 'agy-falhou', detalhe: texto.slice(0, 200) }
  }
  const comando = json.command && typeof json.command === 'object' ? (json.command as Record<string, unknown>) : null
  const dados = comando?.data && typeof comando.data === 'object' ? (comando.data as Record<string, unknown>) : null
  if (comando?.name !== 'usage' || !Array.isArray(dados?.groups)) return { tipo: 'erro', motivo: 'agy-falhou', detalhe: 'resposta sem command.data.groups' }
  const baldes: BaldeDoAgy[] = []
  for (const g of dados.groups as unknown[]) {
    const lista = g && typeof g === 'object' ? (g as { buckets?: unknown }).buckets : null
    if (!Array.isArray(lista)) continue
    for (const b of lista) {
      if (!b || typeof b !== 'object') continue
      const o = b as Record<string, unknown>
      const resta = o.remaining_fraction
      if (o.disabled === true || typeof o.id !== 'string' || typeof resta !== 'number' || !Number.isFinite(resta)) continue
      const minutos = o.window === 'weekly' ? 10_080 : o.window === '5h' ? 300 : 0
      const zera = instante(o.reset_time)
      if (!minutos || zera === null || zera <= 0) continue
      baldes.push({ usadoPct: Math.round(Math.min(100, Math.max(0, (1 - resta) * 100))), minutos, zeraEm: zera })
    }
  }
  const janela = (minutos: number): LeituraDeJanela => {
    const maior = baldes.filter((b) => b.minutos === minutos).sort((x, y) => y.usadoPct - x.usadoPct)[0]
    return maior ? { tipo: 'valor', usadoPct: maior.usadoPct, zeraEm: maior.zeraEm, lidaEm: agora } : { tipo: 'naoInformada', lidaEm: agora }
  }
  return {
    tipo: 'cota',
    cota: { provedor: 'agy', conta: 'agy', plano: null, lidaEm: agora, fonte: 'agy', origem: versao ? `agy ${versao}` : null, cincoHoras: janela(300), semana: janela(10_080) }
  }
}

/**
 * A cota do agy na tela: sem agy, versão velha, sem login ou bloqueado (o /usage virou prompt) vencem a leitura
 * guardada; uma consulta que só falhou deixa o último valor.
 */
export function cotaDoAgyNaTela(leituras: LeituraDeCota[], estado: EstadoDoAgy | null | undefined, agora: number): CotaDaConta {
  const cota = cotaNaTela(leituras, 'agy', agora)
  const motivo = estado?.motivo ?? null
  if (!motivo || (motivo === 'agy-falhou' && cota.lidaEm !== null)) return cota
  const janela: JanelaDeCota = { tipo: 'semDado', motivo }
  return { ...cota, cincoHoras: janela, semana: janela }
}

// ---- Fable (D-003): janela semanal do Fable lida de GET /api/oauth/usage ----

/** Por que a última consulta ao endpoint não trouxe o Fable. Nulo quando ela deu certo. */
export type MotivoDoFable = 'sem-login' | 'token-vencido' | 'limite' | 'falha'

/**
 * Estado da leitura do Fable de uma conta do Claude (a pasta de configuração do app). Fica fora de `LeituraDeCota`
 * para a statusline (que não traz o Fable) e o endpoint (que é só do Fable) não se apagarem. Nunca guarda o token.
 */
export type LeituraDoFable = {
  /** `claude:<pasta de configuração>` (Decisão 58). */
  conta: string
  /** Última janela lida; uma consulta que não deu certo não a apaga (a tela decide o que mostrar pelo `motivo`). */
  semana: LeituraDeJanela | null
  /** Última consulta (ou tentativa barrada antes da rede). */
  tentadaEm: number
  motivo: MotivoDoFable | null
  /** Limite de consultas (429): não consulta antes disto. */
  proximaEm: number | null
}

/**
 * Resposta do botão de recarregar a cota (nunca leva o token). `consultado`: o endpoint respondeu com a semana;
 * `limite`: há um 429 em espera até `ate` (o endpoint não foi chamado, ou respondeu 429 agora); `desligado`: o app
 * roda sem o leitor do Fable. A passada local (statusline, rollouts do Codex e transcrições) acontece em todos os casos.
 */
export type ResultadoDoRecarregar = {
  fable: 'consultado' | 'limite' | 'sem-login' | 'token-vencido' | 'falha' | 'desligado'
  ate?: number
}

/** Instante de `resets_at`: epoch em segundos ou ms, ou texto ISO. */
function instante(v: unknown): number | null {
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v)
    return Number.isFinite(t) && t > 0 ? t : null
  }
  return epoch(v)
}

function janelaDoUso(j: unknown, agora: number): LeituraDeJanela | null {
  const o = j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null
  if (!o) return null
  const usado = pct(o.utilization) ?? pct(o.used_percentage)
  const zera = instante(o.resets_at)
  return usado !== null && zera !== null ? { tipo: 'valor', usadoPct: usado, zeraEm: zera, lidaEm: agora } : null
}

/**
 * Janela semanal do Fable na resposta de /api/oauth/usage, na ordem do Orca 1.4.271: `limits[]` com
 * `kind: "weekly_scoped"` e modelo "fable"; depois os nomes antigos `fable_weekly`, `fable_seven_day`, `seven_day_fable`.
 * Sem nenhum: "a conta não informou".
 */
export function fableDoUso(resposta: unknown, agora: number): LeituraDeJanela {
  const r = resposta && typeof resposta === 'object' && !Array.isArray(resposta) ? (resposta as Record<string, unknown>) : {}
  if (Array.isArray(r.limits)) {
    for (const l of r.limits) {
      if (!l || typeof l !== 'object') continue
      const o = l as Record<string, unknown>
      const modelo = (o.scope as { model?: { display_name?: unknown } } | undefined)?.model?.display_name
      if (o.kind !== 'weekly_scoped' || typeof modelo !== 'string' || modelo.trim().toLowerCase() !== 'fable') continue
      const usado = pct(o.percent)
      const zera = instante(o.resets_at)
      if (usado !== null && zera !== null) return { tipo: 'valor', usadoPct: usado, zeraEm: zera, lidaEm: agora }
    }
  }
  for (const chave of ['fable_weekly', 'fable_seven_day', 'seven_day_fable']) {
    const j = janelaDoUso(r[chave], agora)
    if (j) return j
  }
  return { tipo: 'naoInformada', lidaEm: agora }
}

/** A janela do Fable na tela: problema de credencial vence o valor guardado; limite e falha deixam o último valor. */
export function fableNaTela(f: LeituraDoFable | null | undefined, agora: number): JanelaDeCota {
  if (!f) return { tipo: 'semDado', motivo: 'sem-leitura' }
  if (f.motivo === 'sem-login' || f.motivo === 'token-vencido') return { tipo: 'semDado', motivo: f.motivo }
  if (f.semana) return janelaNaTela(f.semana, agora)
  if (f.motivo === 'limite') return { tipo: 'semDado', motivo: 'limite' }
  return { tipo: 'semDado', motivo: 'sem-leitura' }
}

/** Dica do chip do Fable: a janela, a idade da leitura e o motivo quando a última consulta não deu certo. */
export function dicaDoFable(f: LeituraDoFable | null | undefined, agora: number): string {
  const j = fableNaTela(f, agora)
  const texto =
    j.tipo === 'semDado' && j.motivo === 'nao-informou'
      ? 'sem dado (a conta não informou)'
      : j.tipo === 'semDado' && j.motivo === 'sem-leitura'
        ? f?.motivo === 'falha'
          ? 'sem dado (a consulta falhou)'
          : 'sem dado (nenhuma consulta ainda)'
        : textoDaJanela(j, agora, 'claude')
  const linhas = [`Fable · semana: ${texto}`]
  if (f?.motivo === 'limite') linhas.push(`limite de consultas: nova tentativa ${f.proximaEm ? quandoZera(f.proximaEm, agora) : 'no próximo ciclo'}`)
  if (f?.motivo === 'falha') linhas.push(`a última consulta falhou (${idade(f.tentadaEm, agora)}); tenta de novo em 15 min`)
  const leitura = f?.semana?.lidaEm
  linhas.push(leitura ? `última leitura ${idade(leitura, agora)}${f?.conta ? ` · conta ${f.conta}` : ''}` : 'nenhuma leitura ainda')
  return linhas.join('\n')
}

/** Cota de um `token_count` do Codex; a janela vem por `window_minutes` (300 = 5 h, 10080 = semana), não pela posição. */
export function cotaDoCodex(rateLimits: unknown, ts: number, conta: string, origem: string): LeituraDeCota | null {
  if (!rateLimits || typeof rateLimits !== 'object') return null
  const r = rateLimits as Record<string, unknown>
  if (typeof r.limit_id === 'string' && r.limit_id && r.limit_id !== 'codex') return null
  const janelas: Record<'cincoHoras' | 'semana', LeituraDeJanela> = { cincoHoras: { tipo: 'naoInformada', lidaEm: ts }, semana: { tipo: 'naoInformada', lidaEm: ts } }
  let alguma = false
  for (const chave of ['primary', 'secondary']) {
    const j = r[chave]
    if (!j || typeof j !== 'object') continue
    const o = j as Record<string, unknown>
    const minutos = typeof o.window_minutes === 'number' ? o.window_minutes : typeof o.window_duration_mins === 'number' ? o.window_duration_mins : null
    const usado = pct(o.used_percent)
    const zera = epoch(o.resets_at) ?? (typeof o.resets_in_seconds === 'number' ? ts + o.resets_in_seconds * 1000 : null)
    if (usado === null || zera === null || minutos === null) continue
    const alvo = minutos === 300 ? 'cincoHoras' : minutos === 10080 ? 'semana' : null
    if (!alvo) continue
    janelas[alvo] = { tipo: 'valor', usadoPct: usado, zeraEm: zera, lidaEm: ts }
    alguma = true
  }
  if (!alguma) return null
  return { provedor: 'codex', conta, plano: typeof r.plan_type === 'string' ? r.plan_type : null, lidaEm: ts, fonte: 'codex', origem, ...janelas }
}

// ---- texto da cota ----

const doisDigitos = (v: number) => String(v).padStart(2, '0')
const hora = (ms: number): string => {
  const d = new Date(ms)
  return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`
}
const DIAS = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.']

/** "às 14:00" no mesmo dia; "qua. 02:59" em outro. */
export function quandoZera(zeraEm: number, agora: number): string {
  const a = new Date(agora)
  const z = new Date(zeraEm)
  const mesmoDia = a.getFullYear() === z.getFullYear() && a.getMonth() === z.getMonth() && a.getDate() === z.getDate()
  return mesmoDia ? `às ${hora(zeraEm)}` : `${DIAS[z.getDay()]} ${hora(zeraEm)}`
}

/** Aviso do botão de recarregar durante a espera de um 429 do Fable. */
export const textoDoLimiteDoFable = (ate: number): string => `limite de consultas do Fable até ${hora(ate)}`

/** Fim da espera de um 429 do Fable, se ainda está correndo. */
export const limiteDoFable = (f: LeituraDoFable | null | undefined, agora: number): number | null =>
  f?.motivo === 'limite' && f.proximaEm && f.proximaEm > agora ? f.proximaEm : null

/** "agora", "há 3 min", "há 2 h", "há 3 d". */
export function idade(desde: number, agora: number): string {
  const s = Math.max(0, Math.round((agora - desde) / 1000))
  if (s < 60) return 'agora'
  const m = Math.floor(s / 60)
  if (m < 60) return `há ${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return `há ${h} h`
  return `há ${Math.floor(h / 24)} d`
}

const MOTIVOS: Record<MotivoSemDado, string> = {
  'sem-leitura': 'sem dado',
  'nao-informou': 'sem dado (a sessão não informou)',
  zerou: 'zerou',
  'sem-node': 'sem dado (o app não achou o node)',
  'sem-login': 'sem dado (sem login do Claude Code nesta pasta)',
  'token-vencido': 'sem dado (token vencido; o Claude Code renova ao ser usado)',
  limite: 'sem dado (limite de consultas)',
  'sem-agy': 'sem dado (não achei o agy no PATH)',
  'agy-antigo': `sem dado (precisa do agy ${VERSAO_MINIMA_DO_AGY} ou mais novo; rode agy update)`,
  'agy-sem-login': 'sem dado (o agy está sem login; abra o agy e entre na conta)',
  'agy-falhou': 'sem dado (a consulta ao agy falhou; tenta de novo em 15 min)',
  'agy-virou-prompt': 'sem dado (esta versão do agy respondeu /usage como prompt; o app parou de perguntar até o agy mudar de versão)'
}

/**
 * Janela vencida do Codex: a leitura dele vem do `rate_limits` de cada resposta, então sem leitura depois do reset
 * quer dizer que nada foi usado desde então: 0%, não falta de dado. O Claude segue "zerou", porque a statusline só
 * chega com uma sessão aberta e pode estar velha. Só na tela: `uso.json` e `LeituraDeCota` não mudam.
 */
const zerouSemUso = (j: JanelaDeCota, provedor: Provedor): boolean => provedor === 'codex' && j.tipo === 'semDado' && j.motivo === 'zerou'

/** A janela aparece como "sem dado" (itálico, apagada) no chip. */
export const semDadoNaTela = (j: JanelaDeCota, provedor: Provedor): boolean => j.tipo === 'semDado' && !zerouSemUso(j, provedor)

/** Texto completo de uma janela (Decisão 57). */
export function textoDaJanela(j: JanelaDeCota, agora: number, provedor: Provedor): string {
  if (j.tipo === 'valor') return `${Math.round(j.usadoPct)}% · zera ${quandoZera(j.zeraEm, agora)} · lida ${idade(j.lidaEm, agora)}`
  if (zerouSemUso(j, provedor)) return `0% · zerou às ${hora(j.zerouEm ?? agora)}, sem uso desde então`
  if (j.motivo === 'zerou') return `zerou às ${hora(j.zerouEm ?? agora)}, sem leitura nova`
  if (j.motivo === 'sem-leitura') {
    if (provedor === 'agy') return 'sem dado (nenhuma consulta ao agy ainda)'
    return provedor === 'claude' ? 'sem dado (nenhuma sessão do app respondeu ainda)' : 'sem dado (nenhum arquivo de sessão do Codex)'
  }
  return MOTIVOS[j.motivo]
}

/** Texto curto do chip: "12%", "sem dado", "zerou" (Claude); a janela vencida do Codex dá "0%". */
export function curtoDaJanela(j: JanelaDeCota, provedor: Provedor): string {
  if (j.tipo === 'valor') return `${Math.round(j.usadoPct)}%`
  if (zerouSemUso(j, provedor)) return '0%'
  return j.motivo === 'zerou' ? 'zerou' : 'sem dado'
}

export const ALERTA_DE_COTA = 80

// ---- task em foco (M5, Decisão 54) ----

export type Foco = { em: number; task: string }

/** A task do último evento do orquestrador gravado até `ts`; nenhum antes: nula ("conversa, sem task"). */
export function taskEmFoco(focos: Foco[], ts: number): string | null {
  let lo = 0
  let hi = focos.length - 1
  let achado: string | null = null
  while (lo <= hi) {
    const meio = (lo + hi) >> 1
    if (focos[meio].em <= ts) {
      achado = focos[meio].task
      lo = meio + 1
    } else hi = meio - 1
  }
  return achado
}

// ---- consumo na tela ----

export type ModeloNaTela = { modelo: string; tokens: Tokens; custo: number | null }

export type ConsumoNaTela = {
  tokens: Tokens
  porModelo: ModeloNaTela[]
  /** Soma dos modelos com preço; nulo quando nenhum tem. */
  custo: number | null
  /** Algum modelo sem preço: o custo é parcial. */
  semPreco: boolean
  /** Alguma parte sem transcrição achada. */
  parcial: boolean
}

/** Junta as faixas de preço de cada modelo e calcula o custo na hora (Decisão 60). */
export function paraTela(porModelo: PorModelo, parcial = false): ConsumoNaTela {
  const modelos = new Map<string, ModeloNaTela>()
  let custo: number | null = null
  let semPreco = false
  for (const [chave, t] of Object.entries(porModelo)) {
    if (ehZero(t)) continue
    const c = custoDe(chave, t)
    if (c === null) semPreco = true
    else custo = (custo ?? 0) + c
    const base = modeloBase(chave)
    const atual = modelos.get(base) ?? { modelo: base, tokens: zero(), custo: null }
    atual.tokens = somar(atual.tokens, t)
    if (c !== null) atual.custo = (atual.custo ?? 0) + c
    modelos.set(base, atual)
  }
  const lista = [...modelos.values()].sort((a, b) => totalDeTokens(b.tokens) - totalDeTokens(a.tokens))
  return { tokens: totalDosModelos(porModelo), porModelo: lista, custo, semPreco, parcial }
}

export type ConsumoDoWorker = ConsumoNaTela & {
  /** Parte dos subagentes dentro de `tokens`. */
  subagentes: Tokens
  origem: 'app' | 'orca'
  agente: 'claude' | 'codex'
  /** Nenhuma transcrição achada para este worker. */
  semTranscricao: boolean
  rotulo: string
}

export type ConsumoDaTask = {
  /** Orquestrador + workers + subagentes. "Conversa, sem task" fica fora. */
  total: ConsumoNaTela
  /** Só as transcrições principais do orquestrador (a parte desta task). Nulo: orquestrador sem transcrição ligada. */
  orquestrador: ConsumoNaTela | null
  orquestradorOrigem: 'app' | 'orca' | null
  /** Transcrições principais dos workers. */
  workers: Tokens
  /** Subagentes do orquestrador e dos workers. */
  subagentes: Tokens
  /** Respostas do orquestrador desta conversa antes de qualquer evento de task (não somam no total). */
  semTask: ConsumoNaTela | null
  /** Por worker: `workerApp` (T-…) no app, `orca:<sessão>` no Orca. */
  porWorker: Record<string, ConsumoDoWorker>
  /** Primeira leitura ainda não terminou. */
  lendo: boolean
}

export type UsoNoRetrato = {
  cotas: LeituraDeCota[]
  /** Janela semanal do Fable pelo endpoint OAuth (D-003); nula sem consulta ainda. Opcional: retrato antigo não tem. */
  fable?: LeituraDoFable | null
  /** Leitor da cota do agy: a última tentativa e o motivo quando não deu certo. Opcional: retrato antigo não tem. */
  agy?: EstadoDoAgy | null
  /** Sem node no PATH: as sessões do app não têm statusline. */
  semNode: boolean
  /** Por `TaskCartao.chave` (`projetoId/id`). */
  tasks: Record<string, ConsumoDaTask>
  /** A thread de leitura caiu três vezes seguidas. */
  parado: boolean
  /** Formatos que a leitura em uso não reconheceu (U4); o rodapé avisa. Opcional: retrato antigo não tem. */
  formatos?: AvisoDeFormato[]
}

// ---- números ----

/** "412", "12,3 mil", "4,1 mi". */
export function formatarTokens(v: number): string {
  if (v < 1000) return String(v)
  if (v < 1_000_000) return `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: v < 10_000 ? 1 : 0 })} mil`
  return `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
}

/** "US$ 4,20"; abaixo de um centavo, "US$ 0,004". */
export function formatarCusto(v: number): string {
  const casas = v > 0 && v < 0.01 ? 3 : 2
  return `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}`
}

/** "≈ US$ 4,20 (preço de API)"; com modelo sem preço, "≈ US$ 4,20+ (parcial: modelo sem preço)"; sem nenhum, "sem preço". */
export function textoDoCusto(c: ConsumoNaTela): string {
  if (c.custo === null) return c.semPreco ? 'sem preço' : '≈ US$ 0,00 (preço de API)'
  return c.semPreco ? `≈ ${formatarCusto(c.custo)} (preço de API, parcial: há modelo sem preço)` : `≈ ${formatarCusto(c.custo)} (preço de API)`
}

/** "12,3 mil saída · 215 mil entrada · 4,1 mi cache". */
export function textoDosTokens(t: Tokens): string {
  const cache = t.cacheLido + t.cacheGravado5m + t.cacheGravado1h
  return [`${formatarTokens(t.saida)} saída`, `${formatarTokens(t.entrada)} entrada`, ...(cache ? [`${formatarTokens(cache)} cache`] : [])].join(' · ')
}

/** Linha de consumo do painel e da dica do Fluxo: tokens, custo e "parcial" quando falta transcrição. */
export function linhaDeConsumo(c: ConsumoNaTela): string {
  return [textoDosTokens(c.tokens), textoDoCusto(c), ...(c.parcial ? ['parcial (há parte sem transcrição)'] : [])].join(' · ')
}

// ---- consumo na conclusão (U2 de AJUSTES_ORQUESTRACAO, Decisão 6) ----

/** O que o `task concluir` grava no evento `task-concluida` (sem `linha`) e no `registro.md`. */
export type ConsumoNaConclusao = {
  /** `total.custo` do tracker: US$ pelo preço de API; nulo quando nenhum modelo tem preço. */
  custo: number | null
  /** Algum modelo sem preço: o custo é menor que o real. */
  semPreco: boolean
  tokens: Tokens
  /**
   * O tracker não leu tudo: parte sem transcrição achada, a primeira leitura ainda não terminou, ou um formato de que
   * sai o consumo não foi reconhecido (U4), caso em que o número pode estar menor ou zerado.
   */
  parcial: boolean
  /**
   * 'há parte sem transcrição', 'a primeira leitura não terminou' e 'formato desconhecido: <formatos>', os que valem,
   * separados por '; '. Nulo sem `parcial`.
   */
  motivoParcial: string | null
  /** Quando o app respondeu (ISO). */
  lidoEm: string
  /** Tokens e custo do total da task com os textos do painel, sem a parte "parcial". */
  linha: string
}

export const MOTIVO_SEM_TRANSCRICAO = 'há parte sem transcrição'
export const MOTIVO_LENDO = 'a primeira leitura não terminou'
export const MOTIVO_FORMATO = 'formato desconhecido'

/**
 * Retrato do consumo da task no momento da conclusão: o mesmo `total` que o painel mostra. Sem consumo, nulo.
 * `formatos` é o `UsoNoRetrato.formatos`: o mesmo filtro (`avisosDoConsumo`) que põe a etiqueta "formato
 * desconhecido" no painel marca o consumo gravado como parcial, para o registro durável não perder o aviso da tela.
 */
export function consumoNaConclusao(c: ConsumoDaTask | undefined, agora: Date, formatos?: AvisoDeFormato[] | null): ConsumoNaConclusao | null {
  if (!c) return null
  const estranhos = avisosDoConsumo(formatos)
  const motivos = [
    ...(c.total.parcial ? [MOTIVO_SEM_TRANSCRICAO] : []),
    ...(c.lendo ? [MOTIVO_LENDO] : []),
    ...(estranhos.length ? [`${MOTIVO_FORMATO}: ${estranhos.map((a) => a.formato).join(', ')}`] : [])
  ]
  return {
    custo: c.total.custo,
    semPreco: c.total.semPreco,
    tokens: { ...c.total.tokens },
    parcial: motivos.length > 0,
    motivoParcial: motivos.length ? motivos.join('; ') : null,
    lidoEm: agora.toISOString(),
    linha: `${textoDosTokens(c.total.tokens)} · ${textoDoCusto(c.total)}`
  }
}

/** Consumo de um worker da task: o do app pelo terminal (`dispatch` = `workerApp`); o do Orca não tem chave no evento. */
export function consumoDoWorker(c: ConsumoDaTask | undefined, worker: { dispatch: string | null }): ConsumoDoWorker | null {
  if (!c || !worker.dispatch) return null
  return c.porWorker[worker.dispatch] ?? null
}

/** "consumo: …" de um worker; "sem transcrição" quando nenhuma foi achada (M10). */
export function textoDoWorker(w: ConsumoDoWorker): string {
  if (w.semTranscricao) return 'consumo: sem transcrição'
  const subagentes = totalDeTokens(w.subagentes) ? ` (subagentes: ${formatarTokens(totalDeTokens(w.subagentes))} tokens)` : ''
  return `consumo: ${linhaDeConsumo(w)}${subagentes}`
}

// ---- tempo humano estimado (task tempo-humano-estimado-por-task) ----

/**
 * O que o `task concluir --tempo-humano <horas> --tempo-humano-motivo "..."` grava no evento `task-concluida`: quanto
 * uma pessoa desenvolvedora experiente no projeto levaria sem IA, estimado pelo orquestrador.
 */
export type TempoHumano = { horas: number; motivo: string }

/** A estimativa da task no cartão: a do último `task-concluida`, com a hora dele (ISO). */
export type TempoHumanoDaTask = TempoHumano & { em: string }

/** O `tempoHumano` de um evento cru; nulo sem o campo (task antiga, task rápida) ou com valor torto. */
export function tempoHumanoDoEvento(e: unknown): TempoHumano | null {
  const t = e && typeof e === 'object' ? (e as { tempoHumano?: unknown }).tempoHumano : null
  if (!t || typeof t !== 'object') return null
  const { horas, motivo } = t as { horas?: unknown; motivo?: unknown }
  if (typeof horas !== 'number' || !Number.isFinite(horas) || horas <= 0) return null
  return { horas, motivo: typeof motivo === 'string' ? motivo.slice(0, 300) : '' }
}

/** Estimativa da task pelos eventos crus: a do último `task-concluida`. Sem conclusão ou sem o campo, nula. */
export function tempoHumanoDosEventos(eventos: readonly unknown[]): TempoHumanoDaTask | null {
  for (let i = eventos.length - 1; i >= 0; i -= 1) {
    const e = eventos[i] as { tipo?: unknown; em?: unknown } | null
    if (!e || e.tipo !== 'task-concluida') continue
    const t = tempoHumanoDoEvento(e)
    return t ? { ...t, em: typeof e.em === 'string' ? e.em : '' } : null
  }
  return null
}

/** "1,5 h", "12 h", "0,33 h": até duas casas, vírgula decimal (o mesmo texto do `registro.md`). */
export const formatarHoras = (horas: number): string => `${String(Math.round(horas * 100) / 100).replace('.', ',')} h`

/** "humano: ~1,5 h", ao lado do consumo no painel. */
export const rotuloDoTempoHumano = (t: TempoHumano): string => `humano: ~${formatarHoras(t.horas)}`

export type SomaDoTempoHumano = { horas: number; tasks: number }

/**
 * Soma das estimativas das tasks concluídas de `desde` (ms, incluso) em diante, pela hora do `task-concluida`. Nulo:
 * todas. Task sem estimativa ou com hora ilegível fica de fora (a de hora ilegível só entra no "todas").
 */
export function somarTempoHumano(tasks: readonly { tempoHumano?: TempoHumanoDaTask | null }[], desde: number | null): SomaDoTempoHumano {
  let horas = 0
  let n = 0
  for (const { tempoHumano: t } of tasks) {
    if (!t) continue
    if (desde !== null && !(Date.parse(t.em) >= desde)) continue
    horas += t.horas
    n += 1
  }
  return { horas, tasks: n }
}

const DIA_MS = 24 * 60 * 60 * 1000

/** Períodos do chip do tracker: "hoje" começa à meia-noite local; 7 e 30 dias contam de agora. */
export const PERIODOS_DO_TEMPO_HUMANO = [
  { chave: 'hoje', rotulo: 'hoje' },
  { chave: 'semana', rotulo: '7 dias' },
  { chave: 'mes', rotulo: '30 dias' },
  { chave: 'tudo', rotulo: 'tudo' }
] as const

export type PeriodoDoTempoHumano = (typeof PERIODOS_DO_TEMPO_HUMANO)[number]['chave']

/** A soma do tempo humano em cada período do chip, pela hora da conclusão. */
export function tempoHumanoPorPeriodo(
  tasks: readonly { tempoHumano?: TempoHumanoDaTask | null }[],
  agora: number
): Record<PeriodoDoTempoHumano, SomaDoTempoHumano> {
  return {
    hoje: somarTempoHumano(tasks, new Date(agora).setHours(0, 0, 0, 0)),
    semana: somarTempoHumano(tasks, agora - 7 * DIA_MS),
    mes: somarTempoHumano(tasks, agora - 30 * DIA_MS),
    tudo: somarTempoHumano(tasks, null)
  }
}

/** "~12 h (3 tasks)" de uma soma; "nada" sem task no período. */
export function textoDaSomaDoTempoHumano(s: SomaDoTempoHumano): string {
  if (!s.tasks) return 'nada'
  return `~${formatarHoras(s.horas)} (${s.tasks} ${s.tasks === 1 ? 'task' : 'tasks'})`
}
