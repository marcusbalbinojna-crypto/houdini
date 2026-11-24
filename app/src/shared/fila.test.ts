import { describe, expect, it } from 'vitest'
import { PARADA_DA_FILA_MS, type TaskNaFila, acoesDaLinha, filaDaConversa, filaDaTask, filaParada, situacaoDe, taskEscolhida } from './fila'
import type { FilaDaTask, SituacaoNaFila, TaskCartao } from './protocolo'

const ESTADO: Record<SituacaoNaFila, TaskCartao['estado']> = {
  'a-confirmar': 'proposta',
  pendente: 'confirmada',
  'em-andamento': 'confirmada',
  concluida: 'concluida',
  cancelada: 'cancelada'
}

const FILA: FilaDaTask = { ordem: 0, origem: null, trecho: null, modo: null, motivo: null, iniciadaEm: null, rapida: false, cancelamento: null }

let contador = 0
const task = (id: string, situacao: SituacaoNaFila, mudanca: Partial<TaskNaFila> & { ordem?: number; rapida?: boolean } = {}): TaskNaFila => {
  contador += 1
  const { ordem, rapida, ...resto } = mudanca
  return {
    chave: `r1/${id}`,
    projetoId: 'r1',
    id,
    conversa: 'C-aaaaaa',
    estado: ESTADO[situacao],
    situacao,
    fila: { ...FILA, ordem: ordem ?? contador * 1000, rapida: rapida ?? false },
    criadaEm: new Date(Date.UTC(2026, 10, 24, 10, 0, contador)).toISOString(),
    erro: null,
    ...resto
  }
}

