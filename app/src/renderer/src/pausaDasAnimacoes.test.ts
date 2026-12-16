// P4: o atributo que pausa as animações infinitas segue o foco e a visibilidade da janela.
import { describe, expect, it } from 'vitest'
import { ATRIBUTO_SEM_FOCO, vigiarFocoDaJanela } from './pausaDasAnimacoes'

function alvo() {
  const ouvintes = new Map<string, Set<() => void>>()
  return {
    addEventListener: (tipo: string, f: () => void) => void (ouvintes.get(tipo) ?? ouvintes.set(tipo, new Set()).get(tipo))?.add(f),
    removeEventListener: (tipo: string, f: () => void) => void ouvintes.get(tipo)?.delete(f),
    disparar: (tipo: string) => ouvintes.get(tipo)?.forEach((f) => f()),
    quantos: () => [...ouvintes.values()].reduce((n, s) => n + s.size, 0)
  }
}

function cenario(comFoco: boolean, hidden = false) {
  const janela = alvo()
  const atributos = new Set<string>()
  const documento = {
    ...alvo(),
    hidden,
    hasFocus: () => comFoco,
    documentElement: { toggleAttribute: (nome: string, ligado: boolean) => (ligado ? atributos.add(nome) : atributos.delete(nome), ligado) }
  }
  return { janela, documento, pausado: () => atributos.has(ATRIBUTO_SEM_FOCO) }
}

describe('vigiarFocoDaJanela', () => {
  it('abre com foco: anima; perde o foco: pausa; volta o foco: anima de novo', () => {
    const c = cenario(true)
    vigiarFocoDaJanela(c.janela, c.documento)
    expect(c.pausado()).toBe(false)
    c.janela.disparar('blur')
    expect(c.pausado()).toBe(true)
    c.janela.disparar('focus')
    expect(c.pausado()).toBe(false)
  })

  it('abre sem foco: já pausada', () => {
    const c = cenario(false)
    vigiarFocoDaJanela(c.janela, c.documento)
    expect(c.pausado()).toBe(true)
  })

  it('escondida (minimizada) pausa mesmo com o foco; visível de novo, anima', () => {
    const c = cenario(true)
    vigiarFocoDaJanela(c.janela, c.documento)
    c.documento.hidden = true
    c.documento.disparar('visibilitychange')
    expect(c.pausado()).toBe(true)
    c.documento.hidden = false
    c.documento.disparar('visibilitychange')
    expect(c.pausado()).toBe(false)
  })

  it('desligar tira os ouvintes e o atributo', () => {
    const c = cenario(false)
    const desligar = vigiarFocoDaJanela(c.janela, c.documento)
    expect(c.pausado()).toBe(true)
    desligar()
    expect(c.pausado()).toBe(false)
    expect(c.janela.quantos() + c.documento.quantos()).toBe(0)
  })
})
