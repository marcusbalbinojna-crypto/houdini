// Modelos do Claude Code que um worker pode pedir (Decisão 32). Id completo: é o que `message.model` grava na
// transcrição. O processo de fundo valida por esta lista; as telas tiram o rótulo dela.
export const MODELOS_DO_CLAUDE = {
  'claude-opus-5-5': 'Opus 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-fable-5-2': 'Fable 5.2'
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
