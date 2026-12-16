import { describe, expect, it } from 'vitest'
import { PAINEL_PADRAO, type Sessao, type TaskCartao, type WorkerDaTask } from '@shared/protocolo'
import {
  ROTULO_DO_ESTADO,
  ROTULO_DO_NODE,
  LIMITE_DE_TRAVADA_MS,
  MINIMO_PARA_RECOLHER_WORKERS,
  agruparPorProjeto,
  ordemDeCriacao,
  chavesDosBlocos,
  contarFerramentas,
  emBlocos,
  alternarRecolhido,
  alternarSecaoDoPainel,
  duracao,
  estaInativa,
  estaTravada,
  estadoDoGrupo,
  estadoMaisUrgente,
  exibicaoDaSessao,
  filtrarHistorico,
  horaNoHistorico,
  inicioDoPeriodo,
  sessoesDoHistorico,
  iniciaisDoProjeto,
  indiceAoNavegar,
  ordenarFixadas,
  papelDaSessao,
  progressoDaSessao,
  projetoDoGrupo,
  resumoDosWorkers,
  rotuloComTempo,
  rotuloNaLista,
  separarAtivas,
  separarFixadas,
  vaiParaInativas,
  vistaDaSessao,
  type FiltroDoHistorico
} from './util'

describe('ROTULO_DO_NODE (revisão do Fluxo, P7)', () => {
  it('os estados de sessão do Fluxo usam os rótulos da lista de Conversas', () => {
    expect(ROTULO_DO_NODE).toEqual({ trabalhando: 'trabalhando', esperando: 'esperando você', parado: 'parada', feito: 'feito', fechado: 'fechada' })
    expect(ROTULO_DO_NODE.parado).toBe(ROTULO_DO_ESTADO.done)
    expect(ROTULO_DO_NODE.fechado).toBe(ROTULO_DO_ESTADO.fechada)
  })
})

let relogio = 1000
function sessao(id: string, extra: Partial<Sessao> = {}): Sessao {
  // A criada antes conta como a mais nova e a mais recente: os testes de antes da ordem por criação seguem iguais.
  const marca = relogio--
  return {
    id,
    origem: 'app',
    papelNoApp: null,
    encerrada: false,
    claudeSessionId: null,
    estadoAproximado: false,
    agente: 'claude',
    tipo: 'terminal',
    estado: 'done',
    projetoId: 'p1',
    projeto: 'orquestrador',
    workspace: 'w',
    worktreeId: 'r::w',
    painel: null,
    titulo: id,
    ultimaMensagem: '',
    atualizadaEm: marca,
    criadaEm: marca,
    desde: 0,
    terminal: null,
    aceitaEscrita: true,
    adormecida: false,
    fechada: false,
    vinculo: null,
    marca: null,
    pedido: null,
    ...extra
  }
}
const vinculo = (papel: 'orquestrador' | 'worker', ...tasks: string[]): Sessao['vinculo'] => ({
  papel,
  projetoId: 'p1',
  tasks: tasks.map((id) => ({ id, titulo: id })),
  conversa: null
})
const orq = (id: string, extra: Partial<Sessao> = {}) => sessao(id, { vinculo: vinculo('orquestrador', 't1'), ...extra })
const worker = (id: string, extra: Partial<Sessao> = {}) => sessao(id, { vinculo: vinculo('worker', 't1'), ...extra })

describe('estaInativa', () => {
  it('encerrada, fechada e adormecida são inativas; parada não', () => {
    expect(estaInativa(sessao('a', { encerrada: true, estado: 'working' }))).toBe(true)
    expect(estaInativa(sessao('a', { fechada: true }))).toBe(true)
    expect(estaInativa(sessao('a', { adormecida: true, estado: 'done' }))).toBe(true)
    expect(estaInativa(sessao('a', { estado: 'done' }))).toBe(false)
    expect(estaInativa(sessao('a', { estado: 'working' }))).toBe(false)
    // adormecida com pedido aberto ainda espera o Marcus (estadoVisivel não a trata como adormecida)
    expect(estaInativa(sessao('a', { adormecida: true, estado: 'waiting' }))).toBe(false)
  })
})

