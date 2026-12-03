import { describe, expect, it } from 'vitest'
import type { Sessao } from '@shared/protocolo'
import { type EstadoDoMenu, acoesDaSessao, posicionarMenu, teclaDoMenu } from './acoesDaSessao'

type S = Pick<Sessao, 'origem' | 'encerrada' | 'retomada' | 'conversa'>
const app = (extra: Partial<S> = {}): S => ({ origem: 'app', encerrada: false, retomada: null, conversa: null, ...extra })
const normal: EstadoDoMenu = { fixada: false, atual: false, confirmandoEncerrar: false, ocupado: false }
const ids = (s: S, e: Partial<EstadoDoMenu> = {}) => acoesDaSessao(s, { ...normal, ...e }).map((a) => a.id)

describe('acoesDaSessao', () => {
  it('sessão do app viva (orquestrador, worker ou avulsa): abrir, fixar e encerrar por último, separado', () => {
    const acoes = acoesDaSessao(app(), normal)
    expect(acoes.map((a) => a.id)).toEqual(['abrir', 'fixar', 'encerrar'])
    expect(acoes.at(-1)).toMatchObject({ rotulo: 'Encerrar', separada: true })
    expect(acoes.find((a) => a.id === 'retomar')).toBeUndefined()
  })

  it('o segundo clique: o Encerrar vira "Confirmar encerrar", com atenção', () => {
    const encerrar = acoesDaSessao(app(), { ...normal, confirmandoEncerrar: true }).find((a) => a.id === 'encerrar')
    expect(encerrar).toMatchObject({ rotulo: 'Confirmar encerrar', atencao: true })
  })

  it('encerrada: Retomar no lugar do Encerrar', () => {
    expect(ids(app({ encerrada: true }))).toEqual(['abrir', 'retomar', 'fixar'])
    expect(acoesDaSessao(app({ encerrada: true }), normal)[1].desabilitada).toBe(false)
  })

  it('Retomar com as travas do cabeçalho: trazendo, em outro serviço ou já retomando', () => {
    const retomar = (s: S, e: Partial<EstadoDoMenu> = {}) => acoesDaSessao(s, { ...normal, ...e }).find((a) => a.id === 'retomar')
    expect(retomar(app({ encerrada: true, retomada: { tipo: 'trazendo', texto: '' } as Sessao['retomada'] }))?.desabilitada).toBe(true)
    const outro = retomar(app({ encerrada: true, retomada: { tipo: 'em-outro-servico', texto: '' } as Sessao['retomada'] }))
    expect(outro?.desabilitada).toBe(true)
    expect(outro?.dica).toMatch(/outra versão/)
    expect(retomar(app({ encerrada: true }), { ocupado: true })?.desabilitada).toBe(true)
  })

  it('sessão do Orca: sem encerrar nem retomar (as chamadas são só das sessões do app)', () => {
    expect(ids({ origem: 'orca', encerrada: false, retomada: null, conversa: null })).toEqual(['abrir', 'fixar'])
  })

  it('fixada: Desafixar; aberta no centro: sem Abrir; com código: Copiar', () => {
    const acoes = acoesDaSessao(app({ conversa: 'C-123abc' }), { ...normal, fixada: true, atual: true })
    expect(acoes.map((a) => a.id)).toEqual(['fixar', 'copiar-codigo', 'encerrar'])
    expect(acoes[0].rotulo).toBe('Desafixar do topo')
    expect(acoes[1].dica).toBe('C-123abc')
  })
})

describe('teclaDoMenu', () => {
  const tecla = (key: string, extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }> = {}) =>
    teclaDoMenu({ key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...extra })
  it('tecla de menu e Shift+F10 abrem; F10 sozinho e com Ctrl não', () => {
    expect(tecla('ContextMenu')).toBe(true)
    expect(tecla('F10', { shiftKey: true })).toBe(true)
    expect(tecla('F10')).toBe(false)
    expect(tecla('F10', { shiftKey: true, ctrlKey: true })).toBe(false)
    expect(tecla('f')).toBe(false)
  })
})

describe('posicionarMenu', () => {
  const janela = { largura: 1000, altura: 800 }
  const menu = { largura: 200, altura: 150 }
  it('cabendo, nasce no ponteiro', () => {
    expect(posicionarMenu({ x: 100, y: 100 }, menu, janela)).toEqual({ x: 100, y: 100 })
  })
  it('perto da borda de baixo, abre para cima do ponteiro', () => {
    expect(posicionarMenu({ x: 100, y: 750 }, menu, janela)).toEqual({ x: 100, y: 600 })
  })
  it('pelo teclado, sobe a partir da cabeça da linha', () => {
    expect(posicionarMenu({ x: 100, y: 780, topo: 750 }, menu, janela)).toEqual({ x: 100, y: 600 })
  })
  it('perto da borda da direita, recua', () => {
    expect(posicionarMenu({ x: 950, y: 100 }, menu, janela)).toEqual({ x: 792, y: 100 })
  })
  it('sem espaço acima do ponteiro: encosta na borda de baixo', () => {
    expect(posicionarMenu({ x: 10, y: 100 }, menu, { largura: 1000, altura: 200 })).toEqual({ x: 10, y: 42 })
  })
  it('janela menor que o menu: encosta na margem de cima', () => {
    expect(posicionarMenu({ x: 10, y: 50 }, menu, { largura: 1000, altura: 100 })).toEqual({ x: 10, y: 8 })
  })
})
