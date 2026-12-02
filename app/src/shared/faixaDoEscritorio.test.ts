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

  it('preparado, primeiro uso por responder ou trava fora do retrato: sem faixa', () => {
    expect(faixaDoEscritorio(escritorio(trava({ situacao: 'preparado', versaoPreparada: 1 })))).toBeNull()
    expect(faixaDoEscritorio(escritorio(trava(), true))).toBeNull()
    expect(faixaDoEscritorio(escritorio(null))).toBeNull()
  })
})