describe('exibicaoDaSessao', () => {
  it('orquestrador parado com worker trabalhando acende como trabalhando', () => {
    const o = orq('o')
    const todas = [o, worker('w', { estado: 'working' })]
    expect(exibicaoDaSessao(o, todas)).toEqual({ estado: 'working', rotulo: 'worker trabalhando', viaWorkers: true })
  })

  it('worker esperando você tem prioridade sobre worker trabalhando', () => {
    const o = orq('o')
    const todas = [o, worker('w1', { estado: 'working' }), worker('w2', { estado: 'blocked' })]
    expect(exibicaoDaSessao(o, todas)).toEqual({ estado: 'waiting', rotulo: 'worker esperando você', viaWorkers: true })
  })

  it('plural quando há mais de um worker ativo', () => {
    const o = orq('o')
    expect(exibicaoDaSessao(o, [o, worker('w1', { estado: 'working' }), worker('w2', { estado: 'working' })]).rotulo).toBe('workers trabalhando')
  })

  it('orquestrador encerrado com worker ativo também acende', () => {
    const o = orq('o', { encerrada: true })
    expect(exibicaoDaSessao(o, [o, worker('w', { estado: 'waiting' })]).estado).toBe('waiting')
  })

  it('sem worker ativo, volta ao próprio estado', () => {
    const o = orq('o')
    const todas = [o, worker('w', { estado: 'done' }), worker('w2', { estado: 'working', encerrada: true })]
    expect(exibicaoDaSessao(o, todas)).toEqual({ estado: 'done', rotulo: 'parada', viaWorkers: false })
    const fechado = orq('f', { fechada: true })
    expect(exibicaoDaSessao(fechado, [fechado])).toEqual({ estado: 'fechada', rotulo: 'fechada', viaWorkers: false })
  })

  it('ignora workers de outras tasks ou de outro projeto', () => {
    const o = orq('o')
    const todas = [o, sessao('w1', { estado: 'working', vinculo: vinculo('worker', 't2') }), worker('w2', { estado: 'working', projeto: 'outro' })]
    expect(exibicaoDaSessao(o, todas).viaWorkers).toBe(false)
  })

  it('orquestrador que já trabalha ou espera mostra o próprio estado', () => {
    const trabalhando = orq('o', { estado: 'working' })
    expect(exibicaoDaSessao(trabalhando, [trabalhando, worker('w', { estado: 'waiting' })])).toMatchObject({ estado: 'working', viaWorkers: false })
    const esperando = orq('o2', { estado: 'waiting' })
    expect(exibicaoDaSessao(esperando, [esperando, worker('w', { estado: 'working' })])).toMatchObject({ estado: 'waiting', rotulo: 'esperando você', viaWorkers: false })
  })

  it('não mexe no estado gravado nem acende worker', () => {
    const o = orq('o')
    exibicaoDaSessao(o, [o, worker('w', { estado: 'working' })])
    expect(o.estado).toBe('done')
    const w = worker('w')
    expect(exibicaoDaSessao(w, [w, worker('w2', { estado: 'working' })]).viaWorkers).toBe(false)
  })
})

const ids = (lista: Sessao[]) => lista.map((s) => s.id)
const arvore = (sessoes: Sessao[]) => agruparPorProjeto(sessoes).map((g) => [g.projeto, g.total, g.nos.map((n) => [n.sessao.id, ids(n.workers)])])

describe('seção "Inativas"', () => {
  it('encerradas, fechadas e adormecidas vão para as inativas; parada fica entre as ativas', () => {
    const todas = [sessao('parada'), sessao('enc', { encerrada: true }), sessao('fech', { fechada: true }), sessao('dorm', { adormecida: true })]
    const { ativas, inativas } = separarAtivas(todas, todas)
    expect(ids(ativas)).toEqual(['parada'])
    expect(ids(inativas)).toEqual(['enc', 'fech', 'dorm'])
  })

  it('cada parte vira seus grupos por projeto, e o contador conta só o que está na parte', () => {
    const todas = [sessao('a'), sessao('b', { encerrada: true }), sessao('c', { projeto: 'outro', fechada: true })]
    const { ativas, inativas } = separarAtivas(todas, todas)
    expect(arvore(ativas)).toEqual([['orquestrador', 1, [['a', []]]]])
    expect(arvore(inativas)).toEqual([
      ['orquestrador', 1, [['b', []]]],
      ['outro', 1, [['c', []]]]
    ])
  })

  it('orquestrador inativo com worker ativo fica entre as ativas; o worker inativo dele vai para as inativas', () => {
    const o = orq('o', { encerrada: true })
    const ativo = worker('ativo', { estado: 'working' })
    const morto = worker('morto', { estado: 'working', encerrada: true })
    const todas = [o, ativo, morto]
    expect(vaiParaInativas(o, todas)).toBe(false)
    expect(vaiParaInativas(morto, todas)).toBe(true)
    const { ativas, inativas } = separarAtivas(todas, todas)
    expect(arvore(ativas)).toEqual([['orquestrador', 2, [['o', ['ativo']]]]])
    expect(arvore(inativas)).toEqual([['orquestrador', 1, [['morto', []]]]])
  })

  it('orquestrador inativo sem worker ativo vai com os workers para as inativas, ainda aninhados', () => {
    const o = orq('o', { adormecida: true })
    const todas = [o, worker('w', { fechada: true })]
    const { ativas, inativas } = separarAtivas(todas, todas)
    expect(ativas).toEqual([])
    expect(arvore(inativas)).toEqual([['orquestrador', 2, [['o', ['w']]]]])
  })

  it('a sessão que espera o Marcus também aparece na parte dela (o topo "Precisa de você" é à parte)', () => {
    const todas = [sessao('enc-com-decisao', { encerrada: true, marca: 'decisao' }), sessao('parada', { marca: 'pedido' })]
    const { ativas, inativas } = separarAtivas(todas, todas)
    expect(ids(ativas)).toEqual(['parada'])
    expect(ids(inativas)).toEqual(['enc-com-decisao'])
  })

  it('com busca, o orquestrador enxerga os workers pela lista inteira', () => {
    const o = orq('o', { encerrada: true, titulo: 'Conversa C-5d5cdd' })
    const todas = [o, worker('w', { estado: 'working', titulo: 'Avaliador da correção' })]
    expect(ids(separarAtivas([o], todas).ativas)).toEqual(['o'])
  })
})