describe('filaDaConversa', () => {
  it('AT-F14 / SC4: 30 tasks (25 concluídas ou canceladas, 2 pendentes, 1 em andamento, 2 a confirmar) → 5 abertas e 25 recolhidas', () => {
    const tasks: TaskNaFila[] = []
    for (let i = 0; i < 25; i++) tasks.push(task(`velha-${String(i).padStart(2, '0')}`, i % 5 === 0 ? 'cancelada' : 'concluida', { rapida: i % 3 === 0 }))
    tasks.push(task('a', 'em-andamento'), task('b', 'pendente'), task('c', 'a-confirmar'), task('d', 'pendente'), task('e', 'a-confirmar'))
    const { abertas, recolhidas } = filaDaConversa([...tasks].reverse(), 'r1', 'C-aaaaaa')
    expect(abertas.map((t) => t.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(abertas.length).toBeLessThanOrEqual(6)
    expect(recolhidas).toHaveLength(25)
    // Da mais nova para a mais velha.
    expect(recolhidas[0].id).toBe('velha-24')
    expect(recolhidas[24].id).toBe('velha-00')
  })

  it('a ordem é a da fila, não a da criação; empate pela criação e pelo id', () => {
    const tasks = [task('primeira', 'em-andamento', { ordem: 10 }), task('levada-pra-frente', 'pendente', { ordem: 5 }), task('do-meio', 'pendente', { ordem: 20 })]
    expect(filaDaConversa(tasks, 'r1', 'C-aaaaaa').abertas.map((t) => t.id)).toEqual(['levada-pra-frente', 'primeira', 'do-meio'])
    const empate = [task('z', 'pendente', { ordem: 1, criadaEm: '2026-11-24T10:00:00.000Z' }), task('y', 'pendente', { ordem: 1, criadaEm: '2026-11-24T10:00:00.000Z' })]
    expect(filaDaConversa(empate, 'r1', 'C-aaaaaa').abertas.map((t) => t.id)).toEqual(['y', 'z'])
  })

  it('só as tasks da conversa e do projeto; task com erro de leitura fica fora', () => {
    const tasks = [
      task('minha', 'pendente'),
      task('outra-conversa', 'pendente', { conversa: 'C-bbbbbb' }),
      task('outro-projeto', 'pendente', { projetoId: 'r2', chave: 'r2/outro-projeto' }),
      task('sem-conversa', 'pendente', { conversa: null }),
      task('quebrada', 'a-confirmar', { erro: 'json inválido' })
    ]
    const { abertas, recolhidas } = filaDaConversa(tasks, 'r1', 'C-aaaaaa')
    expect(abertas.map((t) => t.id)).toEqual(['minha'])
    expect(recolhidas).toEqual([])
  })

  it('AT-F06: B cancelada sai das abertas e entra nas recolhidas', () => {
    const antes = [task('a', 'em-andamento'), task('b', 'pendente'), task('c', 'pendente')]
    expect(filaDaConversa(antes, 'r1', 'C-aaaaaa').abertas.map((t) => t.id)).toEqual(['a', 'b', 'c'])
    const depois = antes.map((t) => (t.id === 'b' ? { ...t, situacao: 'cancelada' as const } : t))
    const { abertas, recolhidas } = filaDaConversa(depois, 'r1', 'C-aaaaaa')
    expect(abertas.map((t) => t.id)).toEqual(['a', 'c'])
    expect(recolhidas.map((t) => t.id)).toEqual(['b'])
  })

  it('recolhidas pela criação, mesmo a pendente que foi levada para a frente antes de ser cancelada', () => {
    const velha = task('velha', 'concluida', { ordem: 100, criadaEm: '2026-11-24T09:00:00.000Z' })
    const movida = task('movida', 'cancelada', { ordem: 50, criadaEm: '2026-11-24T11:00:00.000Z' })
    const meio = task('meio', 'concluida', { ordem: 200, criadaEm: '2026-11-24T10:00:00.000Z' })
    expect(filaDaConversa([velha, movida, meio], 'r1', 'C-aaaaaa').recolhidas.map((t) => t.id)).toEqual(['movida', 'meio', 'velha'])
  })

  it('AT-F11: conversa só com concluídas tem 0 abertas e todas recolhidas', () => {
    const tasks = [1, 2, 3, 4, 5].map((i) => task(`t${i}`, 'concluida'))
    const { abertas, recolhidas } = filaDaConversa(tasks, 'r1', 'C-aaaaaa')
    expect(abertas).toEqual([])
    expect(recolhidas.map((t) => t.id)).toEqual(['t5', 't4', 't3', 't2', 't1'])
  })
})

describe('acoesDaLinha (AT-F16, Q3)', () => {
  const abertas = [task('a', 'em-andamento'), task('b', 'pendente'), task('p', 'a-confirmar'), task('c', 'pendente'), task('d', 'pendente')]
  const acoes = (id: string) => acoesDaLinha(abertas.find((t) => t.id === id) as TaskNaFila, abertas)

  it('a primeira pendente não sobe; a última não desce; a do meio faz os dois', () => {
    expect(acoes('b')).toEqual({ subir: false, descer: true, cancelar: true })
    expect(acoes('c')).toEqual({ subir: true, descer: true, cancelar: true })
    expect(acoes('d')).toEqual({ subir: true, descer: false, cancelar: true })
  })

  it('em andamento não tem botão nenhum: nem mover, nem cancelar (Q3)', () => {
    expect(acoes('a')).toEqual({ subir: false, descer: false, cancelar: false })
  })

  it('a confirmar só cancela; pendente sozinha não sobe nem desce', () => {
    expect(acoes('p')).toEqual({ subir: false, descer: false, cancelar: true })
    const so = [task('x', 'pendente')]
    expect(acoesDaLinha(so[0], so)).toEqual({ subir: false, descer: false, cancelar: true })
  })

  it('concluída e cancelada não têm botão', () => {
    expect(acoesDaLinha(task('f', 'concluida'), abertas)).toEqual({ subir: false, descer: false, cancelar: false })
    expect(acoesDaLinha(task('g', 'cancelada'), abertas)).toEqual({ subir: false, descer: false, cancelar: false })
  })
})

describe('filaParada (S3)', () => {
  const agora = 10_000_000
  const parado = (ms: number) => ({ estado: 'done' as const, desde: agora - ms })

  it('pendente, nada em andamento e o orquestrador parado há mais de 2 minutos', () => {
    const abertas = [task('b', 'pendente'), task('p', 'a-confirmar')]
    expect(filaParada(abertas, parado(PARADA_DA_FILA_MS + 1), agora)).toBe(true)
    expect(filaParada(abertas, parado(PARADA_DA_FILA_MS), agora)).toBe(false)
  })

  it('não com task em andamento, sem pendente, com o orquestrador trabalhando ou sem orquestrador', () => {
    expect(filaParada([task('a', 'em-andamento'), task('b', 'pendente')], parado(600_000), agora)).toBe(false)
    expect(filaParada([task('p', 'a-confirmar')], parado(600_000), agora)).toBe(false)
    expect(filaParada([task('b', 'pendente')], { estado: 'working', desde: agora - 600_000 }, agora)).toBe(false)
    expect(filaParada([task('b', 'pendente')], { estado: 'waiting', desde: agora - 600_000 }, agora)).toBe(false)
    expect(filaParada([task('b', 'pendente')], null, agora)).toBe(false)
  })
})

describe('retrato sem os campos da fila (formato antigo)', () => {
  it('situacaoDe e filaDaTask valem como antes da fila: confirmada em andamento, ordem da criação', () => {
    expect(situacaoDe({ estado: 'confirmada' })).toBe('em-andamento')
    expect(situacaoDe({ estado: 'proposta' })).toBe('a-confirmar')
    expect(situacaoDe({ estado: 'cancelada' })).toBe('cancelada')
    expect(situacaoDe({ estado: 'confirmada', situacao: 'pendente' })).toBe('pendente')
    expect(filaDaTask({ criadaEm: '2026-11-20T10:00:00.000Z' })).toEqual({ ...FILA, ordem: Date.parse('2026-11-20T10:00:00.000Z') })
    const antigas = [
      { ...task('b', 'em-andamento'), situacao: undefined, fila: undefined, criadaEm: '2026-11-21T10:00:00.000Z' },
      { ...task('a', 'em-andamento'), situacao: undefined, fila: undefined, criadaEm: '2026-11-20T10:00:00.000Z' }
    ]
    expect(filaDaConversa(antigas, 'r1', 'C-aaaaaa').abertas.map((t) => t.id)).toEqual(['a', 'b'])
    expect(acoesDaLinha(antigas[0], antigas)).toEqual({ subir: false, descer: false, cancelar: false })
  })
})

describe('taskEscolhida', () => {
  it('a escolhida; senão a primeira em andamento; senão a primeira aberta; senão a mais recente das recolhidas', () => {
    const abertas = [task('p', 'a-confirmar'), task('a', 'em-andamento'), task('b', 'pendente')]
    const recolhidas = [task('nova', 'concluida'), task('velha', 'concluida')]
    expect(taskEscolhida(abertas, recolhidas, 'r1/velha')?.id).toBe('velha')
    expect(taskEscolhida(abertas, recolhidas, 'r1/sumiu')?.id).toBe('a')
    expect(taskEscolhida([abertas[0], abertas[2]], recolhidas, null)?.id).toBe('p')
    expect(taskEscolhida([], recolhidas, null)?.id).toBe('nova')
    expect(taskEscolhida([], [], null)).toBeUndefined()
  })
})
