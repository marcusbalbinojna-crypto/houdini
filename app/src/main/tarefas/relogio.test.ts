import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type DadosDaProgramada, type Disparo, MOTIVOS_DA_PERDA, type Programada } from '@shared/tarefas'
import { type Armazem, RECUSA_A_RECONFIRMAR, criarArmazem } from './armazem'
import { type AvisoDaTarefa, type MonitorDeEnergia, type Temporizador, criarRelogio } from './relogio'

const local = (a: number, mes: number, dia: number, h = 0, m = 0, s = 0): number => new Date(a, mes - 1, dia, h, m, s).getTime()

let pasta: string
let relogio: number
let armazem: Armazem

/** Relógio falso: um temporizador só (o do minuto) e o avanço do tempo. */
function temporizadorFalso() {
  let pendente: { fn: () => void; em: number } | null = null
  const t: Temporizador = {
    setTimeout: (fn, ms) => {
      pendente = { fn, em: relogio + ms }
      return pendente
    },
    clearTimeout: (alca) => {
      if (alca === pendente) pendente = null
    }
  }
  /** Avança até `ate`, rodando cada volta do minuto que cair no caminho. */
  const avancar = (ate: number): void => {
    while (pendente && pendente.em <= ate) {
      const p = pendente
      pendente = null
      relogio = p.em
      p.fn()
    }
    relogio = ate
  }
  return { t, avancar }
}

function monitorFalso() {
  const ouvintes = new Map<string, () => void>()
  let estado = 'active'
  const pm: MonitorDeEnergia = {
    on: (evento, ouvinte) => ouvintes.set(evento, ouvinte),
    getSystemIdleState: () => estado
  }
  // Como o Windows: bloquear e desbloquear também mudam o que a consulta devolve.
  const emitir = (evento: string) => {
    if (evento === 'lock-screen') estado = 'locked'
    if (evento === 'unlock-screen') estado = 'active'
    ouvintes.get(evento)?.()
  }
  return { pm, emitir, travar: (v: string) => (estado = v) }
}

const dados = (extra: Partial<DadosDaProgramada> = {}): DadosDaProgramada => ({
  nome: 'Downloads novos',
  pedido: 'Liste',
  projetoId: 'P-x',
  horario: '0 8 * * *',
  gasto: 'padrao',
  ativa: true,
  computerUse: false,
  apps: [],
  atalhosDeSistema: false,
  tempoMaximoMin: 30,
  ...extra
})

function montar(opcoes: { iniciadoEm?: number; ligadoEm?: number; emCurso?: (id: string) => boolean } = {}) {
  const avisos: AvisoDaTarefa[] = []
  const disparados: { p: Programada; d: Disparo }[] = []
  const { t, avancar } = temporizadorFalso()
  const m = monitorFalso()
  const r = criarRelogio({
    armazem,
    agora: () => relogio,
    iniciadoEm: opcoes.iniciadoEm ?? relogio,
    ligadoEm: opcoes.ligadoEm ?? 0,
    powerMonitor: m.pm,
    temporizador: t,
    emCurso: opcoes.emCurso ?? (() => false),
    disparar: (p, d) => disparados.push({ p, d }),
    notificar: (a) => avisos.push(a)
  })
  return { r, avisos, disparados, avancar, m }
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'orq-relogio-'))
  relogio = local(2026, 12, 8, 7, 0)
  armazem = criarArmazem({ arquivo: join(pasta, 'tarefas.json'), agora: () => relogio })
})
afterEach(() => rmSync(pasta, { recursive: true, force: true }))

