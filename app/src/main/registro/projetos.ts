// Tasks, decisões, eventos e conversas dos projetos, lidos pelo registro do plugin (fonte única do formato),
// e a ligação de cada uma com as sessões que o Orca lista.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  ESTRATEGIAS,
  deduzirFase,
  filaDe,
  lerEventos,
  lerTaskDaPasta,
  listarAvisos,
  listarConversas,
  listarDecisoes,
  pastaOrq,
  pastaTask,
  pastasDasTasks,
  situacaoNaFila
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { andamentoDe } from '@shared/andamento'
import { type Gasto, ehGasto } from '@shared/gasto'
import { ehModoOpencode, ehOrquestradorNoOpencode } from '@shared/modoOpencode'
import { propostaDoDisco } from '@shared/propostaDeTarefa'
import { tempoHumanoDosEventos } from '@shared/uso'
import type {
  AvisoGuardado,
  ConversaSemTask,
  DecisaoCartao,
  EstadoDoWorker,
  EventoTask,
  FilaDaTask,
  HistoricoDaTask,
  Projeto,
  Sessao,
  SituacaoNaFila,
  TaskCartao,
  Vinculo,
  WorkerDaTask
} from '@shared/protocolo'

const ROTULOS = ESTRATEGIAS as Record<string, string>
const LIMITE_DE_EVENTOS = 200

type Bruto = Record<string, unknown>

export type TaskLida = { task: Bruto; decisoes: Bruto[]; avisos?: Bruto[]; eventos: Bruto[]; fase: string | null } | { id: string; erro: string }

export type ConversaLida = {
  id: string
  pedido: string
  iniciadaEm: string
  sessionId: string | null
  terminalId: string | null
  paneKey: string | null
  orcaSessionId: string | null
  /** Conversa aberta num terminal do app: a sessão do Claude Code dela. Única pista que vale para o app. */
  claudeSessionId: string | null
  /**
   * Modo de gasto atual da conversa (Decisão 78). Nulo: conversa sem modo (antiga, do Orca ou trazida) ou valor fora
   * da lista, editado à mão (M12). Opcional só para leituras montadas à mão (testes); `lerProjeto` sempre preenche.
   */
  gasto?: Gasto | null
  /** O último modo que o orquestrador ficou sabendo; diferente de `gasto` = aviso pendente (Decisão 81). */
  gastoAvisado?: Gasto | null
  /** Modo OpenCode (`opencode: true` no JSON). Opcional só para leituras montadas à mão; ausente vale desligado. */
  opencode?: boolean
  /**
   * Orquestrador no OpenCode (ensaio fechado, `orquestradorOpencode: true` e `agente: 'opencode'` no JSON): a conversa
   * não tem `claudeSessionId`, e o orquestrador é o terminal do app gravado em `terminalApp`. Opcional só para leituras
   * montadas à mão; ausente vale o Claude.
   */
  orquestradorOpencode?: boolean
  /** O terminal do app que abriu a conversa (`T-xxxxxxxx`). Só a conversa com o orquestrador no OpenCode liga por ele. */
  terminalApp?: string | null
}

/** A conversa abriu o orquestrador no OpenCode: as duas marcas que o app grava juntas, nunca uma sem a outra. */
const comOrquestradorNoOpencode = (c: ConversaLida): boolean => c.orquestradorOpencode === true && Boolean(c.terminalApp)

/**
 * A sessão é o orquestrador do OpenCode que o app abriu para esta conversa: terminal do app, aberto como orquestrador,
 * no OpenCode, o mesmo terminal gravado na conversa e o catálogo dizendo que é desta conversa.
 */
const ehOrquestradorOpencodeDaConversa = (s: Sessao, c: ConversaLida): boolean =>
  s.origem === 'app' && s.papelNoApp === 'orquestrador' && s.agente === 'opencode' && s.id === c.terminalApp && s.conversa === c.id

export type LeituraDoProjeto = {
  projeto: Projeto
  tasks: TaskLida[]
  conversas: ConversaLida[]
  erro: string | null
  /**
   * A pasta de cada task, na ordem de `tasks`: é por ela que a releitura incremental acha a leitura anterior. Ausente
   * nas leituras montadas à mão (testes): a releitura lê o projeto inteiro.
   */
  pastas?: string[]
}

const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor ? valor : null)

