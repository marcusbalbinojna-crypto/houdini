import { Terminal } from '@xterm/headless'
import { describe, expect, it } from 'vitest'
import { criarEspelho } from './espelho'

describe('espelho da tela', () => {
  it('o retrato guarda cor e texto, inclusive o que acabou de chegar', async () => {
    const e = criarEspelho(40, 5)
    e.escrever('\x1b[31mvermelho\x1b[0m e normal')
    const retrato = await e.retrato()
    expect(retrato).toContain('vermelho')
    expect(retrato).toMatch(/\x1b\[[0-9;]*m/)
    e.descartar()
  })

  it('as linhas são as visíveis, depois de processada a saída', async () => {
    const e = criarEspelho(30, 3)
    e.escrever('um\r\ndois\r\ntrês\r\nquatro')
    expect((await e.linhas()).map((l) => l.trimEnd())).toEqual(['dois', 'três', 'quatro'])
    e.descartar()
  })

  it('sem apagado: o texto em SGR 2 vira espaço, nas mesmas posições das linhas', async () => {
    const e = criarEspelho(40, 2)
    e.escrever('❯ meu \x1b[2msugestão\x1b[22m fim\r\n漢字 \x1b[2mx\x1b[0m y')
    const linhas = (await e.linhas()).map((l) => l.trimEnd())
    const sem = await e.linhasSemApagado()
    expect(linhas).toEqual(['❯ meu sugestão fim', '漢字 x y'])
    expect(sem).toEqual(['❯ meu          fim', '漢字   y'])
    expect(sem[0].indexOf('❯')).toBe(linhas[0].indexOf('❯'))
    e.descartar()
  })

  it('guarda a rolagem: o retrato tem as linhas que saíram da tela', async () => {
    const e = criarEspelho(30, 2)
    for (let i = 1; i <= 50; i += 1) e.escrever(`linha ${i}\r\n`)
    const retrato = await e.retrato()
    expect(retrato).toContain('linha 1')
    expect(retrato).toContain('linha 50')
    e.descartar()
  })

  it('retrato num segundo espelho do mesmo tamanho dá as mesmas linhas, e os dois seguem iguais com a mesma saída (P7)', async () => {
    const servico = criarEspelho(40, 6)
    for (let i = 1; i <= 30; i += 1) servico.escrever(`\x1b[3${i % 8}mlinha ${i}\x1b[0m \x1b[2mapagado\x1b[22m\r\n`)
    servico.escrever('❯ rascunho\x1b[1;5H')
    const r = await servico.retratoComPosicao()
    expect(r).toMatchObject({ cols: 40, rows: 6, ate: servico.recebidos() })
    const app = criarEspelho(r.cols, r.rows, { texto: r.texto, ate: r.ate })
    expect(app.recebidos()).toBe(r.ate)
    expect(await app.linhas()).toEqual(await servico.linhas())
    expect(await app.linhasSemApagado()).toEqual(await servico.linhasSemApagado())
    // A saída que vem depois do retrato vai aos dois, inclusive com o cursor onde o retrato o deixou.
    for (const pedaco of ['X', '\r\nmais uma\r\n', '\x1b[2J\x1b[Hlimpou']) {
      servico.escrever(pedaco)
      app.escrever(pedaco)
    }
    expect(await app.linhas()).toEqual(await servico.linhas())
    expect(app.recebidos()).toBe(servico.recebidos())
    expect(await app.retrato()).toBe(await servico.retrato())
    servico.descartar()
    app.descartar()
  })

  it('o retrato com posição corta no instante do pedido: o que chega depois fica de fora e começa em `ate`', async () => {
    const e = criarEspelho(30, 4)
    e.escrever('antes\r\n')
    const pedido = e.retratoComPosicao()
    e.escrever('depois')
    const r = await pedido
    expect(r.ate).toBe('antes\r\n'.length)
    expect(r.texto).toContain('antes')
    expect(r.texto).not.toContain('depois')
    expect(await e.retrato()).toContain('depois')
    e.descartar()
  })

  it('redimensionar vale no ponto da saída em que foi pedido, nos dois espelhos (Decisão 92)', async () => {
    const servico = criarEspelho(40, 4)
    const app = criarEspelho(40, 4)
    const texto = 'uma linha comprida que reflui quando a tela estreita'
    for (const e of [servico, app]) e.escrever(`${texto}\r\n`)
    // O serviço redimensiona na hora do pedido; o app recebe o evento depois de já ter mais saída na fila.
    servico.redimensionar(20, 6)
    servico.escrever('depois do tamanho novo')
    app.redimensionar(20, 6)
    app.escrever('depois do tamanho novo')
    expect(app.tamanho()).toEqual({ cols: 20, rows: 6 })
    expect(await app.linhas()).toEqual(await servico.linhas())
    const r = await servico.retratoComPosicao()
    expect([r.cols, r.rows]).toEqual([20, 6])
    servico.descartar()
    app.descartar()
  })

  it('o retrato leva a codificação do mouse: o xterm que o recebe não fica com a roda morta', async () => {
    const codificacaoDe = async (retrato: string) => {
      const t = new Terminal({ cols: 40, rows: 6, allowProposedApi: true })
      await new Promise<void>((resolve) => t.write(retrato, resolve))
      // A codificação não aparece em `modes`; o estado interno do xterm é o que decide como a roda sai.
      const resultado = { protocolo: t.modes.mouseTrackingMode, codificacao: (t as unknown as { _core: { coreMouseService: { activeEncoding: string } } })._core.coreMouseService.activeEncoding }
      t.dispose()
      return resultado
    }
    const e = criarEspelho(40, 6)
    e.escrever('\x1b[?1049h\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006htela cheia')
    expect(await codificacaoDe(await e.retrato())).toEqual({ protocolo: 'any', codificacao: 'SGR' })
    expect(await codificacaoDe((await e.retratoComPosicao()).texto)).toEqual({ protocolo: 'any', codificacao: 'SGR' })
    // Desligada a codificação, o retrato não a religa.
    e.escrever('\x1b[?1006l')
    expect(await e.retrato()).not.toContain('\x1b[?1006h')
    expect((await codificacaoDe(await e.retrato())).codificacao).toBe('DEFAULT')
    // Vários modos num pedido só, como alguns programas mandam.
    e.escrever('\x1b[?1000;1016h')
    expect(await codificacaoDe(await e.retrato())).toEqual({ protocolo: 'vt200', codificacao: 'SGR_PIXELS' })
    // RIS zera o mouse no xterm; o retrato não o religa.
    e.escrever('\x1bc')
    expect(await codificacaoDe(await e.retrato())).toEqual({ protocolo: 'none', codificacao: 'DEFAULT' })
    e.descartar()
  })

  it('redimensionar não quebra com tamanhos mínimos', async () => {
    const e = criarEspelho(10, 2)
    e.redimensionar(0, 0)
    e.escrever('ok')
    expect((await e.linhas()).join('')).toContain('o')
    e.descartar()
  })
})
