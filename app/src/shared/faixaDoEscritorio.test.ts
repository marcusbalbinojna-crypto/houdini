import { describe, expect, it } from 'vitest'
import type { EstadoDaTrava, EstadoDoEscritorio } from './escritorio'
import { BOTAO_DE_PREPARAR, faixaDoEscritorio } from './faixaDoEscritorio'

const trava = (t: Partial<EstadoDaTrava> = {}): EstadoDaTrava => ({
  situacao: 'nao-preparado',
  versaoDoModelo: 1,
  versaoPreparada: null,
  caminho: 'C:\\Program Files\\ClaudeCode\\managed-settings.d\\houdini.json',
  texto: '{}\n',
  limite: 'limite',
  motivo: null,
  avisoDaConfiguracao: null,
  preparo: 'parado',
  terminalDaConferencia: null,
  ...t
})

const escritorio = (t: EstadoDaTrava | null, primeiroUso = false): EstadoDoEscritorio => ({
  pessoa: { pessoa: primeiroUso ? null : 'Ana', pastaBase: 'Z:\\projetos', pastaDaPessoa: primeiroUso ? null : 'Z:\\projetos\\Ana', primeiroUso, nomeSugerido: 'ana' },
  trava: t,
  argumentosIgnorados: []
})

describe('faixa do modo escritório', () => {
  it('AT-ESC-01: modo desligado (retrato nulo ou sem o campo) não mostra faixa nenhuma', () => {
    expect(faixaDoEscritorio(null)).toBeNull()
    expect(faixaDoEscritorio(undefined)).toBeNull()
  })

  it('AT-U2-1: PC não preparado mostra o aviso e o botão "Preparar este PC"', () => {
    const f = faixaDoEscritorio(escritorio(trava()))
    expect(f).toEqual({ texto: 'Este PC não está preparado: o Claude Code ainda não tem a trava do Houdini.', tom: 'atencao', botao: BOTAO_DE_PREPARAR })
    expect(BOTAO_DE_PREPARAR).toBe('Preparar este PC')
  })

  it('M11: a última tentativa que falhou aparece com o motivo, e o botão continua', () => {
    const f = faixaDoEscritorio(escritorio(trava({ motivo: 'Você cancelou a janela do Windows: nada foi gravado.' })))
    expect(f).toEqual({ texto: 'Este PC não está preparado. Você cancelou a janela do Windows: nada foi gravado.', tom: 'erro', botao: BOTAO_DE_PREPARAR })
  })

  it('AT-U4-1: modelo novo diz "precisa ser preparado de novo (modelo 1 → 2)", com o mesmo botão', () => {
    const f = faixaDoEscritorio(escritorio(trava({ situacao: 'modelo-novo', versaoPreparada: 1, versaoDoModelo: 2 })))
    expect(f).toEqual({ texto: 'Este PC precisa ser preparado de novo (modelo 1 → 2).', tom: 'atencao', botao: BOTAO_DE_PREPARAR })
  })

  it('AT-U4-2: arquivo ausente diz "o arquivo da trava sumiu", com o mesmo botão', () => {
    const f = faixaDoEscritorio(escritorio(trava({ situacao: 'arquivo-sumiu', versaoPreparada: 1 })))
    expect(f?.texto).toContain('o arquivo da trava sumiu')
    expect(f?.texto).toContain('precisa ser preparado de novo')
    expect(f?.botao).toBe(BOTAO_DE_PREPARAR)
    expect(f?.tom).toBe('erro')
  })

  it('M17: arquivo mudado diz "foi mudado", com o mesmo botão', () => {
    const f = faixaDoEscritorio(escritorio(trava({ situacao: 'arquivo-diferente', versaoPreparada: 1 })))
    expect(f?.texto).toContain('o arquivo da trava foi mudado')
    expect(f?.botao).toBe(BOTAO_DE_PREPARAR)
  })

  it('M11 + M17: o preparo de novo que falhou mostra a situação e o motivo', () => {
    const f = faixaDoEscritorio(escritorio(trava({ situacao: 'modelo-novo', versaoPreparada: 1, versaoDoModelo: 2, motivo: 'Você cancelou a janela do Windows: nada foi gravado.' })))
    expect(f).toEqual({
      texto: 'Este PC precisa ser preparado de novo (modelo 1 → 2). Você cancelou a janela do Windows: nada foi gravado.',
      tom: 'erro',
      botao: BOTAO_DE_PREPARAR
    })
  })

  it('S3: PC preparado com additionalDirectories na configuração da pessoa mostra o aviso', () => {
    const aviso = 'A sua configuração do Claude Code (~/.claude/settings.json) tem additionalDirectories: o agente pode gravar fora.'
    const f = faixaDoEscritorio(escritorio(trava({ situacao: 'preparado', versaoPreparada: 1, avisoDaConfiguracao: aviso })))
    expect(f).toEqual({ texto: `Este PC está preparado. ${aviso}`, tom: 'atencao', botao: BOTAO_DE_PREPARAR })
    // A situação que pede o preparo vem antes do aviso.
    expect(faixaDoEscritorio(escritorio(trava({ situacao: 'arquivo-sumiu', versaoPreparada: 1, avisoDaConfiguracao: aviso })))?.texto).toContain('sumiu')
  })

  it('AT-ESC-01: com o modo desligado (retrato nulo), nenhuma das faixas da U4 aparece', () => {
    expect(faixaDoEscritorio(null)).toBeNull()
    // Primeiro uso por responder também esconde as da U4.
    expect(faixaDoEscritorio(escritorio(trava({ situacao: 'modelo-novo', versaoPreparada: 1, versaoDoModelo: 2 }), true))).toBeNull()
  })

  it('preparado, primeiro uso por responder ou trava fora do retrato: sem faixa', () => {
    expect(faixaDoEscritorio(escritorio(trava({ situacao: 'preparado', versaoPreparada: 1 })))).toBeNull()
    expect(faixaDoEscritorio(escritorio(trava(), true))).toBeNull()
    expect(faixaDoEscritorio(escritorio(null))).toBeNull()
  })
})
