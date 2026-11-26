import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TerminalNoServico } from '../../../servico/protocolo'
import { type DepsDaTroca, criarTroca, esperarATroca, perguntaDaTroca, retomarAoAbrir } from './troca'

const vivo = (id: string, v = true): TerminalNoServico => ({ id, pid: 100, vivo: v, cols: 100, rows: 30, abertoEm: 1, saiuEm: v ? null : 2, codigo: v ? null : 0 })

/** Um serviço anterior falso, com os terminais dele e o processo; registra a ordem dos passos. */
function cenario(opcoes: { situacao?: string; anterior?: boolean; terminais?: string[]; confirma?: boolean; encerraTudo?: boolean; processoMorre?: boolean; verificado?: boolean } = {}) {
  const passos: string[] = []
  let terminais = (opcoes.terminais ?? ['T-1', 'T-2']).map((id) => vivo(id))
  let pidVivo = true
  let servico = { situacao: opcoes.situacao ?? 'ligado', anterior: opcoes.anterior ?? true, pid: 77 as number | null, iniciadoEm: 5 as number | null }
  const perguntas: string[] = []
  const mudancas: [boolean, string | null][] = []
  const deps: DepsDaTroca = {
    servico: () => servico,
    listar: async () => terminais,
    encerrarTodos: async () => {
      passos.push('encerrarTodos')
      const n = terminais.filter((t) => t.vivo).length
      if (opcoes.encerraTudo !== false) terminais = terminais.map((t) => ({ ...t, vivo: false }))
      return n
    },
    soltar: () => passos.push('soltar'),
    encerrarProcesso: async (pid) => {
      passos.push(`encerrarProcesso ${pid}`)
      if (opcoes.processoMorre !== false) pidVivo = false
      return opcoes.verificado ?? true
    },
    pidVivo: () => pidVivo,
    apagarVivo: async (pid) => void passos.push(`apagarVivo ${pid}`),
    procurarDeNovo: async () => {
      passos.push('procurarDeNovo')
      if (!pidVivo) servico = { situacao: 'ligado', anterior: false, pid: 88, iniciadoEm: 9 }
    },
    sessoes: () => ({ prepararTroca: () => (passos.push('prepararTroca'), []), desfazerTroca: () => void passos.push('desfazerTroca') }),
    descrever: (l) => l.map((t) => ({ id: t.id, titulo: `título ${t.id}`, trabalhando: t.id === 'T-1' })),
    confirmar: async (p) => {
      perguntas.push(p.mensagem)
      return opcoes.confirma ?? true
    },
    aoMudar: (trocando, motivo) => void mudancas.push([trocando, motivo]),
    pausa: async () => undefined
  }
  return { troca: criarTroca(deps), passos, perguntas, mudancas, deps }
}

afterEach(() => vi.useRealTimers())

