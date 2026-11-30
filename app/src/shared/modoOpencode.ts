// Modo OpenCode da conversa (task modo-opencode-nas-conversas): ligado na janela Nova conversa, todos os workers da
// conversa abrem no OpenCode, só nos modelos pagos do OpenCode Go desta tabela; o orquestrador continua no Claude Code
// (a skill `orq` só roda nele), no modelo e effort do modo de gasto. Gravado no `C-xxxxxx.json` como `opencode: true`,
// ao lado de `gasto`. A tabela mora só aqui; `references/contrato-worker.md` da skill a repete e o
// `scripts/perfis.test.mjs` compara as duas.
import type { TrabalhoDoWorker } from './gasto'
import type { Agente } from './modelos'

/** Modelo de cada tipo de trabalho e a reserva, quando o principal falhar ou a cota dele acabar. */
export type ModelosDoTrabalho = { principal: string; reserva: string }

/**
 * Da pesquisa de 30/11/2026 (`relatorio-modelos.md` da task): todos com retenção de 0 dias, sem treino e na região
 * EUA/Europa padrão do Go. Os nomes de função são os de `PERFIS` em `./gasto`.
 */
export const MODELOS_DO_MODO_OPENCODE: Record<TrabalhoDoWorker, ModelosDoTrabalho> = {
  build: { principal: 'opencode-go/kimi-k3.1-pro', reserva: 'opencode-go/glm-5.3' },
  julgamento: { principal: 'opencode-go/qwen4-max', reserva: 'opencode-go/glm-5.3' },
  fatos: { principal: 'opencode-go/mimo-v2.6-flash', reserva: 'opencode-go/glm-5.3-flash' },
  mecanico: { principal: 'opencode-go/glm-5.3-flash', reserva: 'opencode-go/glm-5.3' }
}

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

/** A frase da linha de abertura, depois da do modo de gasto e antes de "Leia o pedido". Só caracteres seguros. */
export const FRASE_DO_MODO_OPENCODE = 'Modo OpenCode: ligado (opencode=true).'
