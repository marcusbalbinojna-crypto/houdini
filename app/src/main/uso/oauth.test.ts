// Leitor da semana do Fable (D-003): sem rede real (o `fetch` é trocado) e com `.credentials.json` num diretório temporário.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { LeituraDoFable } from '@shared/uso'
import { type Buscar, FABLE_A_CADA_MS, FABLE_PRIMEIRA_MS, URL_DO_USO, criarLeitorDoFable, esperaDoLimite, lerCredencial } from './oauth'
import { criarServicoDeUso } from './servico'

const TOKEN = 'sk-ant-oat01-SEGREDO-DE-TESTE-0123456789'
const ZERA = '2026-11-28T03:00:00Z'
const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function temporaria(): string {
  const p = mkdtempSync(join(tmpdir(), 'orq-fable-'))
  pastas.push(p)
  return p
}

function credencial(pasta: string, conteudo: unknown = { claudeAiOauth: { accessToken: TOKEN, refreshToken: 'r', expiresAt: Date.parse('2026-11-25T00:00:00Z') } }) {
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, '.credentials.json'), typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo), 'utf8')
}

type Chamada = { url: string; headers: Record<string, string> }
type Resposta = { status: number; corpo?: unknown; cabecalhos?: Record<string, string> }

function falso(respostas: (Resposta | Error)[]) {
  const chamadas: Chamada[] = []
  const buscar: Buscar = async (url, init) => {
    chamadas.push({ url, headers: init.headers })
    const r = respostas.shift() ?? { status: 500 }
    if (r instanceof Error) throw r
    return {
      status: r.status,
      headers: { get: (nome: string) => r.cabecalhos?.[nome.toLowerCase()] ?? null },
      json: async () => r.corpo
    }
  }
  return { buscar, chamadas }
}

const COM_FABLE = { limits: [{ kind: 'weekly_scoped', percent: 37, resets_at: ZERA, scope: { model: { display_name: 'Fable' } } }] }

function montar(respostas: (Resposta | Error)[], o: { pasta?: string; anterior?: LeituraDoFable | null } = {}) {
  const pasta = o.pasta ?? join(temporaria(), '.claude')
  let tempo = Date.parse('2026-11-24T15:00:00.000Z')
  const f = falso(respostas)
  const leituras: LeituraDoFable[] = []
  const leitor = criarLeitorDoFable({ pasta, conta: 'claude:~/.claude', buscar: f.buscar, agora: () => tempo, anterior: o.anterior ?? null, aoLer: (l) => leituras.push(l) })
  const avancar = async (ms: number) => {
    tempo += ms
    leitor.passo()
    await leitor.esperar()
  }
  return { pasta, leitor, leituras, chamadas: f.chamadas, avancar, tempo: () => tempo }
}

describe('credencial e Retry-After', () => {
  it('lê o token de claudeAiOauth; ausente, quebrado, sem token ou vencido dá o motivo sem token', () => {
    const p = temporaria()
    const agora = Date.parse('2026-11-24T15:00:00Z')
    expect(lerCredencial(p, agora)).toEqual({ motivo: 'sem-login' })
    credencial(p, '{quebrado')
    expect(lerCredencial(p, agora)).toEqual({ motivo: 'sem-login' })
    credencial(p, { claudeAiOauth: { refreshToken: 'r' } })
    expect(lerCredencial(p, agora)).toEqual({ motivo: 'sem-login' })
    credencial(p, { claudeAiOauth: { accessToken: TOKEN, expiresAt: agora - 1 } })
    expect(lerCredencial(p, agora)).toEqual({ motivo: 'token-vencido' })
    credencial(p)
    expect(lerCredencial(p, agora)).toEqual({ token: TOKEN })
  })

  it('Retry-After em segundos ou data HTTP', () => {
    const agora = Date.parse('2026-11-24T15:00:00Z')
    expect(esperaDoLimite('120', agora)).toBe(120_000)
    expect(esperaDoLimite('Tue, 24 Nov 2026 16:00:00 GMT', agora)).toBe(3_600_000)
    expect(esperaDoLimite(null, agora)).toBeNull()
    expect(esperaDoLimite('lixo', agora)).toBeNull()
  })
})