describe('árvore da lista', () => {
  it('workers ficam embaixo do orquestrador da mesma task; o resto segue solto, do mais recente ao mais antigo', () => {
    const o = orq('o')
    const w1 = worker('w1')
    const outra = sessao('outra', { vinculo: vinculo('worker', 't9') })
    const avulsa = sessao('avulsa')
    expect(arvore([avulsa, w1, outra, o])).toEqual([
      [
        'orquestrador',
        4,
        [
          ['o', ['w1']],
          ['outra', []],
          ['avulsa', []]
        ]
      ]
    ])
  })

  it('worker de outro projeto não entra embaixo do orquestrador', () => {
    const o = orq('o')
    const longe = worker('longe', { projeto: 'outro' })
    expect(arvore([o, longe]).map((g) => g[2])).toEqual([[['o', []]], [['longe', []]]])
  })

  it('a lâmpada do grupo recolhido é a do estado mais urgente', () => {
    const exibicao = (s: Sessao) => exibicaoDaSessao(s, [])
    const grupo = (...sessoes: Sessao[]) => agruparPorProjeto(sessoes)[0]
    expect(estadoDoGrupo(grupo(sessao('a'), sessao('b', { encerrada: true })), exibicao)).toBe('done')
    expect(estadoDoGrupo(grupo(sessao('a'), sessao('b', { estado: 'working' })), exibicao)).toBe('working')
    expect(estadoDoGrupo(grupo(sessao('a', { estado: 'working' }), sessao('b', { estado: 'blocked' })), exibicao)).toBe('blocked')
  })

  it('alterna o projeto recolhido sem repetir', () => {
    expect(alternarRecolhido([], 'a')).toEqual(['a'])
    expect(alternarRecolhido(['a', 'b'], 'a')).toEqual(['b'])
  })
})

describe('papel na lista', () => {
  it('vem do vínculo; sem vínculo, do papel com que o app abriu o terminal; senão é conversa', () => {
    expect(papelDaSessao(orq('o'))).toBe('orquestrador')
    expect(papelDaSessao(worker('w', { papelNoApp: 'conversa' }))).toBe('worker')
    expect(papelDaSessao(sessao('t', { papelNoApp: 'worker' }))).toBe('worker')
    expect(papelDaSessao(sessao('t', { papelNoApp: 'orquestrador' }))).toBe('orquestrador')
    expect(papelDaSessao(sessao('t', { papelNoApp: 'conversa' }))).toBe('conversa')
    expect(papelDaSessao(sessao('orca', { origem: 'orca' }))).toBe('conversa')
  })
})

describe('ideia 1: navegação por teclado', () => {
  it('setas andam uma linha e param nas pontas; Home e End vão às pontas', () => {
    expect(indiceAoNavegar('ArrowDown', 0, 3)).toBe(1)
    expect(indiceAoNavegar('ArrowDown', 2, 3)).toBe(2)
    expect(indiceAoNavegar('ArrowUp', 1, 3)).toBe(0)
    expect(indiceAoNavegar('ArrowUp', 0, 3)).toBe(0)
    expect(indiceAoNavegar('Home', 2, 3)).toBe(0)
    expect(indiceAoNavegar('End', 0, 3)).toBe(2)
  })

  it('sem foco na lista, seta para baixo vai à primeira e para cima à última; outra tecla ou lista vazia, nulo', () => {
    expect(indiceAoNavegar('ArrowDown', -1, 3)).toBe(0)
    expect(indiceAoNavegar('ArrowUp', -1, 3)).toBe(2)
    expect(indiceAoNavegar('Enter', 1, 3)).toBeNull()
    expect(indiceAoNavegar('ArrowDown', 0, 0)).toBeNull()
  })
})

describe('ideia 2: recolher os workers do orquestrador', () => {
  const exibicao = (s: Sessao) => exibicaoDaSessao(s, [])
  it('resume quantos são e quantos trabalham ou esperam, com a lâmpada mais urgente', () => {
    const workers = [worker('a', { estado: 'working' }), worker('b', { estado: 'working' }), worker('c', { estado: 'waiting' }), worker('d'), worker('e', { encerrada: true })]
    expect(resumoDosWorkers(workers, exibicao)).toEqual({ texto: '5 workers, 2 trabalhando, 1 esperando você', estado: 'waiting' })
    expect(resumoDosWorkers([worker('a')], exibicao)).toEqual({ texto: '1 worker', estado: 'done' })
  })

  it('o botão de recolher aparece já com um worker', () => {
    expect(MINIMO_PARA_RECOLHER_WORKERS).toBe(1)
  })

  it('o estado mais urgente põe esperando antes de trabalhando', () => {
    expect(estadoMaisUrgente(['done', 'working', 'blocked'])).toBe('blocked')
    expect(estadoMaisUrgente(['done', 'encerrada'])).toBe('done')
    expect(estadoMaisUrgente([])).toBe('done')
  })

  it('o id do orquestrador entra e sai da lista de recolhidos', () => {
    expect(alternarRecolhido(['T-1'], 'T-2')).toEqual(['T-1', 'T-2'])
    expect(alternarRecolhido(['T-1', 'T-2'], 'T-1')).toEqual(['T-2'])
  })
})

