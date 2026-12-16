// O que a tela pede ao motor sobre a conversa da sessão escolhida (S3 c): abrir com a releitura de 1,5 s só quando
// o chat está à vista. Na vista Terminal ninguém lê a conversa, mas abrir é também o que faz o motor dar a sessão
// como vista (some o "concluída" da lista): lá ela é aberta uma vez e fechada logo, sem ficar sendo relida.
import type { Sessao, Tela, VistaDaConversa } from '@shared/protocolo'
import { vistaDaSessao } from './util'

/** `esperar`: nada muda (sessão que o motor ainda não conhece). `marcar`: abre e fecha logo, sem releitura. */
export type LeituraDaConversa = { acao: 'esperar' } | { acao: 'fechar' } | { acao: 'marcar'; sessao: string } | { acao: 'abrir'; sessao: string }

/**
 * O centro mostra o chat: a sessão do Orca sempre (AreaDaConversa), a do app só na vista Chat (ConversaNoTerminal).
 * O mesmo critério da tela Conversas: `origem === 'app'` vai para a vista escolhida, o resto para o chat.
 */
export function chatAVista(sessao: Pick<Sessao, 'id' | 'origem' | 'agente'>, vistas: Record<string, VistaDaConversa>, padrao: VistaDaConversa): boolean {
  return sessao.origem !== 'app' || vistaDaSessao(sessao, vistas, padrao) === 'chat'
}

export function leituraDaConversa(p: { tela: Tela; sessao: string | null; conhecida: boolean; comChat: boolean }): LeituraDaConversa {
  const alvo = p.tela === 'conversas' ? p.sessao : null
  // Antes do primeiro retrato, espera; a sessão escolhida da última vez pode nem estar mais aberta.
  if (alvo && !p.conhecida) return { acao: 'esperar' }
  if (!alvo) return { acao: 'fechar' }
  return p.comChat ? { acao: 'abrir', sessao: alvo } : { acao: 'marcar', sessao: alvo }
}