describe('"Trocar para o serviço novo" (U4, D-020)', () => {
  it('manual: pergunta, marca, encerra os terminais, encerra o serviço anterior e procura de novo (o desta versão sobe)', async () => {
    const c = cenario()
    expect(await c.troca.trocar()).toEqual({ ok: true, motivo: null, comecou: true })
    expect(c.perguntas).toEqual(['Trocar para o serviço de terminais desta versão encerra 2 terminais do serviço anterior (1 com agente trabalhando).'])
    expect(c.passos).toEqual(['prepararTroca', 'encerrarTodos', 'soltar', 'encerrarProcesso 77', 'apagarVivo 77', 'procurarDeNovo'])
    expect(c.mudancas).toEqual([
      [true, expect.stringMatching(/trocando para o serviço de terminais desta versão/)],
      [false, null]
    ])
  })

  it('"Agora não": nada muda', async () => {
    const c = cenario({ confirma: false })
    expect(await c.troca.trocar()).toEqual({ ok: false, motivo: null, comecou: false })
    expect(c.passos).toEqual([])
    expect(c.mudancas).toEqual([])
  })

  it('serviço já desta versão (ou ausente, ou sem resposta): recusa sem efeito', async () => {
    for (const s of [{ situacao: 'ligado', anterior: false }, { situacao: 'ausente', anterior: false }, { situacao: 'inalcancavel', anterior: false }]) {
      const c = cenario(s)
      expect(await c.troca.trocar()).toEqual({ ok: false, motivo: 'o serviço de terminais já é o desta versão', comecou: false })
      expect(c.passos).toEqual([])
    }
  })

  it('serviço de outro protocolo (D-009 a): a pergunta é a do serviço antigo, e as sessões não são marcadas de novo (já estão)', async () => {
    const c = cenario({ situacao: 'outra-versao', anterior: false })
    expect(await c.troca.trocar()).toEqual({ ok: true, motivo: null, comecou: true })
    expect(c.perguntas).toEqual(['Encerrar os 2 terminais do serviço de terminais de outra versão?'])
    expect(c.passos).toEqual(['encerrarTodos', 'soltar', 'encerrarProcesso 77', 'apagarVivo 77', 'procurarDeNovo'])
  })

  it('um terminal que não encerra: a troca para, desfaz a marca e o serviço anterior fica', async () => {
    const c = cenario({ encerraTudo: false })
    const r = await c.troca.trocar()
    expect(r).toEqual({ ok: false, motivo: 'o serviço anterior não encerrou todos os terminais; os que seguem vivos continuam nele', comecou: true })
    expect(c.passos.filter((p) => p === 'encerrarTodos')).toHaveLength(3)
    expect(c.passos).toContain('desfazerTroca')
    expect(c.passos).not.toContain('soltar')
    expect(c.passos.at(-1)).toBe('procurarDeNovo')
    expect(c.mudancas.at(-1)).toEqual([false, r.motivo])
  })

  it('o processo não é confirmado como o serviço desta pasta: não mata; espera ele sair sozinho, e sem sair, diz', async () => {
    const c = cenario({ verificado: false, processoMorre: false })
    // Mesmo protocolo: o procurarDeNovo readota o anterior e as encerradas voltam nele na hora (revisão, achado 9).
    expect(await c.troca.trocar()).toEqual({ ok: false, motivo: 'o serviço anterior não saiu; os terminais dele foram encerrados e voltaram nele, por --resume', comecou: true })
    const outra = cenario({ situacao: 'outra-versao', anterior: false, verificado: false, processoMorre: false })
    expect((await outra.troca.trocar()).motivo).toBe('o serviço de outra versão não saiu; os terminais dele foram encerrados e voltam quando ele sair')
    expect(c.passos).not.toContain('apagarVivo 77')
    expect(c.passos.at(-1)).toBe('procurarDeNovo')
  })

  it('o portão (`aposentando`) fecha no "Trocar agora" e só abre depois do procurarDeNovo; uma segunda troca é recusada', async () => {
    const c = cenario()
    let liberar: () => void = () => undefined
    let portaoNaConfirmacao: Promise<void> | null = null
    const confirmar = c.deps.confirmar
    c.deps.confirmar = async (p) => {
      const r = await confirmar(p)
      // Ainda na pergunta: nada fechado.
      portaoNaConfirmacao = c.troca.aposentando()
      return r
    }
    c.deps.procurarDeNovo = () => new Promise((r) => (liberar = () => r()))
    const p = c.troca.trocar()
    await vi.waitFor(() => expect(c.troca.aposentando()).not.toBeNull())
    expect(portaoNaConfirmacao).toBeNull()
    expect(await c.troca.trocar()).toEqual({ ok: false, motivo: 'a troca de serviço já está em andamento', comecou: false })
    // O serviço anterior já saiu, mas o procurarDeNovo não terminou: quem espera segue esperando.
    await vi.waitFor(() => expect(c.passos).toContain('apagarVivo 77'))
    let abriu = false
    void esperarATroca(c.troca).then(() => (abriu = true))
    await new Promise((r) => setTimeout(r, 20))
    expect(abriu).toBe(false)
    liberar()
    expect((await p).ok).toBe(true)
    await vi.waitFor(() => expect(abriu).toBe(true))
    expect(c.troca.aposentando()).toBeNull()
    expect(c.troca.emCurso()).toBe(false)
  })

  it('a conexão com o anterior cai no meio (revisão, achado 2): a troca não espera a si mesma e solta tudo', async () => {
    // O processo do anterior segue vivo e mudo: para aqui, desfaz a marca, procura de novo e abre o portão.
    const mudo = cenario()
    mudo.deps.encerrarTodos = async () => {
      throw new Error('a conexão com o serviço de terminais caiu')
    }
    mudo.deps.listar = vi.fn().mockResolvedValueOnce([vivo('T-1')]).mockRejectedValue(new Error('sem conexão com o serviço de terminais'))
    const r = await Promise.race([mudo.troca.trocar(), new Promise((res) => setTimeout(() => res('SEM RESPOSTA'), 2_000))])
    expect(r).toEqual({ ok: false, motivo: 'o app perdeu o contato com o serviço anterior no meio da troca; os terminais que seguem vivos continuam nele', comecou: true })
    expect(mudo.passos).toEqual(['prepararTroca', 'desfazerTroca', 'procurarDeNovo'])
    expect(mudo.troca.emCurso()).toBe(false)
    expect(mudo.troca.aposentando()).toBeNull()
    expect(mudo.mudancas.at(-1)?.[0]).toBe(false)
    // O processo do anterior morreu junto: os terminais dele foram com ele (e saíram com a marca de volta); segue.
    const morreu = cenario()
    morreu.deps.listar = vi.fn().mockResolvedValueOnce([vivo('T-1')]).mockRejectedValue(new Error('sem conexão com o serviço de terminais'))
    morreu.deps.encerrarTodos = async () => {
      morreu.deps.pidVivo = () => false
      throw new Error('a conexão com o serviço de terminais caiu')
    }
    expect(await morreu.troca.trocar()).toEqual({ ok: true, motivo: null, comecou: true })
    expect(morreu.passos).toEqual(['prepararTroca', 'soltar', 'apagarVivo 77', 'procurarDeNovo'])
  })

  it('um erro no meio (ou no procurarDeNovo) não deixa a troca, o portão nem o "trocando" presos', async () => {
    const c = cenario()
    c.deps.soltar = () => {
      throw new Error('falha inesperada')
    }
    const r = await c.troca.trocar()
    expect(r).toMatchObject({ ok: false, comecou: true, motivo: 'a troca de serviço parou: falha inesperada' })
    expect(c.passos).toContain('desfazerTroca')
    expect(c.troca.emCurso()).toBe(false)
    expect(c.troca.aposentando()).toBeNull()
    const d = cenario()
    d.deps.procurarDeNovo = async () => {
      throw new Error('o pipe sumiu')
    }
    expect((await d.troca.trocar()).ok).toBe(true)
    expect(d.mudancas.at(-1)).toEqual([false, 'procurar o serviço de novo falhou: o pipe sumiu'])
    expect(d.troca.aposentando()).toBeNull()
  })

  it('automática: só com o serviço anterior sem terminal vivo; sem perguntar; uma tentativa por serviço', async () => {
    vi.useFakeTimers()
    const cheio = cenario()
    cheio.troca.avaliar(() => true, 10)
    await vi.advanceTimersByTimeAsync(20)
    // Sem terminal deste app, mas o serviço lista dois vivos (órfãos): não troca agora. Não conta como tentada (decisão 4
    // do slice): a próxima avaliação confere de novo, e só a troca que começa marca o serviço.
    expect(cheio.passos).toEqual([])
    cheio.troca.avaliar(() => true, 10)
    await vi.advanceTimersByTimeAsync(20)
    expect(cheio.passos).toEqual([])

    const vazio = cenario({ terminais: [] })
    vazio.troca.avaliar(() => false, 10)
    await vi.advanceTimersByTimeAsync(20)
    expect(vazio.passos).toEqual([])
    vazio.troca.avaliar(() => true, 10)
    await vi.advanceTimersByTimeAsync(20)
    await vi.waitFor(() => expect(vazio.passos.at(-1)).toBe('procurarDeNovo'))
    expect(vazio.perguntas).toEqual([])
    expect(vazio.passos).toEqual(['soltar', 'encerrarProcesso 77', 'apagarVivo 77', 'procurarDeNovo'])
  })

  it('uma tentativa por serviço: a automática que começou e não tirou o serviço não se repete nele (revisão, achado 6)', async () => {
    vi.useFakeTimers()
    const c = cenario({ terminais: [], verificado: false, processoMorre: false })
    c.troca.avaliar(() => true, 10)
    await vi.advanceTimersByTimeAsync(20)
    await vi.waitFor(() => expect(c.passos.at(-1)).toBe('procurarDeNovo'))
    const depoisDaPrimeira = [...c.passos]
    expect(depoisDaPrimeira).toEqual(['soltar', 'encerrarProcesso 77', 'procurarDeNovo'])
    expect(c.troca.cabeSozinha(() => true)).toBe(false)
    c.troca.avaliar(() => true, 10)
    await vi.advanceTimersByTimeAsync(50)
    expect(c.passos).toEqual(depoisDaPrimeira)
  })

  it('com a preferência "app", a pergunta diz que as sessões voltam dentro do app (revisão, achado 9)', () => {
    const t = [{ id: 'T-1', titulo: 'a', trabalhando: false }]
    expect(perguntaDaTroca(t, false, 'app').detalhe).toContain('voltam sozinhos por --resume, parados, dentro do app')
    expect(perguntaDaTroca(t, false, 'app').detalhe).not.toContain('passam a abrir no serviço desta versão')
    expect(perguntaDaTroca(t, true, 'app').detalhe).toContain('dentro do app')
    expect(perguntaDaTroca(t, false).detalhe).toContain('no serviço desta versão')
  })

  it('a pergunta lista os terminais e corta em 12', () => {
    const muitos = Array.from({ length: 14 }, (_, i) => ({ id: `T-${i}`, titulo: `t${i}`, trabalhando: false }))
    const p = perguntaDaTroca(muitos, false)
    expect(p.detalhe).toContain('• t11\n• e mais 2')
    expect(p.botoes).toEqual(['Trocar agora', 'Agora não'])
    expect(perguntaDaTroca(muitos.slice(0, 1), true)).toMatchObject({ mensagem: 'Encerrar o terminal do serviço de terminais de outra versão?', botoes: ['Encerrar os terminais do serviço antigo', 'Deixar'] })
  })
})

