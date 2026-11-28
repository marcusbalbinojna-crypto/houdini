// Seção do painel da task que abre e recolhe pelo título. O estado é por seção (não por task) e fica nas
// preferências. O cabeçalho é um botão com aria-expanded ligado ao corpo; recolhido, o corpo sai da árvore de
// acessibilidade com `hidden` e o título mostra um resumo curto.
import { ChevronRight } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import type { SecaoDoPainel as Secao } from '@shared/protocolo'
import { useOrq } from '../estado'

type Props = {
  secao: Secao
  titulo: string
  /** Só com a seção recolhida: o que dá para saber sem abrir (contador, total). */
  resumo?: ReactNode
  /** Resumo longo (a linha de consumo): numa linha própria embaixo do título, quebrando inteiro, em vez de cortado à direita. */
  resumoAbaixo?: boolean
  /** No título sempre, aberta ou recolhida (etiquetas de estado, contador que já existia). */
  extra?: ReactNode
  className?: string
  children: ReactNode
}

export function SecaoDoPainel({ secao, titulo, resumo, resumoAbaixo = false, extra, className, children }: Props) {
  const { painel, alternarSecao } = useOrq()
  const aberta = painel[secao]
  const id = useId()
  const corpo = `${id}-corpo`
  const temResumo = !aberta && resumo !== undefined && resumo !== null && resumo !== ''
  return (
    <section className={`secao${className ? ` ${className}` : ''}`} aria-label={titulo} data-secao={secao}>
      <h3 className="secao-cabeca">
        <button type="button" className="secao-alternar" aria-expanded={aberta} aria-controls={corpo} onClick={() => alternarSecao(secao)}>
          <ChevronRight className="secao-seta" size={13} aria-hidden />
          <span className="rotulo">{titulo}</span>
          {(extra || (temResumo && !resumoAbaixo)) && (
            <span className="secao-fim">
              {temResumo && !resumoAbaixo && <span className="secao-resumo">{resumo}</span>}
              {extra}
            </span>
          )}
          {temResumo && resumoAbaixo && <span className="secao-resumo abaixo">{resumo}</span>}
        </button>
      </h3>
      <div id={corpo} className="secao-corpo" hidden={!aberta}>
        {children}
      </div>
    </section>
  )
}
