import { describe, expect, it } from 'vitest'
import type { RegistroDeSessao } from '../terminais/catalogo'
import { type EntradaDasLigacoes, type ProjetoDoTracker, ligarCodex, montarLigacoes, transcricaoDoRegistro, workersDoAppPorTask } from './ligacoes'

const S = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const CASA = 'C:/Users/M'
const PASTA_T = 'C:/Users/M/.claude/projects/C--p'

function registro(o: Partial<RegistroDeSessao> & { id: string }): RegistroDeSessao {
  return {
    agente: 'claude',
    papel: 'worker',
    projetoId: 'p1',
    projeto: 'p',
    pasta: 'C:/p',
    claudeSessionId: null,
    sessoesAnteriores: [],
    transcricao: null,
    titulo: '',
    task: 'importar',
    conversa: null,
    orquestrador: null,
    worktree: null,
    estado: 'done',
    ultimaMensagem: '',
    criadaEm: '2026-11-24T12:00:00.000Z',
    atualizadaEm: '2026-11-24T12:00:00.000Z',
    encerradaEm: null,
    codigoSaida: null,
    ...o
  }
}

const projeto = (o: Partial<ProjetoDoTracker> = {}): ProjetoDoTracker => ({ id: 'p1', caminho: 'C:/p', tasks: [], conversas: [], ...o })

function entrada(o: Partial<EntradaDasLigacoes>): EntradaDasLigacoes {
  return { projetos: [], catalogo: [], transcricoes: new Map(), rollouts: [], casa: CASA, ...o }
}

describe('ligações do app (Decisão 51, pistas 1 a 3)', () => {
  it('orquestrador do app e dois workers; o worker com /clear soma as duas sessões (AT-U05, AT-U06)', () => {
    const p = projeto({
      conversas: [{ id: 'C-aaaa01', claudeSessionId: S(1), sessionId: null }],
      tasks: [
        {
          id: 'importar',
          conversa: 'C-aaaa01',
          criadaEm: 0,
          fimEm: null,
          eventos: [
            { em: '2026-11-24T12:00:00Z', tipo: 'worker-iniciado', ator: 'orquestrador', workerApp: 'T-0000000a', modelo: 'claude-haiku-5-5' },
            { em: '2026-11-24T12:01:00Z', tipo: 'worker-iniciado', ator: 'orquestrador', workerApp: 'T-0000000b', modelo: 'claude-opus-5-5' }
          ]
        }
      ]
    })
    const catalogo = [
      registro({ id: 'T-00000001', papel: 'orquestrador', conversa: 'C-aaaa01', task: null, claudeSessionId: S(1), transcricao: `${PASTA_T}/${S(1)}.jsonl` }),
      registro({ id: 'T-0000000a', claudeSessionId: S(3), sessoesAnteriores: [S(2)], transcricao: `${PASTA_T}/${S(3)}.jsonl` }),
      registro({ id: 'T-0000000b', claudeSessionId: S(4) })
    ]
    const l = montarLigacoes(entrada({ projetos: [p], catalogo }))
    expect(l.map((x) => [x.sessao, x.papel, x.worker, x.task, x.origem])).toEqual([
      [S(1), 'orquestrador', null, null, 'app'],
      [S(2), 'worker', 'T-0000000a', 'importar', 'app'],
      [S(3), 'worker', 'T-0000000a', 'importar', 'app'],
      [S(4), 'worker', 'T-0000000b', 'importar', 'app']
    ])
    // A sessão de antes do /clear fica na mesma pasta da atual; sem transcrição gravada, a pasta do worker.
    expect(l[1].arquivo?.replace(/\\/g, '/')).toBe(`${PASTA_T}/${S(2)}.jsonl`)
    expect(l[3].arquivo?.replace(/\\/g, '/')).toBe(`${CASA}/.claude/projects/C--p/${S(4)}.jsonl`)
  })

  it('worker movido para outra task: o consumo vai com ele', () => {
    const tasks = [
      { id: 'a', conversa: null, criadaEm: 0, fimEm: null, eventos: [{ em: '2026-11-24T12:00:00Z', tipo: 'worker-iniciado', workerApp: 'T-0000000a' }, { em: '2026-11-24T12:05:00Z', tipo: 'worker-movido', workerApp: 'T-0000000a', para: 'b' }] },
      { id: 'b', conversa: null, criadaEm: 0, fimEm: null, eventos: [{ em: '2026-11-24T12:05:00Z', tipo: 'worker-movido', workerApp: 'T-0000000a', de: 'a' }] }
    ]
    expect(workersDoAppPorTask(tasks)).toEqual(new Map([['T-0000000a', 'b']]))
  })

  it('worker fora do catálogo: ligação sem arquivo ("sem transcrição", AT-U21)', () => {
    const p = projeto({ tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [{ em: 'x', tipo: 'worker-iniciado', workerApp: 'T-0000000c' }] }] })
    expect(montarLigacoes(entrada({ projetos: [p] }))).toEqual([
      { sessao: 'registro:T-0000000c', arquivo: null, projetoId: 'p1', conversa: null, task: 'importar', papel: 'worker', worker: 'T-0000000c', origem: 'app', agente: 'claude' }
    ])
  })

  it('caminho da transcrição de uma sessão do registro', () => {
    const r = registro({ id: 'T-1', transcricao: `${PASTA_T}/${S(9)}.jsonl` })
    expect(transcricaoDoRegistro(r, S(9), CASA)).toBe(`${PASTA_T}/${S(9)}.jsonl`)
  })
})

