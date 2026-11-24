import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { gravarLinhas, linhaDoAssistente, linhaDoUsuario, rollout } from './__fixtures__/gerar'
import { arquivosDaSessao, citacao, metaDoRollout, nomeDaPasta, pastasDoProjeto, rolloutMaisRecente, transcricoesDasPastas } from './arquivos'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const pasta = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-uso-arquivos-'))
  pastas.push(p)
  return p
}
const SESSAO = '6d6ad5e0-1111-4222-8333-444455556666'

describe('arquivos do Claude Code', () => {
  it('subagentes da sessão: subagents/ e subagents/workflows/wf_x/ (M2, AT-U04)', () => {
    const raiz = pasta()
    const principal = join(raiz, `${SESSAO}.jsonl`)
    gravarLinhas(principal, [linhaDoAssistente({})])
    gravarLinhas(join(raiz, SESSAO, 'subagents', 'agent-a1.jsonl'), [linhaDoAssistente({ sidechain: true })])
    writeFileSync(join(raiz, SESSAO, 'subagents', 'agent-a1.meta.json'), '{}')
    gravarLinhas(join(raiz, SESSAO, 'subagents', 'workflows', 'wf_x', 'agent-b2.jsonl'), [linhaDoAssistente({ sidechain: true })])
    writeFileSync(join(raiz, SESSAO, 'subagents', 'workflows', 'wf_x', 'journal.jsonl'), '')
    expect(arquivosDaSessao(principal, SESSAO).map((a) => a.slice(raiz.length + 1).replace(/\\/g, '/'))).toEqual([
      `${SESSAO}/subagents/agent-a1.jsonl`,
      `${SESSAO}/subagents/workflows/wf_x/agent-b2.jsonl`
    ])
    expect(arquivosDaSessao(principal, 'nao-e-uuid')).toEqual([])
  })

  it('pastas do projeto e das worktrees dentro dele, sem diferença de maiúsculas', () => {
    const casa = pasta()
    const projeto = 'C:\\Users\\M\\Projetos\\orq'
    const nome = nomeDaPasta(projeto)
    for (const p of [nome, nome.replace(/^C/, 'c').concat('--claude-worktrees-x'), `${nome}-outro`.replace('orq-outro', 'orqx'), 'C--Users-M']) mkdirSync(join(casa, '.claude', 'projects', p), { recursive: true })
    const achadas = pastasDoProjeto(projeto, casa).map((p) => p.split(/[\\/]/).pop())
    expect(achadas.sort()).toEqual([nome, 'c--Users-M-Projetos-orq--claude-worktrees-x'].sort())
    gravarLinhas(join(casa, '.claude', 'projects', nome, `${SESSAO}.jsonl`), [linhaDoUsuario('oi')])
    writeFileSync(join(casa, '.claude', 'projects', nome, 'outra.jsonl'), '')
    expect(transcricoesDasPastas(pastasDoProjeto(projeto, casa)).map((t) => t.sessao)).toEqual([SESSAO])
  })

  it('citação do primeiro pedido: pasta da task, etiqueta e conversa (pistas 4 e 5)', () => {
    const arquivo = join(pasta(), `${SESSAO}.jsonl`)
    gravarLinhas(arquivo, [
      JSON.stringify({ type: 'user', isMeta: true, timestamp: '2026-11-24T10:00:00.000Z', message: { content: 'Caveat: …' } }),
      JSON.stringify({ type: 'user', timestamp: '2026-11-24T10:00:01.000Z', message: { content: '<command-name>/clear</command-name>' } }),
      linhaDoUsuario('Você é um worker. Leia C:\\Users\\M\\orq\\.claude\\orq\\tasks\\importar-notas\\brief-a.md [orq:outra] da conversa C-ab12cd.')
    ])
    expect(citacao(arquivo)).toEqual({ criadaEm: Date.parse('2026-11-24T10:00:00.000Z'), tasks: ['importar-notas', 'outra'], conversas: ['C-ab12cd'], achou: true })
  })

  it('linhas grandes antes do primeiro pedido (como as api-request-shape de ~100 KiB) não escondem a citação (R5)', () => {
    const arquivo = join(pasta(), `${SESSAO}.jsonl`)
    gravarLinhas(arquivo, [
      JSON.stringify({ type: 'api-request-shape', timestamp: '2026-11-24T10:00:00.000Z', corpo: 'x'.repeat(100 * 1024) }),
      JSON.stringify({ type: 'attachment', corpo: 'y'.repeat(160 * 1024) }),
      linhaDoUsuario('Você é um worker. [orq:importar-notas]', '2026-11-24T10:00:02.000Z')
    ])
    expect(citacao(arquivo)).toEqual({ criadaEm: Date.parse('2026-11-24T10:00:00.000Z'), tasks: ['importar-notas'], conversas: [], achou: true })
  })

  it('primeiro pedido maior que 64 KiB: a citação no fim dele é achada (R5)', () => {
    const arquivo = join(pasta(), `${SESSAO}.jsonl`)
    gravarLinhas(arquivo, [linhaDoUsuario(`${'texto colado '.repeat(20_000)}\nda conversa C-ab12cd [orq:importar-notas]`, '2026-11-24T10:00:00.000Z')])
    expect(citacao(arquivo)).toMatchObject({ tasks: ['importar-notas'], conversas: ['C-ab12cd'], achou: true })
  })

  it('transcrição recém-aberta, sem pedido ainda: achou = falso', () => {
    const arquivo = join(pasta(), `${SESSAO}.jsonl`)
    gravarLinhas(arquivo, [JSON.stringify({ type: 'system', timestamp: '2026-11-24T10:00:00.000Z' })])
    expect(citacao(arquivo)?.achou).toBe(false)
  })
})

