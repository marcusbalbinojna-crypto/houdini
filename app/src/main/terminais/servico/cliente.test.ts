import { randomBytes } from 'node:crypto'
import { type Server, createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { criarSeparadorDeLinhas, lerLinha, linha } from '../../../servico/protocolo'
import { type Servidor, criarServidor } from '../../../servico/servidor'
import { type ProcessoPty, type PtySpawn, criarTerminais } from '../../../servico/terminais'
import { criarEspelho } from '../espelho'
import { criarGerente } from '../gerente'
import { type Conexao, FalhaDeConexao, LIMITE_DO_LISTAR_MS, conectar, criarClienteDoServico } from './cliente'

const limpar: (() => unknown)[] = []
afterEach(async () => {
  for (const f of limpar.splice(0).reverse()) await f()
})

const pipeNovo = () => `\\\\.\\pipe\\houdini-teste-cliente-${randomBytes(6).toString('hex')}`
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function ate<T>(condicao: () => T | undefined | null | false, ms = 2_000): Promise<T> {
  const inicio = Date.now()
  for (;;) {
    const v = condicao()
    if (v) return v
    if (Date.now() - inicio > ms) throw new Error('não aconteceu')
    await pausa(5)
  }
}

function ptyFalso() {
  const controles: { produzir(d: string): void; sair(c: number): void; escritas: string[]; tamanhos: [number, number][]; opcoes: Record<string, unknown> }[] = []
  const spawn = (_a: string, _b: string[], opcoes: Record<string, unknown>): ProcessoPty => {
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const c = { produzir: (d: string) => aoDado(d), sair: (n: number) => aoSair({ exitCode: n }), escritas: [] as string[], tamanhos: [] as [number, number][], opcoes }
    controles.push(c)
    return { pid: 7000 + controles.length, onData: (o) => (aoDado = o), onExit: (o) => (aoSair = o), write: (d) => c.escritas.push(d), resize: (x, y) => c.tamanhos.push([x, y]), kill: () => c.sair(1) }
  }
  return { spawn: spawn as unknown as PtySpawn, controles }
}

async function servico(identidade = { pid: 55, iniciadoEm: 9, geracao: 'g', pasta: 'C:/g' }) {
  const pipe = pipeNovo()
  const pty = ptyFalso()
  let s: Servidor | null = null
  const terminais = criarTerminais({ spawn: pty.spawn, aoEvento: (e) => s?.aoEvento(e) })
  s = criarServidor({ pipe, token: 'tk', identidade, terminais })
  await s.iniciar()
  const servidor = s
  limpar.push(() => servidor.fechar())
  return { pipe, pty, terminais, servidor }
}

async function conexao(pipe: string, token = 'tk'): Promise<Conexao> {
  const c = await conectar(pipe, token)
  limpar.push(() => c.fechar())
  return c
}

function gerenteCom(spawn: ReturnType<typeof criarClienteDoServico>['spawn']) {
  const saidas: string[] = []
  const encerrados: [string, number][] = []
  const g = criarGerente({ spawn, aoProduzir: (_, d) => saidas.push(d), aoEncerrar: (id, c) => encerrados.push([id, c]), ambiente: { PATH: 'p' } })
  return { g, saidas, encerrados }
}

const pedido = (id: string) => ({ id, comando: 'C:/Windows/System32/cmd.exe', argumentos: [], pasta: 'C:/p', cols: 80, rows: 24, variaveis: { ORQ_APP_TERMINAL: id } })

describe('conexão com o serviço', () => {
  it('pipe que não existe: recusada (parte da prova de ausência)', async () => {
    await expect(conectar(pipeNovo(), 'x')).rejects.toMatchObject({ tipo: 'recusada' })
  })

  it('token errado: o serviço recusa e a falha diz isso', async () => {
    const { pipe } = await servico()
    const erro = await conectar(pipe, 'errado').catch((e) => e)
    expect(erro).toBeInstanceOf(FalhaDeConexao)
    expect(erro).toMatchObject({ tipo: 'token' })
  })

  it('aperto de mão aceito traz a identidade e as capacidades', async () => {
    const { pipe } = await servico()
    const c = await conexao(pipe)
    expect(c.ola).toMatchObject({ protocolo: 1, servico: { pid: 55, iniciadoEm: 9, geracao: 'g' }, capacidades: ['terminais'] })
    expect(c.soNucleo).toBe(false)
  })
})

describe('processo remoto (Decisão 93)', () => {
  it('abre no serviço com o ambiente que o gerente montou; saída, escrita, tamanho e fim passam pelo pipe', async () => {
    const { pipe, pty, terminais } = await servico()
    const c = await conexao(pipe)
    const cliente = criarClienteDoServico({ conexao: async () => c })
    const { g, saidas, encerrados } = gerenteCom(cliente.spawn)
    g.abrir({ ...pedido('T-00000001'), spawn: cliente.spawn })
    // Escrita feita antes do abrir chegar ao serviço vai depois dele, na ordem.
    g.escrever('T-00000001', 'dir\r')
    await ate(() => pty.controles[0]?.escritas.length)
    expect(pty.controles[0].opcoes).toMatchObject({ cwd: 'C:/p', env: { PATH: 'p', TERM: 'xterm-256color', ORQ_APP_TERMINAL: 'T-00000001' } })
    expect(pty.controles[0].escritas).toEqual(['dir\r'])
    expect(g.remoto('T-00000001')).toBe(true)
    await ate(() => g.pid('T-00000001'))
    expect(g.pid('T-00000001')).toBe(7001)
    pty.controles[0].produzir('olá')
    await ate(() => saidas.length)
    expect(saidas).toEqual(['olá'])
    expect(await g.espelho('T-00000001')?.linhas()).toContain('olá')
    g.redimensionar('T-00000001', 100, 30)
    await ate(() => pty.controles[0].tamanhos.length)
    await ate(() => g.espelho('T-00000001')?.tamanho().cols === 100)
    g.encerrar('T-00000001')
    await ate(() => encerrados.length)
    expect(encerrados).toEqual([['T-00000001', 1]])
    // O app tem a tela: o serviço esquece o registro.
    await ate(() => terminais.listar().length === 0)
  })

  it('espera a conexão ficar pronta (serviço subindo) e então abre', async () => {
    const { pipe, pty } = await servico()
    let liberar: (c: Conexao) => void = () => undefined
    const pronta = new Promise<Conexao>((r) => (liberar = r))
    const cliente = criarClienteDoServico({ conexao: () => pronta })
    const { g } = gerenteCom(cliente.spawn)
    g.abrir({ ...pedido('T-00000001'), spawn: cliente.spawn })
    g.escrever('T-00000001', 'cedo')
    await pausa(30)
    expect(pty.controles).toHaveLength(0)
    liberar(await conexao(pipe))
    await ate(() => pty.controles[0]?.escritas.length)
    expect(pty.controles[0].escritas).toEqual(['cedo'])
  })

  it('falha ao abrir vira saída -1 com o motivo na tela do terminal', async () => {
    const cliente = criarClienteDoServico({ conexao: () => Promise.reject(new Error('a pasta do serviço não monta')) })
    const { g, encerrados } = gerenteCom(cliente.spawn)
    g.abrir({ ...pedido('T-00000001'), spawn: cliente.spawn })
    await ate(() => encerrados.length)
    expect(encerrados).toEqual([['T-00000001', -1]])
    expect((await g.espelho('T-00000001')?.linhas())?.join('\n')).toContain('não consegui abrir: a pasta do serviço não monta')
  })

  it('reanexar: o retrato vira a tela local e a saída continua a partir dele, sem buraco nem repetição (AT-S01, integração em processo)', async () => {
    const { pipe, pty, terminais } = await servico()
    terminais.abrir({ id: 'T-00000001', arquivo: 'C:/cmd.exe', argumentos: [], pasta: 'C:/p', env: {}, cols: 60, rows: 10 })
    for (let i = 0; i < 40; i += 1) pty.controles[0].produzir(`com o app fora ${i}\r\n`)
    const c = await conexao(pipe)
    const cliente = criarClienteDoServico({ conexao: async () => c })
    const { g, saidas } = gerenteCom(cliente.spawn)
    const pedidoDoReanexo = cliente.reanexar('T-00000001')
    pty.controles[0].produzir('enquanto reanexa\r\n')
    const r = await pedidoDoReanexo
    expect(r).toMatchObject({ cols: 60, rows: 10, vivo: true })
    g.reanexar(r)
    pty.controles[0].produzir('depois')
    await ate(() => saidas.join('').includes('depois'))
    const doServico = await terminais.retrato('T-00000001')
    const local = await g.espelho('T-00000001')?.retratoComPosicao()
    expect(local).toEqual({ texto: doServico.texto, ate: doServico.ate, cols: 60, rows: 10 })
    expect(local?.texto).toContain('com o app fora 0')
    g.escrever('T-00000001', 'x')
    await ate(() => pty.controles[0].escritas.length)
  })

  it('reanexar um terminal que saiu entre o listar e o retrato: sai em seguida com o código guardado', async () => {
    const { pipe, pty, terminais } = await servico()
    terminais.abrir({ id: 'T-00000001', arquivo: 'C:/cmd.exe', argumentos: [], pasta: 'C:/p', env: {}, cols: 60, rows: 10 })
    pty.controles[0].sair(4)
    const cliente = criarClienteDoServico({ conexao: async () => conexao(pipe) })
    const { g, encerrados } = gerenteCom(cliente.spawn)
    const r = await cliente.reanexar('T-00000001')
    expect(r.vivo).toBe(false)
    g.reanexar(r)
    await ate(() => encerrados.length)
    expect(encerrados).toEqual([['T-00000001', 4]])
  })

  it('o serviço cai com o app aberto: cada processo sai com -1 e o app é avisado de quais', async () => {
    const { pipe, servidor } = await servico()
    const caidos: string[][] = []
    const c = await conexao(pipe)
    const cliente = criarClienteDoServico({ conexao: async () => c, reconectar: async () => 'caiu', aoCair: (ids) => caidos.push(ids) })
    const { g, encerrados } = gerenteCom(cliente.spawn)
    g.abrir({ ...pedido('T-00000001'), spawn: cliente.spawn })
    await ate(() => g.pid('T-00000001'))
    await servidor.fechar()
    await ate(() => encerrados.length)
    expect(encerrados).toEqual([['T-00000001', -1]])
    expect(caidos).toEqual([['T-00000001']])
  })

  it('a conexão cai e a reconexão não prova nada (serviço vivo e mudo): ninguém sai com -1; fica sem contato até religar (achado 2)', async () => {
    const { pipe, servidor, pty } = await servico()
    const caidos: string[][] = []
    const semContato: [string[], string][] = []
    const c = await conexao(pipe)
    const cliente = criarClienteDoServico({
      conexao: async () => c,
      reconectar: async () => ({ inalcancavel: 'o serviço não respondeu ao aperto de mão' }),
      aoCair: (ids) => caidos.push(ids),
      aoPerderContato: (ids, motivo) => semContato.push([ids, motivo])
    })
    const { g, encerrados, saidas } = gerenteCom(cliente.spawn)
    g.abrir({ ...pedido('T-00000001'), spawn: cliente.spawn })
    await ate(() => g.pid('T-00000001'))
    c.fechar()
    await ate(() => semContato.length)
    await pausa(50)
    expect(semContato).toEqual([[['T-00000001'], 'o serviço não respondeu ao aperto de mão']])
    expect([encerrados, caidos]).toEqual([[], []])
    expect(g.vivo('T-00000001')).toBe(true)
    // "Tentar de novo": o mesmo serviço responde; o retrato volta e a saída continua.
    pty.controles[0].produzir('enquanto estava sem contato\r\n')
    await cliente.religar(await conexao(pipe))
    pty.controles[0].produzir('depois de religar')
    await ate(() => saidas.join('').includes('depois de religar'))
    expect((await g.espelho('T-00000001')?.linhas())?.join('\n')).toContain('enquanto estava sem contato')
    expect(encerrados).toEqual([])
    await servidor.fechar()
  })

  it('sem como conferir a queda (sem reconectar) ou com erro ao conferir: dúvida, nunca saída -1', async () => {
    const { pipe } = await servico()
    for (const reconectar of [undefined, async (): Promise<never> => Promise.reject(new Error('tasklist falhou'))]) {
      const semContato: string[] = []
      const c = await conexao(pipe)
      const cliente = criarClienteDoServico({ conexao: async () => c, ...(reconectar ? { reconectar } : {}), aoPerderContato: (_ids, motivo) => semContato.push(motivo) })
      const { g, encerrados } = gerenteCom(cliente.spawn)
      const id = reconectar ? 'T-00000002' : 'T-00000001'
      g.abrir({ ...pedido(id), spawn: cliente.spawn })
      await ate(() => g.pid(id))
      c.fechar()
      await ate(() => semContato.length)
      expect(encerrados).toEqual([])
    }
  })

  it('"cair" depois da dúvida (provou-se que o serviço se foi): aí sim cada processo sai com -1', async () => {
    const { pipe } = await servico()
    const caidos: string[][] = []
    const c = await conexao(pipe)
    const cliente = criarClienteDoServico({ conexao: async () => c, reconectar: async () => ({ inalcancavel: 'mudo' }), aoCair: (ids) => caidos.push(ids) })
    const { g, encerrados } = gerenteCom(cliente.spawn)
    g.abrir({ ...pedido('T-00000001'), spawn: cliente.spawn })
    await ate(() => g.pid('T-00000001'))
    c.fechar()
    await pausa(50)
    expect(encerrados).toEqual([])
    cliente.cair()
    await ate(() => encerrados.length)
    expect(encerrados).toEqual([['T-00000001', -1]])
    expect(caidos).toEqual([['T-00000001']])
  })

  it('um serviço que aceita o aperto de mão e para de responder não trava o listar (limite de tempo)', async () => {
    const pipe = pipeNovo()
    const mudo: Server = createServer((s) => {
      s.setEncoding('utf8')
      s.on('error', () => undefined)
      s.once('data', () => s.write(linha({ t: 'ola', ok: true, protocolo: 1, servico: { pid: 1, iniciadoEm: 1, geracao: 'g', pasta: '' }, capacidades: ['terminais'] })))
    })
    await new Promise<void>((r) => mudo.listen(pipe, r))
    limpar.push(() => new Promise((r) => mudo.close(r)))
    const c = await conexao(pipe)
    const cliente = criarClienteDoServico({ conexao: async () => c })
    const inicio = Date.now()
    const erro = await cliente.listar().catch((e) => e)
    expect(erro).toBeInstanceOf(FalhaDeConexao)
    expect(Date.now() - inicio).toBeLessThan(LIMITE_DO_LISTAR_MS + 2_000)
  }, LIMITE_DO_LISTAR_MS + 5_000)

  it('a conexão cai e o mesmo serviço responde: refaz o retrato e a tela continua (Decisão 93, reconexão)', async () => {
    const { pipe, pty } = await servico()
    const primeira = await conexao(pipe)
    const cliente = criarClienteDoServico({ conexao: async () => primeira, reconectar: async () => conexao(pipe) })
    const { g, saidas, encerrados } = gerenteCom(cliente.spawn)
    g.abrir({ ...pedido('T-00000001'), spawn: cliente.spawn })
    await ate(() => g.pid('T-00000001'))
    pty.controles[0].produzir('antes\r\n')
    await ate(() => saidas.length)
    // Outro cliente (a linha de comando, por exemplo) assume o pipe; o app reconecta.
    const intrusa = await conexao(pipe)
    pty.controles[0].produzir('no intervalo\r\n')
    intrusa.fechar()
    await ate(() => primeira.aberta() === false)
    await pausa(50)
    pty.controles[0].produzir('depois')
    await ate(async () => (await g.espelho('T-00000001')?.linhas())?.join('\n').includes('depois'), 2_000)
    const tela = (await g.espelho('T-00000001')?.linhas())?.join('\n') ?? ''
    expect(tela).toContain('antes')
    expect(tela).toContain('no intervalo')
    expect(encerrados).toEqual([])
  })
})

describe('serviço de outro protocolo (AT-S11, Decisão 91)', () => {
  /** Serviço falso que responde ao aperto de mão com o protocolo 2 e só atende o núcleo. */
  async function servicoFalso() {
    const pipe = pipeNovo()
    const vivos = [{ id: 'T-00000001', pid: 9, vivo: true, cols: 80, rows: 24, abertoEm: 1, saiuEm: null, codigo: null, campoNovo: 'x' }]
    const servidor: Server = createServer((s) => {
      s.setEncoding('utf8')
      const separar = criarSeparadorDeLinhas()
      s.on('error', () => undefined)
      s.on('data', (p: string) => {
        for (const l of separar(p) ?? []) {
          const m = lerLinha(l) ?? {}
          if (m.t === 'ola') s.write(linha({ t: 'ola', ok: true, protocolo: 2, servico: { pid: 9, iniciadoEm: 1, geracao: 'futura', pasta: 'C:/f' }, capacidades: ['terminais', 'tele'] }))
          else if (m.t === 'listar') s.write(linha({ re: m.n, ok: true, terminais: vivos }))
          else if (m.t === 'encerrarTodos') s.write(linha({ re: m.n, ok: true, encerrados: vivos.splice(0).length }))
          else s.write(linha({ re: m.n, ok: false, motivo: 'protocolo diferente: só o núcleo' }))
        }
      })
    })
    await new Promise<void>((r) => servidor.listen(pipe, r))
    limpar.push(() => new Promise((r) => servidor.close(r)))
    return { pipe }
  }

  it('lista pelo núcleo, recusa abrir terminal dizendo por quê e consegue encerrar os dele', async () => {
    const { pipe } = await servicoFalso()
    const c = await conexao(pipe)
    expect(c.soNucleo).toBe(true)
    const cliente = criarClienteDoServico({ conexao: async () => c })
    expect(await cliente.listar()).toEqual([{ id: 'T-00000001', pid: 9, vivo: true, cols: 80, rows: 24, abertoEm: 1, saiuEm: null, codigo: null }])
    const { g, encerrados } = gerenteCom(cliente.spawn)
    g.abrir({ ...pedido('T-00000002'), spawn: cliente.spawn })
    await ate(() => encerrados.length)
    expect((await g.espelho('T-00000002')?.linhas())?.join('')).toContain('outra versão (protocolo 2)')
    expect(await cliente.encerrarTodos()).toBe(1)
    expect(await cliente.listar()).toEqual([])
  })
})

describe('espelho do retrato no tamanho do serviço (P7)', () => {
  it('nasce no tamanho do retrato e só redimensiona quando o serviço avisa', async () => {
    const e = criarEspelho(60, 10, { texto: 'x', ate: 1 })
    expect(e.tamanho()).toEqual({ cols: 60, rows: 10 })
    e.descartar()
  })
})
