// A Tarefa proposta pelo orquestrador (T14, D-009, U5). O orquestrador nunca cria uma Tarefa: o `orq.mjs tarefa propor`
// grava, pelo app, uma decisão `confirmar-tarefa` na task dele, e só o clique do Marcus no cartão "Confirmar a Tarefa"
// cria a programada. Funções puras, usadas pelo canal (main), pelo retrato (main) e pelo cartão (renderer).
import { type AppDaTarefa, type CampoDaProgramada, type DadosDaProgramada, type OpcoesDaValidacao, validarProgramada } from './tarefas'

/** O que a proposta leva: os campos que o orquestrador escolhe. Gasto, tempo máximo e atalhos ficam no padrão. */
export type PropostaDeTarefa = Pick<DadosDaProgramada, 'nome' | 'pedido' | 'projetoId' | 'horario' | 'computerUse' | 'apps'>

export const OPCAO_CONFIRMAR_TAREFA = 'Confirmar a Tarefa'
export const OPCAO_RECUSAR_TAREFA = 'Recusar'
export const OPCOES_DA_PROPOSTA = [OPCAO_CONFIRMAR_TAREFA, OPCAO_RECUSAR_TAREFA] as const

export const perguntaDaProposta = (nome: string): string => `Criar a Tarefa "${nome}"?`

/** As respostas gravadas na decisão: o orquestrador lê daqui se a Tarefa existe (só a confirmada traz o id). */
export const respostaDaConfirmacao = (nome: string, id: string): string => `Confirmada: Tarefa "${nome}" criada (${id}), ativa.`
export const RESPOSTA_DA_RECUSA = 'Recusada: nenhuma Tarefa foi criada.'
export const respostaDeAjuste = (texto: string): string => `Ajuste pedido, nenhuma Tarefa foi criada: ${texto}`

const ROTULO_DO_CAMPO: Partial<Record<CampoDaProgramada, string>> = {
  nome: '--nome',
  pedido: '--pedido',
  horario: '--horario',
  computerUse: '--computer-use',
  apps: '--app',
  projetoId: 'projeto'
}

/** Só os campos da proposta, com os valores-padrão do resto, para passar pela mesma validação do formulário. */
function dadosDe(e: Record<string, unknown>): Record<string, unknown> {
  return { nome: e.nome, pedido: e.pedido, projetoId: e.projetoId, horario: e.horario, computerUse: e.computerUse ?? false, apps: e.apps ?? [], ativa: true }
}

const daValidada = (v: DadosDaProgramada): PropostaDeTarefa => ({
  nome: v.nome,
  pedido: v.pedido,
  projetoId: v.projetoId,
  horario: v.horario,
  computerUse: v.computerUse,
  apps: v.apps
})

/**
 * Confere a proposta como o formulário da tela Tarefas confere (mesma `validarProgramada`), com o projeto da task do
 * orquestrador. Recusa com cada campo errado, já com o nome da opção do `orq.mjs`. `opcoes.computer`: a conferência
 * da central (U4); sem ela, a proposta com `--computer-use` é recusada, como no formulário.
 */
export function validarProposta(
  entrada: Record<string, unknown>,
  projetoId: string,
  opcoes: OpcoesDaValidacao = {}
): { ok: true; proposta: PropostaDeTarefa } | { ok: false; motivo: string } {
  const v = validarProgramada(dadosDe({ ...entrada, projetoId }), [projetoId], opcoes)
  if (!v.ok) {
    const motivo = Object.entries(v.erros)
      .map(([campo, erro]) => `${ROTULO_DO_CAMPO[campo as CampoDaProgramada] ?? campo}: ${erro}`)
      .join('; ')
    return { ok: false, motivo }
  }
  return { ok: true, proposta: daValidada(v.valor) }
}

/**
 * Os dados para criar a Tarefa no clique "Confirmar": só os campos da proposta (o que o cartão mostrou ou o Marcus
 * editou), sempre ativa. Atalhos de sistema, gasto e tempo máximo ficam no padrão; o Marcus muda depois na tela Tarefas.
 */
export const dadosDaConfirmacao = (p: Record<string, unknown>): Record<string, unknown> => dadosDe(p)

/** A proposta gravada no arquivo da decisão, para o cartão. Nula se faltar algo: o cartão mostra o erro. */
export function propostaDoDisco(bruto: unknown): PropostaDeTarefa | null {
  if (!bruto || typeof bruto !== 'object') return null
  const p = bruto as Record<string, unknown>
  const textos = ['nome', 'pedido', 'projetoId', 'horario'] as const
  if (textos.some((c) => typeof p[c] !== 'string')) return null
  const apps = Array.isArray(p.apps)
    ? p.apps.filter((a): a is AppDaTarefa => Boolean(a) && typeof (a as AppDaTarefa).executavel === 'string' && typeof (a as AppDaTarefa).nome === 'string')
    : []
  return {
    nome: p.nome as string,
    pedido: p.pedido as string,
    projetoId: p.projetoId as string,
    horario: p.horario as string,
    computerUse: p.computerUse === true,
    apps: apps.map((a) => ({ executavel: a.executavel, nome: a.nome }))
  }
}
