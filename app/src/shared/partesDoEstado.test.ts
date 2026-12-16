import { describe, expect, it } from 'vitest'
import type { Estado } from './protocolo'
import { type EstadoNaTela, type MudancaDoEstado, criarEnvioPorPartes, juntarMudanca } from './partesDoEstado'

type Registro = Record<string, unknown>

/** Gerador com semente: a mesma sequência a cada rodada. */
function sorteador(semente: number) {
  let s = semente >>> 0
  const proximo = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const ate = (n: number) => Math.floor(proximo() * n)
  return { proximo, ate, um: <T>(lista: readonly T[]): T => lista[ate(lista.length)] }
}

const sessao = (id: string, n: number) => ({ id, estado: n % 2 ? 'working' : 'waiting', titulo: `sessão ${id}`, ultimaMensagem: 'x'.repeat(n % 50), subagentes: [] })
const cartao = (chave: string, n: number) => ({ chave, titulo: `task ${chave}`, workers: [{ chave: 'w', estado: n % 3 ? 'working' : 'done' }], historico: { quantos: n, versao: `v${n}` } })
const consumo = (n: number) => ({ total: { tokens: n }, orquestrador: null, workers: { entrada: n }, porWorker: {}, lendo: false })

function estadoInicial(): Registro {
  return {
    agora: 1,
    terminaisDoApp: true,
    orca: { aberto: false, versao: null, motivo: 'fechado' },
    skill: { estado: 'ok', aviso: null },
    projetos: [{ id: 'P-1', nome: 'um', logo: 'houdini-logo://logo/P-1?v=1' }],
    sessoes: ['T-1', 'T-2', 'T-3'].map((id, i) => sessao(id, i)),
    tasks: ['P-1/a', 'P-1/b', 'P-1/c', 'P-1/d'].map((c, i) => cartao(c, i)),
    conversas: [],
    estrategias: [{ nome: 'direto', rotulo: 'Direto' }],
    uso: { cotas: [], semNode: false, parado: false, tasks: { 'P-1/a': consumo(1), 'P-1/b': consumo(2) } }
  }
}

/** Uma mudança aleatória no estado (cópia nova, como o motor faz a cada retrato). */
function mudar(e: Registro, r: ReturnType<typeof sorteador>, passo: number): Registro {
  const novo: Registro = structuredClone(e)
  novo.agora = passo + 1
  const lista = r.um(['sessoes', 'tasks', 'conversas', 'projetos'] as const)
  const itens = novo[lista] as Registro[]
  const chave = lista === 'sessoes' || lista === 'projetos' ? 'id' : 'chave'
  switch (r.ate(12)) {
    case 0: // muda um item
      if (itens.length) itens[r.ate(itens.length)].titulo = `mudou ${passo}`
      break
    case 1: // entra um item
      itens.splice(r.ate(itens.length + 1), 0, lista === 'sessoes' ? sessao(`T-n${passo}`, passo) : { [chave]: `P-1/n${passo}`, id: `P-n${passo}`, titulo: 'novo' })
      if (lista === 'projetos') itens.at(-1)!.id = `P-n${passo}`
      break
    case 2: // sai um item
      if (itens.length) itens.splice(r.ate(itens.length), 1)
      break
    case 3: // a ordem muda
      itens.reverse()
      break
    case 4: // campo do topo
      novo.orca = { aberto: r.ate(2) === 1, versao: `1.${passo}`, motivo: null }
      break
    case 5: // opcional entra e sai
      if ('escritorio' in novo) delete novo.escritorio
      else novo.escritorio = { ligado: true, pessoa: `p${passo}` }
      break
    case 6: // o consumo de uma task muda, entra ou sai
      if (novo.uso && typeof novo.uso === 'object') {
        const tasks = (novo.uso as Registro).tasks as Registro
        const alvo = r.um(['P-1/a', 'P-1/b', 'P-1/c', `P-1/n${passo}`])
        if (r.ate(3) === 0) delete tasks[alvo]
        else tasks[alvo] = consumo(passo)
      }
      break
    case 7: // o uso some, fica nulo ou volta
      novo.uso = r.um([undefined, null, { cotas: [{ conta: 'c' }], semNode: true, parado: false, tasks: { 'P-1/c': consumo(passo) } }])
      if (novo.uso === undefined) delete novo.uso
      break
    case 8: // a parte de cima do uso muda, o consumo não
      if (novo.uso && typeof novo.uso === 'object') (novo.uso as Registro).semNode = !(novo.uso as Registro).semNode
      break
    case 9: // chave repetida numa lista (não deveria acontecer; vai inteira)
      if (itens.length) itens.push(structuredClone(itens[0]))
      break
    case 10: // várias coisas juntas
      if (itens.length) itens[0].titulo = `junto ${passo}`
      novo.terminaisDoApp = !novo.terminaisDoApp
      break
    default: // só o relógio
      break
  }
  return novo
}

