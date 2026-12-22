// Modelos do Claude Code que um worker pode pedir (Decisão 32). Id completo: é o que `message.model` grava na
// transcrição. O processo de fundo valida por esta lista; as telas tiram o rótulo dela.
// Os atuais vêm primeiro. O Opus 5.5 e o Sonnet 5.5 ficam no fim só como aceitos: worker ou conversa aberto antes
// de 21/12/2026 retoma com o id gravado. Não há seletor de modelo nas telas; o perfil (`gasto.ts`) já não os usa.
export const MODELOS_DO_CLAUDE = {
  'claude-opus-5-6': 'Opus 5.6',
  'claude-sonnet-5-6': 'Sonnet 5.6',
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-fable-5-2': 'Fable 5.2',
  'claude-opus-5-5': 'Opus 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5'
} as const

export type ModeloDoClaude = keyof typeof MODELOS_DO_CLAUDE

/** Tamanho máximo do motivo da escolha do modelo (uma linha). */
export const LIMITE_DO_MOTIVO = 300

export const ehModeloDoClaude = (valor: unknown): valor is ModeloDoClaude => typeof valor === 'string' && Object.hasOwn(MODELOS_DO_CLAUDE, valor)

/** Rótulo curto; id nulo é o padrão do Claude Code; id desconhecido (evento escrito à mão) aparece como veio. */
export const rotuloDoModelo = (id: string | null): string => (id === null ? 'modelo padrão' : ehModeloDoClaude(id) ? MODELOS_DO_CLAUDE[id] : id)

/** Níveis do `claude --effort` (Decisão 39). Mesmo texto que a transcrição grava em `effort`; sem `ultracode`. */
export const NIVEIS_DE_EFFORT = ['low', 'medium', 'high', 'xhigh', 'max'] as const

export type NivelDeEffort = (typeof NIVEIS_DE_EFFORT)[number]

export const ehNivelDeEffort = (valor: unknown): valor is NivelDeEffort => typeof valor === 'string' && (NIVEIS_DE_EFFORT as readonly string[]).includes(valor)

/** "effort <nível>" ou, sem nível, "effort padrão" (Decisão 41). */
export const rotuloDoEffort = (nivel: string | null): string => (nivel === null ? 'effort padrão' : `effort ${nivel}`)

// ---- Modelos por agente (task codex-e-antigravity-modelos-uso-e-reset) ----
// O Claude tem a lista fixa acima. Codex, Antigravity (agy) e OpenCode mudam por conta e por versão: o processo de
// fundo lê a lista na hora (`~/.codex/models_cache.json` ou `codex debug models`; `agy models`; `opencode models`) e
// cai na lista fixa daqui se a leitura falhar. As funções abaixo são puras: o parse da saída e a conferência do pedido.

export const AGENTES = ['claude', 'codex', 'agy', 'opencode'] as const

export type Agente = (typeof AGENTES)[number]

export const ehAgente = (valor: unknown): valor is Agente => typeof valor === 'string' && (AGENTES as readonly string[]).includes(valor)

export const ROTULO_DO_AGENTE: Record<Agente, string> = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' }

/**
 * Um modelo que o agente aceita. `efforts`: os níveis que ele aceita em `--effort` (Claude e agy) ou em
 * `-c model_reasoning_effort=` (Codex). Vazio: o nível já vem no id (agy, ex.: `gemini-4-neon-high`) e o `--effort`
 * é recusado.
 */
export type ModeloDoAgente = { id: string; rotulo: string; efforts: readonly string[] }

/** De onde veio a lista: lida agora do agente instalado ou a fixa daqui (leitura falhou). */
export type CatalogoDoAgente = { agente: Agente; modelos: readonly ModeloDoAgente[]; fonte: 'lido' | 'fixo' }

/** Níveis do Codex (`supported_reasoning_levels` do `models_cache.json`). `ultra` delega tarefas sozinho. */
export const NIVEIS_DO_CODEX = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const

/** Níveis do `agy --effort` (`agy --help`), para os ids sem nível embutido. */
export const NIVEIS_DO_AGY = ['low', 'medium', 'high', 'xhigh', 'max'] as const

