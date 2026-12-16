// Peças pequenas: lâmpada de estado e Markdown de agente desenhado sem HTML cru.
import { type MouseEvent, memo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'

export function Lampada({ estado, rotulo }: { estado: string; rotulo?: string }) {
  return <span className="lampada" data-estado={estado} role={rotulo ? 'img' : undefined} aria-label={rotulo} aria-hidden={rotulo ? undefined : true} />
}

function abrirFora(evento: MouseEvent<HTMLAnchorElement>, href: string | undefined) {
  evento.preventDefault()
  if (href && /^https?:\/\//i.test(href)) void window.orq.abrirLink(href)
}

// Fora do render: os mesmos objetos a cada vez, para o Markdown memoizado não ver opção nova.
const COMPONENTES: Components = {
  a: ({ href, children }) => (
    <a href={href} onClick={(e) => abrirFora(e, href)} title={href}>
      {children}
    </a>
  )
}
const SEM_IMAGENS = ['img']

/**
 * Texto de agente é dado, não página: sem HTML cru, sem imagens remotas, links só abrem fora do app. Memoizado pelo
 * texto: o chat re-renderiza a cada retrato do motor, e refazer o Markdown de todas as mensagens custava cada vez (S3).
 */
export const Markdown = memo(function Markdown({ texto }: { texto: string }) {
  return (
    <div className="md">
      <ReactMarkdown skipHtml disallowedElements={SEM_IMAGENS} unwrapDisallowed components={COMPONENTES}>
        {texto}
      </ReactMarkdown>
    </div>
  )
})
