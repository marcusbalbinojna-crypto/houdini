import { describe, expect, it } from 'vitest'
import { LIMITE_DO_MOTIVO, MODELOS_DO_CLAUDE, NIVEIS_DE_EFFORT, ehModeloDoClaude, ehNivelDeEffort, rotuloDoEffort, rotuloDoModelo } from './modelos'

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
