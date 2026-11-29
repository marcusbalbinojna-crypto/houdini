// Formato desconhecido nas leituras do app (U4, P7): a thread devolve o que não reconheceu, o serviço junta, a
// leitura dos subagentes anota direto, e o retrato do uso leva a lista ao rodapé em vez de só mostrar zero.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { textoDoAviso } from '@shared/formatos'
import type { RegistroDeSessao } from '../terminais/catalogo'
import { lerMeta, lerTodosOsMetas } from '../terminais/subagentes'
import { RATE_LIMITS_DO_CODEX, gravarLinhas, linhaDoAssistente, rollout } from './__fixtures__/gerar'
import { anotarFormato, esquecerFormatos, formatosNaoReconhecidos, versaoDosFormatos } from './formatos'
import { lerArquivo } from './leitor'
import { criarServicoDeUso } from './servico'
import { executarPedidos } from './varredura'

const pastas: string[] = []
beforeEach(() => esquecerFormatos())
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const pasta = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-uso-formatos-'))
  pastas.push(p)
  return p
}

const SESSAO = '11111111-2222-4333-8444-555555555555'
/** O `context_window` como o `statusline.cjs` repassa. */
const CONTEXTO = { used_percentage: 3, context_window_size: 200000 }
const semUso = (linha: string) => linha.replace('"usage"', '"uso"')

describe('registro dos formatos não reconhecidos', () => {
  it('junta campos e vezes por formato; a versão só muda com formato ou campo novo', () => {
    const v0 = versaoDosFormatos()
    anotarFormato('transcricao-claude', [], 'a.jsonl')
    expect(formatosNaoReconhecidos()).toEqual([])
    expect(versaoDosFormatos()).toBe(v0)
    anotarFormato('transcricao-claude', ['message.usage'], 'a.jsonl', 2, 10)
    const v1 = versaoDosFormatos()
    expect(v1).toBeGreaterThan(v0)
    anotarFormato('transcricao-claude', ['message.usage'], 'b.jsonl', 1, 20)
    expect(versaoDosFormatos()).toBe(v1)
    anotarFormato('transcricao-claude', ['message.model'], null, 1, 30)
    expect(versaoDosFormatos()).toBeGreaterThan(v1)
    expect(formatosNaoReconhecidos()).toEqual([{ formato: 'transcricao-claude', campos: ['message.model', 'message.usage'], vezes: 4, origem: 'b.jsonl', vistoEm: 30 }])
  })
})

describe('leitura incremental: linhas de uso em formato desconhecido', () => {
  it('Claude: a linha sem usage é anotada (e a boa não); o resto da leitura segue igual', () => {
    const arquivo = join(pasta(), 's.jsonl')
    gravarLinhas(arquivo, [linhaDoAssistente({ id: 'm1', uso: { output: 5 } }), semUso(linhaDoAssistente({ id: 'm2', uso: { output: 7 } }))])
    const r = lerArquivo({ tipo: 'claude', caminho: arquivo, deslocamento: 0 })
    expect(r.formatos).toEqual([{ formato: 'transcricao-claude', campos: ['message.usage'], vezes: 1 }])
    expect(r.respostas.map((x) => x.tokens.saida)).toEqual([5, 0])
    const boa = join(pasta(), 'b.jsonl')
    gravarLinhas(boa, [linhaDoAssistente({ id: 'm1', uso: { output: 5 } })])
    expect(lerArquivo({ tipo: 'claude', caminho: boa, deslocamento: 0 }).formatos).toEqual([])
  })

  it('Codex: total renomeado, janela da cota renomeada e turn_context sem modelo', () => {
    const arquivo = join(pasta(), 'rollout-x.jsonl')
    const linhas = rollout({ cwd: 'C:/x', ts: '2026-11-26T10:00:00.000Z', totais: [{ input: 10, cached: 4, output: 2 }], rateLimits: RATE_LIMITS_DO_CODEX })
    gravarLinhas(arquivo, linhas)
    expect(lerArquivo({ tipo: 'codex', caminho: arquivo, deslocamento: 0 }).formatos).toEqual([])
    gravarLinhas(arquivo, linhas.map((l) => l.replace('"total_token_usage"', '"total"').replaceAll('"used_percent"', '"pct"').replace('"model"', '"modelo"')))
    const r = lerArquivo({ tipo: 'codex', caminho: arquivo, deslocamento: 0 })
    expect(r.formatos.map((f) => [f.formato, [...f.campos].sort()])).toEqual([
      ['turn-context-codex', ['payload.model']],
      ['token-count-codex', ['payload.info.total_token_usage']],
      ['rate-limits-codex', ['payload.rate_limits.primary.used_percent', 'payload.rate_limits.secondary.used_percent']]
    ])
    // Zero de consumo, como antes, mas agora com o aviso.
    expect(r.respostas).toEqual([])
    expect(r.cota).toBeNull()
  })
})