describe('ideia 3: progresso da task na linha do orquestrador', () => {
  const w = (chave: string, entregue: boolean): WorkerDaTask => ({
    chave,
    agente: 'claude',
    resumo: '',
    iniciadoEm: '',
    dispatch: null,
    sessao: null,
    estado: 'done',
    entrega: entregue ? { status: 'DONE', resumo: '', em: '' } : null,
    modelo: null
  })
  const task = (id: string, estado: TaskCartao['estado'], workers: WorkerDaTask[]) =>
    ({ chave: `p1/${id}`, projetoId: 'p1', id, estado, workers }) as unknown as TaskCartao

  it('conta os workers entregues da task em curso', () => {
    const tasks = [task('t1', 'confirmada', [w('a', true), w('b', true), w('c', false)]), task('t9', 'confirmada', [w('z', true)])]
    expect(progressoDaSessao(orq('o'), tasks)).toEqual({ entregues: 2, total: 3 })
  })

  it('ignora a task concluída quando há outra em curso; com todas concluídas, conta todas', () => {
    const o = sessao('o', { vinculo: vinculo('orquestrador', 't1', 't2') })
    const antiga = task('t1', 'concluida', [w('a', true)])
    expect(progressoDaSessao(o, [antiga, task('t2', 'confirmada', [w('b', false), w('c', true)])])).toEqual({ entregues: 1, total: 2 })
    expect(progressoDaSessao(o, [antiga, task('t2', 'concluida', [w('b', true)])])).toEqual({ entregues: 2, total: 2 })
  })

  it('worker fechado sem entrega (abertura que morreu e foi refeita) não entra no total', () => {
    const fechado = (chave: string, entregue: boolean): WorkerDaTask => ({ ...w(chave, entregue), estado: 'fechada' })
    const tasks = [task('t1', 'confirmada', [fechado('mapa', true), fechado('a1', false), fechado('a2', false), w('a3', false)])]
    expect(progressoDaSessao(orq('o'), tasks)).toEqual({ entregues: 1, total: 2 })
    expect(progressoDaSessao(orq('o'), [task('t1', 'confirmada', [fechado('a1', false)])])).toBeNull()
  })

  it('sem worker aberto, ou sessão que não é orquestrador, não mostra progresso', () => {
    expect(progressoDaSessao(orq('o'), [task('t1', 'confirmada', [])])).toBeNull()
    expect(progressoDaSessao(worker('w'), [task('t1', 'confirmada', [w('a', true)])])).toBeNull()
    expect(progressoDaSessao(sessao('avulsa'), [])).toBeNull()
  })
})

describe('ideia 6: fixar sessões no topo', () => {
  const nos = (r: ReturnType<typeof separarFixadas>) => r.nos.map((n) => [n.sessao.id, n.workers.map((x) => x.id)])

  it('as fixadas saem dos projetos e ficam na ordem em que foram fixadas', () => {
    const r = separarFixadas([sessao('a'), sessao('b'), sessao('c')], ['c', 'a'])
    expect(nos(r)).toEqual([
      ['c', []],
      ['a', []]
    ])
    expect(ids(r.resto)).toEqual(['b'])
  })

  it('o orquestrador fixado leva os workers dele; o worker fixado também aparece embaixo dele', () => {
    const o = orq('o')
    const w1 = worker('w1')
    const w2 = worker('w2')
    const r = separarFixadas([o, w1, w2, sessao('solta')], ['w2', 'o'])
    expect(nos(r)).toEqual([['o', ['w1', 'w2']]])
    expect(ids(r.resto)).toEqual(['solta'])
  })

  it('worker fixado sem o orquestrador fica sozinho; id que não existe mais é ignorado', () => {
    const r = separarFixadas([orq('o'), worker('w1')], ['w1', 'sumiu'])
    expect(nos(r)).toEqual([['w1', []]])
    expect(ids(r.resto)).toEqual(['o'])
    expect(separarFixadas([sessao('a')], []).resto).toHaveLength(1)
  })
})

describe('fixadas inativas no fim do grupo', () => {
  const ordem = (sessoes: Sessao[], fixadas: string[]) =>
    ordenarFixadas(separarFixadas(sessoes, fixadas).nos, sessoes).map((n) => [n.sessao.id, n.inativa ?? false])

  it('a ativa vem antes da inativa, e só a inativa vem marcada', () => {
    const r = ordem([sessao('fim', { encerrada: true }), sessao('viva')], ['fim', 'viva'])
    expect(r).toEqual([
      ['viva', false],
      ['fim', true]
    ])
  })

  it('cada parte mantém a ordem em que foi fixada', () => {
    const todas = [
      sessao('i1', { fechada: true }),
      sessao('a1'),
      sessao('i2', { adormecida: true }),
      sessao('a2', { estado: 'working' }),
      sessao('i3', { encerrada: true })
    ]
    expect(ordem(todas, ['i3', 'a2', 'i1', 'a1', 'i2']).map(([id]) => id)).toEqual(['a2', 'a1', 'i3', 'i1', 'i2'])
  })

  it('orquestrador fixado inativo com worker em andamento continua entre as ativas', () => {
    const o = orq('o', { encerrada: true })
    const w = worker('w', { estado: 'working' })
    const parado = orq('p', { encerrada: true, vinculo: vinculo('orquestrador', 't2') })
    expect(ordem([o, w, parado], ['p', 'o'])).toEqual([
      ['o', false],
      ['p', true]
    ])
  })
})

