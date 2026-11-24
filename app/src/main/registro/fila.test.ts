import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  concluirTask,
  criarTask,
  iniciarTask,
  lerEventos,
  lerTask,
  pastaTask,
  proporTask,
  proximaDaFila,
  situacaoNaFila,
  tasksDaConversa
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { Projeto, Sessao } from '@shared/protocolo'
import { avisoDeDecisao, avisoDeFila, criarDecisoes } from './decisoes'
import { MOTIVO_DO_PAINEL, RESPOSTA_DO_CANCELAMENTO, criarFila } from './fila'

const CONVERSA = 'C-f11a01'
const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

type T = { id: string; fila: { ordem: number; iniciadaEm: string | null } }

/** A em andamento; B e C pendentes nessa ordem, como nos AT-F06 e AT-F07. */
function montar(estadoDoOrquestrador: Sessao['estado'] | null = 'done') {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-fila-'))
  pastas.push(caminho)
  const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
  // Task comum exige ao menos um critério no `task criar`.
  const criar = (titulo: string, extra: Record<string, unknown> = {}) =>
    criarTask(caminho, { titulo, pedido: titulo, conversa: CONVERSA, trecho: `faz ${titulo}`, criterios: [`${titulo} pronta`], ...extra } as Parameters<
      typeof criarTask
    >[1]).task as T
  const a = criar('a')
  const b = criar('b', { modo: 'fila', motivo: 'mexe no que a mexe' })
  const c = criar('c', { modo: 'fila', motivo: 'depende de a' })
  const sessao = estadoDoOrquestrador ? ({ id: 'orq', origem: 'app', estado: estadoDoOrquestrador } as Sessao) : null
  const avisos: string[] = []
  const decisoes = criarDecisoes({
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    orquestrador: async () => sessao,
    avisar: async (s, texto) => {
      if (s.estado !== 'done') throw new Error('o orquestrador está trabalhando; o aviso sai quando ele parar')
      avisos.push(texto)
    }
  })
  const fila = criarFila({ projeto: (id) => (id === 'r1' ? projeto : undefined), decisoes })
  const ordem = () => (tasksDaConversa(caminho, CONVERSA) as T[]).map((t) => t.id)
  const eventos = (id: string) => lerEventos(pastaTask(caminho, id)) as Record<string, string>[]
  const pastaDasTasks = join(caminho, '.claude', 'orq', 'tasks')
  const marcas = () =>
    Object.fromEntries(
      readdirSync(pastaDasTasks).map((id) => {
        const arquivo = join(pastaDasTasks, id, 'task.json')
        return [id, `${createHash('sha256').update(readFileSync(arquivo)).digest('hex')}@${statSync(arquivo).mtimeMs}`]
      })
    )
  return { caminho, projeto, fila, decisoes, avisos, a: a.id, b: b.id, c: c.id, ordem, eventos, marcas, criar }
}

