// O pulso da marca do topo (P4): atrás da ponta, dois halos sem o corpo da linha, que se cruzam por opacidade no CSS.
// Uma cópia inteira da ponta somava cobertura nas bordas e clareava a ponta no tamanho real; por isso o filtro dos
// halos parte só do contorno (SourceAlpha) e não devolve a linha (sem SourceGraphic nem feMerge).
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MarcaHoudini } from './MarcaHoudini'

const marca = (pulso?: boolean) => createElement(MarcaHoudini, { estado: 'trabalhando', altura: 44, pulso })
const filtros = (html: string) => [...html.matchAll(/<filter id="([^"]+)"/g)].map((m) => m[1])
const usados = (html: string) => [...html.matchAll(/filter="url\(#([^)]+)\)"/g)].map((m) => m[1])

describe('MarcaHoudini', () => {
  it('sem pulso: só a arte e a ponta, sem halos nem filtros', () => {
    const html = renderToStaticMarkup(marca())
    expect(html).toContain('class="h-ponta"')
    expect(html).not.toContain('h-brilho')
    expect(filtros(html)).toEqual([])
  })

  it('com pulso: o halo largo e o curto, cada um com o filtro dele, na mesma marca', () => {
    const html = renderToStaticMarkup(marca(true))
    expect(html).toContain('class="h-brilho h-brilho-largo"')
    expect(html).toContain('class="h-brilho h-brilho-curto"')
    const ids = filtros(html)
    expect(ids).toHaveLength(2)
    expect(usados(html)).toEqual(ids)
    // O id vai num url(#...): sem os caracteres que o useId usa como delimitador.
    for (const id of ids) expect(id).toMatch(/^[\w-]+$/)
    // A ponta vem depois dos halos, por cima deles.
    expect(html.indexOf('class="h-ponta"')).toBeGreaterThan(html.lastIndexOf('h-brilho'))
  })

  it('os filtros desenham só o halo: desfoque do contorno na cor, sem a linha', () => {
    const html = renderToStaticMarkup(marca(true))
    expect(html).toContain('in="SourceAlpha"')
    expect(html).not.toContain('SourceGraphic')
    expect(html).not.toContain('feMerge')
    // Os mesmos halos do drop-shadow de antes: 30 e 10 de desvio (o Chromium usa o raio como desvio), 70% e 35%.
    expect(html).toMatch(/stdDeviation="30"[^]*flood-opacity="0.7"/)
    expect(html).toMatch(/stdDeviation="10"[^]*flood-opacity="0.35"/)
  })

  it('duas marcas com pulso na mesma tela não dividem os filtros', () => {
    const html = renderToStaticMarkup(createElement(Fragment, null, marca(true), marca(true)))
    const ids = filtros(html)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
    expect(usados(html)).toEqual(ids)
  })
})