describe('ideia 8: tempo no estado e alerta de travada', () => {
  const agora = 10 * 60 * 60_000
  it('escreve a duração curta', () => {
    expect(duracao(20_000)).toBe('menos de 1 min')
    expect(duracao(12 * 60_000)).toBe('12 min')
    expect(duracao(3 * 60 * 60_000 + 59 * 60_000)).toBe('3 h')
    expect(duracao(50 * 60 * 60_000)).toBe('2 d')
    expect(rotuloComTempo('trabalhando', agora - 12 * 60_000, agora)).toBe('trabalhando há 12 min')
    expect(rotuloComTempo('parada', 0, agora)).toBe('parada')
  })

  it('a linha mostra o tempo no estado próprio, não no derivado dos workers nem no de encerrada', () => {
    const desde = agora - 40 * 60_000
    const trabalhando = sessao('a', { estado: 'working', desde })
    expect(rotuloNaLista(trabalhando, exibicaoDaSessao(trabalhando, []), agora)).toBe('trabalhando há 40 min')
    const encerrada = sessao('b', { estado: 'done', encerrada: true, desde })
    expect(rotuloNaLista(encerrada, exibicaoDaSessao(encerrada, []), agora)).toBe('encerrada')
    const o = orq('o', { desde })
    const todas = [o, worker('w', { estado: 'working' })]
    expect(rotuloNaLista(o, exibicaoDaSessao(o, todas), agora)).toBe('worker trabalhando')
  })

  it('trabalhando sem atualização há 30 min ou mais fica travada', () => {
    const trabalhando = (ultimo: number) => sessao('a', { estado: 'working', atualizadaEm: ultimo, desde: 1 })
    expect(LIMITE_DE_TRAVADA_MS).toBe(30 * 60_000)
    expect(estaTravada(trabalhando(agora - LIMITE_DE_TRAVADA_MS), agora)).toBe(true)
    expect(estaTravada(trabalhando(agora - LIMITE_DE_TRAVADA_MS + 1000), agora)).toBe(false)
  })

  it('parada, esperando, encerrada ou sem hora conhecida nunca fica travada', () => {
    const velha = agora - 2 * LIMITE_DE_TRAVADA_MS
    expect(estaTravada(sessao('a', { estado: 'done', atualizadaEm: velha }), agora)).toBe(false)
    expect(estaTravada(sessao('a', { estado: 'waiting', atualizadaEm: velha }), agora)).toBe(false)
    expect(estaTravada(sessao('a', { estado: 'working', encerrada: true, atualizadaEm: velha }), agora)).toBe(false)
    expect(estaTravada(sessao('a', { estado: 'working', atualizadaEm: 0, desde: 0 }), agora)).toBe(false)
  })
})

describe('seções recolhíveis do painel da task', () => {
  it('alterna só a seção clicada e volta ao que era no segundo clique', () => {
    const fechouPedido = alternarSecaoDoPainel(PAINEL_PADRAO, 'pedido')
    expect(fechouPedido).toEqual({ ...PAINEL_PADRAO, pedido: false })
    expect(alternarSecaoDoPainel(fechouPedido, 'pedido')).toEqual(PAINEL_PADRAO)
    expect(alternarSecaoDoPainel(PAINEL_PADRAO, 'eventos').eventos).toBe(true)
    // Não muda o objeto de antes: o React vê o estado novo.
    expect(PAINEL_PADRAO.pedido).toBe(true)
  })
})

describe('ordem dos projetos na lateral', () => {
  // Antes as conversas iam pela atividade (`atualizadaEm`); agora vão pela criação, para não pularem de lugar.
  it('os grupos seguem o cadastro e não mudam de lugar com a atividade; as conversas vão pela mais nova', () => {
    const velha = sessao('velha', { projeto: 'alfa', criadaEm: 1, atualizadaEm: 50 })
    const nova = sessao('nova', { projeto: 'alfa', criadaEm: 3, atualizadaEm: 3 })
    const ativa = sessao('ativa', { projeto: 'beta', atualizadaEm: 99 })
    const ordem = ['alfa', 'beta']
    expect(agruparPorProjeto([velha, nova, ativa], ordem).map((g) => [g.projeto, g.nos.map((n) => n.sessao.id)])).toEqual([
      ['alfa', ['nova', 'velha']],
      ['beta', ['ativa']]
    ])
  })

  it('projeto fora do cadastro vai para o fim, em ordem alfabética', () => {
    const todas = [sessao('z', { projeto: 'zeta', atualizadaEm: 9 }), sessao('m', { projeto: 'meio', atualizadaEm: 8 }), sessao('a', { projeto: 'alfa' })]
    expect(agruparPorProjeto(todas, ['alfa']).map((g) => g.projeto)).toEqual(['alfa', 'meio', 'zeta'])
  })
})

