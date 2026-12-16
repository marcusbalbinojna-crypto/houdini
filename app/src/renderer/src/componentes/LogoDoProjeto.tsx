// Logo pequeno do projeto, no Quadro e no diálogo de Projetos. A imagem vem do processo principal pelo endereço
// `houdini-logo:` que o estado traz (o id do projeto e a versão da imagem, logo.ts);
// sem ela, ou se não carregar, um quadradinho do mesmo tamanho com as iniciais, para não haver buraco nem salto.
import { useState } from 'react'
import type { ProjetoNaTela } from '@shared/protocolo'
import { iniciaisDoProjeto } from '../util'

type Props = { projeto: Pick<ProjetoNaTela, 'nome' | 'logo'> | null | undefined; nome?: string; tamanho?: 'pequeno' | 'medio' }

export function LogoDoProjeto({ projeto, nome, tamanho = 'pequeno' }: Props) {
  const logo = projeto?.logo ?? null
  // Imagem que o navegador não conseguiu desenhar (arquivo corrompido): fica nas iniciais até o logo mudar.
  const [falhou, setFalhou] = useState<string | null>(null)
  const classe = `logo-projeto ${tamanho}`
  if (logo && falhou !== logo) return <img className={classe} src={logo} alt="" aria-hidden draggable={false} onError={() => setFalhou(logo)} />
  return (
    <span className={`${classe} iniciais`} aria-hidden>
      {iniciaisDoProjeto(projeto?.nome ?? nome ?? '')}
    </span>
  )
}
