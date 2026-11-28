// O node do Fluxo pelo teclado e pelo leitor de tela (revisão do Fluxo, P1, P7 e P14).
import { describe, expect, it } from 'vitest'
import type { EstadoDoNode } from '@shared/fluxo'
import { LEGENDA, acaoDaTecla, rotuloAcessivel, rotuloDoEstado } from './NodeDoFluxo'

describe('node do Fluxo', () => {
  it('P1: Enter e Espaço abrem o node; Esc fecha a dica; as demais teclas não fazem nada', () => {
    expect(acaoDaTecla('Enter')).toBe('abrir')
    expect(acaoDaTecla(' ')).toBe('abrir')
    expect(acaoDaTecla('Escape')).toBe('fechar-dica')
    expect(acaoDaTecla('a')).toBeNull()
    expect(acaoDaTecla('Tab')).toBeNull()
  })

  it('P1: o nome acessível tem o tipo, o título e o estado, e diz que abre a conversa quando abre', () => {
    const worker = { tipo: 'worker' as const, titulo: 'claude · Haiku 5.5', estado: 'trabalhando' as const, alvo: { tipo: 'sessao' as const, sessao: 's' } }
    expect(rotuloAcessivel(worker)).toBe('Worker claude · Haiku 5.5, trabalhando. Abre a conversa')
    expect(rotuloAcessivel({ ...worker, estado: 'fechado', rotuloDoEstado: 'encerrada', alvo: null })).toBe('Worker claude · Haiku 5.5, encerrada')
    expect(rotuloAcessivel({ tipo: 'subagente', titulo: 'Explore', estado: 'feito', rotuloDoEstado: 'terminou', alvo: null })).toBe('Subagente Explore, terminou')
  })

  it('P7: o rótulo do estado é o da lista de Conversas ("parada", "fechada"), ou o do próprio node', () => {
    expect(rotuloDoEstado({ estado: 'parado' })).toBe('parada')
    expect(rotuloDoEstado({ estado: 'fechado' })).toBe('fechada')
    expect(rotuloDoEstado({ estado: 'fechado', rotuloDoEstado: 'encerrada' })).toBe('encerrada')
  })

  it('P7: a legenda tem todos os estados de node, "parada" incluída', () => {
    const todos: EstadoDoNode[] = ['trabalhando', 'esperando', 'parado', 'feito', 'fechado']
    expect(LEGENDA.map(([estado]) => estado)).toEqual(todos)
    expect(LEGENDA.map(([, rotulo]) => rotulo)).toEqual(['trabalhando', 'esperando você', 'parada', 'feito', 'fechada ou encerrada'])
  })
})