describe('ordem estável das conversas dentro do projeto', () => {
  const ordemDe = (sessoes: Sessao[]) => agruparPorProjeto(sessoes)[0].nos.map((n) => [n.sessao.id, ids(n.workers)])
  const o1 = orq('o1', { criadaEm: 10, atualizadaEm: 10, vinculo: vinculo('orquestrador', 't1') })
  const o2 = orq('o2', { criadaEm: 20, atualizadaEm: 20, vinculo: vinculo('orquestrador', 't2') })
  const w1a = worker('w1a', { criadaEm: 11, atualizadaEm: 11 })
  const w1b = worker('w1b', { criadaEm: 12, atualizadaEm: 12 })
  const avulsa = sessao('avulsa', { criadaEm: 5, atualizadaEm: 5 })
  const antes = [['o2', []], ['o1', ['w1b', 'w1a']], ['avulsa', []]]

  it('mensagem nova numa sessão existente não muda a ordem de orquestradores, workers e avulsas', () => {
    expect(ordemDe([o1, o2, w1a, w1b, avulsa])).toEqual(antes)
    const depois = [{ ...o1, atualizadaEm: 999 }, o2, { ...w1a, atualizadaEm: 1000 }, w1b, { ...avulsa, atualizadaEm: 1001 }]
    expect(ordemDe(depois)).toEqual(antes)
  })

  it('sessão nova entra no topo do projeto e as outras não se mexem', () => {
    const nova = sessao('nova', { criadaEm: 30, atualizadaEm: 30 })
    expect(ordemDe([o1, o2, w1a, w1b, avulsa, nova])).toEqual([['o2', []], ['o1', ['w1b', 'w1a']], ['nova', []], ['avulsa', []]])
    const orqNovo = orq('o3', { criadaEm: 31, atualizadaEm: 31, vinculo: vinculo('orquestrador', 't3') })
    expect(ordemDe([o1, o2, w1a, w1b, avulsa, orqNovo])[0]).toEqual(['o3', []])
  })

  it('worker novo entra no topo do orquestrador dele; o fixado com os workers segue a mesma ordem', () => {
    const w1c = worker('w1c', { criadaEm: 13, atualizadaEm: 13 })
    expect(ordemDe([o1, { ...w1a, atualizadaEm: 500 }, w1b, w1c])).toEqual([['o1', ['w1c', 'w1b', 'w1a']]])
    const fixado = separarFixadas([o1, { ...w1a, atualizadaEm: 500 }, w1b, w1c], ['o1'])
    expect(fixado.nos.map((n) => ids(n.workers))).toEqual([['w1c', 'w1b', 'w1a']])
  })

  it('mesma criação desempata pelo id; sem criação vai para o fim', () => {
    const b = sessao('b', { criadaEm: 7, atualizadaEm: 1 })
    const a = sessao('a', { criadaEm: 7, atualizadaEm: 2 })
    const semData = sessao('sem', { criadaEm: undefined, atualizadaEm: 99 })
    expect(ordemDe([semData, b, a])).toEqual([['a', []], ['b', []], ['sem', []]])
    expect(ordemDeCriacao(a, b)).toBeLessThan(0)
  })

  it('o grupo ainda guarda a última atividade', () => {
    expect(agruparPorProjeto([o1, { ...w1a, atualizadaEm: 777 }])[0].atividade).toBe(777)
  })
})

