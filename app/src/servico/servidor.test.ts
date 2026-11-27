import { randomBytes } from 'node:crypto'
import { type Socket, connect } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { type CanalDoServico, criarCanalDoServico } from './canal'
import { MOTIVO_APP_REINICIOU, PROTOCOLO, criarSeparadorDeLinhas, lerLinha, linha } from './protocolo'
import { type Servidor, criarServidor } from './servidor'
import { type ProcessoPty, type Terminais, criarTerminais } from './terminais'

const abertos: { servidor: Servidor; sockets: Socket[]; canal?: CanalDoServico }[] = []
afterEach(async () => {
  for (const a of abertos.splice(0)) {
    for (const s of a.sockets) s.destroy()
    a.canal?.fechar()
    await a.servidor.fechar()
  }
})

function ptyFalso() {
  const controles: { produzir(d: string): void; sair(c: number): void; escritas: string[]; env: Record<string, string> }[] = []
  const spawn = (_arquivo: string, _argumentos: string[], opcoes: { env: Record<string, string> }): ProcessoPty => {
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const c = { produzir: (d: string) => aoDado(d), sair: (n: number) => aoSair({ exitCode: n }), escritas: [] as string[], env: opcoes.env }
    controles.push(c)
    return { pid: 4000 + controles.length, onData: (o) => (aoDado = o), onExit: (o) => (aoSair = o), write: (d) => c.escritas.push(d), resize: () => undefined, kill: () => c.sair(1) }
  }
  return { spawn, controles }
}

async function montar(esperaDoOlaMs?: number, opcoes: { canal?: boolean; capacidades?: string[] } = {}) {
  const pipe = `\\\\.\\pipe\\houdini-teste-servidor-${randomBytes(6).toString('hex')}`
  const pty = ptyFalso()
  let servidor: Servidor | null = null
  const canal = opcoes.canal ? criarCanalDoServico({ caminho: `\\\\.\\pipe\\houdini-teste-canal-${randomBytes(6).toString('hex')}` }) : undefined
  const terminais: Terminais = criarTerminais({ spawn: pty.spawn, aoEvento: (e) => servidor?.aoEvento(e), aoEsquecer: (id) => canal?.esquecer(id) })
  servidor = criarServidor({ pipe, token: 'segredo', identidade: { pid: 77, iniciadoEm: 1, geracao: 'g1', pasta: 'C:/g1' }, terminais, esperaDoOlaMs, canal, capacidades: opcoes.capacidades })
  await servidor.iniciar()
  await canal?.iniciar()
  const registro = { servidor, sockets: [] as Socket[], canal }
  abertos.push(registro)
  return { pipe, pty, servidor, terminais, registro, canal }
}

/** Como o agente fala com o canal (gancho.cjs, canal.mjs): uma linha e a resposta até o fim da conexão. */
function mandarAoCanal(caminho: string, mensagem: Record<string, unknown>): { resposta: Promise<Record<string, unknown>>; desistir(): void } {
  const s = connect(caminho, () => s.write(linha(mensagem)))
  let resto = ''
  s.setEncoding('utf8')
  s.on('data', (c: string) => (resto += c))
  const resposta = new Promise<Record<string, unknown>>((resolve, reject) => {
    s.on('end', () => resolve(JSON.parse(resto)))
    s.on('error', reject)
  })
  return { resposta, desistir: () => s.destroy() }
}

