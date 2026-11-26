// Formatos não reconhecidos pelas leituras do processo de fundo (U4, P7): o serviço de uso junta aqui o que a thread
// de leitura devolve, e a leitura dos subagentes (`terminais/subagentes.ts`) anota direto. O retrato do uso leva a
// lista ao rodapé. Fica só na memória: reabrir o app recomeça do zero, e o aviso volta se o formato continuar estranho.
import type { AvisoDeFormato, Formato } from '@shared/formatos'

const avisos = new Map<Formato, AvisoDeFormato>()
/** Muda quando aparece formato ou campo novo (não a cada repetição): o serviço refaz o retrato só então. */
let versao = 0
let aoMudar: ((aviso: AvisoDeFormato) => void) | null = null

/** Anota um formato não reconhecido. `campos` vazio não anota nada. */
export function anotarFormato(formato: Formato, campos: string[], origem: string | null, vezes = 1, agora = Date.now()): void {
  if (!campos.length || vezes <= 0) return
  const atual = avisos.get(formato)
  if (!atual) {
    const novo = { formato, campos: [...new Set(campos)].sort(), vezes, origem, vistoEm: agora }
    avisos.set(formato, novo)
    versao += 1
    aoMudar?.(novo)
    return
  }
  const juntos = [...new Set([...atual.campos, ...campos])].sort()
  const camposNovos = juntos.length !== atual.campos.length
  Object.assign(atual, { campos: juntos, vezes: atual.vezes + vezes, origem: origem ?? atual.origem, vistoEm: agora })
  if (camposNovos) {
    versao += 1
    aoMudar?.(atual)
  }
}

export const formatosNaoReconhecidos = (): AvisoDeFormato[] => [...avisos.values()].map((a) => ({ ...a, campos: [...a.campos] }))

export const versaoDosFormatos = (): number => versao

/** Chamado uma vez por formato ou campo novo (o serviço de uso põe no log). */
export function aoMudarFormato(f: ((aviso: AvisoDeFormato) => void) | null): void {
  aoMudar = f
}

/** Só para os testes. */
export function esquecerFormatos(): void {
  avisos.clear()
  versao += 1
}
