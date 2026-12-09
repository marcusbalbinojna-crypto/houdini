import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DadosDaProgramada, Disparo } from '@shared/tarefas'
import { RecusaDaTarefa, criarArmazem } from './armazem'

let pasta: string
let arquivo: string
let relogio: number

const dados = (extra: Partial<DadosDaProgramada> = {}): DadosDaProgramada => ({
  nome: 'Downloads novos',
  pedido: 'Liste os arquivos novos em Downloads',
  projetoId: 'P-x',
  horario: '30 8 * * *',
  gasto: 'padrao',
  ativa: true,
  computerUse: false,
  apps: [],
  atalhosDeSistema: false,
  tempoMaximoMin: 30,
  ...extra
})

const disparo = (n: number): Disparo => ({ id: `E-${String(n).padStart(8, '0')}`, previstoPara: new Date(n * 60_000).toISOString(), inicio: null, fim: null, estado: 'pulado', atrasoMin: 0, motivo: 'o Houdini estava fechado', resumo: null, sessao: null })

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'orq-tarefas-'))
  arquivo = join(pasta, 'tarefas.json')
  relogio = Date.parse('2026-12-09T11:00:00Z')
})
afterEach(() => rmSync(pasta, { recursive: true, force: true }))

const novo = () => criarArmazem({ arquivo, agora: () => relogio })

describe('armazém das Tarefas (T5)', () => {
  it('cria, edita, pausa, retoma e apaga, gravando em tarefas.json (v: 1)', () => {
    const a = novo()
    const p = a.criar(dados())
    expect(p.id).toMatch(/^P-[0-9a-f]{6}$/)
    expect(p.conferidoAte).toBe(p.criadaEm)
    expect(p.origem).toBe('marcus')
    expect(JSON.parse(readFileSync(arquivo, 'utf8'))).toEqual({ v: 1, programadas: [p] })

    relogio += 60_000
    const editada = a.editar(p.id, dados({ nome: 'Downloads de hoje' }))
    expect(editada.nome).toBe('Downloads de hoje')
    expect(editada.conferidoAte).toBe(p.conferidoAte)
    // Horário novo recomeça a conta de agora (nada retroativo com o cron novo).
    expect(a.editar(p.id, dados({ horario: '0 9 * * *' })).conferidoAte).toBe(new Date(relogio).toISOString())

    relogio += 60_000
    expect(a.pausar(p.id, false).ativa).toBe(false)
    relogio += 3_600_000
    const retomada = a.pausar(p.id, true)
    expect(retomada.ativa).toBe(true)
    // Retomar não despeja os horários da pausa.
    expect(retomada.conferidoAte).toBe(new Date(relogio).toISOString())

    a.apagar(p.id)
    expect(a.lista()).toEqual([])
    expect(() => a.apagar(p.id)).toThrow(RecusaDaTarefa)
    expect(JSON.parse(readFileSync(arquivo, 'utf8')).programadas).toEqual([])
  })

  it('volta igual numa abertura nova, e grava sem deixar o temporário', () => {
    const a = novo()
    const p = a.criar(dados())
    a.acrescentarDisparo(p.id, disparo(1))
    expect(novo().lista()).toEqual(a.lista())
    expect(readdirSync(pasta)).toEqual(['tarefas.json'])
  })

  it('guarda só os 50 disparos mais recentes', () => {
    const a = novo()
    const p = a.criar(dados())
    for (let n = 1; n <= 55; n += 1) a.acrescentarDisparo(p.id, disparo(n))
    const lista = a.obter(p.id)?.disparos ?? []
    expect(lista).toHaveLength(50)
    expect(lista[0].id).toBe(disparo(55).id)
    expect(lista[49].id).toBe(disparo(6).id)
  })

  it('muda um disparo pelo id; Tarefa ou disparo sumidos devolvem nulo', () => {
    const a = novo()
    const p = a.criar(dados())
    a.acrescentarDisparo(p.id, { ...disparo(1), estado: 'rodando' })
    expect(a.mudarDisparo(p.id, disparo(1).id, { estado: 'feito', resumo: 'ok' })).toMatchObject({ estado: 'feito', resumo: 'ok' })
    expect(a.obter(p.id)?.disparos[0]).toMatchObject({ estado: 'feito', resumo: 'ok' })
    expect(a.mudarDisparo(p.id, 'E-ffffffff', { estado: 'feito' })).toBeNull()
    expect(a.mudarDisparo('P-000000', disparo(1).id, { estado: 'feito' })).toBeNull()
  })

  it('arquivo estragado não derruba: guardado à parte, lista vazia e aviso até o Marcus ver (AT-T17 / erros)', () => {
    writeFileSync(arquivo, '{ isto não é json', 'utf8')
    const a = novo()
    expect(a.lista()).toEqual([])
    const e = a.estragado()
    expect(e?.copia).toMatch(/tarefas\.json\.estragado-/)
    expect(readFileSync(e?.copia as string, 'utf8')).toBe('{ isto não é json')
    expect(existsSync(arquivo)).toBe(false)
    a.verEstragado()
    expect(a.estragado()).toBeNull()
    // A próxima abertura não repete o aviso.
    expect(novo().estragado()).toBeNull()
  })

  it('formato desconhecido também conta como estragado; programada ilegível fica de fora sem derrubar as outras', () => {
    writeFileSync(arquivo, JSON.stringify({ v: 2, programadas: [] }), 'utf8')
    expect(novo().estragado()).not.toBeNull()
    const boa = { id: 'P-abcdef', nome: 'Boa', pedido: 'x', projetoId: 'P-x', horario: '0 8 * * *', criadaEm: '2026-12-01T00:00:00.000Z', ativa: true }
    writeFileSync(arquivo, JSON.stringify({ v: 1, programadas: [boa, { id: 'ruim' }] }), 'utf8')
    const a = novo()
    expect(a.estragado()).toBeNull()
    expect(a.lista().map((p) => p.id)).toEqual(['P-abcdef'])
    expect(a.lista()[0]).toMatchObject({ gasto: 'padrao', tempoMaximoMin: 30, conferidoAte: boa.criadaEm, disparos: [] })
  })
})
