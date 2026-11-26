// A troca de serviço com o cliente de verdade (revisão da U4, achados 1 a 3; a demo do revisor, com o comportamento
// corrigido). A ligação imita a de index.ts: `conexao()` devolve a conexão de agora (sem esperar a troca), o portão
// dos terminais novos é `antesDeAbrir: () => esperarATroca(troca)`, e o procurarDeNovo do ramo "ausente" chama
// `cliente.cair()` e sobe o serviço desta versão.
import { describe, expect, it } from 'vitest'
import type { TerminalNoServico } from '../../../servico/protocolo'
import { type Conexao, criarClienteDoServico } from './cliente'
import { criarGerente } from '../gerente'
import { criarTroca, esperarATroca } from './troca'

type Pedido = { t: string; dados: Record<string, unknown> }

/** Uma conexão falsa com um serviço: guarda os pedidos e responde cada operação pelo `responder`. */
function conexaoFalsa(pid: number, responder: (t: string, dados: Record<string, unknown>) => Promise<unknown>) {
  const pedidos: Pedido[] = []
  const c = {
    ola: { t: 'ola', ok: true, protocolo: 1, servico: { pid, iniciadoEm: pid, geracao: `g${pid}`, pasta: '' }, capacidades: ['terminais'] },
    soNucleo: false,
    pedir: (t: string, dados: Record<string, unknown> = {}) => {
      pedidos.push({ t, dados })
      return responder(t, dados)
    },
    enviar: (t: string, dados: Record<string, unknown> = {}) => void pedidos.push({ t, dados }),
    aoEvento: () => undefined,
    aoFechar: () => undefined,
    fechar: () => undefined,
    aberta: () => true
  }
  return { c: c as unknown as Conexao, pedidos }
}

const vivo = (id: string): TerminalNoServico => ({ id, pid: 1, vivo: true, cols: 80, rows: 24, abertoEm: 1, saiuEm: null, codigo: null })