/** O resumo do agora gravado na task. Campo ausente ou mexido à mão vira nulo, e o cartão mostra o que mostrava antes. */
export function resumoDoAgora(valor: unknown): TaskCartao['resumoDoAgora'] {
  if (!valor || typeof valor !== 'object') return null
  const { texto: t, em } = valor as Bruto
  const limpo = typeof t === 'string' ? t.trim().slice(0, 600) : ''
  return limpo ? { texto: limpo, em: typeof em === 'string' ? em : '' } : null
}

const SITUACOES: readonly SituacaoNaFila[] = ['a-confirmar', 'pendente', 'em-andamento', 'concluida', 'cancelada']

/** Fila de uma task sem o campo (a de antes da frente 5) e do cartão de erro: ordem zero, nada mais. */
const FILA_VAZIA: FilaDaTask = { ordem: 0, origem: null, trecho: null, modo: null, motivo: null, iniciadaEm: null, rapida: false, cancelamento: null }

/**
 * A fila da task como o registro a normaliza (`filaDe`, Decisão 63): task antiga, sem o campo, vem com a ordem da
 * criação e começada quando confirmada. Nada é gravado. Os textos são cortados para o retrato não carregar o arquivo.
 */
export function filaDoCartao(task: Bruto): { situacao: SituacaoNaFila; fila: FilaDaTask } {
  const f = filaDe(task) as Record<string, unknown>
  const situacao = situacaoNaFila(task) as SituacaoNaFila
  const c = f.cancelamento && typeof f.cancelamento === 'object' ? (f.cancelamento as Bruto) : null
  return {
    situacao: SITUACOES.includes(situacao) ? situacao : 'a-confirmar',
    fila: {
      ordem: typeof f.ordem === 'number' && Number.isFinite(f.ordem) ? f.ordem : 0,
      origem: f.origem === 'marcus' || f.origem === 'orquestrador' ? f.origem : null,
      trecho: texto(f.trecho)?.slice(0, 300) ?? null,
      modo: f.modo === 'fila' || f.modo === 'paralelo' ? f.modo : null,
      motivo: texto(f.motivo)?.slice(0, 300) ?? null,
      iniciadaEm: texto(f.iniciadaEm),
      rapida: f.rapida === true,
      cancelamento: c ? { por: String(c.por ?? ''), em: String(c.em ?? ''), motivo: String(c.motivo ?? '').slice(0, 300) } : null
    }
  }
}

/** Uma task do projeto, pela pasta: o `task.json`, as decisões, os avisos, os últimos eventos e a fase. */
function lerUmaTask(projeto: Projeto, nome: string): TaskLida {
  const task = lerTaskDaPasta(projeto.caminho, nome) as Bruto
  if (task.erro) return { id: String(task.id), erro: `${task.erro} (${join(pastaOrq(projeto.caminho), 'tasks', String(task.id))})` }
  const pasta = pastaTask(projeto.caminho, String(task.id))
  return {
    task,
    decisoes: listarDecisoes(pasta) as Bruto[],
    avisos: listarAvisos(pasta) as Bruto[],
    eventos: lerEventos(pasta, LIMITE_DE_EVENTOS) as Bruto[],
    fase: deduzirFase(projeto.caminho, task) as string | null
  }
}

function lerConversas(projeto: Projeto): ConversaLida[] {
  return (listarConversas(projeto.caminho) as Bruto[]).map(
    (c): ConversaLida => ({
      id: String(c.id),
      pedido: String(c.pedido ?? '').slice(0, 400),
      iniciadaEm: String(c.iniciadaEm ?? ''),
      sessionId: texto(c.sessionId),
      terminalId: texto(c.terminalId),
      paneKey: texto(c.paneKey),
      orcaSessionId: texto(c.orcaSessionId),
      claudeSessionId: texto(c.claudeSessionId),
      gasto: ehGasto(c.gasto) ? c.gasto : null,
      gastoAvisado: ehGasto(c.gastoAvisado) ? c.gastoAvisado : null,
      opencode: ehModoOpencode(c.opencode),
      // As duas marcas, para um `agente` editado à mão sozinho não tirar a conversa do Claude.
      orquestradorOpencode: ehOrquestradorNoOpencode(c.orquestradorOpencode) && c.agente === 'opencode',
      terminalApp: texto(c.terminalApp)
    })
  )
}

export function lerProjeto(projeto: Projeto): LeituraDoProjeto {
  try {
    const pastas = pastasDasTasks(projeto.caminho) as string[]
    const tasks = pastas.map((nome) => lerUmaTask(projeto, nome))
    return { projeto, tasks, conversas: lerConversas(projeto), erro: null, pastas }
  } catch (erro) {
    return { projeto, tasks: [], conversas: [], erro: (erro as Error).message }
  }
}

