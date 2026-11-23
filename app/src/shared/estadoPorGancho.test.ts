import { describe, expect, it } from 'vitest'
import { efeitoDoGancho } from './estadoPorGancho'

describe('efeitoDoGancho (sequência real do passo 0)', () => {
  it('pedido inicial: SessionStart → UserPromptSubmit → Stop com a última mensagem inteira', () => {
    // SessionStart chega antes do pedido inicial: não pode dizer "parada" a quem já recebeu o pedido.
    const inicio = efeitoDoGancho({ hook_event_name: 'SessionStart', source: 'startup', session_id: 's1', transcript_path: 'C:/t.jsonl' }, 'working')
    expect(inicio).toMatchObject({ estado: null, claudeSessionId: 's1', transcricao: 'C:/t.jsonl', limpou: false })
    expect(efeitoDoGancho({ hook_event_name: 'UserPromptSubmit' }, 'done').estado).toBe('working')
    const fim = efeitoDoGancho({ hook_event_name: 'Stop', last_assistant_message: 'x'.repeat(5000) }, 'working')
    expect(fim.estado).toBe('done')
    expect(fim.ultimaMensagem).toHaveLength(5000)
  })

  it('permissão de comando: PreToolUse Bash trabalha; PermissionRequest espera; PostToolUse volta a trabalhar', () => {
    expect(efeitoDoGancho({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }, 'working').estado).toBe('working')
    expect(efeitoDoGancho({ hook_event_name: 'PermissionRequest', tool_name: 'Bash' }, 'working').estado).toBe('waiting')
    expect(efeitoDoGancho({ hook_event_name: 'PostToolUse', tool_name: 'Bash' }, 'waiting').estado).toBe('working')
  })

  it('menu do agente (AskUserQuestion) espera já no PreToolUse, mesmo sem PermissionRequest (modo bypass)', () => {
    expect(efeitoDoGancho({ hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion' }, 'working').estado).toBe('waiting')
    expect(efeitoDoGancho({ hook_event_name: 'PreToolUse', tool_name: 'ExitPlanMode' }, 'working').estado).toBe('waiting')
  })

  it('Notification de pedido é reserva: não reabre "esperando" numa sessão que já terminou o turno', () => {
    expect(efeitoDoGancho({ hook_event_name: 'Notification', notification_type: 'permission_prompt' }, 'working').estado).toBe('waiting')
    expect(efeitoDoGancho({ hook_event_name: 'Notification', notification_type: 'permission_prompt' }, 'done').estado).toBeNull()
    expect(efeitoDoGancho({ hook_event_name: 'Notification', notification_type: 'idle_prompt' }, 'working').estado).toBeNull()
  })

  it('/clear marca que a sessão do Claude Code mudou; resume não', () => {
    expect(efeitoDoGancho({ hook_event_name: 'SessionStart', source: 'clear', session_id: 's2' }, 'working')).toMatchObject({ limpou: true, claudeSessionId: 's2', estado: 'done' })
    expect(efeitoDoGancho({ hook_event_name: 'SessionStart', source: 'resume', session_id: 's1' }, 'done')).toMatchObject({ limpou: false, estado: null })
  })

  it('SessionEnd avisa que o processo vai sair; evento desconhecido não muda nada', () => {
    expect(efeitoDoGancho({ hook_event_name: 'SessionEnd' }, 'done').terminando).toBe(true)
    expect(efeitoDoGancho({ hook_event_name: 'Inventado' }, 'working')).toMatchObject({ estado: null, terminando: false })
  })
})
