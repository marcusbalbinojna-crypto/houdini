// Modo OpenCode da conversa (task modo-opencode-nas-conversas): ligado na janela Nova conversa, todos os workers da
// conversa abrem no OpenCode, só nos modelos pagos do OpenCode Go desta tabela. O orquestrador tem a linha dele
// (`ORQUESTRADOR_DO_MODO_OPENCODE`), mas continua no Claude Code, no modelo e effort do modo de gasto; só o interruptor
// experimental "Orquestrador no OpenCode" (o ensaio fechado, gravado como `orquestradorOpencode: true`) o abre no
// OpenCode, e é independente do modo. Gravado no `C-xxxxxx.json` como `opencode: true`, ao lado de `gasto`. A tabela mora só aqui; `references/contrato-worker.md` da skill a repete e o
// `scripts/perfis.test.mjs` compara as duas.
import type { TrabalhoDoWorker } from './gasto'
import type { Agente, CatalogoDoAgente } from './modelos'

/** Modelo de cada tipo de trabalho e a reserva, quando o principal falhar ou a cota dele acabar. */
export type ModelosDoTrabalho = { principal: string; reserva: string }

/**
 * Tabela escolhida pelo Marcus em 30/11/2026, a partir da pesquisa (`relatorio-modelos.md` da task): todos com retenção
 * de 0 dias e sem treino. O `deepseek-v4.1-flash` (reserva de fatos e do mecânico) só funciona com a região "Global"
 * ligada na conta do Go (Settings > Privacy), e a retenção 0 dias dele é garantida só até 31/12/2026. Os nomes de
 * função são os de `PERFIS` em `./gasto`.
 */
export const MODELOS_DO_MODO_OPENCODE: Record<TrabalhoDoWorker, ModelosDoTrabalho> = {
  build: { principal: 'opencode-go/kimi-k3.1-pro', reserva: 'opencode-go/glm-5.3' },
  julgamento: { principal: 'opencode-go/qwen4-max', reserva: 'opencode-go/glm-5.3' },
  fatos: { principal: 'opencode-go/mimo-v2.6-flash', reserva: 'opencode-go/deepseek-v4.1-flash' },
  mecanico: { principal: 'opencode-go/glm-5.3-flash', reserva: 'opencode-go/deepseek-v4.1-flash' }
}

/**
 * A linha do orquestrador na mesma tabela. Fica fora de `MODELOS_DO_MODO_OPENCODE` porque não é trabalho de worker:
 * não entra nos modelos aceitos em `worker abrir`. Só vale com o interruptor experimental (`orquestradorOpencode`); sem
 * ele o orquestrador segue no Claude.
 */
export const ORQUESTRADOR_DO_MODO_OPENCODE: ModelosDoTrabalho = { principal: 'opencode-go/hy4', reserva: 'opencode-go/qwen4-max' }

/** Os ids aceitos no modo (principal e reserva de todos os trabalhos), sem repetir, na ordem da tabela. */
export const MODELOS_ACEITOS_NO_MODO_OPENCODE: readonly string[] = [
  ...new Set(Object.values(MODELOS_DO_MODO_OPENCODE).flatMap((m) => [m.principal, m.reserva]))
]

export const ROTULO_DO_MODO_OPENCODE = 'OpenCode'

/** O campo do JSON da conversa: só `true` liga o modo; qualquer outro valor (ausente, editado à mão) é desligado. */
export const ehModoOpencode = (valor: unknown): boolean => valor === true

/**
 * Confere a abertura de um worker numa conversa com o modo ligado. Nula: pode abrir. O effort já é recusado pelo
 * catálogo do OpenCode (`conferirEscolha`); aqui só o agente e o modelo da tabela.
 */
export function recusaDoModoOpencode(agente: Agente, modelo: string | null): string | null {
  const aceitos = MODELOS_ACEITOS_NO_MODO_OPENCODE.join(', ')
  if (agente !== 'opencode') return `a conversa está no Modo OpenCode: todo worker abre com --agente opencode e um destes modelos: ${aceitos}`
  if (modelo === null || !MODELOS_ACEITOS_NO_MODO_OPENCODE.includes(modelo)) return `no Modo OpenCode o --modelo aceita só ${aceitos}`
  return null
}

const ROTULO_DO_TRABALHO: Record<TrabalhoDoWorker, string> = { build: 'build', julgamento: 'julgamento', fatos: 'fatos', mecanico: 'mecânico' }

