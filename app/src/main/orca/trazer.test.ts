import { describe, expect, it } from 'vitest'
import type { Sessao } from '@shared/protocolo'
import { ErroDoOrca } from './cli'
import { AVISO_ADORMECIDA, type ContextoDoTrazer, LIMITE_DO_FECHAMENTO_MS, MOTIVOS, avisoDeWorkers, fecharNoOrca, podeTrazer } from './trazer'

const sessao = (mudanca: Partial<Sessao> = {}): Sessao => ({
  id: 'o1',
  origem: 'orca',
  papelNoApp: null,
  encerrada: false,
  claudeSessionId: null,
  estadoAproximado: false,
  agente: 'claude',
  tipo: 'terminal',
  estado: 'done',
  projetoId: 'r1',
  projeto: 'projeto',
  workspace: 'main',
  worktreeId: 'r1::C:/p',
  painel: 't:l',
  titulo: 'Conversa qualquer',
  ultimaMensagem: '',
  atualizadaEm: 1,
  desde: 1,
  terminal: 'term_1',
  aceitaEscrita: true,
  adormecida: false,
  fechada: false,
  vinculo: null,
  marca: null,
  pedido: null,
  ...mudanca
})
const contexto: ContextoDoTrazer = { orcaAberto: true, projetoNaLista: true, workersNoOrca: 0 }

describe('quem pode ser trazido (Decisão 30)', () => {
  it('sessão do Claude Code parada, com terminal: pode, sem aviso (AT-S10)', () => {
    expect(podeTrazer(sessao(), contexto)).toEqual({ visivel: true, pode: true, motivo: null, avisos: [] })
  })

  it('trabalhando recusa; pedido aberto (waiting ou blocked) recusa (AT-S12, AT-S13)', () => {
    expect(podeTrazer(sessao({ estado: 'working' }), contexto)).toMatchObject({ visivel: true, pode: false, motivo: MOTIVOS.trabalhando })
    expect(MOTIVOS.trabalhando).toBe('está trabalhando; traga quando ela parar')
    expect(podeTrazer(sessao({ estado: 'waiting' }), contexto)).toMatchObject({ pode: false, motivo: 'responda o pedido primeiro' })
    expect(podeTrazer(sessao({ estado: 'blocked' }), contexto)).toMatchObject({ pode: false, motivo: 'responda o pedido primeiro' })
  })

  it('Orca fechado ou sessão guardada como fechada: desativado com o motivo (AT-S17)', () => {
    expect(podeTrazer(sessao(), { ...contexto, orcaAberto: false })).toMatchObject({ visivel: true, pode: false, motivo: 'o Orca precisa estar aberto para fechar a sessão lá' })
    expect(podeTrazer(sessao({ fechada: true, terminal: null }), contexto)).toMatchObject({ visivel: true, pode: false, motivo: MOTIVOS.orcaFechado })
  })

  it('Codex não ganha o botão; a dica explica (AT-S20, P3)', () => {
    expect(podeTrazer(sessao({ agente: 'codex' }), contexto)).toEqual({ visivel: false, pode: false, motivo: 'sessões do Codex continuam no Orca nesta etapa', avisos: [] })
  })

  it('worker da orquestração do Orca não ganha o botão, pelo vínculo ou pela etiqueta (AT-S23)', () => {
    expect(podeTrazer(sessao({ titulo: '[orq:importar] Eco' }), contexto)).toMatchObject({ visivel: false, motivo: 'workers terminam onde começaram' })
    expect(podeTrazer(sessao({ vinculo: { papel: 'worker', projetoId: 'r1', tasks: [], conversa: null } }), contexto)).toMatchObject({ visivel: false, motivo: MOTIVOS.worker })
  })

  it('sessão do app não ganha o botão', () => {
    expect(podeTrazer(sessao({ origem: 'app' }), contexto).visivel).toBe(false)
  })

  it('projeto fora da lista do app recusa', () => {
    expect(podeTrazer(sessao(), { ...contexto, projetoNaLista: false })).toMatchObject({ pode: false, motivo: 'adicione a pasta do projeto antes' })
  })

  it('adormecida pode, com o aviso de P5 (AT-S22)', () => {
    expect(podeTrazer(sessao({ adormecida: true, terminal: null, aceitaEscrita: false }), contexto)).toEqual({ visivel: true, pode: true, motivo: null, avisos: [AVISO_ADORMECIDA] })
  })

  it('orquestrador com dois workers no Orca pode, com o aviso de P4 (AT-S19)', () => {
    const orq = sessao({ vinculo: { papel: 'orquestrador', projetoId: 'r1', tasks: [{ id: 'importar', titulo: 'Importar' }], conversa: 'C-abc123' } })
    const r = podeTrazer(orq, { ...contexto, workersNoOrca: 2 })
    expect(r).toMatchObject({ pode: true, avisos: ['2 workers continuam no Orca; o app não avisa o orquestrador quando eles param.'] })
    expect(avisoDeWorkers(1)).toBe('1 worker continua no Orca; o app não avisa o orquestrador quando ele para.')
    expect(podeTrazer(orq, contexto).avisos).toEqual([])
  })
})

