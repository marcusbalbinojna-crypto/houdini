import { describe, expect, it } from 'vitest'
import { criarEspelho } from '../main/terminais/espelho'
import type { EventoDoTerminal, PedidoDeAbrir } from './protocolo'
import { type ProcessoPty, criarTerminais } from './terminais'

/** node-pty falso, como o de `gerente.test.ts`: o teste produz saída e encerra. */
function ptyFalso() {
  const controles: { produzir(d: string): void; sair(c: number): void; escritas: string[]; tamanhos: [number, number][]; mortos: number; opcoes: unknown; arquivo: string }[] = []
  let pid = 1000
  const spawn = (arquivo: string, _argumentos: string[], opcoes: unknown): ProcessoPty => {
    if (arquivo === 'C:/nao-existe.exe') throw new Error('File not found: C:/nao-existe.exe')
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const c = { produzir: (d: string) => aoDado(d), sair: (n: number) => aoSair({ exitCode: n }), escritas: [] as string[], tamanhos: [] as [number, number][], mortos: 0, opcoes, arquivo }
    controles.push(c)
    pid += 1
    return {
      pid,
      onData: (o) => (aoDado = o),
      onExit: (o) => (aoSair = o),
      write: (d) => c.escritas.push(d),
      resize: (cols, rows) => c.tamanhos.push([cols, rows]),
      kill: () => {
        c.mortos += 1
        c.sair(1)
      }
    }
  }
  return { spawn, controles }
}

const pedido = (id = 'T-00000001'): PedidoDeAbrir => ({ id, arquivo: 'C:/cmd.exe', argumentos: ['/k'], pasta: 'C:/p', env: { PATH: 'p' }, cols: 40, rows: 6 })

function montar(agora = () => 5_000) {
  const pty = ptyFalso()
  const eventos: EventoDoTerminal[] = []
  const diario: [string, Record<string, unknown> | undefined][] = []
  const t = criarTerminais({ spawn: pty.spawn, aoEvento: (e) => eventos.push(e), agora, registrar: (e, d) => diario.push([e, d]) })
  return { t, pty, eventos, diario }
}