/** O que reler de um projeto já lido: as pastas das tasks tocadas e, se pedidas, as conversas. */
export type Releitura = { tasks: ReadonlySet<string>; conversas: boolean }

/** O texto de comparação de cada leitura (uma task, a lista das conversas), montado uma vez por objeto lido. */
const textos = new WeakMap<object, string>()
function textoDe(valor: object): string {
  let texto = textos.get(valor)
  if (texto === undefined) {
    texto = JSON.stringify(valor)
    textos.set(valor, texto)
  }
  return texto
}

/**
 * Relê só o que mudou num projeto já lido (S1 do mapa dos travamentos): as tasks pedidas e, se pedidas, as conversas;
 * o resto vem da leitura anterior. A lista das pastas das tasks só é relida quando pode ter mudado: uma task pedida é
 * nova ou sumiu (o vigia aponta a pasta criada ou apagada), ou vieram as conversas (a varredura de segurança passa por
 * elas uma vez por volta em cada projeto, e é aí que acha a task que o vigia perdeu). `mudou` diz se a leitura ficou
 * diferente: a releitura da varredura que não achou nada não refaz o retrato. Sem leitura anterior boa, lê o projeto
 * inteiro.
 */
export function relerProjeto(projeto: Projeto, anterior: LeituraDoProjeto | undefined, releitura: Releitura): { leitura: LeituraDoProjeto; mudou: boolean } {
  const pastasAntes = anterior?.pastas
  if (!anterior || anterior.erro || !pastasAntes || pastasAntes.length !== anterior.tasks.length) return { leitura: lerProjeto(projeto), mudou: true }
  try {
    const antes = new Map(pastasAntes.map((nome, i) => [nome, anterior.tasks[i]]))
    const raiz = join(pastaOrq(projeto.caminho), 'tasks')
    let listar = releitura.conversas
    const relidas = new Map<string, TaskLida>()
    for (const nome of releitura.tasks) {
      if (!antes.has(nome)) {
        listar = true
        continue
      }
      const nova = lerUmaTask(projeto, nome)
      // Não leu e a pasta não existe mais: a task foi apagada (ou renomeada), e a lista diz o que ficou.
      if ('erro' in nova && !existsSync(join(raiz, nome))) {
        listar = true
        continue
      }
      relidas.set(nome, nova)
    }
    const pastas = listar ? (pastasDasTasks(projeto.caminho) as string[]) : pastasAntes
    let mudou = pastas !== pastasAntes && (pastas.length !== pastasAntes.length || pastas.some((nome, i) => nome !== pastasAntes[i]))
    const tasks = pastas.map((nome) => {
      const velha = antes.get(nome)
      const nova = relidas.get(nome) ?? (velha ? null : lerUmaTask(projeto, nome))
      if (!nova) return velha as TaskLida
      if (velha && textoDe(velha) === textoDe(nova)) return velha
      mudou = true
      return nova
    })
    let conversas = anterior.conversas
    if (releitura.conversas) {
      const novas = lerConversas(projeto)
      if (textoDe(novas) !== textoDe(conversas)) {
        conversas = novas
        mudou = true
      }
    }
    if (!mudou) return { leitura: anterior.projeto === projeto ? anterior : { ...anterior, projeto }, mudou: false }
    return { leitura: { projeto, tasks, conversas, erro: null, pastas }, mudou: true }
  } catch (erro) {
    return { leitura: { projeto, tasks: [], conversas: [], erro: (erro as Error).message }, mudou: true }
  }
}

function paraDecisao(d: Bruto): DecisaoCartao {
  return {
    id: String(d.id),
    tipo: d.tipo === 'confirmar-task' || d.tipo === 'confirmar-tarefa' ? d.tipo : 'decisao',
    ...(d.tipo === 'confirmar-tarefa' ? { tarefa: propostaDoDisco(d.tarefa) } : {}),
    categoria: String(d.categoria ?? ''),
    pergunta: String(d.pergunta ?? ''),
    opcoes: Array.isArray(d.opcoes) ? d.opcoes.map(String) : [],
    origem: texto(d.origem),
    criadaEm: String(d.criadaEm ?? ''),
    resposta: texto(d.resposta),
    respondidaEm: texto(d.respondidaEm),
    avisadaEm: texto(d.avisadaEm),
    erro: texto(d.erro)
  }
}

