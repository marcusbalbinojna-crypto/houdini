import { describe, expect, it } from 'vitest'
import type { MensagemDoCanal } from '../../canal/servidor'
import type { EventoDoCanalParaOApp, RespostaDeComando } from '../../../servico/protocolo'
import { criarPonteDoCanal } from './ponteDoCanal'

const volta = () => new Promise((r) => setTimeout(r, 0))

function montar(aoComando: (terminal: string, m: MensagemDoCanal, sinal: AbortSignal) => Promise<unknown> = async () => 'ok') {
  const ganchos: [string, Record<string, unknown>][] = []
  const statuslines: [string, string, Record<string, unknown>][] = []
  const confirmados: number[] = []
  const respostas: [number, RespostaDeComando][] = []
  const perdas: string[] = []
  const ponte = criarPonteDoCanal({
    aoGancho: (t, e) => void ganchos.push([t, e]),
    aoStatusline: (t, c, d) => void statuslines.push([t, c, d]),
    aoComando,
    aoPerder: (t) => void perdas.push(t),
    confirmar: (ate) => void confirmados.push(ate),
    responder: (seq, r) => void respostas.push([seq, r])
  })
  return { ponte, ganchos, statuslines, confirmados, respostas, perdas }
}

const gancho = (seq: number, terminal: string, evento: Record<string, unknown>, extra: Partial<EventoDoCanalParaOApp> = {}): EventoDoCanalParaOApp =>
  ({ t: 'canal', seq, terminal, tipo: 'gancho', corpo: { tipo: 'gancho', terminal, evento }, ...extra }) as EventoDoCanalParaOApp
const comando = (seq: number, corpo: Record<string, unknown>, recebidoEm = 1_000): EventoDoCanalParaOApp => ({ t: 'comando', seq, terminal: 'T-00000001', corpo: { tipo: 'worker', terminal: 'T-00000001', ...corpo }, recebidoEm })

