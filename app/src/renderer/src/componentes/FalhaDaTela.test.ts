// O projeto não monta componentes num DOM (vitest em node, sem jsdom): o boundary é conferido pelas partes que o React
// chama (getDerivedStateFromError e render) e pelo HTML estático da tela de erro.
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FalhaDaTela, recarregarATela, textoDoErro } from './FalhaDaTela'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FalhaDaTela (mapa do congelamento, seção 6)', () => {
  it('sem erro, mostra os filhos como estão', () => {
    const filho = createElement('span', null, 'tela')
    const b = new FalhaDaTela({ children: filho })
    expect(b.render()).toBe(filho)
  })

  it('o erro no render vira a tela com "Recarregar a tela" e a mensagem', () => {
    const b = new FalhaDaTela({ children: null })
    b.state = FalhaDaTela.getDerivedStateFromError(new TypeError("Cannot read properties of undefined (reading 'sessoes')"))
    const html = renderToStaticMarkup(b.render() as ReactElement)
    expect(html).toContain('role="alert"')
    expect(html).toContain('Recarregar a tela')
    expect(html).toContain('reading &#x27;sessoes&#x27;')
  })

  it('o texto do erro aceita o que vier e tem teto', () => {
    expect(textoDoErro(new Error('x'))).toBe('x')
    expect(textoDoErro(new RangeError(''))).toBe('RangeError')
    expect(textoDoErro('texto')).toBe('texto')
    expect(textoDoErro({ nada: 1 })).toBe('erro desconhecido')
    expect(textoDoErro(new Error('y'.repeat(2_000)))).toHaveLength(500)
  })

  it('o botão pede ao main o reload pela ponte, com o motivo', () => {
    const recarregarTela = vi.fn()
    vi.stubGlobal('window', { orq: { recarregarTela } })
    recarregarATela('quebrou')
    expect(recarregarTela).toHaveBeenCalledWith('quebrou')
  })

  it('sem a ponte (fora do Electron), recarrega a página', () => {
    const reload = vi.fn()
    vi.stubGlobal('window', {})
    vi.stubGlobal('location', { reload })
    recarregarATela('quebrou')
    expect(reload).toHaveBeenCalled()
  })
})
