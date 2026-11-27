import { describe, expect, it } from 'vitest'
import type { MensagemDoCanal } from '../../canal/servidor'
import { criarCanalDoServico } from '../../../servico/canal'
import type { EntregaDoCanal, EventoDoCanalParaOApp, RespostaDeComando } from '../../../servico/protocolo'
import { RESPOSTAS_LEMBRADAS, criarPonteDoCanal } from './ponteDoCanal'

const volta = () => new Promise((r) => setTimeout(r, 0))

function montar(aoComando: (terminal: string, m: MensagemDoCanal, sinal: AbortSignal) => Promise<unknown> = async () => 'ok') {
  const ganchos: [string, Record<string, unknown>][] = []
  const statuslines: [string, string, Record<string, unknown>][] = []
  const confirmados: number[] = []
  const respostas: [number, RespostaDeComando][] = []
  const perdas: string[] = []
  const real = criarPonteDoCanal({
    aoGancho: (t, e) => void ganchos.push([t, e]),
    aoStatusline: (t, c, d) => void statuslines.push([t, c, d]),
    aoComando,
    aoPerder: (t) => void perdas.push(t),
    confirmar: (ate) => void confirmados.push(ate),
    responder: (seq, r) => void respostas.push([seq, r])
  })
  // Um serviço só ('S1'), a não ser que o teste diga outro.
  const ponte = {
    ...real,
    receber: (e: EventoDoCanalParaOApp, servico = 'S1') => real.receber(e, servico),
    entregando: (servico = 'S1') => real.entregando(servico),
    entregue: (entrega: EntregaDoCanal | null, servico = 'S1') => real.entregue(entrega, servico)
  }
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
    ponte.receber({ t: 'canal', seq: 1, terminal: 'T-1', tipo: 'gancho', corpo: {} }, 'S1')
    ponte.receber(gancho(2, 'T-1', { quebra: true }), 'S1')
    ponte.receber({ t: 'canal', seq: 3, terminal: 'T-1', tipo: 'statusline', corpo: {} }, 'S1')
    ponte.receber(gancho(4, 'T-1', { ok: true }), 'S1')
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

describe('ponte do canal: retrabalho da revisão da U2', () => {
  const pedidoDoAgente = (respostas: unknown[] = []) => ({ responder: (c: unknown) => void respostas.push(c), aoFechar: () => undefined })
  const voltas = async () => {
    for (let i = 0; i < 5; i += 1) await null
  }

  it('achado 1: serviço trocado com o app aberto; os ganchos do serviço novo (seq do 1) são aplicados e só então confirmados, a ele', async () => {
    const aplicados: string[] = []
    const confirmacoes: [string, number, string[]][] = []
    const servicos = { S1: criarCanalDoServico({ caminho: 'a' }), S2: criarCanalDoServico({ caminho: 'b' }) }
    const ponte = criarPonteDoCanal({
      aoGancho: (_t, e) => void aplicados.push(String(e.n)),
      aoComando: async () => 'ok',
      // Registra o que já estava aplicado na hora de cada confirmação.
      confirmar: (ate, servico) => {
        confirmacoes.push([servico, ate, [...aplicados]])
        servicos[servico as 'S1' | 'S2'].confirmar(ate)
      },
      responder: () => undefined
    })
    ponte.liberarComandos()
    const ligar = (chave: 'S1' | 'S2') => {
      ponte.entregando(chave)
      ponte.entregue(servicos[chave].entregar((e) => ponte.receber(e, chave)), chave)
    }
    const f1 = servicos.S1.registrarTerminal('T-1').ficha
    ligar('S1')
    for (let i = 1; i <= 5; i += 1) servicos.S1.receber({ tipo: 'gancho', terminal: 'T-1', ficha: f1, evento: { n: `a${i}` } }, pedidoDoAgente())
    await voltas()
    expect(servicos.S1.pendentes()).toBe(0)
    // O serviço 1 caiu; o app segue aberto e o Retomar sobe o serviço 2, cuja numeração recomeça do 1.
    const f2 = servicos.S2.registrarTerminal('T-1').ficha
    ligar('S2')
    for (let i = 1; i <= 3; i += 1) servicos.S2.receber({ tipo: 'gancho', terminal: 'T-1', ficha: f2, evento: { n: `b${i}` } }, pedidoDoAgente())
    await voltas()
    expect(aplicados).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'b2', 'b3'])
    expect(servicos.S2.pendentes()).toBe(0)
    const doS2 = confirmacoes.filter(([s]) => s === 'S2')
    expect(doS2.at(-1)?.[1]).toBe(3)
    // Cada confirmação ao serviço 2 só cobre o que já tinha sido aplicado.
    for (const [, ate, ja] of doS2) expect(ja.filter((x) => x.startsWith('b')).length).toBeGreaterThanOrEqual(ate)
  })

  it('achado 1: o mesmo serviço reconectado (mesma chave) não reaplica o que já aplicou', async () => {
    const { ponte, ganchos, confirmados } = montar()
    ponte.receber(gancho(1, 'T-1', { n: 1 }), 'S1')
    ponte.receber(gancho(2, 'T-1', { n: 2 }), 'S1')
    await volta()
    // A conexão caiu antes de a confirmação chegar e o mesmo serviço reenvia o que não foi confirmado.
    ponte.entregando('S1')
    ponte.receber(gancho(1, 'T-1', { n: 1 }), 'S1')
    ponte.receber(gancho(2, 'T-1', { n: 2 }), 'S1')
    ponte.receber(gancho(3, 'T-1', { n: 3 }), 'S1')
    ponte.entregue({ perdidos: {}, ate: 3 }, 'S1')
    await volta()
    expect(ganchos.map(([, e]) => e.n)).toEqual([1, 2, 3])
    expect(confirmados.at(-1)).toBe(3)
  })

  it('achado 2: comando com efeito reentregue com a resposta ainda em trânsito não executa de novo; a resposta lembrada vai de novo (prova2)', async () => {
    const s = criarCanalDoServico({ caminho: 'x' })
    const execucoes: string[] = []
    let terminar: () => void = () => undefined
    const paraOServico: (() => void)[] = []
    const paraOApp: (() => void)[] = []
    const ponte = criarPonteDoCanal({
      aoGancho: () => undefined,
      aoComando: (_t, m) =>
        new Promise((ok) => {
          execucoes.push(String(m.comando))
          terminar = () => ok({ id: `W-${execucoes.length}` })
        }),
      confirmar: (ate) => void paraOServico.push(() => s.confirmar(ate)),
      responder: (seq, r) => void paraOServico.push(() => s.responderComando(seq, r))
    })
    ponte.liberarComandos()
    const respostas: unknown[] = []
    const ficha = s.registrarTerminal('T-orq').ficha
    const escoar = (fila: (() => void)[]) => {
      for (const f of fila.splice(0)) f()
    }
    s.entregar((e) => void paraOApp.push(() => ponte.receber(e, 'S1')))
    s.receber({ tipo: 'worker', comando: 'abrir', task: 't', terminal: 'T-orq', ficha }, pedidoDoAgente(respostas))
    escoar(paraOApp)
    // O app pede canalEntregar de novo (procurarDeNovo) e o abrir termina; a resposta sai atrás do pedido.
    paraOServico.push(() => s.entregar((e) => void paraOApp.push(() => ponte.receber(e, 'S1'))))
    terminar()
    await voltas()
    escoar(paraOServico)
    escoar(paraOApp)
    await voltas()
    escoar(paraOServico)
    expect(execucoes).toEqual(['abrir'])
    expect(respostas).toEqual([{ ok: true, resultado: { id: 'W-1' } }])
  })

  it('achado 2: a memória das respostas tem limite, e um serviço novo recomeça sem ela', async () => {
    const { ponte, respostas } = montar(async (_t, m) => `r${String(m.n)}`)
    ponte.liberarComandos()
    for (let i = 1; i <= RESPOSTAS_LEMBRADAS + 5; i += 1) ponte.receber(comando(i, { comando: 'abrir', n: i }))
    await volta()
    respostas.length = 0
    // O mais novo é lembrado: responde de novo sem executar. O mais antigo já saiu da memória.
    ponte.receber(comando(RESPOSTAS_LEMBRADAS + 5, { comando: 'abrir', n: 'de novo' }))
    expect(respostas).toEqual([[RESPOSTAS_LEMBRADAS + 5, { ok: true, resultado: `r${RESPOSTAS_LEMBRADAS + 5}` }]])
    ponte.receber(comando(1, { comando: 'abrir', n: 'antigo' }))
    await volta()
    expect(respostas.at(-1)).toEqual([1, { ok: true, resultado: 'rantigo' }])
    // Outro serviço: o seq 2 é outro comando, executado.
    ponte.receber(comando(2, { comando: 'abrir', n: 'outro serviço' }), 'S2')
    await volta()
    expect(respostas.at(-1)).toEqual([2, { ok: true, resultado: 'routro serviço' }])
  })

  it('achado 3: numa reconexão com o app aberto, os comandos que vêm na entrega esperam a fila e só então são atendidos', async () => {
    const ordem: string[] = []
    const ponte = criarPonteDoCanal({
      aoGancho: (_t, e) => void ordem.push(`gancho:${String(e.hook_event_name)}`),
      aoComando: async (_t, m) => (ordem.push(`comando:${String(m.comando)}`), []),
      confirmar: () => undefined,
      responder: () => undefined
    })
    ponte.liberarComandos()
    ponte.receber(gancho(1, 'T-w', { hook_event_name: 'UserPromptSubmit' }), 'S1')
    // A conexão caiu e voltou: o serviço manda o comando que esperava e, atrás dele, a fila guardada.
    ponte.entregando('S1')
    ponte.receber({ t: 'comando', seq: 7, terminal: 'T-orq', corpo: { comando: 'listar', task: 'x' }, recebidoEm: 1 }, 'S1')
    ponte.receber(gancho(6, 'T-w', { hook_event_name: 'Stop' }), 'S1')
    await volta()
    expect(ordem).toEqual(['gancho:UserPromptSubmit', 'gancho:Stop'])
    ponte.entregue({ perdidos: {}, ate: 7 }, 'S1')
    await volta()
    expect(ordem).toEqual(['gancho:UserPromptSubmit', 'gancho:Stop', 'comando:listar'])
    // Fora de uma entrega, o comando ao vivo é atendido na hora.
    ponte.receber({ t: 'comando', seq: 8, terminal: 'T-orq', corpo: { comando: 'ler', id: 'T-w' }, recebidoEm: 1 }, 'S1')
    await volta()
    expect(ordem.at(-1)).toBe('comando:ler')
  })

  it('achado 3: a entrega que falha (sem resposta) não segura os comandos para sempre', async () => {
    const atendidos: string[] = []
    const { ponte } = montar(async (_t, m) => void atendidos.push(String(m.comando)))
    ponte.liberarComandos()
    ponte.entregando()
    ponte.receber(comando(3, { comando: 'listar' }))
    await volta()
    expect(atendidos).toEqual([])
    ponte.entregue(null)
    await volta()
    expect(atendidos).toEqual(['listar'])
  })

  it('o comando em curso do serviço anterior termina, mas a resposta não vai ao serviço novo', async () => {
    let terminar: () => void = () => undefined
    const respostas: [number, string][] = []
    const ponte = criarPonteDoCanal({
      aoGancho: () => undefined,
      aoComando: () => new Promise((ok) => (terminar = () => ok('feito'))),
      confirmar: () => undefined,
      responder: (seq, _r, servico) => void respostas.push([seq, servico])
    })
    ponte.liberarComandos()
    ponte.receber(comando(4, { comando: 'abrir' }), 'S1')
    await volta()
    ponte.receber(gancho(1, 'T-1', { n: 1 }), 'S2')
    terminar()
    await volta()
    expect(respostas).toEqual([])
  })

  it('achado 4: uma volta com Stop grava antes de confirmar; sem Stop, não força a gravação', async () => {
    const passos: string[] = []
    const ponte = criarPonteDoCanal({
      aoGancho: (_t, e) => void passos.push(`aplicou:${String(e.hook_event_name)}`),
      aoComando: async () => null,
      antesDeConfirmar: () => void passos.push('gravou'),
      confirmar: (ate) => void passos.push(`confirmou:${ate}`),
      responder: () => undefined
    })
    ponte.receber(gancho(1, 'T-1', { hook_event_name: 'PreToolUse' }), 'S1')
    await volta()
    ponte.receber(gancho(2, 'T-1', { hook_event_name: 'Stop', last_assistant_message: 'pronto' }), 'S1')
    ponte.receber(gancho(3, 'T-1', { hook_event_name: 'SessionEnd' }), 'S1')
    await volta()
    expect(passos).toEqual(['aplicou:PreToolUse', 'confirmou:1', 'aplicou:Stop', 'aplicou:SessionEnd', 'gravou', 'confirmou:3'])
  })
})
