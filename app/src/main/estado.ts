// O motor: consulta o Orca em ciclo (Decisão 3), lê o registro dos projetos, junta tudo num retrato
// e empurra às telas só quando muda. Também é por aqui que passam as ações do Marcus.
import { type FSWatcher, existsSync, watch } from 'node:fs'
import { ESTRATEGIAS, pastaOrq, registrarConversa } from '../../../plugin/skill/orq/scripts/registro.mjs'
import { precisaDoMarcus } from '@shared/andamento'
import type {
  AlvoDeDecisao,
  Conversa,
  ConversaSemTask,
  Entrega,
  Estado,
  PedidoDoAgente,
  Projeto,
  Recibo,
  RespostaDePedido,
  Sessao,
  TaskCartao
} from '@shared/protocolo'
import { type Aviso, avisosEntre, chaveDaDecisao, marcarSessoes } from './avisos'
import { type Cli, orcaIndisponivel } from './orca/cli'
import { lerConversa } from './orca/conversa'
import * as envio from './orca/envio'
import { lerTela, pedidoIlegivel } from './orca/pedidos'
import {
  type AgenteDoCli,
  type RepoDoCli,
  type TerminalConhecido,
  type TerminalDoCli,
  VALIDADE_DO_CONHECIDO_MS,
  juntarSessoes,
  paineisSemTerminal,
  projetosDosRepos
} from './orca/sessoes'
import { criarDecisoes } from './registro/decisoes'
import { type LeituraDoProjeto, lerProjeto, montarTasks } from './registro/projetos'
import { AVISO_DA_SKILL, estadoDaSkill, instalarSkill, origemDaSkill } from './registro/skill'

/** Ritmos da Decisão 3, em ms: [janela visível, janela em segundo plano]. */
export const RITMOS = {
  agentes: [2_000, 8_000],
  terminais: [6_000, 24_000],
  conversa: [1_500, Number.POSITIVE_INFINITY],
  repos: [60_000, 60_000],
  varredura: [10_000, 10_000]
} as const

const TICK_MS = 250
const DISPATCHES_POR_CICLO = 3
const REVALIDAR_DISPATCH_MS = 60_000
const FALHAS_PARA_FAIXA = 3
const LIMITE_DE_FECHADAS = 20
const TENTATIVAS_DE_DISPATCH = 3
const RELEITURA_DO_PEDIDO_MS = 3_000

export type DepsDoMotor = {
  orca: Cli
  raizDoRepo: string
  janelaVisivel(): boolean
  janelaEmFoco(): boolean
  emitirEstado(estado: Estado): void
  emitirConversa(conversa: Conversa): void
  notificar(aviso: Aviso): void
  /** Troca as mensagens que o Orca cortou pelo texto inteiro da transcrição do agente. Sem ela, ficam cortadas. */
  completarConversa?: (conversa: Conversa, caminhoDoWorkspace: string) => Conversa
  /** Última lista de projetos conhecida: com o Orca fechado, as tasks continuam visíveis (AT-018). */
  projetosGuardados: { ler(): Projeto[]; gravar(projetos: Projeto[]): void }
  agora?: () => number
  log?: (mensagem: string) => void
}

type Proximos = Record<keyof typeof RITMOS, number>