describe('ponte do canal (onda 2, Decisões 98 e 99)', () => {
  it('ganchos e statusline vão às mesmas funções do canal do app, em ordem; a confirmação junta a volta numa só', async () => {
    const { ponte, ganchos, statuslines, confirmados } = montar()
    ponte.receber(gancho(1, 'T-00000001', { hook_event_name: 'UserPromptSubmit' }))
    ponte.receber(gancho(2, 'T-00000002', { hook_event_name: 'Stop' }))
    ponte.receber({ t: 'canal', seq: 3, terminal: 'T-00000001', tipo: 'statusline', corpo: { tipo: 'statusline', conta: 'C:/conta', dados: { session_id: 's' } } })
    expect(ganchos).toEqual([
      ['T-00000001', { hook_event_name: 'UserPromptSubmit' }],
      ['T-00000002', { hook_event_name: 'Stop' }]
    ])
    expect(statuslines).toEqual([['T-00000001', 'C:/conta', { session_id: 's' }]])
    expect(confirmados).toEqual([])
    await volta()
    expect(confirmados).toEqual([3])
  })

  it('o mesmo seq de novo (reentrega sem confirmação) não é aplicado duas vezes, mas é confirmado', async () => {
    const { ponte, ganchos, confirmados } = montar()
    ponte.receber(gancho(1, 'T-00000001', { n: 1 }))
    ponte.receber(gancho(1, 'T-00000001', { n: 1 }))
    ponte.receber(gancho(2, 'T-00000001', { n: 2 }))
    await volta()
    expect(ganchos.map(([, e]) => e.n)).toEqual([1, 2])
    expect(confirmados).toEqual([2])
  })

  it('gancho sem evento vira objeto vazio; statusline sem dados é ignorada; erro ao aplicar não para a fila', async () => {
    const aplicados: string[] = []
    const ponte = criarPonteDoCanal({
      aoGancho: (t, e) => {
        if (e.quebra) throw new Error('quebrou')
        aplicados.push(`${t}:${JSON.stringify(e)}`)
      },
      aoComando: async () => null,
      confirmar: () => undefined,
      responder: () => undefined
    })
    ponte.receber({ t: 'canal', seq: 1, terminal: 'T-1', tipo: 'gancho', corpo: {} })
    ponte.receber(gancho(2, 'T-1', { quebra: true }))
    ponte.receber({ t: 'canal', seq: 3, terminal: 'T-1', tipo: 'statusline', corpo: {} })
    ponte.receber(gancho(4, 'T-1', { ok: true }))
    expect(aplicados).toEqual(['T-1:{}', 'T-1:{"ok":true}'])
  })

  it('eventos perdidos (a fila encheu): o terminal é avisado uma vez por entrega, também quando nenhum evento dele veio', async () => {
    const { ponte, perdas, confirmados } = montar()
    ponte.receber(gancho(5, 'T-00000001', { n: 5 }, { perdidos: 3 } as Partial<EventoDoCanalParaOApp>))
    ponte.receber(gancho(6, 'T-00000001', { n: 6 }, { perdidos: 3 } as Partial<EventoDoCanalParaOApp>))
    ponte.entregue({ perdidos: { 'T-00000001': 3, 'T-00000002': 1 }, ate: 6 })
    expect(perdas).toEqual(['T-00000001', 'T-00000002'])
    await volta()
    expect(confirmados).toEqual([6])
  })

  it('comandos ficam segurados até liberar; depois vão a aoComando com a hora da chegada e a resposta volta pelo seq', async () => {
    const pedidos: [string, MensagemDoCanal][] = []
    const { ponte, respostas } = montar(async (t, m) => {
      pedidos.push([t, m])
      if (m.comando === 'abrir') throw new Error('falta --papel')
      return { lista: [] }
    })
    ponte.receber(comando(7, { comando: 'listar', task: 'x', recebidoEm: 1 }, 5_000))
    ponte.receber(comando(8, { comando: 'abrir', task: 'x' }))
    await volta()
    expect(pedidos).toEqual([])
    ponte.liberarComandos()
    await volta()
    expect(pedidos[0]).toEqual(['T-00000001', { tipo: 'worker', terminal: 'T-00000001', comando: 'listar', task: 'x', recebidoEm: 5_000 }])
    expect(respostas).toEqual([
      [7, { ok: true, resultado: { lista: [] } }],
      [8, { ok: false, motivo: 'falta --papel' }]
    ])
    // Liberada, o próximo vai direto.
    ponte.receber(comando(9, { comando: 'ler', id: 'T-00000002' }))
    await volta()
    expect(respostas.map(([s]) => s)).toEqual([7, 8, 9])
  })

  it('o mesmo comando reentregue a este app (reconexão) não é atendido duas vezes', async () => {
    let soltar: () => void = () => undefined
    let chamadas = 0
    const { ponte, respostas } = montar(async () => {
      chamadas += 1
      await new Promise<void>((r) => (soltar = r))
      return 'feito'
    })
    ponte.liberarComandos()
    ponte.receber(comando(3, { comando: 'enviar', id: 'T-00000002', texto: 'oi' }))
    ponte.receber(comando(3, { comando: 'enviar', id: 'T-00000002', texto: 'oi' }))
    await volta()
    expect(chamadas).toBe(1)
    soltar()
    await volta()
    expect(respostas).toEqual([[3, { ok: true, resultado: 'feito' }]])
  })

  it('comandoAbandonado: tira o segurado; aborta o sinal do que está em curso', async () => {
    let sinal: AbortSignal | null = null
    const { ponte, respostas } = montar(async (_t, _m, s) => {
      sinal = s
      await new Promise<void>((_resolve, reject) => s.addEventListener('abort', () => reject(new Error('a espera foi abandonada'))))
      return null
    })
    ponte.receber(comando(1, { comando: 'listar', task: 'x' }))
    ponte.receber({ t: 'comandoAbandonado', seq: 1 })
    ponte.liberarComandos()
    await volta()
    expect(sinal).toBeNull()
    ponte.receber(comando(2, { comando: 'esperar', id: 'T-00000002' }))
    await volta()
    expect((sinal as AbortSignal | null)?.aborted).toBe(false)
    ponte.receber({ t: 'comandoAbandonado', seq: 2 })
    await volta()
    expect((sinal as AbortSignal | null)?.aborted).toBe(true)
    expect(respostas).toEqual([[2, { ok: false, motivo: 'a espera foi abandonada' }]])
  })

  it('esperando(worker): vale para o esperar segurado ou em curso daquele worker (o aviso de "parou" não sai)', async () => {
    const soltar = new Map<string, () => void>()
    const { ponte } = montar(async (_t, m) => new Promise((r) => soltar.set(String(m.comando), () => r('ok'))))
    ponte.receber(comando(1, { comando: 'esperar', id: 'T-0000aaaa' }))
    ponte.receber(comando(2, { comando: 'ler', id: 'T-0000bbbb' }))
    expect([ponte.esperando('T-0000aaaa'), ponte.esperando('T-0000bbbb')]).toEqual([true, false])
    ponte.liberarComandos()
    await volta()
    expect(ponte.esperando('T-0000aaaa')).toBe(true)
    soltar.get('ler')?.()
    await volta()
    expect(ponte.esperando('T-0000aaaa')).toBe(true)
    soltar.get('esperar')?.()
    await volta()
    expect(ponte.esperando('T-0000aaaa')).toBe(false)
  })

  it('a saída planejada espera os comandos com efeito em curso (até o limite); os de leitura não seguram', async () => {
    const soltar: (() => void)[] = []
    const { ponte } = montar(async () => new Promise((r) => soltar.push(() => r('ok'))))
    ponte.liberarComandos()
    ponte.receber(comando(1, { comando: 'esperar', id: 'T-0000aaaa' }))
    expect(ponte.comEfeitoEmCurso()).toBe(0)
    expect(await ponte.esperarComandosComEfeito(10)).toBe(true)
    ponte.receber(comando(2, { comando: 'abrir', task: 'x' }))
    expect(ponte.comEfeitoEmCurso()).toBe(1)
    expect(await ponte.esperarComandosComEfeito(20)).toBe(false)
    const esperando = ponte.esperarComandosComEfeito(5_000)
    soltar[1]()
    expect(await esperando).toBe(true)
  })
})
