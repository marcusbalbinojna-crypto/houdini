// O aceite dos formatos (U4) contra a fixture sintética: passa com o formato certo e, com um campo renomeado, falha
// dizendo qual formato e qual campo sumiu. O último teste roda o próprio `npm run aceite -- formatos` apontado para a
// fixture, como o Marcus faria com uma cópia renomeada.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AGENTES_DO_DAEMON, escreverFormatos } from './__fixtures__/formatos'
import { conferirFormatos, mensagemDoProblema } from './conferirFormatos'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const pasta = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-formatos-'))
  pastas.push(p)
  return p
}

const conferir = (mexer: Parameters<typeof escreverFormatos>[1] = {}, agentes: string | null = AGENTES_DO_DAEMON) =>
  conferirFormatos({ ...escreverFormatos(pasta(), mexer), agentes: () => agentes })

describe('conferência dos formatos internos (U4)', () => {
  it('a fixture no formato atual passa e cada formato foi lido', () => {
    const { problemas, conferidos } = conferir()
    expect(problemas.map(mensagemDoProblema)).toEqual([])
    for (const c of conferidos) {
      expect(c.pulado, c.formato).toBeNull()
      expect(c.itens, c.formato).toBeGreaterThan(0)
    }
  })

  it('campo renomeado na transcrição do Claude: diz o formato e o campo', () => {
    const { problemas } = conferir({ transcricao: (t) => t.replace('"usage"', '"uso"') })
    expect(problemas.map(mensagemDoProblema)).toEqual([
      'formato "transcrição do Claude Code (<sessão>.jsonl, linha "assistant")": campo "message.usage" sumiu em 1 de 1 item(ns) (ex.: ' +
        problemas[0].exemplo +
        '). Efeito no app: o consumo do Claude pode aparecer menor ou zerado'
    ])
    expect(problemas[0].exemplo).toMatch(/11111111-2222-4333-8444-555555555555\.jsonl$/)
  })

  it('campo renomeado dentro do uso e no Codex: cada um com o próprio nome', () => {
    const claude = conferir({ transcricao: (t) => t.replace('"output_tokens"', '"out_tokens"') })
    expect(claude.problemas.map((p) => [p.formato, p.campo])).toEqual([['transcricao-claude', 'message.usage.output_tokens']])
    const codex = conferir({ rollout: (t) => t.replaceAll('"total_token_usage"', '"total_usage"') })
    expect(codex.problemas.map((p) => [p.formato, p.campo])).toEqual([['token-count-codex', 'payload.info.total_token_usage']])
    expect(mensagemDoProblema(codex.problemas[0])).toContain('formato "sessão do Codex (rollout-*.jsonl, evento token_count)": campo "payload.info.total_token_usage" sumiu')
    const cota = conferir({ rollout: (t) => t.replaceAll('"used_percent"', '"percent_used"') })
    expect(cota.problemas.map((p) => p.campo).sort()).toEqual(['payload.rate_limits.primary.used_percent', 'payload.rate_limits.secondary.used_percent'])
  })

  it('tipo renomeado: nenhum item do tipo esperado, em vez de passar sem ler nada', () => {
    const { problemas } = conferir({ transcricao: (t) => t.replace('"type":"assistant"', '"type":"model_response"') })
    expect(problemas.map((p) => [p.formato, p.tipo, p.campo])).toEqual([['transcricao-claude', 'ausente', 'type "assistant"']])
    expect(mensagemDoProblema(problemas[0])).toContain('nenhum item com type "assistant" em 1 arquivo(s) lido(s)')
    const codex = conferir({ rollout: (t) => t.replaceAll('"token_count"', '"tokens"') })
    expect(codex.problemas.map((p) => [p.formato, p.campo])).toEqual([['token-count-codex', 'payload.type "token_count"']])
  })

  it('subagente, journal, job e lista do daemon', () => {
    expect(conferir({ meta: (t) => t.replace('"agentType"', '"type"') }).problemas.map((p) => [p.formato, p.campo])).toEqual([['meta-subagente', 'agentType']])
    expect(conferir({ journal: (t) => t.replaceAll('"agentId"', '"agent"') }).problemas.map((p) => [p.formato, p.campo])).toEqual([['journal-workflow', 'agentId']])
    expect(conferir({ job: (t) => t.replace('"template"', '"kind"') }).problemas.map((p) => [p.formato, p.campo])).toEqual([['job-daemon', 'template']])
    expect(conferir({}, AGENTES_DO_DAEMON.replaceAll('"sessionId"', '"session"')).problemas.map((p) => [p.formato, p.campo, p.vezes])).toEqual([['agents-daemon', 'sessionId', 2]])
    expect(conferir({}, 'Error: unknown command').problemas.map((p) => [p.formato, p.campo])).toEqual([['agents-daemon', '(lista)']])
    // Sem rodar o comando: fica de fora, com o motivo, e não falha.
    expect(conferir({}, null).conferidos.find((c) => c.formato === 'agents-daemon')?.pulado).toBe('o claude agents --json não rodou')
  })

  it('sem Codex na máquina: os formatos do Codex ficam de fora com o motivo; sem transcrição do Claude, falha', () => {
    const raiz = pasta()
    const { casaDoClaude } = escreverFormatos(raiz)
    const r = conferirFormatos({ casaDoClaude, casaDoCodex: join(raiz, 'nao-existe') })
    expect(r.problemas).toEqual([])
    expect(r.conferidos.filter((c) => c.pulado === 'sem ~/.codex/sessions nesta máquina').map((c) => c.formato).sort()).toEqual([
      'rate-limits-codex',
      'session-meta-codex',
      'token-count-codex',
      'turn-context-codex'
    ])
    const vazia = conferirFormatos({ casaDoClaude: join(raiz, 'nada'), casaDoCodex: join(raiz, 'nada') })
    expect(vazia.problemas.map((p) => [p.formato, p.campo])).toEqual([['transcricao-claude', '<sessão>.jsonl']])
  })

  it('o npm run aceite -- formatos falha contra a fixture com o campo renomeado, com a mensagem certa', () => {
    const app = resolve(__dirname, '..', '..', '..')
    const { casaDoClaude, casaDoCodex } = escreverFormatos(pasta(), { transcricao: (t) => t.replace('"usage"', '"uso"') })
    const env: NodeJS.ProcessEnv = { ...process.env, ORQ_ACEITE_CASA_CLAUDE: casaDoClaude, ORQ_ACEITE_CASA_CODEX: casaDoCodex, ORQ_ACEITE_SEM_AGENTES: '1' }
    // O vitest de fora não pode vazar para o de dentro (pool, modo de teste).
    for (const chave of Object.keys(env)) if (/^(VITEST|TEST$|NODE_ENV$)/.test(chave)) delete env[chave]
    const r = spawnSync('npm run aceite -- formatos', { cwd: app, env, encoding: 'utf8', shell: true, timeout: 120_000, windowsHide: true })
    const saida = `${r.stdout}\n${r.stderr}`
    expect(r.status, saida).not.toBe(0)
    expect(saida).toContain('[aceite formatos] FALHOU: formato "transcrição do Claude Code (<sessão>.jsonl, linha "assistant")": campo "message.usage" sumiu em 1 de 1 item(ns)')
  }, 150_000)
})
