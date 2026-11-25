import { describe, expect, it } from 'vitest'
import { type DestinoDoTrabalho, GASTOS, GASTO_INICIAL, MENSAGEM_DO_GASTO, PERFIS, ROTULO_DO_GASTO, ehGasto, escolhaDoGasto, fraseDoGasto, resumoDoPerfil } from './gasto'
import { CATALOGO_FIXO, conferirEscolha, ehModeloDoClaude, ehNivelDeEffort } from './modelos'

const SEGURO_NA_LINHA_DE_COMANDO = /^[^"%^&|<>!\x00-\x1f]*$/

describe('modos de gasto', () => {
  it('são cinco, do mais barato ao mais caro, com Padrão como o inicial da janela (AT-G01)', () => {
    expect(GASTOS).toEqual(['ultra-economico', 'economico', 'padrao', 'maximo', 'all-in'])
    expect(GASTO_INICIAL).toBe('padrao')
    expect(ROTULO_DO_GASTO).toEqual({ 'ultra-economico': 'Ultra Econômico', economico: 'Econômico', padrao: 'Padrão', maximo: 'Máximo', 'all-in': 'All In' })
  })

  it('aceita só os cinco valores exatos (AT-G06)', () => {
    for (const g of GASTOS) expect(ehGasto(g)).toBe(true)
    for (const valor of ['economico ', 'ECONOMICO', 'ultra_economico', 'ultra', 'máximo', 'modo', '', 42, null, undefined, 'turbo', 'toString', '__proto__', {}]) {
      expect(ehGasto(valor)).toBe(false)
    }
    expect(MENSAGEM_DO_GASTO).toBe('o modo de gasto aceita ultra-economico, economico, padrao, maximo, all-in')
  })

  it('abre o orquestrador no modelo e no effort de cada modo, com o Ultra Econômico fora do Opus (AT-G05)', () => {
    expect(PERFIS['ultra-economico'].orquestrador).toEqual({ modelo: 'claude-sonnet-5-5', effort: 'medium' })
    expect(PERFIS.economico.orquestrador).toEqual({ modelo: 'claude-opus-5-5', effort: 'low' })
    expect(PERFIS.padrao.orquestrador).toEqual({ modelo: 'claude-opus-5-5', effort: 'medium' })
    expect(PERFIS.maximo.orquestrador).toEqual({ modelo: 'claude-opus-5-5', effort: 'high' })
    expect(PERFIS['all-in'].orquestrador).toEqual({ modelo: 'claude-opus-5-5', effort: 'xhigh' })
    expect(escolhaDoGasto('ultra-economico')).toEqual({ gasto: 'ultra-economico', modelo: 'claude-sonnet-5-5', effort: 'medium' })
    expect(escolhaDoGasto('economico')).toEqual({ gasto: 'economico', modelo: 'claude-opus-5-5', effort: 'low' })
    expect(escolhaDoGasto('all-in')).toEqual({ gasto: 'all-in', modelo: 'claude-opus-5-5', effort: 'xhigh' })
    expect(escolhaDoGasto(null)).toEqual({ gasto: null, modelo: null, effort: null })
  })

  it('o Máximo é o perfil do antigo All In, só renomeado (D-002 da task dois-modos-de-gasto-extremos)', () => {
    expect(PERFIS.maximo).toEqual({
      orquestrador: { modelo: 'claude-opus-5-5', effort: 'high' },
      workers: {
        build: { agente: 'claude', modelo: 'claude-opus-5-5', effort: 'xhigh' },
        julgamento: { agente: 'claude', modelo: 'claude-fable-5-2', effort: 'high' },
        fatos: { agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'high' },
        mecanico: { agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'high' }
      },
      fable: 'liberado'
    })
  })

  it('Ultra Econômico e All In novos: os perfis de D-003 e D-004', () => {
    expect(PERFIS['ultra-economico']).toEqual({
      orquestrador: { modelo: 'claude-sonnet-5-5', effort: 'medium' },
      workers: {
        build: { agente: 'claude', modelo: 'claude-opus-5-5', effort: 'low' },
        julgamento: { agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'medium' },
        fatos: { agente: 'claude', modelo: 'claude-haiku-5-5', effort: 'low' },
        mecanico: { agente: 'codex', modelo: 'gpt-6-luna', effort: 'medium', alternativa: { agente: 'agy', modelo: 'gemini-4-hydrogen-medium', effort: null, quando: 'cota do Codex no fim' } }
      },
      fable: 'nunca'
    })
    expect(PERFIS['all-in']).toEqual({
      orquestrador: { modelo: 'claude-opus-5-5', effort: 'xhigh' },
      workers: {
        build: { agente: 'claude', modelo: 'claude-opus-5-5', effort: 'max' },
        julgamento: { agente: 'claude', modelo: 'claude-fable-5-2', effort: 'xhigh' },
        fatos: { agente: 'claude', modelo: 'claude-opus-5-5', effort: 'high' },
        mecanico: { agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'high' }
      },
      fable: 'liberado'
    })
  })

  it('só usa modelos e níveis das listas fixas (Claude) e dos catálogos fixos (Codex e agy)', () => {
    const destinos: DestinoDoTrabalho[] = GASTOS.flatMap((g) => Object.values(PERFIS[g].workers))
    for (const d of destinos) {
      if (d.agente !== 'claude') {
        for (const e of [d, ...(d.alternativa ? [d.alternativa] : [])]) expect(conferirEscolha(CATALOGO_FIXO[e.agente], e.modelo, e.effort)).toEqual({ modelo: e.modelo, effort: e.effort })
        continue
      }
      expect(ehModeloDoClaude(d.modelo) && ehNivelDeEffort(d.effort)).toBe(true)
      if (d.alternativa) expect(ehModeloDoClaude(d.alternativa.modelo) && ehNivelDeEffort(d.alternativa.effort)).toBe(true)
    }
  })

  it('manda o mecânico dos dois econômicos para o Codex com modelo e effort (agy quando a cota do Codex acaba), e o build fica no Opus em todos (AT-G24)', () => {
    expect(PERFIS['ultra-economico'].workers.mecanico).toEqual({ agente: 'codex', modelo: 'gpt-6-luna', effort: 'medium', alternativa: { agente: 'agy', modelo: 'gemini-4-hydrogen-medium', effort: null, quando: 'cota do Codex no fim' } })
    expect(PERFIS.economico.workers.mecanico).toEqual({ agente: 'codex', modelo: 'gpt-6.2-sol', effort: 'medium', alternativa: { agente: 'agy', modelo: 'gemini-4-hydrogen-high', effort: null, quando: 'cota do Codex no fim' } })
    expect(PERFIS.padrao.workers.mecanico).toEqual({ agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'medium' })
    expect(PERFIS.maximo.workers.mecanico).toEqual({ agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'high' })
    expect(PERFIS['all-in'].workers.mecanico).toEqual({ agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'high' })
    for (const g of GASTOS) expect(PERFIS[g].workers.build).toMatchObject({ agente: 'claude', modelo: 'claude-opus-5-5' })
    expect(PERFIS['ultra-economico'].fable).toBe('nunca')
    expect(PERFIS.economico.fable).toBe('nunca')
    // Fable nunca aparece como ponto de partida onde a regra o proíbe.
    for (const g of GASTOS.filter((x) => PERFIS[x].fable === 'nunca')) {
      for (const d of Object.values(PERFIS[g].workers)) if (d.agente === 'claude') expect([d.modelo, d.alternativa?.modelo]).not.toContain('claude-fable-5-2')
    }
    // @ts-expect-error o Codex leva modelo e effort (nulo só no agy, com o nível no id)
    const invalido: DestinoDoTrabalho = { agente: 'codex' }
    expect(invalido.agente).toBe('codex')
  })

  it('resume cada perfil numa linha, com "mecânico Codex <modelo> <effort>" nos dois econômicos (AT-G01, AT-G24)', () => {
    expect(resumoDoPerfil('ultra-economico')).toBe(
      'orquestrador Sonnet 5.5 medium · build Opus 5.5 low · julgamento Sonnet 5.5 medium · fatos Haiku 5.5 low · mecânico Codex gpt-6-luna medium · Fable nunca'
    )
    expect(resumoDoPerfil('economico')).toBe(
      'orquestrador Opus 5.5 low · build Opus 5.5 medium · julgamento Sonnet 5.5 high · fatos Haiku 5.5 low · mecânico Codex gpt-6.2-sol medium · Fable nunca'
    )
    expect(resumoDoPerfil('economico')).not.toContain('mecânico Sonnet')
    expect(resumoDoPerfil('padrao')).toBe(
      'orquestrador Opus 5.5 medium · build Opus 5.5 high · julgamento Opus 5.5 high · fatos Sonnet 5.5 medium · mecânico Sonnet 5.5 medium · Fable só em exceção'
    )
    expect(resumoDoPerfil('maximo')).toBe(
      'orquestrador Opus 5.5 high · build Opus 5.5 xhigh · julgamento Fable 5.2 high · fatos Sonnet 5.5 high · mecânico Sonnet 5.5 high · Fable liberado'
    )
    expect(resumoDoPerfil('all-in')).toBe(
      'orquestrador Opus 5.5 xhigh · build Opus 5.5 max · julgamento Fable 5.2 xhigh · fatos Opus 5.5 high · mecânico Sonnet 5.5 high · Fable liberado'
    )
  })

  it('escreve a frase da abertura só com caracteres seguros na linha de comando (Decisão 77)', () => {
    expect(fraseDoGasto('economico')).toBe('Modo de gasto: Econômico (gasto=economico).')
    expect(fraseDoGasto('padrao')).toBe('Modo de gasto: Padrão (gasto=padrao).')
    expect(fraseDoGasto('ultra-economico')).toBe('Modo de gasto: Ultra Econômico (gasto=ultra-economico).')
    expect(fraseDoGasto('maximo')).toBe('Modo de gasto: Máximo (gasto=maximo).')
    expect(fraseDoGasto('all-in')).toBe('Modo de gasto: All In (gasto=all-in).')
    for (const g of GASTOS) expect(SEGURO_NA_LINHA_DE_COMANDO.test(fraseDoGasto(g))).toBe(true)
  })
})
