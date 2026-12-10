import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DonoDoMouse } from '@shared/computer'
import { ESPERA_NA_FILA_MS, FOLGA_DA_VEZ_MS, criarVezDoMouse, ehEntradaReal } from './vezDoMouse'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const A = 'T-0000000a'
const B = 'T-0000000b'
const C = 'T-0000000c'

function montar() {
  const donos: (DonoDoMouse | null)[] = []
  const vez = criarVezDoMouse({ aoMudar: (d) => donos.push(d) })
  return { vez, donos }
}

describe('vez do mouse (C11, C12)', () => {
  it('livre concede; o mesmo terminal renova; FIFO na fila; soltar passa ao próximo', async () => {
    const m = montar()
    expect(await m.vez.pedir(A, 'Conversa A', { ferramenta: 'screen_click' })).toEqual({ vez: 'concedida' })
    expect(await m.vez.pedir(A, 'Conversa A', { ferramenta: 'real_type_text' })).toEqual({ vez: 'concedida' })
    const deB = m.vez.pedir(B, 'Worker B', { ferramenta: 'screen_click' })
    const deC = m.vez.pedir(C, 'Conversa C', { ferramenta: 'real_click' })
    expect(m.vez.naFila()).toEqual([B, C])
    m.vez.soltar(A)
    expect(await deB).toEqual({ vez: 'concedida' })
    expect(m.vez.dono()).toEqual({ sessao: B, quem: 'Worker B' })
    m.vez.soltar(B)
    expect(await deC).toEqual({ vez: 'concedida' })
    m.vez.soltar(C)
    expect(m.vez.dono()).toBeNull()
    // C12: o dono avisado a cada troca, e nulo no fim.
    expect(m.donos).toEqual([{ sessao: A, quem: 'Conversa A' }, { sessao: B, quem: 'Worker B' }, { sessao: C, quem: 'Conversa C' }, null])
  })

  it('2 min na fila: "ocupado" com quem tem a vez', async () => {
    const m = montar()
    await m.vez.pedir(A, 'Conversa A', { ferramenta: 'screen_click' })
    const deB = m.vez.pedir(B, 'Worker B', { ferramenta: 'screen_click' })
    // O dono renova a cada ação: a folga não acaba antes dos 2 min da fila.
    for (let t = 0; t < ESPERA_NA_FILA_MS - 4_000; t += 4_000) {
      vi.advanceTimersByTime(4_000)
      await m.vez.pedir(A, 'Conversa A', { ferramenta: 'screen_click' })
    }
    vi.advanceTimersByTime(4_000)
    expect(await deB).toEqual({ vez: 'ocupado', quem: 'Conversa A' })
    expect(m.vez.naFila()).toEqual([])
    expect(m.vez.dono()?.sessao).toBe(A)
  })

  it('folga de 5 s: sem novo pedido do dono a vez cai e passa ao próximo', async () => {
    const m = montar()
    await m.vez.pedir(A, 'Conversa A', { ferramenta: 'screen_click' })
    const deB = m.vez.pedir(B, 'Worker B', { ferramenta: 'screen_click' })
    vi.advanceTimersByTime(FOLGA_DA_VEZ_MS - 1)
    expect(m.vez.dono()?.sessao).toBe(A)
    vi.advanceTimersByTime(1)
    expect(await deB).toEqual({ vez: 'concedida' })
    vi.advanceTimersByTime(FOLGA_DA_VEZ_MS)
    expect(m.vez.dono()).toBeNull()
  })

  it('A3: a renovação segura a vez numa ação mais longa que a folga; a de quem não tem a vez responde na hora, fora da fila', async () => {
    const m = montar()
    await m.vez.pedir(A, 'Conversa A', { ferramenta: 'real_click' })
    const deB = m.vez.pedir(B, 'Worker B', { ferramenta: 'screen_click' })
    // Uma ação real de 12 s, com o servidor renovando a cada 2 s: a vez não passa a B no meio.
    for (let t = 0; t < 12_000; t += 2_000) {
      vi.advanceTimersByTime(2_000)
      expect(await m.vez.pedir(A, 'Conversa A', { ferramenta: 'real_click', renovar: true })).toEqual({ vez: 'concedida' })
    }
    expect(m.vez.dono()?.sessao).toBe(A)
    expect(m.vez.naFila()).toEqual([B])
    // A renovação de quem não tem a vez (perdeu no Parar, ou a vez já é de outro) não espera na fila.
    const deC = m.vez.pedir(C, 'Conversa C', { ferramenta: 'real_click', renovar: true })
    expect(await Promise.race([deC, Promise.resolve('na fila')])).toEqual({ vez: 'ocupado', quem: 'Conversa A' })
    expect(m.vez.naFila()).toEqual([B])
    m.vez.soltar(A)
    expect(await deB).toEqual({ vez: 'concedida' })
  })

  it('encerrar libera a vez e tira da fila; a conexão que fecha sai da fila', async () => {
    const m = montar()
    await m.vez.pedir(A, 'Conversa A', { ferramenta: 'screen_click' })
    const sinal = new AbortController()
    const deB = m.vez.pedir(B, 'Worker B', { ferramenta: 'screen_click', sinal: sinal.signal })
    const deC = m.vez.pedir(C, 'Conversa C', { ferramenta: 'screen_click' })
    sinal.abort()
    expect(await deB).toMatchObject({ vez: 'ocupado' })
    expect(m.vez.naFila()).toEqual([C])
    m.vez.encerrou(A)
    expect(await deC).toEqual({ vez: 'concedida' })
    expect(m.vez.dono()?.sessao).toBe(C)
  })

  it('leitura e segundo plano não entram na fila nem tomam a vez', async () => {
    const m = montar()
    await m.vez.pedir(A, 'Conversa A', { ferramenta: 'screen_click' })
    for (const ferramenta of ['screen_capture', 'get_app_state', 'list_apps', 'list_windows', 'click', 'set_value', 'type_text', 'scroll']) {
      expect(await m.vez.pedir(B, 'Worker B', { ferramenta }), ferramenta).toEqual({ vez: 'concedida' })
    }
    expect(m.vez.naFila()).toEqual([])
    expect(m.vez.dono()?.sessao).toBe(A)
    expect(['real_click', 'real_drag', 'real_press_key', 'real_hotkey', 'real_paste_text', 'real_type_text', 'screen_click', 'screen_move', 'screen_drag', 'screen_scroll', 'screen_type', 'screen_key'].every(ehEntradaReal)).toBe(true)
  })

  it('C10: o Parar tira a vez da sessão e responde "parado" na fila; o Parar tudo esvazia', async () => {
    const m = montar()
    await m.vez.pedir(A, 'Conversa A', { ferramenta: 'screen_click' })
    const deB = m.vez.pedir(B, 'Worker B', { ferramenta: 'screen_click' })
    const deC = m.vez.pedir(C, 'Conversa C', { ferramenta: 'screen_click' })
    m.vez.parar(B)
    expect(await deB).toEqual({ vez: 'parado' })
    m.vez.parar(A)
    expect(await deC).toEqual({ vez: 'concedida' })
    const deA = m.vez.pedir(A, 'Conversa A', { ferramenta: 'screen_click' })
    m.vez.pararTudo()
    expect(await deA).toEqual({ vez: 'parado' })
    expect(m.vez.dono()).toBeNull()
    expect(m.donos.at(-1)).toBeNull()
  })
})
