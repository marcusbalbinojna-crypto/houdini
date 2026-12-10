import { randomBytes } from 'node:crypto'
import { connect } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { type CanalDoServico, type PedidoDoAgente, type Relogio, criarCanalDoServico, nomeDoCanal } from './canal'
import { chaveDosDados } from './endereco'
import { type EventoDoCanalParaOApp, MOTIVO_APP_REINICIOU, MOTIVO_COMPUTER_SEM_APP } from './protocolo'

const limpar: (() => void)[] = []
afterEach(() => {
  for (const f of limpar.splice(0)) f()
})

/** Relógio falso: o tempo só anda quando o teste manda, e as esperas vencem na ordem. */
function relogioFalso() {
  let agora = 1_000_000
  const tarefas: { em: number; acao: () => void; viva: boolean }[] = []
  const relogio: Relogio = {
    agora: () => agora,
    agendar(acao, ms) {
      const t = { em: agora + ms, acao, viva: true }
      tarefas.push(t)
      return () => {
        t.viva = false
      }
    }
  }
  return {
    relogio,
    avancar(ms: number) {
      agora += ms
      for (const t of tarefas.filter((x) => x.viva && x.em <= agora).sort((a, b) => a.em - b.em)) {
        t.viva = false
        t.acao()
      }
    }
  }
}

/** A conexão de um agente: o que o serviço respondeu e o fechar dela. */
function agente() {
  const respostas: Record<string, unknown>[] = []
  const ouvintes: (() => void)[] = []
  const pedido: PedidoDoAgente = { responder: (c) => void respostas.push(c), aoFechar: (o) => void ouvintes.push(o) }
  return { pedido, respostas, desistir: () => ouvintes.splice(0).forEach((o) => o()) }
}

function montar(opcoes: { teto?: { itens: number; bytes: number }; esperaComumMs?: number } = {}) {
  const r = relogioFalso()
  const canal = criarCanalDoServico({ caminho: '\\\\.\\pipe\\houdini-canal-teste', relogio: r.relogio, ...opcoes })
  const t1 = canal.registrarTerminal('T-00000001')
  const t2 = canal.registrarTerminal('T-00000002')
  const app = () => {
    const eventos: EventoDoCanalParaOApp[] = []
    const entrega = canal.entregar((e) => void eventos.push(e))
    return { eventos, entrega }
  }
  const gancho = (ficha: string, terminal: string, evento: Record<string, unknown>) => {
    const a = agente()
    canal.receber({ tipo: 'gancho', terminal, ficha, evento }, a.pedido)
    return a.respostas[0]
  }
  const comando = (corpo: Record<string, unknown>, terminal = 'T-00000001', ficha = t1.ficha) => {
    const a = agente()
    canal.receber({ tipo: 'worker', terminal, ficha, ...corpo }, a.pedido)
    return a
  }
  return { canal, t1, t2, app, gancho, comando, ...r }
}

describe('canal do serviço: fichas (Decisão 98, AT-S23, M20)', () => {
  it('ficha errada, sem ficha, ou a de outro terminal: "ficha desconhecida", e nada entra na fila nem chega ao app', () => {
    const { canal, t1, t2, app, comando } = montar()
    const casos: Record<string, unknown>[] = [
      { tipo: 'gancho', terminal: 'T-00000001', ficha: 'errada', evento: {} },
      { tipo: 'gancho', terminal: 'T-00000001', evento: {} },
      { tipo: 'gancho', terminal: 'T-00000001', ficha: t2.ficha, evento: {} },
      { tipo: 'statusline', terminal: 'T-00000009', ficha: t1.ficha, dados: {} },
      { tipo: 'gancho', ficha: t1.ficha, evento: {} }
    ]
    for (const m of casos) {
      const a = agente()
      canal.receber(m, a.pedido)
      expect(a.respostas).toEqual([{ ok: false, motivo: 'ficha desconhecida' }])
    }
    expect(comando({ comando: 'listar', task: 'x' }, 'T-00000001', t2.ficha).respostas).toEqual([{ ok: false, motivo: 'ficha desconhecida' }])
    expect(canal.pendentes()).toBe(0)
    expect(app().eventos).toEqual([])
  })

  it('ambiente com as três variáveis; esquecido o terminal, a ficha deixa de valer', () => {
    const { canal, t1, gancho } = montar()
    expect(canal.ambiente('T-00000001')).toEqual({ ORQ_APP_CANAL: '\\\\.\\pipe\\houdini-canal-teste', ORQ_APP_TERMINAL: 'T-00000001', ORQ_APP_FICHA: t1.ficha })
    expect(t1.ficha).toMatch(/^[0-9a-f]{48}$/)
    canal.esquecer('T-00000001')
    expect(canal.ambiente('T-00000001')).toBeNull()
    expect(canal.tem('T-00000001')).toBe(false)
    expect(gancho(t1.ficha, 'T-00000001', {})).toEqual({ ok: false, motivo: 'ficha desconhecida' })
  })

  it('o nome do pipe leva a chave da pasta de dados e muda a cada subida', () => {
    const a = nomeDoCanal('C:/dados')
    expect(a).toMatch(new RegExp(`^\\\\\\\\\\.\\\\pipe\\\\houdini-canal-${chaveDosDados('C:/dados')}-[0-9a-f]{12}$`))
    expect(nomeDoCanal('C:/dados')).not.toBe(a)
  })
})

