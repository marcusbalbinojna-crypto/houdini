import { describe, expect, it } from 'vitest'
import { BYTES_DO_NOME, criarMarcador, lerDoBuffer } from './marcador'

describe('marcador do main', () => {
  it('a thread lê a operação em curso e desde quando ela está marcada', () => {
    let t = 1_000
    const m = criarMarcador({ agora: () => t })
    let lido = lerDoBuffer(m.buffer)
    expect(lido.emCurso.nome).toBe('')
    m.emCurso('git worktree em C:/x', () => {
      t = 1_500
      lido = lerDoBuffer(m.buffer)
    })
    expect(lido.emCurso).toEqual({ nome: 'git worktree em C:/x', desde: 1_000 })
    expect(lerDoBuffer(m.buffer).emCurso.nome).toBe('')
  })

  it('marca aninhada devolve a de fora, com o horário dela, ao sair', () => {
    let t = 10
    const m = criarMarcador({ agora: () => t })
    m.emCurso('ciclo: recalcular', () => {
      t = 20
      m.emCurso('lerProjeto Bx11', () => {
        expect(lerDoBuffer(m.buffer).emCurso).toEqual({ nome: 'lerProjeto Bx11', desde: 20 })
      })
      expect(lerDoBuffer(m.buffer).emCurso).toEqual({ nome: 'ciclo: recalcular', desde: 10 })
    })
  })

  it('devolve a marca anterior também quando a operação lança', () => {
    const m = criarMarcador()
    expect(() =>
      m.emCurso('catálogo: gravar', () => {
        throw new Error('disco cheio')
      })
    ).toThrow('disco cheio')
    expect(lerDoBuffer(m.buffer).emCurso.nome).toBe('')
  })

  it('a batida chega à thread', () => {
    let t = 0
    const m = criarMarcador({ agora: () => t })
    expect(lerDoBuffer(m.buffer).batida).toBe(0)
    t = 1_765_000_000_000
    m.bater()
    expect(lerDoBuffer(m.buffer).batida).toBe(1_765_000_000_000)
  })

  it('nome comprido é cortado sem quebrar caractere', () => {
    const m = criarMarcador()
    const nome = `lerProjeto ${'ação'.repeat(200)}`
    m.emCurso(nome, () => {
      const lido = lerDoBuffer(m.buffer).emCurso.nome
      expect(new TextEncoder().encode(lido).length).toBeLessThanOrEqual(BYTES_DO_NOME)
      expect(nome.startsWith(lido)).toBe(true)
      expect(lido).not.toContain('\uFFFD')
    })
  })

  it('guarda as operações lentas (parte síncrona) e zera ao tomar', () => {
    const m = criarMarcador({ limiteDeLentaMs: 0 })
    m.emCurso('where codex', () => undefined)
    const lentas = m.tomarLentas()
    expect(lentas.map((l) => l.nome)).toEqual(['where codex'])
    expect(m.tomarLentas()).toEqual([])
    const r = criarMarcador({ limiteDeLentaMs: 60_000 })
    r.emCurso('rápida', () => undefined)
    expect(r.tomarLentas()).toEqual([])
  })

  it('com função assíncrona, a marca vale só até o primeiro await', async () => {
    const m = criarMarcador()
    const promessa = m.emCurso('ipc: conversa.nova', async () => {
      expect(lerDoBuffer(m.buffer).emCurso.nome).toBe('ipc: conversa.nova')
      await Promise.resolve()
      return lerDoBuffer(m.buffer).emCurso.nome
    })
    expect(lerDoBuffer(m.buffer).emCurso.nome).toBe('')
    await expect(promessa).resolves.toBe('')
  })
})
