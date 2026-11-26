// O aviso antes de atualizar (U4, slice ATUALIZAR_SEM_FECHAR 4; D-016, D-020): a regra do que fecha mesmo assim e a
// pergunta única que o clique de "Reiniciar para atualizar" faz. Função pura, testada sem Electron; quem chama monta a
// entrada (as sessões, o serviço de agora e o que a versão nova traz) e mostra a caixa.
//
// Fecha mesmo assim:
// - os terminais de dentro do app (modo "app"): morrem com o app e voltam por --resume, parados;
// - os terminais do serviço quando a versão nova é de outro protocolo de serviço: seguem vivos, mas o app novo só
//   consegue listá-los e encerrá-los (Decisão 91, D-009 a). Para o Marcus, é como se fechassem até ele encerrá-los.
// Não fecha: um serviço novo do mesmo protocolo (outra geração). Os terminais seguem no serviço de agora, e o app novo
// mostra "Trocar para o serviço novo". Isso só entra na pergunta como informação, quando ela sai por outro motivo.

/** O campo do `latest.yml` com o serviço de terminais da versão (`releaseInfo.vendor`, gravado pela release). */
export const CAMPO_DO_SERVICO = 'servicoDeTerminais'

/** O serviço de terminais que uma versão leva: o protocolo e a geração (Decisão 88). */
export type ServicoDaVersao = { protocolo: number; geracao: string }

/**
 * Lê `vendor.servicoDeTerminais` (`<protocolo>/<geração>`) do `latest.yml` já interpretado pelo updater. Nulo quando a
 * release não diz (feita antes da U4) ou o valor não tem o formato: nesse caso o aviso não supõe nada do serviço.
 */
export function lerServicoDaVersao(vendor: unknown): ServicoDaVersao | null {
  const valor = vendor && typeof vendor === 'object' ? (vendor as Record<string, unknown>)[CAMPO_DO_SERVICO] : undefined
  if (typeof valor !== 'string') return null
  const m = /^(\d{1,4})\/([0-9a-f]{12})$/.exec(valor.trim())
  return m ? { protocolo: Number(m[1]), geracao: m[2] } : null
}

export type TerminalQueFecha = { titulo: string; trabalhando: boolean }

export type EntradaDoAntes = {
  /** Terminais vivos de dentro do app (modo "app"). */
  dentroDoApp: TerminalQueFecha[]
  /** O serviço com que o app fala por inteiro agora (situação `ligado`) e os terminais do app nele; nulo sem ele. */
  servico: { protocolo: number; geracao: string | null; terminais: TerminalQueFecha[] } | null
  /** O serviço que a versão nova traz; nulo quando a release não diz. */
  daNova: ServicoDaVersao | null
}

export type OQueFecha = {
  /** Morrem com o app e voltam por --resume, parados. */
  dentroDoApp: TerminalQueFecha[]
  /** Seguem vivos no serviço de agora, mas a versão nova é de outro protocolo: ficam fora do app até serem encerrados. */
  foraDoApp: TerminalQueFecha[]
  /** O protocolo do serviço da versão nova, quando ele muda. */
  protocoloNovo: number | null
  /** A versão nova traz um serviço do mesmo protocolo, de outra geração: nada fecha (informação). */
  servicoNovo: boolean
}

export function oQueFecha(e: EntradaDoAntes): OQueFecha {
  const s = e.servico
  const outroProtocolo = Boolean(s && e.daNova && e.daNova.protocolo !== s.protocolo)
  return {
    dentroDoApp: e.dentroDoApp,
    foraDoApp: outroProtocolo && s ? s.terminais : [],
    protocoloNovo: outroProtocolo && e.daNova ? e.daNova.protocolo : null,
    servicoNovo: Boolean(s && e.daNova && !outroProtocolo && s.geracao && e.daNova.geracao !== s.geracao)
  }
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
const MAXIMO_NA_LISTA = 12

function lista(terminais: TerminalQueFecha[]): string {
  const linhas = terminais.slice(0, MAXIMO_NA_LISTA).map((t) => `• ${t.titulo || 'sem título'}${t.trabalhando ? ' (trabalhando)' : ''}`)
  if (terminais.length > MAXIMO_NA_LISTA) linhas.push(`• e mais ${terminais.length - MAXIMO_NA_LISTA}`)
  return linhas.join('\n')
}

const trabalhandoEm = (terminais: TerminalQueFecha[]) => terminais.filter((t) => t.trabalhando).length

export type PerguntaAntes = { mensagem: string; detalhe: string; botoes: [string, string] }

/**
 * A pergunta única (D-020: sempre que algo fecha, não só com agente trabalhando; substitui a do "Reiniciar o Houdini"
 * no clique de atualizar). Nula quando nada fecha: o clique segue sem perguntar. O primeiro botão segue.
 */
export function perguntaAntesDeAtualizar(o: OQueFecha, versaoNova: string): PerguntaAntes | null {
  if (!o.dentroDoApp.length && !o.foraDoApp.length) return null
  const frases: string[] = []
  const partes: string[] = []
  if (o.dentroDoApp.length) {
    const k = trabalhandoEm(o.dentroDoApp)
    frases.push(`A atualização fecha ${plural(o.dentroDoApp.length, 'terminal', 'terminais')} de dentro do app${k ? ` (${k} com agente trabalhando)` : ''}.`)
    partes.push(
      `Os terminais de dentro do app (fora do serviço de terminais) não sobrevivem à atualização: os agentes deles param e voltam por --resume, parados.\n${lista(o.dentroDoApp)}`
    )
  }
  if (o.foraDoApp.length) {
    const k = trabalhandoEm(o.foraDoApp)
    frases.push(`Depois da atualização, ${plural(o.foraDoApp.length, 'terminal do serviço fica', 'terminais do serviço ficam')} fora do app${k ? ` (${k} com agente trabalhando)` : ''}.`)
    partes.push(
      `A v${versaoNova} traz o serviço de terminais de outro protocolo (${o.protocoloNovo}). Os terminais do serviço de agora seguem vivos, mas o app novo só consegue listá-los e encerrá-los: sem a tela, sem digitar e sem o canal do orq.mjs. Terminais novos só abrem depois que você os encerrar ("Encerrar os terminais do serviço antigo"); aí eles voltam por --resume, parados.\n${lista(o.foraDoApp)}`
    )
  } else if (o.servicoNovo) {
    partes.push('A versão nova também traz um serviço de terminais novo. Os terminais do serviço seguem vivos no de agora; depois da atualização, "Trocar para o serviço novo" passa para ele quando você quiser.')
  } else {
    partes.push('Os terminais do serviço de terminais seguem trabalhando durante a atualização.')
  }
  return { mensagem: frases.join(' '), detalhe: partes.join('\n\n'), botoes: ['Atualizar mesmo assim', 'Cancelar'] }
}