/** Só o que passa sem escape pela linha de comando (o `codex.cmd` vai pelo cmd.exe): letras, dígitos, ponto, hífen. */
const ID_SEGURO = /^[a-z0-9][a-z0-9.-]{0,79}$/

export const CATALOGO_DO_CLAUDE: CatalogoDoAgente = {
  agente: 'claude',
  fonte: 'fixo',
  modelos: Object.entries(MODELOS_DO_CLAUDE).map(([id, rotulo]) => ({ id, rotulo, efforts: NIVEIS_DE_EFFORT }))
}

const doCodex = (id: string, rotulo: string, ultra = true): ModeloDoAgente => ({ id, rotulo, efforts: ultra ? NIVEIS_DO_CODEX : NIVEIS_DO_CODEX.slice(0, 5) })

/** Lista fixa do Codex (`codex-cli 0.172.0`, 25/11/2026, só os de `visibility: list`). Vale quando a leitura falha. */
export const CATALOGO_FIXO_DO_CODEX: CatalogoDoAgente = {
  agente: 'codex',
  fonte: 'fixo',
  modelos: [
    doCodex('gpt-6.2-sol', 'GPT-6.2-Sol'),
    doCodex('gpt-6.2-astra', 'GPT-6.2-Astra'),
    doCodex('gpt-6.1-terra', 'GPT-6.1-Terra'),
    doCodex('gpt-6.1-sol', 'GPT-6.1-Sol'),
    doCodex('gpt-6-astra', 'GPT-6-Astra'),
    doCodex('gpt-6-sol', 'GPT-6-Sol'),
    doCodex('gpt-6-luna', 'GPT-6-Luna', false),
    doCodex('gpt-5.6-sol', 'GPT-5.6-Sol'),
    doCodex('gpt-5.6-terra', 'GPT-5.6-Terra'),
    doCodex('gpt-5.6-luna', 'GPT-5.6-Luna', false)
  ]
}

/** Sufixo de nível embutido no id do agy: `gemini-4-neon-high` já é o High; `gemini-pro-orchestrator` não tem. */
const NIVEL_NO_ID_DO_AGY = /-(low|medium|high|xhigh|max)$/

const doAgy = (id: string, rotulo: string): ModeloDoAgente => ({ id, rotulo, efforts: NIVEL_NO_ID_DO_AGY.test(id) ? [] : NIVEIS_DO_AGY })

const comNiveis = (base: string, rotulo: string, niveis: string[]): ModeloDoAgente[] => niveis.map((n) => doAgy(`${base}-${n}`, `${rotulo} (${n})`))

/** Lista fixa do agy (`agy models`, agy 1.5.16, 25/11/2026). Vale quando a leitura falha. */
export const CATALOGO_FIXO_DO_AGY: CatalogoDoAgente = {
  agente: 'agy',
  fonte: 'fixo',
  modelos: [
    ...comNiveis('gemini-4-neon', 'Gemini 4 Neon', ['high', 'xhigh', 'medium', 'low']),
    ...comNiveis('gemini-4-carbon', 'Gemini 4 Carbon', ['medium', 'high', 'low']),
    ...comNiveis('gemini-4-hydrogen', 'Gemini 4 Hydrogen', ['high', 'xhigh', 'medium', 'low']),
    doAgy('gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'),
    doAgy('gemini-pro-orchestrator', 'Orchestrator (Carbon)'),
    doAgy('gemini-pro-orchestrator-argon', 'Orchestrator (Argon)'),
    ...comNiveis('claude-opus-5-5', 'Claude Opus 5.5', ['low', 'medium', 'high']),
    ...comNiveis('claude-sonnet-5-5', 'Claude Sonnet 5.5', ['low', 'medium', 'high']),
    doAgy('gpt-oss-120b-medium', 'GPT-OSS 120B (Medium)')
  ]
}

/**
 * Id do OpenCode: `provedor/modelo` (`opencode models`), só minúsculas, dígitos, ponto e hífen dos dois lados. Sem
 * `#variante` (o effort é recusado) e sem nada que o cmd.exe interprete. O modelo não vai na linha de comando: vai na
 * config injetada (`OPENCODE_CONFIG_CONTENT`), porque a TUI da V2 não tem `--model`.
 */
