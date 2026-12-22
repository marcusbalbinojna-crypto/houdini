// Aceite do tracker de uso (`npm run aceite -- uso`): roda contra arquivos reais desta máquina, só lendo.
// - SC1 / AT-U04: a soma do app para 5 transcrições reais (uma com subagentes) contra uma contagem independente,
//   escrita aqui sem usar o código do app;
// - AT-U20: nenhum acesso a credencial, rede ou lista de contas (`account list`) nos módulos novos;
// - AT-U10 (parte): `~/.claude/settings.json` igual byte a byte antes e depois.
// Não abre sessão de agente nem chama a rede.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RegistroDeSessao } from '../../src/main/terminais/catalogo'
import { criarServicoDeUso } from '../../src/main/uso/servico'
import { executarPedidos } from '../../src/main/uso/varredura'

const APP = resolve(__dirname, '..', '..')
const SETTINGS = join(homedir(), '.claude', 'settings.json')
const hash = (arquivo: string) => (existsSync(arquivo) ? createHash('sha256').update(readFileSync(arquivo)).digest('hex') : 'ausente')
let hashAntes = ''
const temporarias: string[] = []

beforeAll(() => {
  hashAntes = hash(SETTINGS)
})
afterAll(() => {
  for (const p of temporarias) rmSync(p, { recursive: true, force: true })
})

// ---- contagem independente (regra M3, sem o código do app) ----

type Campos = { input: number; output: number; cacheRead: number; cacheCreate: number }

function contarIndependente(arquivos: string[]): Campos {
  const porChave = new Map<string, Campos>()
  for (const arquivo of arquivos) {
    const texto = readFileSync(arquivo, 'utf8')
    // Só linhas inteiras (a última pode estar sendo gravada).
    const linhas = texto.slice(0, texto.lastIndexOf('\n') + 1).split('\n')
    for (const linha of linhas) {
      if (!linha.trim()) continue
      let j: { type?: string; uuid?: string; requestId?: string; message?: { id?: string; model?: string; usage?: Record<string, number> } }
      try {
        j = JSON.parse(linha)
      } catch {
        continue
      }
      if (j.type !== 'assistant' || !j.message?.model || j.message.model === '<synthetic>') continue
      const chave = j.message.id ? (j.requestId ? `${j.message.id}:${j.requestId}` : j.message.id) : j.uuid ? `u:${j.uuid}` : null
      if (!chave) continue
      const u = j.message.usage ?? {}
      const novo = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheCreate: u.cache_creation_input_tokens ?? 0 }
      const antes = porChave.get(chave)
      porChave.set(chave, antes ? { input: Math.max(antes.input, novo.input), output: Math.max(antes.output, novo.output), cacheRead: Math.max(antes.cacheRead, novo.cacheRead), cacheCreate: Math.max(antes.cacheCreate, novo.cacheCreate) } : novo)
    }
  }
  const total = { input: 0, output: 0, cacheRead: 0, cacheCreate: 0 }
  for (const c of porChave.values()) for (const k of Object.keys(total) as (keyof Campos)[]) total[k] += c[k]
  return total
}

function subagentesDe(principal: string): string[] {
  const raiz = join(principal.replace(/\.jsonl$/, ''), 'subagents')
  const achados: string[] = []
  const varrer = (pasta: string, nivel: number) => {
    if (!existsSync(pasta)) return
    for (const d of readdirSync(pasta, { withFileTypes: true })) {
      if (d.isFile() && /^agent-.*\.jsonl$/.test(d.name)) achados.push(join(pasta, d.name))
      else if (d.isDirectory() && nivel < 2) varrer(join(pasta, d.name), nivel + 1)
    }
  }
  varrer(raiz, 0)
  return achados
}

/** 5 transcrições reais das pastas do projeto do app: a maior com subagentes e as 4 maiores, até 30 MB cada. */
function escolherTranscricoes(): string[] {
  const raiz = join(homedir(), '.claude', 'projects')
  // Rodando de uma worktree (`<repo>/.claude/worktrees/x`), vale o prefixo do repositório: pega ele e as worktrees.
  const repo = resolve(APP, '..').replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, '')
  const nome = repo.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()
  const candidatas: { caminho: string; tamanho: number; subagentes: number }[] = []
  for (const pasta of readdirSync(raiz)) {
    if (!pasta.toLowerCase().startsWith(nome)) continue
    for (const f of readdirSync(join(raiz, pasta))) {
      if (!/^[0-9a-f-]{36}\.jsonl$/.test(f)) continue
      const caminho = join(raiz, pasta, f)
      const tamanho = statSync(caminho).size
      if (tamanho > 30 * 1024 * 1024) continue
      candidatas.push({ caminho, tamanho, subagentes: subagentesDe(caminho).length })
    }
  }
  candidatas.sort((a, b) => b.tamanho - a.tamanho)
  const comSubagentes = candidatas.find((c) => c.subagentes > 0)
  const escolhidas = [...(comSubagentes ? [comSubagentes] : []), ...candidatas.filter((c) => c !== comSubagentes)].slice(0, 5)
  return escolhidas.map((c) => c.caminho)
}