function servicoCom(transcricao: string | null) {
  const dados = pasta()
  const registro: RegistroDeSessao = {
    id: 'T-0000f001',
    agente: 'claude',
    papel: 'worker',
    projetoId: 'p1',
    projeto: 'p',
    pasta: 'C:/projeto',
    claudeSessionId: SESSAO,
    sessoesAnteriores: [],
    transcricao,
    titulo: '',
    task: 't',
    conversa: null,
    orquestrador: null,
    worktree: null,
    estado: 'done',
    ultimaMensagem: '',
    criadaEm: '2026-11-26T00:00:00.000Z',
    atualizadaEm: '2026-11-26T00:00:00.000Z',
    encerradaEm: null,
    codigoSaida: null
  }
  const log: string[] = []
  const servico = criarServicoDeUso({
    arquivo: join(dados, 'uso.json'),
    projetos: () => [{ id: 'p1', nome: 'p', caminho: join(dados, 'projeto') }],
    catalogo: () => (transcricao ? [registro] : []),
    ler: async (p) => executarPedidos(p),
    casa: join(dados, 'casa'),
    casaDoCodex: join(dados, 'sem-codex'),
    log: (m) => log.push(m),
    lerRegistro: () => ({ id: 'p1', caminho: join(dados, 'projeto'), conversas: [], tasks: [{ id: 't', conversa: null, criadaEm: 0, fimEm: null, eventos: [{ em: '2026-11-26T00:00:00Z', tipo: 'worker-iniciado', workerApp: 'T-0000f001' }] }] })
  })
  return { servico, log }
}

