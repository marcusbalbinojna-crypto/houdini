// Uma linha automática da conversa (aviso do app, pedido de abertura, notificação do Claude Code): discreta, com ícone
// e resumo. Clique ou Enter expande e mostra o texto original como veio na transcrição.
import { Bell, Bot, ChevronRight, CircleSlash, DoorOpen, Info, type LucideIcon, Radio, Send, Terminal } from 'lucide-react'
import { useState } from 'react'
import type { EventoDaConversa, TipoDeEvento } from '@shared/protocolo'

const ICONE: Record<TipoDeEvento, LucideIcon> = {
  abertura: DoorOpen,
  aviso: Bell,
  orquestrador: Send,
  'segundo-plano': Terminal,
  subagente: Bot,
  monitor: Radio,
  interrupcao: CircleSlash,
  notificacao: Info
}

export function LinhaDeEvento({ evento, texto, abertaDeInicio = false }: { evento: EventoDaConversa; texto: string; abertaDeInicio?: boolean }) {
  const [aberta, setAberta] = useState(abertaDeInicio)
  const Icone = ICONE[evento.tipo] ?? Info
  return (
    <div className={`evento-da-conversa${aberta ? ' aberta' : ''}`}>
      <button type="button" className="resumo-do-evento" aria-expanded={aberta} title={aberta ? 'Esconder o texto original' : 'Mostrar o texto original'} onClick={() => setAberta((a) => !a)}>
        <ChevronRight size={12} className="seta" aria-hidden />
        <Icone size={12} aria-hidden />
        <span className="texto-do-resumo">{evento.resumo}</span>
      </button>
      {aberta && <pre className="original-do-evento">{texto}</pre>}
    </div>
  )
}