/** Avisos guardados que ainda esperam o orquestrador, na ordem em que foram criados. Arquivo ilegível fica de fora. */
export function avisosPendentes(avisos: Bruto[] | undefined): AvisoGuardado[] {
  return (avisos ?? [])
    .filter((a) => !a.erro && !a.avisadoEm && typeof a.texto === 'string')
    .map((a) => ({ id: String(a.id), tipo: String(a.tipo ?? ''), chave: String(a.chave ?? ''), texto: String(a.texto).slice(0, 600), criadoEm: String(a.criadoEm ?? '') }))
}

export function paraEvento(e: Bruto): EventoTask {
  const dados: Record<string, string> = {}
  for (const [chave, valor] of Object.entries(e)) {
    if (['v', 'em', 'tipo', 'ator'].includes(chave)) continue
    if (typeof valor === 'string') dados[chave] = valor.slice(0, 600)
  }
  const nome = dados.nome ? (ROTULOS[dados.nome] ?? dados.nome) : ''
  const resumo = dados.resumo || dados.pergunta || dados.resposta || dados.titulo || nome || dados.fase || dados.id || ''
  return { em: String(e.em ?? ''), tipo: String(e.tipo ?? ''), ator: String(e.ator ?? ''), texto: resumo.slice(0, 200), dados }
}

/**
 * Pista antiga: supunha que o id do Orca `claude_<uuid com _>` era o id da sessão do Claude Code. O passo 0 do
 * DESIGN_ORQUESTRADOR_SAIR_DO_ORCA mostrou que não é (`claude_da36f0cd…` é a sessão `7ad952b4…`): a ligação só
 * existe dentro do Orca. A pista não liga nada errado, só raramente ajuda; o id certo vem de `orca/identificar.ts`.
 */
const uuidDaSessao = (id: string): string => id.replace(/^claude_/, '').replace(/_/g, '-')

/**
 * A sessão do orquestrador de uma conversa. Errar aqui é grave: o aviso de decisão é digitado sozinho na sessão
 * ligada. Por isso:
 * - conversa com o id do Orca gravado só liga por esse id. Se a sessão sumiu (fechada, ou `/clear` abriu outra
 *   no mesmo terminal), a conversa fica sem sessão; nenhuma outra herda a task;
 * - sem id gravado, valem o painel devolvido pelo `agent launch` do app, o id da sessão gravado pelo plugin e o
 *   id da conversa no título. O terminal sozinho não vale: ele pode estar hospedando outra sessão.
 */
export function sessaoDaConversa(conversa: ConversaLida, sessoes: Sessao[], projetoId: string): Sessao | null {
  const doProjeto = sessoes.filter((s) => s.projetoId === projetoId && !s.fechada)
  // Orquestrador no OpenCode (ensaio): sem id do Claude Code, só o terminal gravado na conversa, e só se o app o abriu
  // como orquestrador do OpenCode desta mesma conversa. Um worker (do OpenCode ou não) que edite o `terminalApp` para
  // o dele não vira orquestrador; nem o orquestrador de outra conversa. Nenhuma pista do Claude ou do Orca vale aqui.
  if (comOrquestradorNoOpencode(conversa)) {
    return doProjeto.find((s) => ehOrquestradorOpencodeDaConversa(s, conversa) && !s.encerrada) ?? null
  }
  // Conversa do app: o terminal em que a mesma sessão do Claude Code está viva. Depois de um /clear o terminal
  // passa a ter outra sessão e deixa de ser o orquestrador (AT-T14). Terminal encerrado não recebe aviso.
  // Só um terminal que o app abriu como orquestrador assume a conversa: um worker que edite o arquivo da conversa
  // ou anuncie o id de outra sessão não vira orquestrador.
  if (conversa.claudeSessionId) {
    return doProjeto.find((s) => s.origem === 'app' && s.papelNoApp === 'orquestrador' && !s.encerrada && s.claudeSessionId === conversa.claudeSessionId) ?? null
  }
  const doOrca = doProjeto.filter((s) => s.origem !== 'app')
  if (conversa.orcaSessionId) return doOrca.find((s) => s.id === conversa.orcaSessionId) ?? null
  const noTitulo = (s: Sessao) => new RegExp(`\\b${conversa.id}\\b`).test(s.titulo)
  const pistas: ((s: Sessao) => boolean)[] = [
    (s) => conversa.sessionId !== null && (s.id === conversa.sessionId || uuidDaSessao(s.id) === conversa.sessionId),
    (s) => conversa.paneKey !== null && s.painel === conversa.paneKey,
    (s) => conversa.terminalId !== null && s.terminal === conversa.terminalId && noTitulo(s),
    noTitulo
  ]
  for (const pista of pistas) {
    const achada = doOrca.find(pista)
    if (achada) return achada
  }
  return null
}

