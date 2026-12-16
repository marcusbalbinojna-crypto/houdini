import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiar } from './adiar'

describe('adiar (P5 do mapa dos travamentos)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('várias chamadas seguidas viram uma, 500 ms depois da última', () => {
    let gravacoes = 0
    const guardar = adiar(() => (gravacoes += 1), 500)
    for (let i = 0; i < 30; i += 1) {
      guardar.chamar()
      vi.advanceTimersByTime(30)
    }
    expect(gravacoes).toBe(0)
    vi.advanceTimersByTime(470)
    expect(gravacoes).toBe(1)
    vi.advanceTimersByTime(5_000)
    expect(gravacoes).toBe(1)
  })

  it('agora grava na hora e descarta a pendente (o close da janela)', () => {
    let gravacoes = 0
    const guardar = adiar(() => (gravacoes += 1), 500)
    guardar.chamar()
    guardar.agora()
    expect(gravacoes).toBe(1)
    vi.advanceTimersByTime(1_000)
    expect(gravacoes).toBe(1)
    // Sem nada pendente, também grava.
    guardar.agora()
    expect(gravacoes).toBe(2)
  })

  it('cancelar descarta a pendente sem gravar', () => {
    let gravacoes = 0
    const guardar = adiar(() => (gravacoes += 1), 500)
    guardar.chamar()
    guardar.cancelar()
    vi.advanceTimersByTime(1_000)
    expect(gravacoes).toBe(0)
  })
})