describe('canal do serviço: o que é guardado (Decisão 99, M16, SC7)', () => {
  it('gancho com o app fora: "ok" na hora, fila em ordem, sem a ficha; o app recebe tudo numerado e confirma', () => {
    const { canal, t1, t2, app, gancho } = montar()
    expect(gancho(t1.ficha, 'T-00000001', { hook_event_name: 'UserPromptSubmit' })).toEqual({ ok: true })
    expect(gancho(t2.ficha, 'T-00000002', { hook_event_name: 'PreToolUse' })).toEqual({ ok: true })
    expect(gancho(t1.ficha, 'T-00000001', { hook_event_name: 'Stop' })).toEqual({ ok: true })
    expect(canal.pendentes()).toBe(3)
    const { eventos, entrega } = app()
    expect(eventos).toEqual([
      { t: 'canal', seq: 1, terminal: 'T-00000001', tipo: 'gancho', corpo: { tipo: 'gancho', terminal: 'T-00000001', evento: { hook_event_name: 'UserPromptSubmit' } } },
      { t: 'canal', seq: 2, terminal: 'T-00000002', tipo: 'gancho', corpo: { tipo: 'gancho', terminal: 'T-00000002', evento: { hook_event_name: 'PreToolUse' } } },
      { t: 'canal', seq: 3, terminal: 'T-00000001', tipo: 'gancho', corpo: { tipo: 'gancho', terminal: 'T-00000001', evento: { hook_event_name: 'Stop' } } }
    ])
    expect(JSON.stringify(eventos)).not.toContain(t1.ficha)
    expect(entrega).toEqual({ perdidos: {}, ate: 3 })
    // Ao vivo, depois de entregar: o próximo vai direto, e a fila só esvazia com a confirmação.
    gancho(t2.ficha, 'T-00000002', { hook_event_name: 'Stop' })
    expect(eventos.at(-1)).toMatchObject({ seq: 4, terminal: 'T-00000002' })
    canal.confirmar(3)
    expect(canal.pendentes()).toBe(1)
    // Sem confirmação, um app novo recebe de novo o que faltou.
    canal.perderOApp()
    expect(app().eventos.map((e) => (e as { seq: number }).seq)).toEqual([4])
    canal.confirmar(4)
    expect(canal.pendentes()).toBe(0)
  })

  it('statusline: guarda só a última de cada terminal', () => {
    const { canal, t1, t2, app } = montar()
    const statusline = (ficha: string, terminal: string, n: number) => canal.receber({ tipo: 'statusline', terminal, ficha, conta: '', dados: { n } }, agente().pedido)
    statusline(t1.ficha, 'T-00000001', 1)
    statusline(t2.ficha, 'T-00000002', 1)
    statusline(t1.ficha, 'T-00000001', 2)
    statusline(t1.ficha, 'T-00000001', 3)
    const { eventos } = app()
    expect(eventos.map((e) => (e.t === 'canal' ? [e.terminal, e.corpo.dados] : null))).toEqual([
      ['T-00000002', { n: 1 }],
      ['T-00000001', { n: 3 }]
    ])
    expect(canal.pendentes()).toBe(2)
  })

  it('teto da fila: sai o mais antigo e o terminal dele fica com "perdidos" até o app confirmar que soube', () => {
    const { canal, t1, t2, app, gancho } = montar({ teto: { itens: 3, bytes: 1_000_000 } })
    gancho(t1.ficha, 'T-00000001', { n: 1 })
    gancho(t1.ficha, 'T-00000001', { n: 2 })
    gancho(t2.ficha, 'T-00000002', { n: 3 })
    gancho(t1.ficha, 'T-00000001', { n: 4 })
    gancho(t2.ficha, 'T-00000002', { n: 5 })
    expect(canal.pendentes()).toBe(3)
    const { eventos, entrega } = app()
    expect(eventos.map((e) => [(e as { seq: number }).seq, (e as { perdidos?: number }).perdidos ?? 0])).toEqual([
      [3, 0],
      [4, 2],
      [5, 0]
    ])
    expect(entrega).toEqual({ perdidos: { 'T-00000001': 2 }, ate: 5 })
    canal.confirmar(5)
    expect(canal.pendentes()).toBe(0)
    canal.perderOApp()
    expect(app().entrega.perdidos).toEqual({})
  })

  it('teto por bytes também conta', () => {
    const { canal, t1, gancho } = montar({ teto: { itens: 100, bytes: 400 } })
    for (let i = 0; i < 5; i += 1) gancho(t1.ficha, 'T-00000001', { texto: 'x'.repeat(100) })
    expect(canal.pendentes()).toBe(2)
  })

  it('tipo desconhecido: recusado como no canal do app', () => {
    const { canal, t1 } = montar()
    const a = agente()
    canal.receber({ tipo: 'outro', terminal: 'T-00000001', ficha: t1.ficha }, a.pedido)
    expect(a.respostas).toEqual([{ ok: false, motivo: 'tipo desconhecido: outro' }])
  })
})

