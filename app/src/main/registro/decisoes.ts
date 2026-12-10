// Resposta do Marcus a uma decisão, troca de estratégia, "Seguir a fila" e os outros avisos fixos ao orquestrador:
// grava no projeto e avisa. A resposta (ou o aviso, em `avisos/`) é gravada primeiro; a linha fixa pode ficar pendente
// e sai sozinha quando o orquestrador estiver vivo e parado, mesmo depois de reiniciar o app. O "Seguir a fila" não
// grava nada: só sai quando o Marcus clica. Portado do plugin, com o aviso pelo CLI (sem depender do foco).
import {
  criarAviso,
  definirEstrategia,
  lerAviso,
  listarAvisos,
  lerTask,
  listarDecisoes,
  marcarAviso,
  marcarAvisoEntregue,
  pastaTask,
  responderDecisao
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import {
  OPCAO_CONFIRMAR_TAREFA,
  OPCAO_RECUSAR_TAREFA,
  RESPOSTA_DA_RECUSA,
  dadosDaConfirmacao,
  respostaDaConfirmacao,
  respostaDeAjuste
} from '@shared/propostaDeTarefa'
import type { AlvoDeDecisao, AvisoGuardado, Entrega, EsperaDoAviso, Projeto, Sessao, TaskCartao } from '@shared/protocolo'
import type { OrigemDaProgramada, SalvamentoDaTarefa } from '@shared/tarefas'
import { avisoDeWorkerInterrompido } from '../canal/workers'

export const avisoDeDecisao = (task: string, id: string): string =>
  `Decisão ${id} da task ${task} respondida pelo Marcus. Leia .claude/orq/tasks/${task}/decisoes/${id}.json e continue.`

export const avisoDeEstrategia = (task: string, nome: string): string =>
  `O Marcus trocou a estratégia da task ${task} para ${nome}. ` +
  (nome === 'direto'
    ? 'Execute você mesmo, sem worker nem rodadas de revisão, a partir de onde a task está.'
    : `Leia references/estrategias/${nome}.md da skill orq e siga a partir de onde a task está.`)

/** A linha fixa do "Seguir a fila" (Decisão 71, Q2): só sai quando o Marcus clica, nunca a cada mudança da fila. */
export const avisoDeFila = (conversa: string): string =>
  `A fila da conversa ${conversa} tem tasks pendentes e nenhuma em andamento. Rode orq.mjs fila --conversa ${conversa} e inicie a primeira.`

/** O que vai numa linha só quando a task tem mais de um aviso pendente (P-5 da revisão de tokens). */
export type ItensDoLote = { parados: string[]; interrompidos: string[]; decisoes: string[] }

/**
 * A linha de vários avisos da mesma task (P-5 da revisão de tokens): cada aviso abria um turno do orquestrador sobre o
 * contexto inteiro, e os que chegavam juntos saíam um a um. Partes vazias ficam de fora; singular e plural em cada uma.
 * A skill documenta este texto (`Avisos da task ...`): mudou aqui, muda lá.
 */
export function avisoEmLote(task: string, { parados, interrompidos, decisoes }: ItensDoLote): string {
  const lista = (ids: string[]) => ids.join(', ')
  const partes: string[] = []
  if (parados.length) partes.push(parados.length === 1 ? `worker ${parados[0]} parou` : `workers ${lista(parados)} pararam`)
  if (interrompidos.length) {
    partes.push(
      interrompidos.length === 1
        ? `worker ${interrompidos[0]} foi interrompido pelo reinício do app`
        : `workers ${lista(interrompidos)} foram interrompidos pelo reinício do app`
    )
  }
  if (decisoes.length) partes.push(decisoes.length === 1 ? `decisão ${decisoes[0]} respondida` : `decisões ${lista(decisoes)} respondidas`)
  const workers = [...parados, ...interrompidos]
  const passos: string[] = []
  if (workers.length) {
    passos.push(
      workers.length === 1
        ? `Rode "orq.mjs worker listar --task ${task}" e leia o worker com "orq.mjs worker ler --id ${workers[0]}"`
        : `Rode "orq.mjs worker listar --task ${task}" e leia cada worker com "orq.mjs worker ler --id <W>"`
    )
  }
  if (decisoes.length) {
    passos.push(
      decisoes.length === 1
        ? `a resposta está em .claude/orq/tasks/${task}/decisoes/${decisoes[0]}.json`
        : `as respostas estão em .claude/orq/tasks/${task}/decisoes/<D>.json`
    )
  }
  const frase = passos.join('; ')
  return `Avisos da task ${task}: ${partes.join('; ')}. ${frase.charAt(0).toUpperCase()}${frase.slice(1)}. Continue.`
}

/**
 * O worker de um aviso guardado que pode ir no lote; nulo: o aviso sai sozinho, com o texto dele. Vão os de worker
 * parado e os de worker interrompido com o texto de sempre. O de worker não retomado (mesmo tipo) traz o motivo, que a
 * linha do lote perderia: sai sozinho.
 */
function workerDoAviso(task: string, aviso: AvisoGuardado): string | null {
  if (aviso.tipo !== 'worker-parou' && aviso.tipo !== 'worker-interrompido') return null
  const prefixo = `${aviso.tipo}:`
  if (!aviso.chave?.startsWith(prefixo) || aviso.chave.length === prefixo.length) return null
  const worker = aviso.chave.slice(prefixo.length)
  if (aviso.tipo === 'worker-interrompido' && aviso.texto !== avisoDeWorkerInterrompido(worker, task)) return null
  return worker
}

/** Um item pendente que pode ir no lote: resposta de decisão ou aviso de worker. */
type ItemDoLote = { id: string; tipo: 'decisao' | 'worker-parou' | 'worker-interrompido'; worker: string | null }

/** Entre duas tentativas automáticas do mesmo aviso. */
export const INTERVALO_DE_REAVISO_MS = 15_000

/**
 * O orquestrador está parado e o aviso continua sem sair, pelo mesmo motivo, há este tempo: algo na tela dele segura
 * a entrega (diálogo do Claude Code, rascunho que não dá para guardar). O Marcus é avisado uma vez por aviso.
 */
export const ESPERA_PARA_ALERTAR_MS = 60_000

const SEM_ORQUESTRADOR = 'a sessão do orquestrador não está aberta (nem no app, nem no Orca); o aviso fica guardado até ela voltar'

/** Motivo de espera quando o laço nem tenta: o estado do orquestrador já diz que não é hora. */
export function motivoPeloEstado(estado: Exclude<Sessao['estado'], 'done'> | null): string {
  if (estado === null) return SEM_ORQUESTRADOR
  if (estado === 'working') return 'o orquestrador está trabalhando; o aviso sai quando ele parar'
  return 'o orquestrador está esperando você no terminal; o aviso sai depois que você responder'
}

/**
 * Marca entregue, sem digitar, o aviso ainda pendente com esta chave (P-5 da revisão de tokens): o orquestrador já viu
 * por outro caminho o que ele diria. Devolve se havia um. Usado quando ele lê ou espera um worker que já parou.
 */
export function descartarAvisoPendente(projetoCaminho: string, task: string, chave: string): boolean {
  const pendente = (listarAvisos(pastaTask(projetoCaminho, task)) as { id: string; chave?: unknown; avisadoEm?: unknown; erro?: unknown }[]).find(
    (a) => !a.erro && !a.avisadoEm && a.chave === chave
  )
  if (!pendente) return false
  marcarAvisoEntregue(projetoCaminho, task, pendente.id)
  return true
}

/** Aviso novo para a pasta da task (formato em `registro.mjs`, `criarAviso`). */
export type AvisoNovo = { tipo: 'worker-parou' | 'worker-interrompido' | 'estrategia'; chave: string; texto: string }

export type DepsDasDecisoes = {
  projeto(projetoId: string): Projeto | undefined
  /** A sessão do orquestrador da task, com o estado mais novo que o motor conhece. */
  orquestrador(projetoId: string, task: string): Promise<Sessao | null>
  /** Digita a linha fixa. Lança quando não pode (sessão não parada, sem terminal, recusa). */
  avisar(sessao: Sessao, texto: string): Promise<void>
  /** Registro do app: cada motivo novo de espera de um aviso e a entrega depois de esperar. */
  log?: (mensagem: string) => void
  /**
   * O orquestrador está parado e o aviso não sai pelo mesmo motivo há `ESPERA_PARA_ALERTAR_MS`: o Marcus precisa ver
   * (notificação). Chamado uma vez por aviso; volta a valer se o aviso sair e outro ficar preso.
   */
  alertar?: (alerta: { projetoId: string; task: string; id: string; motivo: string; sessao: string }) => void
  /**
   * Diário em disco das esperas (task envio-pelo-chat-nao-chega-ao-agente): chamado só quando o motivo de um aviso
   * muda (`espera`) e quando ele sai depois de esperar (`entregue`), nunca a cada ciclo. `terminal`: o orquestrador.
   */
  diario?: (registro: { tipo: 'espera' | 'entregue'; projetoId: string; task: string; id: string; motivo: string; terminal: string | null }) => void
  /**
   * Cria a Tarefa do cartão "Confirmar a Tarefa" (T14), pela mesma validação do formulário. Ausente: o app não tem as
   * Tarefas ligadas, e o "Confirmar" é recusado sem gravar resposta.
   */
  criarTarefa?: (dados: Record<string, unknown>, origem: OrigemDaProgramada) => SalvamentoDaTarefa
  agora?: () => number
}

const motivoDe = (erro: unknown): string => String((erro as Error)?.message ?? erro)

export function criarDecisoes(deps: DepsDasDecisoes) {
  const agora = deps.agora ?? Date.now
  let fila: Promise<unknown> = Promise.resolve()
  const emFila = <T>(tarefa: () => Promise<T>): Promise<T> => {
    const proxima = fila.then(tarefa, tarefa)
    fila = proxima.catch(() => undefined)
    return proxima
  }
  const ultimaTentativa = new Map<string, number>()
  /**
   * Avisos já digitados cuja marca `avisadaEm` não foi gravada (o arquivo estava preso, por exemplo). O texto não
   * sai de novo: as próximas tentativas só regravam a marca.
   */
  const semMarca = new Set<string>()
  const log = deps.log ?? (() => undefined)
  /** Falha do diário não segura o aviso. */
  const diario: NonNullable<DepsDasDecisoes['diario']> = (registro) => {
    try {
      deps.diario?.(registro)
    } catch {
      // só diagnóstico
    }
  }
  /**
   * Avisos que ainda não saíram: o motivo da última tentativa (ou o estado do orquestrador, quando o laço nem tenta) e
   * desde quando é esse o motivo. Antes, a recusa de cada tentativa era descartada: o aviso preso na tela do
   * orquestrador esperava sem prazo e sem ninguém saber por quê (A-003 da task atualizar-o-houdini-sem-fechar-os-terminais).
   */
  const esperas = new Map<string, EsperaDoAviso & { alertado: boolean }>()
  let esperasMudaram = false

  /**
   * Anota por que o aviso não saiu. Motivo novo vai ao log e recomeça a contagem. O mesmo motivo numa tentativa com
   * o orquestrador parado (`sessao`: houve tentativa de digitar) por `ESPERA_PARA_ALERTAR_MS` alerta o Marcus, uma vez.
   * Num lote, só o primeiro item alerta (`alertavel`): a linha é uma só, o Marcus recebe uma notificação.
   */
  function anotarEspera(alvo: AlvoDeDecisao, chave: string, motivo: string, sessao: string | null, alertavel = true, terminal: string | null = sessao): void {
    const antes = esperas.get(chave)
    if (antes?.motivo !== motivo) {
      esperas.set(chave, { motivo, desde: agora(), alertado: antes?.alertado ?? false })
      esperasMudaram = true
      log(`aviso ${alvo.id} da task ${alvo.task} esperando: ${motivo}`)
      diario({ tipo: 'espera', projetoId: alvo.projetoId, task: alvo.task, id: alvo.id, motivo, terminal })
      return
    }
    if (!sessao || !alertavel || antes.alertado || agora() - antes.desde < ESPERA_PARA_ALERTAR_MS) return
    antes.alertado = true
    log(`aviso ${alvo.id} da task ${alvo.task} preso há ${Math.round((agora() - antes.desde) / 1000)} s com o orquestrador parado: ${motivo}`)
    deps.alertar?.({ projetoId: alvo.projetoId, task: alvo.task, id: alvo.id, motivo, sessao })
  }

  function limparEspera(alvo: AlvoDeDecisao, chave: string, terminal: string | null = null): void {
    const antes = esperas.get(chave)
    if (!antes) return
    esperas.delete(chave)
    esperasMudaram = true
    const segundos = Math.round((agora() - antes.desde) / 1000)
    log(`aviso ${alvo.id} da task ${alvo.task} entregue depois de ${segundos} s esperando (${antes.motivo})`)
    diario({ tipo: 'entregue', projetoId: alvo.projetoId, task: alvo.task, id: alvo.id, motivo: `entregue depois de ${segundos} s esperando (${antes.motivo})`, terminal })
  }

  function projetoDe(projetoId: string): Projeto {
    const projeto = deps.projeto(projetoId)
    if (!projeto) throw new Error('projeto desconhecido')
    return projeto
  }

  const jaAvisada = (projeto: Projeto, task: string, id: string): boolean =>
    Boolean((listarDecisoes(pastaTask(projeto.caminho, task)) as { id: string; avisadaEm?: string }[]).find((d) => d.id === id)?.avisadaEm)

  /** Grava `avisadaEm`. Uma falha aqui não desfaz o aviso já digitado: fica anotada e a marca é tentada de novo. */
  function marcar(projeto: Projeto, alvo: AlvoDeDecisao, chave: string): void {
    try {
      if (/^A-\d{3,}$/.test(alvo.id)) marcarAvisoEntregue(projeto.caminho, alvo.task, alvo.id)
      else marcarAviso(projeto.caminho, alvo.task, alvo.id)
      semMarca.delete(chave)
    } catch {
      semMarca.add(chave)
    }
  }

  /**
   * Aviso guardado na pasta da task (worker parou, worker interrompido, estratégia): relê do disco, digita a linha e só
   * então marca `avisadoEm`. Já marcado (por outro ciclo), não repete.
   */
  function entregarAviso(projetoId: string, task: string, avisoId: string): Promise<Entrega> {
    return emFila(async (): Promise<Entrega> => {
      const projeto = projetoDe(projetoId)
      const alvo = { projetoId, task, id: avisoId }
      const chave = `${projetoId}/${task}/${avisoId}`
      ultimaTentativa.set(chave, agora())
      if (semMarca.has(chave)) {
        marcar(projeto, alvo, chave)
        return { gravada: true, aviso: 'entregue', motivo: null }
      }
      let aviso: { texto?: unknown; avisadoEm?: unknown } | null
      try {
        aviso = lerAviso(projeto.caminho, task, avisoId) as typeof aviso
      } catch (erro) {
        return { gravada: false, aviso: 'nao-entregue', motivo: motivoDe(erro) }
      }
      if (!aviso || typeof aviso.texto !== 'string') return { gravada: false, aviso: 'nao-entregue', motivo: 'aviso ilegível' }
      if (aviso.avisadoEm) {
        limparEspera(alvo, chave)
        return { gravada: true, aviso: 'entregue', motivo: null }
      }
      return digitarNoOrquestrador([{ alvo, chave }], aviso.texto, () => marcar(projeto, alvo, chave))
    })
  }

  /**
   * Digita a linha no orquestrador da task e, só com o texto no terminal, roda `marcarEntregues`. Recusa vira
   * `pendente` com o motivo anotado em cada item da linha (log, painel e, preso com o orquestrador parado, o alerta ao
   * Marcus, pelo primeiro).
   */
  async function digitarNoOrquestrador(itens: { alvo: AlvoDeDecisao; chave: string }[], texto: string, marcarEntregues: () => void): Promise<Entrega> {
    const { alvo } = itens[0]
    const sessao = await deps.orquestrador(alvo.projetoId, alvo.task)
    if (!sessao) {
      for (const i of itens) anotarEspera(i.alvo, i.chave, SEM_ORQUESTRADOR, null)
      return { gravada: true, aviso: 'pendente', motivo: SEM_ORQUESTRADOR }
    }
    try {
      await deps.avisar(sessao, texto)
    } catch (erro) {
      const motivo = motivoDe(erro)
      itens.forEach((i, n) => anotarEspera(i.alvo, i.chave, motivo, sessao.id, n === 0))
      return { gravada: true, aviso: 'pendente', motivo }
    }
    // O texto já está no terminal: daqui em diante é entregue, mesmo que a marca falhe.
    marcarEntregues()
    for (const i of itens) limparEspera(i.alvo, i.chave, sessao.id)
    return { gravada: true, aviso: 'entregue', motivo: null }
  }

  /**
   * Vários itens pendentes da mesma task numa linha só (P-5). Relê cada um do disco, como `avisar` e `entregarAviso`:
   * o que já saiu (ou só esperava a marca) conta como entregue e não vai na linha; aviso ilegível fica de fora. Se
   * sobra um só, sai o texto dele, o de sempre. Devolve quantos saíram e se a linha ficou pendente.
   */
  function entregarLote(projetoId: string, task: string, itens: ItemDoLote[]): Promise<{ entregues: number; pendente: boolean }> {
    return emFila(async () => {
      const projeto = projetoDe(projetoId)
      let entregues = 0
      const naLinha: (ItemDoLote & { alvo: AlvoDeDecisao; chave: string; texto: string })[] = []
      for (const item of itens) {
        const alvo = { projetoId, task, id: item.id }
        const chave = `${projetoId}/${task}/${item.id}`
        ultimaTentativa.set(chave, agora())
        if (semMarca.has(chave)) {
          marcar(projeto, alvo, chave)
          entregues += 1
          continue
        }
        let texto: string
        if (item.tipo === 'decisao') {
          if (jaAvisada(projeto, task, item.id)) {
            limparEspera(alvo, chave)
            entregues += 1
            continue
          }
          texto = avisoDeDecisao(task, item.id)
        } else {
          let aviso: { texto?: unknown; avisadoEm?: unknown } | null
          try {
            aviso = lerAviso(projeto.caminho, task, item.id) as typeof aviso
          } catch {
            continue
          }
          if (!aviso || typeof aviso.texto !== 'string') continue
          if (aviso.avisadoEm) {
            limparEspera(alvo, chave)
            entregues += 1
            continue
          }
          texto = aviso.texto
        }
        naLinha.push({ ...item, alvo, chave, texto })
      }
      if (!naLinha.length) return { entregues, pendente: false }
      const dos = (tipo: ItemDoLote['tipo']) => naLinha.filter((i) => i.tipo === tipo).map((i) => (tipo === 'decisao' ? i.id : (i.worker as string)))
      const texto =
        naLinha.length === 1
          ? naLinha[0].texto
          : avisoEmLote(task, { parados: dos('worker-parou'), interrompidos: dos('worker-interrompido'), decisoes: dos('decisao') })
      const entrega = await digitarNoOrquestrador(naLinha, texto, () => {
        for (const i of naLinha) marcar(projeto, i.alvo, i.chave)
      })
      if (entrega.aviso !== 'entregue') return { entregues, pendente: true }
      return { entregues: entregues + naLinha.length, pendente: false }
    })
  }

  /** Grava um aviso ao orquestrador na pasta da task; sai no próximo ciclo em que ele estiver vivo e parado. */
  function guardar(projetoId: string, task: string, aviso: AvisoNovo): { id: string } {
    return criarAviso(projetoDe(projetoId).caminho, task, aviso) as { id: string }
  }

  /** Avisa e só então marca a decisão como avisada. `repetir` reenvia mesmo um aviso já entregue. */
  function avisar(alvo: AlvoDeDecisao, repetir = false): Promise<Entrega> {
    return emFila(async (): Promise<Entrega> => {
      const projeto = projetoDe(alvo.projetoId)
      const chave = `${alvo.projetoId}/${alvo.task}/${alvo.id}`
      ultimaTentativa.set(chave, agora())
      if (!repetir && semMarca.has(chave)) {
        marcar(projeto, alvo, chave)
        return { gravada: true, aviso: 'entregue', motivo: null }
      }
      if (!repetir && jaAvisada(projeto, alvo.task, alvo.id)) {
        limparEspera(alvo, chave)
        return { gravada: true, aviso: 'entregue', motivo: null }
      }
      return digitarNoOrquestrador([{ alvo, chave }], avisoDeDecisao(alvo.task, alvo.id), () => marcar(projeto, alvo, chave))
    })
  }

  /**
   * Resposta ao cartão "Confirmar a Tarefa" (T14). "Confirmar a Tarefa": cria a Tarefa, ativa, com a origem na conversa
   * da task, e grava a resposta com o id dela. "Recusar" e o texto livre (ajuste ao orquestrador) não criam nada. A
   * Tarefa vem do cartão (o que o Marcus viu ou editou), nunca de um arquivo que o agente alcance depois do clique.
   * Da leitura da decisão à gravação da resposta não há `await`: dois cliques seguidos não criam duas Tarefas.
   */
  function responderProposta(projeto: Projeto, alvo: AlvoDeDecisao, resposta: string, tarefa: Record<string, unknown> | undefined): Promise<Entrega> {
    const recusa = (motivo: string): Promise<Entrega> => Promise.resolve({ gravada: false, aviso: 'nao-entregue', motivo })
    if (resposta !== OPCAO_CONFIRMAR_TAREFA) {
      const texto = resposta === OPCAO_RECUSAR_TAREFA ? RESPOSTA_DA_RECUSA : respostaDeAjuste(resposta)
      if (responderDecisao(projeto.caminho, alvo.task, alvo.id, texto).jaRespondida) return recusa('esta decisão já tinha resposta')
      return avisar(alvo)
    }
    if (!deps.criarTarefa) return recusa('as Tarefas não estão ligadas neste app; nada foi criado')
    if (!tarefa) return recusa('o cartão não mandou a Tarefa; nada foi criado')
    let conversa: unknown = null
    try {
      conversa = (lerTask(projeto.caminho, alvo.task) as { conversa?: unknown }).conversa
    } catch {
      // sem a task legível, a origem fica com o Marcus, que confirmou
    }
    const origem: OrigemDaProgramada = typeof conversa === 'string' && conversa ? `conversa:${conversa}` : 'marcus'
    const salvamento = deps.criarTarefa(dadosDaConfirmacao(tarefa), origem)
    if (!salvamento.ok || !salvamento.programada) return recusa(`a Tarefa não foi criada: ${salvamento.motivo ?? 'recusada'}`)
    log(`Tarefa ${salvamento.programada} criada pelo cartão ${alvo.id} da task ${alvo.task}`)
    responderDecisao(projeto.caminho, alvo.task, alvo.id, respostaDaConfirmacao(String(tarefa.nome ?? '').trim(), salvamento.programada))
    return avisar(alvo)
  }

  return {
    /** Por que o aviso (decisão respondida ou aviso guardado) ainda não saiu, e desde quando; nulo: sem espera anotada. */
    esperaDe(projetoId: string, task: string, id: string): EsperaDoAviso | null {
      const espera = esperas.get(`${projetoId}/${task}/${id}`)
      return espera ? { motivo: espera.motivo, desde: espera.desde } : null
    },

    /** Alguma espera mudou desde a última consulta: o motor refaz o retrato para o painel mostrar o motivo novo. */
    esperasMudaram(): boolean {
      const mudaram = esperasMudaram
      esperasMudaram = false
      return mudaram
    },

    /**
     * Grava primeiro, avisa depois: se o aviso falhar, a resposta já está no projeto. No cartão "Confirmar a Tarefa"
     * (T14), `tarefa` é o que o Marcus viu ou editou: o "Confirmar" cria a Tarefa antes de gravar a resposta, e uma
     * recusa da validação não grava nada (o cartão fica aberto com o motivo).
     */
    async responder(alvo: AlvoDeDecisao, resposta: string, tarefa?: Record<string, unknown>): Promise<Entrega> {
      const projeto = projetoDe(alvo.projetoId)
      const decisao = (listarDecisoes(pastaTask(projeto.caminho, alvo.task)) as { id: string; tipo?: unknown; resposta?: unknown }[]).find((d) => d.id === alvo.id)
      if (decisao?.tipo === 'confirmar-tarefa') {
        if (decisao.resposta) return { gravada: false, aviso: 'nao-entregue', motivo: 'esta decisão já tinha resposta' }
        return responderProposta(projeto, alvo, resposta, tarefa)
      }
      const { jaRespondida } = responderDecisao(projeto.caminho, alvo.task, alvo.id, resposta)
      if (jaRespondida) return { gravada: false, aviso: 'nao-entregue', motivo: 'esta decisão já tinha resposta' }
      return avisar(alvo)
    },

    async reavisar(alvo: AlvoDeDecisao): Promise<Entrega> {
      const projeto = projetoDe(alvo.projetoId)
      const decisao = (listarDecisoes(pastaTask(projeto.caminho, alvo.task)) as { id: string; resposta?: string }[]).find((d) => d.id === alvo.id)
      if (!decisao?.resposta) return { gravada: false, aviso: 'nao-entregue', motivo: 'esta decisão ainda não tem resposta' }
      return avisar(alvo, true)
    },

    /**
     * A cada ciclo: com o orquestrador da task vivo e parado, entrega as respostas de decisão ainda não avisadas e depois
     * os avisos guardados, na ordem em que foram criados. Com mais de um item pendente entre as respostas e os avisos
     * de worker, eles saem juntos numa linha só (`avisoEmLote`, P-5); um item sozinho sai como sempre, sem esperar
     * outros. Cada item respeita o `INTERVALO_DE_REAVISO_MS` dele. Orquestrador ausente, trabalhando ou num pedido:
     * tudo continua no disco para o próximo ciclo (inclusive depois de reiniciar o app). Devolve quantos saíram.
     */
    async entregarPendentes(tasks: TaskCartao[]): Promise<number> {
      let entregues = 0
      const cedo = (chave: string) => agora() - (ultimaTentativa.get(chave) ?? 0) < INTERVALO_DE_REAVISO_MS
      for (const task of tasks) {
        if (task.orquestradorEstado !== 'done') {
          // Sem tentativa: o motivo vem do estado, para o painel dizer por que o aviso ainda está guardado.
          const motivo = motivoPeloEstado(task.orquestradorEstado)
          const alvos = [...task.decisoes.filter((d) => !d.erro && d.resposta && !d.avisadaEm), ...(task.avisosPendentes ?? [])]
          for (const { id } of alvos) anotarEspera({ projetoId: task.projetoId, task: task.id, id }, `${task.projetoId}/${task.id}/${id}`, motivo, null, true, task.orquestrador)
          continue
        }
        const chaveDe = (id: string) => `${task.projetoId}/${task.id}/${id}`
        const lote: ItemDoLote[] = [
          ...task.decisoes.filter((d) => !d.erro && d.resposta && !d.avisadaEm).map((d): ItemDoLote => ({ id: d.id, tipo: 'decisao', worker: null })),
          ...(task.avisosPendentes ?? []).flatMap((a): ItemDoLote[] => {
            const worker = workerDoAviso(task.id, a)
            return worker ? [{ id: a.id, tipo: a.tipo as ItemDoLote['tipo'], worker }] : []
          })
        ].filter((i) => !cedo(chaveDe(i.id)))
        const noLote = new Set<string>()
        if (lote.length > 1) {
          const r = await entregarLote(task.projetoId, task.id, lote)
          entregues += r.entregues
          if (r.pendente) continue
          for (const i of lote) noLote.add(i.id)
        }
        let parou = false
        for (const d of task.decisoes) {
          if (noLote.has(d.id) || d.erro || !d.resposta || d.avisadaEm) continue
          if (cedo(chaveDe(d.id))) continue
          const entrega = await avisar({ projetoId: task.projetoId, task: task.id, id: d.id })
          if (entrega.aviso !== 'entregue') {
            parou = true
            break
          }
          entregues += 1
        }
        if (parou) continue
        for (const a of task.avisosPendentes ?? []) {
          if (noLote.has(a.id) || cedo(chaveDe(a.id))) continue
          const entrega = await entregarAviso(task.projetoId, task.id, a.id)
          // Pendente: o orquestrador deixou de estar parado (o aviso anterior acabou de ser digitado); o resto espera.
          if (entrega.aviso === 'pendente') break
          if (entrega.aviso === 'entregue') entregues += 1
        }
      }
      return entregues
    },

    /**
     * Grava a estratégia, guarda o aviso (uma troca repetida antes da entrega vale a última) e tenta entregar já. Sem o
     * orquestrador parado, o aviso fica `pendente` e sai sozinho depois, como o de decisão.
     */
    async trocarEstrategia(projetoId: string, task: string, nome: string): Promise<Entrega> {
      const projeto = projetoDe(projetoId)
      definirEstrategia(projeto.caminho, task, nome, 'trocada pelo Marcus no app', 'marcus')
      const aviso = guardar(projetoId, task, { tipo: 'estrategia', chave: 'estrategia', texto: avisoDeEstrategia(task, nome) })
      return entregarAviso(projetoId, task, aviso.id)
    },

    /**
     * "Seguir a fila" (Decisão 71): digita a linha fixa no orquestrador da conversa, pela mesma fila dos avisos e só
     * com ele parado. `task` é a primeira pendente: o orquestrador dela é o da conversa. Nada é gravado no registro.
     */
    async seguirFila(projetoId: string, conversa: string, task: string): Promise<Entrega> {
      projetoDe(projetoId)
      return emFila(async (): Promise<Entrega> => {
        const sessao = await deps.orquestrador(projetoId, task)
        if (!sessao) return { gravada: false, aviso: 'nao-entregue', motivo: 'a sessão do orquestrador não está aberta (nem no app, nem no Orca)' }
        try {
          await deps.avisar(sessao, avisoDeFila(conversa))
          return { gravada: false, aviso: 'entregue', motivo: null }
        } catch (erro) {
          return { gravada: false, aviso: 'nao-entregue', motivo: motivoDe(erro) }
        }
      })
    }
  }
}

export type Decisoes = ReturnType<typeof criarDecisoes>
