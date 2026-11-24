import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type ExecutarComando,
  type JobDoDaemon,
  continuacaoDe,
  criarDaemon,
  ehSegundoPlanoDoTerminal,
  emSegundoPlano,
  idAtualPelasTranscricoes,
  lerAgentes,
  lerJobDe,
  mesmaPasta
} from './segundoPlano'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const temporaria = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-segundo-plano-'))
  pastas.push(p)
  return p
}

const ANTIGO = '5697a8a8-c6b8-4821-b5d9-ff76f83e1051'
const NOVO = 'cf6b36db-57de-4754-9d05-ab2fceec88d9'
const SPARE = 'ea9f9745-0000-4000-8000-000000000000'

/** Transcrição como a da C-b09190: a marca do handoff e, depois dela, as linhas que o processo ainda gravou. */
function transcricao(pasta: string, sid: string, continuouEm?: string, antes = 3): void {
  const linhas: unknown[] = Array.from({ length: antes }, (_, i) => ({ type: 'user', message: { role: 'user', content: `pedido ${i}` } }))
  if (continuouEm) linhas.push({ type: 'continued-in', timestamp: '2026-11-24T14:54:56.820Z', sessionId: sid, continuedInSessionId: continuouEm })
  linhas.push({ type: 'last-prompt', lastPrompt: 'respondi' }, { type: 'summary', modelUsage: {} })
  writeFileSync(join(pasta, `${sid}.jsonl`), `${linhas.map((l) => JSON.stringify(l)).join('\n')}\n`)
}

const job = (mudanca: Partial<JobDoDaemon> = {}): JobDoDaemon => ({ template: 'bg', sessionId: NOVO, resumeSessionId: NOVO, cwd: 'C:\\Projetos\\orq\\.claude\\worktrees\\conversa-C-b09190', interactiveLineage: true, ...mudanca })

