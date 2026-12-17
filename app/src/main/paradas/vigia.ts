// O vigia do main (roda na thread de `thread.ts`): a cada passo confere a última batida do main. Batida mais velha que
// o limiar é uma parada: o vigia anota cada operação que o main marcou durante ela (`marcador.ts`) e, quando o main
// volta, grava uma linha. Parada que passa de `avisoMs` já ganha uma linha "em curso", para sobrar rastro mesmo se o
// Marcus usar "Reiniciar o Houdini" no meio dela.
//
// Como ler a linha:
// - `operacoes` vazia (ou só "(nenhuma)"): o main parou fora do código marcado, por exemplo num handler sem marca ou
//   dentro do Electron/Chromium (janela, GPU).
// - `cpuPct` perto de 100: o main estava calculando (um núcleo cheio). Perto de 0: esperando (disco, processo filho
//   síncrono, chamada nativa).
// - `maiorPausaDoVigiaMs` perto de `ms`: a própria thread do vigia também parou, então foi a máquina inteira (memória
//   paginando, suspensão), não o main sozinho.
import type { EmCurso } from './marcador'

export const LIMIAR_DA_PARADA_MS = 2_000
export const AVISO_EM_CURSO_MS = 10_000
/** Uma linha "em curso" a cada tanto enquanto a parada dura. */
export const REPETIR_EM_CURSO_MS = 60_000
const MAX_OPERACOES = 12
export const NENHUMA = '(nenhuma: fora do código marcado)'

export type LinhaDaParada = {
  tipo: 'parada' | 'parada-em-curso'
  inicio: string
  fim?: string
  ms: number
  operacoes: { nome: string; marcadaAntesMs: number }[]
  cpuPct: number | null
  maiorPausaDoVigiaMs: number
  [extra: string]: unknown
}

export type DepsDoVigia = {
  ler(): { batida: number; emCurso: EmCurso }
  agora(): number
  /** CPU do processo inteiro em ms (usuário + sistema), como `process.cpuUsage()`. */
  cpuMs?(): number
  /** Campos a mais na linha (memória livre, RSS): lidos na hora de gravar. */
  extra?(): Record<string, unknown>
  gravar(linha: LinhaDaParada): void
  limiarMs?: number
  avisoMs?: number
}

type Parada = {
  inicio: number
  detectadaEm: number
  cpuInicio: number | null
  operacoes: Map<string, number>
  proximoAviso: number
  maiorPausa: number
}

export function criarVigia(deps: DepsDoVigia) {
  const limiar = deps.limiarMs ?? LIMIAR_DA_PARADA_MS
  const aviso = deps.avisoMs ?? AVISO_EM_CURSO_MS
  let parada: Parada | null = null
  let ultimoPasso: number | null = null

  function anotar(p: Parada, e: EmCurso): void {
    const nome = e.nome || NENHUMA
    if (!p.operacoes.has(nome) && p.operacoes.size < MAX_OPERACOES) p.operacoes.set(nome, e.nome ? e.desde : p.inicio)
  }

  function linha(p: Parada, tipo: LinhaDaParada['tipo'], fim: number, agora: number): LinhaDaParada {
    const cpuFim = deps.cpuMs?.() ?? null
    const janela = agora - p.detectadaEm
    const cpuPct = p.cpuInicio !== null && cpuFim !== null && janela > 0 ? Math.round(((cpuFim - p.cpuInicio) / janela) * 1000) / 10 : null
    return {
      tipo,
      inicio: new Date(p.inicio).toISOString(),
      ...(tipo === 'parada' ? { fim: new Date(fim).toISOString() } : {}),
      ms: Math.round(fim - p.inicio),
      operacoes: [...p.operacoes].map(([nome, desde]) => ({ nome, marcadaAntesMs: Math.round(p.inicio - desde) })),
      cpuPct,
      maiorPausaDoVigiaMs: Math.round(p.maiorPausa),
      ...(deps.extra?.() ?? {})
    }
  }

  function gravar(l: LinhaDaParada): void {
    try {
      deps.gravar(l)
    } catch {
      // O vigia é diagnóstico: falha ao gravar não derruba a thread.
    }
  }

  return {
    /** Um passo do vigia (a thread chama a cada 250 ms). */
    passo(): void {
      const agora = deps.agora()
      const pausa = ultimoPasso === null ? 0 : Math.max(0, agora - ultimoPasso)
      ultimoPasso = agora
      const { batida, emCurso } = deps.ler()
      if (!batida) return
      if (parada && batida > parada.inicio) {
        // O main voltou: a parada vai da última batida antes dela até a primeira depois (com até um intervalo a mais).
        parada.maiorPausa = Math.max(parada.maiorPausa, pausa)
        gravar(linha(parada, 'parada', batida, agora))
        parada = null
        return
      }
      if (!parada) {
        if (agora - batida < limiar) return
        parada = { inicio: batida, detectadaEm: agora, cpuInicio: deps.cpuMs?.() ?? null, operacoes: new Map(), proximoAviso: batida + aviso, maiorPausa: pausa }
      } else parada.maiorPausa = Math.max(parada.maiorPausa, pausa)
      anotar(parada, emCurso)
      if (agora >= parada.proximoAviso) {
        gravar(linha(parada, 'parada-em-curso', agora, agora))
        parada.proximoAviso = agora + REPETIR_EM_CURSO_MS
      }
    },
    emParada: (): boolean => parada !== null
  }
}