describe('chat da conversa', () => {
  const msg = (papel: 'user' | 'assistant', texto: string, ferramentas: string[] = []) => ({ papel, texto, ferramentas })

  it('ferramentas seguidas viram uma linha, com as repetidas contadas: "Bash ×3 · Read"', () => {
    const blocos = emBlocos([msg('user', 'roda'), msg('assistant', 'Vou rodar.', ['Bash']), msg('assistant', '', ['Bash', 'Bash', 'Read']), msg('assistant', 'Feito.')])
    expect(blocos.map((b) => b.tipo)).toEqual(['mensagem', 'mensagem', 'ferramentas', 'mensagem'])
    const linha = blocos[2]
    expect(linha.tipo === 'ferramentas' && contarFerramentas(linha.nomes)).toEqual([
      { nome: 'Bash', vezes: 3 },
      { nome: 'Read', vezes: 1 }
    ])
  })

  it('sessão do app do Claude Code abre no terminal; a escolha fica por sessão; outro agente e o Orca, no terminal de sempre', () => {
    const claude = sessao('T-00000001')
    expect(vistaDaSessao(claude, {})).toBe('terminal')
    expect(vistaDaSessao(claude, { 'T-00000001': 'chat' })).toBe('chat')
    expect(vistaDaSessao(claude, { 'T-00000001': 'terminal' })).toBe('terminal')
    expect(vistaDaSessao(sessao('T-00000002'), { 'T-00000001': 'chat' })).toBe('terminal')
    expect(vistaDaSessao(sessao('T-00000003', { agente: 'codex' }), {})).toBe('terminal')
    expect(vistaDaSessao(sessao('orca-1', { origem: 'orca' }), {})).toBe('terminal')
  })

  it('a vista padrão de Ajustes vale para a sessão com chat sem escolha própria; a escolha da sessão continua por cima', () => {
    const claude = sessao('T-00000001')
    expect(vistaDaSessao(claude, {}, 'chat')).toBe('chat')
    expect(vistaDaSessao(claude, {}, 'terminal')).toBe('terminal')
    expect(vistaDaSessao(claude, { 'T-00000001': 'terminal' }, 'chat')).toBe('terminal')
    expect(vistaDaSessao(claude, { 'T-00000001': 'chat' }, 'terminal')).toBe('chat')
    // Outra sessão escolhida não conta: esta segue a padrão.
    expect(vistaDaSessao(sessao('T-00000002'), { 'T-00000001': 'terminal' }, 'chat')).toBe('chat')
    // Sem chat (Codex, Orca): terminal, qualquer que seja a padrão.
    expect(vistaDaSessao(sessao('T-00000003', { agente: 'codex' }), {}, 'chat')).toBe('terminal')
    expect(vistaDaSessao(sessao('orca-1', { origem: 'orca' }), {}, 'chat')).toBe('terminal')
  })

  describe('chave estável dos blocos (S3: não refazer o Markdown de todas a cada entrada nova)', () => {
    const evento = (resumo: string, texto: string) => ({ papel: 'outro' as const, texto, ferramentas: [], evento: { tipo: 'aviso' as const, resumo } })

    it('a janela das últimas 60 andando uma entrada: as que ficaram mantêm a chave, só a nova ganha uma', () => {
      const todas = Array.from({ length: 61 }, (_, i) => msg(i % 2 ? 'assistant' : 'user', `mensagem ${i}`))
      const antes = chavesDosBlocos(emBlocos(todas.slice(0, 60)))
      const depois = chavesDosBlocos(emBlocos(todas.slice(1, 61)))
      expect(depois.slice(0, 59)).toEqual(antes.slice(1))
      expect(antes).not.toContain(depois[59])
    })

    it('o mesmo conteúdo dá a mesma chave em leituras diferentes; texto, papel, evento e ferramentas diferentes dão outra', () => {
      const lista = [msg('user', 'oi'), msg('assistant', 'oi'), msg('assistant', 'olá', ['Bash']), evento('Aviso do app', 'oi')]
      expect(chavesDosBlocos(emBlocos(lista.map((e) => ({ ...e }))))).toEqual(chavesDosBlocos(emBlocos(lista)))
      const chaves = chavesDosBlocos(emBlocos(lista))
      expect(new Set(chaves).size).toBe(chaves.length)
      expect(chavesDosBlocos(emBlocos([msg('assistant', 'olá!')]))[0]).not.toBe(chaves[2])
    })

    it('conteúdo repetido nunca repete a chave: a segunda vez ganha #1, a terceira #2', () => {
      const blocos = emBlocos([msg('user', 'ok'), msg('assistant', 'feito', ['Read']), msg('user', 'ok'), msg('assistant', '', ['Read']), msg('user', 'ok')])
      // ok, feito, [Read], ok, [Read], ok
      expect(blocos.map((b) => b.tipo)).toEqual(['mensagem', 'mensagem', 'ferramentas', 'mensagem', 'ferramentas', 'mensagem'])
      const chaves = chavesDosBlocos(blocos)
      expect(new Set(chaves).size).toBe(chaves.length)
      expect(chaves[3]).toBe(`${chaves[0]}#1`)
      expect(chaves[5]).toBe(`${chaves[0]}#2`)
      expect(chaves[4]).toBe(`${chaves[2]}#1`)
    })

    it('sem blocos, sem chaves', () => {
      expect(chavesDosBlocos([])).toEqual([])
    })
  })
})

describe('iniciais do projeto', () => {
  it('uma palavra: a primeira letra; várias: as duas primeiras; hífen, sublinhado e ponto separam; acento fica', () => {
    expect(iniciaisDoProjeto('orquestrador')).toBe('O')
    expect(iniciaisDoProjeto('Domínio Contábil')).toBe('DC')
    expect(iniciaisDoProjeto('Contador Revoltado de Plantão')).toBe('CR')
    expect(iniciaisDoProjeto('axion-flow')).toBe('AF')
    expect(iniciaisDoProjeto('axion_worker.cte')).toBe('AW')
    expect(iniciaisDoProjeto('énfase')).toBe('É')
    expect(iniciaisDoProjeto('e\u0301dipo rei')).toBe('ÉR')
    expect(iniciaisDoProjeto('  (teste)  ')).toBe('T')
    expect(iniciaisDoProjeto('2026 plano')).toBe('2P')
    expect(iniciaisDoProjeto('')).toBe('?')
    expect(iniciaisDoProjeto('---')).toBe('?')
  })
})

