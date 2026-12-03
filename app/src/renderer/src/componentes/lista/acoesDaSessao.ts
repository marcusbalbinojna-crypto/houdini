// O que o menu de botão direito de uma linha da lista oferece (pedido do Marcus, 03/12: "encerrar um orquestrador" sem
// abrir a sessão). Só ações que o app já tem, pelas mesmas chamadas: abrir, retomar e encerrar (as do cabeçalho da
// conversa, só nas sessões do app), fixar no topo (o botão da linha) e copiar o código da conversa. Puro: a tela
// monta os itens daqui e o posicionamento do menu também sai daqui.
import type { Sessao } from '@shared/protocolo'

export type IdDaAcao = 'abrir' | 'retomar' | 'fixar' | 'copiar-codigo' | 'encerrar'

export type AcaoDaSessao = {
  id: IdDaAcao
  rotulo: string
  /** Aparece, mas não age (Retomar com a trava do cabeçalho); a dica diz por quê. */
  desabilitada?: boolean
  dica?: string
  /** Ação que pede atenção (o segundo clique do Encerrar). */
  atencao?: boolean
  /** Separador antes do item: o Encerrar fica longe dos outros. */
  separada?: boolean
}

/** O que o Retomar faz; o cabeçalho da conversa usa o mesmo texto. */
export const RETOMAR_EXPLICA =
  'Reabre a conversa do Claude Code no terminal do app e, se ela estiver em segundo plano no Claude Code, para a cópia de lá antes.'

const DICA_EM_OUTRO_SERVICO = 'A sessão segue viva num serviço de terminais de outra versão: encerre os terminais dele para retomar aqui'
const DICA_TRAZENDO = 'O app está trazendo esta sessão de volta do segundo plano'

export type EstadoDoMenu = {
  fixada: boolean
  /** A sessão já é a aberta no centro: o Abrir sai do menu. */
  atual: boolean
  /** Primeiro clique no Encerrar dado: o item vira "Confirmar encerrar". */
  confirmandoEncerrar: boolean
  /** Um Retomar deste menu está em curso. */
  ocupado: boolean
}

type SessaoDoMenu = Pick<Sessao, 'origem' | 'encerrada' | 'retomada' | 'conversa'>

export function acoesDaSessao(s: SessaoDoMenu, e: EstadoDoMenu): AcaoDaSessao[] {
  const doApp = s.origem === 'app'
  const acoes: AcaoDaSessao[] = []
  if (!e.atual) acoes.push({ id: 'abrir', rotulo: 'Abrir' })
  if (doApp && s.encerrada) {
    // As travas do botão Retomar do cabeçalho: trazendo do segundo plano, ou viva noutro serviço de terminais.
    const trazendo = s.retomada?.tipo === 'trazendo'
    const emOutroServico = s.retomada?.tipo === 'em-outro-servico'
    acoes.push({
      id: 'retomar',
      rotulo: 'Retomar',
      desabilitada: e.ocupado || trazendo || emOutroServico,
      dica: emOutroServico ? DICA_EM_OUTRO_SERVICO : trazendo ? DICA_TRAZENDO : RETOMAR_EXPLICA
    })
  }
  acoes.push({ id: 'fixar', rotulo: e.fixada ? 'Desafixar do topo' : 'Fixar no topo', dica: 'Tecla F na linha' })
  if (s.conversa) acoes.push({ id: 'copiar-codigo', rotulo: 'Copiar código da conversa', dica: s.conversa })
  if (doApp && !s.encerrada) {
    acoes.push({
      id: 'encerrar',
      rotulo: e.confirmandoEncerrar ? 'Confirmar encerrar' : 'Encerrar',
      dica: e.confirmandoEncerrar ? 'Clique de novo para encerrar o processo do agente' : 'Encerra o processo do agente neste terminal',
      atencao: e.confirmandoEncerrar,
      separada: true
    })
  }
  return acoes
}

/** A tecla que abre o menu pelo teclado: a tecla de menu ou Shift+F10, sem Ctrl, Alt nem Meta. */
export const teclaDoMenu = (e: { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): boolean =>
  !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))

export type Ponto = { x: number; y: number }
export type Tamanho = { largura: number; altura: number }
/**
 * Onde o menu nasce: o ponteiro, ou (pelo teclado) o pé da linha. `topo`: para onde ele sobe se não couber embaixo
 * (a cabeça da linha, pelo teclado; sem ele, o próprio ponto).
 */
export type Ancora = Ponto & { topo?: number }

/** Canto de cima à esquerda do menu, sem sair da janela: passa da borda de baixo, abre para cima; da direita, recua. */
export function posicionarMenu(ancora: Ancora, menu: Tamanho, janela: Tamanho, margem = 8): Ponto {
  let x = ancora.x
  if (x + menu.largura > janela.largura - margem) x = janela.largura - margem - menu.largura
  let y = ancora.y
  if (y + menu.altura > janela.altura - margem) {
    const acima = (ancora.topo ?? ancora.y) - menu.altura
    y = acima >= margem ? acima : janela.altura - margem - menu.altura
  }
  return { x: Math.max(margem, x), y: Math.max(margem, y) }
}
