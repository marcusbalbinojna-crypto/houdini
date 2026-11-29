// Título e resumo de um worker, iguais na lista de Conversas, no painel da task e no node do Fluxo. Uma fonte só:
// as três telas chamam `apresentarWorker` e mostram o que ela devolve. Sem estado próprio.
import { rotuloDoModelo } from './modelos'
import type { TaskCartao, WorkerDaTask } from './protocolo'

/** Acima disto o título é cortado com reticências; o texto inteiro vai na dica. */
export const LIMITE_DO_TITULO_DO_WORKER = 48
/** O "fazendo agora" é uma frase: acima disto, cortado na palavra. */
export const LIMITE_DA_FRASE = 160

/**
 * - entrega, agora, papel: o resumo tem texto próprio;
 * - comecando: só sobrava o papel, que já é o título, e o worker trabalha: "Começando…", em tom apagado;
 * - vazio: só sobrava o papel e o worker não trabalha: sem linha de resumo;
 * - nenhum: sem resumo algum ("sem resumo").
 */
export type OrigemDoResumo = 'entrega' | 'agora' | 'papel' | 'comecando' | 'vazio' | 'nenhum'

export const RESUMO_COMECANDO = 'Começando…'

export type ApresentacaoDoWorker = {
  /** O papel limpo e cortado; sem papel (worker do Orca ou antigo), agente e modelo como antes. */
  titulo: string
  /** O título sem corte, para a dica. Igual a `titulo` quando não houve corte. */
  tituloInteiro: string
  /** Agente, modelo e effort, para a linha secundária. Nulo quando o título já é isso (sem papel). */
  detalhe: string | null
  /** Modelo e effort sem o agente ("Opus 5.5 · high"), para a etiqueta da lista; nulo sem modelo conhecido (Orca). */
  modelo: string | null
  /** Inteiro: quem mostra corta (o Fluxo em 140 caracteres, a lista numa linha pelo CSS). Vazio na origem `vazio`. */
  resumo: string
  origemDoResumo: OrigemDoResumo
}

type WorkerParaApresentar = Pick<WorkerDaTask, 'agente' | 'resumo' | 'estado' | 'entrega' | 'modelo'> & Partial<Pick<WorkerDaTask, 'papel' | 'fazendoAgora'>>

/** "Haiku 5.5 · low", sem o agente; sem modelo conhecido (Orca), só o agente. O nível só entra quando foi escolhido. */
export function modeloCurto(worker: Pick<WorkerDaTask, 'agente' | 'modelo'>): string {
  if (!worker.modelo) return worker.agente || 'Worker'
  const nivel = worker.modelo.effort ? ` · ${worker.modelo.effort}` : ''
  return `${rotuloDoModelo(worker.modelo.id)}${nivel}`
}

/** "claude · Haiku 5.5 · low"; sem modelo conhecido (Orca), só o agente. O nível só entra quando foi escolhido. */
export function linhaDoModelo(worker: Pick<WorkerDaTask, 'agente' | 'modelo'>): string {
  const agente = worker.agente || 'Worker'
  return worker.modelo ? `${agente} · ${modeloCurto(worker)}` : agente
}

/** A etiqueta `[orq:<task>]` e os prefixos que só repetem que é um worker ("autor:", "worker -"). */
const ETIQUETA = /\[orq:[^\]]*\]/gi
const PREFIXO_REDUNDANTE = /^(?:worker|autora?)\s*[:\-–—]\s*/i

/** O papel como título: sem etiqueta nem prefixo redundante, espaços juntados e a primeira letra maiúscula. */
export function papelLimpo(papel: string): string {
  const limpo = papel.replace(ETIQUETA, ' ').replace(/\s+/g, ' ').trim().replace(PREFIXO_REDUNDANTE, '').trim()
  return limpo ? limpo[0].toLocaleUpperCase('pt-BR') + limpo.slice(1) : ''
}

/** Corta em `limite` caracteres contando a reticência, de preferência num espaço, sem pontuação solta no fim. */
export function cortar(texto: string, limite: number): string {
  if (texto.length <= limite) return texto
  const bruto = texto.slice(0, limite - 1)
  const espaco = bruto.lastIndexOf(' ')
  const base = espaco >= limite * 0.6 ? bruto.slice(0, espaco) : bruto
  return `${base.replace(/[\s,;:.·–—-]+$/, '')}…`
}

