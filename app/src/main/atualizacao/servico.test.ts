import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeedResolvido } from './config'
import type { Instalando, Pendente, RegistroPendente } from './pendente'
import { type Atualizador, type DepsDaAtualizacao, RITMO, criarAtualizacao } from './servico'

const HORA = 60 * 60_000
const MIN = 60_000
const semRede = () => Object.assign(new Error('net::ERR_INTERNET_DISCONNECTED'), {})
const recusada401 = () => new Error('Unable to find latest version on GitHub (x): HttpError: 401 Unauthorized')

type Falso = Atualizador & { consultas: number; downloads: number; disparos: number; progresso(p: number): void }

/** Updater falso: cada consulta usa a próxima resposta da fila (versão, nulo ou erro); sem fila, nulo. */
function updaterFalso(opcoes: { respostas?: (string | null | Error)[]; lento?: boolean; baixar?: () => Promise<string>; dispara?: boolean; existe?: boolean } = {}): Falso {
  const respostas = [...(opcoes.respostas ?? [])]
  let ouvinte: ((p: number) => void) | null = null
  const f: Falso = {
    consultas: 0,
    downloads: 0,
    disparos: 0,
    async consultar() {
      f.consultas += 1
      if (opcoes.lento) await new Promise((r) => setTimeout(r, 15 * MIN))
      const r = respostas.length ? respostas.shift() : null
      if (r instanceof Error) throw r
      return r ?? null
    },
    async baixar() {
      f.downloads += 1
      return opcoes.baixar ? opcoes.baixar() : '0.3.0'
    },
    instaladorExiste: () => opcoes.existe ?? true,
    instalar() {
      f.disparos += 1
      return opcoes.dispara ?? true
    },
    aoProgresso(o) {
      ouvinte = o
      return () => (ouvinte = null)
    },
    progresso: (p) => ouvinte?.(p)
  }
  return f
}

function pendenteFalso(inicial: RegistroPendente | null = null, passos: string[] = []): Pendente & { atual: RegistroPendente | null } {
  const p = {
    atual: inicial,
    ler: () => p.atual,
    gravar: (i: Instalando) => {
      passos.push(`gravar ${i.de}->${i.para}`)
      p.atual = { v: 1 as const, instalando: i }
    },
    limpar: () => {
      passos.push('limpar')
      p.atual = null
    }
  }
  return p
}

const GITHUB: FeedResolvido = { tipo: 'github', dono: 'marcusbalbinojna-crypto', repo: 'houdini' }

