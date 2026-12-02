import { describe, expect, it } from 'vitest'
import type { DecisaoCartao, Sessao, TaskCartao } from '@shared/protocolo'
import { type Retrato, avisosEntre, marcarSessoes } from './avisos'

const sessao = (id: string, estado: Sessao['estado'], mudanca: Partial<Sessao> = {}): Sessao =>
  ({ id, estado, agente: 'claude', projeto: 'p', titulo: `sessão ${id}`, desde: 1, atualizadaEm: 0, pedido: null, marca: null, ...mudanca }) as Sessao

const decisao = (id: string, mudanca: Partial<DecisaoCartao> = {}): DecisaoCartao => ({
  id,
  tipo: 'decisao',
  categoria: 'escopo',
  pergunta: `pergunta ${id}`,
  opcoes: [],
  origem: null,
  criadaEm: '',
  resposta: null,
  respondidaEm: null,
  avisadaEm: null,
  erro: null,
  ...mudanca
})

const task = (mudanca: Partial<TaskCartao> = {}): TaskCartao =>
  ({ chave: 'r1/t', projeto: 'p', titulo: 'Importar', estado: 'confirmada', orquestrador: 'orq', decisoes: [], ...mudanca }) as TaskCartao

const retrato = (sessoes: Sessao[], tasks: TaskCartao[] = []): Retrato => ({ sessoes, tasks })

describe('avisosEntre (Decisão 11)', () => {
  it('o primeiro retrato não notifica', () => {
    expect(avisosEntre(null, retrato([sessao('a', 'waiting')], [task({ decisoes: [decisao('D-001')] })]))).toEqual([])
  })

  it('decisão nova e proposta de task notificam e abrem a conversa do orquestrador (AT-015)', () => {
    const antes = retrato([], [task()])
    const depois = retrato([], [task({ decisoes: [decisao('D-001', { tipo: 'confirmar-task' }), decisao('D-002')] })])
    const avisos = avisosEntre(antes, depois)
    expect(avisos.map((a) => [a.tipo, a.sessao])).toEqual([
      ['proposta', 'orq'],
      ['decisao', 'orq']
    ])
  })

  it('decisão que já notificou não notifica de novo depois de um ciclo em que a leitura falhou', () => {
    const vistas = new Set(['r1/t/D-001'])
    expect(avisosEntre(retrato([], []), retrato([], [task({ decisoes: [decisao('D-001')] })]), vistas)).toEqual([])
  })

  it('decisão já vista, já respondida ou ilegível não notifica de novo', () => {
    const antes = retrato([], [task({ decisoes: [decisao('D-001')] })])
    const depois = retrato([], [task({ decisoes: [decisao('D-001'), decisao('D-002', { resposta: 'x' }), decisao('D-003', { erro: 'json' })] })])
    expect(avisosEntre(antes, depois)).toEqual([])
  })

  it('sessão que entrou em pedido notifica; a que já estava, não', () => {
    const avisos = avisosEntre(retrato([sessao('a', 'working'), sessao('b', 'blocked')]), retrato([sessao('a', 'waiting'), sessao('b', 'blocked'), sessao('c', 'blocked')]))
    expect(avisos.map((a) => [a.tipo, a.sessao])).toEqual([
      ['pedido', 'a'],
      ['pedido', 'c']
    ])
  })

  it('fim de turno não notifica (AT-016, SC7)', () => {
    expect(avisosEntre(retrato([sessao('a', 'working')]), retrato([sessao('a', 'done')]))).toEqual([])
  })

  it('task que passou a concluída notifica; a que já estava ou apareceu concluída, não', () => {
    const antes = retrato([], [task(), task({ chave: 'r1/velha', estado: 'concluida' })])
    const depois = retrato([], [task({ estado: 'concluida' }), task({ chave: 'r1/velha', estado: 'concluida' }), task({ chave: 'r1/nova', estado: 'concluida' })])
    expect(avisosEntre(antes, depois).map((a) => [a.tipo, a.task])).toEqual([['concluida', 'r1/t']])
  })
})

