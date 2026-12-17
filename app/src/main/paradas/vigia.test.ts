import { describe, expect, it } from 'vitest'
import type { EmCurso } from './marcador'
import { type LinhaDaParada, NENHUMA, criarVigia } from './vigia'

/** Relógio, batida, marca e CPU falsos: cada passo do teste é um passo do vigia. */
function montar(opcoes: { cpu?: boolean } = {}) {
  const s = { agora: 100_000, batida: 100_000, emCurso: { nome: '', desde: 0 } as EmCurso, cpu: 0 }
  const linhas: LinhaDaParada[] = []
  const vigia = criarVigia({
    ler: () => ({ batida: s.batida, emCurso: s.emCurso }),
    agora: () => s.agora,
    ...(opcoes.cpu === false ? {} : { cpuMs: () => s.cpu }),
    extra: () => ({ memoriaLivreMB: 23_000 }),
    gravar: (l) => linhas.push(l),
    limiarMs: 2_000,
    avisoMs: 10_000
  })
  /** O vigia passa `ms` adiante; o main bate junto se estiver vivo. */
  const andar = (ms: number, mainVivo: boolean) => {
    s.agora += ms
    if (mainVivo) s.batida = s.agora
    vigia.passo()
  }
  return { s, linhas, vigia, andar }
}

describe('vigia do main', () => {
  it('main vivo: nenhuma linha', () => {
    const { linhas, andar } = montar()
    for (let i = 0; i < 100; i += 1) andar(250, true)
    expect(linhas).toEqual([])
  })

  it('parada curta, abaixo do limiar: nenhuma linha', () => {
    const { linhas, andar } = montar()
    andar(250, true)
    for (let i = 0; i < 7; i += 1) andar(250, false)
    andar(250, true)
    expect(linhas).toEqual([])
  })

  it('parada longa grava a operação em curso, a duração e a CPU do processo', () => {
    const { s, linhas, vigia, andar } = montar()
    andar(250, true)
    const inicio = s.batida
    // O main entra num git síncrono 50 ms depois da última batida e fica nele 36 s, com a CPU quase parada.
    s.emCurso = { nome: 'git worktree add em C:/Bx11', desde: inicio + 50 }
    for (let i = 0; i < 144; i += 1) {
      s.cpu += 5
      andar(250, false)
    }
    expect(vigia.emParada()).toBe(true)
    s.emCurso = { nome: '', desde: 0 }
    andar(250, true)
    const fim = linhas.find((l) => l.tipo === 'parada') as LinhaDaParada
    expect(fim.ms).toBe(36_250)
    expect(fim.operacoes).toEqual([{ nome: 'git worktree add em C:/Bx11', marcadaAntesMs: -50 }])
    expect(fim.cpuPct).toBeLessThan(5)
    expect(fim.maiorPausaDoVigiaMs).toBe(250)
    expect(fim.memoriaLivreMB).toBe(23_000)
    expect(fim.inicio).toBe(new Date(inicio).toISOString())
    expect(vigia.emParada()).toBe(false)
  })

  it('parada longa deixa uma linha "em curso" antes de acabar (sobra rastro se o app for reiniciado no meio)', () => {
    const { s, linhas, andar } = montar()
    andar(250, true)
    s.emCurso = { nome: 'uso: gravar uso.json', desde: s.batida }
    for (let i = 0; i < 44; i += 1) andar(250, false)
    expect(linhas.map((l) => l.tipo)).toEqual(['parada-em-curso'])
    expect(linhas[0].operacoes[0].nome).toBe('uso: gravar uso.json')
    expect(linhas[0].ms).toBeGreaterThanOrEqual(10_000)
  })

  it('parada fora do código marcado: diz que nenhuma operação estava marcada', () => {
    const { linhas, andar } = montar()
    andar(250, true)
    for (let i = 0; i < 20; i += 1) andar(250, false)
    andar(250, true)
    expect(linhas.at(-1)?.operacoes).toEqual([{ nome: NENHUMA, marcadaAntesMs: 0 }])
  })

  it('anota cada operação vista durante a parada, na ordem', () => {
    const { s, linhas, andar } = montar()
    andar(250, true)
    const inicio = s.batida
    const nomes = ['git rev-parse em C:/p', 'git worktree em C:/p', 'git worktree em C:/p', 'catálogo: gravar sessoes.json']
    for (const nome of nomes) {
      s.emCurso = { nome, desde: inicio }
      for (let i = 0; i < 10; i += 1) andar(250, false)
    }
    andar(250, true)
    expect(linhas.at(-1)?.operacoes.map((o) => o.nome)).toEqual(['git rev-parse em C:/p', 'git worktree em C:/p', 'catálogo: gravar sessoes.json'])
  })

  it('CPU cheia: o main estava calculando', () => {
    const { s, linhas, andar } = montar()
    andar(250, true)
    for (let i = 0; i < 20; i += 1) {
      s.cpu += 250
      andar(250, false)
    }
    andar(250, true)
    expect(linhas.at(-1)?.cpuPct).toBeGreaterThan(90)
  })

  it('a própria thread parada junto: foi a máquina inteira (memória paginando, suspensão)', () => {
    const { linhas, andar } = montar()
    andar(250, true)
    andar(40_000, false)
    andar(250, true)
    const l = linhas.at(-1) as LinhaDaParada
    expect(l.tipo).toBe('parada')
    expect(l.maiorPausaDoVigiaMs).toBe(40_000)
  })

  it('sem leitura de CPU, a linha sai com cpuPct nulo', () => {
    const { linhas, andar } = montar({ cpu: false })
    andar(250, true)
    for (let i = 0; i < 12; i += 1) andar(250, false)
    andar(250, true)
    expect(linhas.at(-1)?.cpuPct).toBeNull()
  })

  it('antes da primeira batida do main, não vigia', () => {
    const { s, linhas, andar } = montar()
    s.batida = 0
    for (let i = 0; i < 100; i += 1) andar(250, false)
    expect(linhas).toEqual([])
  })
})
