import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cotaDoAgyNaTela, cotaNaTela, totalDeTokens } from '@shared/uso'
import type { RegistroDeSessao } from '../terminais/catalogo'
import { RATE_LIMITS_DO_CODEX, gravarLinhas, linhaDoAssistente, linhaDoUsuario, rollout } from './__fixtures__/gerar'
import { nomeDaPasta, pastaDoDia } from './arquivos'
import { LINHA_MAXIMA } from './leitor'
import type { EventoBruto, ProjetoDoTracker } from './ligacoes'
import { type DepsDoUso, criarServicoDeUso } from './servico'
import { type PedidoDaThread, executarPedidos } from './varredura'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const S = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const PROJETO = 'C:\\proj'
const FIXTURES = join(__dirname, '__fixtures__')

function registro(o: Partial<RegistroDeSessao> & { id: string }): RegistroDeSessao {
  return {
    agente: 'claude',
    papel: 'worker',
    projetoId: 'p1',
    projeto: 'p',
    pasta: PROJETO,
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

const iniciado = (workerApp: string, em = '2026-11-24T12:00:00.000Z', extra: EventoBruto = {}): EventoBruto => ({ em, tipo: 'worker-iniciado', ator: 'orquestrador', workerApp, ...extra })

function montar(o: { registro: ProjetoDoTracker; catalogo?: RegistroDeSessao[]; raiz?: string; agy?: DepsDoUso['agy'] }) {
  const raiz =
    o.raiz ??
    (() => {
      const p = mkdtempSync(join(tmpdir(), 'orq-uso-servico-'))
      pastas.push(p)
      return p
    })()
  const casa = join(raiz, 'casa')
  const transcricoes = join(casa, '.claude', 'projects', nomeDaPasta(PROJETO))
  let tempo = Date.parse('2026-11-24T15:00:00.000Z')
  const pedidos: PedidoDaThread[][] = []
  const log: string[] = []
  let leiturasDoRegistro = 0
  const servico = criarServicoDeUso({
    arquivo: join(raiz, 'dados', 'uso.json'),
    projetos: () => [{ id: 'p1', nome: 'p', caminho: PROJETO }],
    catalogo: () => o.catalogo ?? [],
    ler: async (p) => {
      pedidos.push(p)
      return executarPedidos(p)
    },
    casa,
    casaDoCodex: join(casa, '.codex'),
    agora: () => tempo,
    log: (m) => log.push(m),
    lerRegistro: () => {
      leiturasDoRegistro += 1
      return o.registro
    },
    ...(o.agy ? { agy: o.agy } : {})
  })
  const passar = async (vezes = 1) => {
    for (let i = 0; i < vezes; i += 1) {
      tempo += 31_000
      servico.passo(false)
      await servico.esperar()
    }
  }
  /** Uma passada `ms` depois da anterior, com a janela visível (ritmo de 5 s). */
  const passarEm = async (ms: number) => {
    tempo += ms
    servico.passo(true)
    await servico.esperar()
  }
  const transcricao = (sessao: string) => join(transcricoes, `${sessao}.jsonl`)
  return { servico, raiz, casa, transcricao, passar, passarEm, pedidos, log, agora: () => tempo, leiturasDoRegistro: () => leiturasDoRegistro }
}

/** Orquestrador do app (S1) e dois workers: T-0000000a (Haiku, com /clear: S2 e S3) e T-0000000b (Opus, S4). */
function cenarioDaTask() {
  const registroDoProjeto: ProjetoDoTracker = {
    id: 'p1',
    caminho: PROJETO,
    conversas: [{ id: 'C-aaaa01', claudeSessionId: S(1) }],
    tasks: [{ id: 'importar', conversa: 'C-aaaa01', criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000a', undefined, { modelo: 'claude-haiku-5-5' }), iniciado('T-0000000b', undefined, { modelo: 'claude-opus-5-5' })] }]
  }
  const catalogo = [
    registro({ id: 'T-00000001', papel: 'orquestrador', task: null, conversa: 'C-aaaa01', claudeSessionId: S(1) }),
    registro({ id: 'T-0000000a', claudeSessionId: S(3), sessoesAnteriores: [S(2)] }),
    registro({ id: 'T-0000000b', claudeSessionId: S(4) })
  ]
  const m = montar({ registro: registroDoProjeto, catalogo })
  // Orquestrador: uma resposta gravada em 3 linhas (saída 10, 10, 412) e outra normal (AT-U01).
  gravarLinhas(m.transcricao(S(1)), [
    linhaDoAssistente({ id: 'm1', requestId: 'r1', uso: { input: 5, output: 10, cacheRead: 1000 } }),
    linhaDoAssistente({ id: 'm1', requestId: 'r1', uso: { input: 5, output: 10, cacheRead: 1000 } }),
    linhaDoAssistente({ id: 'm1', requestId: 'r1', uso: { input: 5, output: 412, cacheRead: 1000 } }),
    linhaDoAssistente({ id: 'm2', requestId: 'r2', uso: { input: 3, output: 100, cacheCreate: 400, cache1h: 100 } }),
    linhaDoAssistente({ id: 'syn', modelo: '<synthetic>', uso: { output: 999 } })
  ])
  // Subagentes do orquestrador: um em subagents/, um em subagents/workflows/wf_x/ (AT-U04).
  gravarLinhas(join(m.transcricao(S(1)).replace(/\.jsonl$/, ''), 'subagents', 'agent-a1.jsonl'), [linhaDoAssistente({ id: 's1', modelo: 'claude-sonnet-5-5', uso: { input: 2, output: 50 }, sidechain: true })])
  gravarLinhas(join(m.transcricao(S(1)).replace(/\.jsonl$/, ''), 'subagents', 'workflows', 'wf_x', 'agent-b2.jsonl'), [linhaDoAssistente({ id: 's2', modelo: 'claude-haiku-5-5', uso: { input: 1, output: 25 }, sidechain: true })])
  gravarLinhas(m.transcricao(S(2)), [linhaDoAssistente({ id: 'w2', modelo: 'claude-haiku-5-5', uso: { input: 1, output: 7 } })])
  gravarLinhas(m.transcricao(S(3)), [linhaDoAssistente({ id: 'w3', modelo: 'claude-haiku-5-5', uso: { input: 1, output: 8 } })])
  gravarLinhas(m.transcricao(S(4)), [linhaDoAssistente({ id: 'w4', uso: { input: 1, output: 9 } })])
  return m
}

describe('catálogo e ligações (S4 do mapa dos travamentos)', () => {
  it('o aviso de sessões mudadas só relê o registro quando muda um campo do catálogo que as ligações usam', async () => {
    const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000a')] }] }
    const catalogo = [registro({ id: 'T-0000000a', claudeSessionId: S(1) })]
    const m = montar({ registro: registroDoProjeto, catalogo })
    await m.passarEm(5_000)
    const depoisDaPrimeira = m.leiturasDoRegistro()
    expect(depoisDaPrimeira).toBe(1)
    // Estado, última mensagem e atualizadaEm mudam a cada gancho; as ligações não usam nenhum deles.
    catalogo[0] = { ...catalogo[0], estado: 'done', ultimaMensagem: 'feito', atualizadaEm: '2026-11-24T15:00:05.000Z' }
    m.servico.catalogoMudou()
    await m.passarEm(5_000)
    expect(m.leiturasDoRegistro()).toBe(depoisDaPrimeira)
    // /clear: a sessão do Claude Code muda e as ligações são refeitas (o Stop traz a passada para 1 s, antes dos 10 s).
    catalogo[0] = { ...catalogo[0], claudeSessionId: S(2), sessoesAnteriores: [S(1)] }
    m.servico.catalogoMudou()
    m.servico.marcar(S(2))
    await m.passarEm(1_000)
    expect(m.leiturasDoRegistro()).toBe(depoisDaPrimeira + 1)
    expect(m.servico.retrato().tasks['p1/importar']).toBeDefined()
    // Sem mudança, o registro é relido no ritmo de sempre (10 s), avisado ou não.
    m.servico.catalogoMudou()
    await m.passarEm(5_000)
    expect(m.leiturasDoRegistro()).toBe(depoisDaPrimeira + 1)
    await m.passarEm(5_000)
    expect(m.leiturasDoRegistro()).toBe(depoisDaPrimeira + 2)
  })
})

describe('consumo por sessão, worker e task (M1 a M6)', () => {
  it('soma sem repetir, com subagentes, /clear e quebra por papel e modelo (AT-U01, AT-U04, AT-U05, AT-U06)', async () => {
    const m = cenarioDaTask()
    await m.passar()
    const c = m.servico.retrato().tasks['p1/importar']
    expect(c.lendo).toBe(false)
    // AT-U01: 412 + 100 de saída no orquestrador, não 10 + 10 + 412 + 100; o <synthetic> não conta.
    expect(c.orquestrador?.tokens).toMatchObject({ entrada: 8, saida: 512, cacheLido: 1000, cacheGravado5m: 300, cacheGravado1h: 100 })
    // AT-U04: os dois subagentes.
    expect(c.subagentes).toMatchObject({ entrada: 3, saida: 75 })
    // AT-U06: o worker com /clear soma as duas sessões.
    expect(c.porWorker['T-0000000a'].tokens.saida).toBe(15)
    expect(c.porWorker['T-0000000b'].tokens.saida).toBe(9)
    expect(c.workers.saida).toBe(24)
    // AT-U05: a soma das partes mostradas é o total; quebra por modelo com Haiku, Opus e o Sonnet do subagente.
    expect(c.total.tokens.saida).toBe(512 + 24 + 75)
    expect(totalDeTokens(c.total.tokens)).toBe(totalDeTokens(c.orquestrador!.tokens) + totalDeTokens(c.workers) + totalDeTokens(c.subagentes))
    expect(c.total.porModelo.map((x) => x.modelo).sort()).toEqual(['claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5'])
    expect(c.total.parcial).toBe(false)
    expect(c.total.custo).toBeGreaterThan(0)
  })

  it('a mesma resposta em duas transcrições da task conta uma vez, em qualquer ordem (AT-U02)', async () => {
    for (const ordem of [
      [S(2), S(3)],
      [S(3), S(2)]
    ]) {
      const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000a')] }] }
      const m = montar({ registro: registroDoProjeto, catalogo: [registro({ id: 'T-0000000a', claudeSessionId: ordem[1], sessoesAnteriores: [ordem[0]] })] })
      const copiada = linhaDoAssistente({ id: 'mesma', requestId: 'r', uso: { output: 30 } })
      gravarLinhas(m.transcricao(S(2)), [copiada, linhaDoAssistente({ id: 'so-s2', uso: { output: 1 } })])
      gravarLinhas(m.transcricao(S(3)), [copiada, linhaDoAssistente({ id: 'so-s3', uso: { output: 2 } })])
      await m.passar()
      expect(m.servico.retrato().tasks['p1/importar'].total.tokens.saida).toBe(33)
    }
  })

  it('linha sem requestId, sem message.id, quebrada e pela metade; completada, conta uma vez (AT-U03)', async () => {
    const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000b')] }] }
    const m = montar({ registro: registroDoProjeto, catalogo: [registro({ id: 'T-0000000b', claudeSessionId: S(4) })] })
    const metade = linhaDoAssistente({ id: 'm-fim', uso: { output: 1000 } })
    gravarLinhas(m.transcricao(S(4)), [linhaDoAssistente({ id: 'sem-req', requestId: null, uso: { output: 1 } }), linhaDoAssistente({ id: null, uuid: 'u-sem-id', uso: { output: 2 } }), '{"type":"assistant" quebrada'])
    appendFileSync(m.transcricao(S(4)), metade.slice(0, 50))
    await m.passar()
    expect(m.servico.retrato().tasks['p1/importar'].total.tokens.saida).toBe(3)
    appendFileSync(m.transcricao(S(4)), `${metade.slice(50)}\n`)
    await m.passar()
    expect(m.servico.retrato().tasks['p1/importar'].total.tokens.saida).toBe(1003)
    await m.passar()
    expect(m.servico.retrato().tasks['p1/importar'].total.tokens.saida).toBe(1003)
  })

  it('orquestrador de duas tasks: cada resposta numa task só; A + B + sem task = a sessão (AT-U07)', async () => {
    const ev = (em: string): EventoBruto => ({ em, tipo: 'nota', ator: 'orquestrador' })
    const registroDoProjeto: ProjetoDoTracker = {
      id: 'p1',
      caminho: PROJETO,
      conversas: [{ id: 'C-bbbb01', claudeSessionId: S(10) }],
      tasks: [
        { id: 'a', conversa: 'C-bbbb01', criadaEm: 0, fimEm: null, eventos: [ev('2026-11-24T12:00:00Z'), ev('2026-11-24T12:20:00Z')] },
        { id: 'b', conversa: 'C-bbbb01', criadaEm: 0, fimEm: null, eventos: [ev('2026-11-24T12:10:00Z'), { em: '2026-11-24T12:12:00Z', tipo: 'worker-terminou', ator: 'app' }] }
      ]
    }
    const m = montar({ registro: registroDoProjeto, catalogo: [] })
    gravarLinhas(m.transcricao(S(10)), [
      linhaDoAssistente({ id: 'x0', ts: '2026-11-24T11:59:00Z', uso: { output: 1 } }),
      linhaDoAssistente({ id: 'x1', ts: '2026-11-24T12:05:00Z', uso: { output: 10 } }),
      linhaDoAssistente({ id: 'x2', ts: '2026-11-24T12:15:00Z', uso: { output: 100 } }),
      linhaDoAssistente({ id: 'x3', ts: '2026-11-24T12:25:00Z', uso: { output: 1000 } })
    ])
    await m.passar()
    const { tasks } = m.servico.retrato()
    expect(tasks['p1/a'].orquestrador?.tokens.saida).toBe(1010)
    expect(tasks['p1/b'].orquestrador?.tokens.saida).toBe(100)
    expect(tasks['p1/a'].semTask?.tokens.saida).toBe(1)
    expect(tasks['p1/a'].total.tokens.saida + tasks['p1/b'].total.tokens.saida + (tasks['p1/a'].semTask?.tokens.saida ?? 0)).toBe(1111)
  })

  it('conversa antiga sem orquestrador ligado: a task continua parcial, só com o worker do app (AT-R15, Decisão 161)', async () => {
    const registroDoProjeto: ProjetoDoTracker = {
      id: 'p1',
      caminho: PROJETO,
      conversas: [{ id: 'C-antiga', claudeSessionId: null }],
      tasks: [{ id: 'importar', conversa: 'C-antiga', criadaEm: 0, fimEm: null, eventos: [{ em: '2026-11-24T11:00:00.000Z', tipo: 'worker-iniciado', ator: 'orquestrador', dispatch: 'disp-1' }, iniciado('T-0000000a')] }]
    }
    const m = montar({ registro: registroDoProjeto, catalogo: [registro({ id: 'T-0000000a', claudeSessionId: S(51) })] })
    // S(50): transcrição solta na pasta do projeto (a do orquestrador antigo); S(51): o worker do app.
    gravarLinhas(m.transcricao(S(50)), [linhaDoAssistente({ id: 'o1', uso: { output: 42 } })])
    gravarLinhas(m.transcricao(S(51)), [linhaDoAssistente({ id: 'w1', uso: { output: 7 } })])
    await m.passar()
    const c = m.servico.retrato().tasks['p1/importar']
    expect(c.orquestrador).toBeNull()
    expect(c.total.parcial).toBe(true)
    expect(c.total.tokens.saida).toBe(7)
    expect(Object.values(c.porWorker).map((w) => w.rotulo)).toEqual(['T-0000000a'])
    // Nenhum começo de transcrição é pedido à thread para achar quem a abriu.
    expect(m.pedidos.flat().filter((p) => p.tipo !== 'claude' && p.tipo !== 'codex')).toEqual([])
  })

  it('worker sem transcrição: "sem transcrição" e a task fica parcial (AT-U21)', async () => {
    const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000c'), iniciado('T-0000000d')] }] }
    const m = montar({ registro: registroDoProjeto, catalogo: [registro({ id: 'T-0000000c', claudeSessionId: S(9), transcricao: null }), registro({ id: 'T-0000000d', claudeSessionId: S(8) })] })
    gravarLinhas(m.transcricao(S(8)), [linhaDoAssistente({ id: 'ok', uso: { output: 5 } })])
    await m.passar()
    const c = m.servico.retrato().tasks['p1/importar']
    expect(c.porWorker['T-0000000c'].semTranscricao).toBe(true)
    expect(c.porWorker['T-0000000c'].tokens.saida).toBe(0)
    expect(c.porWorker['T-0000000d'].semTranscricao).toBe(false)
    expect(c.total.parcial).toBe(true)
  })

  it('sessão largada sem arquivo (o Claude Code só grava na primeira mensagem) não deixa parcial quem tem outra sessão achada', async () => {
    const registroDoProjeto: ProjetoDoTracker = {
      id: 'p1',
      caminho: PROJETO,
      conversas: [{ id: 'C-cccc01', claudeSessionId: S(61) }],
      tasks: [{ id: 'importar', conversa: 'C-cccc01', criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000a')] }]
    }
    const catalogo = [
      registro({ id: 'T-00000001', papel: 'orquestrador', task: null, conversa: 'C-cccc01', claudeSessionId: S(61), sessoesAnteriores: [S(60)] }),
      registro({ id: 'T-0000000a', claudeSessionId: S(63), sessoesAnteriores: [S(62)] })
    ]
    const m = montar({ registro: registroDoProjeto, catalogo })
    gravarLinhas(m.transcricao(S(61)), [linhaDoAssistente({ id: 'o', uso: { output: 4 } })])
    gravarLinhas(m.transcricao(S(62)), [linhaDoAssistente({ id: 'w', uso: { output: 6 } })])
    await m.passar()
    const c = m.servico.retrato().tasks['p1/importar']
    expect(c.total.parcial).toBe(false)
    expect(c.porWorker['T-0000000a']).toMatchObject({ semTranscricao: false, parcial: false })
    expect(c.total.tokens.saida).toBe(10)
  })

  it('orquestrador sem nenhuma sessão achada: "sem transcrição" no painel e a task parcial', async () => {
    const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [{ id: 'C-dddd01', claudeSessionId: S(70) }], tasks: [{ id: 'importar', conversa: 'C-dddd01', criadaEm: 0, fimEm: null, eventos: [] }] }
    const m = montar({ registro: registroDoProjeto })
    await m.passar()
    const c = m.servico.retrato().tasks['p1/importar']
    expect(c.orquestrador).toBeNull()
    expect(c.total.parcial).toBe(true)
  })

  it('modelo fora da tabela: "sem preço" e custo parcial, sem somar 0 (AT-U23)', async () => {
    const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000b')] }] }
    const m = montar({ registro: registroDoProjeto, catalogo: [registro({ id: 'T-0000000b', claudeSessionId: S(4) })] })
    gravarLinhas(m.transcricao(S(4)), [
      linhaDoAssistente({ id: 'a', modelo: 'claude-opus-5-5', uso: { input: 1_000_000 } }),
      linhaDoAssistente({ id: 'b', modelo: 'claude-fable-5-2', uso: { output: 1_000_000 } }),
      linhaDoAssistente({ id: 'c', modelo: 'claude-novo-9', uso: { output: 1_000_000 } })
    ])
    await m.passar()
    const { total } = m.servico.retrato().tasks['p1/importar']
    expect(total.custo).toBeCloseTo(4 + 40, 6)
    expect(total.semPreco).toBe(true)
    expect(total.porModelo.find((x) => x.modelo === 'claude-novo-9')?.custo).toBeNull()
  })
})

describe('cota (M8 a M11)', () => {
  const statusline = (nome: string) => JSON.parse(readFileSync(join(FIXTURES, nome), 'utf8'))
  const vazioDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [] }

  it('app novo, sem uso.json e sem sessão: "sem dado", nunca 0% (AT-U12)', async () => {
    const m = montar({ registro: vazioDoProjeto })
    await m.passar()
    const c = cotaNaTela(m.servico.retrato().cotas, 'claude', m.agora())
    expect(c.cincoHoras).toEqual({ tipo: 'semDado', motivo: 'sem-leitura' })
    expect(c.semana).toEqual({ tipo: 'semDado', motivo: 'sem-leitura' })
    expect(cotaNaTela(m.servico.retrato().cotas, 'codex', m.agora()).semana.tipo).toBe('semDado')
  })

  it('statusline sem rate_limits não muda nada; só com seven_day, a de 5 h diz que a sessão não informou (AT-U14)', () => {
    const m = montar({ registro: vazioDoProjeto })
    m.servico.lerStatusline('', statusline('statusline-com-cota.json'), 'T-1')
    const antes = m.servico.retrato().cotas
    m.servico.lerStatusline('', statusline('statusline-sem-cota.json'), 'T-1')
    expect(m.servico.retrato().cotas).toEqual(antes)
    m.servico.lerStatusline('', statusline('statusline-so-semana.json'), 'T-1')
    const c = cotaNaTela(m.servico.retrato().cotas, 'claude', m.agora())
    expect(c.semana).toMatchObject({ tipo: 'valor', usadoPct: 90 })
    expect(c.cincoHoras).toEqual({ tipo: 'semDado', motivo: 'nao-informou' })
  })

  it('uma conta não troca a leitura da outra (AT-U17)', () => {
    const m = montar({ registro: vazioDoProjeto })
    m.servico.lerStatusline('C:/x', statusline('statusline-com-cota.json'), 'T-1')
    m.servico.lerStatusline('', statusline('statusline-so-semana.json'), 'T-2')
    const cotas = m.servico.retrato().cotas
    expect(cotas.map((c) => c.conta).sort()).toEqual(['claude:c:/x', 'claude:~/.claude'])
    expect(cotas.find((c) => c.conta === 'claude:c:/x')?.cincoHoras).toMatchObject({ tipo: 'valor', usadoPct: 12 })
    expect(cotas.find((c) => c.conta === 'claude:~/.claude')?.cincoHoras.tipo).toBe('naoInformada')
  })

  it('Codex sem leitura: o arquivo mais recente sem token_count não esconde a cota de um anterior (SC3)', async () => {
    const m = montar({ registro: vazioDoProjeto })
    const sessoes = join(m.casa, '.codex', 'sessions', '2026', '11')
    gravarLinhas(join(sessoes, '19', 'rollout-com-cota.jsonl'), rollout({ cwd: 'C:/w', ts: '2026-11-19T22:33:13.000Z', totais: [{ input: 10, cached: 0, output: 1 }], rateLimits: RATE_LIMITS_DO_CODEX }))
    gravarLinhas(join(sessoes, '20', 'rollout-sem-token-count.jsonl'), rollout({ cwd: 'C:/w', ts: '2026-11-20T17:10:30.000Z', pedido: 'responda só: ok' }))
    await m.passar()
    const c = cotaNaTela(m.servico.retrato().cotas, 'codex', Date.parse('2026-11-19T23:00:00.000Z'))
    expect(c.semana).toMatchObject({ tipo: 'valor', usadoPct: 44 })
    expect(c.plano).toBe('team')
  })

  it('Codex: a cota vem do último token_count do arquivo de hoje (AT-U15)', async () => {
    const m = montar({ registro: vazioDoProjeto })
    const hoje = pastaDoDia(join(m.casa, '.codex'), new Date(m.agora()))
    gravarLinhas(join(hoje, 'rollout-a.jsonl'), rollout({ cwd: 'C:/w', ts: '2026-11-24T14:00:00.000Z', totais: [{ input: 10, cached: 0, output: 1 }], rateLimits: RATE_LIMITS_DO_CODEX }))
    await m.passar()
    const c = cotaNaTela(m.servico.retrato().cotas, 'codex', Date.parse('2026-11-19T12:00:00.000Z'))
    expect(c.conta).toBe('codex:~/.codex')
    expect(c.plano).toBe('team')
    expect(c.cincoHoras).toMatchObject({ tipo: 'valor', usadoPct: 3, zeraEm: 1795144996000 })
    expect(c.semana).toMatchObject({ tipo: 'valor', usadoPct: 44, zeraEm: 1795590000000 })
  })
})

describe('uso.json e leitura (M15, M16)', () => {
  it('reaberto: os mesmos números na hora, e nenhum arquivo relido do começo (AT-U18)', async () => {
    const m = cenarioDaTask()
    // Um arquivo da cota do Codex (pasta de hoje) também não pode ser relido ao reabrir.
    gravarLinhas(join(pastaDoDia(join(m.casa, '.codex'), new Date(m.agora())), 'rollout-hoje.jsonl'), rollout({ cwd: 'C:/w', ts: '2026-11-24T14:00:00.000Z', totais: [{ input: 10, cached: 0, output: 1 }], rateLimits: RATE_LIMITS_DO_CODEX }))
    await m.passar()
    m.servico.lerStatusline('', JSON.parse(readFileSync(join(FIXTURES, 'statusline-com-cota.json'), 'utf8')), 'T-1')
    const antes = m.servico.retrato()
    m.servico.fechar()
    const catalogo = [
      registro({ id: 'T-00000001', papel: 'orquestrador', task: null, conversa: 'C-aaaa01', claudeSessionId: S(1) }),
      registro({ id: 'T-0000000a', claudeSessionId: S(3), sessoesAnteriores: [S(2)] }),
      registro({ id: 'T-0000000b', claudeSessionId: S(4) })
    ]
    const registroDoProjeto: ProjetoDoTracker = {
      id: 'p1',
      caminho: PROJETO,
      conversas: [{ id: 'C-aaaa01', claudeSessionId: S(1) }],
      tasks: [{ id: 'importar', conversa: 'C-aaaa01', criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000a'), iniciado('T-0000000b')] }]
    }
    const reaberto = montar({ registro: registroDoProjeto, catalogo, raiz: m.raiz })
    // Antes de qualquer passada: o retrato vem do uso.json.
    expect(reaberto.servico.retrato().cotas).toEqual(antes.cotas)
    await reaberto.passar()
    expect(reaberto.servico.retrato().tasks['p1/importar']).toEqual(antes.tasks['p1/importar'])
    const lidos = reaberto.pedidos.flat().filter((p) => p.tipo === 'claude' || p.tipo === 'codex')
    expect(lidos).toEqual([])
    // Uma resposta nova: só o trecho novo é lido.
    appendFileSync(m.transcricao(S(4)), `${linhaDoAssistente({ id: 'nova', uso: { output: 1 } })}\n`)
    await reaberto.passar()
    const novos = reaberto.pedidos.flat().filter((p) => p.tipo === 'claude')
    expect(novos).toHaveLength(1)
    expect(novos[0]).toMatchObject({ caminho: m.transcricao(S(4)) })
    expect((novos[0] as { deslocamento: number }).deslocamento).toBeGreaterThan(0)
    expect(reaberto.servico.retrato().tasks['p1/importar'].porWorker['T-0000000b'].tokens.saida).toBe(10)
  })

  it('uso.json corrompido vira uso.json.bak e tudo é relido', async () => {
    const m = cenarioDaTask()
    gravarLinhas(join(m.raiz, 'dados', 'uso.json'), ['{ quebrado'])
    const outro = montar({ registro: { id: 'p1', caminho: PROJETO, conversas: [], tasks: [] }, raiz: m.raiz })
    expect(existsSync(join(m.raiz, 'dados', 'uso.json.bak'))).toBe(true)
    expect(outro.log.some((l) => l.includes('uso.json.bak'))).toBe(true)
  })

  it('transcrição de 50 MB: lida em pedaços, a linha principal fica abaixo de 20 ms por vez e o total bate (AT-U22)', { timeout: 300_000 }, async () => {
    const linhas: string[] = []
    let n = 0
    let bytes = 0
    while (bytes < 50 * 1024 * 1024) {
      const l = linhaDoAssistente({ id: `m${n}`, requestId: `r${n}`, uso: { input: 1, output: 2 } }).replace('"…"', `"${'x'.repeat(400)}"`)
      linhas.push(l)
      bytes += l.length + 1
      n += 1
    }
    // O limite de 20 ms é por tempo de relógio, e a máquina cheia de sessões soma ruído de alguns ms. Mede três leituras
    // completas e fica com a melhor: uma regressão de verdade passa dos 20 ms em todas (decisão do Marcus, 02/12/2026).
    const tempos: number[] = []
    for (let rodada = 0; rodada < 3; rodada++) {
      const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000b')] }] }
      const m = montar({ registro: registroDoProjeto, catalogo: [registro({ id: 'T-0000000b', claudeSessionId: S(4) })] })
      gravarLinhas(m.transcricao(S(4)), linhas)
      await m.passar()
      const c = m.servico.retrato().tasks['p1/importar']
      expect(c.total.tokens.saida).toBe(2 * n)
      expect(c.lendo).toBe(false)
      // Mais de uma ida à thread: nenhum lote passou de 4 MiB.
      expect(m.pedidos.filter((p) => p.some((x) => x.tipo === 'claude')).length).toBeGreaterThan(10)
      tempos.push(m.servico.tempoNaLinhaPrincipal())
      if (tempos.at(-1)! < 20) break
    }
    expect(Math.min(...tempos)).toBeLessThan(20)
  })
})

describe('linha maior que uma leitura (R5: nada some)', () => {
  const MiB = 1024 * 1024
  const comTexto = (linha: string, bytes: number) => linha.replace('"…"', `"${'x'.repeat(bytes)}"`)
  const umWorker = () => {
    const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000b')] }] }
    return montar({ registro: registroDoProjeto, catalogo: [registro({ id: 'T-0000000b', claudeSessionId: S(4) })] })
  }

  it('respostas 100, 200 (numa linha de 5 MiB) e 300, com uma linha de usuário de 5 MiB no meio: soma 600, nem parcial nem lendo', { timeout: 60_000 }, async () => {
    const m = umWorker()
    gravarLinhas(m.transcricao(S(4)), [
      linhaDoAssistente({ id: 'a', uso: { output: 100 } }),
      // Como a linha real de 5.246.528 bytes: um resultado de ferramenta enorme, do usuário.
      linhaDoUsuario(`resultado ${'u'.repeat(5 * MiB)}`),
      comTexto(linhaDoAssistente({ id: 'b', uso: { output: 200 } }), 5 * MiB),
      linhaDoAssistente({ id: 'c', uso: { output: 300 } })
    ])
    await m.passar()
    const c = m.servico.retrato().tasks['p1/importar']
    expect(c.total.tokens.saida).toBe(600)
    expect(c.total.parcial).toBe(false)
    expect(c.lendo).toBe(false)
    // Leu até o fim: a próxima passada não pede nada.
    const antes = m.pedidos.length
    await m.passar()
    expect(m.pedidos.slice(antes).flat().filter((p) => p.tipo === 'claude')).toEqual([])
  })

  it('resposta numa linha maior que o teto de memória: atravessada sem montar, o resto conta e a task fica parcial', { timeout: 60_000 }, async () => {
    const m = umWorker()
    gravarLinhas(m.transcricao(S(4)), [
      linhaDoAssistente({ id: 'a', uso: { output: 100 } }),
      comTexto(linhaDoAssistente({ id: 'b', uso: { output: 200 } }), LINHA_MAXIMA + MiB),
      linhaDoAssistente({ id: 'c', uso: { output: 300 } })
    ])
    await m.passar()
    const c = m.servico.retrato().tasks['p1/importar']
    expect(c.total.tokens.saida).toBe(400)
    expect(c.total.parcial).toBe(true)
    expect(c.porWorker['T-0000000b'].parcial).toBe(true)
    expect(c.lendo).toBe(false)
    expect(m.log.some((l) => l.includes('não lida'))).toBe(true)
    // Continua parcial depois de reaberto (o estado vai no uso.json).
    m.servico.fechar()
    const registroDoProjeto: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [{ id: 'importar', conversa: null, criadaEm: 0, fimEm: null, eventos: [iniciado('T-0000000b')] }] }
    const reaberto = montar({ registro: registroDoProjeto, catalogo: [registro({ id: 'T-0000000b', claudeSessionId: S(4) })], raiz: m.raiz })
    expect(reaberto.servico.retrato().tasks['p1/importar'].total).toMatchObject({ parcial: true, tokens: { saida: 400 } })
  })
})

describe('cota do agy no serviço (exceção ao M14 só com deps.agy)', () => {
  const USAGE = readFileSync(join(__dirname, '__fixtures__', 'agy-usage.json'), 'utf8')
  const vazio: ProjetoDoTracker = { id: 'p1', caminho: PROJETO, conversas: [], tasks: [] }

  it('sem deps.agy, nenhum comando roda e o chip fica sem dado', async () => {
    const m = montar({ registro: vazio })
    await m.passar(2)
    expect(cotaDoAgyNaTela(m.servico.retrato().cotas, m.servico.retrato().agy, m.agora()).semana).toEqual({ tipo: 'semDado', motivo: 'sem-leitura' })
  })

  it('a leitura do /usage vai ao retrato e ao uso.json; reaberto, guarda a cota e o estado', async () => {
    const chamadas: string[][] = []
    const agy: DepsDoUso['agy'] = {
      localizar: () => 'agy.exe',
      comando: async (exe, args) => {
        chamadas.push([exe, ...args])
        return { codigo: 0, saida: args[0] === '--version' ? 'agy 1.5.16' : USAGE, erro: '', estourou: false }
      }
    }
    const m = montar({ registro: vazio, agy })
    await m.passar(1)
    expect(chamadas.map((c) => c[1])).toEqual(['--version', '-p'])
    const retrato = m.servico.retrato()
    expect(retrato.agy).toMatchObject({ motivo: null, versao: '1.5.16' })
    const cota = cotaDoAgyNaTela(retrato.cotas, retrato.agy, m.agora())
    expect(cota.cincoHoras).toMatchObject({ tipo: 'valor', usadoPct: 90, zeraEm: Date.parse('2026-11-25T07:00:00Z') })
    expect(cota.semana).toMatchObject({ tipo: 'valor', usadoPct: 60, zeraEm: Date.parse('2026-11-30T00:00:00Z') })
    m.servico.gravar()
    const reaberto = montar({ registro: vazio, raiz: m.raiz })
    expect(reaberto.servico.retrato().agy).toMatchObject({ versao: '1.5.16' })
    expect(cotaNaTela(reaberto.servico.retrato().cotas, 'agy', m.agora()).semana).toMatchObject({ tipo: 'valor', usadoPct: 60 })
  })
})