/**
 * Só para a lista mostrar o papel: o terminal do app que era o orquestrador da conversa e está encerrado (o app
 * fechou e abriu, ou o processo saiu). Não liga a task a ele: aviso de decisão e comando de worker continuam
 * exigindo a sessão viva de `sessaoDaConversa`. Liga pelo mesmo id do Claude Code, então um terminal que passou
 * por `/clear` (outra sessão) não volta a parecer orquestrador. Havendo mais de um, vale o mais recente.
 */
export function orquestradorEncerrado(conversa: ConversaLida, sessoes: Sessao[], projetoId: string): Sessao | null {
  if (comOrquestradorNoOpencode(conversa)) {
    return sessoes.find((s) => s.projetoId === projetoId && !s.fechada && s.encerrada && ehOrquestradorOpencodeDaConversa(s, conversa)) ?? null
  }
  if (!conversa.claudeSessionId) return null
  const candidatos = sessoes.filter(
    (s) =>
      s.projetoId === projetoId &&
      s.origem === 'app' &&
      s.papelNoApp === 'orquestrador' &&
      s.encerrada &&
      !s.fechada &&
      s.claudeSessionId === conversa.claudeSessionId
  )
  return candidatos.sort((a, b) => b.atualizadaEm - a.atualizadaEm)[0] ?? null
}

export const etiquetaDe = (titulo: string): string | null => /\[orq:([a-z0-9][a-z0-9-]{0,63})\]/.exec(titulo)?.[1] ?? null

/**
 * Workers da task, a partir dos eventos `worker-iniciado` (Decisão 8), na ordem em que foram gravados. Um
 * `worker-movido` com `para` tira o worker do app desta task; com `de`, põe aqui o que veio de outra (`worker mover`).
 * A sessão de cada um vem do terminal gravado no evento, do terminal do dispatch do Orca, ou da etiqueta
 * `[orq:<task>]` no título.
 */
/** Modelo, effort e motivo gravados no `worker-iniciado` (ou no `worker-movido` de chegada); campo ausente é o padrão (M9, M16). */
const modeloDoEvento = (e: EventoTask): NonNullable<WorkerDaTask['modelo']> => ({
  id: e.dados.modelo || null,
  effort: e.dados.effort || null,
  motivo: e.dados.motivoModelo || null
})

const ID_DO_APP = /^T-[0-9a-f]{8}$/

/**
 * As sessões indexadas do jeito que `workersDaTask` procura: pelo terminal, os terminais do app pelo id, e pela etiqueta
 * `[task]` do título, por projeto. Montado uma vez por `montarTasks`, não uma vez por task (S2 do mapa dos travamentos).
 */
export type IndiceDeSessoes = {
  porTerminal: Map<string, Sessao>
  doApp: Map<string, Sessao>
  /** `projetoId\ntaskId` → as sessões com a etiqueta, na ordem da lista. */
  porEtiqueta: Map<string, Sessao[]>
}

export function indexarSessoes(sessoes: Sessao[]): IndiceDeSessoes {
  const porTerminal = new Map<string, Sessao>()
  const doApp = new Map<string, Sessao>()
  const porEtiqueta = new Map<string, Sessao[]>()
  for (const s of sessoes) {
    if (s.terminal) porTerminal.set(s.terminal, s)
    if (s.origem === 'app') doApp.set(s.id, s)
    const etiqueta = etiquetaDe(s.titulo)
    if (!etiqueta) continue
    const chave = `${s.projetoId}\n${etiqueta}`
    const lista = porEtiqueta.get(chave)
    if (lista) lista.push(s)
    else porEtiqueta.set(chave, [s])
  }
  return { porTerminal, doApp, porEtiqueta }
}

