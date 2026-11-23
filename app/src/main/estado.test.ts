import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarDecisao, proporTask, registrarConversa } from '../../../plugin/skill/orq/scripts/registro.mjs'
import type { Estado, Projeto, Sessao } from '@shared/protocolo'
import type { Aviso } from './avisos'
import { criarMotor, semRepetidos } from './estado'
import type { SessoesDoApp } from './terminais/sessoesDoApp'
import { ErroDoOrca } from './orca/cli'
import type { AgenteDoCli, TerminalDoCli } from './orca/sessoes'

const raizDoRepo = resolve(__dirname, '..', '..', '..')
const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

/** Orca falso: o teste muda agentes e terminais entre um ciclo e outro. */
function cenario(opcoes: { guardarProjeto?: boolean } = {}) {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-motor-'))
  pastas.push(caminho)
  const projeto: Projeto = { id: 'r1', nome: 'projeto', caminho }
  const orca = {
    aberto: true,
    agentes: [] as AgenteDoCli[],
    terminais: [] as TerminalDoCli[],
    telas: new Map<string, string[]>(),
    chamadas: [] as string[][]
  }
  const agente = (id: string, state: string, painel: string, mudanca: Partial<AgenteDoCli> = {}): AgenteDoCli => ({
    orcaSessionId: id,
    kind: 'terminal',
    agent: 'claude',
    state,
    worktreeId: `r1::${caminho}`,
    workspace: 'main',
    repo: 'projeto',
    hostId: 'local',
    paneKey: painel,
    title: `sessão ${id}`,
    updatedAt: 1,
    ...mudanca
  })
  const terminal = (handle: string, painel: string): TerminalDoCli => {
    const [tabId, leafId] = painel.split(':')
    return { handle, tabId, leafId, writable: true, connected: true }
  }
  let tempo = 1_000_000
  const emitidos: Estado[] = []
  const avisos: Aviso[] = []
  let emFoco = false
  let guardados: Projeto[] = opcoes.guardarProjeto ? [projeto] : []
  const motor = criarMotor({
    orca: async <T,>(args: string[]): Promise<T> => {
      orca.chamadas.push(args)
      if (!orca.aberto) throw new ErroDoOrca('sem-resposta', 'o Orca não respondeu')
      const [a, b] = args
      const r = (valor: unknown) => valor as T
      if (a === 'repo' && b === 'list') return r({ repos: [{ id: 'r1', path: caminho, displayName: 'projeto' }] })
      if (a === 'agent' && b === 'list') return r({ agents: orca.agentes })
      if (a === 'terminal' && b === 'list') return r({ terminals: orca.terminais })
      if (a === 'status') return r({ runtime: { appVersion: '1.4.271' } })
      if (a === 'agent' && b === 'read') return r({ state: 'done', entries: [{ kind: 'message', role: 'assistant', text: 'oi' }] })
      if (a === 'terminal' && b === 'read') return r({ terminal: { tail: orca.telas.get(args[3]) ?? [] } })
      if (a === 'terminal' && b === 'send') return r({ send: { accepted: true, prompt: { stages: ['input_accepted', 'turn_started'] } } })
      if (a === 'orchestration') return r({ terminal: null })
      throw new Error(`chamada inesperada: ${args.join(' ')}`)
    },
    raizDoRepo,
    janelaVisivel: () => true,
    janelaEmFoco: () => emFoco,
    emitirEstado: (e) => emitidos.push(e),
    emitirConversa: () => undefined,
    notificar: (a) => avisos.push(a),
    projetosGuardados: { ler: () => guardados, gravar: (p) => (guardados = p) },
    agora: () => tempo
  })
  const ciclo = async (ms = 2_100) => {
    tempo += ms
    await motor.ciclo()
  }
  return {
    projeto,
    orca,
    agente,
    terminal,
    motor,
    ciclo,
    emitidos,
    avisos,
    focar: (v: boolean) => (emFoco = v),
    guardados: () => guardados
  }
}

