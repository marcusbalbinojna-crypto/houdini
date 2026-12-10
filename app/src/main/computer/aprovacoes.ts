// Aprovação por app, por conversa (DESIGN_COMPUTER_USE_NO_APP, C5-C7, Decisão 130). A aprovação é por chave: a
// conversa do orquestrador (que vale também para os workers dela), o terminal da sessão `conversa` ou a programada da
// Tarefa. O app guarda `chave → executáveis aprovados` só na memória: some quando o Houdini reinicia. Cada resposta
// leva a lista inteira de aprovados da chave, que o servidor guarda em cache para seguir com o app fechado (C13).
//
// O cartão "Permitir *X* nesta conversa?" é um por app e por chave: vários pedidos do mesmo app na mesma chave
// esperam o mesmo cartão. Sem resposta em 5 min, conta como negado (`sem-resposta`). A Tarefa nunca vê cartão: a lista
// dela é a aprovação (T11); a U4 liga `appsDaProgramada` ao armazém.
import { randomBytes } from 'node:crypto'
import type { PedidoDeAprovacao, RespostaDoCartao } from '@shared/computer'

/** Quanto o cartão espera o Marcus (C5, AT-C07). */
export const PRAZO_DO_CARTAO_MS = 5 * 60_000

export type DecisaoDaAprovacao = 'permitido' | 'negado' | 'sem-resposta' | 'parado' | 'fora-da-lista' | 'negado-fixo'
/** A resposta ao `pedido: "aprovar"` do servidor (seção "O canal"). `aprovados`: a lista inteira da chave. */
export type RespostaDaAprovacao = { decisao: DecisaoDaAprovacao; aprovados: string[] }

/** De quem é o pedido, como as sessões o descrevem (item 38): a chave de aprovação e o que o cartão mostra. */
export type QuemPede = {
  /** Chave de aprovação (Decisão 130). */
  chave: string
  /** Terminal que pediu. */
  sessao: string
  /** Como o cartão mostra a sessão ("Worker *X* da conversa C-1a2b3c", C7). */
  quem: string
  /** A sessão dona da chave, que a notificação abre (o orquestrador da conversa; nas outras, a própria). */
  dona: string
  /** Sessão de Tarefa: a programada. A lista dela é a aprovação, sem cartão (T11). */
  programada: string | null
}

/** O app pedido: a chave do app (executável, ou `executável|título` no cliente remoto), o nome e o caminho. */
export type AppPedido = { executavel: string; nome: string; caminho: string | null }

type Agendar = (fazer: () => void, ms: number) => () => void
const agendarPadrao: Agendar = (fazer, ms) => {
  const t = setTimeout(fazer, ms)
  t.unref?.()
  return () => clearTimeout(t)
}

export type DepsDasAprovacoes = {
  agora?: () => number
  agendar?: Agendar
  prazoMs?: number
  /** A lista de apps da programada (U4: o armazém). Ausente: vazia, e tudo fica fora da lista. */
  appsDaProgramada?(programada: string): string[]
  /** "Sempre permitir este app": grava na lista (C6). Devolve o motivo da recusa, ou nulo quando gravou. */
  semprePermitir?(app: { executavel: string; nome: string }): Promise<string | null>
  /** Um cartão novo abriu (a notificação, C5). */
  aoAbrir?(pedido: PedidoDeAprovacao): void
  /** A lista de cartões mudou (o retrato). */
  aoMudar?(): void
}

type Esperando = { sessao: string; resolver(r: RespostaDaAprovacao): void }
type Cartao = { pedido: PedidoDeAprovacao; esperando: Set<Esperando>; cancelar: () => void }

