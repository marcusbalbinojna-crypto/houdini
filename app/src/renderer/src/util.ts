// Textos e agrupamentos que as telas compartilham. Funções puras.
import type { EstadoDoNode } from '@shared/fluxo'
import type { Andamento, EntradaDaConversa, EstadoDoWorker, EstadoSessao, PreferenciasDoPainel, SecaoDoPainel, Sessao, SituacaoNaFila, TaskCartao, VistaDaConversa } from '@shared/protocolo'
import type { EventoDaConversa } from '@shared/protocolo'
import { ordemDeCriacao } from '@shared/protocolo'

export { ordemDeCriacao }

export const ROTULO_DO_ESTADO: Record<EstadoSessao | 'fechada' | 'desconhecido' | 'adormecida' | 'encerrada', string> = {
  working: 'trabalhando',
  waiting: 'esperando você',
  blocked: 'esperando você',
  done: 'parada',
  fechada: 'fechada',
  desconhecido: 'sem sessão ligada',
  adormecida: 'adormecida',
  encerrada: 'encerrada'
}

/**
 * Estado de node do Fluxo com os mesmos rótulos da lista de Conversas (DEFINE_ORQUESTRADOR_TERMINAL M3): "parada",
 * "fechada". "feito" é do worker que entregou e não tem par na lista; "encerrada" e os rótulos dos subagentes vêm no
 * próprio node (`rotuloDoEstado`).
 */
export const ROTULO_DO_NODE: Record<EstadoDoNode, string> = {
  trabalhando: ROTULO_DO_ESTADO.working,
  esperando: ROTULO_DO_ESTADO.waiting,
  parado: ROTULO_DO_ESTADO.done,
  feito: 'feito',
  fechado: ROTULO_DO_ESTADO.fechada
}

export const ROTULO_DO_ANDAMENTO: Record<Andamento, string> = {
  'a-confirmar': 'A confirmar',
  esperando: 'Esperando você',
  'em-andamento': 'Em andamento',
  'na-fila': 'Na fila',
  parada: 'Parada',
  concluida: 'Concluída'
}

/** A situação da task na fila da conversa, como o painel mostra em cada linha (M3). */
export const ROTULO_DA_SITUACAO: Record<SituacaoNaFila, string> = {
  'a-confirmar': 'a confirmar',
  pendente: 'pendente',
  'em-andamento': 'em andamento',
  concluida: 'concluída',
  cancelada: 'cancelada'
}

export const estadoVisivel = (s: Pick<Sessao, 'estado' | 'adormecida' | 'fechada' | 'encerrada'>): EstadoSessao | 'adormecida' | 'fechada' | 'encerrada' =>
  s.encerrada ? 'encerrada' : s.fechada ? 'fechada' : s.adormecida && s.estado === 'done' ? 'adormecida' : s.estado

export const rotuloDoWorker = (estado: EstadoDoWorker): string => ROTULO_DO_ESTADO[estado]

export function tempoDesde(ms: number, agora: number): string {
  if (!ms) return ''
  const segundos = Math.max(0, Math.round((agora - ms) / 1000))
  if (segundos < 45) return 'agora'
  const minutos = Math.round(segundos / 60)
  if (minutos < 60) return `há ${minutos} min`
  const horas = Math.round(minutos / 60)
  if (horas < 24) return `há ${horas} h`
  return `há ${Math.round(horas / 24)} d`
}

export const tempoDeIso = (iso: string, agora: number): string => (iso ? tempoDesde(Date.parse(iso), agora) : '')

