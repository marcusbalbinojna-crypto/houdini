// O menu de botão direito de uma linha da lista (orquestrador, worker ou conversa avulsa): as ações de acoesDaSessao.ts
// ligadas às chamadas que o app já usa. Encerrar pede confirmação no próprio menu: o primeiro Enter (ou clique) troca o
// item por "Confirmar encerrar", que vale por 4 s como no cabeçalho; o segundo encerra só esta sessão.
import { Copy, type LucideIcon, Pin, PinOff, Play, Power, SquareArrowOutUpRight } from 'lucide-react'
import type { Sessao } from '@shared/protocolo'
import { mensagemDeErro, useOrq } from '../../estado'
import { useEncerrarRetomar } from '../encerrarRetomar'
import { MenuDeContexto } from '../MenuDeContexto'
import { type Ancora, type IdDaAcao, acoesDaSessao } from './acoesDaSessao'

type Props = {
  sessao: Sessao
  titulo: string
  ancora: Ancora
  fixada: boolean
  atual: boolean
  aoFixar(id: string): void
  /** `devolverFoco`: o foco volta à linha que abriu o menu. */
  aoFechar(devolverFoco: boolean): void
}

export function MenuDaSessao({ sessao, titulo, ancora, fixada, atual, aoFixar, aoFechar }: Props) {
  const { irPara, avisar } = useOrq()
  const { confirmarEncerrar, ocupado, retomar, encerrar } = useEncerrarRetomar(sessao.id)
  const acoes = acoesDaSessao(sessao, { fixada, atual, confirmandoEncerrar: confirmarEncerrar, ocupado })
  const icone = (id: IdDaAcao): LucideIcon =>
    id === 'abrir' ? SquareArrowOutUpRight : id === 'retomar' ? Play : id === 'fixar' ? (fixada ? PinOff : Pin) : id === 'copiar-codigo' ? Copy : Power

  function aoEscolher(id: string) {
    switch (id as IdDaAcao) {
      case 'abrir':
        irPara({ sessao: sessao.id })
        return aoFechar(true)
      case 'retomar':
        void retomar()
        return aoFechar(true)
      case 'fixar':
        // A linha muda de grupo e é montada de novo: a lista leva o foco até ela (focarSessao), não a linha velha.
        aoFechar(false)
        return aoFixar(sessao.id)
      case 'copiar-codigo': {
        const codigo = sessao.conversa
        if (codigo)
          window.orq
            .copiarTexto(codigo)
            .then(() => avisar(`Código ${codigo} copiado.`, 'ok'))
            .catch((erro) => avisar(mensagemDeErro(erro), 'erro'))
        return aoFechar(true)
      }
      case 'encerrar':
        // O primeiro só arma a confirmação, e o menu fica aberto nela; o segundo encerra e fecha.
        void encerrar()
        if (confirmarEncerrar) aoFechar(true)
        return
    }
  }

  return (
    <MenuDeContexto
      rotulo={`Ações de ${titulo}`}
      ancora={ancora}
      itens={acoes.map((a) => ({ id: a.id, rotulo: a.rotulo, Icone: icone(a.id), desabilitado: a.desabilitada, dica: a.dica, atencao: a.atencao, separado: a.separada }))}
      aoEscolher={aoEscolher}
      aoFechar={aoFechar}
    />
  )
}
