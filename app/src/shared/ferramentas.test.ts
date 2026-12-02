import { describe, expect, it } from 'vitest'
import {
  DADOS_DAS_FERRAMENTAS,
  FERRAMENTAS,
  avisoDeAusentes,
  ehFerramenta,
  mensagemDeAgenteAusente,
  obrigatoriasAusentes,
  pedeFerramentas,
  situacaoDoTerminal,
  temLogin,
  tituloDoTerminal,
  versaoDaSaida
} from './ferramentas'

describe('versão no --version de cada ferramenta', () => {
  it('lê o formato de cada uma', () => {
    expect(versaoDaSaida('2.1.334 (Claude Code)\n')).toBe('2.1.334')
    expect(versaoDaSaida('codex-cli 0.172.0')).toBe('0.172.0')
    expect(versaoDaSaida('v24.15.0\r\n')).toBe('24.15.0')
    expect(versaoDaSaida('git version 2.54.0.windows.1')).toBe('2.54.0.windows.1')
  })

  it('sem número com ponto, nula', () => {
    expect(versaoDaSaida('')).toBeNull()
    expect(versaoDaSaida('erro: comando desconhecido')).toBeNull()
  })
})

describe('recusa por agente ausente', () => {
  it('cita ~/.local/bin só para o Claude Code', () => {
    expect(mensagemDeAgenteAusente('claude')).toBe('não achei o Claude Code (procurei em ~/.local/bin e no PATH). Instale ou confira em Ferramentas.')
    expect(mensagemDeAgenteAusente('codex')).toBe('não achei o Codex no PATH. Instale ou confira em Ferramentas.')
    expect(mensagemDeAgenteAusente('agy')).not.toContain('.local')
    expect(mensagemDeAgenteAusente('opencode')).not.toContain('.local')
  })

  it('aponta para o painel só onde ele instala (Claude Code e Codex)', () => {
    expect(pedeFerramentas(mensagemDeAgenteAusente('claude'))).toBe(true)
    expect(pedeFerramentas(mensagemDeAgenteAusente('codex'))).toBe(true)
    expect(pedeFerramentas(mensagemDeAgenteAusente('agy'))).toBe(false)
    expect(pedeFerramentas(mensagemDeAgenteAusente('opencode'))).toBe(false)
    expect(pedeFerramentas('falha inesperada no app')).toBe(false)
  })

  it('o que a ação deixou de fazer vai antes do convite, e a recusa com prefixo ainda é reconhecida', () => {
    const texto = mensagemDeAgenteAusente('claude', 'nada foi fechado')
    expect(texto).toBe('não achei o Claude Code (procurei em ~/.local/bin e no PATH); nada foi fechado. Instale ou confira em Ferramentas.')
    expect(pedeFerramentas(`O terminal do app não abriu: ${texto}`)).toBe(true)
  })
})

describe('lista e validação', () => {
  it('as quatro, na ordem do painel, cada uma com instalador e fonte', () => {
    expect(FERRAMENTAS).toEqual(['claude', 'codex', 'node', 'git'])
    for (const id of FERRAMENTAS) {
      expect(DADOS_DAS_FERRAMENTAS[id].instalador).toBeTruthy()
      expect(DADOS_DAS_FERRAMENTAS[id].fonte).toMatch(/^https:\/\//)
    }
  })

  it('só ids da lista; login só nos agentes', () => {
    expect(ehFerramenta('node')).toBe(true)
    expect(ehFerramenta('agy')).toBe(false)
    expect(ehFerramenta(3)).toBe(false)
    expect(temLogin('claude')).toBe(true)
    expect(temLogin('codex')).toBe(true)
    expect(temLogin('git')).toBe(false)
  })
})

describe('obrigatórias ausentes e o aviso do topo', () => {
  const situacao = (id: (typeof FERRAMENTAS)[number], instalada: boolean) => ({ id, instalada, versao: null, caminho: null })

  it('o Codex ausente não conta; antes da primeira detecção, nada', () => {
    expect(obrigatoriasAusentes({ ferramentas: [situacao('claude', true), situacao('codex', false), situacao('node', false), situacao('git', false)] })).toEqual(['node', 'git'])
    expect(obrigatoriasAusentes({ ferramentas: null })).toEqual([])
    expect(obrigatoriasAusentes(null)).toEqual([])
  })

  it('uma, várias, e o Claude Code diz que nenhuma conversa abre', () => {
    expect(avisoDeAusentes([])).toBeNull()
    expect(avisoDeAusentes(['git'])).toBe('Não achei o Git neste PC.')
    expect(avisoDeAusentes(['claude', 'node', 'git'])).toBe('Não achei neste PC: Claude Code, Node.js e Git. Sem o Claude Code, nenhuma conversa abre.')
  })
})

describe('terminal do painel', () => {
  it('título e situação', () => {
    expect(tituloDoTerminal({ ferramenta: 'node', acao: 'instalar' })).toBe('Instalando o Node.js')
    expect(tituloDoTerminal({ ferramenta: 'codex', acao: 'login' })).toBe('Login no Codex')
    const t = { id: 'F-node-1', ferramenta: 'node' as const, acao: 'instalar' as const }
    expect(situacaoDoTerminal({ ...t, vivo: true, codigo: null })).toBe('rodando')
    expect(situacaoDoTerminal({ ...t, vivo: false, codigo: 0 })).toBe('terminou')
    // No instalar, o código é o do PowerShell (0 ou 1), não o do instalador: a tela não promete mais que isso.
    expect(situacaoDoTerminal({ ...t, vivo: false, codigo: 1 })).toBe('terminou com erro (código 1 do PowerShell)')
    // No login, o processo é o próprio agente: o código é dele.
    expect(situacaoDoTerminal({ id: 'F-codex-2', ferramenta: 'codex', acao: 'login', vivo: false, codigo: 3 })).toBe('terminou com o código 3')
  })

  it('atualizar e conferir (modo escritório): o atualizar é o instalador; a conferência é o próprio claude', () => {
    expect(tituloDoTerminal({ ferramenta: 'claude', acao: 'atualizar' })).toBe('Atualizando o Claude Code')
    expect(tituloDoTerminal({ ferramenta: 'claude', acao: 'conferir' })).toBe('Conferindo a trava no Claude Code (/status)')
    expect(situacaoDoTerminal({ id: 'F-claude-3', ferramenta: 'claude', acao: 'atualizar', vivo: false, codigo: 1 })).toBe('terminou com erro (código 1 do PowerShell)')
    expect(situacaoDoTerminal({ id: 'F-claude-4', ferramenta: 'claude', acao: 'conferir', vivo: false, codigo: 1 })).toBe('terminou com o código 1')
  })
})