describe('relógio das Tarefas (T6, T8, T12)', () => {
  it('confere a cada virada de minuto e dispara no horário', () => {
    relogio = local(2026, 12, 8, 7, 58, 30)
    const p = armazem.criar(dados())
    const { r, disparados, avancar } = montar()
    r.iniciar()
    expect(disparados).toEqual([])
    avancar(local(2026, 12, 8, 7, 59, 59))
    expect(disparados).toEqual([])
    avancar(local(2026, 12, 8, 8, 0, 30))
    expect(disparados).toHaveLength(1)
    expect(disparados[0].d).toMatchObject({ estado: 'rodando', atrasoMin: 0, previstoPara: new Date(local(2026, 12, 8, 8, 0)).toISOString() })
    expect(armazem.obter(p.id)?.disparos[0].id).toBe(disparados[0].d.id)
    // O mesmo horário não dispara de novo.
    avancar(local(2026, 12, 8, 8, 5))
    expect(disparados).toHaveLength(1)
    r.parar()
  })

  it('Tarefa pausada não dispara', () => {
    relogio = local(2026, 12, 8, 7, 59)
    const p = armazem.criar(dados())
    armazem.pausar(p.id, false)
    const { r, disparados, avancar } = montar()
    r.iniciar()
    avancar(local(2026, 12, 8, 8, 1))
    expect(disparados).toEqual([])
  })

  it('suspenso às 7h55, de volta no dia seguinte às 9h: um pulado e o aviso "pulada (o computador estava suspenso)"', () => {
    relogio = local(2026, 12, 8, 7, 50)
    const p = armazem.criar(dados({ horario: '0 8 * * *' }))
    const { r, avisos, disparados, avancar, m } = montar()
    r.iniciar()
    avancar(local(2026, 12, 8, 7, 55))
    m.emitir('suspend')
    // Suspenso: nenhum minuto roda. Volta no dia seguinte às 9h.
    relogio = local(2026, 12, 9, 9, 0)
    m.emitir('resume')
    const disparos = armazem.obter(p.id)?.disparos ?? []
    const pulado = disparos.find((d) => d.estado === 'pulado')
    expect(pulado).toMatchObject({ estado: 'pulado', motivo: MOTIVOS_DA_PERDA.suspenso, previstoPara: new Date(local(2026, 12, 8, 8, 0)).toISOString() })
    expect(avisos).toContainEqual({ titulo: 'Downloads novos', corpo: 'pulada (o computador estava suspenso)', programada: p.id, disparo: pulado?.id })
    // O de hoje (8h) também passou, com 1 h de atraso pela suspensão.
    expect(disparados).toHaveLength(1)
    expect(disparados[0].d).toMatchObject({ atrasoMin: 60, motivo: MOTIVOS_DA_PERDA.suspenso })
  })

  it('Houdini aberto só no dia seguinte: "pulada (o Houdini estava fechado)"; dois dias: um aviso "pulada 2 vezes"', () => {
    relogio = local(2026, 12, 7, 9, 0)
    const p = armazem.criar(dados({ horario: '0 8 * * *' }))
    relogio = local(2026, 12, 10, 7, 0)
    const { r, avisos } = montar({ iniciadoEm: relogio, ligadoEm: local(2026, 12, 7, 6, 0) })
    r.iniciar()
    const pulados = (armazem.obter(p.id)?.disparos ?? []).filter((d) => d.estado === 'pulado')
    expect(pulados).toHaveLength(2)
    expect(avisos).toEqual([{ titulo: 'Downloads novos', corpo: 'pulada 2 vezes (o Houdini estava fechado)', programada: p.id, disparo: pulados[0].id }])
    // O clique vai para o mais recente, que fica no topo da lista.
    expect(new Date(pulados[0].previstoPara).getDate()).toBe(9)
  })

  it('tela bloqueada até a meia-noite numa Tarefa com computer use: "pulada (a tela estava bloqueada)"', () => {
    relogio = local(2026, 12, 8, 7, 0)
    const p = armazem.criar(dados({ horario: '0 8 * * *', computerUse: true }))
    const { r, avisos, disparados, avancar, m } = montar({ iniciadoEm: local(2026, 12, 8, 6, 0) })
    r.iniciar()
    m.emitir('lock-screen')
    avancar(local(2026, 12, 8, 23, 59))
    expect(disparados).toEqual([])
    avancar(local(2026, 12, 9, 0, 1))
    expect(avisos).toContainEqual({ titulo: 'Downloads novos', corpo: 'pulada (a tela estava bloqueada)', programada: p.id, disparo: expect.any(String) })
    // Desbloqueada antes das 8h do dia seguinte: nada atrasado, o de hoje vem na hora.
    m.emitir('unlock-screen')
    avancar(local(2026, 12, 9, 8, 0, 30))
    expect(disparados).toHaveLength(1)
    expect(disparados[0].d.atrasoMin).toBe(0)
  })

  it('desbloquear confere na hora', () => {
    relogio = local(2026, 12, 8, 7, 0)
    armazem.criar(dados({ horario: '0 8 * * *', computerUse: true }))
    const { r, disparados, m } = montar()
    m.travar('locked')
    r.iniciar()
    relogio = local(2026, 12, 8, 8, 10)
    r.conferir()
    expect(disparados).toEqual([])
    m.emitir('unlock-screen')
    expect(disparados).toHaveLength(1)
    expect(disparados[0].d).toMatchObject({ atrasoMin: 10, motivo: MOTIVOS_DA_PERDA.bloqueada })
  })

  it('execução em curso: o horário seguinte espera e roda quando ela termina (AT-T15)', () => {
    relogio = local(2026, 12, 8, 8, 59)
    const p = armazem.criar(dados({ horario: '* * * * *' }))
    const rodando = new Set<string>()
    const { r, disparados, avancar } = montar({ emCurso: (id) => rodando.has(id) })
    r.iniciar()
    avancar(local(2026, 12, 8, 9, 0, 30))
    expect(disparados).toHaveLength(1)
    rodando.add(p.id)
    r.inicioDaExecucao(p.id)
    avancar(local(2026, 12, 8, 9, 3, 30))
    expect(disparados).toHaveLength(1)
    rodando.delete(p.id)
    r.fimDaExecucao(p.id)
    expect(disparados).toHaveLength(2)
    expect(disparados[1].d.atrasoMin).toBe(0)
  })

  it('"Rodar agora" dispara na hora sem mexer no conferidoAte, também pausada; recusa com outra em curso', () => {
    relogio = local(2026, 12, 8, 7, 0)
    const p = armazem.criar(dados())
    armazem.pausar(p.id, false)
    const antes = armazem.obter(p.id)?.conferidoAte
    const rodando = new Set<string>()
    const { r, disparados } = montar({ emCurso: (id) => rodando.has(id) })
    const d = r.rodarAgora(p.id)
    expect(d).toMatchObject({ estado: 'rodando', motivo: 'rodar agora', previstoPara: new Date(relogio).toISOString() })
    expect(disparados).toHaveLength(1)
    expect(armazem.obter(p.id)?.conferidoAte).toBe(antes)
    rodando.add(p.id)
    expect(() => r.rodarAgora(p.id)).toThrow('já está rodando')
  })

  it('com o tarefas.json estragado, o relógio espera o Marcus ver o aviso', () => {
    const arquivo = join(pasta, 'outro.json')
    writeFileSync(arquivo, 'nada', 'utf8')
    armazem = criarArmazem({ arquivo, agora: () => relogio })
    relogio = local(2026, 12, 8, 7, 59)
    armazem.criar(dados())
    const { r, disparados, avancar } = montar()
    r.iniciar()
    avancar(local(2026, 12, 8, 8, 0, 30))
    expect(disparados).toEqual([])
    armazem.verEstragado()
    r.conferir()
    expect(disparados).toHaveLength(1)
  })

  it('R6: a consulta a cada conferência vê a tela bloqueada sem o evento; a Tarefa com computer use espera e roda atrasada ao desbloquear', () => {
    relogio = local(2026, 12, 8, 7, 0)
    const com = armazem.criar(dados({ horario: '0 8 * * *', computerUse: true }))
    const sem = armazem.criar(dados({ nome: 'Sem computer use', horario: '0 8 * * *' }))
    const { r, disparados, avancar, m } = montar({ iniciadoEm: local(2026, 12, 8, 6, 0) })
    r.iniciar()
    expect(r.bloqueada()).toBe(false)
    // Bloqueou sem o evento chegar (só a consulta vê).
    m.travar('locked')
    avancar(local(2026, 12, 8, 8, 0, 30))
    expect(r.bloqueada()).toBe(true)
    expect(disparados.map((x) => x.p.id)).toEqual([sem.id])
    expect(r.intervalos().some((i) => i.tipo === 'bloqueada' && i.ate === null)).toBe(true)
    avancar(local(2026, 12, 8, 8, 19, 59))
    expect(disparados).toHaveLength(1)
    // A consulta volta a dizer "ativa": a próxima conferência roda a de computer use, atrasada pela tela bloqueada.
    m.travar('active')
    avancar(local(2026, 12, 8, 8, 20, 30))
    expect(disparados.map((x) => x.p.id)).toEqual([sem.id, com.id])
    expect(disparados[1].d).toMatchObject({ atrasoMin: 20, motivo: MOTIVOS_DA_PERDA.bloqueada })
  })

  it('A2: a Tarefa a reconfirmar não dispara pelo relógio, nem com "ativa": true no arquivo', () => {
    relogio = local(2026, 12, 8, 7, 59)
    const p = armazem.criar(dados())
    writeFileSync(join(pasta, 'tarefas.json'), JSON.stringify({ v: 1, programadas: [{ ...p, ativa: true, aReconfirmar: { desde: p.criadaEm, motivo: 'qualquer coisa' } }] }), 'utf8')
    const lido = criarArmazem({ arquivo: join(pasta, 'tarefas.json'), agora: () => relogio })
    expect(lido.obter(p.id)?.ativa).toBe(false)
    // Mesmo que a lista chegasse ativa por outro caminho, o relógio pula a que espera reconfirmação.
    armazem = { ...lido, lista: () => lido.lista().map((x) => ({ ...x, ativa: true })) }
    const { r, disparados, avancar } = montar()
    r.iniciar()
    avancar(local(2026, 12, 8, 8, 1))
    expect(disparados).toEqual([])
    r.parar()
  })

  it('"Rodar agora" recusa a Tarefa que mudou fora do Houdini e espera reconfirmação (Decisão 151)', () => {
    relogio = local(2026, 12, 8, 7, 0)
    const p = armazem.criar(dados())
    writeFileSync(join(pasta, 'tarefas.json'), JSON.stringify({ v: 1, programadas: [{ ...p, ativa: false, aReconfirmar: { desde: p.criadaEm, motivo: 'mudou fora do Houdini' } }] }), 'utf8')
    armazem = criarArmazem({ arquivo: join(pasta, 'tarefas.json'), agora: () => relogio })
    const { r, disparados } = montar()
    expect(() => r.rodarAgora(p.id)).toThrow(RECUSA_A_RECONFIRMAR)
    expect(disparados).toEqual([])
  })
})