describe('projeto do grupo da lista lateral', () => {
  const projetos = [
    { id: 'p1', nome: 'axion-flow', logo: 'data:image/png;base64,AA==' },
    { id: 'p2', nome: 'Axion-Flow', logo: null },
    { id: 'p3', nome: 'Domínio Contábil', logo: null }
  ]
  it('acha pelo nome do grupo: igual primeiro, depois sem diferenciar maiúsculas; sem projeto, nada', () => {
    expect(projetoDoGrupo('axion-flow', projetos)?.id).toBe('p1')
    expect(projetoDoGrupo('Axion-Flow', projetos)?.id).toBe('p2')
    expect(projetoDoGrupo('domínio contábil', projetos)?.id).toBe('p3')
    expect(projetoDoGrupo('orquestrador', projetos)).toBeUndefined()
    expect(projetoDoGrupo('axion-flow', undefined)).toBeUndefined()
  })
})

describe('tela Histórico', () => {
  // Datas locais: "hoje" começa à meia-noite do fuso de quem roda o teste.
  const agora = new Date(2026, 11, 10, 15, 0).getTime()
  const hora = (dia: number, h: number, min = 0) => new Date(2026, 11, dia, h, min).getTime()
  const DIA = 24 * 60 * 60_000
  const historico = [
    sessao('hoje-cedo', { encerrada: true, atualizadaEm: hora(10, 0, 0), titulo: 'Corrigir login' }),
    sessao('ontem', { fechada: true, atualizadaEm: hora(9, 23, 59), titulo: 'Corrigir build' }),
    sessao('flow-hoje', { adormecida: true, projeto: 'axion-flow', atualizadaEm: hora(10, 9), titulo: 'Corrigir login no Flow' }),
    sessao('semana', { encerrada: true, atualizadaEm: agora - 7 * DIA, titulo: 'Corrigir login antigo' }),
    sessao('mes', { encerrada: true, atualizadaEm: agora - 7 * DIA - 1, titulo: 'Tela nova' }),
    sessao('so-desde', { encerrada: true, atualizadaEm: 0, desde: agora - 40 * DIA, titulo: 'Corrigir relatório' }),
    sessao('sem-hora', { encerrada: true, atualizadaEm: 0, desde: 0, titulo: 'Corrigir sem hora' })
  ]
  const filtrar = (filtro: Partial<FiltroDoHistorico>) => ids(filtrarHistorico(historico, { busca: '', projeto: null, periodo: 'tudo', ...filtro }, agora))

  it('lista as que iam para "Inativas", menos as fixadas; a com marca entra, a parada não', () => {
    const todas = [sessao('parada'), sessao('enc', { encerrada: true }), sessao('fixada', { fechada: true }), sessao('marcada', { adormecida: true, marca: 'decisao' })]
    expect(ids(sessoesDoHistorico(todas, ['fixada']))).toEqual(['enc', 'marcada'])
  })

  it('a hora é a última atividade, senão o começo do estado', () => {
    expect(horaNoHistorico({ atualizadaEm: 5, desde: 3 })).toBe(5)
    expect(horaNoHistorico({ atualizadaEm: 0, desde: 3 })).toBe(3)
  })

  it('sem filtro, todas da mais recente para a mais antiga; sem hora conhecida no fim', () => {
    expect(filtrar({})).toEqual(['flow-hoje', 'hoje-cedo', 'ontem', 'semana', 'mes', 'so-desde', 'sem-hora'])
  })

  it('"Hoje" começa à meia-noite local: a de 00:00 entra, a de 23:59 de ontem não', () => {
    expect(inicioDoPeriodo('hoje', agora)).toBe(hora(10, 0, 0))
    expect(filtrar({ periodo: 'hoje' })).toEqual(['flow-hoje', 'hoje-cedo'])
  })

  it('7 e 30 dias contam de agora, com o limite dentro; hora desconhecida só em "tudo"', () => {
    expect(filtrar({ periodo: '7d' })).toEqual(['flow-hoje', 'hoje-cedo', 'ontem', 'semana'])
    expect(filtrar({ periodo: '30d' })).toEqual(['flow-hoje', 'hoje-cedo', 'ontem', 'semana', 'mes'])
    expect(inicioDoPeriodo('tudo', agora)).toBeNull()
  })

  it('busca, projeto e período combinam', () => {
    expect(filtrar({ busca: 'login' })).toEqual(['flow-hoje', 'hoje-cedo', 'semana'])
    expect(filtrar({ busca: 'login', projeto: 'orquestrador' })).toEqual(['hoje-cedo', 'semana'])
    expect(filtrar({ busca: 'login', projeto: 'orquestrador', periodo: 'hoje' })).toEqual(['hoje-cedo'])
    expect(filtrar({ busca: 'corrigir', periodo: '7d' })).toEqual(['flow-hoje', 'hoje-cedo', 'ontem', 'semana'])
    expect(filtrar({ projeto: 'axion-flow', periodo: '7d' })).toEqual(['flow-hoje'])
    expect(filtrar({ busca: 'login', projeto: 'axion-flow', periodo: 'tudo' })).toEqual(['flow-hoje'])
    expect(filtrar({ busca: 'nada disso' })).toEqual([])
  })

  it('a busca pega também o nome do projeto, como na lateral', () => {
    expect(filtrar({ busca: 'axion' })).toEqual(['flow-hoje'])
  })

  it('não mexe na ordem da lista recebida', () => {
    const copia = [...historico]
    filtrarHistorico(historico, { busca: '', projeto: null, periodo: 'tudo' }, agora)
    expect(historico).toEqual(copia)
  })
})
