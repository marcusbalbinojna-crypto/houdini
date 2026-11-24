import { describe, expect, it } from 'vitest'
import { type DestinoDoTrabalho, GASTOS, GASTO_INICIAL, MENSAGEM_DO_GASTO, PERFIS, ROTULO_DO_GASTO, ehGasto, escolhaDoGasto, fraseDoGasto, resumoDoPerfil } from './gasto'
import { ehModeloDoClaude, ehNivelDeEffort } from './modelos'

const SEGURO_NA_LINHA_DE_COMANDO = /^[^"%^&|<>!\x00-\x1f]*$/

describe('modos de gasto', () => {
  it('são três, com Padrão como o inicial da janela (AT-G01)', () => {
    expect(GASTOS).toEqual(['economico', 'padrao', 'all-in'])
    expect(GASTO_INICIAL).toBe('padrao')
    expect(ROTULO_DO_GASTO).toEqual({ economico: 'Econômico', padrao: 'Padrão', 'all-in': 'All In' })
  })

  it('aceita só os três valores exatos (AT-G06)', () => {
    for (const g of GASTOS) expect(ehGasto(g)).toBe(true)
    for (const valor of ['economico ', 'ECONOMICO', 'modo', '', 42, null, undefined, 'turbo', 'toString', '__proto__', {}]) expect(ehGasto(valor)).toBe(false)
    expect(MENSAGEM_DO_GASTO).toBe('o modo de gasto aceita economico, padrao, all-in')
  })

  it('abre o orquestrador no Opus 5.5 com o effort de cada modo (AT-G05)', () => {
    expect(PERFIS.economico.orquestrador).toEqual({ modelo: 'claude-opus-5-5', effort: 'low' })
    expect(PERFIS.padrao.orquestrador).toEqual({ modelo: 'claude-opus-5-5', effort: 'medium' })
    expect(PERFIS['all-in'].orquestrador).toEqual({ modelo: 'claude-opus-5-5', effort: 'high' })
    expect(escolhaDoGasto('economico')).toEqual({ gasto: 'economico', modelo: 'claude-opus-5-5', effort: 'low' })
    expect(escolhaDoGasto(null)).toEqual({ gasto: null, modelo: null, effort: null })
  })

  it('só usa modelos e níveis das listas fixas', () => {
    const destinos: DestinoDoTrabalho[] = GASTOS.flatMap((g) => Object.values(PERFIS[g].workers))
    for (const d of destinos) {
      if (d.agente === 'codex') continue
      expect(ehModeloDoClaude(d.modelo) && ehNivelDeEffort(d.effort)).toBe(true)
      if (d.alternativa) expect(ehModeloDoClaude(d.alternativa.modelo) && ehNivelDeEffort(d.alternativa.effort)).toBe(true)
    }
  })

  it('manda o mecânico do Econômico para o Codex, sem modelo nem effort, e o build fica no Opus nos três (AT-G24)', () => {
    expect(PERFIS.economico.workers.mecanico).toEqual({ agente: 'codex' })
    expect(PERFIS.padrao.workers.mecanico).toEqual({ agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'medium' })
    expect(PERFIS['all-in'].workers.mecanico).toEqual({ agente: 'claude', modelo: 'claude-sonnet-5-5', effort: 'high' })
    for (const g of GASTOS) expect(PERFIS[g].workers.build).toMatchObject({ agente: 'claude', modelo: 'claude-opus-5-5' })
    expect(PERFIS.economico.fable).toBe('nunca')
    // @ts-expect-error o Codex não aceita modelo (o app recusaria até a frente 7)
    const invalido: DestinoDoTrabalho = { agente: 'codex', modelo: 'claude-opus-5-5' }
    expect(invalido.agente).toBe('codex')
  })

  it('resume cada perfil numa linha, com "mecânico Codex" no Econômico (AT-G01, AT-G24)', () => {
    expect(resumoDoPerfil('economico')).toBe(
      'orquestrador Opus 5.5 low · build Opus 5.5 medium · julgamento Sonnet 5.5 high · fatos Haiku 5.5 low · mecânico Codex · Fable nunca'
    )
    expect(resumoDoPerfil('economico')).not.toContain('mecânico Sonnet')
    expect(resumoDoPerfil('padrao')).toBe(
      'orquestrador Opus 5.5 medium · build Opus 5.5 high · julgamento Opus 5.5 high · fatos Sonnet 5.5 medium · mecânico Sonnet 5.5 medium · Fable só em exceção'
    )
    expect(resumoDoPerfil('all-in')).toBe(
      'orquestrador Opus 5.5 high · build Opus 5.5 xhigh · julgamento Fable 5.2 high · fatos Sonnet 5.5 high · mecânico Sonnet 5.5 high · Fable liberado'
    )
  })

  it('escreve a frase da abertura só com caracteres seguros na linha de comando (Decisão 77)', () => {
    expect(fraseDoGasto('economico')).toBe('Modo de gasto: Econômico (gasto=economico).')
    expect(fraseDoGasto('padrao')).toBe('Modo de gasto: Padrão (gasto=padrao).')
    expect(fraseDoGasto('all-in')).toBe('Modo de gasto: All In (gasto=all-in).')
    for (const g of GASTOS) expect(SEGURO_NA_LINHA_DE_COMANDO.test(fraseDoGasto(g))).toBe(true)
  })
})