describe('terminais do serviço (Decisões 87 e 92)', () => {
  it('abre com exatamente o ambiente pedido e manda a saída com a posição de cada pedaço', () => {
    const { t, pty, eventos } = montar()
    expect(t.abrir(pedido())).toEqual({ pid: 1001 })
    expect(pty.controles[0].opcoes).toEqual({ name: 'xterm-256color', cols: 40, rows: 6, cwd: 'C:/p', env: { PATH: 'p' } })
    pty.controles[0].produzir('olá')
    pty.controles[0].produzir(' mundo')
    expect(eventos).toEqual([
      { t: 'saida', id: 'T-00000001', de: 0, dados: 'olá' },
      { t: 'saida', id: 'T-00000001', de: 3, dados: ' mundo' }
    ])
    expect(t.listar()).toEqual([{ id: 'T-00000001', pid: 1001, vivo: true, cols: 40, rows: 6, abertoEm: 5_000, saiuEm: null, codigo: null }])
  })

  it('recusa o mesmo id duas vezes; executável que não abre vira erro com o motivo', () => {
    const { t } = montar()
    t.abrir(pedido())
    expect(() => t.abrir(pedido())).toThrow(/já existe/)
    expect(() => t.abrir({ ...pedido('T-00000002'), arquivo: 'C:/nao-existe.exe' })).toThrow(/File not found/)
    expect(t.existe('T-00000002')).toBe(false)
  })

  it('escreve e redimensiona só terminal vivo; o tamanho é limitado e o evento diz em que ponto da saída valeu', () => {
    const { t, pty, eventos } = montar()
    t.abrir(pedido())
    t.escrever('T-00000001', 'dir\r')
    t.escrever('T-nada', 'x')
    pty.controles[0].produzir('abc')
    t.redimensionar('T-00000001', 10, 1000)
    t.redimensionar('T-00000001', 20, 300)
    expect(pty.controles[0].escritas).toEqual(['dir\r'])
    expect(pty.controles[0].tamanhos).toEqual([[20, 300]])
    expect(eventos.at(-1)).toEqual({ t: 'redimensionado', id: 'T-00000001', em: 3, cols: 20, rows: 300 })
  })

  it('retrato cortado no pedido: a saída que chega durante a espera fica de fora e vem nos eventos a partir de `ate`', async () => {
    const { t, pty, eventos } = montar()
    t.abrir(pedido())
    pty.controles[0].produzir('linha 1\r\n')
    const pedidoDoRetrato = t.retrato('T-00000001')
    pty.controles[0].produzir('linha 2')
    const r = await pedidoDoRetrato
    expect(r).toMatchObject({ ate: 9, cols: 40, rows: 6, vivo: true, codigo: null, saiuEm: null })
    expect(r.texto).toContain('linha 1')
    expect(r.texto).not.toContain('linha 2')
    expect(eventos.filter((e) => e.t === 'saida' && e.de >= r.ate)).toEqual([{ t: 'saida', id: 'T-00000001', de: 9, dados: 'linha 2' }])
  })

  it('um espelho nascido do retrato e alimentado pelos eventos seguintes fica igual ao do serviço', async () => {
    const { t, pty, eventos } = montar()
    t.abrir(pedido())
    for (let i = 0; i < 20; i += 1) pty.controles[0].produzir(`saída ${i}\r\n`)
    const pedidoDoRetrato = t.retrato('T-00000001')
    pty.controles[0].produzir('durante')
    const r = await pedidoDoRetrato
    const app = criarEspelho(r.cols, r.rows, r)
    const depois = eventos.length
    t.redimensionar('T-00000001', 25, 8)
    pty.controles[0].produzir('\r\nfim')
    for (const e of eventos.slice(0, depois).filter((e) => e.t === 'saida' && e.de >= r.ate).concat(eventos.slice(depois))) {
      if (e.t === 'saida') app.escrever(e.dados)
      else if (e.t === 'redimensionado') app.redimensionar(e.cols, e.rows)
    }
    const doServico = await t.retrato('T-00000001')
    const doApp = await app.retratoComPosicao()
    expect(doApp).toEqual({ texto: doServico.texto, ate: doServico.ate, cols: 25, rows: 8 })
  })

  it('a saída do processo fica guardada com código e hora; retrato ainda responde; esquecer só depois de sair', async () => {
    let tempo = 5_000
    const { t, pty, eventos } = montar(() => tempo)
    t.abrir(pedido())
    pty.controles[0].produzir('tchau')
    expect(t.esquecer('T-00000001')).toBe('vivo')
    tempo = 9_000
    pty.controles[0].sair(3)
    pty.controles[0].sair(4)
    expect(eventos.filter((e) => e.t === 'saiu')).toEqual([{ t: 'saiu', id: 'T-00000001', codigo: 3, em: 9_000 }])
    expect(t.listar()[0]).toMatchObject({ vivo: false, codigo: 3, saiuEm: 9_000 })
    expect([t.vivos(), t.pendentes()]).toEqual([0, 1])
    expect(await t.retrato('T-00000001')).toMatchObject({ vivo: false, codigo: 3, saiuEm: 9_000 })
    expect((await t.retrato('T-00000001')).texto).toContain('tchau')
    t.escrever('T-00000001', 'x')
    expect(pty.controles[0].escritas).toEqual([])
    expect(t.esquecer('T-00000001')).toBe('ok')
    expect(t.esquecer('T-00000001')).toBe('desconhecido')
    expect(t.pendentes()).toBe(0)
  })

  it('encerrarTodos mata os vivos, responde quando saem e esquece só os que ele encerrou; a saída de antes, ainda não lida, fica', async () => {
    const { t, pty } = montar()
    t.abrir(pedido('T-00000001'))
    t.abrir(pedido('T-00000002'))
    t.abrir(pedido('T-00000003'))
    pty.controles[2].sair(7)
    expect(await t.encerrarTodos(3_000)).toBe(2)
    expect(pty.controles.map((c) => c.mortos)).toEqual([1, 1, 0])
    expect(t.listar()).toEqual([expect.objectContaining({ id: 'T-00000003', vivo: false, codigo: 7 })])
  })

  it('encerrarTodos responde no limite quando um processo não sai, e não esquece o que segue vivo', async () => {
    const pty = ptyFalso()
    const t = criarTerminais({ spawn: (a, b, c) => ({ ...pty.spawn(a, b, c), kill: () => undefined }), aoEvento: () => undefined })
    t.abrir(pedido())
    const inicio = Date.now()
    expect(await t.encerrarTodos(50)).toBe(1)
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(40)
    expect(t.vivos()).toBe(1)
  })

  it('digitarLinha: texto, pausa, Enter e o rascunho de volta, escritos aqui; sem ninguém esperando, completa (Decisão 100, AT-S24)', async () => {
    const pausas: number[] = []
    let soltar: () => void = () => undefined
    const pty = ptyFalso()
    const t = criarTerminais({
      spawn: pty.spawn,
      aoEvento: () => undefined,
      pausa: (ms) => {
        pausas.push(ms)
        return new Promise<void>((r) => (soltar = r))
      }
    })
    t.abrir(pedido())
    // Quem pediu não espera a resposta (o app morreu logo depois do pedido): a sequência segue no serviço.
    void t.digitarLinha('T-00000001', 'Worker T-1 parou.', 'rascunho do Marcus')
    expect(pty.controles[0].escritas).toEqual(['Worker T-1 parou.'])
    soltar()
    await new Promise((r) => setTimeout(r, 0))
    expect(pty.controles[0].escritas).toEqual(['Worker T-1 parou.', '\r'])
    soltar()
    await new Promise((r) => setTimeout(r, 0))
    expect(pty.controles[0].escritas).toEqual(['Worker T-1 parou.', '\r', 'rascunho do Marcus'])
    expect(pausas).toEqual([300, 300])
  })

  it('digitarLinha sem rascunho termina no Enter; terminal que sai no meio não recebe o resto; terminal desconhecido recusa', async () => {
    const { t, pty } = montar()
    t.abrir(pedido())
    await t.digitarLinha('T-00000001', 'aviso')
    expect(pty.controles[0].escritas).toEqual(['aviso', '\r'])
    t.abrir(pedido('T-00000002'))
    const pela = t.digitarLinha('T-00000002', 'meio')
    pty.controles[1].sair(0)
    await pela
    expect(pty.controles[1].escritas).toEqual(['meio'])
    await expect(t.digitarLinha('T-00000002', 'x')).rejects.toThrow(/desconhecido/)
    await expect(t.digitarLinha('T-nada', 'x')).rejects.toThrow(/desconhecido/)
  })

  it('esquecer avisa quem guarda a ficha do canal, também depois de um encerrarTodos', async () => {
    const esquecidos: string[] = []
    const pty = ptyFalso()
    const t = criarTerminais({ spawn: pty.spawn, aoEvento: () => undefined, aoEsquecer: (id) => void esquecidos.push(id) })
    t.abrir(pedido('T-00000001'))
    t.abrir(pedido('T-00000002'))
    pty.controles[0].sair(0)
    t.esquecer('T-00000001')
    await t.encerrarTodos(1_000)
    expect(esquecidos).toEqual(['T-00000001', 'T-00000002'])
  })

  it('o diário não leva a linha de comando nem a saída', () => {
    const { t, pty, diario } = montar()
    t.abrir({ ...pedido(), argumentos: ['pedido secreto do Marcus'] })
    pty.controles[0].produzir('tela secreta')
    pty.controles[0].sair(0)
    expect(JSON.stringify(diario)).not.toMatch(/secret/)
    expect(diario.map(([e]) => e)).toEqual(['abriu', 'saiu'])
  })
})
