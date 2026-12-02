// A recusa do "Trazer para o app": quando falta o Claude Code, o diálogo leva ao painel Ferramentas.
import { type ReactElement, createElement, isValidElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { mensagemDeAgenteAusente } from '@shared/ferramentas'
import { RecusaDoTrazer } from './TrazerParaOApp'

/** Os botões da árvore devolvida pelo componente, sem montar o React. */
function botoes(no: unknown): ReactElement<{ onClick(): void; children: unknown }>[] {
  if (Array.isArray(no)) return no.flatMap(botoes)
  if (!isValidElement<{ children?: unknown; onClick?: () => void }>(no)) return []
  const proprios = no.type === 'button' ? [no as ReactElement<{ onClick(): void; children: unknown }>] : []
  return [...proprios, ...botoes(no.props.children)]
}

describe('RecusaDoTrazer', () => {
  // A mesma recusa do motor (estado.ts) quando o claude falta: nada foi fechado no Orca.
  const semClaude = mensagemDeAgenteAusente('claude', 'nada foi fechado')
  const nada = () => undefined

  it('falta o Claude Code: a recusa e o botão "Abrir Ferramentas"', () => {
    const html = renderToStaticMarkup(createElement(RecusaDoTrazer, { erro: semClaude, aoFechar: nada, abrirFerramentas: nada }))
    expect(html).toContain('Não achei o Claude Code')
    expect(html).toContain('role="alert"')
    expect(html).toMatch(/<button[^>]*>.*Abrir Ferramentas<\/button>/)
  })

  it('o clique fecha o diálogo e abre o painel Ferramentas, nessa ordem', () => {
    const ordem: string[] = []
    const aoFechar = vi.fn(() => ordem.push('fechar'))
    const abrirFerramentas = vi.fn((abertas: boolean) => ordem.push(`ferramentas:${abertas}`))
    const [botao, ...outros] = botoes(RecusaDoTrazer({ erro: semClaude, aoFechar, abrirFerramentas }))
    expect(outros).toHaveLength(0)
    botao.props.onClick()
    expect(ordem).toEqual(['fechar', 'ferramentas:true'])
  })

  it('outra recusa: só o texto, sem botão', () => {
    const erro = 'esta conversa já está aberta no app'
    const html = renderToStaticMarkup(createElement(RecusaDoTrazer, { erro, aoFechar: nada, abrirFerramentas: nada }))
    expect(html).toContain('Esta conversa já está aberta no app')
    expect(html).not.toContain('<button')
    expect(botoes(RecusaDoTrazer({ erro, aoFechar: nada, abrirFerramentas: nada }))).toHaveLength(0)
  })
})