describe('serviço de uso: o retrato leva os formatos ao rodapé', () => {
  it('transcrição com usage renomeado: o retrato avisa, com o arquivo, e o log diz uma vez', async () => {
    const transcricao = join(pasta(), `${SESSAO}.jsonl`)
    gravarLinhas(transcricao, [semUso(linhaDoAssistente({ id: 'm1', uso: { output: 5 } })), semUso(linhaDoAssistente({ id: 'm2', uso: { output: 7 } }))])
    const { servico, log } = servicoCom(transcricao)
    expect(servico.retrato().formatos).toEqual([])
    servico.mudou()
    servico.passo(true)
    await servico.esperar()
    expect(servico.mudou()).toBe(true)
    expect(servico.retrato().formatos).toEqual([{ formato: 'transcricao-claude', campos: ['message.usage'], vezes: 2, origem: transcricao, vistoEm: expect.any(Number) }])
    expect(log.filter((l) => l.includes('formato não reconhecido'))).toHaveLength(1)
    expect(log.find((l) => l.includes('formato não reconhecido'))).toContain('sem message.usage: o consumo do Claude pode aparecer menor ou zerado')
  })

  it('statusline: sem rate_limits é normal; com as janelas renomeadas, avisa pelo terminal', () => {
    const { servico } = servicoCom(null)
    servico.retrato()
    servico.lerStatusline('', { session_id: SESSAO, rate_limits: undefined, context_window: CONTEXTO }, 'T-1')
    servico.lerStatusline('', { session_id: SESSAO, rate_limits: { five_hour: { used_percentage: 12, resets_at: 1795548000 } }, context_window: CONTEXTO }, 'T-1')
    expect(servico.retrato().formatos).toEqual([])
    servico.mudou()
    servico.lerStatusline('', { session_id: SESSAO, rate_limits: { cinco_horas: { used_percentage: 12, resets_at: 1795548000 } }, context_window: CONTEXTO }, 'T-2')
    expect(servico.mudou()).toBe(true)
    expect(servico.retrato().formatos?.map((f) => [f.formato, f.campos, f.origem])).toEqual([['statusline', ['rate_limits.five_hour'], 'T-2']])
  })

  it('statusline: percentual nulo (começo da sessão) é normal; o context_window sumido ou renomeado avisa', () => {
    const { servico } = servicoCom(null)
    servico.retrato()
    servico.lerStatusline('', { session_id: SESSAO, context_window: { used_percentage: null, context_window_size: 200000 } }, 'T-1')
    expect(servico.retrato().formatos).toEqual([])
    servico.lerStatusline('', { session_id: SESSAO }, 'T-2')
    servico.lerStatusline('', { session_id: SESSAO, context_window: { usado: 37, context_window_size: 200000 } }, 'T-3')
    const avisos = servico.retrato().formatos ?? []
    expect(avisos.map((f) => [f.formato, f.campos, f.origem])).toEqual([['statusline-contexto', ['context_window', 'context_window.used_percentage'], 'T-3']])
    expect(textoDoAviso(avisos[0])).toContain('o Fluxo e o painel ficam sem o contexto usado por sessão')
  })

  it('aviso anotado fora do serviço (subagentes) também refaz o retrato', () => {
    const { servico } = servicoCom(null)
    servico.retrato()
    servico.mudou()
    expect(servico.mudou()).toBe(false)
    anotarFormato('meta-subagente', ['agentType'], 'x.meta.json')
    expect(servico.mudou()).toBe(true)
    expect(servico.retrato().formatos?.map((f) => f.formato)).toEqual(['meta-subagente'])
  })
})

describe('subagentes: meta e journal em formato desconhecido', () => {
  it('meta sem agentType e journal sem agentId são anotados; os bons, não', () => {
    const subagentes = join(pasta(), 'subagents')
    mkdirSync(join(subagentes, 'workflows', 'wf_r1'), { recursive: true })
    writeFileSync(join(subagentes, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'Explore', description: 'x', finished: true }))
    writeFileSync(join(subagentes, 'workflows', 'wf_r1', 'agent-b2.meta.json'), JSON.stringify({ agentType: 'workflow-subagent', description: 'y' }))
    writeFileSync(join(subagentes, 'workflows', 'wf_r1', 'journal.jsonl'), `${JSON.stringify({ type: 'result', agentId: 'b2' })}\n`)
    expect(lerTodosOsMetas(subagentes).map((s) => [s.agentId, s.terminou])).toEqual([['a1', true], ['b2', true]])
    expect(formatosNaoReconhecidos()).toEqual([])

    writeFileSync(join(subagentes, 'agent-a1.meta.json'), JSON.stringify({ type: 'Explore', description: 'x', finished: true }))
    writeFileSync(join(subagentes, 'workflows', 'wf_r1', 'journal.jsonl'), `${JSON.stringify({ type: 'result', agent: 'b2' })}\n`)
    expect(lerMeta(subagentes, 'a1')?.terminou).toBe(true)
    expect(lerMeta(subagentes, 'b2')?.terminou).toBe(false)
    expect(formatosNaoReconhecidos().map((f) => [f.formato, f.campos])).toEqual([
      ['meta-subagente', ['agentType']],
      ['journal-workflow', ['agentId']]
    ])
  })
})