function montar(atualizador: Atualizador | null, extra: Partial<DepsDaAtualizacao> = {}) {
  const passos: string[] = []
  let mudancas = 0
  const notificacoes: string[] = []
  const deps: DepsDaAtualizacao = {
    versao: '0.2.0',
    feed: GITHUB,
    atualizador,
    pendente: pendenteFalso(null, passos),
    contexto: { origem: 'github', dono: 'marcusbalbinojna-crypto', repo: 'houdini' },
    aoMudar: () => (mudancas += 1),
    antesDeInstalar: async () => (passos.push('perguntar'), true),
    sairParaInstalar: async () => (passos.push('sair'), true),
    notificar: (titulo) => notificacoes.push(titulo),
    janelaVisivel: () => false,
    ...extra
  }
  const s = criarAtualizacao(deps)
  return { s, passos, notificacoes, mudancas: () => mudancas, deps }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-25T08:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('agenda da atualização (Decisão 108, AT-A04)', () => {
  it('consulta 10 s depois de abrir, de novo a cada 6 h de relógio de parede, e logo depois de acordar de 8 h de suspensão', async () => {
    const u = updaterFalso()
    const { s } = montar(u)
    s.iniciar()
    expect(s.estado().proximaConsultaEm).toBe(Date.now() + 10_000)
    await vi.advanceTimersByTimeAsync(9_999)
    expect(u.consultas).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(u.consultas).toBe(1)
    expect(s.estado()).toMatchObject({ situacao: 'sem-novidade', consultadaEm: Date.now(), proximaConsultaEm: Date.now() + 6 * HORA })
    await vi.advanceTimersByTimeAsync(6 * HORA - 11 * MIN)
    expect(u.consultas).toBe(1)
    // A batida é de 10 min: a consulta sai entre 6 h e 6 h 10 min depois da anterior.
    await vi.advanceTimersByTimeAsync(21 * MIN)
    expect(u.consultas).toBe(2)
    // Suspensão: o relógio de parede salta 8 h sem os temporizadores correrem; a próxima batida (até 10 min) consulta.
    vi.setSystemTime(Date.now() + 8 * HORA)
    await vi.advanceTimersByTimeAsync(10 * MIN)
    expect(u.consultas).toBe(3)
    s.fechar()
  })

  it('nunca duas ao mesmo tempo: a batida e o "Procurar agora" não consultam durante uma consulta', async () => {
    const u = updaterFalso({ lento: true, respostas: [null, null] })
    const { s } = montar(u)
    s.iniciar()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.estado().situacao).toBe('consultando')
    expect(await s.procurar()).toEqual({ ok: false, motivo: expect.stringMatching(/em andamento/) })
    vi.setSystemTime(Date.now() + 7 * HORA)
    await vi.advanceTimersByTimeAsync(10 * MIN)
    expect(s.estado().situacao).toBe('consultando')
    expect(u.consultas).toBe(1)
    await vi.advanceTimersByTimeAsync(6 * MIN)
    expect(s.estado().situacao).toBe('sem-novidade')
    expect(u.consultas).toBe(1)
    s.fechar()
  })

  it('desligada (npm run dev) ou sem atualizador (feed com erro): nenhuma consulta, nenhum temporizador (AT-A14, AT-A15)', async () => {
    const dev = montar(null, { feed: { tipo: 'desligada', motivo: 'atualização desligada em desenvolvimento' } })
    dev.s.iniciar()
    expect(dev.s.estado()).toMatchObject({ situacao: 'desligada', versao: '0.2.0', motivo: 'atualização desligada em desenvolvimento' })
    const semEndereco = montar(null, { feed: { tipo: 'erro', motivo: 'o endereço das releases não foi configurado neste build' } })
    semEndereco.s.iniciar()
    expect(semEndereco.s.estado()).toMatchObject({ situacao: 'erro', etapa: null, motivo: 'o endereço das releases não foi configurado neste build' })
    expect(vi.getTimerCount()).toBe(0)
    expect(await semEndereco.s.procurar()).toEqual({ ok: false, motivo: 'o endereço das releases não foi configurado neste build' })
    expect(await semEndereco.s.baixar()).toMatchObject({ ok: false })
  })
})

describe('falha de rede quieta (Decisão 108, AT-A11)', () => {
  it('consulta automática sem rede: quieta em 1 e 5 min; a terceira falha vira erro; a repetição de 15 min que dá certo o limpa', async () => {
    const u = updaterFalso({ respostas: [semRede(), semRede(), semRede(), '0.3.0'] })
    const { s } = montar(u)
    s.iniciar()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(u.consultas).toBe(1)
    expect(s.estado()).toMatchObject({ situacao: 'sem-novidade', proximaConsultaEm: Date.now() + MIN })
    await vi.advanceTimersByTimeAsync(MIN)
    expect(u.consultas).toBe(2)
    expect(s.estado().situacao).toBe('sem-novidade')
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect(u.consultas).toBe(3)
    expect(s.estado()).toMatchObject({ situacao: 'erro', etapa: 'consulta', motivo: 'Sem conexão com o GitHub' })
    await vi.advanceTimersByTimeAsync(15 * MIN)
    expect(u.consultas).toBe(4)
    expect(s.estado()).toMatchObject({ situacao: 'disponivel', nova: '0.3.0' })
    s.fechar()
  })

  it('consulta automática recusada (401): erro na hora; pedida pelo Marcus sem rede: erro na hora', async () => {
    const u = updaterFalso({ respostas: [recusada401(), semRede()] })
    const { s } = montar(u)
    s.iniciar()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.estado()).toMatchObject({ situacao: 'erro', etapa: 'consulta', motivo: expect.stringMatching(/recusou a consulta \(HTTP 401\)/) })
    expect(await s.procurar()).toEqual({ ok: true, motivo: null })
    expect(s.estado()).toMatchObject({ situacao: 'erro', motivo: 'Sem conexão com o GitHub' })
    s.fechar()
  })
})