describe('canal do serviço: comandos que esperam o app (Decisão 99, M17 a M19)', () => {
  it('com o app conectado: vai ao app com a hora da chegada; a resposta dele volta ao agente', () => {
    const { canal, app, comando } = montar()
    const { eventos } = app()
    const a = comando({ comando: 'listar', task: 'importar' })
    expect(a.respostas).toEqual([])
    expect(eventos).toEqual([{ t: 'comando', seq: 1, terminal: 'T-00000001', corpo: { tipo: 'worker', terminal: 'T-00000001', comando: 'listar', task: 'importar' }, recebidoEm: 1_000_000 }])
    expect(canal.responderComando(1, { ok: true, resultado: [{ id: 'T-00000002' }] })).toBe(true)
    expect(a.respostas).toEqual([{ ok: true, resultado: [{ id: 'T-00000002' }] }])
    expect(canal.pendentes()).toBe(0)
    expect(canal.responderComando(1, { ok: true })).toBe(false)
  })

  it('recusa do app chega ao agente com o motivo', () => {
    const { canal, app, comando } = montar()
    app()
    const a = comando({ comando: 'abrir', task: 'x' })
    canal.responderComando(1, { ok: false, motivo: 'falta --papel' })
    expect(a.respostas).toEqual([{ ok: false, motivo: 'falta --papel' }])
  })

  it('com o app fora: o comando espera e é entregue quando ele volta, dentro do prazo (AT-S20)', () => {
    const { canal, app, comando, avancar } = montar()
    const a = comando({ comando: 'listar', task: 'importar' })
    avancar(20_000)
    expect(a.respostas).toEqual([])
    const { eventos } = app()
    expect(eventos).toEqual([expect.objectContaining({ t: 'comando', seq: 1, recebidoEm: 1_000_000 })])
    canal.responderComando(1, { ok: true, resultado: [] })
    expect(a.respostas).toEqual([{ ok: true, resultado: [] }])
  })

  it('sem o app por 50 s: "o Houdini não voltou", e o comando não chega ao app que vier depois (AT-S21, M19)', () => {
    const { canal, app, comando, avancar } = montar()
    const a = comando({ comando: 'listar', task: 'importar' })
    avancar(49_999)
    expect(a.respostas).toEqual([])
    avancar(1)
    expect(a.respostas).toEqual([{ ok: false, motivo: 'o Houdini não voltou em 50 s; o comando não foi executado' }])
    expect(canal.pendentes()).toBe(0)
    expect(app().eventos).toEqual([])
  })

  it('o esperar espera o limite pedido mais 20 s; um comando com efeito, 50 s', () => {
    const { comando, avancar } = montar()
    const esperar = comando({ comando: 'esperar', id: 'T-00000002', limite: '100' })
    const abrir = comando({ comando: 'abrir', task: 'x' })
    avancar(50_000)
    expect(abrir.respostas).toEqual([{ ok: false, motivo: 'o Houdini não voltou em 50 s; o comando não foi executado' }])
    expect(esperar.respostas).toEqual([])
    avancar(70_000)
    expect(esperar.respostas).toEqual([{ ok: false, motivo: 'o Houdini não voltou em 120 s; o comando não foi executado' }])
  })

  it('leitura entregue e o app sai no meio: volta a esperar e o app seguinte recebe o mesmo seq com a hora original (AT-S17, M17)', () => {
    const { canal, app, comando, avancar } = montar()
    const a1 = app()
    const esperar = comando({ comando: 'esperar', id: 'T-00000002', limite: 540 })
    expect(a1.eventos).toHaveLength(1)
    avancar(30_000)
    canal.perderOApp()
    expect(esperar.respostas).toEqual([])
    avancar(10_000)
    const a2 = app()
    expect(a2.eventos).toEqual([{ t: 'comando', seq: 1, terminal: 'T-00000001', corpo: expect.objectContaining({ comando: 'esperar' }), recebidoEm: 1_000_000 }])
    // Entregue, o prazo sem app não corta: quem responde é o app.
    avancar(600_000)
    expect(esperar.respostas).toEqual([])
    canal.responderComando(1, { ok: true, resultado: { estado: 'done' } })
    expect(esperar.respostas).toEqual([{ ok: true, resultado: { estado: 'done' } }])
  })

  it('leitura entregue cujo prazo passou enquanto o app atendia: ao perder o app, "o Houdini não voltou"', () => {
    const { canal, app, comando, avancar } = montar()
    app()
    const listar = comando({ comando: 'listar', task: 'x' })
    avancar(55_000)
    expect(listar.respostas).toEqual([])
    canal.perderOApp()
    expect(listar.respostas).toEqual([{ ok: false, motivo: 'o Houdini não voltou em 50 s; o comando não foi executado' }])
  })

  it('com efeito entregue e o app some sem responder: "o app reiniciou"; o app seguinte não recebe o comando (AT-S22, M18, SC9)', () => {
    const { canal, app, comando } = montar()
    const a1 = app()
    const abrir = comando({ comando: 'abrir', task: 'importar', papel: 'Eco' })
    const novo = comando({ comando: 'novo-comando', task: 'importar' })
    expect(a1.eventos.map((e) => e.t)).toEqual(['comando', 'comando'])
    canal.perderOApp()
    expect(abrir.respostas).toEqual([{ ok: false, motivo: MOTIVO_APP_REINICIOU }])
    // Comando que o serviço não conhece é tratado como comando com efeito (o lado seguro).
    expect(novo.respostas).toEqual([{ ok: false, motivo: MOTIVO_APP_REINICIOU }])
    expect(app().eventos).toEqual([])
    expect(canal.responderComando(1, { ok: true, resultado: { id: 'T-0000ffff' } })).toBe(false)
    expect(abrir.respostas).toHaveLength(1)
  })

  it('C13: computer use com o app fora responde na hora, sem segurar; com o app, espera a resposta dele', () => {
    const { canal, app, comando, avancar } = montar()
    const semApp = comando({ comando: 'computer', pedido: 'aprovar', app: { executavel: 'excel' } })
    expect(semApp.respostas).toEqual([{ ok: false, motivo: MOTIVO_COMPUTER_SEM_APP }])
    expect(MOTIVO_COMPUTER_SEM_APP).toMatch(/app-fechado/)
    expect(canal.pendentes()).toBe(0)
    const a = app()
    expect(a.eventos).toEqual([])
    const comApp = comando({ comando: 'computer', pedido: 'vez', ferramenta: 'screen_click' })
    expect(a.eventos).toEqual([{ t: 'comando', seq: 1, terminal: 'T-00000001', corpo: expect.objectContaining({ comando: 'computer', pedido: 'vez' }), recebidoEm: 1_000_000 }])
    // O cartão espera até 5 min: entregue, o prazo sem app não corta.
    avancar(120_000)
    expect(comApp.respostas).toEqual([])
    canal.responderComando(1, { ok: true, resultado: { vez: 'concedida' } })
    expect(comApp.respostas).toEqual([{ ok: true, resultado: { vez: 'concedida' } }])
  })

  it('com efeito que chegou com o app fora: segura e entrega uma vez ao app que voltar', () => {
    const { canal, app, comando } = montar()
    const enviar = comando({ comando: 'enviar', id: 'T-00000002', texto: 'oi' })
    const a = app()
    expect(a.eventos).toHaveLength(1)
    // O mesmo app pedindo de novo (reconexão ao mesmo serviço) recebe outra vez; ele reconhece pelo seq.
    expect(app().eventos).toHaveLength(1)
    canal.responderComando(1, { ok: true, resultado: { enviado: true } })
    expect(enviar.respostas).toEqual([{ ok: true, resultado: { enviado: true } }])
  })

  it('quem pediu desistiu: sai da espera; se o app atendia, ele recebe comandoAbandonado', () => {
    const { canal, app, comando } = montar()
    const antes = comando({ comando: 'listar', task: 'x' })
    antes.desistir()
    expect(canal.pendentes()).toBe(0)
    const a = app()
    expect(a.eventos).toEqual([])
    const depois = comando({ comando: 'esperar', id: 'T-00000002' })
    depois.desistir()
    expect(a.eventos.map((e) => e.t)).toEqual(['comando', 'comandoAbandonado'])
    expect(a.eventos[1]).toEqual({ t: 'comandoAbandonado', seq: 2 })
    expect(canal.pendentes()).toBe(0)
  })

  it('os comandos que esperam vão antes da fila na entrega (o app sabe quem espera qual worker antes de aplicar os ganchos)', () => {
    const { t1, app, gancho, comando } = montar()
    gancho(t1.ficha, 'T-00000001', { hook_event_name: 'Stop' })
    comando({ comando: 'esperar', id: 'T-00000002' })
    expect(app().eventos.map((e) => `${e.t}:${(e as { seq: number }).seq}`)).toEqual(['comando:2', 'canal:1'])
  })
})

