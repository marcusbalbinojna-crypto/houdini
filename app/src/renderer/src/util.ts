// Textos e agrupamentos que as telas compartilham. Funções puras.
import type { Andamento, EstadoDoWorker, EstadoSessao, Sessao, TaskCartao } from '@shared/protocolo'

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
      const tasks = new Set((orq.vinculo?.tasks ?? []).map((t) => t.id))
      for (const w of recentes) {
        if (w.vinculo?.papel !== 'worker' || usadas.has(w.id)) continue
        if (w.vinculo.tasks.some((t) => tasks.has(t.id))) {
          itens.push({ sessao: w, recuado: true })
          usadas.add(w.id)
        }
      }
    }
    for (const s of recentes) if (!usadas.has(s.id)) itens.push({ sessao: s, recuado: false })
    grupos.push({ projeto, itens, atividade: recentes[0]?.atualizadaEm ?? 0 })
  }
  return grupos.sort((a, b) => b.atividade - a.atividade)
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