describe('worker Codex do app (Decisão 56, AT-U16)', () => {
  const r = registro({ id: 'T-0000000d', agente: 'codex', pasta: 'C:\\p\\.claude\\worktrees\\w', criadaEm: '2026-11-24T12:00:00.000Z' })
  const meta = (id: string, ts: string, pedido = 'Você é um worker da task importar (Eco). Leia o brief.') => ({ caminho: `C:/s/${id}.jsonl`, meta: { id, cwd: 'c:/p/.claude/worktrees/w/', criadaEm: Date.parse(ts), pedido } })

  it('liga pelo cwd, pela hora e pelo pedido; o de 10 min antes na mesma pasta fica de fora', () => {
    const achado = ligarCodex(r, [meta('antes', '2026-11-24T11:50:00.000Z'), meta('certo', '2026-11-24T12:00:03.000Z'), meta('outra-task', '2026-11-24T12:00:01.000Z', 'Você é um worker da task outra (X).')])
    expect(achado).toEqual({ caminho: 'C:/s/certo.jsonl', id: 'certo' })
  })

  it('sem pedido legível no arquivo, vale pasta e hora (plano B do passo 0)', () => {
    expect(ligarCodex(r, [meta('sem-pedido', '2026-11-24T12:00:05.000Z', '')])?.id).toBe('sem-pedido')
    expect(ligarCodex(r, [meta('tarde', '2026-11-24T12:05:00.000Z', '')])).toBeNull()
  })
})

describe('ligações do Orca (pistas 4 e 5, AT-U08)', () => {
  const tasks = [
    {
      id: 'importar',
      conversa: 'C-0rca01',
      criadaEm: Date.parse('2026-11-20T10:00:00Z'),
      fimEm: null,
      eventos: [{ em: '2026-11-20T10:05:00Z', tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', dispatch: 'disp-1' }]
    }
  ]
  const cit = (tasks: string[], conversas: string[], ts = '2026-11-20T10:06:00Z') => ({ criadaEm: Date.parse(ts), tasks, conversas, achou: true })

  it('orquestrador pelo id da conversa; worker pelo pedido que cita a pasta da task; sessão do app não vira do Orca', () => {
    const p = projeto({ tasks, conversas: [{ id: 'C-0rca01', claudeSessionId: null, sessionId: S(20) }] })
    const transcricoes = new Map([
      [
        'p1',
        [
          { caminho: `${PASTA_T}/${S(20)}.jsonl`, sessao: S(20), citacao: cit([], ['C-0rca01'], '2026-11-20T09:59:00Z') },
          { caminho: `${PASTA_T}/${S(21)}.jsonl`, sessao: S(21), citacao: cit(['importar'], []) },
          { caminho: `${PASTA_T}/${S(22)}.jsonl`, sessao: S(22), citacao: cit(['importar'], [], '2026-10-01T00:00:00Z') }, // antes da task
          { caminho: `${PASTA_T}/${S(23)}.jsonl`, sessao: S(23), citacao: cit(['importar'], []) } // é do app
        ]
      ]
    ])
    const catalogo = [registro({ id: 'T-0000000e', claudeSessionId: S(23) })]
    const p2 = { ...p, tasks: [{ ...tasks[0], eventos: [...tasks[0].eventos, { em: '2026-11-20T10:07:00Z', tipo: 'worker-iniciado', workerApp: 'T-0000000e' }] }] }
    const l = montarLigacoes(entrada({ projetos: [p2], catalogo, transcricoes }))
    expect(l.map((x) => [x.sessao, x.papel, x.origem, x.worker])).toEqual([
      [S(23), 'worker', 'app', 'T-0000000e'],
      [S(20), 'orquestrador', 'orca', null],
      [S(21), 'worker', 'orca', `orca:${S(21)}`]
    ])
  })

  it('sem id gravado: o orquestrador do Orca pelo primeiro pedido que cita a conversa (e nenhuma task)', () => {
    const p = projeto({ tasks: [], conversas: [{ id: 'C-0rca01', claudeSessionId: null, sessionId: null }] })
    const transcricoes = new Map([['p1', [{ caminho: 'x', sessao: S(30), citacao: cit([], ['C-0rca01']) }, { caminho: 'y', sessao: S(31), citacao: cit(['t'], ['C-0rca01']) }]]])
    expect(montarLigacoes(entrada({ projetos: [p], transcricoes })).map((x) => x.sessao)).toEqual([S(30)])
  })
})
