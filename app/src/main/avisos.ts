// O que notifica, pela diferença entre dois retratos (Decisão 11): decisão ou proposta de task nova,
// sessão que parou num pedido do agente, task que passou a concluída (menos a task rápida). Sessão que só terminou
// o turno, não; task criada pelo pedido do Marcus, sem cartão, também não (S2).
import { precisaDoMarcus } from '@shared/andamento'
import type { MarcaDaSessao, Sessao, TaskCartao } from '@shared/protocolo'
import { ordemDeCriacao } from '@shared/protocolo'

export type Retrato = { sessoes: Sessao[]; tasks: TaskCartao[] }

export type Aviso = {
  chave: string
  /** `aviso-preso`: aviso fixo que não sai com o orquestrador parado (`registro/decisoes.ts`, `alertar`). */
  tipo: 'decisao' | 'proposta' | 'pedido' | 'concluida' | 'segundo-plano' | 'aviso-preso'
  titulo: string
  corpo: string
  /** Conversa que a notificação abre. */
  sessao: string | null
  task: string | null
}

export const curto = (texto: string, limite = 180): string => (texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto)

export const chaveDaDecisao = (task: Pick<TaskCartao, 'chave'>, id: string): string => `${task.chave}/${id}`

/**
 * `vistas`: decisões que já notificaram ou já existiam quando o projeto foi lido pela primeira vez. Uma leitura
 * que falhou num ciclo não faz a decisão parecer nova no seguinte.
 */
export function avisosEntre(antes: Retrato | null, depois: Retrato, vistas: Set<string> = new Set()): Aviso[] {
  if (!antes) return []
  const avisos: Aviso[] = []

  const decisoesAntes = new Set(antes.tasks.flatMap((t) => t.decisoes.filter((d) => !d.erro).map((d) => chaveDaDecisao(t, d.id))))
  for (const task of depois.tasks) {
    for (const d of task.decisoes) {
      const chave = chaveDaDecisao(task, d.id)
      if (d.erro || d.resposta || decisoesAntes.has(chave) || vistas.has(chave)) continue
      const proposta = d.tipo === 'confirmar-task'
      avisos.push({
        chave,
        tipo: proposta ? 'proposta' : 'decisao',
        titulo: proposta ? `Task para confirmar · ${task.projeto}` : `Decisão esperando você · ${task.projeto}`,
        corpo: curto(proposta ? task.titulo : d.pergunta),
        sessao: task.orquestrador,
        task: task.chave
      })
    }
  }

  const estadoAntes = new Map(antes.sessoes.map((s) => [s.id, s.estado]))
  for (const s of depois.sessoes) {
    if (!precisaDoMarcus(s.estado) || precisaDoMarcus(estadoAntes.get(s.id))) continue
    avisos.push({
      chave: `pedido/${s.id}/${s.desde}`,
      tipo: 'pedido',
      titulo: `${s.agente} está esperando você · ${s.projeto}`,
      // O título da sessão (o curto, nas conversas do app) vem primeiro: diz de qual conversa é o pedido.
      corpo: curto([s.titulo, s.pedido?.menu?.pergunta].filter(Boolean).join(' · ') || 'Pedido do agente no terminal'),
      sessao: s.id,
      task: null
    })
  }

  const concluidaAntes = new Map(antes.tasks.map((t) => [t.chave, t.estado === 'concluida']))
  for (const task of depois.tasks) {
    // Task rápida (Q1, S2): a resposta já está na conversa; não notifica nem marca a sessão.
    if (task.estado !== 'concluida' || concluidaAntes.get(task.chave) !== false || task.fila?.rapida) continue
    avisos.push({ chave: `concluida/${task.chave}`, tipo: 'concluida', titulo: `Task concluída · ${task.projeto}`, corpo: curto(task.titulo), sessao: task.orquestrador, task: task.chave })
  }
  return avisos
}

const PRIORIDADE: Record<MarcaDaSessao, number> = { pedido: 0, decisao: 1, concluida: 2 }

/**
 * Marca cada sessão com o que espera o Marcus e põe as marcadas no topo. Na mesma prioridade, pela criação
 * (`ordemDeCriacao`), não pela atividade: aviso novo de um worker não troca dois orquestradores de lugar. `concluidas` são sessões de
 * orquestrador cuja task terminou e que o Marcus ainda não abriu.
 */
export function marcarSessoes(sessoes: Sessao[], tasks: TaskCartao[], concluidas: Set<string>): Sessao[] {
  const comDecisao = new Set(tasks.filter((t) => t.orquestrador && t.decisoes.some((d) => !d.erro && !d.resposta)).map((t) => t.orquestrador as string))
  return sessoes
    .map((s): Sessao => {
      const marca: MarcaDaSessao | null = precisaDoMarcus(s.estado) ? 'pedido' : comDecisao.has(s.id) ? 'decisao' : concluidas.has(s.id) ? 'concluida' : null
      return { ...s, marca }
    })
    .sort((a, b) => {
      const pa = a.marca ? PRIORIDADE[a.marca] : 9
      const pb = b.marca ? PRIORIDADE[b.marca] : 9
      return pa - pb || ordemDeCriacao(a, b)
    })
}
