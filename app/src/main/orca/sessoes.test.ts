import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Sessao } from '@shared/protocolo'
import {
  type AgenteDoCli,
  type RepoDoCli,
  type TerminalDoCli,
  diferencas,
  juntarSessoes,
  paineisSemTerminal,
  projetosDosRepos
} from './sessoes'

const amostra = <T>(nome: string): T => JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'test', 'amostras', nome), 'utf8')).result
const agentes = amostra<{ agents: AgenteDoCli[] }>('agent-list.json').agents
const terminais = amostra<{ terminals: TerminalDoCli[] }>('terminal-list.json').terminals
const projetos = projetosDosRepos(amostra<{ repos: RepoDoCli[] }>('repo-list.json').repos)

describe('juntarSessoes com a resposta real do CLI (16 sessões, 7 projetos)', () => {
  const sessoes = juntarSessoes(agentes, terminais, projetos, new Map(), new Map(), 1000)

  it('toda sessão do agent list aparece, com projeto, título e estado (SC1)', () => {
    expect(sessoes).toHaveLength(agentes.length)
    for (const s of sessoes) {
      expect(projetos.map((p) => p.id)).toContain(s.projetoId)
      expect(s.projeto).toMatch(/^projeto-/)
      expect(s.titulo).not.toBe('')
      expect(['working', 'blocked', 'waiting', 'done']).toContain(s.estado)
    }
  })

  it('casa sessão e terminal pela paneKey; as sem terminal vivo ficam adormecidas e sem escrita', () => {
    const casadas = sessoes.filter((s) => s.terminal)
    expect(casadas).toHaveLength(11)
    expect(casadas.every((s) => s.aceitaEscrita && s.terminal?.startsWith('term_'))).toBe(true)
    const adormecidas = sessoes.filter((s) => s.adormecida)
    expect(adormecidas).toHaveLength(5)
    expect(adormecidas.every((s) => !s.aceitaEscrita && s.terminal === null)).toBe(true)
  })
})

describe('juntarSessoes', () => {
  const agente: AgenteDoCli = { orcaSessionId: 's1', agent: 'claude', state: 'working', worktreeId: 'r1::C:/p', paneKey: 'tab:leaf', hostId: 'local' }
  const projetosR1 = [{ id: 'r1', nome: 'p', caminho: 'C:\\p' }]

  it('usa o terminal devolvido pelo agent launch enquanto o terminal list não o traz', () => {
    const conhecidos = new Map([['tab:leaf', { handle: 'term_novo', paneKey: 'tab:leaf', em: 1000 }]])
    const [s] = juntarSessoes([agente], [], projetosR1, conhecidos, new Map(), 5000)
    expect(s.terminal).toBe('term_novo')
    expect(s.aceitaEscrita).toBe(true)
    const [depois] = juntarSessoes([agente], [], projetosR1, conhecidos, new Map(), 60_000)
    expect(depois.terminal).toBeNull()
  })

  it('terminal sem escrita não aceita mensagem', () => {
    const [s] = juntarSessoes([agente], [{ handle: 'term_x', tabId: 'tab', leafId: 'leaf', writable: false }], projetosR1, new Map(), new Map(), 0)
    expect(s.terminal).toBe('term_x')
    expect(s.aceitaEscrita).toBe(false)
  })

  it('guarda quando a sessão entrou no estado atual', () => {
    const anterior = new Map<string, Sessao>()
    const [primeira] = juntarSessoes([agente], [], projetosR1, new Map(), anterior, 100)
    anterior.set('s1', primeira)
    const [mesma] = juntarSessoes([agente], [], projetosR1, new Map(), anterior, 900)
    expect(mesma.desde).toBe(100)
    const [mudou] = juntarSessoes([{ ...agente, state: 'done' }], [], projetosR1, new Map(), anterior, 1500)
    expect(mudou.desde).toBe(1500)
  })

  it('criação da sessão do Orca: presa na primeira vez vista e não muda com a atividade (ordem estável da lista)', () => {
    const anterior = new Map<string, Sessao>()
    // O CLI não diz quando a sessão começou: a primeira vez vale o último sinal dela, sem passar de agora.
    const [primeira] = juntarSessoes([{ ...agente, updatedAt: 400 }], [], projetosR1, new Map(), anterior, 1000)
    expect(primeira.criadaEm).toBe(400)
    anterior.set('s1', primeira)
    const [depois] = juntarSessoes([{ ...agente, updatedAt: 5000 }], [], projetosR1, new Map(), anterior, 6000)
    expect(depois).toMatchObject({ atualizadaEm: 5000, criadaEm: 400 })
    // Sessão que nasce depois entra acima das que já estavam; sem updatedAt (ou no futuro), vale agora.
    const [nova] = juntarSessoes([{ ...agente, orcaSessionId: 's2', updatedAt: undefined }], [], projetosR1, new Map(), anterior, 7000)
    expect(nova.criadaEm).toBe(7000)
    const [adiantada] = juntarSessoes([{ ...agente, orcaSessionId: 's3', updatedAt: 9999 }], [], projetosR1, new Map(), anterior, 8000)
    expect(adiantada.criadaEm).toBe(8000)
  })

  it('ignora sessões de outras máquinas e estado desconhecido vira done', () => {
    const lista = juntarSessoes(
      [{ ...agente, hostId: 'outra' }, { ...agente, orcaSessionId: 's2', state: 'estranho' }],
      [],
      projetosR1,
      new Map(),
      new Map(),
      0
    )
    expect(lista.map((s) => [s.id, s.estado])).toEqual([['s2', 'done']])
  })
})

