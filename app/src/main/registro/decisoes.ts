// Resposta do Marcus a uma decisão, troca de estratégia e "Seguir a fila": grava no projeto e avisa o orquestrador.
// A resposta é gravada primeiro; o aviso, uma linha fixa apontando para o arquivo, pode ficar pendente
// e sai sozinho quando a sessão parar. Portado do plugin, com o aviso pelo CLI (sem depender do foco).
import {
  definirEstrategia,
  listarDecisoes,
  marcarAviso,
  pastaTask,
  responderDecisao
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { AlvoDeDecisao, Entrega, Projeto, Sessao, TaskCartao } from '@shared/protocolo'

export const avisoDeDecisao = (task: string, id: string): string =>
  `Decisão ${id} da task ${task} respondida pelo Marcus. Leia .claude/orq/tasks/${task}/decisoes/${id}.json e continue.`

export const avisoDeEstrategia = (task: string, nome: string): string =>
  `O Marcus trocou a estratégia da task ${task} para ${nome}. ` +
  (nome === 'direto'
    ? 'Abra um worker só, sem rodadas de revisão, a partir de onde a task está.'
    : `Leia references/estrategias/${nome}.md da skill orq e siga a partir de onde a task está.`)

/** A linha fixa do "Seguir a fila" (Decisão 71, Q2): só sai quando o Marcus clica, nunca a cada mudança da fila. */
export const avisoDeFila = (conversa: string): string =>
  `A fila da conversa ${conversa} tem tasks pendentes e nenhuma em andamento. Rode orq.mjs fila --conversa ${conversa} e inicie a primeira.`

/** Entre duas tentativas automáticas do mesmo aviso. */
export const INTERVALO_DE_REAVISO_MS = 15_000

export type DepsDasDecisoes = {
  projeto(projetoId: string): Projeto | undefined
  /** A sessão do orquestrador da task, com o estado mais novo que o motor conhece. */
  orquestrador(projetoId: string, task: string): Promise<Sessao | null>
  /** Digita a linha fixa. Lança quando não pode (sessão não parada, sem terminal, recusa). */
  avisar(sessao: Sessao, texto: string): Promise<void>
  agora?: () => number
}

const motivoDe = (erro: unknown): string => String((erro as Error)?.message ?? erro)

export function criarDecisoes(deps: DepsDasDecisoes) {
  const agora = deps.agora ?? Date.now
  let fila: Promise<unknown> = Promise.resolve()
  const emFila = <T>(tarefa: () => Promise<T>): Promise<T> => {
    const proxima = fila.then(tarefa, tarefa)
    fila = proxima.catch(() => undefined)
    return proxima
  }
  const ultimaTentativa = new Map<string, number>()
  /**
   * Avisos já digitados cuja marca `avisadaEm` não foi gravada (o arquivo estava preso, por exemplo). O texto não
   * sai de novo: as próximas tentativas só regravam a marca.
   */
  const semMarca = new Set<string>()

  function projetoDe(projetoId: string): Projeto {
    const projeto = deps.projeto(projetoId)
    if (!projeto) throw new Error('projeto desconhecido')
    return projeto
  }

  const jaAvisada = (projeto: Projeto, task: string, id: string): boolean =>
    Boolean((listarDecisoes(pastaTask(projeto.caminho, task)) as { id: string; avisadaEm?: string }[]).find((d) => d.id === id)?.avisadaEm)

  /** Grava `avisadaEm`. Uma falha aqui não desfaz o aviso já digitado: fica anotada e a marca é tentada de novo. */
  function marcar(projeto: Projeto, alvo: AlvoDeDecisao, chave: string): void {
    try {
      marcarAviso(projeto.caminho, alvo.task, alvo.id)
      semMarca.delete(chave)
    } catch {
      semMarca.add(chave)
    }
  }

  /** Avisa e só então marca a decisão como avisada. `repetir` reenvia mesmo um aviso já entregue. */
  function avisar(alvo: AlvoDeDecisao, repetir = false): Promise<Entrega> {
    return emFila(async (): Promise<Entrega> => {
      const projeto = projetoDe(alvo.projetoId)
      const chave = `${alvo.projetoId}/${alvo.task}/${alvo.id}`
      ultimaTentativa.set(chave, agora())
      if (!repetir && semMarca.has(chave)) {
        marcar(projeto, alvo, chave)
        return { gravada: true, aviso: 'entregue', motivo: null }
      }
      if (!repetir && jaAvisada(projeto, alvo.task, alvo.id)) return { gravada: true, aviso: 'entregue', motivo: null }
      const sessao = await deps.orquestrador(alvo.projetoId, alvo.task)
      if (!sessao) return { gravada: true, aviso: 'pendente', motivo: 'a sessão do orquestrador não está aberta (nem no app, nem no Orca)' }
      try {
        await deps.avisar(sessao, avisoDeDecisao(alvo.task, alvo.id))
      } catch (erro) {
        return { gravada: true, aviso: 'pendente', motivo: motivoDe(erro) }
      }
      // O texto já está no terminal: daqui em diante é entregue, mesmo que a marca falhe.
      marcar(projeto, alvo, chave)
      return { gravada: true, aviso: 'entregue', motivo: null }
    })
  }

  return {
    /** Grava primeiro, avisa depois: se o aviso falhar, a resposta já está no projeto. */
    async responder(alvo: AlvoDeDecisao, resposta: string): Promise<Entrega> {
      const projeto = projetoDe(alvo.projetoId)
      const { jaRespondida } = responderDecisao(projeto.caminho, alvo.task, alvo.id, resposta)
      if (jaRespondida) return { gravada: false, aviso: 'nao-entregue', motivo: 'esta decisão já tinha resposta' }
      return avisar(alvo)
    },

    async reavisar(alvo: AlvoDeDecisao): Promise<Entrega> {
      const projeto = projetoDe(alvo.projetoId)
      const decisao = (listarDecisoes(pastaTask(projeto.caminho, alvo.task)) as { id: string; resposta?: string }[]).find((d) => d.id === alvo.id)
      if (!decisao?.resposta) return { gravada: false, aviso: 'nao-entregue', motivo: 'esta decisão ainda não tem resposta' }
      return avisar(alvo, true)
    },

    /** Tenta os avisos pendentes das tasks cujo orquestrador está parado. Devolve quantos foram entregues. */
    async entregarPendentes(tasks: TaskCartao[]): Promise<number> {
      let entregues = 0
      for (const task of tasks) {
        if (task.orquestradorEstado !== 'done') continue
        for (const d of task.decisoes) {
          if (d.erro || !d.resposta || d.avisadaEm) continue
          const chave = `${task.projetoId}/${task.id}/${d.id}`
          if (agora() - (ultimaTentativa.get(chave) ?? 0) < INTERVALO_DE_REAVISO_MS) continue
          const entrega = await avisar({ projetoId: task.projetoId, task: task.id, id: d.id })
          if (entrega.aviso !== 'entregue') break
          entregues += 1
        }
      }
      return entregues
    },

    async trocarEstrategia(projetoId: string, task: string, nome: string): Promise<Entrega> {
      const projeto = projetoDe(projetoId)
      definirEstrategia(projeto.caminho, task, nome, 'trocada pelo Marcus no app', 'marcus')
      return emFila(async (): Promise<Entrega> => {
        const sessao = await deps.orquestrador(projetoId, task)
        if (!sessao) return { gravada: true, aviso: 'nao-entregue', motivo: 'a sessão do orquestrador não está aberta (nem no app, nem no Orca)' }
        try {
          await deps.avisar(sessao, avisoDeEstrategia(task, nome))
          return { gravada: true, aviso: 'entregue', motivo: null }
        } catch (erro) {
          return { gravada: true, aviso: 'nao-entregue', motivo: motivoDe(erro) }
        }
      })
    },

    /**
     * "Seguir a fila" (Decisão 71): digita a linha fixa no orquestrador da conversa, pela mesma fila dos avisos e só
     * com ele parado. `task` é a primeira pendente: o orquestrador dela é o da conversa. Nada é gravado no registro.
     */
    async seguirFila(projetoId: string, conversa: string, task: string): Promise<Entrega> {
      projetoDe(projetoId)
      return emFila(async (): Promise<Entrega> => {
        const sessao = await deps.orquestrador(projetoId, task)
        if (!sessao) return { gravada: false, aviso: 'nao-entregue', motivo: 'a sessão do orquestrador não está aberta (nem no app, nem no Orca)' }
        try {
          await deps.avisar(sessao, avisoDeFila(conversa))
          return { gravada: false, aviso: 'entregue', motivo: null }
        } catch (erro) {
          return { gravada: false, aviso: 'nao-entregue', motivo: motivoDe(erro) }
        }
      })
    }
  }
}

export type Decisoes = ReturnType<typeof criarDecisoes>
