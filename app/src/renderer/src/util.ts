// Textos e agrupamentos que as telas compartilham. Funções puras.
import type { Andamento, EstadoDoWorker, EstadoSessao, FiltroDaLista, Sessao, TaskCartao } from '@shared/protocolo'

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

export const ROTULO_DO_ANDAMENTO: Record<Andamento, string> = {
  'a-confirmar': 'A confirmar',
  esperando: 'Esperando você',
  'em-andamento': 'Em andamento',
  parada: 'Parada',
  concluida: 'Concluída'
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

/** Encerrada, fechada ou adormecida: some da lista lateral no filtro "Só ativas". Parada (done) não é inativa. */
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

/** "Só ativas" esconde as inativas, menos o orquestrador inativo que tem worker em andamento. */
export function visivelNoFiltro(sessao: Sessao, sessoes: Sessao[], filtro: FiltroDaLista): boolean {
  if (filtro === 'todas' || !estaInativa(sessao)) return true
  return exibicaoDaSessao(sessao, sessoes).viaWorkers
}

export type ItemDaLista = { sessao: Sessao; recuado: boolean }
export type GrupoDeProjeto = { projeto: string; itens: ItemDaLista[]; atividade: number }

/** Orquestradores com os workers recuados embaixo; depois as sessões avulsas e os workers sem orquestrador visível. */
export function agruparPorProjeto(sessoes: Sessao[]): GrupoDeProjeto[] {
  const porProjeto = new Map<string, Sessao[]>()
  for (const s of sessoes) porProjeto.set(s.projeto, [...(porProjeto.get(s.projeto) ?? []), s])
  const grupos: GrupoDeProjeto[] = []
  for (const [projeto, lista] of porProjeto) {
    const recentes = [...lista].sort((a, b) => b.atualizadaEm - a.atualizadaEm)
    const orquestradores = recentes.filter((s) => s.vinculo?.papel === 'orquestrador')
    const usadas = new Set<string>()
    const itens: ItemDaLista[] = []
    for (const orq of orquestradores) {
      itens.push({ sessao: orq, recuado: false })
      usadas.add(orq.id)
      for (const w of recentes) {
        if (usadas.has(w.id) || !ligadoAoOrquestrador(orq, w)) continue
        itens.push({ sessao: w, recuado: true })
        usadas.add(w.id)
      }
    }
    for (const s of recentes) if (!usadas.has(s.id)) itens.push({ sessao: s, recuado: false })
    grupos.push({ projeto, itens, atividade: recentes[0]?.atualizadaEm ?? 0 })
  }
  return grupos.sort((a, b) => b.atividade - a.atividade)
}

/**
 * Tira dos grupos o que o filtro esconde e descarta o grupo que ficou vazio; o tamanho de `itens` é o contador.
 * `sessoes` é a lista inteira (sem a busca), para o orquestrador enxergar os workers dele.
 */
export function filtrarGrupos(grupos: GrupoDeProjeto[], sessoes: Sessao[], filtro: FiltroDaLista): GrupoDeProjeto[] {
  if (filtro === 'todas') return grupos
  return grupos
    .map((g) => ({ ...g, itens: g.itens.filter((i) => visivelNoFiltro(i.sessao, sessoes, filtro)) }))
    .filter((g) => g.itens.length > 0)
}

/**
 * Quantas sessões o filtro tirou da vista. A que tem marca não conta: ela segue no grupo "Precisa de você",
 * que não obedece ao filtro.
 */
export function contarEscondidas(sessoes: Sessao[], todas: Sessao[], filtro: FiltroDaLista): number {
  if (filtro === 'todas') return 0
  return sessoes.filter((s) => !s.marca && !visivelNoFiltro(s, todas, filtro)).length
}

export function filtrarSessoes(sessoes: Sessao[], busca: string): Sessao[] {
  const termo = busca.trim().toLowerCase()
  if (!termo) return sessoes
  return sessoes.filter((s) => `${s.titulo} ${s.projeto} ${s.agente} ${s.vinculo?.tasks.map((t) => t.titulo).join(' ') ?? ''}`.toLowerCase().includes(termo))
}

/** Tasks em que a sessão trabalha: as do vínculo, com o cartão completo. */
export function tasksDaSessao(sessao: Sessao | null, tasks: TaskCartao[]): TaskCartao[] {
  if (!sessao?.vinculo) return []
  const ids = new Set(sessao.vinculo.tasks.map((t) => `${sessao.vinculo?.projetoId}/${t.id}`))
  return tasks.filter((t) => ids.has(t.chave))
}

export const nomeDoArquivo = (caminho: string): string => caminho.split(/[\\/]/).pop() || caminho
