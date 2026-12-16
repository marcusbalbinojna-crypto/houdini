// A aparência do terminal (fonte e tamanho) lida do motor uma vez só (P1 c). Ela vem das preferências gravadas, que
// o motor lê ao abrir e não muda depois. Cada montagem do terminal (cada troca de sessão ou de vista) fazia a ida e
// volta ao processo principal antes de criar o xterm; com o main ocupado, a troca esperava junto.
import type { AparenciaDoTerminal } from '@shared/protocolo'

export const APARENCIA_PADRAO: AparenciaDoTerminal = { fonte: 'Cascadia Mono', tamanho: 14, tema: 'tango-dark' }

export type CacheDaAparencia = {
  /** A já lida, para montar o terminal sem esperar; nula antes da primeira resposta. */
  agora(): AparenciaDoTerminal | null
  /** Pede ao motor só da primeira vez. Se falhar, esta montagem usa a padrão e a próxima tenta de novo. */
  obter(): Promise<AparenciaDoTerminal>
}

export function criarCacheDaAparencia(ler: () => Promise<AparenciaDoTerminal>): CacheDaAparencia {
  let lida: AparenciaDoTerminal | null = null
  let pedido: Promise<AparenciaDoTerminal> | null = null
  return {
    agora: () => lida,
    obter() {
      if (lida) return Promise.resolve(lida)
      pedido ??= ler().then(
        (a) => {
          lida = a
          return a
        },
        () => {
          pedido = null
          return APARENCIA_PADRAO
        }
      )
      return pedido
    }
  }
}

export const aparenciaDoTerminal = criarCacheDaAparencia(() => window.orq.aparencia())
