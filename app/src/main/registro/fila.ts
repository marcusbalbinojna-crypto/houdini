// Ações do Marcus na fila da conversa, pelo painel (frente 5): subir, descer, cancelar e "Seguir a fila". Tudo é
// gravado pelo mesmo registro.mjs que o script usa, com ator `marcus`, lendo o registro na hora: o retrato da tela
// pode estar atrasado (Decisão 64). Nada é digitado no orquestrador por mudar a fila (Q2); só o "Seguir a fila",
// quando o Marcus clica, e a resposta ao cartão da task a confirmar cancelada (Decisão 68).
import {
  ErroRegistro,
  cancelarTask,
  lerTask,
  listarDecisoes,
  moverNaFila,
  pastaTask,
  situacaoNaFila,
  tasksDaConversa,
  vizinhaNaFila
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { CancelamentoNaFila, Entrega, Projeto, Resultado, SituacaoNaFila } from '@shared/protocolo'
import type { Decisoes } from './decisoes'

export const MOTIVO_DO_PAINEL = { mover: 'movida pelo Marcus no painel', cancelar: 'cancelada pelo Marcus no painel' } as const

/** A resposta ao cartão da task a confirmar cancelada no painel: a skill diz que ela não pede nada (Decisão 68). */
export const RESPOSTA_DO_CANCELAMENTO = 'Cancelada pelo Marcus no painel'

export class RecusaDaFila extends Error {}

export type DepsDaFila = {
  projeto(projetoId: string): Projeto | undefined
  decisoes: Pick<Decisoes, 'responder' | 'seguirFila'>
}

type TaskLida = { id: string; conversa?: string | null; estado: string; fila?: unknown }

export function criarFila(deps: DepsDaFila) {
  function projetoDe(projetoId: string): Projeto {
    const projeto = deps.projeto(projetoId)
    if (!projeto) throw new RecusaDaFila('projeto desconhecido')
    return projeto
  }

  /** Erro do registro (task sumiu, já mudou de situação) volta como recusa com a mensagem; o resto sobe. */
  function doRegistro<T>(acao: () => T): T {
    try {
      return acao()
    } catch (erro) {
      if (erro instanceof ErroRegistro) throw new RecusaDaFila((erro as Error).message)
      throw erro
    }
  }

  return {
    /** Sobe ou desce uma pendente uma posição, entre as pendentes da conversa. Grava só a task movida. */
    mover(projetoId: string, task: string, direcao: 'subir' | 'descer'): Resultado {
      const projeto = projetoDe(projetoId)
      const vizinha = doRegistro(() => vizinhaNaFila(projeto.caminho, task, direcao) as string | null)
      if (!vizinha) return { ok: false, motivo: direcao === 'subir' ? 'esta já é a primeira da fila' : 'esta já é a última da fila' }
      const alvo = direcao === 'subir' ? { antesDe: vizinha } : { depoisDe: vizinha }
      doRegistro(() => moverNaFila(projeto.caminho, task, alvo, { ator: 'marcus', motivo: MOTIVO_DO_PAINEL.mover }))
      return { ok: true, motivo: null }
    },

    /**
     * Cancela uma pendente ou uma a confirmar (Q3). A confirmar: grava o cancelamento e responde o cartão aberto, para
     * o orquestrador que encerrou o turno esperando por ele saber (o aviso sai pela fila de decisões, com ele parado).
     * Em andamento, concluída e cancelada são recusadas sem gravar nada.
     */
    async cancelar(projetoId: string, task: string): Promise<CancelamentoNaFila> {
      const projeto = projetoDe(projetoId)
      const atual = doRegistro(() => lerTask(projeto.caminho, task) as TaskLida)
      const situacao = situacaoNaFila(atual) as SituacaoNaFila
      if (situacao === 'em-andamento') throw new RecusaDaFila('a task começou; peça o cancelamento ao orquestrador na conversa')
      if (situacao !== 'pendente' && situacao !== 'a-confirmar') {
        throw new RecusaDaFila(`a task já está ${situacao === 'concluida' ? 'concluída' : 'cancelada'}`)
      }
      doRegistro(() => cancelarTask(projeto.caminho, task, { ator: 'marcus', motivo: MOTIVO_DO_PAINEL.cancelar }))
      if (situacao === 'pendente') return { cancelada: true, aviso: null }
      const cartao = (listarDecisoes(pastaTask(projeto.caminho, task)) as { id: string; tipo?: string; resposta?: string | null; erro?: string }[]).find(
        (d) => !d.erro && d.tipo === 'confirmar-task' && !d.resposta
      )
      if (!cartao) return { cancelada: true, aviso: null }
      let aviso: Entrega
      try {
        aviso = await deps.decisoes.responder({ projetoId, task, id: cartao.id }, RESPOSTA_DO_CANCELAMENTO)
      } catch (erro) {
        aviso = { gravada: false, aviso: 'nao-entregue', motivo: `o orquestrador não foi avisado: ${(erro as Error).message}` }
      }
      return { cancelada: true, aviso }
    },

    /**
     * "Seguir a fila" (Q2): a fila tem pendente e nada em andamento; digita a linha fixa no orquestrador da conversa,
     * só com ele parado. O botão é do Marcus; o app nunca chama isto sozinho.
     */
    async seguir(projetoId: string, conversa: string): Promise<Entrega> {
      const projeto = projetoDe(projetoId)
      const lista = doRegistro(() => tasksDaConversa(projeto.caminho, conversa) as TaskLida[])
      if (lista.some((t) => situacaoNaFila(t) === 'em-andamento')) throw new RecusaDaFila('a conversa tem task em andamento; a fila não está parada')
      const primeira = lista.find((t) => situacaoNaFila(t) === 'pendente')
      if (!primeira) throw new RecusaDaFila('a fila da conversa não tem task pendente')
      return deps.decisoes.seguirFila(projetoId, conversa, primeira.id)
    }
  }
}

export type Fila = ReturnType<typeof criarFila>
