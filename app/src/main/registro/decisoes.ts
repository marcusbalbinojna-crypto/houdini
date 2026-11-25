// Resposta do Marcus a uma decisão, troca de estratégia, "Seguir a fila" e os outros avisos fixos ao orquestrador:
// grava no projeto e avisa. A resposta (ou o aviso, em `avisos/`) é gravada primeiro; a linha fixa pode ficar pendente
// e sai sozinha quando o orquestrador estiver vivo e parado, mesmo depois de reiniciar o app. O "Seguir a fila" não
// grava nada: só sai quando o Marcus clica. Portado do plugin, com o aviso pelo CLI (sem depender do foco).
import {
  criarAviso,
  definirEstrategia,
  lerAviso,
  listarDecisoes,
  marcarAviso,
  marcarAvisoEntregue,
  pastaTask,
  responderDecisao
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { AlvoDeDecisao, Entrega, EsperaDoAviso, Projeto, Sessao, TaskCartao } from '@shared/protocolo'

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
   */
  function anotarEspera(alvo: AlvoDeDecisao, chave: string, motivo: string, sessao: string | null): void {
    const antes = esperas.get(chave)
    if (antes?.motivo !== motivo) {
      esperas.set(chave, { motivo, desde: agora(), alertado: antes?.alertado ?? false })
      esperasMudaram = true
      log(`aviso ${alvo.id} da task ${alvo.task} esperando: ${motivo}`)
      return
    }
    if (!sessao || antes.alertado || agora() - antes.desde < ESPERA_PARA_ALERTAR_MS) return
    antes.alertado = true
    log(`aviso ${alvo.id} da task ${alvo.task} preso há ${Math.round((agora() - antes.desde) / 1000)} s com o orquestrador parado: ${motivo}`)
    deps.alertar?.({ projetoId: alvo.projetoId, task: alvo.task, id: alvo.id, motivo, sessao })
  }

  function limparEspera(alvo: AlvoDeDecisao, chave: string): void {
    const antes = esperas.get(chave)
    if (!antes) return
    esperas.delete(chave)
    esperasMudaram = true
    log(`aviso ${alvo.id} da task ${alvo.task} entregue depois de ${Math.round((agora() - antes.desde) / 1000)} s esperando (${antes.motivo})`)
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
      return digitarNoOrquestrador(alvo, chave, aviso.texto, () => marcar(projeto, alvo, chave))
    })
  }

  /**
   * Digita a linha no orquestrador da task e, só com o texto no terminal, roda `marcarEntregue`. Recusa vira
   * `pendente` com o motivo anotado (log, painel e, preso com o orquestrador parado, o alerta ao Marcus).
   */
  async function digitarNoOrquestrador(alvo: AlvoDeDecisao, chave: string, texto: string, marcarEntregue: () => void): Promise<Entrega> {
    const sessao = await deps.orquestrador(alvo.projetoId, alvo.task)
    if (!sessao) {
      anotarEspera(alvo, chave, SEM_ORQUESTRADOR, null)
      return { gravada: true, aviso: 'pendente', motivo: SEM_ORQUESTRADOR }
    }
    try {
      await deps.avisar(sessao, texto)
    } catch (erro) {
      const motivo = motivoDe(erro)
      anotarEspera(alvo, chave, motivo, sessao.id)
      return { gravada: true, aviso: 'pendente', motivo }
    }
    // O texto já está no terminal: daqui em diante é entregue, mesmo que a marca falhe.
    marcarEntregue()
    limparEspera(alvo, chave)
    return { gravada: true, aviso: 'entregue', motivo: null }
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
      return digitarNoOrquestrador(alvo, chave, avisoDeDecisao(alvo.task, alvo.id), () => marcar(projeto, alvo, chave))
    })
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

    /** Grava primeiro, avisa depois: se o aviso falhar, a resposta já está no projeto. */
    async responder(alvo: AlvoDeDecisao, resposta: string): Promise<Entrega> {
      const projeto = projetoDe(alvo.projetoId)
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
     * os avisos guardados, na ordem em que foram criados. Orquestrador ausente, trabalhando ou num pedido: tudo
     * continua no disco para o próximo ciclo (inclusive depois de reiniciar o app). Devolve quantos saíram.
     */
    async entregarPendentes(tasks: TaskCartao[]): Promise<number> {
      let entregues = 0
      const cedo = (chave: string) => agora() - (ultimaTentativa.get(chave) ?? 0) < INTERVALO_DE_REAVISO_MS
      for (const task of tasks) {
        if (task.orquestradorEstado !== 'done') {
          // Sem tentativa: o motivo vem do estado, para o painel dizer por que o aviso ainda está guardado.
          const motivo = motivoPeloEstado(task.orquestradorEstado)
          const alvos = [...task.decisoes.filter((d) => !d.erro && d.resposta && !d.avisadaEm), ...(task.avisosPendentes ?? [])]
          for (const { id } of alvos) anotarEspera({ projetoId: task.projetoId, task: task.id, id }, `${task.projetoId}/${task.id}/${id}`, motivo, null)
          continue
        }
        let parou = false
        for (const d of task.decisoes) {
          if (d.erro || !d.resposta || d.avisadaEm) continue
          if (cedo(`${task.projetoId}/${task.id}/${d.id}`)) continue
          const entrega = await avisar({ projetoId: task.projetoId, task: task.id, id: d.id })
          if (entrega.aviso !== 'entregue') {
            parou = true
            break
          }
          entregues += 1
        }
        if (parou) continue
        for (const a of task.avisosPendentes ?? []) {
          if (cedo(`${task.projetoId}/${task.id}/${a.id}`)) continue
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
