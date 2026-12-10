// O cartão "Confirmar a Tarefa" (T14) mostra o executável de cada app da lista, que é o que a Tarefa aprova (M3).
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { OPCOES_DA_PROPOSTA, perguntaDaProposta } from '@shared/propostaDeTarefa'
import type { DecisaoCartao } from '@shared/protocolo'
import { CartaoDeDecisao } from './CartaoDeDecisao'

vi.mock('../estado', () => ({ useOrq: () => ({ avisar: () => undefined }), useAgora: () => Date.parse('2026-12-09T12:00:00Z'), mensagemDeErro: String }))

const decisao = (apps: { executavel: string; nome: string }[]): DecisaoCartao => ({
  id: 'D-001',
  tipo: 'confirmar-tarefa',
  tarefa: { nome: 'Conta do dia', pedido: 'Some 2+2 na Calculadora', projetoId: 'P-x', horario: '30 8 * * *', computerUse: true, apps },
  categoria: 'escopo',
  pergunta: perguntaDaProposta('Conta do dia'),
  opcoes: [...OPCOES_DA_PROPOSTA],
  origem: null,
  criadaEm: '2026-12-09T11:59:00.000Z',
  resposta: null,
  respondidaEm: null,
  avisadaEm: null,
  erro: null
})

const html = (d: DecisaoCartao) => renderToStaticMarkup(createElement(CartaoDeDecisao, { task: { projetoId: 'P-x', id: 'T-1', titulo: 'x', projeto: 'Projeto' }, decisao: d }))

describe('cartão "Confirmar a Tarefa"', () => {
  it('M3: o nome livre vem com o executável que a Tarefa aprova; sem nome diferente, só o executável', () => {
    expect(html(decisao([{ executavel: 'outlook', nome: 'Calculadora' }]))).toContain('sim · Calculadora (outlook)')
    expect(html(decisao([{ executavel: 'calculatorapp', nome: 'calculatorapp' }, { executavel: 'excel', nome: 'Excel' }]))).toContain('sim · calculatorapp, Excel (excel)')
  })
})