/** Cliente cru: manda linhas e junta tudo o que chega, para o teste conferir a ordem. */
async function cliente(pipe: string, registro: { sockets: Socket[] }) {
  const socket = connect(pipe)
  registro.sockets.push(socket)
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('error', reject)
  })
  socket.setEncoding('utf8')
  const recebidas: Record<string, unknown>[] = []
  const separar = criarSeparadorDeLinhas()
  let fechou = false
  socket.on('data', (p: string) => {
    for (const l of separar(p) ?? []) recebidas.push(lerLinha(l) ?? {})
  })
  socket.on('close', () => (fechou = true))
  socket.on('error', () => undefined)
  let n = 0
  const ate = async <T,>(condicao: () => T | undefined, ms = 2_000): Promise<T> => {
    const inicio = Date.now()
    for (;;) {
      const v = condicao()
      if (v !== undefined) return v
      if (Date.now() - inicio > ms) throw new Error('não chegou')
      await new Promise((r) => setTimeout(r, 5))
    }
  }
  return {
    recebidas,
    fechou: () => fechou,
    enviar: (m: Record<string, unknown>) => socket.write(linha(m)),
    cru: (texto: string) => socket.write(texto),
    async pedir(t: string, campos: Record<string, unknown> = {}) {
      n += 1
      const meu = n
      socket.write(linha({ t, n: meu, ...campos }))
      return ate(() => recebidas.find((m) => m.re === meu))
    },
    async ola(token = 'segredo', protocolo = PROTOCOLO) {
      socket.write(linha({ t: 'ola', protocolo, token }))
      return ate(() => recebidas.find((m) => m.t === 'ola'))
    },
    ate,
    fechar: () => socket.destroy()
  }
}

const pedidoDeAbrir = (id = 'T-00000001') => ({ id, arquivo: 'C:/cmd.exe', argumentos: [], pasta: 'C:/p', env: {}, cols: 40, rows: 6 })