export function workersDaTask(
  taskId: string,
  eventos: EventoTask[],
  sessoes: Sessao[],
  projetoId: string,
  terminalDoDispatch: (dispatch: string) => string | null,
  indice: IndiceDeSessoes = indexarSessoes(sessoes)
): WorkerDaTask[] {
  const { porTerminal, doApp } = indice
  const chaves = new Set<string>()
  /** Workers do app que saíram desta task: a etiqueta no título não os traz de volta. */
  const saidos = new Set<string>()
  let workers: WorkerDaTask[] = []

  const doAppPeloEvento = (e: EventoTask, workerApp: string, chave: string, resumo: string, papel: string | null): WorkerDaTask => {
    const sessao = doApp.get(workerApp)
    const viva = sessao && !sessao.encerrada
    return {
      chave,
      agente: e.dados.agente || 'worker',
      resumo,
      iniciadoEm: e.em,
      dispatch: workerApp,
      sessao: sessao?.id ?? null,
      estado: (viva ? sessao.estado : 'fechada') as EstadoDoWorker,
      entrega: null,
      // Worker do app: o app sempre sabe; sem o campo, abriu no padrão.
      modelo: modeloDoEvento(e),
      papel: papel || null,
      ...(viva && sessao.fazendoAgora ? { fazendoAgora: sessao.fazendoAgora } : {})
    }
  }

  eventos.forEach((e, i) => {
    // Worker aberto pelo app: o id do terminal dele vem no evento e é a ligação inteira.
    const workerApp = ID_DO_APP.test(e.dados.workerApp ?? '') ? e.dados.workerApp : null
    if (e.tipo === 'worker-movido' && workerApp) {
      if (e.dados.para) {
        const fica = workers.filter((w) => w.dispatch !== workerApp)
        for (const w of workers) if (w.dispatch === workerApp) chaves.delete(w.chave)
        workers = fica
        saidos.add(workerApp)
      } else if (e.dados.de) {
        let chave = workerApp
        if (chaves.has(chave)) chave = `${chave}-${i + 1}`
        chaves.add(chave)
        saidos.delete(workerApp)
        workers.push(doAppPeloEvento(e, workerApp, chave, e.dados.papel || e.texto, e.dados.papel || null))
      }
      return
    }
    if (e.tipo !== 'worker-iniciado') return
    const dispatch = e.dados.dispatch || null
    // O mesmo dispatch registrado duas vezes não pode gerar duas chaves iguais (viram ids de node no Fluxo).
    let chave = workerApp ?? dispatch ?? `evento-${i + 1}`
    if (chaves.has(chave)) chave = `${chave}-${i + 1}`
    chaves.add(chave)
    if (workerApp) {
      saidos.delete(workerApp)
      // O `worker abrir` grava o papel como resumo do `worker-iniciado` (canal/workers.ts).
      workers.push(doAppPeloEvento(e, workerApp, chave, e.texto, e.dados.papel || e.texto))
      return
    }
    const terminal = e.dados.terminal || (dispatch ? terminalDoDispatch(dispatch) : null)
    const sessao = terminal ? porTerminal.get(terminal) : undefined
    workers.push({
      chave,
      agente: e.dados.agente || 'worker',
      resumo: e.texto,
      iniciadoEm: e.em,
      dispatch,
      sessao: sessao?.id ?? null,
      estado: (sessao?.estado ?? (terminal ? 'fechada' : 'desconhecido')) as EstadoDoWorker,
      entrega: null,
      // Worker do Orca: o app não sabe em que modelo nem em que effort ele abriu, a não ser que o evento diga.
      modelo: e.dados.modelo || e.dados.effort ? modeloDoEvento(e) : null
    })
  })

  const usadas = new Set(workers.map((w) => w.sessao).filter((s): s is string => s !== null))
  for (const s of indice.porEtiqueta.get(`${projetoId}\n${taskId}`) ?? []) {
    if (usadas.has(s.id) || saidos.has(s.id)) continue
    const livre = workers.find((w) => !w.sessao && w.agente === s.agente)
    if (livre) {
      livre.sessao = s.id
      livre.estado = s.estado
    } else {
      workers.push({ chave: `sessao-${s.id}`, agente: s.agente, resumo: s.titulo, iniciadoEm: '', dispatch: null, sessao: s.id, estado: s.estado, entrega: null, modelo: null })
    }
  }

  // A entrega vai para o worker do mesmo dispatch; sem dispatch, só quando um único worker pode ser o dono.
  // Na dúvida, fica sem dono: um node marcado como entregue sem ter entregue engana mais que um sem marca.
  for (const e of eventos.filter((x) => x.tipo === 'worker-entrega')) {
    const dispatch = e.dados.workerApp || e.dados.dispatch
    let alvo = dispatch ? workers.find((w) => w.dispatch === dispatch) : undefined
    if (!alvo && !dispatch) {
      const candidatos = workers.filter((w) => !w.entrega && (!e.dados.agente || w.agente === e.dados.agente))
      if (candidatos.length === 1) alvo = candidatos[0]
    }
    if (alvo) alvo.entrega = { status: e.dados.status || 'DONE', resumo: e.texto, em: e.em }
  }
  return workers
}

