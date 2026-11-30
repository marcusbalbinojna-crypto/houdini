// Troca do modo de gasto no meio da conversa (U4, D-005, Decisão 81): grava o modo novo no `C-xxxxxx.json` e avisa o
// orquestrador com uma linha fixa, só com ele parado. O aviso pendente é a diferença entre `gasto` e `gastoAvisado`:
// sobrevive a uma saída do app, sai sozinho no ciclo do motor e some se o Marcus voltar ao modo anterior antes da
// entrega. O processo vivo nunca muda de modelo nem de effort aqui: nada de `/model` nem `/effort` (M19).
import { lerConversa, registrarConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { type Gasto, MENSAGEM_DO_GASTO, ROTULO_DO_GASTO, ehGasto } from '@shared/gasto'
import type { Entrega, Projeto, Sessao } from '@shared/protocolo'
import { Recusa } from '../orca/envio'
import { INTERVALO_DE_REAVISO_MS } from './decisoes'

/** A linha fixa de M17. Contrato com a skill (U3): só o rótulo e o valor da lista, nada lido do JSON sem `ehGasto`. */
export const avisoDeGasto = (conversa: string, g: Gasto): string =>
  `O Marcus trocou o modo de gasto da conversa ${conversa} para ${ROTULO_DO_GASTO[g]} (gasto=${g}). ` +
  'Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.'

export const MOTIVO_AVISO_NA_FILA = 'o aviso sai quando ele parar'
/** Orquestrador sem terminal vivo no app: o motivo já diz quando o aviso sai (M20). */
export const MOTIVO_SEM_ORQUESTRADOR = 'o orquestrador não está aberto no app; o aviso sai quando ele for retomado e parar'

export type DepsDosAvisosDeGasto = {
  projeto(projetoId: string): Projeto | undefined
  /** Sessão do app, viva, ligada como orquestrador desta conversa no retrato mais novo; nula se não houver. */
  orquestradorDaConversa(projetoId: string, conversa: string): Sessao | null
  /** Digita a linha fixa; lança quando não pode (o mesmo `digitarAviso` das decisões). */
  avisar(sessao: Sessao, texto: string): Promise<void>
  /** Grava campos no JSON da conversa. Só os testes trocam (para simular o arquivo preso). */
  gravar?: (projetoCaminho: string, conversa: string, dados: Record<string, unknown>) => void
  agora?: () => number
}

type JsonDaConversa = { gasto?: unknown; gastoAvisado?: unknown; claudeSessionId?: unknown; orquestradorOpencode?: unknown }

const motivoDe = (erro: unknown): string => String((erro as Error)?.message ?? erro)

export function criarAvisosDeGasto(deps: DepsDosAvisosDeGasto) {
  const agora = deps.agora ?? Date.now
  const gravar = deps.gravar ?? ((caminho: string, conversa: string, dados: Record<string, unknown>) => void registrarConversa(caminho, conversa, dados))
  let fila: Promise<unknown> = Promise.resolve()
  const emFila = <T>(tarefa: () => Promise<T>): Promise<T> => {
    const proxima = fila.then(tarefa, tarefa)
    fila = proxima.catch(() => undefined)
    return proxima
  }
  const ultimaTentativa = new Map<string, number>()
  /**
   * Aviso já digitado cuja marca `gastoAvisado` não foi gravada (arquivo preso): o modo que o orquestrador já conhece.
   * O texto não sai de novo; as próximas tentativas só regravam a marca (como `semMarca` em `decisoes.ts`).
   */
  const semMarca = new Map<string, Gasto>()

  function projetoDe(projetoId: string): Projeto {
    const projeto = deps.projeto(projetoId)
    if (!projeto) throw new Recusa('projeto desconhecido')
    return projeto
  }

  function marcar(projeto: Projeto, conversa: string, chave: string, gasto: Gasto): void {
    try {
      gravar(projeto.caminho, conversa, { gastoAvisado: gasto, gastoAvisadoEm: new Date(agora()).toISOString() })
      semMarca.delete(chave)
    } catch {
      semMarca.set(chave, gasto)
    }
  }

  /**
   * Lê o JSON na hora: o texto usa o modo atual, não o da troca, e a volta ao modo anterior não avisa nada. `mudou`:
   * o aviso saiu ou a marca foi regravada (o registro precisa ser lido de novo).
   */
  async function avisarSePendente(projetoId: string, conversa: string): Promise<Entrega & { mudou: boolean }> {
    const projeto = projetoDe(projetoId)
    const chave = `${projetoId}/${conversa}`
    const atual = lerConversa(projeto.caminho, conversa) as JsonDaConversa | null
    if (!ehGasto(atual?.gasto)) return { gravada: true, aviso: 'entregue', motivo: null, mudou: false }
    const gasto = atual.gasto
    const conhecido = semMarca.get(chave) ?? atual.gastoAvisado
    if (gasto === conhecido) {
      // O orquestrador já sabe deste modo; só falta a marca, se ela não foi gravada.
      if (atual.gastoAvisado === gasto) return { gravada: true, aviso: 'entregue', motivo: null, mudou: false }
      marcar(projeto, conversa, chave, gasto)
      return { gravada: true, aviso: 'entregue', motivo: null, mudou: true }
    }
    const sessao = deps.orquestradorDaConversa(projetoId, conversa)
    if (!sessao) return { gravada: true, aviso: 'pendente', motivo: MOTIVO_SEM_ORQUESTRADOR, mudou: false }
    if (sessao.estado !== 'done') return { gravada: true, aviso: 'pendente', motivo: `o orquestrador está trabalhando; ${MOTIVO_AVISO_NA_FILA}`, mudou: false }
    ultimaTentativa.set(chave, agora())
    try {
      await deps.avisar(sessao, avisoDeGasto(conversa, gasto))
    } catch (erro) {
      return { gravada: true, aviso: 'pendente', motivo: motivoDe(erro), mudou: false }
    }
    // O texto já está no terminal: daqui em diante é entregue, mesmo que a marca falhe.
    semMarca.set(chave, gasto)
    marcar(projeto, conversa, chave, gasto)
    return { gravada: true, aviso: 'entregue', motivo: null, mudou: true }
  }

  return {
    /**
     * Grava o modo novo e tenta o aviso uma vez. Recusa (nada gravado, nada digitado) com valor fora da lista,
     * conversa que não foi aberta no app ou o mesmo modo.
     */
    async trocar(projetoId: string, conversa: string, gasto: unknown): Promise<Entrega> {
      if (!ehGasto(gasto)) throw new Recusa(MENSAGEM_DO_GASTO)
      const projeto = projetoDe(projetoId)
      const atual = lerConversa(projeto.caminho, conversa) as JsonDaConversa | null
      // Orquestrador no OpenCode (ensaio): o modo não decide o modelo dele, e a troca no meio fica fora desta versão.
      if (atual?.orquestradorOpencode === true) throw new Recusa('a conversa com o orquestrador no OpenCode (experimental) não troca de modo de gasto no meio')
      if (!atual || typeof atual.claudeSessionId !== 'string' || !atual.claudeSessionId) throw new Recusa('só conversas abertas no app têm modo de gasto')
      if (atual.gasto === gasto) throw new Recusa('a conversa já está neste modo')
      gravar(projeto.caminho, conversa, { gasto, gastoTrocadoEm: new Date(agora()).toISOString() })
      ultimaTentativa.set(`${projetoId}/${conversa}`, agora())
      const { mudou: _mudou, ...entrega } = await emFila(() => avisarSePendente(projetoId, conversa))
      return entrega
    },

    /**
     * No ciclo do motor: as conversas com `gasto` diferente de `gastoAvisado`. Tenta só quando o orquestrador dela está
     * parado, e no máximo uma vez a cada 15 s por conversa. Devolve quantas conversas mudaram (aviso entregue ou marca
     * regravada), para o motor reler o registro.
     */
    async entregarPendentes(pendentes: { projetoId: string; conversa: string }[]): Promise<number> {
      let entregues = 0
      for (const { projetoId, conversa } of pendentes) {
        const chave = `${projetoId}/${conversa}`
        if (agora() - (ultimaTentativa.get(chave) ?? 0) < INTERVALO_DE_REAVISO_MS) continue
        if (!semMarca.has(chave) && deps.orquestradorDaConversa(projetoId, conversa)?.estado !== 'done') continue
        ultimaTentativa.set(chave, agora())
        try {
          const entrega = await emFila(() => avisarSePendente(projetoId, conversa))
          if (entrega.mudou) entregues += 1
        } catch {
          // projeto saiu da lista entre o retrato e a entrega: tenta no próximo ciclo
        }
      }
      return entregues
    }
  }
}

export type AvisosDeGasto = ReturnType<typeof criarAvisosDeGasto>