describe('baixar (D-007, M5) e notificação (S2)', () => {
  it('disponivel → baixando com o percentual subindo → pronta; nada é baixado sem o clique', async () => {
    let terminar: (v: string) => void = () => undefined
    const u = updaterFalso({ respostas: ['0.3.0'], baixar: () => new Promise((r) => (terminar = r)) })
    const { s, notificacoes } = montar(u)
    s.iniciar()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.estado()).toMatchObject({ situacao: 'disponivel', nova: '0.3.0' })
    expect(u.downloads).toBe(0)
    expect(notificacoes).toEqual(['Houdini 0.3.0 disponível'])
    expect(await s.baixar()).toEqual({ ok: true, motivo: null })
    expect(s.estado()).toMatchObject({ situacao: 'baixando', progresso: 0 })
    u.progresso(41.6)
    expect(s.estado().progresso).toBe(41)
    terminar('0.3.0')
    await s.esperarDownload()
    expect(s.estado()).toMatchObject({ situacao: 'pronta', nova: '0.3.0', progresso: null })
    // A mesma versão achada de novo não notifica de novo; em pronta, a consulta acha a baixada e segue pronta.
    await s.procurar()
    expect(notificacoes).toHaveLength(1)
    s.fechar()
  })

  it('download que falha: erro na etapa de download, e "Tentar de novo" baixa de novo', async () => {
    let vez = 0
    const u = updaterFalso({ respostas: ['0.3.0'], baixar: async () => (++vez === 1 ? Promise.reject(Object.assign(new Error('sha512 checksum mismatch'), { code: 'ERR_CHECKSUM_MISMATCH' })) : '0.3.0') })
    const { s } = montar(u, { janelaVisivel: () => true })
    await s.procurar()
    await s.baixar()
    await s.esperarDownload()
    expect(s.estado()).toMatchObject({ situacao: 'erro', etapa: 'download', nova: '0.3.0', motivo: 'O arquivo baixado não confere com a release; baixe de novo' })
    await s.baixar()
    await s.esperarDownload()
    expect(s.estado().situacao).toBe('pronta')
    expect(u.downloads).toBe(2)
  })
})