const semRelogio = ({ agora: _agora, ...resto }: Registro) => resto

describe('o estado por partes (S2 b do mapa dos travamentos)', () => {
  it('juntar as mudanças dá sempre o mesmo estado que o envio inteiro daria (2.000 passos aleatórios, 4 sementes)', () => {
    for (const semente of [1, 2, 3, 4]) {
      const r = sorteador(semente)
      const envio = criarEnvioPorPartes()
      let e = estadoInicial()
      let tela: EstadoNaTela = structuredClone(envio.inteiro(e as unknown as Estado).naTela)
      let mandadas = 0
      for (let passo = 1; passo <= 500; passo += 1) {
        e = mudar(e, r, passo)
        const saida = envio.mudanca(e as unknown as Estado)
        if (!saida) {
          // Só o relógio andou: nada sai, e a tela fica com o resto igual.
          expect(semRelogio(tela.estado as unknown as Registro)).toEqual(semRelogio(e))
          continue
        }
        mandadas += 1
        // Pelo IPC vai uma cópia (clone estruturado), como no app.
        const junta = juntarMudanca(tela, structuredClone(saida.mudanca))
        if (typeof junta === 'string') throw new Error(`passo ${passo}: ${junta}`)
        expect(junta.estado, `semente ${semente}, passo ${passo}`).toEqual(e)
        expect(junta.versao).toBe(saida.mudanca.versao)
        tela = junta
      }
      expect(mandadas).toBeGreaterThan(300)
    }
  })

  it('só vai o que mudou; o resto da tela continua sendo o mesmo objeto', () => {
    const envio = criarEnvioPorPartes()
    const e = estadoInicial()
    const tela = structuredClone(envio.inteiro(e as unknown as Estado).naTela)
    const depois = structuredClone(e)
    depois.agora = 2
    ;(depois.sessoes as Registro[])[1].estado = 'done'
    const saida = envio.mudanca(depois as unknown as Estado)
    expect(saida?.mudanca).toEqual({
      versao: tela.versao + 1,
      desde: tela.versao,
      agora: 2,
      campos: {},
      removidos: [],
      listas: { sessoes: { itens: [(depois.sessoes as Registro[])[1]] } }
    })
    const inteiro = JSON.stringify(depois).length
    expect(saida?.bytes).toBeLessThan(inteiro / 10)
    const junta = juntarMudanca(tela, structuredClone(saida!.mudanca)) as EstadoNaTela
    expect(junta.estado).toEqual(depois)
    // As tasks, os projetos e as outras sessões são os mesmos objetos de antes (os `memo` da tela os reconhecem).
    expect(junta.estado.tasks).toBe(tela.estado.tasks)
    expect(junta.estado.projetos).toBe(tela.estado.projetos)
    expect(junta.estado.uso).toBe(tela.estado.uso)
    expect(junta.estado.sessoes[0]).toBe(tela.estado.sessoes[0])
    expect(junta.estado.sessoes[2]).toBe(tela.estado.sessoes[2])
    expect(junta.estado.sessoes[1]).not.toBe(tela.estado.sessoes[1])
    // Nada mais mudou: nada sai.
    expect(envio.mudanca({ ...depois, agora: 3 } as unknown as Estado)).toBeNull()
  })

  it('o consumo de uma task vai sozinho; o uso que some não volta pelo consumo', () => {
    const envio = criarEnvioPorPartes()
    const e = estadoInicial()
    let tela = structuredClone(envio.inteiro(e as unknown as Estado).naTela)
    const comConsumo = structuredClone(e)
    ;((comConsumo.uso as Registro).tasks as Registro)['P-1/b'] = consumo(99)
    const saida = envio.mudanca(comConsumo as unknown as Estado)
    expect(saida?.mudanca.campos).toEqual({})
    expect(saida?.mudanca.consumo).toEqual({ itens: { 'P-1/b': consumo(99) }, removidos: [] })
    tela = juntarMudanca(tela, structuredClone(saida!.mudanca)) as EstadoNaTela
    expect(tela.estado).toEqual(comConsumo)
    // O uso sai do estado: some da tela, mesmo com o consumo saindo junto.
    const semUso = structuredClone(comConsumo)
    delete semUso.uso
    const saiu = envio.mudanca(semUso as unknown as Estado)
    expect(saiu?.mudanca.removidos).toEqual(['uso'])
    expect(saiu?.mudanca.consumo?.removidos.sort()).toEqual(['P-1/a', 'P-1/b'])
    tela = juntarMudanca(tela, structuredClone(saiu!.mudanca)) as EstadoNaTela
    expect(tela.estado).toEqual(semUso)
    expect(tela.estado).not.toHaveProperty('uso')
  })

  it('versões: mudança velha é ignorada, buraco pede o estado inteiro, e o inteiro é a base na versão atual', () => {
    const envio = criarEnvioPorPartes()
    let e = estadoInicial()
    // Antes de a tela pedir nada, a primeira mudança traz tudo (desde 0) e serve sozinha.
    const primeira = envio.mudanca(e as unknown as Estado)!.mudanca
    expect(primeira.desde).toBe(0)
    const tela = juntarMudanca(null, structuredClone(primeira)) as EstadoNaTela
    expect(tela.estado).toEqual(e)

    const mudar1 = (titulo: string) => {
      e = structuredClone(e)
      ;(e.tasks as Registro[])[0].titulo = titulo
      return envio.mudanca(e as unknown as Estado)!.mudanca
    }
    const m2 = mudar1('dois')
    const m3 = mudar1('três')
    // Perdeu a 2: a 3 não fecha com o que a tela tem.
    expect(juntarMudanca(tela, m3)).toBe('pedir-inteiro')
    // Sem nada, uma mudança que não é desde 0 também pede o inteiro.
    expect(juntarMudanca(null, m3)).toBe('pedir-inteiro')
    // A tela pede o inteiro: nada estava pendente, e ele vem na versão da última mudança; as mudanças de até ela
    // chegam depois e são ignoradas.
    const pedido = envio.inteiro(e as unknown as Estado)
    expect(pedido.pendente).toBeNull()
    const inteiro = structuredClone(pedido.naTela)
    expect(inteiro.versao).toBe(m3.versao)
    expect(juntarMudanca(inteiro, m2)).toBe('ignorar')
    expect(juntarMudanca(inteiro, m3)).toBe('ignorar')
    const m5 = mudar1('cinco')
    expect(m5.desde).toBe(inteiro.versao)
    const junta = juntarMudanca(inteiro, structuredClone(m5)) as EstadoNaTela
    expect((junta.estado.tasks[0] as unknown as Registro).titulo).toBe('cinco')
    expect(junta.estado).toEqual(e)
  })

  it('o inteiro não tira de sequência a tela que já está em dia: o pendente sai antes e fecha com ela', () => {
    const envio = criarEnvioPorPartes()
    let e = estadoInicial()
    let tela = structuredClone(envio.inteiro(e as unknown as Estado).naTela)
    // Uma mudança que ainda não saiu (o ritmo ou a janela escondida a segurou), e outro chamador pede o inteiro.
    e = structuredClone(e)
    ;(e.sessoes as Registro[])[0].estado = 'done'
    const pedido = envio.inteiro(e as unknown as Estado)
    expect(pedido.bytes).toBeGreaterThan(JSON.stringify(e).length / 2)
    // O pendente fecha com a tela, que fica na mesma versão do inteiro, sem pedir nada.
    expect(pedido.pendente?.mudanca.desde).toBe(tela.versao)
    expect(pedido.pendente?.mudanca.listas).toEqual({ sessoes: { itens: [(e.sessoes as Registro[])[0]] } })
    tela = juntarMudanca(tela, structuredClone(pedido.pendente!.mudanca)) as EstadoNaTela
    expect(tela.estado).toEqual(e)
    expect(tela.versao).toBe(pedido.naTela.versao)
    const outro = structuredClone(pedido.naTela)
    expect(outro.estado).toEqual(e)
    // A mudança seguinte fecha com os dois.
    e = structuredClone(e)
    ;(e.tasks as Registro[])[1].titulo = 'depois'
    const m = envio.mudanca(e as unknown as Estado)!.mudanca
    for (const base of [tela, outro]) expect((juntarMudanca(base, structuredClone(m)) as EstadoNaTela).estado).toEqual(e)
    // Pedir de novo sem nada mudado não manda nada nem muda a versão.
    const deNovo = envio.inteiro(e as unknown as Estado)
    expect(deNovo.pendente).toBeNull()
    expect(deNovo.naTela.versao).toBe(m.versao)
  })

  it('a mudança que cita um item que a tela não tem pede o estado inteiro', () => {
    const envio = criarEnvioPorPartes()
    const e = estadoInicial()
    const tela = structuredClone(envio.inteiro(e as unknown as Estado).naTela)
    const quebrada: MudancaDoEstado = { versao: tela.versao + 1, desde: tela.versao, agora: 9, campos: {}, removidos: [], listas: { tasks: { itens: [], chaves: ['P-1/a', 'P-1/zz'] } } }
    expect(juntarMudanca(tela, quebrada)).toBe('pedir-inteiro')
  })
})