/** Duração curta ("menos de 1 min", "12 min", "3 h", "2 d"), para "trabalhando há 12 min". */
export function duracao(ms: number): string {
  const minutos = Math.floor(Math.max(0, ms) / 60_000)
  if (minutos < 1) return 'menos de 1 min'
  if (minutos < 60) return `${minutos} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 24) return `${horas} h`
  return `${Math.floor(horas / 24)} d`
}

/**
 * Trabalhando há este tempo sem nenhuma atualização (`atualizadaEm`): a lista destaca a sessão, discreta, como
 * possivelmente travada. Abaixo disso o normal é um passo longo (build, testes), e o destaque viraria ruído.
 */
export const LIMITE_DE_TRAVADA_MS = 30 * 60_000

/** Trabalhando e sem sinal novo há `LIMITE_DE_TRAVADA_MS` ou mais. Sem hora conhecida, nunca. */
export function estaTravada(s: Pick<Sessao, 'estado' | 'adormecida' | 'fechada' | 'encerrada' | 'atualizadaEm' | 'desde'>, agora: number): boolean {
  if (estadoVisivel(s) !== 'working') return false
  const ultimoSinal = s.atualizadaEm || s.desde
  return ultimoSinal > 0 && agora - ultimoSinal >= LIMITE_DE_TRAVADA_MS
}

/**
 * O rótulo da linha da lista. Com o estado próprio da sessão, leva o tempo nele ("trabalhando há 12 min"); o
 * derivado dos workers e o de encerrada, fechada ou adormecida não, porque `desde` mede o estado do agente.
 */
export function rotuloNaLista(s: Sessao, exibicao: Exibicao, agora: number): string {
  if (exibicao.viaWorkers || estadoVisivel(s) !== s.estado) return exibicao.rotulo
  return rotuloComTempo(exibicao.rotulo, s.desde, agora)
}

/** O rótulo do estado com o tempo nele: "trabalhando há 12 min". Sem `desde`, só o rótulo. */
export const rotuloComTempo = (rotulo: string, desde: number, agora: number): string => (desde > 0 ? `${rotulo} há ${duracao(agora - desde)}` : rotulo)

/** Encerrada, fechada ou adormecida: vai para a seção "Inativas" da lista lateral. Parada (done) não é inativa. */
export const estaInativa = (s: Pick<Sessao, 'estado' | 'adormecida' | 'fechada' | 'encerrada'>): boolean => {
  const estado = estadoVisivel(s)
  return estado === 'encerrada' || estado === 'fechada' || estado === 'adormecida'
}

const ESTA_ATIVO = (estado: string) => estado === 'working' || estado === 'waiting' || estado === 'blocked'
const ESPERA_VOCE = (estado: string) => estado === 'waiting' || estado === 'blocked'

/** O worker trabalha numa das tasks do orquestrador, no mesmo projeto (a ligação que a lista recua). */
export function ligadoAoOrquestrador(orq: Sessao, w: Sessao): boolean {
  if (orq.vinculo?.papel !== 'orquestrador' || w.vinculo?.papel !== 'worker' || w.projeto !== orq.projeto) return false
  const tasks = new Set(orq.vinculo.tasks.map((t) => t.id))
  return w.vinculo.tasks.some((t) => tasks.has(t.id))
}

/** Lâmpada e rótulo da linha. Só exibição: o estado gravado da sessão não muda. */
export type Exibicao = { estado: string; rotulo: string; viaWorkers: boolean }

/**
 * Um orquestrador parado (ou até encerrado, fechado, adormecido) com worker em andamento aparece aceso:
 * "worker esperando você" tem prioridade sobre "worker trabalhando". Se o próprio orquestrador já trabalha
 * ou espera o Marcus, vale o estado dele.
 */
export function exibicaoDaSessao(sessao: Sessao, sessoes: Sessao[]): Exibicao {
  const proprio = estadoVisivel(sessao)
  const base: Exibicao = { estado: proprio, rotulo: ROTULO_DO_ESTADO[proprio], viaWorkers: false }
  if (sessao.vinculo?.papel !== 'orquestrador' || ESTA_ATIVO(proprio)) return base
  const ativos = sessoes.filter((w) => w.id !== sessao.id && ligadoAoOrquestrador(sessao, w)).map(estadoVisivel).filter(ESTA_ATIVO)
  if (!ativos.length) return base
  const esperando = ativos.filter(ESPERA_VOCE).length
  if (esperando) return { estado: 'waiting', rotulo: esperando > 1 ? 'workers esperando você' : 'worker esperando você', viaWorkers: true }
  return { estado: 'working', rotulo: ativos.length > 1 ? 'workers trabalhando' : 'worker trabalhando', viaWorkers: true }
}

/** Como a lista mostra a sessão. Sem vínculo, vale o papel com que o app abriu o terminal; senão, conversa avulsa. */
export type PapelNaLista = 'orquestrador' | 'worker' | 'conversa'

export function papelDaSessao(s: Pick<Sessao, 'vinculo' | 'papelNoApp'>): PapelNaLista {
  if (s.vinculo) return s.vinculo.papel
  return s.papelNoApp === 'orquestrador' || s.papelNoApp === 'worker' ? s.papelNoApp : 'conversa'
}

/** A sessão vai para a seção "Inativas"? O orquestrador inativo com worker em andamento continua entre as ativas. */
export function vaiParaInativas(sessao: Sessao, sessoes: Sessao[]): boolean {
  return estaInativa(sessao) && !exibicaoDaSessao(sessao, sessoes).viaWorkers
}

/** Separa ativas e inativas. `todas` é a lista inteira (sem a busca), para o orquestrador enxergar os workers dele. */
export function separarAtivas(sessoes: Sessao[], todas: Sessao[]): { ativas: Sessao[]; inativas: Sessao[] } {
  const ativas: Sessao[] = []
  const inativas: Sessao[] = []
  for (const s of sessoes) (vaiParaInativas(s, todas) ? inativas : ativas).push(s)
  return { ativas, inativas }
}

/**
 * Um nó da árvore: a sessão e, se for orquestrador, os workers dele embaixo. `inativa`: só no grupo Fixadas, a
 * fixada que iria para o Histórico (`ordenarFixadas`); a linha aparece apagada.
 */
export type NoDaLista = { sessao: Sessao; workers: Sessao[]; inativa?: boolean }
/** `total` conta orquestradores, workers e avulsas do grupo: é o contador do cabeçalho. */
export type GrupoDeProjeto = { projeto: string; nos: NoDaLista[]; total: number; atividade: number }

/**
 * Orquestradores com os workers embaixo; depois as sessões avulsas e os workers sem orquestrador na mesma lista.
 * Sessões da mais nova para a mais antiga pela criação (`ordemDeCriacao`): mensagem nova não muda a posição de
 * ninguém. Os grupos ficam parados: na ordem de `ordemDosProjetos` (os nomes
 * do cadastro de projetos) e, os que não estão nela, depois, em ordem alfabética. A atividade não move um grupo.
 */
export function agruparPorProjeto(sessoes: Sessao[], ordemDosProjetos: string[] = []): GrupoDeProjeto[] {
  const porProjeto = new Map<string, Sessao[]>()
  for (const s of sessoes) porProjeto.set(s.projeto, [...(porProjeto.get(s.projeto) ?? []), s])
  const grupos: GrupoDeProjeto[] = []
  for (const [projeto, lista] of porProjeto) {
    const recentes = [...lista].sort(ordemDeCriacao)
    const usadas = new Set<string>()
    const nos: NoDaLista[] = []
    for (const orq of recentes.filter((s) => s.vinculo?.papel === 'orquestrador')) {
      usadas.add(orq.id)
      const workers = recentes.filter((w) => !usadas.has(w.id) && ligadoAoOrquestrador(orq, w))
      for (const w of workers) usadas.add(w.id)
      nos.push({ sessao: orq, workers })
    }
    for (const s of recentes) if (!usadas.has(s.id)) nos.push({ sessao: s, workers: [] })
    grupos.push({ projeto, nos, total: recentes.length, atividade: Math.max(0, ...recentes.map((s) => s.atualizadaEm)) })
  }
  const posicao = new Map(ordemDosProjetos.map((nome, i) => [nome, i]))
  const lugar = (g: GrupoDeProjeto) => posicao.get(g.projeto) ?? Number.MAX_SAFE_INTEGER
  return grupos.sort((a, b) => lugar(a) - lugar(b) || a.projeto.localeCompare(b.projeto, 'pt-BR'))
}

const URGENCIA: Record<string, number> = { waiting: 0, blocked: 0, working: 1 }

/** Esperando você antes de trabalhando; nenhum dos dois, 'done'. */
export function estadoMaisUrgente(estados: Iterable<string>): string {
  let melhor = 'done'
  for (const estado of estados) if ((URGENCIA[estado] ?? 9) < (URGENCIA[melhor] ?? 9)) melhor = estado
  return melhor
}

/** A lâmpada do cabeçalho de um projeto recolhido: o estado mais urgente entre as sessões dele. */
export const estadoDoGrupo = (grupo: GrupoDeProjeto, exibicao: (s: Sessao) => Exibicao): string =>
  estadoMaisUrgente(grupo.nos.flatMap((no) => [no.sessao, ...no.workers]).map((s) => exibicao(s).estado))

/** Workers recolhidos embaixo do orquestrador: a linha que fica no lugar deles e a lâmpada mais urgente. */
export function resumoDosWorkers(workers: Sessao[], exibicao: (s: Sessao) => Exibicao): { texto: string; estado: string } {
  const estados = workers.map((w) => exibicao(w).estado)
  const trabalhando = estados.filter((e) => e === 'working').length
  const esperando = estados.filter(ESPERA_VOCE).length
  const partes = [workers.length === 1 ? '1 worker' : `${workers.length} workers`]
  if (trabalhando) partes.push(`${trabalhando} trabalhando`)
  if (esperando) partes.push(`${esperando} esperando você`)
  return { texto: partes.join(', '), estado: estadoMaisUrgente(estados) }
}

/** Mostrar o botão de recolher os workers a partir deste número: já com um worker, para esconder a linha dele. */
export const MINIMO_PARA_RECOLHER_WORKERS = 1

/**
 * Andamento das tasks do orquestrador: quantos workers já entregaram, de quantos. Vale a task em curso (as não
 * concluídas); com todas concluídas, todas. Worker fechado sem entrega (abertura que morreu e foi refeita, ou
 * encerrado sem entregar) não conta: ele nunca vai entregar e deixaria o total maior que o trabalho de verdade.
 * Nulo quando não é orquestrador ou a task ainda não tem worker que conte.
 */
export function progressoDaSessao(sessao: Sessao, tasks: TaskCartao[]): { entregues: number; total: number } | null {
  if (sessao.vinculo?.papel !== 'orquestrador') return null
  const daSessao = tasksDaSessao(sessao, tasks)
  const emCurso = daSessao.filter((t) => t.estado !== 'concluida' && t.estado !== 'cancelada')
  const workers = (emCurso.length ? emCurso : daSessao)
    .flatMap((t) => t.workers)
    .filter((w) => w.entrega || w.estado !== 'fechada')
  if (!workers.length) return null
  return { entregues: workers.filter((w) => w.entrega).length, total: workers.length }
}

/**
 * Sessões fixadas no topo, na ordem em que foram fixadas. O orquestrador fixado leva os workers dele; o worker
 * fixado cujo orquestrador também está fixado aparece embaixo dele. `resto` é o que sobra para os projetos.
 */
export function separarFixadas(sessoes: Sessao[], fixadas: string[]): { nos: NoDaLista[]; resto: Sessao[] } {
  if (!fixadas.length) return { nos: [], resto: sessoes }
  const porId = new Map(sessoes.map((s) => [s.id, s]))
  const orqs = fixadas.map((id) => porId.get(id)).filter((s): s is Sessao => s?.vinculo?.papel === 'orquestrador')
  const usadas = new Set<string>()
  const nos: NoDaLista[] = []
  for (const id of fixadas) {
    const s = porId.get(id)
    if (!s || usadas.has(id)) continue
    if (s.vinculo?.papel === 'worker' && orqs.some((o) => o.id !== id && ligadoAoOrquestrador(o, s))) continue
    usadas.add(id)
    const workers = orqs.includes(s)
      ? sessoes.filter((w) => !usadas.has(w.id) && ligadoAoOrquestrador(s, w)).sort(ordemDeCriacao)
      : []
    for (const w of workers) usadas.add(w.id)
    nos.push({ sessao: s, workers })
  }
  return { nos, resto: sessoes.filter((s) => !usadas.has(s.id)) }
}

/**
 * O grupo Fixadas com as inativas (o critério de `vaiParaInativas`) no fim, marcadas para a linha aparecer apagada;
 * cada parte segue na ordem em que foi fixada. `todas` é a lista inteira (sem a busca), para o orquestrador fixado
 * enxergar os workers dele: com worker em andamento, ele continua entre as ativas.
 */
export function ordenarFixadas(nos: NoDaLista[], todas: Sessao[]): NoDaLista[] {
  const ativas: NoDaLista[] = []
  const inativas: NoDaLista[] = []
  for (const no of nos) {
    if (vaiParaInativas(no.sessao, todas)) inativas.push({ ...no, inativa: true })
    else ativas.push(no)
  }
  return [...ativas, ...inativas]
}

/** Para onde o foco vai na lista com a tecla: setas andam uma linha, Home e End vão às pontas. Outra tecla, nulo. */
export function indiceAoNavegar(tecla: string, atual: number, total: number): number | null {
  if (total <= 0) return null
  switch (tecla) {
    case 'ArrowDown':
      return atual < 0 ? 0 : Math.min(atual + 1, total - 1)
    case 'ArrowUp':
      return atual < 0 ? total - 1 : Math.max(atual - 1, 0)
    case 'Home':
      return 0
    case 'End':
      return total - 1
    default:
      return null
  }
}

/** Liga ou desliga um nome (ou id) numa lista de recolhidos ou de fixadas, sem repetir; o novo vai para o fim. */
export const alternarRecolhido = (recolhidos: string[], projeto: string): string[] =>
  recolhidos.includes(projeto) ? recolhidos.filter((p) => p !== projeto) : [...recolhidos, projeto]

/** Abre a seção do painel da task que estava recolhida, ou recolhe a que estava aberta; as outras ficam como estão. */
export const alternarSecaoDoPainel = (painel: PreferenciasDoPainel, secao: SecaoDoPainel): PreferenciasDoPainel => ({ ...painel, [secao]: !painel[secao] })

export function filtrarSessoes(sessoes: Sessao[], busca: string): Sessao[] {
  const termo = busca.trim().toLowerCase()
  if (!termo) return sessoes
  return sessoes.filter((s) => `${s.titulo} ${s.projeto} ${s.agente} ${s.vinculo?.tasks.map((t) => t.titulo).join(' ') ?? ''}`.toLowerCase().includes(termo))
}

// ---- tela Histórico ----

/**
 * As sessões da tela Histórico: as que antes iam para a seção "Inativas" da lateral, pelo mesmo critério
 * (`vaiParaInativas`), menos as fixadas, que seguem no grupo Fixadas. As com marca "Precisa de você" também entram,
 * como entravam nas Inativas.
 */
export const sessoesDoHistorico = (todas: Sessao[], fixadas: string[]): Sessao[] => separarAtivas(separarFixadas(todas, fixadas).resto, todas).inativas

export type PeriodoDoHistorico = 'hoje' | '7d' | '30d' | 'tudo'

export const PERIODOS_DO_HISTORICO: { periodo: PeriodoDoHistorico; rotulo: string }[] = [
  { periodo: 'hoje', rotulo: 'Hoje' },
  { periodo: '7d', rotulo: '7 dias' },
  { periodo: '30d', rotulo: '30 dias' },
  { periodo: 'tudo', rotulo: 'Tudo' }
]

/**
 * A hora da sessão no Histórico: a última atividade (`atualizadaEm`), senão quando ela entrou no estado (`desde`).
 * É o mesmo "há 3 h" que a linha da lateral mostra. Zero: hora desconhecida.
 */
export const horaNoHistorico = (s: Pick<Sessao, 'atualizadaEm' | 'desde'>): number => s.atualizadaEm || s.desde

const DIA_MS = 24 * 60 * 60_000

/** De quando o período começa, em ms; nulo em "tudo". "Hoje" começa à meia-noite local; 7 e 30 dias contam de agora. */
export function inicioDoPeriodo(periodo: PeriodoDoHistorico, agora: number): number | null {
  if (periodo === 'tudo') return null
  if (periodo === 'hoje') return new Date(agora).setHours(0, 0, 0, 0)
  return agora - (periodo === '7d' ? 7 : 30) * DIA_MS
}

export type FiltroDoHistorico = { busca: string; projeto: string | null; periodo: PeriodoDoHistorico }

/**
 * Busca (a mesma da lateral), projeto (`Sessao.projeto`; nulo, todos) e período juntos, da mais recente para a mais
 * antiga. O começo do período entra; sessão de hora desconhecida só aparece em "tudo".
 */
export function filtrarHistorico(sessoes: Sessao[], filtro: FiltroDoHistorico, agora: number): Sessao[] {
  const inicio = inicioDoPeriodo(filtro.periodo, agora)
  return filtrarSessoes(sessoes, filtro.busca)
    .filter((s) => (filtro.projeto === null || s.projeto === filtro.projeto) && (inicio === null || (horaNoHistorico(s) > 0 && horaNoHistorico(s) >= inicio)))
    .sort((a, b) => horaNoHistorico(b) - horaNoHistorico(a) || ordemDeCriacao(a, b))
}

/** Tasks em que a sessão trabalha: as do vínculo, com o cartão completo. */
export function tasksDaSessao(sessao: Sessao | null, tasks: TaskCartao[]): TaskCartao[] {
  if (!sessao?.vinculo) return []
  const ids = new Set(sessao.vinculo.tasks.map((t) => `${sessao.vinculo?.projetoId}/${t.id}`))
  return tasks.filter((t) => ids.has(t.chave))
}

export const nomeDoArquivo = (caminho: string): string => caminho.split(/[\\/]/).pop() || caminho

// ---- chat da conversa (sessões do Orca e do app) ----

export type BlocoDaConversa =
  | { tipo: 'mensagem'; entrada: EntradaDaConversa }
  | { tipo: 'ferramentas'; nomes: string[] }
  | { tipo: 'evento'; evento: EventoDaConversa; texto: string }

/**
 * Entradas só de ferramenta seguidas viram uma linha: "Bash ×3 · Read · Edit". Entrada com evento (aviso do app,
 * notificação do Claude Code) vira linha de evento, nunca balão do Marcus.
 */
export function emBlocos(entradas: EntradaDaConversa[]): BlocoDaConversa[] {
  const blocos: BlocoDaConversa[] = []
  for (const e of entradas) {
    if (e.evento) blocos.push({ tipo: 'evento', evento: e.evento, texto: e.texto })
    else if (e.texto.trim()) blocos.push({ tipo: 'mensagem', entrada: e })
    if (e.ferramentas.length) {
      const ultimo = blocos[blocos.length - 1]
      if (ultimo?.tipo === 'ferramentas' && !e.texto.trim()) ultimo.nomes.push(...e.ferramentas)
      else blocos.push({ tipo: 'ferramentas', nomes: [...e.ferramentas] })
    }
  }
  return blocos
}

/** FNV-1a de 32 bits: resumo curto do texto para a chave do bloco (não é segurança, só identidade). */
function resumoDoTexto(texto: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/**
 * A chave de cada bloco do chat pelo conteúdo, não pela posição. O chat mostra as últimas 60 entradas: com a chave
 * pela posição, cada entrada nova empurrava todas uma casa e o React refazia o Markdown de todas as mensagens. Pelo
 * conteúdo, só a nova (ou a que mudou) é refeita. Conteúdo repetido ganha `#1`, `#2`…: as chaves nunca se repetem.
 */
export function chavesDosBlocos(blocos: readonly BlocoDaConversa[]): string[] {
  const vistas = new Map<string, number>()
  return blocos.map((bloco) => {
    const base =
      bloco.tipo === 'mensagem'
        ? `m:${bloco.entrada.papel}:${bloco.entrada.texto.length}:${resumoDoTexto(bloco.entrada.texto)}`
        : bloco.tipo === 'evento'
          ? `e:${bloco.evento.tipo}:${bloco.texto.length}:${resumoDoTexto(`${bloco.evento.resumo}\n${bloco.texto}`)}`
          : `f:${resumoDoTexto(bloco.nomes.join('\n'))}`
    const vez = vistas.get(base) ?? 0
    vistas.set(base, vez + 1)
    return vez ? `${base}#${vez}` : base
  })
}

/** A mesma ferramenta seguida conta uma vez só, com quantas vezes. */
export function contarFerramentas(nomes: string[]): { nome: string; vezes: number }[] {
  const lista: { nome: string; vezes: number }[] = []
  for (const nome of nomes) {
    const ultimo = lista[lista.length - 1]
    if (ultimo?.nome === nome) ultimo.vezes += 1
    else lista.push({ nome, vezes: 1 })
  }
  return lista
}

/** Sessão do app com chat: só a do Claude Code, que grava a transcrição que o app lê. As outras ficam no terminal. */
export const temChat = (sessao: Pick<Sessao, 'origem' | 'agente'>): boolean => sessao.origem === 'app' && sessao.agente === 'claude'

/**
 * A vista do centro de uma sessão do app: a escolhida nela, senão a padrão de Ajustes (terminal até o Marcus trocar,
 * pedido de 29/11). Sessão sem chat (Codex, Orca) fica sempre no terminal.
 */
export function vistaDaSessao(
  sessao: Pick<Sessao, 'id' | 'origem' | 'agente'>,
  vistas: Record<string, VistaDaConversa>,
  padrao: VistaDaConversa = 'terminal'
): VistaDaConversa {
  if (!temChat(sessao)) return 'terminal'
  return vistas[sessao.id] ?? padrao
}

/**
 * Iniciais do projeto para o quadradinho sem logo: a primeira letra (ou algarismo) das duas primeiras palavras, ou só
 * a da palavra única. Espaço, hífen, sublinhado e ponto separam palavras; o acento fica ("Énfase" vira "É").
 */
export function iniciaisDoProjeto(nome: string): string {
  const palavras = nome.normalize('NFC').split(/[\s\-_.]+/).map((p) => p.match(/[\p{L}\p{N}]/u)?.[0] ?? '').filter(Boolean)
  return palavras.slice(0, 2).join('').toLocaleUpperCase('pt-BR') || '?'
}

/**
 * O projeto de um grupo da lista lateral: o grupo leva o nome do projeto (`Sessao.projeto`). Vale o nome igual; sem
 * ele, o mesmo nome sem diferenciar maiúsculas. Nenhum: o cabeçalho mostra as iniciais do nome do grupo.
 */
export function projetoDoGrupo<T extends { nome: string }>(nome: string, projetos: readonly T[] | undefined): T | undefined {
  const lista = projetos ?? []
  const chave = nome.trim().toLocaleLowerCase('pt-BR')
  return lista.find((p) => p.nome === nome) ?? lista.find((p) => p.nome.trim().toLocaleLowerCase('pt-BR') === chave)
}