/**
 * Os eventos de cada leitura de task, já no formato da tela, e a versão deles (os 12 primeiros dígitos do SHA-1 dos
 * eventos lidos). A leitura só é trocada quando a task muda (`relerProjeto`), então cada uma é traduzida uma vez: o
 * `montarTasks` não refaz os 10 mil eventos a cada retrato, e a versão diz à tela quando o histórico mudou.
 */
const historicos = new WeakMap<TaskLida, HistoricoDaTask>()

function historicoDa(lida: Extract<TaskLida, { task: Bruto }>): HistoricoDaTask {
  let historico = historicos.get(lida)
  if (!historico) {
    const eventos = lida.eventos.map(paraEvento)
    const versao = eventos.length ? createHash('sha1').update(JSON.stringify(lida.eventos)).digest('hex').slice(0, 12) : ''
    historico = { versao, eventos }
    historicos.set(lida, historico)
  }
  return historico
}

/**
 * O histórico de uma task das leituras, como o painel da task pede (`task.eventos`): os mesmos eventos que o cartão
 * levava no retrato. Nulo: projeto ou task fora das leituras, ou task ilegível.
 */
export function historicoDaTask(leituras: LeituraDoProjeto[], projetoId: string, taskId: string): HistoricoDaTask | null {
  const lida = leituras.find((l) => l.projeto.id === projetoId)?.tasks.find((t) => 'task' in t && String(t.task.id) === taskId)
  return lida && 'task' in lida ? historicoDa(lida) : null
}

export type Montagem = { tasks: TaskCartao[]; conversas: ConversaSemTask[]; vinculos: Map<string, Vinculo>; orquestradores: Map<string, string> }

