// S3 c: a conversa só fica aberta (com a releitura de 1,5 s no motor) quando o chat está à vista.
import { describe, expect, it } from 'vitest'
import type { Sessao } from '@shared/protocolo'
import { chatAVista, leituraDaConversa } from './leituraDaConversa'

const sessao = (id: string, extra: Partial<Pick<Sessao, 'origem' | 'agente'>> = {}): Pick<Sessao, 'id' | 'origem' | 'agente'> => ({ id, origem: 'app', agente: 'claude', ...extra })

describe('chatAVista', () => {
  it('sessão do Orca: sempre o chat lido do Orca, qualquer que seja a vista guardada', () => {
    expect(chatAVista(sessao('orca-1', { origem: 'orca' }), {}, 'terminal')).toBe(true)
    expect(chatAVista(sessao('orca-1', { origem: 'orca' }), { 'orca-1': 'terminal' }, 'terminal')).toBe(true)
  })

  it('sessão do app do Claude Code: a vista escolhida nela, senão a padrão de Ajustes', () => {
    expect(chatAVista(sessao('T-1'), {}, 'terminal')).toBe(false)
    expect(chatAVista(sessao('T-1'), {}, 'chat')).toBe(true)
    expect(chatAVista(sessao('T-1'), { 'T-1': 'chat' }, 'terminal')).toBe(true)
    expect(chatAVista(sessao('T-1'), { 'T-1': 'terminal' }, 'chat')).toBe(false)
  })

  it('sessão do app sem chat (Codex, agy): só terminal, nunca lê a conversa', () => {
    expect(chatAVista(sessao('T-2', { agente: 'codex' }), { 'T-2': 'chat' }, 'chat')).toBe(false)
  })
})

describe('leituraDaConversa', () => {
  it('chat à vista na tela Conversas: abre (com a releitura)', () => {
    expect(leituraDaConversa({ tela: 'conversas', sessao: 'T-1', conhecida: true, comChat: true })).toEqual({ acao: 'abrir', sessao: 'T-1' })
  })

  it('vista Terminal: só marca como vista (abre e fecha), sem a releitura de 1,5 s', () => {
    expect(leituraDaConversa({ tela: 'conversas', sessao: 'T-1', conhecida: true, comChat: false })).toEqual({ acao: 'marcar', sessao: 'T-1' })
  })

  it('outra tela ou nenhuma sessão: fecha', () => {
    expect(leituraDaConversa({ tela: 'fluxo', sessao: 'T-1', conhecida: true, comChat: true })).toEqual({ acao: 'fechar' })
    expect(leituraDaConversa({ tela: 'quadro', sessao: 'T-1', conhecida: false, comChat: false })).toEqual({ acao: 'fechar' })
    expect(leituraDaConversa({ tela: 'conversas', sessao: null, conhecida: false, comChat: false })).toEqual({ acao: 'fechar' })
  })

  it('sessão que o motor ainda não conhece (antes do primeiro retrato): espera, sem abrir nem fechar', () => {
    expect(leituraDaConversa({ tela: 'conversas', sessao: 'T-9', conhecida: false, comChat: false })).toEqual({ acao: 'esperar' })
    expect(leituraDaConversa({ tela: 'conversas', sessao: 'T-9', conhecida: false, comChat: true })).toEqual({ acao: 'esperar' })
  })
})
