// Inicia, retoma e avisa a sessão do agente orquestrador.
// O plugin só digita em terminais de conversas que ele mesmo abriu ou retomou, e só quando a sessão está parada.
import type { OrcaWorkerApi } from 'orca/worker'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lerConversa, pastaOrq, registrarConversa } from '../skill/orq/scripts/registro.mjs'
import type { Agentes } from './agentes.ts'
import type { AgenteVivo } from './protocol.ts'
import { AVISO_DA_SKILL, estadoDaSkill } from './skill.ts'
import type { Projeto } from './tarefas.ts'

const AGENTE = 'claude'
// Abaixo do prazo máximo que a aba pode esperar por um pedido (120 s).
const ESPERA_MAXIMA_MS = 75_000
const INTERVALO_MS = 700

const pausa = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function criarOrquestrador(orca: OrcaWorkerApi, agentes: Agentes, skill: () => string = estadoDaSkill) {
  const terminaisDoPlugin = new Set<string>()
  /** Sessões abertas pelo plugin cujo id o Orca ainda não informou. */
  const esperandoId = new Map<string, { caminho: string; conversa: string }>()
  /** Uma retomada por conversa de cada vez: dois cliques não abrem duas sessões. */
  const retomadas = new Map<string, Promise<string>>()

  /** O workspace principal do projeto: o que aponta para a pasta do projeto, não um worktree. */
  async function workspaceDoProjeto(projeto: Projeto): Promise<string> {
    const { workspaces } = await orca.host.call('workspace.list', {})
    const doProjeto = workspaces.filter((ws) => ws.projectId === projeto.id)
    const normalizar = (caminho: string) => caminho.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()
    const principal = doProjeto.find((ws) => normalizar(ws.path) === normalizar(projeto.caminho))
    const escolhido = principal ?? doProjeto[0]
    if (!escolhido) throw new Error(`o projeto ${projeto.nome} não tem workspace aberto no Orca`)
    return escolhido.id
  }

  /** A sessão está pronta quando o Orca a lista parada. "Esperando" não serve: pode ser um menu aberto. */
  async function esperarPronto(workspaceId: string, terminalId: string): Promise<string | null> {
    const limite = Date.now() + ESPERA_MAXIMA_MS
    while (Date.now() < limite) {
      const { agents } = await orca.host.call('agents.list', { workspaceId })
      const sessao = agents.find((a) => a.terminalId === terminalId)
      if (sessao?.state === 'done') return sessao.sessionId ?? null
      await pausa(INTERVALO_MS)
    }
    throw new Error('a sessão do orquestrador não ficou pronta a tempo; confira o terminal dela')
  }

  /**
   * Digita uma linha e Enter. Só com a sessão parada: num pedido de permissão ou numa pergunta aberta,
   * o Enter confirmaria a opção destacada.
   */
  async function digitar(terminalId: string, texto: string): Promise<void> {
    if (!terminaisDoPlugin.has(terminalId)) {
      throw new Error('este terminal não é de uma conversa aberta pelo plugin')
    }
    await agentes.retrato()
    const sessao = agentes.porTerminal(terminalId)
    if (!sessao) throw new Error('a sessão do orquestrador não está mais aberta')
    if (sessao.estado === 'working') {
      throw new Error('o orquestrador está no meio de um turno; o aviso será entregue quando ele parar')
    }
    if (sessao.estado !== 'done') {
      throw new Error('a sessão do orquestrador está esperando por você no terminal; o aviso será entregue depois disso')
    }
    // O Orca só deixa um plugin digitar em terminais do workspace que está em foco.
    const emFoco = await orca.host.call('workspace.readContext', {})
    if (emFoco?.workspaceId !== sessao.workspaceId) {
      throw new Error(
        `o workspace de ${sessao.projeto} não está em foco no Orca; o aviso será entregue quando você voltar a ele`
      )
    }
    const { accepted } = await orca.host.call('terminal.sendText', { terminalId, text: texto, enter: true })
    if (!accepted) throw new Error('o terminal recusou a mensagem')
  }

  /** Grava o id da sessão assim que o Orca o informa. */
  function aoVerAgente(agente: AgenteVivo): void {
    const pendente = esperandoId.get(agente.terminalId)
    if (!pendente || !agente.sessionId) return
    registrarConversa(pendente.caminho, pendente.conversa, { sessionId: agente.sessionId })
    esperandoId.delete(agente.terminalId)
  }

  /** Abre uma conversa nova. O pedido vai para um arquivo; no terminal só se digita uma linha fixa. */
  async function novaConversa(projeto: Projeto, pedido: string): Promise<{ conversa: string }> {
    const texto = pedido.trim()
    if (!texto) throw new Error('escreva o pedido antes de iniciar a conversa')
    const estado = skill()
    if (estado === 'ausente' || estado === 'desatualizada') throw new Error(AVISO_DA_SKILL[estado])

    const conversa = `C-${randomBytes(3).toString('hex')}`
    const pasta = join(pastaOrq(projeto.caminho), 'conversas')
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, `${conversa}.md`), `# Pedido do Marcus\n\n${texto}\n`, 'utf8')
    registrarConversa(projeto.caminho, conversa, { agente: AGENTE, sessionId: null })

    const workspaceId = await workspaceDoProjeto(projeto)
    const { terminalId } = await orca.host.call('agent.launch', { workspaceId, agent: AGENTE })
    terminaisDoPlugin.add(terminalId)
    esperandoId.set(terminalId, { caminho: projeto.caminho, conversa })
    // O terminal também fica registrado: é a segunda pista para achar a sessão aberta antes de retomar.
    registrarConversa(projeto.caminho, conversa, { terminalId })
    const sessionId = await esperarPronto(workspaceId, terminalId)
    if (sessionId) {
      registrarConversa(projeto.caminho, conversa, { sessionId })
      esperandoId.delete(terminalId)
    }
    await digitar(
      terminalId,
      `Use a skill orq. Conversa ${conversa}. Projeto em ${projeto.caminho.replace(/\\/g, '/')}. ` +
        `Leia o pedido do Marcus em .claude/orq/conversas/${conversa}.md e siga a skill.`
    )
    await agentes.retrato()
    const aberta = agentes.porTerminal(terminalId)
    if (aberta) aoVerAgente(aberta)
    return { conversa }
  }

  async function localizarOuRetomar(projeto: Projeto, conversa: string | null): Promise<string> {
    const registro = lerConversa(projeto.caminho, conversa)
    const sessionId = registro?.sessionId
    if (typeof sessionId !== 'string' || !sessionId) {
      throw new Error('esta task não está ligada a uma conversa aberta pelo plugin')
    }
    const adotar = (aberta: AgenteVivo): string => {
      // O id vem de um arquivo do projeto: só vale para uma sessão deste projeto e deste agente.
      if (aberta.agente !== AGENTE || aberta.projectId !== projeto.id) {
        throw new Error('a sessão registrada nesta conversa não é do orquestrador deste projeto')
      }
      terminaisDoPlugin.add(aberta.terminalId)
      return aberta.terminalId
    }
    // Retomar uma sessão que já está aberta cria um segundo terminal na mesma conversa. Por isso a busca
    // usa o id da sessão e o terminal registrado, e é repetida uma vez antes de concluir que ela está fechada.
    const procurar = async (): Promise<AgenteVivo | undefined> => {
      await agentes.retrato()
      const porTerminal = typeof registro?.terminalId === 'string' ? agentes.porTerminal(registro.terminalId) : undefined
      return agentes.porSessao(sessionId) ?? (porTerminal && (porTerminal.sessionId ?? sessionId) === sessionId ? porTerminal : undefined)
    }
    let aberta = await procurar()
    if (!aberta) {
      await pausa(1500)
      aberta = await procurar()
    }
    if (aberta) return adotar(aberta)

    orca.log(`retomando a sessão da conversa ${conversa ?? ''}: nenhum terminal aberto com ela`)
    const workspaceId = await workspaceDoProjeto(projeto)
    const { terminalId, started } = await orca.host.call('agent.resume', { workspaceId, agent: AGENTE, sessionId })
    if (!started) {
      await agentes.retrato()
      const jaAberta = agentes.porSessao(sessionId)
      if (!jaAberta) throw new Error('o Orca diz que a sessão já está aberta, mas ela não aparece na lista de agentes')
      return adotar(jaAberta)
    }
    terminaisDoPlugin.add(terminalId)
    registrarConversa(projeto.caminho, conversa as string, { terminalId })
    await esperarPronto(workspaceId, terminalId)
    await agentes.retrato()
    return terminalId
  }

  /** Devolve o terminal da conversa, retomando a sessão pelo id se ela estiver fechada. */
  function garantirSessao(projeto: Projeto, conversa: string | null): Promise<string> {
    const chave = `${projeto.id}/${conversa ?? ''}`
    const emCurso = retomadas.get(chave)
    if (emCurso) return emCurso
    const promessa = localizarOuRetomar(projeto, conversa).finally(() => retomadas.delete(chave))
    retomadas.set(chave, promessa)
    return promessa
  }

  async function avisar(projeto: Projeto, conversa: string | null, texto: string): Promise<void> {
    await digitar(await garantirSessao(projeto, conversa), texto)
  }

  return { novaConversa, garantirSessao, avisar, workspaceDoProjeto, aoVerAgente }
}

export type Orquestrador = ReturnType<typeof criarOrquestrador>
