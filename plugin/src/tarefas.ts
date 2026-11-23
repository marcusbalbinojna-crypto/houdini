// Lê as pastas de task dos projetos e monta os cartões do quadro.
import type { OrcaWorkerApi } from 'orca/worker'
import { type FSWatcher, existsSync, watch } from 'node:fs'
import { join } from 'node:path'
import {
  ESTRATEGIAS,
  deduzirFase,
  lerConversa,
  lerEventos,
  listarDecisoes,
  listarTasks,
  pastaOrq,
  pastaTask
} from '../skill/orq/scripts/registro.mjs'
import type { Agentes } from './agentes.ts'
import type { DecisaoCartao, EventoCartao, Pendencia, TaskCartao } from './protocol.ts'

export type Projeto = { id: string; nome: string; caminho: string }

const ROTULOS = ESTRATEGIAS as Record<string, string>

export async function listarProjetos(orca: OrcaWorkerApi): Promise<Projeto[]> {
  const { projects } = await orca.host.call('project.list', {})
  return projects
    .filter((p) => p.hostId === 'local' && existsSync(p.path))
    .map((p) => ({ id: p.id, nome: p.name, caminho: p.path }))
}

function paraCartaoDeDecisao(d: Record<string, unknown>): DecisaoCartao {
  return {
    id: String(d.id),
    tipo: d.tipo === 'confirmar-task' ? 'confirmar-task' : 'decisao',
    categoria: String(d.categoria ?? ''),
    pergunta: String(d.pergunta ?? d.erro ?? ''),
    opcoes: Array.isArray(d.opcoes) ? d.opcoes.map(String) : [],
    origem: typeof d.origem === 'string' ? d.origem : null,
    criadaEm: String(d.criadaEm ?? ''),
    resposta: typeof d.resposta === 'string' ? d.resposta : null,
    respondidaEm: typeof d.respondidaEm === 'string' ? d.respondidaEm : null,
    avisadaEm: typeof d.avisadaEm === 'string' ? d.avisadaEm : null
  }
}

function descreverEvento(e: Record<string, unknown>): EventoCartao {
  const campo = (chave: string) => (typeof e[chave] === 'string' ? (e[chave] as string) : '')
  const texto =
    campo('resumo') ||
    campo('pergunta') ||
    campo('resposta') ||
    campo('titulo') ||
    (campo('nome') ? ROTULOS[campo('nome')] ?? campo('nome') : '') ||
    campo('fase') ||
    campo('id')
  return { em: campo('em'), tipo: campo('tipo'), ator: campo('ator'), texto: texto.slice(0, 160) }
}

export function tarefasDoProjeto(projeto: Projeto, agentes: Agentes): TaskCartao[] {
  return listarTasks(projeto.caminho).map((task: Record<string, any>): TaskCartao => {
    if (task.erro) {
      return {
        id: task.id,
        titulo: task.id,
        pedido: '',
        estado: 'proposta',
        fase: null,
        estrategia: null,
        conversa: null,
        sessao: null,
        pendentes: [],
        respondidas: [],
        eventos: [],
        // O nome da pasta pode ser o próprio defeito: não passa pela validação de id.
        erro: `${task.erro} (${join(pastaOrq(projeto.caminho), 'tasks', String(task.id))})`
      }
    }
    const pasta = pastaTask(projeto.caminho, task.id)
    const decisoes = listarDecisoes(pasta).map(paraCartaoDeDecisao)
    const sessionId = lerConversa(projeto.caminho, task.conversa)?.sessionId
    const aberta = typeof sessionId === 'string' ? agentes.porSessao(sessionId) : undefined
    return {
      id: task.id,
      titulo: task.titulo,
      pedido: task.pedido,
      estado: task.estado,
      fase: deduzirFase(projeto.caminho, task),
      estrategia: task.estrategia
        ? {
            nome: task.estrategia.nome,
            rotulo: ROTULOS[task.estrategia.nome] ?? task.estrategia.nome,
            motivo: task.estrategia.motivo ?? ''
          }
        : null,
      conversa: task.conversa ?? null,
      sessao: aberta ? { terminalId: aberta.terminalId, estado: aberta.estado } : null,
      pendentes: decisoes.filter((d) => !d.resposta),
      // As sem aviso entregue aparecem sempre; das demais, só as três últimas.
      respondidas: [
        ...decisoes.filter((d) => d.resposta && !d.avisadaEm),
        ...decisoes.filter((d) => d.resposta && d.avisadaEm).slice(-3)
      ],
      eventos: lerEventos(pasta, 5).map(descreverEvento).reverse(),
      erro: null
    }
  })
}

export function pendenciasGlobais(projetos: Projeto[]): Pendencia[] {
  const pendencias: Pendencia[] = []
  for (const projeto of projetos) {
    let decisoes = 0
    try {
      for (const task of listarTasks(projeto.caminho) as Record<string, any>[]) {
        if (task.erro || task.estado === 'concluida' || task.estado === 'cancelada') continue
        decisoes += listarDecisoes(pastaTask(projeto.caminho, task.id)).filter((d: any) => !d.resposta && !d.erro).length
      }
    } catch {
      // Um projeto com arquivo ilegível não derruba o contador dos outros.
    }
    if (decisoes) pendencias.push({ projectId: projeto.id, projeto: projeto.nome, decisoes })
  }
  return pendencias
}

/** Vigia a pasta .claude/orq de cada projeto que já a tem. Chamar de novo refaz a lista de pastas. */
export function criarVigia(aoMudar: (motivo: string) => void) {
  const vigias = new Map<string, FSWatcher>()
  return {
    acompanhar(projetos: Projeto[]): void {
      const pastas = new Set(projetos.map((p) => pastaOrq(p.caminho)).filter((pasta) => existsSync(pasta)))
      for (const [pasta, vigia] of vigias) {
        if (pastas.has(pasta)) continue
        vigia.close()
        vigias.delete(pasta)
      }
      for (const pasta of pastas) {
        if (vigias.has(pasta)) continue
        try {
          const vigia = watch(pasta, { recursive: true }, () => aoMudar('arquivo'))
          vigia.on('error', () => {
            vigia.close()
            vigias.delete(pasta)
          })
          vigias.set(pasta, vigia)
        } catch {
          // sem vigia nesta pasta: a revarredura a cada mudança de estado de agente cobre
        }
      }
    },
    parar(): void {
      for (const vigia of vigias.values()) vigia.close()
      vigias.clear()
    }
  }
}
