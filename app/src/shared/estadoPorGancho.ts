// Estado de uma sessão do app a partir dos ganchos do Claude Code (Decisão 14, ajustada pelo passo 0 do build):
// - "esperando você" vem de PermissionRequest e do PreToolUse de ferramentas que abrem diálogo (AskUserQuestion,
//   ExitPlanMode). O Notification de permissão chega só depois de ~6 s sem digitação, então é reserva.
// - Stop traz a última mensagem inteira do agente.
// - Ferramenta chamada dentro de um subagente (evento com agent_id) não muda o estado da sessão-pai (Decisão 44):
//   um subagente em segundo plano que roda Bash depois do Stop não põe a sessão de volta em "trabalhando".
import type { EstadoSessao } from './protocolo'

export type EventoDeGancho = {
  hook_event_name?: string
  session_id?: string
  transcript_path?: string
  source?: string
  tool_name?: string
  notification_type?: string
  last_assistant_message?: string
  /** Presentes quando o gancho dispara dentro de um subagente, e no SubagentStart/SubagentStop. */
  agent_id?: string
  agent_type?: string
  tool_use_id?: string
  tool_input?: Record<string, unknown>
  tool_response?: unknown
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

/** O evento veio de dentro de um subagente (o session_id é o da sessão-pai). */
export const doSubagente = (evento: EventoDeGancho): boolean => typeof evento.agent_id === 'string' && evento.agent_id !== ''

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
      efeito.estado = 'working'
      break
    case 'PostToolUse':
    case 'PostToolUseFailure':
      efeito.estado = doSubagente(evento) ? null : 'working'
      break
    case 'PreToolUse':
      // Diálogo de subagente também espera o Marcus: aparece no terminal da sessão-pai.
      efeito.estado = DIALOGOS.has(String(evento.tool_name)) ? 'waiting' : doSubagente(evento) ? null : 'working'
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
    case 'SubagentStart':
    case 'SubagentStop':
      // Não mudam o estado da sessão: o subagente tem o próprio estado, no Fluxo.
      break
    default:
      break
  }
  return efeito
}

/** Pedido aberto por um subagente: quem pediu e o estado da sessão antes do pedido. */
export type EsperaDeSubagente = { agentId: string; antes: EstadoSessao }

const FERRAMENTA_DO_SUBAGENTE = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'SubagentStop'])

/**
 * Fim do "esperando você" aberto por um subagente (Decisão 44, achado no aceite do build). O PermissionRequest (ou o
 * diálogo) do subagente põe a sessão em espera, mas as ferramentas dele não mudam o estado da sessão: sem isto, depois
 * que o Marcus responde, a sessão ficaria "esperando você" (segurando os avisos fixos) até o próximo gancho da própria
 * sessão, que num subagente em segundo plano depois do Stop só vem quando ele termina. A próxima ferramenta desse
 * subagente, ou o fim dele, mostra que o pedido foi respondido: a sessão volta ao estado de antes do pedido.
 *
 * `estado`: o estado a aplicar (só na volta); `espera`: o que o app guarda para o próximo gancho.
 */
export function esperaDoSubagente(
  espera: EsperaDeSubagente | null,
  evento: EventoDeGancho,
  estadoAtual: EstadoSessao,
  efeito: Efeito
): { espera: EsperaDeSubagente | null; estado: EstadoSessao | null } {
  if (efeito.estado === 'waiting') {
    // Pedido de subagente: guarda quem pediu e o estado de antes (se já esperava, o de antes da primeira espera).
    if (doSubagente(evento)) return { espera: { agentId: evento.agent_id as string, antes: espera?.antes ?? (estadoAtual === 'waiting' ? 'working' : estadoAtual) }, estado: null }
    // Pedido da própria sessão (ou a notificação de reserva do mesmo pedido): a espera continua valendo.
    return { espera, estado: null }
  }
  if (!espera) return { espera: null, estado: null }
  if (evento.agent_id === espera.agentId && FERRAMENTA_DO_SUBAGENTE.has(String(evento.hook_event_name))) {
    return { espera: null, estado: estadoAtual === 'waiting' ? espera.antes : null }
  }
  // Gancho da própria sessão que muda o estado: ela já disse onde está; a espera do subagente acabou.
  if (efeito.estado !== null && !doSubagente(evento)) return { espera: null, estado: null }
  return { espera, estado: null }
}

/**
 * Eventos que o app pede no --settings. Matcher "*" nos que filtram por ferramenta ou tipo. SubagentStart e
 * SubagentStop sem matcher: pegam todos os tipos (o filtro de internos fica no app, `@shared/subagentes`).
 */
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
  { evento: 'SessionEnd', comMatcher: false },
  { evento: 'SubagentStart', comMatcher: false },
  { evento: 'SubagentStop', comMatcher: false }
]