describe('segundo plano do Claude Code', () => {
  it('lê o state.json do job pelo id curto; ausente, ilegível ou id estranho dá nulo', () => {
    const casa = temporaria()
    mkdirSync(join(casa, 'jobs', 'cf6b36db'), { recursive: true })
    writeFileSync(
      join(casa, 'jobs', 'cf6b36db', 'state.json'),
      JSON.stringify({ state: 'done', template: 'bg', sessionId: NOVO, resumeSessionId: NOVO, cwd: 'C:\\x', interactiveLineage: true, respawnFlags: ['--settings', 'ganchos.json'] })
    )
    expect(lerJobDe(casa, NOVO)).toEqual({ template: 'bg', sessionId: NOVO, resumeSessionId: NOVO, cwd: 'C:\\x', interactiveLineage: true })
    expect(lerJobDe(casa, SPARE)).toBeNull()
    expect(lerJobDe(casa, '../../etc')).toBeNull()
    mkdirSync(join(casa, 'jobs', 'ea9f9745'), { recursive: true })
    writeFileSync(join(casa, 'jobs', 'ea9f9745', 'state.json'), '{ quebrado')
    expect(lerJobDe(casa, SPARE)).toBeNull()
  })

  it('acha a marca continued-in no fim da transcrição antiga, mesmo com linhas depois dela; só a da própria sessão', () => {
    const pasta = temporaria()
    transcricao(pasta, ANTIGO, NOVO, 5_000)
    expect(continuacaoDe(pasta, ANTIGO)).toBe(NOVO)
    // Sem a marca (o /clear não grava), ou transcrição que não existe: nulo.
    transcricao(pasta, SPARE)
    expect(continuacaoDe(pasta, SPARE)).toBeNull()
    expect(continuacaoDe(pasta, '11111111-2222-4333-8444-555555555555')).toBeNull()
    // Marca de outra sessão copiada para dentro do arquivo não conta.
    writeFileSync(join(pasta, `${SPARE}.jsonl`), `${JSON.stringify({ type: 'continued-in', sessionId: ANTIGO, continuedInSessionId: NOVO })}\n`)
    expect(continuacaoDe(pasta, SPARE)).toBeNull()
  })

  it('segue as marcas em cadeia até o id atual, sem laço', () => {
    const pasta = temporaria()
    transcricao(pasta, ANTIGO, NOVO)
    transcricao(pasta, NOVO, SPARE)
    transcricao(pasta, SPARE)
    expect(idAtualPelasTranscricoes(pasta, ANTIGO)).toBe(SPARE)
    expect(idAtualPelasTranscricoes(pasta, SPARE)).toBe(SPARE)
    transcricao(pasta, SPARE, ANTIGO)
    expect([ANTIGO, NOVO, SPARE]).toContain(idAtualPelasTranscricoes(pasta, ANTIGO))
  })

  it('/bg deste terminal: job "bg" com o id novo, na pasta do terminal e ligado à sessão anterior', () => {
    const pasta = 'C:\\Projetos\\orq\\.claude\\worktrees\\conversa-C-b09190'
    expect(ehSegundoPlanoDoTerminal(job(), NOVO, pasta, NOVO)).toBe(true)
    expect(ehSegundoPlanoDoTerminal(job(), NOVO, `${pasta.toUpperCase()}\\`, null)).toBe(true)
    // Spare do daemon: não tem job. /clear também não.
    expect(ehSegundoPlanoDoTerminal(null, SPARE, pasta, null)).toBe(false)
    // Job de outra pasta (segundo plano de outro projeto), de outro tipo, ou de outro id.
    expect(ehSegundoPlanoDoTerminal(job({ cwd: 'C:\\outro' }), NOVO, pasta, NOVO)).toBe(false)
    expect(ehSegundoPlanoDoTerminal(job({ template: 'cron' }), NOVO, pasta, NOVO)).toBe(false)
    expect(ehSegundoPlanoDoTerminal(job({ sessionId: SPARE, resumeSessionId: SPARE }), NOVO, pasta, NOVO)).toBe(false)
    // Sem ligação com a sessão anterior: nem a marca, nem a origem interativa.
    expect(ehSegundoPlanoDoTerminal(job({ interactiveLineage: false }), NOVO, pasta, null)).toBe(false)
    expect(ehSegundoPlanoDoTerminal(job({ interactiveLineage: false }), NOVO, pasta, NOVO)).toBe(true)
    expect(mesmaPasta(null, pasta)).toBe(false)
  })

  it('lê o claude agents --json e acha a sessão que roda em segundo plano (não as interativas nem as terminadas)', () => {
    const saida = `aviso qualquer antes\n${JSON.stringify([
      { id: 'cf6b36db', cwd: 'C:\\x', kind: 'background', startedAt: 1, sessionId: NOVO, name: 'Conversa', state: 'blocked' },
      { pid: 55024, cwd: 'C:\\x', kind: 'interactive', startedAt: 2, sessionId: ANTIGO, name: 'orq', status: 'idle' },
      { id: 'ea9f9745', kind: 'background', sessionId: SPARE, state: 'done' },
      { sem: 'sessionId' }
    ])}`
    const agentes = lerAgentes(saida)
    expect(agentes).toHaveLength(3)
    expect(emSegundoPlano(agentes ?? [], NOVO)).toMatchObject({ id: 'cf6b36db', kind: 'background' })
    expect(emSegundoPlano(agentes ?? [], ANTIGO)).toBeNull()
    expect(emSegundoPlano(agentes ?? [], SPARE)).toBeNull()
    expect(lerAgentes('nada aqui')).toBeNull()
    expect(lerAgentes('{"a":1}')).toBeNull()
  })

  it('o daemon de verdade roda "claude agents --json" e "claude stop <id curto>" pelo executor; id inválido não vai à linha', async () => {
    const chamadas: string[][] = []
    const executar: ExecutarComando = async (comando, argumentos) => {
      chamadas.push([comando, ...argumentos])
      return argumentos[0] === 'agents' ? { codigo: 0, saida: JSON.stringify([{ id: 'cf6b36db', kind: 'background', sessionId: NOVO, state: 'working' }]) } : { codigo: 0, saida: 'stopped' }
    }
    const daemon = criarDaemon({ claude: () => 'C:\\claude.exe', casa: temporaria(), executar })
    expect(await daemon.agentes()).toEqual([{ id: 'cf6b36db', kind: 'background', sessionId: NOVO, state: 'working', cwd: null }])
    expect(await daemon.parar('cf6b36db')).toEqual({ codigo: 0, saida: 'stopped' })
    expect(await daemon.parar('x; rm -rf')).toMatchObject({ codigo: null })
    expect(chamadas).toEqual([
      ['C:\\claude.exe', 'agents', '--json'],
      ['C:\\claude.exe', 'stop', 'cf6b36db']
    ])
    const semClaude = criarDaemon({ claude: () => null, executar })
    expect(await semClaude.agentes()).toBeNull()
    expect((await semClaude.parar('cf6b36db')).codigo).toBeNull()
    const falha = criarDaemon({ claude: () => 'claude', executar: async () => ({ codigo: 1, saida: 'erro' }) })
    expect(await falha.agentes()).toBeNull()
  })
})