/**
 * Título, linha secundária e resumo do worker. O resumo, nesta ordem: a entrega registrada ("STATUS: resumo");
 * trabalhando e sem entrega, o que ele está fazendo agora (a primeira frase da última mensagem dele na transcrição);
 * senão, o resumo do `worker-iniciado`, ou "sem resumo". O resumo que só repetiria o título (o papel) não se repete:
 * "Começando…" trabalhando, nada parado.
 */
export function apresentarWorker(worker: WorkerParaApresentar): ApresentacaoDoWorker {
  const papel = worker.papel ? papelLimpo(worker.papel) : ''
  const modelo = linhaDoModelo(worker)
  const titulo = papel ? cortar(papel, LIMITE_DO_TITULO_DO_WORKER) : modelo
  const base = { titulo, tituloInteiro: papel || modelo, detalhe: papel ? modelo : null, modelo: worker.modelo ? modeloCurto(worker) : null }
  if (worker.entrega) {
    return { ...base, resumo: `${worker.entrega.status}: ${worker.entrega.resumo || worker.resumo}`, origemDoResumo: 'entrega' }
  }
  const agora = worker.fazendoAgora?.trim()
  if (worker.estado === 'working' && agora) return { ...base, resumo: agora, origemDoResumo: 'agora' }
  const resumo = worker.resumo?.trim()
  if (resumo && papel && papelLimpo(resumo) === papel) {
    return worker.estado === 'working' ? { ...base, resumo: RESUMO_COMECANDO, origemDoResumo: 'comecando' } : { ...base, resumo: '', origemDoResumo: 'vazio' }
  }
  return resumo ? { ...base, resumo, origemDoResumo: 'papel' } : { ...base, resumo: 'sem resumo', origemDoResumo: 'nenhum' }
}

/** A lista lateral só ganha a linha de resumo quando ele diz algo além do título ("Começando…" fica de fora). */
export const resumoNaLista = (ap: Pick<ApresentacaoDoWorker, 'resumo' | 'origemDoResumo'>): string | null =>
  ap.origemDoResumo === 'comecando' || ap.origemDoResumo === 'vazio' ? null : ap.resumo

/**
 * O worker de uma sessão, para a lista de Conversas. O mesmo terminal pode aparecer em mais de uma task (registrado
 * de novo, movido): vale o iniciado por último.
 */
export function workerDaSessao(sessao: string, tasks: Pick<TaskCartao, 'workers'>[]): WorkerDaTask | null {
  let achado: WorkerDaTask | null = null
  for (const t of tasks) {
    for (const w of t.workers) if (w.sessao === sessao && (!achado || w.iniciadoEm >= achado.iniciadoEm)) achado = w
  }
  return achado
}

// ---- a primeira frase de uma mensagem ----

/** Linha que não tem texto para ler: régua, separador de tabela, linha de tabela. */
const SEM_TEXTO = /^(?:[-*_=]{3,}|\|.*\||[|:\-\s]+)$/

/** Tira a marcação de uma linha de markdown: título, citação, item de lista, ênfase, código, link e imagem. */
function semMarcacao(linha: string): string {
  return linha
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:>\s?)+/, '')
    .replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/(^|[^\p{L}\p{N}*])\*(?!\s)([^*]+?)\*(?![\p{L}\p{N}])/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}_])_(?!\s)([^_]+?)_(?![\p{L}\p{N}])/gu, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * A primeira frase de uma mensagem do agente, sem markdown e sem blocos de código, cortada em `limite`. A frase acaba
 * no primeiro ponto, exclamação, interrogação ou reticência seguido de espaço (o ponto de "fluxo.ts" não conta).
 * Nula quando não sobra texto.
 */
export function primeiraFrase(texto: string, limite: number = LIMITE_DA_FRASE): string | null {
  const semCodigo = String(texto ?? '').replace(/```[\s\S]*?(?:```|$)/g, '\n')
  for (const crua of semCodigo.split(/\r?\n/)) {
    const linha = crua.trim()
    if (!linha || SEM_TEXTO.test(linha)) continue
    const limpa = semMarcacao(linha)
    if (!limpa) continue
    const fim = /[.!?…](?=\s|$)/.exec(limpa)
    return cortar(fim ? limpa.slice(0, fim.index + 1) : limpa, limite)
  }
  return null
}