const ID_DO_OPENCODE = /^[a-z0-9][a-z0-9.-]{0,39}\/[a-z0-9][a-z0-9.-]{0,79}$/

/**
 * Modelos do OpenCode que o app não oferece (D-002 da task do OpenCode): os gratuitos, que usam o que recebem para
 * treinar, e os "Contributor", com desconto em troca dos prompts. O `OPENCODE_DISABLE_FREE_MODELS=1` já some com os
 * `-free`; os Contributor ficam na lista e saem aqui. `big-pickle` é gratuito sem `free` no nome.
 */
export const modeloBloqueadoDoOpencode = (id: string): boolean => {
  const nome = id.slice(id.indexOf('/') + 1)
  return /(^|[-.])(free|contributor)($|[-.])/.test(nome) || /^big-pickle($|[-.])/.test(nome)
}

const doOpencode = (id: string): ModeloDoAgente => ({ id, rotulo: id, efforts: [] })

/**
 * Lista fixa do OpenCode (`opencode models` do `@opencode/cli` 2.4.3, 30/11/2026, integração `opencode-go`, sem os
 * Contributor). Vale quando a leitura falha. O catálogo real depende das integrações em que o Marcus fez login.
 */
export const CATALOGO_FIXO_DO_OPENCODE: CatalogoDoAgente = {
  agente: 'opencode',
  fonte: 'fixo',
  modelos: [
    'opencode-go/claude-haiku-5-5',
    'opencode-go/deepseek-v4-pro',
    'opencode-go/deepseek-v4.1-flash',
    'opencode-go/gemini-4-argon',
    'opencode-go/glm-5.3',
    'opencode-go/glm-5.3-flash',
    'opencode-go/gpt-5.6-luna',
    'opencode-go/gpt-6-luna',
    'opencode-go/grok-4.7',
    // Do Modo OpenCode (orquestrador); estava no `opencode models` de 30/11/2026 e faltava aqui.
    'opencode-go/hy4',
    'opencode-go/kimi-k3',
    'opencode-go/kimi-k3.1-pro',
    // Do Modo OpenCode (fatos); estava no `opencode models` de 30/11/2026 e faltava aqui.
    'opencode-go/mimo-v2.6-flash',
    'opencode-go/minimax-m3',
    'opencode-go/qwen3.8-max',
    'opencode-go/qwen4-max'
  ].map(doOpencode)
}

export const CATALOGO_FIXO: Record<Agente, CatalogoDoAgente> = {
  claude: CATALOGO_DO_CLAUDE,
  codex: CATALOGO_FIXO_DO_CODEX,
  agy: CATALOGO_FIXO_DO_AGY,
  opencode: CATALOGO_FIXO_DO_OPENCODE
}

/**
 * Lista do Codex a partir do `~/.codex/models_cache.json` (`{ models: [...] }`) ou do `codex debug models` (o mesmo
 * formato, ou a lista solta). Fica só o que a interface lista (`visibility: list`), com id seguro. Nula: nada legível.
 */
export function catalogoDoCodex(json: unknown): ModeloDoAgente[] | null {
  const raiz = json && typeof json === 'object' ? (json as { models?: unknown }) : null
  const lista = Array.isArray(json) ? json : Array.isArray(raiz?.models) ? (raiz.models as unknown[]) : null
  if (!lista) return null
  const modelos: ModeloDoAgente[] = []
  for (const m of lista) {
    if (!m || typeof m !== 'object') continue
    const { slug, display_name: nome, visibility, supported_reasoning_levels: niveis } = m as Record<string, unknown>
    if (typeof slug !== 'string' || !ID_SEGURO.test(slug) || (visibility !== undefined && visibility !== 'list')) continue
    if (modelos.some((x) => x.id === slug)) continue
    const efforts = Array.isArray(niveis)
      ? niveis.map((n) => (n && typeof n === 'object' ? (n as { effort?: unknown }).effort : n)).filter((n): n is string => typeof n === 'string' && ID_SEGURO.test(n))
      : []
    modelos.push({ id: slug, rotulo: typeof nome === 'string' && nome.trim() ? nome.trim() : slug, efforts })
  }
  return modelos.length ? modelos : null
}