describe('marcarSessoes', () => {
  it('pedido > decisão > concluída, e as marcadas sobem para o topo', () => {
    const sessoes = [sessao('avulsa', 'done', { atualizadaEm: 9 }), sessao('orq', 'done'), sessao('fim', 'done'), sessao('menu', 'waiting')]
    const marcadas = marcarSessoes(sessoes, [task({ decisoes: [decisao('D-001')] })], new Set(['fim']))
    expect(marcadas.map((s) => [s.id, s.marca])).toEqual([
      ['menu', 'pedido'],
      ['orq', 'decisao'],
      ['fim', 'concluida'],
      ['avulsa', null]
    ])
  })

  it('na mesma prioridade, a criação ordena (mais nova em cima, depois o id): mudar atualizadaEm não troca ninguém', () => {
    const tasks = [task({ chave: 'r1/a', orquestrador: 'orq-a', decisoes: [decisao('D-001')] }), task({ chave: 'r1/b', orquestrador: 'orq-b', decisoes: [decisao('D-001')] })]
    const ordem = (sessoes: Sessao[]) => marcarSessoes(sessoes, tasks, new Set()).map((s) => [s.id, s.marca])
    const a = sessao('orq-a', 'done', { criadaEm: 10, atualizadaEm: 10 })
    const b = sessao('orq-b', 'done', { criadaEm: 20, atualizadaEm: 20 })
    const antes = [['orq-b', 'decisao'], ['orq-a', 'decisao']]
    expect(ordem([a, b])).toEqual(antes)
    // Aviso de worker atualiza o orquestrador mais antigo: ele não sobe.
    expect(ordem([{ ...a, atualizadaEm: 999 }, b])).toEqual(antes)
    expect(ordem([b, { ...a, atualizadaEm: 999 }])).toEqual(antes)
    // Mesma criação: o id desempata, qualquer que seja a atividade.
    expect(ordem([{ ...b, criadaEm: 10, atualizadaEm: 1 }, { ...a, atualizadaEm: 500 }])).toEqual([['orq-a', 'decisao'], ['orq-b', 'decisao']])
  })
})

describe('fila da conversa e notificações (S2, AT-F18)', () => {
  const FILA = { ordem: 0, origem: 'marcus' as const, trecho: 'faz x', modo: 'fila' as const, motivo: 'm', iniciadaEm: null, rapida: false, cancelamento: null }

  it('task criada pelo pedido do Marcus, sem cartão (pendente ou em andamento), não notifica', () => {
    const depois = retrato([], [task({ chave: 'r1/b', situacao: 'pendente', fila: FILA }), task({ chave: 'r1/c', situacao: 'em-andamento', fila: { ...FILA, iniciadaEm: 'agora' } })])
    expect(avisosEntre(retrato([], []), depois)).toEqual([])
  })

  it('task rápida concluída não notifica nem marca a sessão; a task comum concluída notifica como antes', () => {
    const rapida = { ...FILA, rapida: true, iniciadaEm: 'agora' }
    // A rápida nasce concluída; mesmo que um retrato a tivesse visto aberta, a conclusão dela não avisa.
    const antes = retrato([], [task({ chave: 'r1/comum' }), task({ chave: 'r1/rapida-vista-aberta', fila: rapida })])
    const depois = retrato(
      [],
      [
        task({ chave: 'r1/comum', estado: 'concluida' }),
        task({ chave: 'r1/rapida-vista-aberta', estado: 'concluida', fila: rapida }),
        task({ chave: 'r1/rapida-nova', estado: 'concluida', fila: rapida })
      ]
    )
    const avisos = avisosEntre(antes, depois)
    expect(avisos.map((a) => [a.tipo, a.task])).toEqual([['concluida', 'r1/comum']])
    const concluidas = new Set(avisos.filter((a) => a.tipo === 'concluida' && a.sessao).map((a) => a.sessao as string))
    expect(marcarSessoes([sessao('orq', 'done')], depois.tasks, concluidas).map((s) => s.marca)).toEqual(['concluida'])
    const soRapida = avisosEntre(antes, retrato([], [task({ chave: 'r1/comum' }), task({ chave: 'r1/rapida-vista-aberta', estado: 'concluida', fila: rapida })]))
    expect(soRapida).toEqual([])
  })

  it('proposta com cartão continua notificando', () => {
    const depois = retrato([], [task({ estado: 'proposta', situacao: 'a-confirmar', decisoes: [decisao('D-001', { tipo: 'confirmar-task' })] })])
    expect(avisosEntre(retrato([], []), depois).map((a) => a.tipo)).toEqual(['proposta'])
  })
})