describe('juntarSessoes com a lista do app (Decisão 23)', () => {
  const agente: AgenteDoCli = { orcaSessionId: 's1', agent: 'claude', state: 'done', worktreeId: 'r-hub::C:/axion-hub', paneKey: 'tab:leaf', hostId: 'local', repo: 'axion-hub' }

  it('projeto vindo do Orca: a sessão liga pelo id do Orca, como antes (AT-S04)', () => {
    const [s] = juntarSessoes([agente], [], [{ id: 'r-hub', nome: 'axion-hub', caminho: 'C:\axion-hub', origem: 'orca', orcaId: 'r-hub' }], new Map(), new Map(), 0)
    expect(s).toMatchObject({ projetoId: 'r-hub', projeto: 'axion-hub' })
  })

  it('pasta adicionada no app e depois registrada no Orca: a sessão liga pelo orcaId e fica com o id do app', () => {
    const [s] = juntarSessoes([agente], [], [{ id: 'P-0000000a', nome: 'hub do Marcus', caminho: 'C:\axion-hub', origem: 'app', orcaId: 'r-hub' }], new Map(), new Map(), 0)
    expect(s).toMatchObject({ projetoId: 'P-0000000a', projeto: 'hub do Marcus' })
  })

  it('projeto removido do app: a sessão do Orca continua, com o nome que o Orca dá ao repo (Decisão 25)', () => {
    const [s] = juntarSessoes([agente], [], [{ id: 'P-1', nome: 'outro', caminho: 'D:\outro', origem: 'app', orcaId: null }], new Map(), new Map(), 0)
    expect(s).toMatchObject({ projetoId: 'r-hub', projeto: 'axion-hub' })
  })
})

describe('paineisSemTerminal e diferencas', () => {
  it('pede terminal list só para paneKey nova', () => {
    const lista: AgenteDoCli[] = [
      { orcaSessionId: 'a', paneKey: 't1:l1' },
      { orcaSessionId: 'b', paneKey: 't2:l2' },
      { orcaSessionId: 'c', paneKey: 't3:l3' }
    ]
    expect(paineisSemTerminal(lista, [{ handle: 'h', tabId: 't1', leafId: 'l1' }], new Set(['t3:l3']))).toEqual(['t2:l2'])
  })

  it('aponta sessões novas, fechadas e mudanças de estado', () => {
    const s = (id: string, estado: Sessao['estado']) => ({ id, estado }) as Sessao
    const m = diferencas([s('a', 'working'), s('b', 'done')], [s('a', 'done'), s('c', 'waiting')])
    expect(m.novas).toEqual(['c'])
    expect(m.fechadas).toEqual(['b'])
    expect([...m.estados]).toEqual([['a', ['working', 'done']]])
  })
})