/** Lista do agy a partir da saída do `agy models`: uma linha "<id>\t<rótulo>" por modelo. Nula: nada legível. */
export function catalogoDoAgy(texto: string): ModeloDoAgente[] | null {
  const modelos: ModeloDoAgente[] = []
  for (const linha of texto.split(/\r?\n/)) {
    const [id, ...resto] = linha.trim().split('\t')
    // "Fetching available models..." tem maiúscula e espaço: não passa no ID_SEGURO.
    if (!id || !ID_SEGURO.test(id.trim()) || modelos.some((x) => x.id === id.trim())) continue
    modelos.push(doAgy(id.trim(), resto.join(' ').trim() || id.trim()))
  }
  return modelos.length ? modelos : null
}

/**
 * Lista do OpenCode a partir da saída do `opencode models`: um `provedor/modelo` por linha. Fora os gratuitos e os
 * Contributor (`modeloBloqueadoDoOpencode`) e o que não tem a forma do id. Nula: nada legível.
 */
export function catalogoDoOpencode(texto: string): ModeloDoAgente[] | null {
  const modelos: ModeloDoAgente[] = []
  for (const linha of texto.split(/\r?\n/)) {
    const id = linha.trim()
    if (!ID_DO_OPENCODE.test(id) || modeloBloqueadoDoOpencode(id) || modelos.some((x) => x.id === id)) continue
    modelos.push(doOpencode(id))
  }
  return modelos.length ? modelos : null
}

/** O pedido de modelo e effort conferido contra o catálogo do agente; `recusa` diz por que não vale. */
export type ConferenciaDaEscolha = { modelo: string | null; effort: string | null } | { recusa: string }

/**
 * Confere `--modelo` e `--effort` de um worker contra o catálogo do agente. Nulo é "não pediu" (o padrão do agente).
 * Com modelo, o effort tem de ser um dos níveis dele; sem modelo, um nível que algum modelo do catálogo aceita. No
 * agy, id com nível embutido não leva `--effort`. O OpenCode exige `--modelo` (sem ele abriria no padrão da config
 * do Marcus, que pode ser um gratuito ou Contributor) e não aceita `--effort`; gratuitos e Contributor são recusados
 * mesmo que um catálogo os traga.
 */
export function conferirEscolha(catalogo: CatalogoDoAgente, modelo: string | null, effort: string | null): ConferenciaDaEscolha {
  const nome = ROTULO_DO_AGENTE[catalogo.agente]
  if (catalogo.agente === 'opencode') {
    if (effort !== null) return { recusa: 'o OpenCode não aceita --effort; escolha só o --modelo' }
    if (modelo === null) return { recusa: `o OpenCode exige --modelo (provedor/modelo); aceita ${catalogo.modelos.map((m) => m.id).join(', ')}` }
    if (modeloBloqueadoDoOpencode(modelo)) return { recusa: `o modelo ${modelo} do OpenCode é gratuito ou Contributor e fica bloqueado (usa o que recebe para treinar)` }
  }
  const achado = modelo === null ? null : (catalogo.modelos.find((m) => m.id === modelo) ?? null)
  if (modelo !== null && !achado) return { recusa: `--modelo do ${nome} aceita ${catalogo.modelos.map((m) => m.id).join(', ')}` }
  if (effort === null) return { modelo, effort }
  if (achado) {
    if (!achado.efforts.length) return { recusa: `o modelo ${achado.id} do ${nome} já traz o nível no id; não passe --effort` }
    if (!achado.efforts.includes(effort)) return { recusa: `--effort do ${achado.id} aceita ${achado.efforts.join(', ')}` }
    return { modelo, effort }
  }
  const lidos = [...new Set(catalogo.modelos.flatMap((m) => m.efforts))]
  const niveis = lidos.length ? lidos : catalogo.agente === 'agy' ? [...NIVEIS_DO_AGY] : []
  if (!niveis.includes(effort)) return { recusa: `--effort do ${nome} aceita ${niveis.join(', ')}` }
  return { modelo, effort }
}