describe('reiniciar para atualizar (Decisão 110, contrato para a U4)', () => {
  async function pronta(extra: Partial<DepsDaAtualizacao> = {}, u = updaterFalso({ respostas: ['0.3.0'] })) {
    const r = montar(u, extra)
    await r.s.procurar()
    await r.s.baixar()
    await r.s.esperarDownload()
    expect(r.s.estado().situacao).toBe('pronta')
    r.passos.length = 0
    return { ...r, u }
  }

  it('a ordem é: perguntar, gravar o registro pendente, sair para instalar (AT-A08)', async () => {
    const { s, passos } = await pronta()
    expect(await s.instalar()).toEqual({ ok: true, motivo: null })
    expect(passos).toEqual(['perguntar', 'gravar 0.2.0->0.3.0', 'sair'])
    expect(s.estado()).toMatchObject({ situacao: 'instalando', nova: '0.3.0' })
  })

  it('cancelar a pergunta deixa tudo como estava, em pronta: nada gravado, nada de sair (AT-A10)', async () => {
    const { s, passos } = await pronta({ antesDeInstalar: async () => false })
    expect(await s.instalar()).toEqual({ ok: false, motivo: null })
    expect(passos).toEqual([])
    expect(s.estado().situacao).toBe('pronta')
  })

  it('o instalador não dispara: o registro é apagado e o estado é erro na etapa de instalação; o app segue (AT-A12)', async () => {
    const { s, passos } = await pronta({ sairParaInstalar: async () => false }, updaterFalso({ respostas: ['0.3.0', '0.3.0'] }))
    expect(await s.instalar()).toEqual({ ok: false, motivo: 'O instalador não iniciou' })
    expect(passos).toEqual(['perguntar', 'gravar 0.2.0->0.3.0', 'limpar'])
    expect(s.estado()).toMatchObject({ situacao: 'erro', etapa: 'instalacao', nova: '0.3.0' })
    // "Tentar de novo" da instalação procura de novo: a versão já baixada volta a pronta.
    await s.procurar()
    expect(s.estado().situacao).toBe('pronta')
  })

  it('o arquivo baixado sumiu do cache: não pergunta nem sai; erro "baixe de novo" (AT-A12)', async () => {
    const { s, passos } = await pronta({}, updaterFalso({ respostas: ['0.3.0'], existe: false }))
    expect(await s.instalar()).toEqual({ ok: false, motivo: 'O instalador baixado não está mais no disco; baixe de novo' })
    expect(passos).toEqual([])
    expect(s.estado()).toMatchObject({ situacao: 'erro', etapa: 'download' })
  })

  it('com outra saída já em curso ("Sair" ou "Reiniciar o Houdini"), o clique não pergunta, não grava nem fica em instalando (revisão, achado 3)', async () => {
    let saindo = true
    const { s, passos } = await pronta({ saidaEmCurso: () => saindo })
    const r = await s.instalar()
    expect(r.ok).toBe(false)
    expect(r.motivo).toMatch(/já está saindo/)
    expect(passos).toEqual([])
    expect(s.estado().situacao).toBe('pronta')
    // A saída começa enquanto o Marcus responde a pergunta: nada é gravado depois dela.
    saindo = false
    const durante = await pronta({
      saidaEmCurso: () => saindo,
      antesDeInstalar: async () => {
        durante.passos.push('perguntar')
        saindo = true
        return true
      }
    })
    const r2 = await durante.s.instalar()
    expect(r2.ok).toBe(false)
    expect(durante.passos).toEqual(['perguntar'])
    expect(durante.s.estado().situacao).toBe('pronta')
  })

  it('U4: a pergunta recebe a versão que vai ser instalada, e o serviço que ela traz fica à mão (D-020)', async () => {
    const versoes: string[] = []
    const u = updaterFalso({ respostas: ['0.3.0'] })
    u.servicoDaVersao = () => ({ protocolo: 1, geracao: 'abcdefabcdef' })
    const { s } = await pronta({ antesDeInstalar: async (v) => (versoes.push(v), false) }, u)
    expect(s.servicoDaNova()).toEqual({ protocolo: 1, geracao: 'abcdefabcdef' })
    await s.instalar()
    expect(versoes).toEqual(['0.3.0'])
    // Sem versão achada, nada: o aviso não supõe serviço nenhum.
    expect(montar(updaterFalso()).s.servicoDaNova()).toBeNull()
  })

  it('fora de pronta, recusa sem efeito', async () => {
    const { s, passos } = montar(updaterFalso())
    expect(await s.instalar()).toEqual({ ok: false, motivo: 'não há atualização pronta para instalar' })
    expect(passos).toEqual([])
  })
})

describe('registro pendente ao abrir (Decisão 110, 5; S4; AT-A13)', () => {
  it('na versão nova: atualizadaDe e o registro apagado', () => {
    const passos: string[] = []
    const pendente = pendenteFalso({ v: 1, instalando: { de: '0.1.9', para: '0.2.0', em: 1 } }, passos)
    const { s } = montar(updaterFalso(), { pendente })
    expect(s.estado()).toMatchObject({ situacao: 'sem-novidade', atualizadaDe: '0.1.9' })
    expect(pendente.atual).toBeNull()
  })

  it('na versão antiga: "não terminou", com Tentar de novo; a consulta automática não apaga o aviso', async () => {
    const pendente = pendenteFalso({ v: 1, instalando: { de: '0.2.0', para: '9.9.9', em: 1 } })
    const u = updaterFalso({ respostas: ['9.9.9'] })
    const { s } = montar(u, { pendente })
    expect(s.estado()).toMatchObject({ situacao: 'erro', etapa: 'instalacao', nova: '9.9.9', motivo: 'A instalação da versão 9.9.9 não terminou; o Houdini segue na 0.2.0' })
    s.iniciar()
    await vi.advanceTimersByTimeAsync(7 * HORA)
    expect(u.consultas).toBe(0)
    await s.procurar()
    expect(s.estado()).toMatchObject({ situacao: 'disponivel', nova: '9.9.9' })
    s.fechar()
  })

  it('o ritmo é o da Decisão 108', () => {
    expect(RITMO).toMatchObject({ primeira: 10_000, batida: 10 * MIN, intervalo: 6 * HORA, repeticoes: [MIN, 5 * MIN, 15 * MIN] })
  })
})
