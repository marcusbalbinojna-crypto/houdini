// Estado de uma sessão do app a partir dos ganchos do Claude Code (Decisão 14, ajustada pelo passo 0 do build):
// - "esperando você" vem de PermissionRequest e do PreToolUse de ferramentas que abrem diálogo (AskUserQuestion,
//   ExitPlanMode). O Notification de permissão chega só depois de ~6 s sem digitação, então é reserva.
// - Stop traz a última mensagem inteira do agente.
import type { EstadoSessao } from './protocolo'

export type EventoDeGancho = {
  hook_event_name?: string
  session_id?: string
  transcript_path?: string
  source?: string
  tool_name?: string
  notification_type?: string
  last_assistant_message?: string
}

export type Efeito = {
  estado: EstadoSessao | null
  /** Id da sessão do Claude Code informado pelo gancho. */
  claudeSessionId: string | null
  transcricao: string | null
  /** `/clear` abriu outra sessão do Claude Code no mesmo terminal: o vínculo com a task cai (AT-T14). */
  limpou: boolean
  ultimaMensagem: string | null
  /** SessionEnd: o processo vai sair. */
  terminando: boolean
}

/** Ferramentas que, ao serem chamadas, abrem um diálogo que só o Marcus responde. */
const DIALOGOS = new Set(['AskUserQuestion', 'ExitPlanMode'])
const NOTIFICACOES_DE_PEDIDO = new Set(['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog'])

export function efeitoDoGancho(evento: EventoDeGancho, estadoAtual: EstadoSessao): Efeito {
  const efeito: Efeito = {
    estado: null,
    claudeSessionId: typeof evento.session_id === 'string' && evento.session_id ? evento.session_id : null,
    transcricao: typeof evento.transcript_path === 'string' && evento.transcript_path ? evento.transcript_path : null,
    limpou: false,
    ultimaMensagem: null,
    terminando: false
  }
  switch (evento.hook_event_name) {
    case 'SessionStart':
      // Na abertura o SessionStart chega ANTES do pedido inicial (visto no aceite): não muda o estado, que o app já
      // fixou ao abrir (com pedido, trabalhando; retomada sem pedido, parada). Depois de /clear, a sessão fica parada.
      efeito.limpou = evento.source === 'clear'
      efeito.estado = efeito.limpou ? 'done' : null
      break
    case 'UserPromptSubmit':
    case 'PostToolUse':
    case 'PostToolUseFailure':
      efeito.estado = 'working'
      break
    case 'PreToolUse':
      efeito.estado = DIALOGOS.has(String(evento.tool_name)) ? 'waiting' : 'working'
      break
    case 'PermissionRequest':
      efeito.estado = 'waiting'
      break
    case 'Notification':
      // Reserva: só vale se nenhum gancho anterior já disse que a sessão terminou o turno.
      if (NOTIFICACOES_DE_PEDIDO.has(String(evento.notification_type)) && estadoAtual !== 'done') efeito.estado = 'waiting'
      break
    case 'Stop':
    case 'StopFailure':
      efeito.estado = 'done'
      if (typeof evento.last_assistant_message === 'string') efeito.ultimaMensagem = evento.last_assistant_message
      break
    case 'SessionEnd':
      efeito.terminando = true
      break
    default:
      break
  }
  return efeito
}

/** Eventos que o app pede no --settings. Matcher "*" nos que filtram por ferramenta ou tipo. */
export const GANCHOS_DO_APP: { evento: string; comMatcher: boolean }[] = [
  { evento: 'SessionStart', comMatcher: false },
  { evento: 'UserPromptSubmit', comMatcher: false },
  { evento: 'PreToolUse', comMatcher: true },
  { evento: 'PostToolUse', comMatcher: true },
  { evento: 'PostToolUseFailure', comMatcher: true },
  { evento: 'PermissionRequest', comMatcher: true },
  { evento: 'Notification', comMatcher: true },
  { evento: 'Stop', comMatcher: false },
  { evento: 'StopFailure', comMatcher: false },
  { evento: 'SessionEnd', comMatcher: false }
]
