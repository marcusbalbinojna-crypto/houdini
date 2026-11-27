// Conferência entre o catálogo e o serviço (Decisão 94): função pura. Primeiro a situação do serviço, depois cada
// terminal. Vivo no serviço e no catálogo: reanexa, nunca `--resume`. Saiu com o app fora: trata a saída. Vivo sem
// registro: órfão, não é encerrado sozinho. A retomada por `--resume` só é liberada com o serviço ligado ou
// comprovadamente ausente; na dúvida (inalcançável, outro protocolo), nada é retomado. Não importa o Electron.
import type { TerminalNoServico } from '../../../servico/protocolo'

/**
 * - ligado: aperto de mão aceito, mesmo protocolo;
 * - ausente: provado (pipe recusa e o PID do vivo.json não existe ou não é do serviço);
 * - nucleo: aperto de mão aceito com outro protocolo: só listar e encerrar;
 * - inalcancavel: há um serviço vivo e o app não conclui o aperto de mão.
 */
export type SituacaoDoServico = 'ligado' | 'ausente' | 'nucleo' | 'inalcancavel'

export type Plano = {
  /** Vivos no serviço com registro no catálogo, na ordem do serviço. */
  reanexar: string[]
  /** Saíram com o app fora: o app trata a saída com o código e a hora guardados, depois pede para esquecer. */
  saidas: { id: string; codigo: number; em: number }[]
  /** Vivos sem registro no catálogo: não reanexa (não há sessão para mostrar) e não encerra. */
  orfaos: string[]
  /** Saíram e não têm registro: só esquecer. */
  esquecer: string[]
  /** Vivos num serviço de outro protocolo: situação `em-outro-servico`, sem retomar. */
  emOutroServico: string[]
  /**
   * Onda 2: dos que vão ser reanexados ou ter a saída tratada, os que têm o canal do serviço. A ligação deles
   * sobreviveu ao app (`servico`); os outros nasceram com o canal de um app que não existe mais (`perdida`).
   */
  canal: string[]
  /** Só com o serviço ligado ou comprovadamente ausente (Decisão 94). */
  podeRetomar: boolean
}

export function conferir(catalogo: { id: string }[], lista: TerminalNoServico[], situacao: SituacaoDoServico): Plano {
  const noCatalogo = new Set(catalogo.map((r) => r.id))
  const plano: Plano = { reanexar: [], saidas: [], orfaos: [], esquecer: [], emOutroServico: [], canal: [], podeRetomar: situacao === 'ligado' || situacao === 'ausente' }
  // Sem conversa com o serviço, a lista não vale: o que ele tem não é conhecido.
  if (situacao === 'ausente' || situacao === 'inalcancavel') return plano
  for (const t of lista) {
    const conhecido = noCatalogo.has(t.id)
    if (situacao === 'nucleo') {
      if (t.vivo && conhecido) plano.emOutroServico.push(t.id)
      else if (t.vivo) plano.orfaos.push(t.id)
      continue
    }
    if (t.vivo) (conhecido ? plano.reanexar : plano.orfaos).push(t.id)
    else if (conhecido) plano.saidas.push({ id: t.id, codigo: t.codigo ?? -1, em: t.saiuEm ?? 0 })
    else plano.esquecer.push(t.id)
    if (conhecido && t.canal) plano.canal.push(t.id)
  }
  return plano
}

/** Terminais que o serviço sabe estarem vivos: uma conversa neles nunca é retomada (a invariante da Decisão 94). */
export const vivosDoPlano = (plano: Plano): string[] => [...plano.reanexar, ...plano.emOutroServico]
