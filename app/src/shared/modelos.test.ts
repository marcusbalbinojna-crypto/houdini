import { describe, expect, it } from 'vitest'
import {
  AGENTES,
  CATALOGO_FIXO,
  LIMITE_DO_MOTIVO,
  MODELOS_DO_CLAUDE,
  NIVEIS_DE_EFFORT,
  catalogoDoAgy,
  catalogoDoCodex,
  conferirEscolha,
  ehAgente,
  ehModeloDoClaude,
  ehNivelDeEffort,
  rotuloDoEffort,
  rotuloDoModelo
} from './modelos'

describe('modelos do Claude Code', () => {
  it('aceita só os quatro ids completos (Decisão 32)', () => {
    expect(Object.keys(MODELOS_DO_CLAUDE)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'])
    for (const id of Object.keys(MODELOS_DO_CLAUDE)) expect(ehModeloDoClaude(id)).toBe(true)
  })

  it('recusa apelido, outra versão, vazio, texto de outro provedor e o que não é texto (AT-M04)', () => {
    for (const valor of ['opus', 'sonnet', 'haiku', 'fable', 'claude-haiku-4-5', 'gpt-5.6-sol', '', ' claude-haiku-5-5', 'toString', '__proto__', null, undefined, 5]) {
      expect(ehModeloDoClaude(valor)).toBe(false)
    }
  })

  it('dá o rótulo curto dos quatro (AT-M03), "modelo padrão" sem id e o id como veio quando desconhecido', () => {
    expect(rotuloDoModelo('claude-opus-5-5')).toBe('Opus 5.5')
    expect(rotuloDoModelo('claude-sonnet-5-5')).toBe('Sonnet 5.5')
    expect(rotuloDoModelo('claude-haiku-5-5')).toBe('Haiku 5.5')
    expect(rotuloDoModelo('claude-fable-5-2')).toBe('Fable 5.2')
    expect(rotuloDoModelo(null)).toBe('modelo padrão')
    expect(rotuloDoModelo('claude-escrito-a-mao')).toBe('claude-escrito-a-mao')
  })

  it('o motivo tem limite de 300 caracteres', () => {
    expect(LIMITE_DO_MOTIVO).toBe(300)
  })

  it('aceita só os cinco níveis de effort do claude --help (Decisão 39, AT-M15)', () => {
    expect([...NIVEIS_DE_EFFORT]).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    for (const nivel of NIVEIS_DE_EFFORT) expect(ehNivelDeEffort(nivel)).toBe(true)
  })

  it('recusa ultracode, maiúsculas, outra grafia, vazio e o que não é texto (AT-M16)', () => {
    for (const valor of ['ultracode', 'HIGH', 'High', 'medio', 'médio', '', ' low', 'low ', 'includes', null, undefined, 3]) {
      expect(ehNivelDeEffort(valor)).toBe(false)
    }
  })

  it('dá "effort <nível>" e, sem nível, "effort padrão" (Decisão 41)', () => {
    expect(rotuloDoEffort('low')).toBe('effort low')
    expect(rotuloDoEffort('xhigh')).toBe('effort xhigh')
    expect(rotuloDoEffort(null)).toBe('effort padrão')
  })
})

describe('modelos por agente (Codex e agy)', () => {
  it('lê o models_cache.json do Codex: só visibility list, id seguro, efforts de supported_reasoning_levels', () => {
    const json = {
      models: [
        { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'ultra' }] },
        { slug: 'gpt-reserve', display_name: 'Reserva', visibility: 'hide', supported_reasoning_levels: [{ effort: 'low' }] },
        { slug: 'gpt x; rm', visibility: 'list' },
        { slug: 'gpt-6.2-sol', visibility: 'list' },
        null
      ]
    }
    expect(catalogoDoCodex(json)).toEqual([{ id: 'gpt-6.2-sol', rotulo: 'GPT-6.2-Sol', efforts: ['low', 'ultra'] }])
    expect(catalogoDoCodex([{ slug: 'gpt-7', supported_reasoning_levels: ['high'] }])).toEqual([{ id: 'gpt-7', rotulo: 'gpt-7', efforts: ['high'] }])
    for (const ruim of [null, {}, { models: [] }, 'texto', { models: [{ slug: 'A B' }] }]) expect(catalogoDoCodex(ruim)).toBeNull()
  })

  it('lê o agy models: id e rótulo por tab; id com nível no fim não aceita effort', () => {
    const saida = 'Fetching available models...\ngemini-4-neon-high\tGemini 4 Neon (High)\r\ngemini-pro-orchestrator\tOrchestrator (Carbon)\n\n'
    expect(catalogoDoAgy(saida)).toEqual([
      { id: 'gemini-4-neon-high', rotulo: 'Gemini 4 Neon (High)', efforts: [] },
      { id: 'gemini-pro-orchestrator', rotulo: 'Orchestrator (Carbon)', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] }
    ])
    expect(catalogoDoAgy('Fetching available models...\nerro: not logged in')).toBeNull()
  })

  it('as listas fixas cobrem os três agentes e o Claude é a lista de sempre', () => {
    expect(AGENTES).toEqual(['claude', 'codex', 'agy'])
    expect(CATALOGO_FIXO.claude.modelos.map((m) => m.id)).toEqual(Object.keys(MODELOS_DO_CLAUDE))
    expect(CATALOGO_FIXO.codex.modelos.find((m) => m.id === 'gpt-6-luna')?.efforts).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(CATALOGO_FIXO.agy.modelos.find((m) => m.id === 'gemini-4-hydrogen-medium')?.efforts).toEqual([])
    for (const a of AGENTES) expect(ehAgente(a)).toBe(true)
    for (const v of ['gemini', 'Claude', '', null]) expect(ehAgente(v)).toBe(false)
  })

  it('conferirEscolha: modelo do catálogo, effort do modelo, effort sem modelo, nível embutido', () => {
    const codex = CATALOGO_FIXO.codex
    expect(conferirEscolha(codex, 'gpt-6.2-sol', 'ultra')).toEqual({ modelo: 'gpt-6.2-sol', effort: 'ultra' })
    expect(conferirEscolha(codex, null, null)).toEqual({ modelo: null, effort: null })
    expect(conferirEscolha(codex, null, 'ultra')).toEqual({ modelo: null, effort: 'ultra' })
    expect(conferirEscolha(codex, 'gpt-6-luna', 'ultra')).toEqual({ recusa: '--effort do gpt-6-luna aceita low, medium, high, xhigh, max' })
    expect(conferirEscolha(codex, 'claude-opus-5-5', null)).toMatchObject({ recusa: expect.stringContaining('--modelo do Codex aceita gpt-6.2-sol') })
    const agy = CATALOGO_FIXO.agy
    expect(conferirEscolha(agy, 'gemini-4-neon-high', null)).toEqual({ modelo: 'gemini-4-neon-high', effort: null })
    expect(conferirEscolha(agy, 'gemini-4-neon-high', 'low')).toEqual({ recusa: 'o modelo gemini-4-neon-high do Antigravity já traz o nível no id; não passe --effort' })
    expect(conferirEscolha(agy, null, 'max')).toEqual({ modelo: null, effort: 'max' })
    expect(conferirEscolha({ agente: 'agy', fonte: 'lido', modelos: [{ id: 'gemini-x-low', rotulo: 'x', efforts: [] }] }, null, 'high')).toEqual({ modelo: null, effort: 'high' })
  })
})
