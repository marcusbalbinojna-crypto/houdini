import { describe, expect, it } from 'vitest'
import { type EstadoNaTela, type MudancaDoEstado, criarEnvioPorPartes } from '@shared/partesDoEstado'
import type { Estado } from '@shared/protocolo'
import { criarRecepcaoDoEstado } from './recepcaoDoEstado'

/** Um estado pequeno: o que importa aqui é a sequência das versões, não a forma de cada parte. */
const estado = (passo: number, estadoDaSessao = 'working') =>
  ({
    agora: passo,
    projetos: [{ id: 'P-1', nome: 'projeto' }],
    sessoes: [
      { id: 's1', estado: estadoDaSessao },
      { id: 's2', estado: 'waiting' }
    ],
    tasks: [{ chave: 'P-1/a', titulo: `passo ${passo}` }],
    conversas: []
  }) as unknown as Estado

/** O main de mentira: o envio por partes de verdade, e as mudanças como sairiam pelo canal (clonadas). */
function motor() {
  const envio = criarEnvioPorPartes()
  let atual = estado(0)
  return {
    mudar(passo: number, estadoDaSessao?: string): MudancaDoEstado {
      atual = estado(passo, estadoDaSessao)
      return structuredClone(envio.mudanca(atual)!.mudanca)
    },
    inteiro(): EstadoNaTela {
      const { naTela, pendente } = envio.inteiro(atual)
      expect(pendente).toBeNull()
      return structuredClone(naTela)
    },
    atual: () => atual
  }
}

/** O `window.orq.estado()` de mentira: cada pedido fica esperando até o teste responder. */
function ponte() {
  const pedidos: { responder(v: EstadoNaTela): void; falhar(): void }[] = []
  return {
    pedidos,
    buscar: () =>
      new Promise<EstadoNaTela>((responder, falhar) => {
        pedidos.push({ responder, falhar: () => falhar(new Error('ipc')) })
      })
  }
}
const esperar = () => new Promise((r) => setTimeout(r, 0))

describe('a tela recebendo o estado por partes', () => {
  it('a mudança que chega com o pedido do inteiro em curso não se perde: é juntada depois da resposta', async () => {
    const m = motor()
    const p = ponte()
    const vistos: Estado[] = []
    const r = criarRecepcaoDoEstado(p.buscar, (e) => vistos.push(e))
    m.mudar(1)
    r.pedirInteiro()
    // O main responde o inteiro da versão em que está e logo depois manda a mudança seguinte, que chega antes de a
    // resposta ser tratada.
    const inteiro = m.inteiro()
    r.receber(m.mudar(2))
    expect(vistos).toHaveLength(0)
    p.pedidos[0].responder(inteiro)
    await esperar()
    expect(p.pedidos).toHaveLength(1)
    expect(r.atual()?.estado).toEqual(m.atual())
    expect(vistos.at(-1)).toEqual(m.atual())
  })

  it('a retida de antes do inteiro é ignorada; a que ainda não fecha depois da resposta pede o inteiro de novo', async () => {
    const m = motor()
    const p = ponte()
    const vistos: Estado[] = []
    const r = criarRecepcaoDoEstado(p.buscar, (e) => vistos.push(e))
    r.receber(m.mudar(1))
    expect(r.atual()?.estado).toEqual(m.atual())
    // Perdeu a 2: a 3 não fecha e pede o inteiro.
    m.mudar(2)
    const tres = m.mudar(3)
    r.receber(tres)
    expect(p.pedidos).toHaveLength(1)
    const inteiro = m.inteiro()
    // Com o pedido em curso chegam a 3 de novo (de antes do inteiro: vai ser ignorada) e uma 5 que pulou a 4 (não vai
    // fechar com o inteiro).
    r.receber(tres)
    m.mudar(4)
    r.receber(m.mudar(5))
    p.pedidos[0].responder(inteiro)
    await esperar()
    // O inteiro entrou, a 5 não fechou com ele: pediu de novo, sem perder nada.
    expect(r.atual()?.versao).toBe(inteiro.versao)
    expect(p.pedidos).toHaveLength(2)
    p.pedidos[1].responder(m.inteiro())
    await esperar()
    expect(r.atual()?.estado).toEqual(m.atual())
    expect(vistos.at(-1)).toEqual(m.atual())
    // Daqui em diante, as mudanças fecham.
    r.receber(m.mudar(6, 'done'))
    expect(r.atual()?.estado).toEqual(m.atual())
    expect(p.pedidos).toHaveLength(2)
  })

  it('um inteiro mais velho que o que a tela já tem não volta atrás', async () => {
    const m = motor()
    const p = ponte()
    const r = criarRecepcaoDoEstado(p.buscar, () => undefined)
    r.receber(m.mudar(1))
    m.mudar(2)
    r.receber(m.mudar(3))
    const velho = { ...m.inteiro(), versao: 1 }
    r.receber(m.mudar(4))
    p.pedidos[0].responder(velho)
    await esperar()
    // O velho não entra; a 4 retida não fecha com o que a tela tem, e pede de novo.
    expect(r.atual()?.versao).toBe(1)
    expect(p.pedidos).toHaveLength(2)
    p.pedidos[1].responder(m.inteiro())
    await esperar()
    expect(r.atual()?.estado).toEqual(m.atual())
  })

  it('o pedido que falha não vira laço: a próxima mudança que não fecha pede de novo', async () => {
    const m = motor()
    const p = ponte()
    const r = criarRecepcaoDoEstado(p.buscar, () => undefined)
    r.pedirInteiro()
    r.receber(m.mudar(2))
    p.pedidos[0].falhar()
    await esperar()
    // A retida desde 0 trouxe tudo; nenhum pedido novo.
    expect(r.atual()?.estado).toEqual(m.atual())
    expect(p.pedidos).toHaveLength(1)
    // Um buraco depois: pede, falha, e fica quieto até a próxima.
    m.mudar(3)
    r.receber(m.mudar(4))
    expect(p.pedidos).toHaveLength(2)
    r.receber(m.mudar(5))
    p.pedidos[1].falhar()
    await esperar()
    expect(p.pedidos).toHaveLength(2)
    r.receber(m.mudar(6))
    expect(p.pedidos).toHaveLength(3)
    p.pedidos[2].responder(m.inteiro())
    await esperar()
    expect(r.atual()?.estado).toEqual(m.atual())
  })

  it('depois de parar, nada mais chega à tela', async () => {
    const m = motor()
    const p = ponte()
    const vistos: Estado[] = []
    const r = criarRecepcaoDoEstado(p.buscar, (e) => vistos.push(e))
    r.pedirInteiro()
    m.mudar(1)
    const inteiro = m.inteiro()
    r.parar()
    p.pedidos[0].responder(inteiro)
    await esperar()
    r.receber(m.mudar(2))
    expect(vistos).toHaveLength(0)
  })
})
