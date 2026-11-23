// Peças pequenas: lâmpada de estado e Markdown de agente desenhado sem HTML cru.
import type { MouseEvent } from 'react'
import ReactMarkdown from 'react-markdown'

export function Lampada({ estado, rotulo }: { estado: string; rotulo?: string }) {
  return <span className="lampada" data-estado={estado} role={rotulo ? 'img' : undefined} aria-label={rotulo} aria-hidden={rotulo ? undefined : true} />
}

function abrirFora(evento: MouseEvent<HTMLAnchorElement>, href: string | undefined) {
  evento.preventDefault()
  if (href && /^https?:\/\//i.test(href)) void window.orq.abrirLink(href)
}

/** Texto de agente é dado, não página: sem HTML cru, sem imagens remotas, links só abrem fora do app. */
export function Markdown({ texto }: { texto: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        skipHtml
        disallowedElements={['img']}
        unwrapDisallowed
        components={{
          a: ({ href, children }) => (
            <a href={href} onClick={(e) => abrirFora(e, href)} title={href}>
              {children}
            </a>
          )
        }}
      >
        {texto}
      </ReactMarkdown>
    </div>
  )
}