describe('motor', () => {
  it('primeiro ciclo: lista sessões com terminal e projeto, e não notifica', async () => {
    const c = cenario()
    c.orca.agentes = [c.agente('s1', 'done', 't1:l1'), c.agente('s2', 'waiting', 't2:l2')]
    c.orca.terminais = [c.terminal('term_1', 't1:l1'), c.terminal('term_2', 't2:l2')]
    c.orca.telas.set('term_2', ['Seguir?', '❯ 1. Sim', '  2. Não'])
    await c.ciclo()
    const e = c.motor.estado()
    expect(e.orca).toMatchObject({ aberto: true, versao: '1.4.271' })
    expect(e.projetos).toEqual([{ id: 'r1', nome: 'projeto' }])
    expect(e.sessoes.map((s) => [s.id, s.terminal, s.marca])).toEqual([
      ['s2', 'term_2', 'pedido'],
      ['s1', 'term_1', null]
    ])
    expect(e.sessoes[0].pedido?.menu?.opcoes.map((o) => o.rotulo)).toEqual(['Sim', 'Não'])
    expect(c.avisos).toEqual([])
    expect(c.guardados().map((p) => p.id)).toEqual(['r1'])
  })

  it('a troca de estratégia lista executar-por-unidade com o rótulo', () => {
    const c = cenario()
    expect(c.motor.estado().estrategias).toContainEqual({ nome: 'executar-por-unidade', rotulo: 'Executar por unidade' })
  })

  it('notifica pedido novo só com a janela fora de foco; fim de turno nunca (SC7)', async () => {
    const c = cenario()
    c.orca.agentes = [c.agente('s1', 'working', 't1:l1'), c.agente('s2', 'working', 't2:l2')]
    c.orca.terminais = [c.terminal('term_1', 't1:l1'), c.terminal('term_2', 't2:l2')]
    await c.ciclo()
    c.orca.agentes = [c.agente('s1', 'done', 't1:l1'), c.agente('s2', 'blocked', 't2:l2')]
    await c.ciclo()
    expect(c.avisos.map((a) => [a.tipo, a.sessao])).toEqual([['pedido', 's2']])

    c.focar(true)
    c.orca.agentes = [c.agente('s1', 'waiting', 't1:l1'), c.agente('s2', 'blocked', 't2:l2')]
    await c.ciclo()
    expect(c.avisos).toHaveLength(1)
  })

  it('decisão nova no registro notifica e marca o orquestrador; conversa sem task aparece antes', async () => {
    const c = cenario()
    registrarConversa(c.projeto.caminho, 'C-abc123', { terminalId: 'term_orq' })
    c.orca.agentes = [c.agente('orq', 'working', 't9:l9', { title: 'Conversa C-abc123' })]
    c.orca.terminais = [c.terminal('term_orq', 't9:l9')]
    await c.ciclo()
    expect(c.motor.estado().conversas.map((x) => [x.id, x.sessao])).toEqual([['C-abc123', 'orq']])

    proporTask(c.projeto.caminho, { titulo: 'Importar', pedido: 'notas', conversa: 'C-abc123' })
    await c.ciclo(10_100)
    const { tasks, sessoes, conversas } = c.motor.estado()
    expect(conversas).toEqual([])
    expect(tasks[0]).toMatchObject({ andamento: 'a-confirmar', orquestrador: 'orq' })
    expect(sessoes[0]).toMatchObject({ id: 'orq', marca: 'decisao', vinculo: { papel: 'orquestrador' } })
    expect(c.avisos.map((a) => a.tipo)).toEqual(['proposta'])

    criarDecisao(c.projeto.caminho, tasks[0].id, { categoria: 'escopo', pergunta: 'Incluir canceladas?', opcoes: ['Sim', 'Não'] })
    await c.ciclo(10_100)
    expect(c.avisos.map((a) => a.tipo)).toEqual(['proposta', 'decisao'])
    const conversa = JSON.parse(readFileSync(join(c.projeto.caminho, '.claude', 'orq', 'conversas', 'C-abc123.json'), 'utf8'))
    expect(conversa.orcaSessionId).toBe('orq')
  })

  it('sessão que some com o Orca respondendo fica na lista como fechada, sem escrita (AT-019)', async () => {
    const c = cenario()
    c.orca.agentes = [c.agente('s1', 'done', 't1:l1')]
    c.orca.terminais = [c.terminal('term_1', 't1:l1')]
    await c.ciclo()
    c.orca.agentes = []
    c.orca.terminais = []
    await c.ciclo(7_000)
    const [s] = c.motor.estado().sessoes
    expect(s).toMatchObject({ id: 's1', fechada: true, terminal: null, aceitaEscrita: false })
    const recibo = await c.motor.enviar('s1', 'oi', []).catch((e) => e)
    expect(recibo).toMatchObject({ situacao: 'nao-entregue' })
    expect(c.orca.chamadas.some((a) => a[1] === 'send')).toBe(false)
  })

  it('Orca fechado: faixa de aviso, tasks lidas dos projetos guardados, nenhuma sessão vira fechada (AT-018)', async () => {
    const c = cenario()
    proporTask(c.projeto.caminho, { titulo: 'Importar', pedido: 'notas' })
    c.orca.agentes = [c.agente('s1', 'done', 't1:l1')]
    await c.ciclo()
    c.orca.aberto = false
    await c.ciclo()
    const e = c.motor.estado()
    expect(e.orca.aberto).toBe(false)
    expect(e.orca.motivo).toContain('Orca')
    expect(e.tasks.map((t) => t.titulo)).toEqual(['Importar'])
    expect(e.sessoes.filter((s) => s.fechada)).toEqual([])

    c.orca.aberto = true
    c.orca.agentes = [c.agente('s1', 'waiting', 't1:l1')]
    await c.ciclo()
    expect(c.motor.estado().orca.aberto).toBe(true)
    // Ao voltar, o primeiro retrato não notifica o que já estava esperando.
    expect(c.avisos).toEqual([])
  })

  it('com o Orca fechado desde a abertura, as tasks aparecem pelos projetos guardados', async () => {
    const c = cenario({ guardarProjeto: true })
    proporTask(c.projeto.caminho, { titulo: 'Guardada', pedido: 'x' })
    c.orca.aberto = false
    await c.ciclo()
    expect(c.motor.estado().tasks.map((t) => t.titulo)).toEqual(['Guardada'])
  })

  it('antes de escrever, relê a lista: se a sessão abriu um pedido, a mensagem não sai', async () => {
    const c = cenario()
    c.orca.agentes = [c.agente('s1', 'done', 't1:l1')]
    c.orca.terminais = [c.terminal('term_1', 't1:l1')]
    await c.ciclo()
    c.orca.agentes = [c.agente('s1', 'waiting', 't1:l1')]
    const recibo = await c.motor.enviar('s1', 'oi', [])
    expect(recibo.situacao).toBe('nao-entregue')
    expect(c.orca.chamadas.some((a) => a[1] === 'send')).toBe(false)

    c.orca.agentes = [c.agente('s1', 'done', 't1:l1')]
    expect((await c.motor.enviar('s1', 'oi', [])).situacao).toBe('entregue')
  })

  it('depois de um /clear no terminal do orquestrador, o aviso de decisão não vai para a sessão nova (C1)', async () => {
    const c = cenario()
    registrarConversa(c.projeto.caminho, 'C-abc123', { terminalId: 'term_orq' })
    const { task } = proporTask(c.projeto.caminho, { titulo: 'Importar', pedido: 'notas', conversa: 'C-abc123' })
    c.orca.agentes = [c.agente('orq', 'working', 't9:l9', { title: 'Conversa C-abc123' })]
    c.orca.terminais = [c.terminal('term_orq', 't9:l9')]
    c.orca.telas.set('term_orq', ['❯ ', '────'])
    await c.ciclo()
    expect(c.motor.estado().tasks[0].orquestrador).toBe('orq')

    // /clear: outra sessão no mesmo terminal e painel, com o mesmo título.
    c.orca.agentes = [c.agente('depois-do-clear', 'done', 't9:l9', { title: 'Conversa C-abc123' })]
    await c.ciclo(10_100)
    expect(c.motor.estado().tasks[0].orquestrador).toBeNull()
    expect(c.motor.estado().sessoes.find((s) => s.id === 'depois-do-clear')?.vinculo).toBeNull()

    const entrega = await c.motor.responderDecisao({ projetoId: 'r1', task: task.id, id: 'D-001' }, 'Confirmar')
    expect(entrega).toMatchObject({ gravada: true, aviso: 'pendente' })
    await c.ciclo(20_000)
    expect(c.orca.chamadas.some((a) => a[1] === 'send')).toBe(false)
  })

  it('sessão do app notifica com o Orca fechado; fim de turno não; a lista do Orca repetida fica com uma entrada', async () => {
    const c = cenario()
    let estadoDoApp: Sessao['estado'] = 'working'
    const doApp = (): Sessao =>
      ({ id: 'T-0000000a', origem: 'app', papelNoApp: 'orquestrador', encerrada: false, claudeSessionId: 's', estadoAproximado: false, agente: 'claude', tipo: 'terminal', estado: estadoDoApp, projetoId: 'r1', projeto: 'projeto', workspace: 'p', worktreeId: `r1::${c.projeto.caminho}`, painel: null, titulo: 'app', ultimaMensagem: '', atualizadaEm: 1, desde: 1, terminal: null, aceitaEscrita: false, adormecida: false, fechada: false, vinculo: null, marca: null, pedido: null }) as Sessao
    const app = { sessoes: () => [doApp()], atualizarAproximados: async () => false, entregarAvisosPendentes: async () => undefined, trabalhando: () => 0 }
    const motor = criarMotor({
      orca: async () => {
        throw new ErroDoOrca('sem-resposta', 'o Orca não respondeu')
      },
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => false,
      janelaEmFoco: () => false,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: (a) => c.avisos.push(a),
      projetosGuardados: { ler: () => [c.projeto], gravar: () => undefined }
    })
    await motor.ciclo()
    expect(motor.estado().orca.aberto).toBe(false)
    expect(motor.estado().terminaisDoApp).toBe(true)
    estadoDoApp = 'waiting'
    motor.marcarApp()
    await motor.ciclo()
    expect(c.avisos.map((a) => [a.tipo, a.sessao])).toEqual([['pedido', 'T-0000000a']])
    estadoDoApp = 'done'
    motor.marcarApp()
    await motor.ciclo()
    expect(c.avisos).toHaveLength(1)
    expect(semRepetidos([{ orcaSessionId: 'a' }, { orcaSessionId: 'a' }, { orcaSessionId: 'b' }])).toHaveLength(2)
  })

  it('só empurra o estado às telas quando algo muda', async () => {
    const c = cenario()
    c.orca.agentes = [c.agente('s1', 'done', 't1:l1')]
    await c.ciclo()
    const depoisDoPrimeiro = c.emitidos.length
    await c.ciclo()
    await c.ciclo()
    expect(c.emitidos.length).toBe(depoisDoPrimeiro)
    c.orca.agentes = [c.agente('s1', 'working', 't1:l1')]
    await c.ciclo()
    expect(c.emitidos.length).toBe(depoisDoPrimeiro + 1)
  })
})