export function criarMotor(deps: DepsDoMotor) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const orca = deps.orca
  const origem = origemDaSkill(deps.raizDoRepo)

  let projetos: Projeto[] = deps.projetosGuardados.ler()
  let agentes: AgenteDoCli[] = []
  let terminais: TerminalDoCli[] = []
  const conhecidos = new Map<string, TerminalConhecido>()
  const paineisPedidos = new Set<string>()
  const pedidos = new Map<string, PedidoDoAgente>()
  const dispatches = new Map<string, { terminal: string | null; em: number; tentativas: number }>()
  const decisoesVistas = new Set<string>()
  const projetosLidos = new Set<string>()
  let listaCortada = false
  const concluidasNaoVistas = new Set<string>()
  const conversasLidas = new Map<string, Conversa>()
  /** Sessões que saíram da lista enquanto o app estava aberto (AT-019). */
  const fechadas = new Map<string, Sessao>()

  let leituras: LeituraDoProjeto[] = []
  let registroSujo = true
  let sessoesPorId = new Map<string, Sessao>()
  let retrato: { sessoes: Sessao[]; tasks: TaskCartao[]; conversas: ConversaSemTask[] } | null = null
  /** Sem retrato confiável para comparar: na abertura e depois que o Orca caiu. Não notifica nem fecha sessões. */
  let semBase = true
  let estadoAtual: Estado = vazio()
  let ultimoEnviado = ''
  let ultimaConversaEnviada = ''

  let situacaoDoOrca: Estado['orca'] = { aberto: false, versao: null, motivo: 'Consultando o Orca…' }
  let falhasSeguidas = 0
  let conversaAberta: string | null = null
  let proximos: Proximos = { agentes: 0, terminais: 0, conversa: 0, repos: 0, varredura: 0 }
  let precisaTerminais = false
  let tickEmCurso = false
  let relogio: ReturnType<typeof setInterval> | null = null
  const vigias = new Map<string, FSWatcher>()

  function vazio(): Estado {
    return {
      agora: agora(),
      orca: { aberto: false, versao: null, motivo: 'Consultando o Orca…' },
      skill: { estado: 'ok', aviso: null },
      projetos: [],
      sessoes: [],
      tasks: [],
      conversas: [],
      estrategias: Object.entries(ESTRATEGIAS as Record<string, string>).map(([nome, rotulo]) => ({ nome, rotulo }))
    }
  }

  const ritmo = (chave: keyof typeof RITMOS): number => RITMOS[chave][deps.janelaVisivel() ? 0 : 1]

  // ---- leitura do Orca ----

  function registrarFalha(erro: unknown): void {
    falhasSeguidas += 1
    if (orcaIndisponivel(erro) || falhasSeguidas >= FALHAS_PARA_FAIXA) {
      if (situacaoDoOrca.aberto) log(`Orca indisponível: ${(erro as Error).message}`)
      situacaoDoOrca = { aberto: false, versao: situacaoDoOrca.versao, motivo: 'O Orca não está aberto ou não respondeu.' }
      agentes = []
      terminais = []
      // Quando o Orca voltar, o primeiro retrato não notifica o que já estava esperando.
      semBase = true
    }
  }

  async function atualizarVersao(): Promise<void> {
    try {
      const status = await orca<{ runtime?: { appVersion?: string } }>(['status'], 10_000)
      situacaoDoOrca = { ...situacaoDoOrca, versao: status.runtime?.appVersion ?? null }
    } catch {
      // a versão é só informativa
    }
  }

  async function atualizarRepos(): Promise<void> {
    try {
      const { repos } = await orca<{ repos: RepoDoCli[] }>(['repo', 'list'])
      const novos = projetosDosRepos(repos ?? [])
      if (JSON.stringify(novos) !== JSON.stringify(projetos)) {
        projetos = novos
        deps.projetosGuardados.gravar(projetos)
        registroSujo = true
      }
      vigiar()
    } catch (erro) {
      registrarFalha(erro)
    }
  }

  async function atualizarAgentes(): Promise<void> {
    try {
      const { agents, truncated } = await orca<{ agents: AgenteDoCli[]; truncated?: boolean }>(['agent', 'list'])
      agentes = agents ?? []
      listaCortada = truncated === true
      const voltou = !situacaoDoOrca.aberto
      falhasSeguidas = 0
      situacaoDoOrca = { aberto: true, versao: situacaoDoOrca.versao, motivo: null }
      if (voltou) {
        await atualizarVersao()
        precisaTerminais = true
        if (!projetos.length) await atualizarRepos()
      }
      if (paineisSemTerminal(agentes, terminais, paineisPedidos).length) precisaTerminais = true
    } catch (erro) {
      registrarFalha(erro)
    }
  }

  async function atualizarTerminais(): Promise<void> {
    try {
      const { terminals } = await orca<{ terminals: TerminalDoCli[] }>(['terminal', 'list'])
      terminais = terminals ?? []
      for (const painel of paineisSemTerminal(agentes, terminais, new Set())) paineisPedidos.add(painel)
      const tempo = agora()
      for (const [painel, conhecido] of conhecidos) if (tempo - conhecido.em > VALIDADE_DO_CONHECIDO_MS * 10) conhecidos.delete(painel)
    } catch (erro) {
      registrarFalha(erro)
    }
  }

  /** Terminal de cada dispatch de worker ainda não resolvido (pista 2 da Decisão 8). */
  async function resolverDispatches(tasks: TaskCartao[]): Promise<boolean> {
    const tempo = agora()
    const faltam = new Set<string>()
    for (const t of tasks) {
      if (t.estado === 'concluida' || t.estado === 'cancelada') continue
      for (const w of t.workers) {
        if (!w.dispatch || !/^[A-Za-z0-9_:-]{4,80}$/.test(w.dispatch)) continue
        const cache = dispatches.get(w.dispatch)
        const desistiu = cache && cache.terminal === null && cache.tentativas >= TENTATIVAS_DE_DISPATCH
        if (!cache || (!w.sessao && !desistiu && tempo - cache.em > REVALIDAR_DISPATCH_MS)) faltam.add(w.dispatch)
      }
    }
    let mudou = false
    for (const dispatch of [...faltam].slice(0, DISPATCHES_POR_CICLO)) {
      try {
        const r = await orca<{ terminal?: string }>(['orchestration', 'worker-show', '--dispatch', dispatch])
        const terminal = typeof r.terminal === 'string' ? r.terminal : null
        const anterior = dispatches.get(dispatch)
        mudou ||= anterior?.terminal !== terminal
        dispatches.set(dispatch, { terminal, em: tempo, tentativas: (anterior?.tentativas ?? 0) + 1 })
      } catch (erro) {
        if (orcaIndisponivel(erro)) return mudou
        dispatches.set(dispatch, { terminal: null, em: tempo, tentativas: (dispatches.get(dispatch)?.tentativas ?? 0) + 1 })
      }
    }
    return mudou
  }

  /**
   * Lê a tela de quem entrou num pedido. A da conversa aberta é relida a cada 3 s: se um pedido novo abriu
   * sem a sessão sair de `waiting`, o cartão não fica mostrando o anterior.
   */
  async function lerPedidosNovos(sessoes: Sessao[]): Promise<boolean> {
    let leu = false
    const tempo = agora()
    for (const s of sessoes) {
      if (!precisaDoMarcus(s.estado) || !s.terminal) continue
      const lido = pedidos.get(s.id)
      const reler = s.id === conversaAberta && deps.janelaVisivel() && lido && tempo - lido.lidoEm > RELEITURA_DO_PEDIDO_MS
      if (lido && !reler) continue
      try {
        const novo = await lerTela(orca, s.terminal)
        leu ||= !lido || novo.assinatura !== lido.assinatura
        pedidos.set(s.id, novo)
      } catch (erro) {
        pedidos.set(s.id, pedidoIlegivel((erro as Error).message, tempo))
        leu = true
      }
    }
    return leu
  }

  // ---- registro dos projetos ----

  function vigiar(): void {
    const pastas = new Set(projetos.map((p) => pastaOrq(p.caminho)).filter((pasta) => existsSync(pasta)))
    for (const [pasta, vigia] of vigias) {
      if (pastas.has(pasta)) continue
      vigia.close()
      vigias.delete(pasta)
    }
    for (const pasta of pastas) {
      if (vigias.has(pasta)) continue
      try {
        const vigia = watch(pasta, { recursive: true }, () => {
          registroSujo = true
        })
        vigia.on('error', () => {
          vigia.close()
          vigias.delete(pasta)
        })
        vigias.set(pasta, vigia)
      } catch {
        // sem vigia nesta pasta: a revarredura a cada 10 s cobre
      }
    }
  }

  // ---- retrato ----

  function recalcular(): void {
    const tempo = agora()
    if (registroSujo) {
      leituras = projetos.map(lerProjeto)
      registroSujo = false
    }
    const base = juntarSessoes(agentes, terminais, projetos, conhecidos, sessoesPorId, tempo)
    for (const id of [...pedidos.keys()]) {
      const s = base.find((x) => x.id === id)
      if (!s || !precisaDoMarcus(s.estado)) pedidos.delete(id)
    }
    const comPedido = base.map((s) => (precisaDoMarcus(s.estado) ? { ...s, pedido: pedidos.get(s.id) ?? null } : s))
    const { tasks, conversas, vinculos, orquestradores } = montarTasks(leituras, comPedido, (d) => dispatches.get(d)?.terminal ?? null)
    gravarPistas(orquestradores)

    const vivas = comPedido.map((s) => ({ ...s, vinculo: vinculos.get(s.id) ?? null }))
    const ids = new Set(vivas.map((s) => s.id))
    for (const id of [...fechadas.keys()]) if (ids.has(id)) fechadas.delete(id)
    // Só conta como fechada a sessão que sumiu com o Orca respondendo e a lista inteira; se o Orca caiu, nada fecha.
    const comparar = situacaoDoOrca.aberto && !semBase ? retrato : null
    if (situacaoDoOrca.aberto) semBase = false
    if (comparar && !listaCortada) {
      for (const anterior of comparar.sessoes) {
        if (ids.has(anterior.id) || anterior.fechada) continue
        fechadas.set(anterior.id, { ...anterior, fechada: true, estado: 'done', terminal: null, aceitaEscrita: false, adormecida: false, pedido: null, marca: null, desde: tempo })
      }
      while (fechadas.size > LIMITE_DE_FECHADAS) fechadas.delete(fechadas.keys().next().value as string)
    }
    const comVinculo = [...vivas, ...fechadas.values()]
    // Decisões de um projeto lido pela primeira vez já existiam: entram como vistas, sem notificar.
    // Um projeto sem leitura válida ainda não conta como lido: a primeira leitura boa é a que semeia.
    const novos = new Set(leituras.filter((l) => !l.erro && !projetosLidos.has(l.projeto.id)).map((l) => l.projeto.id))
    for (const t of tasks) {
      if (!novos.has(t.projetoId)) continue
      for (const d of t.decisoes) if (!d.erro) decisoesVistas.add(chaveDaDecisao(t, d.id))
    }
    const avisos = avisosEntre(comparar, { sessoes: comVinculo, tasks }, decisoesVistas)
    for (const id of novos) projetosLidos.add(id)
    for (const t of tasks) for (const d of t.decisoes) if (!d.erro) decisoesVistas.add(chaveDaDecisao(t, d.id))
    for (const aviso of avisos) if (aviso.tipo === 'concluida' && aviso.sessao) concluidasNaoVistas.add(aviso.sessao)
    const sessoes = marcarSessoes(comVinculo, tasks, concluidasNaoVistas)
    retrato = { sessoes, tasks, conversas }
    sessoesPorId = new Map(sessoes.map((s) => [s.id, s]))

    const skill = estadoDaSkillSeguro()
    estadoAtual = {
      agora: tempo,
      orca: situacaoDoOrca,
      skill: { estado: skill, aviso: skill === 'ok' ? null : AVISO_DA_SKILL[skill] },
      projetos: projetos.map(({ id, nome }) => ({ id, nome })),
      sessoes,
      tasks,
      conversas,
      estrategias: estadoAtual.estrategias
    }
    const { agora: _agora, ...semRelogio } = estadoAtual
    const texto = JSON.stringify(semRelogio)
    if (texto !== ultimoEnviado) {
      ultimoEnviado = texto
      deps.emitirEstado(estadoAtual)
    }
    if (!deps.janelaEmFoco()) for (const aviso of avisos) deps.notificar(aviso)
  }

  function estadoDaSkillSeguro() {
    try {
      return estadoDaSkill(origem)
    } catch {
      return 'ausente' as const
    }
  }

  /** Grava na conversa o id do Orca do orquestrador: a pista mais forte para as próximas leituras. */
  function gravarPistas(orquestradores: Map<string, string>): void {
    for (const leitura of leituras) {
      for (const c of leitura.conversas) {
        const id = orquestradores.get(`${leitura.projeto.id}/${c.id}`)
        // Nunca troca uma pista já gravada: a sessão de uma conversa não muda depois de ligada.
        if (!id || c.orcaSessionId) continue
        try {
          registrarConversa(leitura.projeto.caminho, c.id, { orcaSessionId: id })
          c.orcaSessionId = id
        } catch (erro) {
          log(`não gravou a pista da conversa ${c.id}: ${(erro as Error).message}`)
        }
      }
    }
  }

  function comTextoInteiro(conversa: Conversa): Conversa {
    const sessao = sessoesPorId.get(conversa.sessao)
    const caminho = sessao?.worktreeId.split('::')[1]
    if (!deps.completarConversa || sessao?.agente !== 'claude' || !caminho) return conversa
    try {
      return deps.completarConversa(conversa, caminho)
    } catch (erro) {
      log(`não completou a conversa ${conversa.sessao}: ${(erro as Error).message}`)
      return conversa
    }
  }

  async function atualizarConversa(): Promise<void> {
    const id = conversaAberta
    if (!id) return
    let conversa: Conversa
    try {
      conversa = comTextoInteiro(await lerConversa(orca, id, agora))
      conversasLidas.set(id, conversa)
    } catch (erro) {
      const anterior = conversasLidas.get(id)
      conversa = { ...(anterior ?? { sessao: id, entradas: [], estado: null, lidaEm: agora() }), erro: (erro as Error).message }
    }
    if (conversaAberta !== id) return
    const texto = JSON.stringify({ ...conversa, lidaEm: 0 })
    if (texto !== ultimaConversaEnviada) {
      ultimaConversaEnviada = texto
      deps.emitirConversa(conversa)
    }
  }

  // ---- ciclo ----

  async function tick(): Promise<void> {
    if (tickEmCurso) return
    tickEmCurso = true
    try {
      const tempo = agora()
      let mudou = false
      if (tempo >= proximos.repos) {
        await atualizarRepos()
        proximos.repos = tempo + ritmo('repos')
        mudou = true
      }
      if (tempo >= proximos.agentes) {
        await atualizarAgentes()
        proximos.agentes = tempo + ritmo('agentes')
        mudou = true
      }
      if (situacaoDoOrca.aberto && (precisaTerminais || tempo >= proximos.terminais)) {
        precisaTerminais = false
        await atualizarTerminais()
        proximos.terminais = tempo + ritmo('terminais')
        mudou = true
      }
      if (tempo >= proximos.varredura) {
        registroSujo = true
        proximos.varredura = tempo + ritmo('varredura')
      }
      if (mudou || registroSujo) recalcular()
      if (retrato && situacaoDoOrca.aberto) {
        const leuPedidos = await lerPedidosNovos(retrato.sessoes)
        const resolveu = await resolverDispatches(retrato.tasks)
        if (leuPedidos || resolveu) recalcular()
        await decisoes.entregarPendentes(retrato.tasks)
      }
      if (conversaAberta && deps.janelaVisivel() && tempo >= proximos.conversa) {
        await atualizarConversa()
        proximos.conversa = tempo + ritmo('conversa')
      }
    } catch (erro) {
      log(`ciclo: ${(erro as Error).stack ?? erro}`)
    } finally {
      tickEmCurso = false
    }
  }

  /** Pede o próximo ciclo já, para a tela refletir uma ação do Marcus sem esperar o ritmo. */
  function apressar(): void {
    proximos = { ...proximos, agentes: 0, conversa: 0 }
  }

  /** Lê a lista do Orca na hora, para decidir sobre o estado mais novo de uma sessão antes de escrever nela. */
  async function sessaoFresca(id: string): Promise<Sessao | null> {
    await atualizarAgentes()
    recalcular()
    return sessoesPorId.get(id) ?? null
  }

  async function exigirSessao(id: string): Promise<Sessao> {
    const sessao = await sessaoFresca(id)
    if (!sessao) throw new envio.Recusa('A sessão não está mais aberta no Orca.')
    return sessao
  }

  const decisoes = criarDecisoes({
    projeto: (id) => projetos.find((p) => p.id === id),
    orquestrador: async (projetoId, task) => {
      const id = retrato?.tasks.find((t) => t.projetoId === projetoId && t.id === task)?.orquestrador
      return id ? sessaoFresca(id) : null
    },
    avisar: (sessao, texto) => envio.enviarAvisoFixo(orca, sessao, texto),
    agora
  })

  function projetoPorId(id: string): Projeto {
    const projeto = projetos.find((p) => p.id === id)
    if (!projeto) throw new envio.Recusa('Projeto desconhecido. Ele está registrado no Orca?')
    return projeto
  }

  return {
    iniciar(): void {
      if (relogio) return
      recalcular()
      relogio = setInterval(() => void tick(), TICK_MS)
      void tick()
    },
    parar(): void {
      if (relogio) clearInterval(relogio)
      relogio = null
      for (const vigia of vigias.values()) vigia.close()
      vigias.clear()
    },
    /** Um ciclo, esperado até o fim. O relógio do iniciar() chama o mesmo; os testes chamam direto. */
    ciclo: tick,
    estado: (): Estado => estadoAtual,
    projetos: (): Projeto[] => projetos,
    sessao: (id: string): Sessao | null => sessoesPorId.get(id) ?? null,
    aoMudarVisibilidade(): void {
      proximos = { ...proximos, agentes: Math.min(proximos.agentes, agora() + ritmo('agentes')), conversa: 0 }
    },

    async abrirConversa(id: string): Promise<Conversa> {
      conversaAberta = id
      ultimaConversaEnviada = ''
      if (concluidasNaoVistas.delete(id)) recalcular()
      await atualizarConversa()
      proximos.conversa = agora() + ritmo('conversa')
      return conversasLidas.get(id) ?? { sessao: id, entradas: [], estado: null, lidaEm: agora(), erro: 'Não foi possível ler a conversa.' }
    },
    fecharConversa(): void {
      conversaAberta = null
    },

    async enviar(id: string, texto: string, anexos: string[]): Promise<Recibo> {
      const sessao = await exigirSessao(id)
      const recibo = await envio.enviarMensagem(orca, sessao, texto, anexos)
      apressar()
      return recibo
    },

    async responderPedido(id: string, tecla: string, assinatura: string | null): Promise<RespostaDePedido> {
      const sessao = await exigirSessao(id)
      const resposta = await envio.responderPedido(orca, sessao, tecla, assinatura)
      if (resposta.pedido) pedidos.set(id, resposta.pedido)
      apressar()
      recalcular()
      return resposta
    },

    async lerPedido(id: string): Promise<PedidoDoAgente | null> {
      const sessao = await exigirSessao(id)
      if (!sessao.terminal) return null
      const pedido = await lerTela(orca, sessao.terminal)
      pedidos.set(id, pedido)
      recalcular()
      return pedido
    },

    async responderDecisao(alvo: AlvoDeDecisao, resposta: string): Promise<Entrega> {
      projetoPorId(alvo.projetoId)
      const entrega = await decisoes.responder(alvo, resposta)
      registroSujo = true
      apressar()
      return entrega
    },

    async reavisarDecisao(alvo: AlvoDeDecisao): Promise<Entrega> {
      projetoPorId(alvo.projetoId)
      const entrega = await decisoes.reavisar(alvo)
      registroSujo = true
      return entrega
    },

    async trocarEstrategia(projetoId: string, task: string, nome: string): Promise<Entrega> {
      projetoPorId(projetoId)
      const entrega = await decisoes.trocarEstrategia(projetoId, task, nome)
      registroSujo = true
      apressar()
      return entrega
    },

    async novaConversa(projetoId: string, pedido: string): Promise<{ conversa: string }> {
      const projeto = projetoPorId(projetoId)
      const skill = estadoDaSkillSeguro()
      if (skill !== 'ok') throw new envio.Recusa(AVISO_DA_SKILL[skill])
      if (!situacaoDoOrca.aberto) throw new envio.Recusa('O Orca não está aberto.')
      const aberta = await envio.novaConversa(orca, projeto, pedido)
      if (aberta.terminal && aberta.painel) conhecidos.set(aberta.painel, { handle: aberta.terminal, paneKey: aberta.painel, em: agora() })
      registroSujo = true
      precisaTerminais = true
      apressar()
      return { conversa: aberta.conversa }
    },

    async abrirNoOrca(id: string): Promise<{ ok: boolean; motivo: string | null }> {
      const sessao = sessoesPorId.get(id)
      if (!sessao) return { ok: false, motivo: 'A sessão não está mais na lista do Orca.' }
      try {
        if (sessao.terminal) await orca(['terminal', 'switch', '--terminal', sessao.terminal])
        else await orca(['worktree', 'activate', '--worktree', `id:${sessao.worktreeId}`])
        return { ok: true, motivo: null }
      } catch (erro) {
        return { ok: false, motivo: (erro as Error).message }
      }
    },

    instalarSkill(): { ok: boolean; mensagem: string } {
      try {
        const mensagem = instalarSkill(origem)
        recalcular()
        return { ok: true, mensagem }
      } catch (erro) {
        return { ok: false, mensagem: (erro as Error).message }
      }
    }
  }
}

export type Motor = ReturnType<typeof criarMotor>