describe('fila.mover (M7, AT-F07, AT-F16)', () => {
  it('AT-F07: subir C passa C na frente de B, grava só C, com fila-movida de ator marcus; iniciar B sem motivo recusa citando C', () => {
    const m = montar()
    expect(m.ordem()).toEqual([m.a, m.b, m.c])
    const antes = m.marcas()
    expect(m.fila.mover('r1', m.c, 'subir')).toEqual({ ok: true, motivo: null })
    expect(m.ordem()).toEqual([m.a, m.c, m.b])
    const depois = m.marcas()
    expect(depois[m.a]).toBe(antes[m.a])
    expect(depois[m.b]).toBe(antes[m.b])
    expect(depois[m.c]).not.toBe(antes[m.c])
    const movida = m.eventos(m.c).at(-1)
    expect(movida).toMatchObject({ tipo: 'fila-movida', ator: 'marcus', motivo: MOTIVO_DO_PAINEL.mover, antesDe: m.b })
    expect(() => iniciarTask(m.caminho, m.b)).toThrow(new RegExp(`a primeira da fila da conversa ${CONVERSA} é ${m.c}`))
    // A conclui: a próxima é C.
    concluirTask(m.caminho, m.a)
    expect(proximaDaFila(m.caminho, CONVERSA)).toEqual({ id: m.c, titulo: 'c', podeComecar: true })
  })

  it('descer B leva B para depois de C; a ordem nova vale para o registro inteiro', () => {
    const m = montar()
    expect(m.fila.mover('r1', m.b, 'descer').ok).toBe(true)
    expect(m.ordem()).toEqual([m.a, m.c, m.b])
    expect(m.eventos(m.b).at(-1)).toMatchObject({ tipo: 'fila-movida', ator: 'marcus', depoisDe: m.c })
  })

  it('AT-F16: subir a primeira pendente e descer a última recusam sem gravar; mover a em andamento também', () => {
    const m = montar()
    const antes = m.marcas()
    expect(m.fila.mover('r1', m.b, 'subir')).toEqual({ ok: false, motivo: 'esta já é a primeira da fila' })
    expect(m.fila.mover('r1', m.c, 'descer')).toEqual({ ok: false, motivo: 'esta já é a última da fila' })
    expect(() => m.fila.mover('r1', m.a, 'descer')).toThrow(/em andamento; só uma pendente muda de lugar/)
    expect(m.marcas()).toEqual(antes)
    expect(m.eventos(m.b).some((e) => e.tipo === 'fila-movida')).toBe(false)
  })

  it('recalcula pela vizinha real, não pelo retrato: com B cancelada por outra ação, C já é a primeira', async () => {
    const m = montar()
    const outraAcao = criarFila({ projeto: () => m.projeto, decisoes: m.decisoes })
    await outraAcao.cancelar('r1', m.b)
    expect(m.fila.mover('r1', m.c, 'subir')).toEqual({ ok: false, motivo: 'esta já é a primeira da fila' })
  })

  it('projeto desconhecido é recusado', () => {
    const m = montar()
    expect(() => m.fila.mover('r9', m.c, 'subir')).toThrow(/projeto desconhecido/)
  })
})

describe('fila.cancelar (Decisão 68, Q3, AT-F06)', () => {
  it('AT-F06: cancelar B pendente grava cancelada e task-cancelada de ator marcus; B não começa e a próxima é C', async () => {
    const m = montar()
    expect(await m.fila.cancelar('r1', m.b)).toEqual({ cancelada: true, aviso: null })
    const b = lerTask(m.caminho, m.b)
    expect(b.estado).toBe('cancelada')
    expect(situacaoNaFila(b)).toBe('cancelada')
    expect(b.fila.cancelamento).toMatchObject({ por: 'marcus', motivo: MOTIVO_DO_PAINEL.cancelar })
    expect(m.eventos(m.b).at(-1)).toMatchObject({ tipo: 'task-cancelada', ator: 'marcus', motivo: MOTIVO_DO_PAINEL.cancelar, situacao: 'pendente' })
    expect(() => iniciarTask(m.caminho, m.b)).toThrow(/está cancelada; só uma pendente começa/)
    concluirTask(m.caminho, m.a)
    expect(proximaDaFila(m.caminho, CONVERSA)?.id).toBe(m.c)
  })

  it('a confirmar: cancela e responde o cartão com a linha fixa; o aviso de decisão sai com o orquestrador parado', async () => {
    const m = montar('done')
    const { task } = proporTask(m.caminho, { titulo: 'dividida', pedido: 'parte de a', conversa: CONVERSA }) as { task: { id: string } }
    const r = await m.fila.cancelar('r1', task.id)
    expect(r).toEqual({ cancelada: true, aviso: { gravada: true, aviso: 'entregue', motivo: null } })
    expect(lerTask(m.caminho, task.id).estado).toBe('cancelada')
    const decisao = JSON.parse(readFileSync(join(pastaTask(m.caminho, task.id), 'decisoes', 'D-001.json'), 'utf8'))
    expect(decisao.resposta).toBe(RESPOSTA_DO_CANCELAMENTO)
    expect(m.avisos).toEqual([avisoDeDecisao(task.id, 'D-001')])
  })

  it('a confirmar com o orquestrador trabalhando: cancelada e respondida; o aviso fica pendente', async () => {
    const m = montar('working')
    const { task } = proporTask(m.caminho, { titulo: 'dividida', pedido: 'parte de a', conversa: CONVERSA }) as { task: { id: string } }
    const r = await m.fila.cancelar('r1', task.id)
    expect(r.cancelada).toBe(true)
    expect(r.aviso).toMatchObject({ gravada: true, aviso: 'pendente' })
    expect(m.avisos).toEqual([])
  })

  it('Q3: em andamento é recusada sem gravar nada; concluída e cancelada também', async () => {
    const m = montar()
    const antes = m.marcas()
    await expect(m.fila.cancelar('r1', m.a)).rejects.toThrow('a task começou; peça o cancelamento ao orquestrador na conversa')
    expect(m.marcas()).toEqual(antes)
    await m.fila.cancelar('r1', m.b)
    await expect(m.fila.cancelar('r1', m.b)).rejects.toThrow(/já está cancelada/)
    concluirTask(m.caminho, m.a)
    await expect(m.fila.cancelar('r1', m.a)).rejects.toThrow(/já está concluída/)
    await expect(m.fila.cancelar('r1', 'nao-existe')).rejects.toThrow()
  })
})