/** Monta os cartões de todas as tasks e marca cada sessão como orquestrador, worker ou avulsa. */
export function montarTasks(
  leituras: LeituraDoProjeto[],
  sessoes: Sessao[],
  terminalDoDispatch: (dispatch: string) => string | null
): Montagem {
  const tasks: TaskCartao[] = []
  const conversas: ConversaSemTask[] = []
  const vinculos = new Map<string, Vinculo>()
  /** conversa (projeto/C-xxxx) → orcaSessionId do orquestrador, para o motor gravar a pista forte. */
  const orquestradores = new Map<string, string>()
  const porId = new Map(sessoes.map((s) => [s.id, s]))
  const indice = indexarSessoes(sessoes)

  for (const { projeto, tasks: lidas, conversas: conversasLidas } of leituras) {
    const sessaoDe = new Map<string, Sessao | null>()
    /** Quem a lista mostra como orquestrador da conversa: a sessão viva ou, sem ela, o terminal do app encerrado. */
    const donoNaLista = new Map<string, Sessao>()
    for (const c of conversasLidas) {
      const s = sessaoDaConversa(c, sessoes, projeto.id)
      sessaoDe.set(c.id, s)
      // A pista do Orca só vale para sessão do Orca: a do app já liga pelo id do Claude Code.
      if (s && s.origem !== 'app') orquestradores.set(`${projeto.id}/${c.id}`, s.id)
      const dono = s ?? orquestradorEncerrado(c, sessoes, projeto.id)
      if (dono) {
        donoNaLista.set(c.id, dono)
        const gasto = c.gasto ?? null
        vinculos.set(dono.id, {
          papel: 'orquestrador',
          projetoId: projeto.id,
          tasks: [],
          conversa: c.id,
          gasto,
          avisoDeGastoPendente: gasto !== null && gasto !== (c.gastoAvisado ?? null),
          ...(c.opencode ? { opencode: true } : {})
        })
      }
    }
    const conversaPorId = new Map(conversasLidas.map((c) => [c.id, c]))

    const conversasComTask = new Set<string>()
    for (const lida of lidas) {
      if ('erro' in lida) {
        tasks.push(cartaoComErro(projeto, lida.id, lida.erro))
        continue
      }
      const t = lida.task
      const id = String(t.id)
      const conversa = texto(t.conversa)
      if (conversa) conversasComTask.add(conversa)
      const orquestrador = conversa ? (sessaoDe.get(conversa) ?? null) : null
      // Retomável pela sessão do Claude Code gravada ou, com o orquestrador no OpenCode, pelo terminal gravado.
      const lidaDaConversa = conversa ? conversaPorId.get(conversa) : undefined
      const retomavel = Boolean(lidaDaConversa && (lidaDaConversa.claudeSessionId || comOrquestradorNoOpencode(lidaDaConversa)))
      const { eventos, versao } = historicoDa(lida)
      const workers = workersDaTask(id, eventos, sessoes, projeto.id, terminalDoDispatch, indice)
      const decisoes = lida.decisoes.map(paraDecisao)
      const pendentes = avisosPendentes(lida.avisos)
      const estrategia = t.estrategia as { nome?: string; motivo?: string } | null
      const { situacao, fila } = filaDoCartao(t)
      const base = {
        estado: (['proposta', 'confirmada', 'concluida', 'cancelada'].includes(String(t.estado)) ? t.estado : 'proposta') as TaskCartao['estado'],
        situacao,
        decisoes,
        avisosPendentes: pendentes,
        orquestradorEstado: orquestrador?.estado ?? null,
        workers
      }
      tasks.push({
        chave: `${projeto.id}/${id}`,
        projetoId: projeto.id,
        projeto: projeto.nome,
        id,
        titulo: String(t.titulo ?? id),
        pedido: String(t.pedido ?? ''),
        criterios: Array.isArray(t.criterios) ? t.criterios.map(String) : [],
        estado: base.estado,
        situacao,
        fila,
        andamento: andamentoDe(base),
        fase: lida.fase,
        estrategia: estrategia?.nome
          ? { nome: estrategia.nome, rotulo: ROTULOS[estrategia.nome] ?? estrategia.nome, motivo: estrategia.motivo ?? '' }
          : null,
        conversa,
        orquestrador: orquestrador?.id ?? null,
        orquestradorEstado: orquestrador?.estado ?? null,
        orquestradorRetomavel: !orquestrador && retomavel && base.estado !== 'concluida' && base.estado !== 'cancelada',
        resumoDoAgora: resumoDoAgora(t.agora),
        gasto: (conversa ? conversaPorId.get(conversa)?.gasto : null) ?? null,
        ...(conversa && conversaPorId.get(conversa)?.opencode ? { opencode: true } : {}),
        workers,
        decisoes,
        avisosPendentes: pendentes,
        historico: { quantos: eventos.length, versao },
        tempoHumano: tempoHumanoDosEventos(lida.eventos),
        criadaEm: String(t.criadaEm ?? ''),
        erro: null
      })
      const titulo = { id, titulo: String(t.titulo ?? id) }
      const donoDaTask = conversa ? donoNaLista.get(conversa) : undefined
      if (donoDaTask) vinculos.get(donoDaTask.id)?.tasks.push(titulo)
      for (const w of workers) {
        if (!w.sessao || !porId.has(w.sessao) || vinculos.get(w.sessao)?.papel === 'orquestrador') continue
        vinculos.set(w.sessao, { papel: 'worker', projetoId: projeto.id, tasks: [titulo], conversa: null })
      }
    }

    for (const c of conversasLidas) {
      const sessao = sessaoDe.get(c.id)
      // Conversa fechada e sem task não volta a aparecer: não há o que acompanhar nela.
      if (conversasComTask.has(c.id) || !sessao) continue
      conversas.push({ chave: `${projeto.id}/${c.id}`, projetoId: projeto.id, projeto: projeto.nome, id: c.id, pedido: c.pedido, iniciadaEm: c.iniciadaEm, sessao: sessao.id, gasto: c.gasto ?? null, ...(c.opencode ? { opencode: true } : {}) })
    }
  }
  return { tasks, conversas, vinculos, orquestradores }
}

function cartaoComErro(projeto: Projeto, id: string, erro: string): TaskCartao {
  return {
    chave: `${projeto.id}/${id}`,
    projetoId: projeto.id,
    projeto: projeto.nome,
    id,
    titulo: id,
    pedido: '',
    criterios: [],
    estado: 'proposta',
    situacao: 'a-confirmar',
    fila: FILA_VAZIA,
    andamento: 'parada',
    fase: null,
    estrategia: null,
    conversa: null,
    orquestrador: null,
    orquestradorEstado: null,
    orquestradorRetomavel: false,
    resumoDoAgora: null,
    gasto: null,
    workers: [],
    decisoes: [],
    historico: { quantos: 0, versao: '' },
    criadaEm: '',
    erro
  }
}
