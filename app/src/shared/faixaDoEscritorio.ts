// A faixa de cima do modo escritório (M11, A8, Decisão 140): texto, tom e botão a partir do retrato. Sem Electron nem
// Node: a tela usa, e o teste confere. O app avisa e não bloqueia: nenhuma sessão depende da faixa.
import type { EstadoDoEscritorio } from './escritorio'

export type FaixaDoEscritorio = { texto: string; tom: 'atencao' | 'erro' | 'info'; botao: string }

export const BOTAO_DE_PREPARAR = 'Preparar este PC'

/**
 * Nulo: nenhuma faixa (modo desligado, primeiro uso ainda por responder, trava ainda fora do retrato ou PC preparado).
 * U2: `nao-preparado`, com o motivo da última tentativa quando houver. A U4 acrescenta `modelo-novo`, `arquivo-sumiu`,
 * `arquivo-diferente` e o aviso da configuração da pessoa (S3).
 */
export function faixaDoEscritorio(e: EstadoDoEscritorio | null | undefined): FaixaDoEscritorio | null {
  if (!e || e.pessoa.primeiroUso || !e.trava) return null
  const t = e.trava
  if (t.situacao !== 'nao-preparado') return null
  if (t.motivo) return { texto: `Este PC não está preparado. ${t.motivo}`, tom: 'erro', botao: BOTAO_DE_PREPARAR }
  return { texto: 'Este PC não está preparado: o Claude Code ainda não tem a trava do Houdini.', tom: 'atencao', botao: BOTAO_DE_PREPARAR }
}