describe('leitor do Fable (D-003)', () => {
  it('sem .credentials.json: não chama e fica "sem login"', async () => {
    const m = montar([])
    await m.avancar(FABLE_PRIMEIRA_MS)
    expect(m.chamadas).toHaveLength(0)
    expect(m.leituras.at(-1)).toMatchObject({ motivo: 'sem-login', semana: null })
  })

  it('espera alguns segundos antes da primeira consulta; 200 grava a semana; depois só a cada 15 min', async () => {
    const m = montar([{ status: 200, corpo: COM_FABLE }, { status: 200, corpo: COM_FABLE }])
    credencial(m.pasta)
    await m.avancar(FABLE_PRIMEIRA_MS - 1)
    expect(m.chamadas).toHaveLength(0)
    await m.avancar(1)
    expect(m.chamadas).toEqual([{ url: URL_DO_USO, headers: expect.objectContaining({ Authorization: `Bearer ${TOKEN}`, 'anthropic-beta': 'oauth-2025-04-20' }) }])
    expect(m.leituras.at(-1)).toMatchObject({ motivo: null, conta: 'claude:~/.claude', semana: { tipo: 'valor', usadoPct: 37, zeraEm: Date.parse(ZERA) } })
    await m.avancar(FABLE_A_CADA_MS - 1)
    expect(m.chamadas).toHaveLength(1)
    await m.avancar(1)
    expect(m.chamadas).toHaveLength(2)
  })

  it('nunca mais de uma consulta em voo', async () => {
    const pasta = join(temporaria(), '.claude')
    credencial(pasta)
    let soltar: () => void = () => undefined
    let chamadas = 0
    let tempo = Date.parse('2026-11-24T15:00:00.000Z')
    const buscar: Buscar = () => {
      chamadas += 1
      return new Promise((ok) => {
        soltar = () => ok({ status: 200, headers: { get: () => null }, json: async () => COM_FABLE })
      })
    }
    const leitor = criarLeitorDoFable({ pasta, conta: 'claude:~/.claude', buscar, agora: () => tempo, anterior: null, aoLer: () => undefined })
    tempo += FABLE_PRIMEIRA_MS
    leitor.passo()
    tempo += FABLE_A_CADA_MS * 2
    leitor.passo()
    expect(chamadas).toBe(1)
    soltar()
    await leitor.esperar()
  })

  it('429 com Retry-After: não chama de novo antes, nem no ciclo seguinte', async () => {
    const m = montar([{ status: 429, cabecalhos: { 'retry-after': '3600' } }, { status: 200, corpo: COM_FABLE }])
    credencial(m.pasta)
    await m.avancar(FABLE_PRIMEIRA_MS)
    const limite = m.leituras.at(-1)
    expect(limite).toMatchObject({ motivo: 'limite', proximaEm: m.tempo() + 3_600_000 })
    await m.avancar(FABLE_A_CADA_MS)
    await m.avancar(FABLE_A_CADA_MS)
    await m.avancar(FABLE_A_CADA_MS)
    expect(m.chamadas).toHaveLength(1)
    await m.avancar(FABLE_A_CADA_MS)
    expect(m.chamadas).toHaveLength(2)
    expect(m.leituras.at(-1)).toMatchObject({ motivo: null, proximaEm: null })
  })

  it('429 gravado antes de fechar o app: a reabertura também espera', async () => {
    const proximaEm = Date.parse('2026-11-24T16:00:00.000Z')
    const m = montar([{ status: 200, corpo: COM_FABLE }], { anterior: { conta: 'claude:~/.claude', semana: null, tentadaEm: 0, motivo: 'limite', proximaEm } })
    credencial(m.pasta)
    await m.avancar(FABLE_PRIMEIRA_MS)
    expect(m.chamadas).toHaveLength(0)
    await m.avancar(proximaEm - m.tempo())
    expect(m.chamadas).toHaveLength(1)
  })

  it('reaberto com tentativa recente: espera o fim do ciclo dela, sem consulta extra', async () => {
    const tentadaEm = Date.parse('2026-11-24T14:55:00.000Z')
    const semana = { tipo: 'valor' as const, usadoPct: 30, zeraEm: Date.parse(ZERA), lidaEm: tentadaEm }
    const m = montar([{ status: 200, corpo: COM_FABLE }], { anterior: { conta: 'claude:~/.claude', semana, tentadaEm, motivo: null, proximaEm: null } })
    credencial(m.pasta)
    await m.avancar(FABLE_PRIMEIRA_MS)
    expect(m.chamadas).toHaveLength(0)
    await m.avancar(tentadaEm + FABLE_A_CADA_MS - m.tempo() - 1)
    expect(m.chamadas).toHaveLength(0)
    await m.avancar(1)
    expect(m.chamadas).toHaveLength(1)
  })

  it('reaberto depois de "sem login" ou "token vencido": consulta em 5 s, porque o login pode ter mudado', async () => {
    for (const motivo of ['sem-login', 'token-vencido'] as const) {
      const tentadaEm = Date.parse('2026-11-24T14:58:00.000Z')
      const m = montar([{ status: 200, corpo: COM_FABLE }], { anterior: { conta: 'claude:~/.claude', semana: null, tentadaEm, motivo, proximaEm: null } })
      credencial(m.pasta)
      await m.avancar(FABLE_PRIMEIRA_MS - 1)
      expect(m.chamadas).toHaveLength(0)
      await m.avancar(1)
      expect(m.chamadas).toHaveLength(1)
      expect(m.leituras.at(-1)).toMatchObject({ motivo: null, semana: { usadoPct: 37 } })
    }
  })

  it('401: "token vencido" e guarda o último valor; 5xx e erro de rede falham calados até o próximo ciclo', async () => {
    const m = montar([{ status: 200, corpo: COM_FABLE }, { status: 401 }, { status: 503 }, new TypeError('fetch failed')])
    credencial(m.pasta)
    await m.avancar(FABLE_PRIMEIRA_MS)
    await m.avancar(FABLE_A_CADA_MS)
    expect(m.leituras.at(-1)).toMatchObject({ motivo: 'token-vencido', semana: { usadoPct: 37 } })
    await m.avancar(FABLE_A_CADA_MS - 1)
    expect(m.chamadas).toHaveLength(2)
    await m.avancar(1)
    expect(m.leituras.at(-1)).toMatchObject({ motivo: 'falha', semana: { usadoPct: 37 } })
    await m.avancar(FABLE_A_CADA_MS)
    expect(m.leituras.at(-1)).toMatchObject({ motivo: 'falha' })
    expect(m.chamadas).toHaveLength(4)
  })

  it('token vencido pelo expiresAt: não chama', async () => {
    const m = montar([])
    credencial(m.pasta, { claudeAiOauth: { accessToken: TOKEN, expiresAt: Date.parse('2026-11-24T14:00:00Z') } })
    await m.avancar(FABLE_PRIMEIRA_MS)
    expect(m.chamadas).toHaveLength(0)
    expect(m.leituras.at(-1)).toMatchObject({ motivo: 'token-vencido' })
  })
})