describe('ao abrir: a troca automática antes da retomada (revisão da U4, achado 5)', () => {
  /** Uma troca falsa cuja troca, quando começa, retoma no fim (como o procurarDeNovo de index.ts). */
  function aoAbrir(o: { cabe: boolean; comecou: boolean; ligado?: boolean }) {
    const retomadas: string[] = []
    let trocas = 0
    const retomar = async () => void retomadas.push('retomar')
    const troca = {
      cabeSozinha: () => o.cabe,
      trocar: async () => {
        trocas += 1
        if (o.comecou) await retomar()
        return { ok: o.comecou, motivo: null, comecou: o.comecou }
      }
    }
    return { run: () => retomarAoAbrir({ troca, servicoLigado: o.ligado ?? true, semTerminaisNoApp: () => true, retomar }), retomadas, trocas: () => trocas }
  }

  it('serviço anterior vazio: a troca primeiro; as sessões voltam uma vez, pela troca', async () => {
    const a = aoAbrir({ cabe: true, comecou: true })
    expect(await a.run()).toBe('pela-troca')
    expect(a.retomadas).toEqual(['retomar'])
    expect(a.trocas()).toBe(1)
  })

  it('a troca não começou (havia terminal vivo listado): a retomada de sempre, uma vez', async () => {
    const a = aoAbrir({ cabe: true, comecou: false })
    expect(await a.run()).toBe('retomada')
    expect(a.retomadas).toEqual(['retomar'])
  })

  it('sem troca que caiba, ou serviço não ligado (outro protocolo: a caixa dele cuida): só a retomada', async () => {
    for (const o of [{ cabe: false, comecou: true }, { cabe: true, comecou: true, ligado: false }]) {
      const a = aoAbrir(o)
      expect(await a.run()).toBe('retomada')
      expect(a.retomadas).toEqual(['retomar'])
      expect(a.trocas()).toBe(0)
    }
  })
})

describe('o fim da troca (revisão final, A4)', () => {
  it('fim() resolve quando a troca em curso termina; sem troca, na hora', async () => {
    const c = cenario()
    await c.troca.fim()
    let liberar: () => void = () => undefined
    c.deps.procurarDeNovo = () => new Promise((r) => (liberar = () => r()))
    const t = c.troca.trocar()
    let acabou = false
    void c.troca.fim().then(() => (acabou = true))
    await vi.waitFor(() => expect(c.passos).toContain('apagarVivo 77'))
    expect(acabou).toBe(false)
    liberar()
    await t
    await vi.waitFor(() => expect(acabou).toBe(true))
  })
})