describe('AT-F17 e "Seguir a fila" (Q2)', () => {
  it('mover e cancelar pendentes não digitam nada no orquestrador parado', async () => {
    const m = montar('done')
    m.fila.mover('r1', m.c, 'subir')
    await m.fila.cancelar('r1', m.b)
    expect(m.avisos).toEqual([])
  })

  it('seguir digita a linha fixa uma vez, só com a fila parada', async () => {
    const m = montar('done')
    await expect(m.fila.seguir('r1', CONVERSA)).rejects.toThrow('a conversa tem task em andamento; a fila não está parada')
    concluirTask(m.caminho, m.a)
    expect(await m.fila.seguir('r1', CONVERSA)).toEqual({ gravada: false, aviso: 'entregue', motivo: null })
    expect(m.avisos).toEqual([avisoDeFila(CONVERSA)])
    expect(avisoDeFila(CONVERSA)).toBe(`A fila da conversa ${CONVERSA} tem tasks pendentes e nenhuma em andamento. Rode orq.mjs fila --conversa ${CONVERSA} e inicie a primeira.`)
    // O seguir não começa nada: quem começa é o orquestrador.
    expect(situacaoNaFila(lerTask(m.caminho, m.b))).toBe('pendente')
  })

  it('seguir com o orquestrador trabalhando ou fechado não digita e diz por quê; sem pendente, recusa', async () => {
    const trabalhando = montar('working')
    concluirTask(trabalhando.caminho, trabalhando.a)
    expect(await trabalhando.fila.seguir('r1', CONVERSA)).toMatchObject({ aviso: 'nao-entregue', motivo: expect.stringContaining('trabalhando') })
    expect(trabalhando.avisos).toEqual([])
    const fechado = montar(null)
    concluirTask(fechado.caminho, fechado.a)
    expect(await fechado.fila.seguir('r1', CONVERSA)).toMatchObject({ aviso: 'nao-entregue', motivo: expect.stringContaining('não está aberta') })
    const vazia = montar('done')
    concluirTask(vazia.caminho, vazia.a)
    await vazia.fila.cancelar('r1', vazia.b)
    await vazia.fila.cancelar('r1', vazia.c)
    await expect(vazia.fila.seguir('r1', CONVERSA)).rejects.toThrow('a fila da conversa não tem task pendente')
  })
})
