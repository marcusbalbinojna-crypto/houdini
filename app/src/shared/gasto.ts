// Modos de gasto da conversa (D-002 a D-009, Decisões 73 a 85; os cinco modos vêm da task dois-modos-de-gasto-extremos,
// D-002 a D-004). O nome do campo é `gasto`, nunca `modo` (reservado pela fila de tasks, frente 5). O app aplica só a
// linha do orquestrador; as linhas dos workers são o contrato que a skill `orq` segue (U3) e o resumo que a janela Nova
// conversa mostra.
import { MODELOS_DO_CLAUDE, type ModeloDoClaude, type NivelDeEffort, ROTULO_DO_AGENTE } from './modelos'

/** Do mais barato ao mais caro; é a ordem do seletor, das colunas das tabelas e da mensagem de recusa. */
export const GASTOS = ['ultra-economico', 'economico', 'padrao', 'maximo', 'all-in'] as const
export type Gasto = (typeof GASTOS)[number]

/** A janela Nova conversa abre sempre aqui (D-008): nada de lembrar o último modo. */
export const GASTO_INICIAL: Gasto = 'padrao'

export const ROTULO_DO_GASTO: Record<Gasto, string> = {
  'ultra-economico': 'Ultra Econômico',
  economico: 'Econômico',
  padrao: 'Padrão',
  maximo: 'Máximo',
  'all-in': 'All In'
}

export const ehGasto = (valor: unknown): valor is Gasto => typeof valor === 'string' && (GASTOS as readonly string[]).includes(valor)

export const MENSAGEM_DO_GASTO = `o modo de gasto aceita ${GASTOS.join(', ')}`

/** Modelo e effort de uma abertura do Claude Code; só valores das listas de `@shared/modelos`. */
export type Escolha = { modelo: ModeloDoClaude; effort: NivelDeEffort }

export type TrabalhoDoWorker = 'build' | 'julgamento' | 'fatos' | 'mecanico'

/**
 * Codex ou Antigravity (agy) com modelo e effort (task codex-e-antigravity-modelos-uso-e-reset). Os ids são do catálogo
 * fixo de `@shared/modelos`; o app confere contra o catálogo lido na hora. `effort` nulo: o nível vem no id (agy).
 */
export type EscolhaExterna = { agente: 'codex' | 'agy'; modelo: string; effort: string | null }

/**
 * Para onde vai um tipo de trabalho do worker (Decisão 85). Claude com modelo e effort; Codex e agy também, com os ids
 * deles. `alternativa` é a variação que a skill já conhece; a de um destino externo pode ser outro agente.
 */
export type DestinoDoTrabalho =
  | ({ agente: 'claude' } & Escolha & { alternativa?: Escolha & { quando: string } })
  | (EscolhaExterna & { alternativa?: EscolhaExterna & { quando: string } })

export type RegraDoFable = 'nunca' | 'excecao' | 'liberado'

export type PerfilDeGasto = {
  /** Sempre Claude (é o processo que o app abre), mas não sempre o Opus: o Ultra Econômico abre no Sonnet 5.5. */
  orquestrador: Escolha
  workers: Record<TrabalhoDoWorker, DestinoDoTrabalho>
  fable: RegraDoFable
}

const claude = (modelo: ModeloDoClaude, effort: NivelDeEffort, alternativa?: Escolha & { quando: string }): DestinoDoTrabalho => ({
  agente: 'claude',
  modelo,
  effort,
  ...(alternativa ? { alternativa } : {})
})
const externo = (agente: 'codex' | 'agy', modelo: string, effort: string | null, alternativa?: EscolhaExterna & { quando: string }): DestinoDoTrabalho => ({
  agente,
  modelo,
  effort,
  ...(alternativa ? { alternativa } : {})
})
/** Quando a cota do Codex acaba (o rodapé mostra as duas), o mecânico passa ao agy, num Gemini 4 Hydrogen. */
const QUANDO_O_CODEX_ACABA = 'cota do Codex no fim'

const opus: ModeloDoClaude = 'claude-opus-5-5'
const sonnet: ModeloDoClaude = 'claude-sonnet-5-5'
const haiku: ModeloDoClaude = 'claude-haiku-5-5'
const fable: ModeloDoClaude = 'claude-fable-5-2'