/** A ligação de index.ts em miniatura, com o serviço anterior (pid 77) e o desta versão (pid 88). */
function montar(opcoes: { encerrarTodos?: () => Promise<unknown>; listarDepois?: () => Promise<unknown> } = {}) {
  let terminaisDoAnterior = [vivo('T-velho')]
  let anteriorVivo = true
  const velha = conexaoFalsa(77, async (t) => {
    if (t === 'listar') return { terminais: terminaisDoAnterior }
    if (t === 'encerrarTodos') {
      const r = opcoes.encerrarTodos ? await opcoes.encerrarTodos() : { encerrados: 1 }
      terminaisDoAnterior = []
      return r
    }
    return {}
  })
  const nova = conexaoFalsa(88, async (t, dados) => (t === 'abrir' ? { pid: 4242, id: dados.id } : t === 'listar' ? { terminais: [] } : {}))
  let conexaoAtual: Promise<Conexao> | null = Promise.resolve(velha.c)
  let situacao = 'ligado'
  let pid: number | null = 77
  const caiu: string[] = []
  let listou = 0
  // eslint-disable-next-line prefer-const
  let troca: ReturnType<typeof criarTroca>
  const cliente = criarClienteDoServico({
    // Sem conexão: o garantirServico sobe o desta versão (aqui, na hora).
    conexao: () => conexaoAtual ?? (conexaoAtual = Promise.resolve(nova.c)),
    aoCair: (ids) => void caiu.push(...ids),
    antesDeAbrir: () => esperarATroca(troca)
  })
  troca = criarTroca({
    servico: () => ({ situacao, anterior: situacao === 'ligado' && pid === 77, pid, iniciadoEm: pid }),
    listar: async () => {
      listou += 1
      if (listou > 1 && opcoes.listarDepois) await opcoes.listarDepois()
      return cliente.listar()
    },
    encerrarTodos: () => cliente.encerrarTodos(),
    soltar: () => {
      cliente.soltar()
      conexaoAtual = null
    },
    encerrarProcesso: async () => {
      anteriorVivo = false
      return true
    },
    pidVivo: () => anteriorVivo,
    apagarVivo: async () => undefined,
    // index.ts, procurarDeNovo, ramo "ausente": prova a queda, cair(), e o serviço desta versão sobe.
    procurarDeNovo: async () => {
      cliente.cair()
      situacao = 'ligado'
      pid = 88
      conexaoAtual = Promise.resolve(nova.c)
    },
    sessoes: () => ({ prepararTroca: () => [], desfazerTroca: () => undefined }),
    descrever: (l) => l.map((t) => ({ id: t.id, titulo: t.id, trabalhando: false })),
    confirmar: async () => true,
    aoMudar: () => undefined,
    pausa: async () => undefined
  })
  return { cliente, troca, velha, nova, caiu }
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('a troca de serviço com o cliente de verdade (revisão da U4)', () => {
  it('achados 1 e 3: o terminal novo pedido durante a troca espera, não é derrubado e abre uma vez, no serviço desta versão', async () => {
    let soltarEncerrar: () => void = () => undefined
    const m = montar({ encerrarTodos: () => new Promise((r) => (soltarEncerrar = () => r({ encerrados: 1 }))) })
    const troca = m.troca.trocar()
    // Já depois do "Trocar agora", durante o encerrarTodos no anterior: o Marcus abre uma conversa.
    await espera(10)
    expect(m.troca.aposentando()).not.toBeNull()
    const p = m.cliente.spawn('claude.exe', ['--session-id', 'abc'], { id: 'T-novo', cwd: 'C:/', env: {}, cols: 80, rows: 24 } as never)
    let saiu: number | null = null
    p.onExit((e) => (saiu = e.exitCode))
    p.onData(() => undefined)
    // O anterior encerra os terminais dele e sai; o procurarDeNovo chama cair() e o desta versão sobe.
    soltarEncerrar()
    expect((await troca).ok).toBe(true)
    await espera(30)
    expect(saiu).toBeNull()
    expect(m.caiu).not.toContain('T-novo')
    expect(m.velha.pedidos.filter((x) => x.t === 'abrir')).toEqual([])
    expect(m.nova.pedidos.filter((x) => x.t === 'abrir').map((x) => x.dados.id)).toEqual(['T-novo'])
    expect(m.cliente.vivos()).toBe(1)
    expect(p.pid).toBe(4242)
  })

  it('achado 2: a conexão com o anterior cai no meio da troca; ela termina (não espera a si mesma) e abrir volta a funcionar', async () => {
    const m = montar({
      encerrarTodos: async () => {
        throw new Error('a conexão com o serviço de terminais caiu')
      },
      listarDepois: async () => {
        throw new Error('sem conexão com o serviço de terminais')
      }
    })
    const r = await Promise.race([m.troca.trocar(), espera(2_000).then(() => 'SEM RESPOSTA')])
    expect(r).toMatchObject({ ok: false, comecou: true })
    expect(m.troca.emCurso()).toBe(false)
    expect(m.troca.aposentando()).toBeNull()
    // Um terminal novo depois disso abre (no serviço que o procurarDeNovo deixou).
    const p = m.cliente.spawn('claude.exe', [], { id: 'T-depois', cwd: 'C:/', env: {}, cols: 80, rows: 24 } as never)
    p.onData(() => undefined)
    await espera(30)
    expect(p.pid).toBe(4242)
  })

  it('um terminal já ligado ao anterior sai na queda (cair), como antes; só o que ainda espera fica', async () => {
    const m = montar()
    const ligado = m.cliente.spawn('claude.exe', [], { id: 'T-ligado', cwd: 'C:/', env: {}, cols: 80, rows: 24 } as never)
    let saiu: number | null = null
    ligado.onExit((e) => (saiu = e.exitCode))
    ligado.onData(() => undefined)
    await espera(10)
    m.cliente.cair()
    await espera(10)
    expect(saiu).toBe(-1)
    expect(m.caiu).toEqual(['T-ligado'])
  })
})

describe('encerrar um terminal que espera a troca (revisão final, A3)', () => {
  it('sai na hora para o app e não abre depois, no serviço novo', async () => {
    let soltarEncerrar: () => void = () => undefined
    const m = montar({ encerrarTodos: () => new Promise((r) => (soltarEncerrar = () => r({ encerrados: 1 }))) })
    const encerrados: { id: string; codigo: number }[] = []
    const gerente = criarGerente({ spawn: m.cliente.spawn as never, aoProduzir: () => undefined, aoEncerrar: (id, codigo) => void encerrados.push({ id, codigo }), ambiente: {} })
    const troca = m.troca.trocar()
    await espera(10)
    expect(m.troca.aposentando()).not.toBeNull()
    gerente.abrir({ id: 'T-novo', comando: 'claude.exe', argumentos: ['--session-id', 'abc', 'pedido'], pasta: 'C:/', cols: 80, rows: 24, variaveis: {} } as never)
    await espera(10)
    // O Marcus desiste dele: "Encerrar" na sessão que ainda não abriu.
    gerente.encerrar('T-novo')
    await espera(10)
    expect(gerente.vivo('T-novo')).toBe(false)
    expect(encerrados.map((e) => e.id)).toEqual(['T-novo'])
    soltarEncerrar()
    expect((await troca).ok).toBe(true)
    await espera(30)
    expect(m.nova.pedidos.filter((x) => x.t === 'abrir' || x.t === 'encerrar')).toEqual([])
    expect(m.velha.pedidos.filter((x) => x.t === 'abrir')).toEqual([])
    expect(m.cliente.vivos()).toBe(0)
    // O mesmo id volta a servir (um Retomar): abre normalmente, no serviço desta versão.
    gerente.abrir({ id: 'T-novo', comando: 'claude.exe', argumentos: ['--resume', 'abc'], pasta: 'C:/', cols: 80, rows: 24, variaveis: {} } as never)
    await espera(30)
    expect(m.nova.pedidos.filter((x) => x.t === 'abrir').map((x) => x.dados.id)).toEqual(['T-novo'])
  })
})