describe('recarregar a cota', () => {
  it('consulta na hora, fora do ciclo, e o próximo ciclo conta a partir dela', async () => {
    const m = montar([{ status: 200, corpo: COM_FABLE }, { status: 200, corpo: COM_FABLE }, { status: 200, corpo: COM_FABLE }])
    credencial(m.pasta)
    await m.avancar(FABLE_PRIMEIRA_MS)
    expect(m.chamadas).toHaveLength(1)
    await m.avancar(5 * 60_000)
    expect(await m.leitor.recarregar()).toEqual({ fable: 'consultado' })
    expect(m.chamadas).toHaveLength(2)
    // O ciclo antigo venceria 10 min depois; agora só 15 min depois do recarregar.
    await m.avancar(10 * 60_000)
    expect(m.chamadas).toHaveLength(2)
    await m.avancar(FABLE_A_CADA_MS - 10 * 60_000 - 1)
    expect(m.chamadas).toHaveLength(2)
    await m.avancar(1)
    expect(m.chamadas).toHaveLength(3)
  })

  it('dois recarregar seguidos com consulta em voo fazem uma chamada só e devolvem a mesma', async () => {
    const pasta = join(temporaria(), '.claude')
    credencial(pasta)
    let soltar: () => void = () => undefined
    let chamadas = 0
    const tempo = Date.parse('2026-11-24T15:00:00.000Z')
    const buscar: Buscar = () => {
      chamadas += 1
      return new Promise((ok) => {
        soltar = () => ok({ status: 200, headers: { get: () => null }, json: async () => COM_FABLE })
      })
    }
    const leitor = criarLeitorDoFable({ pasta, conta: 'claude:~/.claude', buscar, agora: () => tempo, anterior: null, aoLer: () => undefined })
    const a = leitor.recarregar()
    const b = leitor.recarregar()
    leitor.passo()
    expect(b).toBe(a)
    expect(chamadas).toBe(1)
    soltar()
    expect(await a).toEqual({ fable: 'consultado' })
    expect(await b).toEqual({ fable: 'consultado' })
  })

  it('durante a espera de um 429 não chama o endpoint e devolve "limite" com o horário', async () => {
    const m = montar([{ status: 429, cabecalhos: { 'retry-after': '3600' } }, { status: 200, corpo: COM_FABLE }])
    credencial(m.pasta)
    await m.avancar(FABLE_PRIMEIRA_MS)
    const ate = m.tempo() + 3_600_000
    await m.avancar(60_000)
    expect(await m.leitor.recarregar()).toEqual({ fable: 'limite', ate })
    expect(m.chamadas).toHaveLength(1)
  })

  it('429 gravado antes de fechar o app também barra o recarregar', async () => {
    const proximaEm = Date.parse('2026-11-24T16:00:00.000Z')
    const m = montar([{ status: 200, corpo: COM_FABLE }], { anterior: { conta: 'claude:~/.claude', semana: null, tentadaEm: 0, motivo: 'limite', proximaEm } })
    credencial(m.pasta)
    expect(await m.leitor.recarregar()).toEqual({ fable: 'limite', ate: proximaEm })
    expect(m.chamadas).toHaveLength(0)
  })

  it('sem login relê o .credentials.json: logou agora, consulta; sem token, não chama', async () => {
    const m = montar([{ status: 200, corpo: COM_FABLE }])
    await m.avancar(FABLE_PRIMEIRA_MS)
    expect(m.leituras.at(-1)).toMatchObject({ motivo: 'sem-login' })
    expect(await m.leitor.recarregar()).toEqual({ fable: 'sem-login' })
    credencial(m.pasta, { claudeAiOauth: { accessToken: TOKEN, expiresAt: Date.parse('2026-11-24T14:00:00Z') } })
    expect(await m.leitor.recarregar()).toEqual({ fable: 'token-vencido' })
    expect(m.chamadas).toHaveLength(0)
    credencial(m.pasta)
    expect(await m.leitor.recarregar()).toEqual({ fable: 'consultado' })
    expect(m.chamadas).toHaveLength(1)
  })
})

