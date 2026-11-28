// A linha de evento do chat: fechada, só o resumo; aberta (clique ou Enter no botão), o texto original inteiro.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { EntradaDaConversa } from '@shared/protocolo'
import { emBlocos } from '../util'
import { LinhaDeEvento } from './LinhaDeEvento'

const XML =
  '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n<summary>Background command "Rodar check" completed (exit code 0)</summary>\n</task-notification>'
const evento = { tipo: 'segundo-plano' as const, resumo: 'Comando em segundo plano concluído · código 0 · Rodar check' }

describe('LinhaDeEvento', () => {
  it('fechada: um botão com o resumo, sem o texto original', () => {
    const html = renderToStaticMarkup(createElement(LinhaDeEvento, { evento, texto: XML }))
    expect(html).toContain('<button type="button" class="resumo-do-evento" aria-expanded="false"')
    expect(html).toContain('Comando em segundo plano concluído · código 0 · Rodar check')
    expect(html).not.toContain('task-notification')
  })

  it('aberta: o texto original como veio, escapado', () => {
    const html = renderToStaticMarkup(createElement(LinhaDeEvento, { evento, texto: XML, abertaDeInicio: true }))
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('class="evento-da-conversa aberta"')
    expect(html).toContain('<pre class="original-do-evento">&lt;task-notification&gt;')
    expect(html).toContain('Background command &quot;Rodar check&quot; completed (exit code 0)')
  })
})

describe('emBlocos com eventos', () => {
  it('entrada com evento vira bloco de evento, nunca mensagem do Marcus', () => {
    const entradas: EntradaDaConversa[] = [
      { papel: 'user', texto: 'Use a skill orq. Conversa C-1. Projeto em C:/p. Leia o pedido…', ferramentas: [], evento: { tipo: 'abertura', resumo: 'Conversa aberta pelo app · C-1' } },
      { papel: 'assistant', texto: 'Lendo.', ferramentas: ['Read'] },
      { papel: 'user', texto: XML, ferramentas: [], evento },
      { papel: 'user', texto: 'siga', ferramentas: [] }
    ]
    expect(emBlocos(entradas).map((b) => (b.tipo === 'mensagem' ? `${b.tipo}:${b.entrada.papel}` : b.tipo))).toEqual([
      'evento',
      'mensagem:assistant',
      'ferramentas',
      'evento',
      'mensagem:user'
    ])
  })
})
