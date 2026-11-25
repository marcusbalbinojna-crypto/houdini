import { randomBytes } from 'node:crypto'
import { type Socket, connect } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { PROTOCOLO, criarSeparadorDeLinhas, lerLinha, linha } from './protocolo'
import { type Servidor, criarServidor } from './servidor'
import { type ProcessoPty, type Terminais, criarTerminais } from './terminais'

const abertos: { servidor: Servidor; sockets: Socket[] }[] = []
afterEach(async () => {
  for (const a of abertos.splice(0)) {
    for (const s of a.sockets) s.destroy()
    await a.servidor.fechar()
  }
})

function ptyFalso() {
  const controles: { produzir(d: string): void; sair(c: number): void; escritas: string[] }[] = []
  const spawn = (): ProcessoPty => {
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const c = { produzir: (d: string) => aoDado(d), sair: (n: number) => aoSair({ exitCode: n }), escritas: [] as string[] }
    controles.push(c)
    return { pid: 4000 + controles.length, onData: (o) => (aoDado = o), onExit: (o) => (aoSair = o), write: (d) => c.escritas.push(d), resize: () => undefined, kill: () => c.sair(1) }
  }
  return { spawn, controles }
}

async function montar(esperaDoOlaMs?: number) {
  const pipe = `\\\\.\\pipe\\houdini-teste-servidor-${randomBytes(6).toString('hex')}`
  const pty = ptyFalso()
  let servidor: Servidor | null = null
  const terminais: Terminais = criarTerminais({ spawn: pty.spawn, aoEvento: (e) => servidor?.aoEvento(e) })
  servidor = criarServidor({ pipe, token: 'segredo', identidade: { pid: 77, iniciadoEm: 1, geracao: 'g1', pasta: 'C:/g1' }, terminais, esperaDoOlaMs })
  await servidor.iniciar()
  const registro = { servidor, sockets: [] as Socket[] }
  abertos.push(registro)
  return { pipe, pty, servidor, terminais, registro }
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
    expect(await c.ola()).toEqual({ t: 'ola', ok: true, protocolo: PROTOCOLO, servico: { pid: 77, iniciadoEm: 1, geracao: 'g1', pasta: 'C:/g1' }, capacidades: ['terminais'] })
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
      { t: 'ola', ok: true, protocolo: 1, servico: { pid: 77, iniciadoEm: 1, geracao: 'g1', pasta: 'C:/g1' }, capacidades: ['terminais'] },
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

  it('pipe ocupado: um segundo servidor no mesmo nome não escuta (EADDRINUSE)', async () => {
    const { pipe } = await montar()
    const segundo = criarServidor({ pipe, token: 'x', identidade: { pid: 1, iniciadoEm: 1, geracao: 'g', pasta: '' }, terminais: criarTerminais({ spawn: ptyFalso().spawn, aoEvento: () => undefined }) })
    await expect(segundo.iniciar()).rejects.toMatchObject({ code: 'EADDRINUSE' })
  })
})