/** A tabela "Perfis" do DEFINE. O build fica no Opus 5.5 em todos os modos (regra do Marcus). */
export const PERFIS: Record<Gasto, PerfilDeGasto> = {
  'ultra-economico': {
    orquestrador: { modelo: sonnet, effort: 'medium' },
    workers: {
      build: claude(opus, 'low'),
      julgamento: claude(sonnet, 'medium'),
      fatos: claude(haiku, 'low'),
      mecanico: externo('codex', 'gpt-6-luna', 'medium', { agente: 'agy', modelo: 'gemini-4-hydrogen-medium', effort: null, quando: QUANDO_O_CODEX_ACABA })
    },
    fable: 'nunca'
  },
  economico: {
    orquestrador: { modelo: opus, effort: 'low' },
    workers: {
      build: claude(opus, 'medium'),
      julgamento: claude(sonnet, 'high'),
      fatos: claude(haiku, 'low'),
      mecanico: externo('codex', 'gpt-6.2-sol', 'medium', { agente: 'agy', modelo: 'gemini-4-hydrogen-high', effort: null, quando: QUANDO_O_CODEX_ACABA })
    },
    fable: 'nunca'
  },
  padrao: {
    orquestrador: { modelo: opus, effort: 'medium' },
    workers: {
      build: claude(opus, 'high', { modelo: opus, effort: 'xhigh', quando: 'unidade de risco' }),
      julgamento: claude(opus, 'high'),
      fatos: claude(sonnet, 'medium', { modelo: haiku, effort: 'low', quando: 'volume mecânico' }),
      mecanico: claude(sonnet, 'medium') // Codex opcional, a critério do orquestrador (U3)
    },
    fable: 'excecao'
  },
  // O antigo All In, só renomeado (D-002 da task dois-modos-de-gasto-extremos).
  maximo: {
    orquestrador: { modelo: opus, effort: 'high' },
    workers: {
      build: claude(opus, 'xhigh'),
      julgamento: claude(fable, 'high'),
      fatos: claude(sonnet, 'high'),
      mecanico: claude(sonnet, 'high') // Codex opcional, a critério do orquestrador (U3)
    },
    fable: 'liberado'
  },
  'all-in': {
    orquestrador: { modelo: opus, effort: 'xhigh' },
    workers: {
      build: claude(opus, 'max'),
      julgamento: claude(fable, 'xhigh'),
      fatos: claude(opus, 'high'),
      mecanico: claude(sonnet, 'high') // Codex opcional, a critério do orquestrador (U3)
    },
    fable: 'liberado'
  }
}

/** Como o orquestrador abre: modelo e effort do perfil; sem modo, nada (o padrão do Claude Code, M12). */
export type EscolhaDoOrquestrador = { gasto: Gasto | null; modelo: string | null; effort: string | null }

export const escolhaDoGasto = (g: Gasto | null): EscolhaDoOrquestrador => (g ? { gasto: g, ...PERFIS[g].orquestrador } : { gasto: null, modelo: null, effort: null })

const ROTULO_DO_TRABALHO: Record<TrabalhoDoWorker, string> = { build: 'build', julgamento: 'julgamento', fatos: 'fatos', mecanico: 'mecânico' }
const ROTULO_DO_FABLE: Record<RegraDoFable, string> = { nunca: 'Fable nunca', excecao: 'Fable só em exceção', liberado: 'Fable liberado' }

const textoDaEscolha = (e: Escolha): string => `${MODELOS_DO_CLAUDE[e.modelo]} ${e.effort}`
const textoDoDestino = (d: DestinoDoTrabalho): string =>
  d.agente === 'claude' ? textoDaEscolha(d) : [ROTULO_DO_AGENTE[d.agente], d.modelo, d.effort].filter(Boolean).join(' ')

/**
 * Uma linha com o perfil do modo (S1), nos rótulos curtos do node do worker:
 * "orquestrador Opus 5.5 low · build Opus 5.5 medium · julgamento Sonnet 5.5 high · fatos Haiku 5.5 low · mecânico Codex gpt-6.2-sol medium · Fable nunca".
 */
export function resumoDoPerfil(g: Gasto): string {
  const perfil = PERFIS[g]
  const workers = (Object.keys(ROTULO_DO_TRABALHO) as TrabalhoDoWorker[]).map((t) => `${ROTULO_DO_TRABALHO[t]} ${textoDoDestino(perfil.workers[t])}`)
  return [resumoDoOrquestrador(g), ...workers, ROTULO_DO_FABLE[perfil.fable]].join(' · ')
}

/** Só a parte do orquestrador ("orquestrador Opus 5.5 medium"): com o Modo OpenCode, os workers vêm da outra tabela. */
export const resumoDoOrquestrador = (g: Gasto): string => `orquestrador ${textoDaEscolha(PERFIS[g].orquestrador)}`

/** A frase da linha de abertura, logo antes de "Leia o pedido" (Decisão 77). Só caracteres seguros na linha de comando. */
export const fraseDoGasto = (g: Gasto): string => `Modo de gasto: ${ROTULO_DO_GASTO[g]} (gasto=${g}).`