describe('arquivos do Codex (A-U8, passo 0)', () => {
  it('codex exec: o pedido vem no user_message', () => {
    const arquivo = join(pasta(), 'rollout-a.jsonl')
    gravarLinhas(arquivo, rollout({ id: 'r-1', cwd: 'C:\\w', ts: '2026-11-24T10:00:00.000Z', pedido: 'Você é um worker da task t (Eco). Leia…' }))
    expect(metaDoRollout(arquivo)).toEqual({ id: 'r-1', cwd: 'C:\\w', criadaEm: Date.parse('2026-11-24T10:00:00.000Z'), pedido: 'Você é um worker da task t (Eco). Leia…' })
  })

  it('codex interativo: o pedido vem como response_item do usuário, depois do <environment_context>', () => {
    const arquivo = join(pasta(), 'rollout-b.jsonl')
    gravarLinhas(arquivo, rollout({ id: 'r-2', cwd: 'C:\\w', ts: '2026-11-24T10:00:00.000Z', pedido: 'Você é um worker da task t (Eco).', formaInterativa: true }))
    expect(metaDoRollout(arquivo)?.pedido).toBe('Você é um worker da task t (Eco).')
  })

  it('pedido que cruza o fim do primeiro 1 MiB (depois de um AGENTS.md grande) é lido inteiro (R5)', () => {
    const arquivo = join(pasta(), 'rollout-d.jsonl')
    const pedido = `Você é um worker da task t (Eco). ${'contexto '.repeat(30_000)}`
    const linhas = rollout({ id: 'r-4', cwd: 'C:\\w', ts: '2026-11-24T10:00:00.000Z', pedido, formaInterativa: true })
    // ~900 KiB de AGENTS.md: o pedido começa antes de 1 MiB e termina depois.
    const agents = JSON.stringify({ timestamp: '2026-11-24T10:00:00.000Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `# AGENTS.md instructions\n${'regra '.repeat(150_000)}` }] } })
    linhas.splice(2, 0, agents)
    gravarLinhas(arquivo, linhas)
    expect(metaDoRollout(arquivo)).toMatchObject({ id: 'r-4', pedido: pedido.trim().slice(0, 600) })
  })

  it('sem session_meta na primeira linha: nulo', () => {
    const arquivo = join(pasta(), 'rollout-c.jsonl')
    gravarLinhas(arquivo, [JSON.stringify({ type: 'event_msg', payload: {} })])
    expect(metaDoRollout(arquivo)).toBeNull()
  })

  it('o mais recente de todos (primeira leitura da cota)', () => {
    const casa = pasta()
    gravarLinhas(join(casa, 'sessions', '2026', '11', '19', 'rollout-x.jsonl'), ['{}'])
    gravarLinhas(join(casa, 'sessions', '2026', '11', '20', 'rollout-y.jsonl'), ['{}'])
    gravarLinhas(join(casa, 'sessions', '2026', '10', '31', 'rollout-z.jsonl'), ['{}'])
    expect(rolloutMaisRecente(casa)?.endsWith('rollout-y.jsonl')).toBe(true)
    expect(rolloutMaisRecente(join(casa, 'nada'))).toBeNull()
  })
})
