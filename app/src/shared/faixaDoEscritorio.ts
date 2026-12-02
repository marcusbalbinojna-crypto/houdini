// A faixa de cima do modo escritório (M11, A8, Decisão 140): texto, tom e botão a partir do retrato. Sem Electron nem
// Node: a tela usa, e o teste confere. O app avisa e não bloqueia: nenhuma sessão depende da faixa.
import type { EstadoDaTrava, EstadoDoEscritorio } from './escritorio'

export type FaixaDoEscritorio = { texto: string; tom: 'atencao' | 'erro' | 'info'; botao: string }

export const BOTAO_DE_PREPARAR = 'Preparar este PC'

/** M17: o que a faixa diz quando o PC já foi preparado, mas a comparação (U4) achou diferença. */
function precisaDeNovo(t: EstadoDaTrava): string | null {
  if (t.situacao === 'modelo-novo') return `Este PC precisa ser preparado de novo (modelo ${t.versaoPreparada ?? '?'} → ${t.versaoDoModelo})`
  if (t.situacao === 'arquivo-sumiu') return 'Este PC precisa ser preparado de novo: o arquivo da trava sumiu'
  if (t.situacao === 'arquivo-diferente') return 'Este PC precisa ser preparado de novo: o arquivo da trava foi mudado e não é igual ao modelo deste Houdini'
  return null
}

/**
 * Nulo: nenhuma faixa (modo desligado, primeiro uso ainda por responder, trava ainda fora do retrato ou PC preparado
 * sem aviso). U2: `nao-preparado`, com o motivo da última tentativa quando houver. U4 (M17): `modelo-novo`,
 * `arquivo-sumiu` e `arquivo-diferente`, com o mesmo botão; e, no PC preparado, o aviso da configuração da pessoa (S3).
 */
export function faixaDoEscritorio(e: EstadoDoEscritorio | null | undefined): FaixaDoEscritorio | null {
  if (!e || e.pessoa.primeiroUso || !e.trava) return null
  const t = e.trava
  if (t.situacao === 'nao-preparado') {
    if (t.motivo) return { texto: `Este PC não está preparado. ${t.motivo}`, tom: 'erro', botao: BOTAO_DE_PREPARAR }
    return { texto: 'Este PC não está preparado: o Claude Code ainda não tem a trava do Houdini.', tom: 'atencao', botao: BOTAO_DE_PREPARAR }
  }
  const deNovo = precisaDeNovo(t)
  if (deNovo) {
    if (t.motivo) return { texto: `${deNovo}. ${t.motivo}`, tom: 'erro', botao: BOTAO_DE_PREPARAR }
    return { texto: `${deNovo}.`, tom: t.situacao === 'modelo-novo' ? 'atencao' : 'erro', botao: BOTAO_DE_PREPARAR }
  }
  if (t.avisoDaConfiguracao) return { texto: `Este PC está preparado. ${t.avisoDaConfiguracao}`, tom: 'atencao', botao: BOTAO_DE_PREPARAR }
  return null
}