describe('Fable no serviço de uso', () => {
  function servico(raiz: string, buscar: Buscar, tempo: { v: number }, log: string[] = []) {
    return criarServicoDeUso({
      arquivo: join(raiz, 'dados', 'uso.json'),
      projetos: () => [],
      catalogo: () => [],
      ler: async () => [],
      casa: join(raiz, 'casa'),
      casaDoCodex: join(raiz, 'casa', '.codex'),
      agora: () => tempo.v,
      log: (m) => log.push(m),
      lerRegistro: () => ({ projetoId: 'p1', caminho: 'C:\\proj', tasks: [], conversas: [] }) as never,
      fable: { buscar, pasta: join(raiz, 'casa', '.claude') }
    })
  }

  it('o token não aparece no uso.json, no retrato nem no log; statusline e Fable não se apagam', async () => {
    const raiz = temporaria()
    credencial(join(raiz, 'casa', '.claude'))
    const f = falso([{ status: 200, corpo: COM_FABLE }, { status: 429, cabecalhos: { 'retry-after': '60' } }])
    const tempo = { v: Date.parse('2026-11-24T15:00:00.000Z') }
    const log: string[] = []
    const s = servico(raiz, f.buscar, tempo, log)
    tempo.v += FABLE_PRIMEIRA_MS
    s.passo(true)
    await s.esperar()
    expect(s.retrato().fable).toMatchObject({ conta: 'claude:~/.claude', semana: { usadoPct: 37 } })
    s.lerStatusline('', { rate_limits: { five_hour: { used_percentage: 10, resets_at: Date.parse(ZERA) / 1000 }, seven_day: { used_percentage: 20, resets_at: Date.parse(ZERA) / 1000 } } }, 'T-1')
    expect(s.retrato().fable).toMatchObject({ semana: { usadoPct: 37 } })
    expect(s.retrato().cotas[0]).toMatchObject({ conta: 'claude:~/.claude', semana: { usadoPct: 20 } })
    tempo.v += FABLE_A_CADA_MS
    s.passo(true)
    await s.esperar()
    expect(s.retrato().cotas[0]).toMatchObject({ semana: { usadoPct: 20 } })
    expect(s.retrato().fable).toMatchObject({ motivo: 'limite', semana: { usadoPct: 37 } })
    s.gravar()
    const gravado = readFileSync(join(raiz, 'dados', 'uso.json'), 'utf8')
    expect(JSON.parse(gravado).fable).toMatchObject({ motivo: 'limite', semana: { usadoPct: 37 } })
    for (const texto of [gravado, JSON.stringify(s.retrato()), log.join('\n')]) {
      expect(texto).not.toContain(TOKEN)
      expect(texto).not.toContain('SEGREDO')
    }
  })

  it('recarregar dispara a passada local (relendo o registro) e a consulta do Fable na hora', async () => {
    const raiz = temporaria()
    credencial(join(raiz, 'casa', '.claude'))
    const f = falso([{ status: 200, corpo: COM_FABLE }, { status: 200, corpo: COM_FABLE }])
    const tempo = { v: Date.parse('2026-11-24T15:00:00.000Z') }
    let passadas = 0
    const s = criarServicoDeUso({
      arquivo: join(raiz, 'dados', 'uso.json'),
      projetos: () => [],
      catalogo: () => {
        passadas += 1
        return []
      },
      ler: async () => [],
      casa: join(raiz, 'casa'),
      casaDoCodex: join(raiz, 'casa', '.codex'),
      agora: () => tempo.v,
      lerRegistro: () => ({ projetoId: 'p1', caminho: 'C:\\proj', tasks: [], conversas: [] }) as never,
      fable: { buscar: f.buscar, pasta: join(raiz, 'casa', '.claude') }
    })
    tempo.v += FABLE_PRIMEIRA_MS
    s.passo(true)
    await s.esperar()
    expect(passadas).toBe(1)
    expect(f.chamadas).toHaveLength(1)
    tempo.v += 1_000
    s.passo(true)
    await s.esperar()
    expect(passadas).toBe(1)
    expect(await s.recarregar()).toEqual({ fable: 'consultado' })
    expect(f.chamadas).toHaveLength(2)
    s.passo(true)
    await s.esperar()
    expect(passadas).toBe(2)
    expect(f.chamadas).toHaveLength(2)
  })

  it('uso.json gravado antes do Fable continua valendo (sem o campo: nenhuma leitura ainda)', async () => {
    const raiz = temporaria()
    mkdirSync(join(raiz, 'dados'), { recursive: true })
    const cota = { provedor: 'codex', conta: 'codex:~/.codex', plano: null, lidaEm: 1, fonte: 'codex', origem: 'x', cincoHoras: { tipo: 'naoInformada', lidaEm: 1 }, semana: { tipo: 'naoInformada', lidaEm: 1 } }
    writeFileSync(join(raiz, 'dados', 'uso.json'), JSON.stringify({ versao: 1, arquivos: {}, citacoes: {}, metas: {}, ligacoes: [], cotas: [cota] }), 'utf8')
    const s = servico(raiz, falso([]).buscar, { v: Date.parse('2026-11-24T15:00:00.000Z') })
    expect(s.retrato().cotas).toHaveLength(1)
    expect(s.retrato().fable).toBeNull()
  })
})
