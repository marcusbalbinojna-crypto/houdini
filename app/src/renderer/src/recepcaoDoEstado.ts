// Como a tela recebe o estado do motor (S2 b do mapa dos travamentos). O estado inteiro chega na abertura e quando
// falta uma versão no meio dos envios. As mudanças chegam pelo canal `estado` e são juntadas no que a tela tem. Fica
// fora do React para os testes; o `estado.tsx` só liga isto à ponte.
import { type EstadoNaTela, type MudancaDoEstado, juntarMudanca } from '@shared/partesDoEstado'
import type { Estado } from '@shared/protocolo'

/**
 * `buscarInteiro`: o `window.orq.estado()`. `aoMudar`: recebe o estado novo a cada mudança que a tela aplica.
 *
 * Um pedido do inteiro por vez. A mudança que chega com ele em curso não é descartada: fica retida e é juntada, na
 * ordem, depois da resposta. A que for de antes do inteiro é ignorada, e a que vier depois e fechar com ele é
 * aplicada. Se alguma ainda não fechar, pede o inteiro de novo. Com o pedido que falhou, não pede de novo na hora (nada
 * de laço): a próxima mudança que não fechar pede.
 */
export function criarRecepcaoDoEstado(buscarInteiro: () => Promise<EstadoNaTela>, aoMudar: (estado: Estado) => void) {
  let naTela: EstadoNaTela | null = null
  /** Não nulo: um pedido do inteiro em curso, com as mudanças que chegaram durante ele. */
  let retidas: MudancaDoEstado[] | null = null
  let parada = false

  /** Junta a mudança no que a tela tem. Falso: ela não fecha (falta uma versão ou um item), e só o inteiro conserta. */
  function aplicar(m: MudancaDoEstado): boolean {
    const junta = juntarMudanca(naTela, m)
    if (junta === 'pedir-inteiro') return false
    if (junta !== 'ignorar') naTela = junta
    return true
  }

  function pedirInteiro(): void {
    if (retidas || parada) return
    retidas = []
    const antes = naTela
    let veio = false
    buscarInteiro()
      .then((inteiro) => {
        veio = true
        // Um inteiro mais velho que o que a tela já tem (pedido que demorou) não volta atrás.
        if (!naTela || inteiro.versao > naTela.versao) naTela = inteiro
      })
      .catch(() => undefined)
      .finally(() => {
        const fila = retidas ?? []
        retidas = null
        if (parada) return
        const fecharam = fila.every(aplicar)
        if (naTela && naTela !== antes) aoMudar(naTela.estado)
        if (!fecharam && veio) pedirInteiro()
      })
  }

  return {
    pedirInteiro,
    /** Uma mudança do canal `estado`. */
    receber(m: MudancaDoEstado): void {
      if (parada) return
      if (retidas) {
        retidas.push(m)
        return
      }
      const antes = naTela
      if (!aplicar(m)) return pedirInteiro()
      if (naTela && naTela !== antes) aoMudar(naTela.estado)
    },
    /** O que a tela tem agora, com a versão. */
    atual: (): EstadoNaTela | null => naTela,
    /** A tela saiu (o efeito do React foi desfeito): nada mais chega a `aoMudar`. */
    parar(): void {
      parada = true
    }
  }
}
