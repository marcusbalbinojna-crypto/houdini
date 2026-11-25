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

  it('redimensionar não quebra com tamanhos mínimos', async () => {
    const e = criarEspelho(10, 2)
    e.redimensionar(0, 0)
    e.escrever('ok')
    expect((await e.linhas()).join('')).toContain('o')
    e.descartar()
  })
})