describe('aceite do tracker de uso', () => {
  it('SC1: a soma do app bate com a contagem independente em 5 transcrições reais, uma com subagentes', async () => {
    const transcricoes = escolherTranscricoes()
    expect(transcricoes).toHaveLength(5)
    expect(transcricoes.some((t) => subagentesDe(t).length > 0)).toBe(true)
    for (const transcricao of transcricoes) {
      const sessao = basename(transcricao, '.jsonl')
      const dados = mkdtempSync(join(tmpdir(), 'orq-aceite-uso-'))
      temporarias.push(dados)
      const registro: RegistroDeSessao = {
        id: 'T-ace17e01',
        agente: 'claude',
        papel: 'worker',
        projetoId: 'p1',
        projeto: 'p',
        pasta: resolve(APP, '..'),
        claudeSessionId: sessao,
        sessoesAnteriores: [],
        transcricao,
        titulo: '',
        task: 'aceite',
        conversa: null,
        orquestrador: null,
        worktree: null,
        estado: 'done',
        ultimaMensagem: '',
        criadaEm: '2026-11-24T00:00:00.000Z',
        atualizadaEm: '2026-11-24T00:00:00.000Z',
        encerradaEm: null,
        codigoSaida: null
      }
      // Só esta sessão ligada: o projeto de mentira não aponta para pasta de transcrições nenhuma.
      const servico = criarServicoDeUso({
        arquivo: join(dados, 'uso.json'),
        projetos: () => [{ id: 'p1', nome: 'p', caminho: join(dados, 'projeto-falso') }],
        catalogo: () => [registro],
        ler: async (p) => executarPedidos(p),
        casaDoCodex: join(dados, 'sem-codex'),
        lerRegistro: () => ({ id: 'p1', caminho: join(dados, 'projeto-falso'), conversas: [], tasks: [{ id: 'aceite', conversa: null, criadaEm: 0, fimEm: null, eventos: [{ em: '2026-11-24T00:00:00Z', tipo: 'worker-iniciado', workerApp: 'T-ace17e01' }] }] })
      })
      servico.passo(true)
      await servico.esperar()
      const w = servico.retrato().tasks['p1/aceite'].porWorker['T-ace17e01']
      const app = { input: w.tokens.entrada, output: w.tokens.saida, cacheRead: w.tokens.cacheLido, cacheCreate: w.tokens.cacheGravado5m + w.tokens.cacheGravado1h }
      const independente = contarIndependente([transcricao, ...subagentesDe(transcricao)])
      console.log(`[aceite uso] ${basename(transcricao)} (${subagentesDe(transcricao).length} subagentes): app ${JSON.stringify(app)} · independente ${JSON.stringify(independente)}`)
      expect(app).toEqual(independente)
    }
  }, 300_000)

  it('AT-U20: nenhum acesso a credencial, rede ou "account list" nos módulos novos', () => {
    const arquivos = [
      ...readdirSync(join(APP, 'src', 'main', 'uso'))
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
        .map((f) => join(APP, 'src', 'main', 'uso', f)),
      join(APP, 'scripts', 'statusline.cjs'),
      join(APP, 'src', 'shared', 'uso.ts'),
      join(APP, 'src', 'shared', 'precos.ts')
    ]
    const proibidos = [/credentials/i, /auth\.json/i, /\bfetch\(/, /require\(['"](node:)?https?['"]\)/, /from ['"](node:)?https?['"]/, /account list/i, /api\.anthropic\.com/i, /chatgpt\.com/i]
    const achados: string[] = []
    for (const arquivo of arquivos) {
      const texto = readFileSync(arquivo, 'utf8')
      for (const p of proibidos) if (p.test(texto)) achados.push(`${basename(arquivo)}: ${p}`)
      // net.createConnection só no script da statusline, e só para o canal do app (ORQ_APP_CANAL).
      if (/net\.(connect|createConnection)\(/.test(texto) && !/createConnection\(canal,/.test(texto)) achados.push(`${basename(arquivo)}: conexão fora do canal`)
    }
    console.log(`[aceite uso] AT-U20: ${arquivos.length} arquivos conferidos, ${achados.length} ocorrência(s)`)
    expect(achados).toEqual([])
  })

  it('AT-U10 (parte): ~/.claude/settings.json igual byte a byte', () => {
    console.log(`[aceite uso] settings.json sha256 ${hashAntes}`)
    expect(hash(SETTINGS)).toBe(hashAntes)
  })
})