describe('canal do serviço pelo pipe de verdade', () => {
  async function noPipe(): Promise<CanalDoServico> {
    const canal = criarCanalDoServico({ caminho: `\\\\.\\pipe\\houdini-canal-teste-${randomBytes(6).toString('hex')}` })
    await canal.iniciar()
    limpar.push(() => canal.fechar())
    return canal
  }

  /** Como o gancho.cjs e o canal.mjs: uma linha, e a resposta até o fim da conexão. */
  function mandar(caminho: string, texto: string, fecharAntes = false): Promise<{ resposta: unknown; fechar(): void }> {
    return new Promise((resolve, reject) => {
      const s = connect(caminho, () => {
        s.write(texto)
        if (fecharAntes) resolve({ resposta: null, fechar: () => s.destroy() })
      })
      let resto = ''
      s.setEncoding('utf8')
      s.on('data', (c) => (resto += c))
      s.on('end', () => resolve({ resposta: JSON.parse(resto), fechar: () => s.destroy() }))
      // A resposta pode chegar antes de o agente terminar de escrever (mensagem grande demais): vale a resposta.
      s.on('error', (erro) => (resto ? resolve({ resposta: JSON.parse(resto), fechar: () => s.destroy() }) : reject(erro)))
    })
  }

  it('gancho: "ok" e fim da conexão; JSON inválido e mensagem grande demais são recusados', async () => {
    const canal = await noPipe()
    const { ficha } = canal.registrarTerminal('T-00000001')
    expect((await mandar(canal.caminho, `${JSON.stringify({ tipo: 'gancho', terminal: 'T-00000001', ficha, evento: { hook_event_name: 'Stop' } })}\n`)).resposta).toEqual({ ok: true })
    expect(canal.pendentes()).toBe(1)
    expect((await mandar(canal.caminho, 'quebrado\n')).resposta).toEqual({ ok: false, motivo: 'mensagem inválida' })
    expect((await mandar(canal.caminho, 'x'.repeat(300 * 1024))).resposta).toEqual({ ok: false, motivo: 'mensagem grande demais' })
  })

  it('comando: a conexão fica aberta até o app responder; o agente que desiste vira comandoAbandonado', async () => {
    const canal = await noPipe()
    const { ficha } = canal.registrarTerminal('T-00000001')
    const eventos: EventoDoCanalParaOApp[] = []
    canal.entregar((e) => void eventos.push(e))
    const resposta = mandar(canal.caminho, `${JSON.stringify({ tipo: 'worker', comando: 'listar', task: 'x', terminal: 'T-00000001', ficha })}\n`)
    for (let i = 0; i < 200 && !eventos.length; i += 1) await new Promise((r) => setTimeout(r, 5))
    expect(eventos[0]).toMatchObject({ t: 'comando', seq: 1 })
    canal.responderComando(1, { ok: true, resultado: ['w'] })
    expect((await resposta).resposta).toEqual({ ok: true, resultado: ['w'] })

    const desistente = await mandar(canal.caminho, `${JSON.stringify({ tipo: 'worker', comando: 'esperar', id: 'T-00000002', terminal: 'T-00000001', ficha })}\n`, true)
    for (let i = 0; i < 200 && eventos.length < 2; i += 1) await new Promise((r) => setTimeout(r, 5))
    desistente.fechar()
    for (let i = 0; i < 200 && eventos.length < 3; i += 1) await new Promise((r) => setTimeout(r, 5))
    expect(eventos.slice(1).map((e) => e.t)).toEqual(['comando', 'comandoAbandonado'])
    expect(canal.pendentes()).toBe(0)
  })
})