describe('pipe de controle do serviço (Decisões 90 e 91)', () => {
  it('aperto de mão: com o token certo responde a versão, a identidade e as capacidades', async () => {
    const { pipe, registro } = await montar()
    const c = await cliente(pipe, registro)
    expect(await c.ola()).toEqual({ t: 'ola', ok: true, protocolo: PROTOCOLO, servico: { pid: 77, iniciadoEm: 1, geracao: 'g1', pasta: 'C:/g1' }, capacidades: ['terminais', 'digitar-linha'] })
  })

  it('token errado: recusa e fecha a conexão', async () => {
    const { pipe, registro, servidor } = await montar()
    const c = await cliente(pipe, registro)
    expect(await c.ola('outro')).toEqual({ t: 'ola', ok: false, motivo: 'token recusado' })
    await c.ate(() => (c.fechou() ? true : undefined))
    expect(servidor.temCliente()).toBe(false)
  })

  it('antes do aperto de mão só o ola; sem ele no prazo a conexão fecha', async () => {
    const { pipe, registro } = await montar(50)
    const a = await cliente(pipe, registro)
    a.enviar({ t: 'listar', n: 1 })
    await a.ate(() => (a.fechou() ? true : undefined))
    const b = await cliente(pipe, registro)
    await b.ate(() => (b.fechou() ? true : undefined))
    expect(a.recebidas.concat(b.recebidas)).toEqual([])
  })

  it('JSON inválido fecha a conexão', async () => {
    const { pipe, registro } = await montar()
    const c = await cliente(pipe, registro)
    await c.ola()
    c.cru('isto não é json\n')
    await c.ate(() => (c.fechou() ? true : undefined))
  })

  it('outro protocolo: aceita o ola e passa a atender só o núcleo (AT-S11)', async () => {
    const { pipe, registro, terminais } = await montar()
    terminais.abrir(pedidoDeAbrir())
    const c = await cliente(pipe, registro)
    expect(await c.ola('segredo', 99)).toMatchObject({ ok: true, protocolo: PROTOCOLO })
    expect(await c.pedir('abrir', pedidoDeAbrir('T-00000002'))).toEqual({ re: 1, ok: false, motivo: 'protocolo diferente: só o núcleo' })
    expect(await c.pedir('retrato', { id: 'T-00000001' })).toMatchObject({ ok: false, motivo: 'protocolo diferente: só o núcleo' })
    expect(await c.pedir('listar')).toMatchObject({ ok: true, terminais: [{ id: 'T-00000001', vivo: true }] })
    expect(await c.pedir('encerrarTodos')).toEqual({ re: 4, ok: true, encerrados: 1 })
    expect(terminais.listar()).toEqual([])
  })

  it('um cliente por vez: o novo assume, o anterior recebe "substituido" e é fechado', async () => {
    const { pipe, registro } = await montar()
    const a = await cliente(pipe, registro)
    await a.ola()
    const b = await cliente(pipe, registro)
    await b.ola()
    await a.ate(() => (a.fechou() ? true : undefined))
    expect(a.recebidas.at(-1)).toEqual({ t: 'substituido' })
    expect(await b.pedir('listar')).toMatchObject({ ok: true, terminais: [] })
  })

  it('operação desconhecida recebe ok: false; campos desconhecidos são ignorados', async () => {
    const { pipe, registro } = await montar()
    const c = await cliente(pipe, registro)
    await c.ola()
    expect(await c.pedir('voar', { asas: 2 })).toEqual({ re: 1, ok: false, motivo: 'operação desconhecida' })
    expect(await c.pedir('listar', { extra: true })).toMatchObject({ ok: true })
  })

  it('abrir: a conexão acompanha desde a posição 0; escrever e redimensionar não têm resposta', async () => {
    const { pipe, registro, pty } = await montar()
    const c = await cliente(pipe, registro)
    await c.ola()
    expect(await c.pedir('abrir', pedidoDeAbrir())).toEqual({ re: 1, ok: true, pid: 4001 })
    expect(await c.pedir('abrir', pedidoDeAbrir())).toMatchObject({ ok: false, motivo: 'este terminal já existe no serviço' })
    expect(await c.pedir('abrir', { ...pedidoDeAbrir('T-00000009'), argumentos: 'x' })).toMatchObject({ ok: false, motivo: 'argumentos inválidos' })
    pty.controles[0].produzir('oi')
    c.enviar({ t: 'escrever', id: 'T-00000001', dados: 'dir\r' })
    c.enviar({ t: 'redimensionar', id: 'T-00000001', cols: 50, rows: 10 })
    await c.ate(() => c.recebidas.find((m) => m.t === 'redimensionado'))
    expect(pty.controles[0].escritas).toEqual(['dir\r'])
    expect(c.recebidas.filter((m) => m.t)).toEqual([
      { t: 'ola', ok: true, protocolo: 1, servico: { pid: 77, iniciadoEm: 1, geracao: 'g1', pasta: 'C:/g1' }, capacidades: ['terminais', 'digitar-linha'] },
      { t: 'saida', id: 'T-00000001', de: 0, dados: 'oi' },
      { t: 'redimensionado', id: 'T-00000001', em: 2, cols: 50, rows: 10 }
    ])
  })

  it('cliente some e volta: o novo pede o retrato com acompanhar e recebe a saída a partir de `ate`, sem buraco nem repetição', async () => {
    const { pipe, registro, terminais, pty } = await montar()
    const a = await cliente(pipe, registro)
    await a.ola()
    await a.pedir('abrir', pedidoDeAbrir())
    pty.controles[0].produzir('antes\r\n')
    a.fechar()
    // Com o app fora, o processo segue e a tela continua sendo escrita no serviço.
    pty.controles[0].produzir('durante\r\n')
    const b = await cliente(pipe, registro)
    await b.ola()
    expect(await b.pedir('listar')).toMatchObject({ terminais: [{ id: 'T-00000001', pid: 4001, vivo: true }] })
    // Pedido e saída na mesma volta: o pedaço que chega enquanto o retrato é tirado vem depois da resposta.
    b.enviar({ t: 'retrato', n: 9, id: 'T-00000001', acompanhar: true })
    await new Promise((r) => setTimeout(r, 20))
    pty.controles[0].produzir('depois')
    const r = (await b.ate(() => b.recebidas.find((m) => m.re === 9))) as { texto: string; ate: number }
    expect(r.texto).toContain('antes')
    expect(r.texto).toContain('durante')
    const saidas = await b.ate(() => {
      const s = b.recebidas.filter((m) => m.t === 'saida')
      return s.length ? s : undefined
    })
    expect(saidas[0]).toMatchObject({ de: r.ate })
    expect(saidas.map((s) => s.dados).join('')).toBe('depois')
    // As mensagens chegam na ordem: a resposta antes da saída que veio depois do corte.
    expect(b.recebidas.findIndex((m) => m.re === 9)).toBeLessThan(b.recebidas.findIndex((m) => m.t === 'saida'))
    expect(terminais.vivos()).toBe(1)
  })

  it('o processo sai com o cliente fora: listar traz código e hora; retrato ainda responde; esquecer remove; vivo não se esquece (AT-S07)', async () => {
    const { pipe, registro, pty, terminais } = await montar()
    const a = await cliente(pipe, registro)
    await a.ola()
    await a.pedir('abrir', pedidoDeAbrir())
    expect(await a.pedir('esquecer', { id: 'T-00000001' })).toMatchObject({ ok: false, motivo: 'o terminal está vivo' })
    a.fechar()
    pty.controles[0].produzir('última')
    pty.controles[0].sair(7)
    const b = await cliente(pipe, registro)
    await b.ola()
    const lista = (await b.pedir('listar')) as { terminais: { vivo: boolean; codigo: number; saiuEm: number }[] }
    expect(lista.terminais[0]).toMatchObject({ vivo: false, codigo: 7 })
    expect(lista.terminais[0].saiuEm).toBeGreaterThan(0)
    expect(await b.pedir('retrato', { id: 'T-00000001' })).toMatchObject({ ok: true, vivo: false, codigo: 7 })
    expect(await b.pedir('esquecer', { id: 'T-00000001' })).toMatchObject({ ok: true })
    expect(terminais.listar()).toEqual([])
    expect(await b.pedir('retrato', { id: 'T-00000001' })).toMatchObject({ ok: false, motivo: 'terminal desconhecido' })
  })

  it('o evento saiu chega a quem acompanha; encerrar pede o fim e encerrarTodos responde com a contagem', async () => {
    const { pipe, registro } = await montar()
    const c = await cliente(pipe, registro)
    await c.ola()
    await c.pedir('abrir', pedidoDeAbrir('T-00000001'))
    await c.pedir('abrir', pedidoDeAbrir('T-00000002'))
    expect(await c.pedir('encerrar', { id: 'T-00000001' })).toMatchObject({ ok: true })
    await c.ate(() => c.recebidas.find((m) => m.t === 'saiu' && m.id === 'T-00000001'))
    expect(await c.pedir('encerrar', { id: 'T-nada' })).toMatchObject({ ok: false })
    expect(await c.pedir('encerrarTodos')).toMatchObject({ ok: true, encerrados: 1 })
    expect(c.recebidas.filter((m) => m.t === 'saiu').map((m) => m.id)).toEqual(['T-00000001', 'T-00000002'])
  })

  it('com o canal: declara as três capacidades; abrir com canal põe a ficha do serviço no ambiente, por cima da do app (Decisão 98)', async () => {
    const { pipe, registro, pty, canal } = await montar(undefined, { canal: true })
    const c = await cliente(pipe, registro)
    expect(await c.ola()).toMatchObject({ capacidades: ['terminais', 'canal', 'digitar-linha'] })
    const r = (await c.pedir('abrir', { ...pedidoDeAbrir(), env: { PATH: 'p', ORQ_APP_CANAL: 'do-app', ORQ_APP_FICHA: 'do-app' }, canal: true })) as { canal: { caminho: string; ficha: string } }
    expect(r).toMatchObject({ ok: true, pid: 4001, canal: { caminho: canal?.caminho, ficha: expect.stringMatching(/^[0-9a-f]{48}$/) } })
    expect(pty.controles[0].env).toEqual({ PATH: 'p', ORQ_APP_CANAL: canal?.caminho, ORQ_APP_TERMINAL: 'T-00000001', ORQ_APP_FICHA: r.canal.ficha })
    expect(await c.pedir('ambiente', { id: 'T-00000001' })).toMatchObject({ ok: true, ORQ_APP_CANAL: canal?.caminho, ORQ_APP_TERMINAL: 'T-00000001', ORQ_APP_FICHA: r.canal.ficha })
    expect(await c.pedir('listar')).toMatchObject({ terminais: [{ id: 'T-00000001', canal: true }] })
    // Sem canal pedido: o ambiente do app vai como veio, e o terminal não aparece com o canal do serviço.
    await c.pedir('abrir', { ...pedidoDeAbrir('T-00000002'), env: { ORQ_APP_FICHA: 'do-app' } })
    expect(pty.controles[1].env).toEqual({ ORQ_APP_FICHA: 'do-app' })
    expect(await c.pedir('ambiente', { id: 'T-00000002' })).toMatchObject({ ok: false })
    expect(((await c.pedir('listar')) as { terminais: Record<string, unknown>[] }).terminais[1]).not.toHaveProperty('canal')
    // Id que já existe: recusado sem trocar a ficha de quem já tem.
    expect(await c.pedir('abrir', { ...pedidoDeAbrir(), canal: true })).toMatchObject({ ok: false, motivo: 'este terminal já existe no serviço' })
    expect(canal?.ambiente('T-00000001')?.ORQ_APP_FICHA).toBe(r.canal.ficha)
    // Saiu e foi esquecido: a ficha deixa de valer.
    pty.controles[0].sair(0)
    expect(await c.pedir('esquecer', { id: 'T-00000001' })).toMatchObject({ ok: true })
    expect(canal?.tem('T-00000001')).toBe(false)
  })

  it('canalEntregar: o guardado com o app fora vem antes da resposta, em ordem; depois, ao vivo; canalRecebido esvazia a fila', async () => {
    const { pipe, registro, canal } = await montar(undefined, { canal: true })
    const a = await cliente(pipe, registro)
    await a.ola()
    const { canal: doTerminal } = (await a.pedir('abrir', { ...pedidoDeAbrir(), canal: true })) as { canal: { caminho: string; ficha: string } }
    a.fechar()
    const gancho = (n: number) => mandarAoCanal(doTerminal.caminho, { tipo: 'gancho', terminal: 'T-00000001', ficha: doTerminal.ficha, evento: { n } }).resposta
    expect(await gancho(1)).toEqual({ ok: true })
    expect(await gancho(2)).toEqual({ ok: true })
    const b = await cliente(pipe, registro)
    await b.ola()
    const entrega = await b.pedir('canalEntregar')
    expect(entrega).toMatchObject({ ok: true, perdidos: {}, ate: 2 })
    const canais = b.recebidas.filter((m) => m.t === 'canal')
    expect(canais.map((m) => [m.seq, (m.corpo as { evento: unknown }).evento])).toEqual([
      [1, { n: 1 }],
      [2, { n: 2 }]
    ])
    expect(b.recebidas.indexOf(canais[1])).toBeLessThan(b.recebidas.indexOf(entrega))
    expect(await gancho(3)).toEqual({ ok: true })
    await b.ate(() => b.recebidas.find((m) => m.t === 'canal' && m.seq === 3))
    expect(canal?.pendentes()).toBe(3)
    b.enviar({ t: 'canalRecebido', ate: 3 })
    await b.ate(() => (canal?.pendentes() === 0 ? true : undefined))
  })

  it('comando: o app responde por comandoResposta; outro app que assume faz o com efeito receber "o app reiniciou" (M18)', async () => {
    const { pipe, registro } = await montar(undefined, { canal: true })
    const a = await cliente(pipe, registro)
    await a.ola()
    const { canal: doTerminal } = (await a.pedir('abrir', { ...pedidoDeAbrir(), canal: true })) as { canal: { caminho: string; ficha: string } }
    await a.pedir('canalEntregar')
    const listar = mandarAoCanal(doTerminal.caminho, { tipo: 'worker', comando: 'listar', task: 'x', terminal: 'T-00000001', ficha: doTerminal.ficha })
    const pedido = await a.ate(() => a.recebidas.find((m) => m.t === 'comando'))
    expect(pedido).toMatchObject({ seq: 1, terminal: 'T-00000001', corpo: { comando: 'listar', task: 'x' }, recebidoEm: expect.any(Number) })
    expect(JSON.stringify(pedido)).not.toContain(doTerminal.ficha)
    a.enviar({ t: 'comandoResposta', seq: 1, ok: true, resultado: [{ id: 'T-0000beef' }] })
    expect(await listar.resposta).toEqual({ ok: true, resultado: [{ id: 'T-0000beef' }] })

    const abrir = mandarAoCanal(doTerminal.caminho, { tipo: 'worker', comando: 'abrir', task: 'x', terminal: 'T-00000001', ficha: doTerminal.ficha })
    await a.ate(() => a.recebidas.find((m) => m.t === 'comando' && m.seq === 2))
    const b = await cliente(pipe, registro)
    await b.ola()
    expect(await abrir.resposta).toEqual({ ok: false, motivo: MOTIVO_APP_REINICIOU })
    await b.pedir('canalEntregar')
    expect(b.recebidas.filter((m) => m.t === 'comando')).toEqual([])
  })

  it('digitarLinha: a sequência termina no serviço mesmo com o cliente fechado logo depois do pedido (Decisão 100, AT-S24)', async () => {
    const { pipe, registro, pty } = await montar()
    const a = await cliente(pipe, registro)
    await a.ola()
    await a.pedir('abrir', pedidoDeAbrir())
    a.enviar({ t: 'digitarLinha', n: 50, id: 'T-00000001', texto: 'Worker parou.', depois: 'rascunho' })
    await a.ate(() => (pty.controles[0].escritas.length ? true : undefined))
    a.fechar()
    await a.ate(() => (pty.controles[0].escritas.length === 3 ? true : undefined), 3_000)
    expect(pty.controles[0].escritas).toEqual(['Worker parou.', '\r', 'rascunho'])
    const b = await cliente(pipe, registro)
    await b.ola()
    expect(await b.pedir('digitarLinha', { id: 'T-00000001', texto: 'outro' })).toMatchObject({ ok: true })
    expect(pty.controles[0].escritas.slice(3)).toEqual(['outro', '\r'])
    expect(await b.pedir('digitarLinha', { id: 'T-nada', texto: 'x' })).toMatchObject({ ok: false, motivo: 'terminal desconhecido' })
  }, 10_000)

  it('serviço sem a capacidade canal (como o da onda 1): abrir ignora o pedido de canal, e canalEntregar é desconhecida (M22)', async () => {
    const { pipe, registro, pty } = await montar(undefined, { canal: true, capacidades: ['terminais'] })
    const c = await cliente(pipe, registro)
    expect(await c.ola()).toMatchObject({ capacidades: ['terminais'] })
    expect(await c.pedir('abrir', { ...pedidoDeAbrir(), env: { ORQ_APP_FICHA: 'do-app' }, canal: true })).toEqual({ re: 1, ok: true, pid: 4001 })
    expect(pty.controles[0].env).toEqual({ ORQ_APP_FICHA: 'do-app' })
    expect(await c.pedir('canalEntregar')).toMatchObject({ ok: false, motivo: 'operação desconhecida' })
    expect(await c.pedir('digitarLinha', { id: 'T-00000001', texto: 'x' })).toMatchObject({ ok: false, motivo: 'operação desconhecida' })
  })

  it('pipe ocupado: um segundo servidor no mesmo nome não escuta (EADDRINUSE)', async () => {
    const { pipe } = await montar()
    const segundo = criarServidor({ pipe, token: 'x', identidade: { pid: 1, iniciadoEm: 1, geracao: 'g', pasta: '' }, terminais: criarTerminais({ spawn: ptyFalso().spawn, aoEvento: () => undefined }) })
    await expect(segundo.iniciar()).rejects.toMatchObject({ code: 'EADDRINUSE' })
  })
})
