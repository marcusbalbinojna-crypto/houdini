// Resposta do Marcus a uma decisão e troca de estratégia: grava no projeto e avisa o orquestrador.
// Um aviso que não pôde ser entregue fica marcado como pendente no arquivo e é tentado de novo.
import {
  definirEstrategia,
  lerConversa,
  lerTask,
  listarDecisoes,
  listarTasks,
  marcarAviso,
  pastaTask,
  responderDecisao
} from '../skill/orq/scripts/registro.mjs'
import type { Orquestrador } from './orquestrador.ts'
import type { Entrega } from './protocol.ts'
import type { Projeto } from './tarefas.ts'

function avisoDeDecisao(task: string, id: string): string {
  return (
    `Decisão ${id} da task ${task} respondida pelo Marcus. ` +
    `Leia .claude/orq/tasks/${task}/decisoes/${id}.json e continue.`
  )
}

const motivoDe = (erro: unknown): string => String((erro as Error).message ?? erro)

export function criarDecisoes(orquestrador: Orquestrador) {
  /** Avisos são digitados um de cada vez: dois ao mesmo tempo cairiam na mesma sessão. */
  let fila: Promise<unknown> = Promise.resolve()
  const emFila = <T>(tarefa: () => Promise<T>): Promise<T> => {
    const proxima = fila.then(tarefa, tarefa)
    fila = proxima.catch(() => undefined)
    return proxima
  }

  const jaAvisada = (projeto: Projeto, task: string, id: string): boolean =>
    Boolean(listarDecisoes(pastaTask(projeto.caminho, task)).find((d: { id: string }) => d.id === id)?.avisadaEm)

  /** Digita o aviso e só então marca a decisão como avisada. `repetir` reenvia mesmo um aviso já entregue. */
  function avisarDecisao(
    projeto: Projeto,
    task: string,
    id: string,
    conversa: string | null,
    repetir = false
  ): Promise<Entrega> {
    return emFila(async (): Promise<Entrega> => {
      try {
        // Outra tentativa pode ter entregado enquanto esta esperava na fila.
        if (!repetir && jaAvisada(projeto, task, id)) return { gravada: true, aviso: 'entregue', motivo: null }
        await orquestrador.avisar(projeto, conversa, avisoDeDecisao(task, id))
        marcarAviso(projeto.caminho, task, id)
        return { gravada: true, aviso: 'entregue', motivo: null }
      } catch (erro) {
        // A resposta já está no projeto: a falha é só do aviso, que continua pendente.
        return { gravada: true, aviso: 'nao-entregue', motivo: motivoDe(erro) }
      }
    })
  }

  return {
    /** Grava primeiro, avisa depois: se o aviso falhar, a resposta já está no projeto. */
    async responder(projeto: Projeto, task: string, id: string, resposta: string): Promise<Entrega> {
      const { conversa } = lerTask(projeto.caminho, task)
      const { jaRespondida } = responderDecisao(projeto.caminho, task, id, resposta)
      if (jaRespondida) return { gravada: false, aviso: 'nao-entregue', motivo: 'esta decisão já tinha resposta' }
      return avisarDecisao(projeto, task, id, conversa)
    },

    async reenviarAviso(projeto: Projeto, task: string, id: string): Promise<Entrega> {
      const { conversa } = lerTask(projeto.caminho, task)
      const decisao = listarDecisoes(pastaTask(projeto.caminho, task)).find((d: { id: string }) => d.id === id)
      if (!decisao?.resposta) return { gravada: false, aviso: 'nao-entregue', motivo: 'esta decisão ainda não tem resposta' }
      return avisarDecisao(projeto, task, id, conversa, true)
    },

    /**
     * Tenta de novo os avisos pendentes. Com `sessionId`, só os da conversa que acabou de ficar parada.
     * Devolve quantos foram entregues.
     */
    async entregarPendentes(projetos: Projeto[], sessionId?: string): Promise<number> {
      let entregues = 0
      for (const projeto of projetos) {
        for (const task of listarTasks(projeto.caminho) as Record<string, any>[]) {
          if (task.erro || !task.conversa) continue
          const daConversa = lerConversa(projeto.caminho, task.conversa)?.sessionId
          if (!daConversa || (sessionId && daConversa !== sessionId)) continue
          for (const decisao of listarDecisoes(pastaTask(projeto.caminho, task.id)) as Record<string, any>[]) {
            if (decisao.erro || !decisao.resposta || decisao.avisadaEm) continue
            const entrega = await avisarDecisao(projeto, task.id, decisao.id, task.conversa)
            if (entrega.aviso !== 'entregue') return entregues
            entregues += 1
          }
        }
      }
      return entregues
    },

    async trocarEstrategia(projeto: Projeto, task: string, nome: string): Promise<Entrega> {
      const { conversa } = definirEstrategia(projeto.caminho, task, nome, 'trocada pelo Marcus no quadro', 'marcus')
      const comoSeguir =
        nome === 'direto'
          ? 'Faça você mesmo, sem iniciar workers, a partir de onde a task está.'
          : `Leia references/estrategias/${nome}.md da skill orq e siga a partir de onde a task está.`
      return emFila(async (): Promise<Entrega> => {
        try {
          await orquestrador.avisar(projeto, conversa, `O Marcus trocou a estratégia da task ${task} para ${nome}. ${comoSeguir}`)
          return { gravada: true, aviso: 'entregue', motivo: null }
        } catch (erro) {
          return { gravada: true, aviso: 'nao-entregue', motivo: motivoDe(erro) }
        }
      })
    }
  }
}

export type Decisoes = ReturnType<typeof criarDecisoes>