/** Sem o `opencode-go/`, para caber numa linha. */
const curto = (id: string): string => id.slice(id.indexOf('/') + 1)

/** Uma linha para a janela Nova conversa: "workers no OpenCode Go · build kimi-k3.1-pro (reserva glm-5.3) · ...". */
export function resumoDoModoOpencode(): string {
  const trabalhos = (Object.keys(ROTULO_DO_TRABALHO) as TrabalhoDoWorker[]).map((t) => {
    const m = MODELOS_DO_MODO_OPENCODE[t]
    return `${ROTULO_DO_TRABALHO[t]} ${curto(m.principal)} (reserva ${curto(m.reserva)})`
  })
  return ['workers no OpenCode Go', ...trabalhos].join(' · ')
}

/**
 * A dica do switch e da etiqueta: quantos modelos os workers aceitam, a linha do orquestrador (que ainda não liga) e o
 * aviso da região "Global" para os modelos da DeepSeek, quando a tabela tiver algum.
 */
export function dicaDoModoOpencode(): string {
  const orq = ORQUESTRADOR_DO_MODO_OPENCODE
  const deepseek = MODELOS_ACEITOS_NO_MODO_OPENCODE.filter((id) => curto(id).startsWith('deepseek-')).map(curto)
  return [
    `Modo OpenCode: os workers da conversa abrem no OpenCode Go (${MODELOS_ACEITOS_NO_MODO_OPENCODE.length} modelos pagos).`,
    `O orquestrador continua no Claude (no OpenCode só com o interruptor experimental: ${curto(orq.principal)}, reserva ${curto(orq.reserva)}).`,
    ...(deepseek.length ? [`${deepseek.join(', ')} só funciona com a região Global ligada na conta do Go.`] : [])
  ].join(' ')
}

/** A frase da linha de abertura, depois da do modo de gasto e antes de "Leia o pedido". Só caracteres seguros. */
export const FRASE_DO_MODO_OPENCODE = 'Modo OpenCode: ligado (opencode=true).'

// ---- ensaio fechado: o orquestrador no OpenCode (recomendação 4.4 do relatório da task) ----

export const ROTULO_DO_ORQUESTRADOR_NO_OPENCODE = 'Orquestrador no OpenCode (experimental)'

/** O campo do JSON da conversa: só `true` abre o orquestrador no OpenCode; qualquer outro valor é o Claude. */
export const ehOrquestradorNoOpencode = (valor: unknown): boolean => valor === true

/** A dica do interruptor: o modelo, a reserva, que é ensaio e o que fica sem dado nesta versão. */
export function dicaDoOrquestradorNoOpencode(): string {
  const orq = ORQUESTRADOR_DO_MODO_OPENCODE
  return [
    `Ensaio: o orquestrador desta conversa abre no OpenCode Go (${curto(orq.principal)}; ${curto(orq.reserva)} se o ${curto(orq.principal)} não estiver no catálogo).`,
    'Só em conversa nova. Consumo, cota, contexto e chat do orquestrador ficam sem dado, e não há segundo plano nem troca de modo de gasto no meio.'
  ].join(' ')
}

/**
 * A frase da linha de abertura do orquestrador no OpenCode, logo antes de "Leia o pedido": aponta a seção da skill que
 * troca o que só vale no Claude Code. Só caracteres seguros (a linha é digitada no campo da TUI).
 */
export const FRASE_DO_ORQUESTRADOR_NO_OPENCODE = 'Você roda no OpenCode: siga também a seção No OpenCode da skill.'

/**
 * O modelo do orquestrador no OpenCode, pelo catálogo do `opencode models`: o principal; a reserva quando o principal
 * não está no catálogo e ela está. Catálogo da lista fixa (a leitura falhou): o principal. Nulo: nenhum dos dois.
 */
export function modeloDoOrquestradorNoOpencode(catalogo: Pick<CatalogoDoAgente, 'fonte' | 'modelos'>): string | null {
  const { principal, reserva } = ORQUESTRADOR_DO_MODO_OPENCODE
  if (catalogo.fonte !== 'lido') return principal
  const ids = new Set(catalogo.modelos.map((m) => m.id))
  if (ids.has(principal)) return principal
  return ids.has(reserva) ? reserva : null
}
