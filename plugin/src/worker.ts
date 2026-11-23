// Worker do plugin: o único ponto que fala com o Orca. A aba Quadro pede; ele lê, grava e despacha.
import type { OrcaWorkerApi } from 'orca/worker'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { ESTRATEGIAS, garantirQuadro, pastaTask } from '../skill/orq/scripts/registro.mjs'
import { criarAgentes } from './agentes.ts'
import { criarDecisoes } from './decisoes.ts'
import { criarOrquestrador } from './orquestrador.ts'
import { irParaTerminal } from './permissoes.ts'
import './protocol.ts'
import { AVISO_DA_SKILL, estadoDaSkill, instalarSkill } from './skill.ts'
import {
  type Projeto,
  comVinculos,
  conversasSemTask,
  criarVigia,
  listarProjetos,
  pendenciasGlobais,
  tarefasDoProjeto
} from './tarefas.ts'

const VALIDADE_DOS_PROJETOS_MS = 5000
const VALIDADE_DO_RETRATO_MS = 5000
const ATRASO_DO_AVISO_MS = 250

let pararVigia: () => void = () => {}

export default function activate(orca: OrcaWorkerApi): void {
  let projetos: Projeto[] = []
  let projetosLidosEm = 0
  let avisoPendente: ReturnType<typeof setTimeout> | null = null
  let motivosPendentes = new Set<string>()

  /**
   * Junta mudanças próximas num aviso só. A barra de status só é recalculada quando a mudança pode
   * alterar o contador; o fim de uma ferramenta, que acontece o tempo todo, não é o caso.
   */
  function mudou(motivo: string): void {
    motivosPendentes.add(motivo)
    if (avisoPendente) return
    avisoPendente = setTimeout(() => {
      avisoPendente = null
      const motivos = motivosPendentes
      motivosPendentes = new Set()
      const soFerramenta = motivos.size === 1 && motivos.has('ferramenta')
      if (!soFerramenta) void atualizarBarra().catch((erro) => orca.log(`barra: ${String(erro)}`))
      orca.panels.post('quadro.mudou', { motivo: soFerramenta ? 'ferramenta' : [...motivos].join(',') })
    }, ATRASO_DO_AVISO_MS)
  }

  const agentes = criarAgentes(orca, mudou)
  const orquestrador = criarOrquestrador(orca, agentes)
  const decisoes = criarDecisoes(orquestrador)
  const vigia = criarVigia(mudou)
  pararVigia = () => vigia.parar()

  async function lerProjetos(forcar = false): Promise<Projeto[]> {
    if (forcar || Date.now() - projetosLidosEm > VALIDADE_DOS_PROJETOS_MS) {
      projetos = await listarProjetos(orca)
      projetosLidosEm = Date.now()
      vigia.acompanhar(projetos)
    }
    return projetos
  }

  async function projetoPorId(projectId: string): Promise<Projeto> {
    const projeto =
      (await lerProjetos()).find((p) => p.id === projectId) ?? (await lerProjetos(true)).find((p) => p.id === projectId)
    if (!projeto) throw new Error('projeto não encontrado no Orca')
    return projeto
  }

  async function atualizarBarra(): Promise<void> {
    const pendentes = pendenciasGlobais(await lerProjetos()).reduce((soma, p) => soma + p.decisoes, 0)
    const travados = agentes.lista().filter((a) => a.estado === 'blocked').length
    const total = pendentes + travados
    await orca.host.call('statusBar.update', {
      id: 'esperando',
      text: total ? `Orq: ${total}` : 'Orq',
      tone: total ? 'warning' : 'neutral',
      tooltip: total
        ? `Orquestrador: ${pendentes} decisão(ões) e ${travados} sessão(ões) travada(s) esperando por você`
        : 'Orquestrador: nada esperando por você'
    })
  }

  /** Avisos que ficaram pendentes são tentados de novo quando a sessão do orquestrador para. */
  async function reavisar(sessionId?: string): Promise<void> {
    const entregues = await decisoes.entregarPendentes(await lerProjetos(), sessionId)
    if (entregues) mudou('aviso')
  }

  async function abrirNoProjeto(projeto: Projeto, relativo: string): Promise<boolean> {
    const workspaceId = await orquestrador.workspaceDoProjeto(projeto)
    await orca.host.call('workspace.open', { workspaceId })
    const { opened } = await orca.host.call('editor.open', { workspaceId, path: relativo })
    return opened
  }

  async function abrirQuadro(projeto: Projeto): Promise<boolean> {
    garantirQuadro(projeto.caminho, { projectId: projeto.id, nome: projeto.nome })
    vigia.acompanhar(await lerProjetos(true))
    return abrirNoProjeto(projeto, '.claude/orq/quadro.orqboard')
  }

  orca.panels.handle('quadro.estado', async () => {
    await agentes.retratoSeVelho(VALIDADE_DO_RETRATO_MS)
    // Um erro ao ler os projetos não esconde a lista de agentes.
    let pendencias: ReturnType<typeof pendenciasGlobais> = []
    let lista = agentes.lista()
    let todosOsProjetos: { id: string; nome: string }[] = []
    try {
      const todos = await lerProjetos()
      todosOsProjetos = todos.map(({ id, nome }) => ({ id, nome }))
      pendencias = pendenciasGlobais(todos)
      lista = comVinculos(lista, todos)
    } catch (erro) {
      orca.log(`pendências: ${String(erro)}`)
    }
    const skill = estadoDaSkill()
    return {
      agora: Date.now(),
      agentes: lista,
      pendencias,
      estrategias: Object.entries(ESTRATEGIAS as Record<string, string>).map(([nome, rotulo]) => ({ nome, rotulo })),
      projetos: todosOsProjetos,
      incompleto: agentes.incompleto(),
      avisoDaSkill: skill === 'ok' ? null : AVISO_DA_SKILL[skill]
    }
  })

  orca.panels.handle('quadro.tarefas', async ({ projectId }) => {
    try {
      const projeto = await projetoPorId(projectId)
      // Os cartões dependem das sessões abertas: garante um retrato recente antes de montá-los.
      await agentes.retratoSeVelho(VALIDADE_DO_RETRATO_MS)
      return { projeto, tasks: tarefasDoProjeto(projeto, agentes), conversas: conversasSemTask(projeto, agentes), erro: null }
    } catch (erro) {
      return { projeto: null, tasks: [], conversas: [], erro: String((erro as Error).message ?? erro) }
    }
  })

  orca.panels.handle('quadro.abrirProjeto', async ({ projectId }) => ({
    aberto: await abrirQuadro(await projetoPorId(projectId))
  }))

  orca.panels.handle('decisao.responder', async ({ projectId, task, id, resposta }) => {
    const entrega = await decisoes.responder(await projetoPorId(projectId), task, id, resposta)
    mudou('decisao')
    return entrega
  })

  orca.panels.handle('decisao.reenviarAviso', async ({ projectId, task, id }) => {
    const entrega = await decisoes.reenviarAviso(await projetoPorId(projectId), task, id)
    mudou('aviso')
    return entrega
  })

  orca.panels.handle('estrategia.trocar', async ({ projectId, task, nome }) => {
    const entrega = await decisoes.trocarEstrategia(await projetoPorId(projectId), task, nome)
    mudou('estrategia')
    return entrega
  })

  orca.panels.handle('conversa.nova', async ({ projectId, pedido }) => {
    const iniciada = await orquestrador.novaConversa(await projetoPorId(projectId), pedido)
    mudou('conversa')
    return iniciada
  })

  orca.panels.handle('conversa.retomar', async ({ projectId, task }) => {
    const projeto = await projetoPorId(projectId)
    const cartao = tarefasDoProjeto(projeto, agentes).find((t) => t.id === task)
    if (!cartao) throw new Error('task não encontrada')
    const terminalId = await orquestrador.garantirSessao(projeto, cartao.conversa)
    await irParaTerminal(orca, terminalId)
    mudou('conversa')
    return { terminalId }
  })

  orca.panels.handle('terminal.ir', async ({ terminalId }) => {
    // Só leva a sessões que o plugin está mostrando.
    if (!agentes.porTerminal(terminalId)) throw new Error('essa sessão não está mais aberta')
    return irParaTerminal(orca, terminalId)
  })

  orca.panels.handle('registro.abrir', async ({ projectId, task }) => {
    const projeto = await projetoPorId(projectId)
    if (!existsSync(join(pastaTask(projeto.caminho, task), 'registro.md'))) {
      throw new Error('esta task ainda não tem registro')
    }
    return { aberto: await abrirNoProjeto(projeto, `.claude/orq/tasks/${task}/registro.md`) }
  })

  orca.events.on('agent.status.changed', async (evento) => {
    await agentes.aoMudarEstado(evento)
    const agente = evento.terminalId ? agentes.porTerminal(evento.terminalId) : undefined
    if (!agente) return
    orquestrador.aoVerAgente(agente)
    if (agente.estado === 'done' && agente.sessionId) await reavisar(agente.sessionId)
  })

  // O plugin só digita no workspace em foco: quando o foco muda, tenta os avisos que ficaram pendentes.
  let focoMudou: ReturnType<typeof setTimeout> | null = null
  orca.events.on('workspace.changed', () => {
    if (focoMudou) return
    focoMudou = setTimeout(() => {
      focoMudou = null
      void reavisar().catch((erro) => orca.log(`reaviso: ${String(erro)}`))
    }, 500)
  })

  // Só observa: o Orca não espera por este hook, então nenhum agente fica mais lento.
  orca.hooks.on('agent.tool.after', (evento) => {
    agentes.aoTerminarFerramenta(evento)
  })

  orca.commands.register('orquestrador.abrirQuadro', async () => {
    const contexto = await orca.host.call('workspace.readContext', {})
    if (!contexto?.workspaceId) return 'Abra um workspace de um projeto antes.'
    const { workspaces } = await orca.host.call('workspace.list', {})
    const projectId = workspaces.find((ws) => ws.id === contexto.workspaceId)?.projectId
    if (!projectId) return 'Este workspace não pertence a um projeto do Orca.'
    await abrirQuadro(await projetoPorId(projectId))
    return 'Quadro aberto.'
  })

  orca.commands.register('orquestrador.instalarSkill', () => {
    const resultado = instalarSkill()
    mudou('skill')
    return resultado
  })

  void (async () => {
    await agentes.retrato()
    await lerProjetos(true)
    await atualizarBarra()
    await reavisar()
    orca.log(`skill orq: ${estadoDaSkill()}`)
  })().catch((erro) => orca.log(`início: ${String(erro)}`))
}

export function deactivate(): void {
  pararVigia()
}
