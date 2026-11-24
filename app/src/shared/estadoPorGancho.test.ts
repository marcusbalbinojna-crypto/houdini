import { describe, expect, it } from 'vitest'
import amostras from '../../test/amostras/ganchos-subagentes.json'
import type { EstadoSessao } from './protocolo'
import { type EsperaDeSubagente, type EventoDeGancho, GANCHOS_DO_APP, efeitoDoGancho, esperaDoSubagente } from './estadoPorGancho'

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

describe('ganchos de dentro de um subagente (M7, Decisão 44)', () => {
  const sub = { agent_id: 'a3f440b19301453fd', agent_type: 'general-purpose' }

  it('o app pede SubagentStart e SubagentStop, sem matcher (M1)', () => {
    expect(GANCHOS_DO_APP).toContainEqual({ evento: 'SubagentStart', comMatcher: false })
    expect(GANCHOS_DO_APP).toContainEqual({ evento: 'SubagentStop', comMatcher: false })
  })

  it('PreToolUse, PostToolUse e PostToolUseFailure com agent_id não mudam o estado da sessão', () => {
    expect(efeitoDoGancho({ hook_event_name: 'PreToolUse', tool_name: 'Bash', ...sub }, 'done').estado).toBeNull()
    expect(efeitoDoGancho({ hook_event_name: 'PostToolUse', tool_name: 'Bash', ...sub }, 'done').estado).toBeNull()
    expect(efeitoDoGancho({ hook_event_name: 'PostToolUseFailure', tool_name: 'Read', ...sub }, 'done').estado).toBeNull()
    // agent_id vazio é a própria sessão.
    expect(efeitoDoGancho({ hook_event_name: 'PostToolUse', tool_name: 'Bash', agent_id: '' }, 'done').estado).toBe('working')
  })

  it('PermissionRequest e diálogo de subagente põem a sessão em "esperando você" (AT-S08)', () => {
    expect(efeitoDoGancho({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', ...sub }, 'working').estado).toBe('waiting')
    expect(efeitoDoGancho({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', ...sub }, 'done').estado).toBe('waiting')
    expect(efeitoDoGancho({ hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', ...sub }, 'working').estado).toBe('waiting')
    expect(efeitoDoGancho({ hook_event_name: 'PreToolUse', tool_name: 'ExitPlanMode', ...sub }, 'done').estado).toBe('waiting')
  })

  it('SubagentStart e SubagentStop não mudam o estado da sessão', () => {
    expect(efeitoDoGancho({ hook_event_name: 'SubagentStart', ...sub }, 'done').estado).toBeNull()
    expect(efeitoDoGancho({ hook_event_name: 'SubagentStop', ...sub }, 'working').estado).toBeNull()
    expect(efeitoDoGancho({ hook_event_name: 'SubagentStop', ...sub, last_assistant_message: 'OK' }, 'done').ultimaMensagem).toBeNull()
  })

  it('sequência real do passo 0: depois do Stop, o subagente em segundo plano roda Bash e a sessão continua parada (AT-S07)', () => {
    // A sessão só muda pelos eventos dela; as ferramentas dos subagentes (com agent_id) não reacendem "trabalhando".
    const eventos = amostras.rodada1.eventos as unknown as EventoDeGancho[]
    let estado: EstadoSessao = 'working'
    const depoisDoStop: EstadoSessao[] = []
    let parou = false
    for (const e of eventos) {
      const efeito = efeitoDoGancho(e, estado)
      if (efeito.estado) estado = efeito.estado
      if (e.hook_event_name === 'Stop') parou = true
      if (e.hook_event_name === 'UserPromptSubmit') parou = false
      if (parou) depoisDoStop.push(estado)
    }
    // Na amostra há PreToolUse/PostToolUse de Bash e de Agent de subagentes entre o segundo Stop e a notificação seguinte.
    const ferramentasDeSubagenteDepoisDoStop = eventos.filter((e, i) => e.agent_id && /ToolUse/.test(String(e.hook_event_name)) && eventos.slice(0, i).some((x) => x.hook_event_name === 'Stop'))
    expect(ferramentasDeSubagenteDepoisDoStop.length).toBeGreaterThan(0)
    expect(depoisDoStop.length).toBeGreaterThan(0)
    expect(depoisDoStop.every((x) => x === 'done')).toBe(true)
    expect(estado).toBe('done')
  })
})

describe('esperaDoSubagente: fim do "esperando você" aberto por um subagente (Decisão 44, achado no aceite)', () => {
  const sub = { agent_id: 'ae3940da5c4becfbd', agent_type: 'general-purpose' }
  /** Aplica os eventos como o app faz (efeito, depois a espera) e devolve o estado depois de cada um. */
  function rodar(inicial: EstadoSessao, eventos: EventoDeGancho[]): EstadoSessao[] {
    let estado = inicial
    let espera: EsperaDeSubagente | null = null
    return eventos.map((e) => {
      const efeito = efeitoDoGancho(e, estado)
      const r = esperaDoSubagente(espera, e, estado, efeito)
      espera = r.espera
      estado = efeito.estado ?? r.estado ?? estado
      return estado
    })
  }

  it('sequência do aceite (primeiro plano, sessão trabalhando): aprovado o pedido, o Bash do subagente devolve "trabalhando"', () => {
    expect(
      rodar('working', [
        { hook_event_name: 'PreToolUse', tool_name: 'Bash', ...sub },
        { hook_event_name: 'PermissionRequest', tool_name: 'Bash', ...sub },
        { hook_event_name: 'PostToolUse', tool_name: 'Bash', ...sub }
      ])
    ).toEqual(['working', 'waiting', 'working'])
  })

  it('segundo plano depois do Stop: volta a "parado", mesmo com a notificação de reserva no meio; o fim do subagente também encerra a espera', () => {
    expect(
      rodar('done', [
        { hook_event_name: 'PermissionRequest', tool_name: 'Bash', ...sub },
        { hook_event_name: 'Notification', notification_type: 'permission_prompt' },
        { hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', ...sub }
      ])
    ).toEqual(['waiting', 'waiting', 'done'])
    expect(rodar('done', [{ hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', ...sub }, { hook_event_name: 'SubagentStop', ...sub }])).toEqual(['waiting', 'done'])
  })

  it('ferramenta de outro subagente não encerra a espera; gancho da própria sessão que muda o estado a encerra', () => {
    expect(
      rodar('done', [
        { hook_event_name: 'PermissionRequest', tool_name: 'Bash', ...sub },
        { hook_event_name: 'PostToolUse', tool_name: 'Read', agent_id: 'outro1', agent_type: 'Explore' }
      ])
    ).toEqual(['waiting', 'waiting'])
    expect(
      rodar('done', [
        { hook_event_name: 'PermissionRequest', tool_name: 'Bash', ...sub },
        { hook_event_name: 'UserPromptSubmit' },
        { hook_event_name: 'Stop' },
        { hook_event_name: 'PostToolUse', tool_name: 'Bash', ...sub }
      ])
    ).toEqual(['waiting', 'working', 'done', 'done'])
  })

  it('pedido da própria sessão não vira espera de subagente', () => {
    expect(rodar('working', [{ hook_event_name: 'PermissionRequest', tool_name: 'Bash' }, { hook_event_name: 'PostToolUse', tool_name: 'Bash', ...sub }])).toEqual(['waiting', 'waiting'])
  })
})