export function criarAprovacoes(deps: DepsDasAprovacoes = {}) {
  const agora = deps.agora ?? Date.now
  const agendar = deps.agendar ?? agendarPadrao
  const prazo = deps.prazoMs ?? PRAZO_DO_CARTAO_MS
  const memoria = new Map<string, Set<string>>()
  const cartoes = new Map<string, Cartao>()
  const mudou = (): void => deps.aoMudar?.()

  const aprovados = (chave: string): string[] => [...(memoria.get(chave) ?? [])]

  /** Fecha o cartão e responde a todos que esperavam por ele. */
  function fechar(cartao: Cartao, decisao: DecisaoDaAprovacao): void {
    if (cartoes.get(cartao.pedido.id) !== cartao) return
    cartoes.delete(cartao.pedido.id)
    cartao.cancelar()
    const resposta = { decisao, aprovados: aprovados(cartao.pedido.chave as string) }
    for (const e of cartao.esperando) e.resolver(resposta)
    cartao.esperando.clear()
    mudou()
  }

  return {
    /**
     * O servidor pediu um app (`pedido: "aprovar"`). Já aprovado na chave: na hora. Tarefa: a lista dela, sem cartão.
     * Senão, espera o cartão (um por app e por chave). `sinal`: a conexão do pedido fechou; sem ninguém esperando, o
     * cartão some.
     */
    pedir(q: QuemPede, app: AppPedido, onde: { janela: string | null; ferramenta: string | null }, sinal?: AbortSignal): Promise<RespostaDaAprovacao> {
      if (q.programada !== null) {
        const lista = deps.appsDaProgramada?.(q.programada) ?? []
        return Promise.resolve({ decisao: lista.includes(app.executavel) ? 'permitido' : 'fora-da-lista', aprovados: [...lista] })
      }
      if (memoria.get(q.chave)?.has(app.executavel)) return Promise.resolve({ decisao: 'permitido', aprovados: aprovados(q.chave) })
      if (sinal?.aborted) return Promise.resolve({ decisao: 'sem-resposta', aprovados: aprovados(q.chave) })
      let cartao = [...cartoes.values()].find((c) => c.pedido.chave === q.chave && c.pedido.app.executavel === app.executavel)
      let novo = false
      if (!cartao) {
        novo = true
        const pedido: PedidoDeAprovacao = {
          id: `A-${randomBytes(4).toString('hex')}`,
          tipo: 'conversa',
          app: { executavel: app.executavel, nome: app.nome, caminho: app.caminho },
          chave: q.chave,
          sessao: q.sessao,
          janela: onde.janela,
          ferramenta: onde.ferramenta,
          desde: agora(),
          quem: q.quem,
          dona: q.dona,
          icone: null
        }
        const criado: Cartao = { pedido, esperando: new Set(), cancelar: () => undefined }
        criado.cancelar = agendar(() => fechar(criado, 'sem-resposta'), prazo)
        cartoes.set(pedido.id, criado)
        cartao = criado
      }
      const alvo = cartao
      const promessa = new Promise<RespostaDaAprovacao>((resolve) => {
        const e: Esperando = { sessao: q.sessao, resolver: resolve }
        alvo.esperando.add(e)
        sinal?.addEventListener(
          'abort',
          () => {
            if (!alvo.esperando.delete(e)) return
            resolve({ decisao: 'sem-resposta', aprovados: aprovados(q.chave) })
            if (alvo.esperando.size === 0) {
              if (cartoes.get(alvo.pedido.id) === alvo) {
                cartoes.delete(alvo.pedido.id)
                alvo.cancelar()
              }
              mudou()
            }
          },
          { once: true }
        )
      })
      if (novo) {
        deps.aoAbrir?.(alvo.pedido)
        mudou()
      }
      return promessa
    },

    /**
     * A resposta do Marcus no cartão. Permitir: o app entra na chave até o Houdini reiniciar. Sempre permitir: vai à
     * lista "Sempre permitir" (C6) e responde permitido, sem entrar na chave (tirar da lista volta a pedir cartão,
     * AT-C08). Negar: "o Marcus negou". Falha de gravação do "Sempre permitir": o cartão fica aberto, com o motivo.
     */
    async responder(id: string, resposta: RespostaDoCartao): Promise<{ ok: boolean; motivo: string | null }> {
      const cartao = cartoes.get(id)
      if (!cartao) return { ok: false, motivo: 'esse pedido não está mais esperando' }
      const { app, chave } = cartao.pedido
      if (resposta === 'negar') {
        fechar(cartao, 'negado')
        return { ok: true, motivo: null }
      }
      if (resposta === 'sempre') {
        const motivo = deps.semprePermitir ? await deps.semprePermitir({ executavel: app.executavel, nome: app.nome }) : 'o "Sempre permitir" não está disponível'
        if (motivo) return { ok: false, motivo }
        fechar(cartao, 'permitido')
        return { ok: true, motivo: null }
      }
      const lista = memoria.get(chave as string) ?? new Set<string>()
      lista.add(app.executavel)
      memoria.set(chave as string, lista)
      fechar(cartao, 'permitido')
      return { ok: true, motivo: null }
    },

    /**
     * Parar (C10): os pedidos da sessão (ou de todas, com `sessao` nulo) que esperam um cartão respondem "parado". O
     * cartão sem mais ninguém esperando some.
     */
    parar(sessao: string | null): void {
      let mexeu = false
      for (const cartao of [...cartoes.values()]) {
        for (const e of [...cartao.esperando]) {
          if (sessao !== null && e.sessao !== sessao) continue
          cartao.esperando.delete(e)
          e.resolver({ decisao: 'parado', aprovados: aprovados(cartao.pedido.chave as string) })
          mexeu = true
        }
        if (cartao.esperando.size === 0 && cartoes.get(cartao.pedido.id) === cartao) {
          cartoes.delete(cartao.pedido.id)
          cartao.cancelar()
        }
      }
      if (mexeu) mudou()
    },

    aprovados,
    /** Os cartões abertos, do mais antigo ao mais novo. */
    pendentes: (): PedidoDeAprovacao[] => [...cartoes.values()].map((c) => c.pedido),
    /** O ícone do executável chegou depois (S2): entra no cartão. */
    mudarIcone(id: string, icone: string | null): void {
      const c = cartoes.get(id)
      if (!c || !icone) return
      c.pedido.icone = icone
      mudou()
    }
  }
}

export type Aprovacoes = ReturnType<typeof criarAprovacoes>