/** Orca falso com relógio falso: cada espera avança o tempo, sem dormir. */
function orcaFalso(opcoes: { fecharFalha?: boolean; handleSome?: number; lugaresSomem?: number; showFalha?: ErroDoOrca } = {}) {
  let tempo = 0
  let listas = 0
  let shows = 0
  const chamadas: string[][] = []
  const orca = async <T,>(args: string[]): Promise<T> => {
    chamadas.push(args)
    if (args[0] === 'terminal' && args[1] === 'close') {
      if (opcoes.fecharFalha) throw new ErroDoOrca('terminal_not_found', 'terminal não encontrado')
      return { ptyKilled: false, closeMode: 'pane' } as T
    }
    if (args[0] === 'terminal' && args[1] === 'list') {
      listas += 1
      const vivo = listas <= (opcoes.handleSome ?? 0)
      return { terminals: vivo ? [{ handle: 'term_1' }, { handle: 'term_2' }] : [{ handle: 'term_2' }] } as T
    }
    if (args[0] === 'agent' && args[1] === 'show') {
      shows += 1
      if (opcoes.showFalha) throw opcoes.showFalha
      return { places: shows <= (opcoes.lugaresSomem ?? 0) ? [{ paneKey: 't:l' }] : [] } as T
    }
    throw new Error(`inesperado: ${args.join(' ')}`)
  }
  const relogio = { agora: () => tempo, esperar: async (ms: number) => void (tempo += ms) }
  return { orca, relogio, chamadas, tempo: () => tempo }
}

describe('fechar no Orca e confirmar (Decisão 27)', () => {
  it('fecha sem --tab e volta quando o handle sumiu e o agent show não mostra lugar nenhum', async () => {
    const f = orcaFalso({ handleSome: 2, lugaresSomem: 1 })
    const r = await fecharNoOrca(f.orca, 'term_1', 'o1', f.relogio)
    expect(f.chamadas[0]).toEqual(['terminal', 'close', '--terminal', 'term_1'])
    expect(f.chamadas.some((a) => a.includes('--tab'))).toBe(false)
    expect(r.terminais).toEqual([{ handle: 'term_2' }])
    expect(f.tempo()).toBeLessThan(LIMITE_DO_FECHAMENTO_MS)
  })

  it('terminal close com erro: recusa, sem confirmar nada (AT-S16)', async () => {
    const f = orcaFalso({ fecharFalha: true })
    await expect(fecharNoOrca(f.orca, 'term_1', 'o1', f.relogio)).rejects.toThrow('a sessão continua no Orca')
    expect(f.chamadas).toHaveLength(1)
  })

  it('handle que não some em 15 s: recusa com "nada foi aberto" (AT-S16)', async () => {
    const f = orcaFalso({ handleSome: Number.POSITIVE_INFINITY })
    await expect(fecharNoOrca(f.orca, 'term_1', 'o1', f.relogio)).rejects.toThrow('o Orca não confirmou o fechamento em 15 s')
    expect(f.tempo()).toBeGreaterThanOrEqual(LIMITE_DO_FECHAMENTO_MS)
  })

  it('handle sumiu mas o agent show ainda mostra a sessão num painel: não confirma', async () => {
    const f = orcaFalso({ lugaresSomem: Number.POSITIVE_INFINITY })
    await expect(fecharNoOrca(f.orca, 'term_1', 'o1', f.relogio)).rejects.toThrow('não confirmou')
  })

  it('Orca que não conhece mais a sessão no agent show conta como sem lugar; Orca indisponível não', async () => {
    const some = orcaFalso({ showFalha: new ErroDoOrca('agent_not_found', 'agent not found') })
    await expect(fecharNoOrca(some.orca, 'term_1', 'o1', some.relogio)).resolves.toBeTruthy()
    const caiu = orcaFalso({ showFalha: new ErroDoOrca('sem-resposta', 'o Orca não respondeu') })
    await expect(fecharNoOrca(caiu.orca, 'term_1', 'o1', caiu.relogio)).rejects.toThrow('não confirmou')
  })
})
