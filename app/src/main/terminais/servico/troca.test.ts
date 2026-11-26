import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TerminalNoServico } from '../../../servico/protocolo'
import { type DepsDaTroca, criarTroca, perguntaDaTroca } from './troca'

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
    expect(await c.troca.trocar()).toEqual({ ok: true, motivo: null })
    expect(c.perguntas).toEqual(['Trocar para o serviço de terminais desta versão encerra 2 terminais do serviço anterior (1 com agente trabalhando).'])
    expect(c.passos).toEqual(['prepararTroca', 'encerrarTodos', 'soltar', 'encerrarProcesso 77', 'apagarVivo 77', 'procurarDeNovo'])
    expect(c.mudancas).toEqual([
      [true, expect.stringMatching(/trocando para o serviço de terminais desta versão/)],
      [false, null]
    ])
  })

  it('"Agora não": nada muda', async () => {
    const c = cenario({ confirma: false })
    expect(await c.troca.trocar()).toEqual({ ok: false, motivo: null })
    expect(c.passos).toEqual([])
    expect(c.mudancas).toEqual([])
  })

  it('serviço já desta versão (ou ausente, ou sem resposta): recusa sem efeito', async () => {
    for (const s of [{ situacao: 'ligado', anterior: false }, { situacao: 'ausente', anterior: false }, { situacao: 'inalcancavel', anterior: false }]) {
      const c = cenario(s)
      expect(await c.troca.trocar()).toEqual({ ok: false, motivo: 'o serviço de terminais já é o desta versão' })
      expect(c.passos).toEqual([])
    }
  })

  it('serviço de outro protocolo (D-009 a): a pergunta é a do serviço antigo, e as sessões não são marcadas de novo (já estão)', async () => {
    const c = cenario({ situacao: 'outra-versao', anterior: false })
    expect(await c.troca.trocar()).toEqual({ ok: true, motivo: null })
    expect(c.perguntas).toEqual(['Encerrar os 2 terminais do serviço de terminais de outra versão?'])
    expect(c.passos).toEqual(['encerrarTodos', 'soltar', 'encerrarProcesso 77', 'apagarVivo 77', 'procurarDeNovo'])
  })

  it('um terminal que não encerra: a troca para, desfaz a marca e o serviço anterior fica', async () => {
    const c = cenario({ encerraTudo: false })
    const r = await c.troca.trocar()
    expect(r).toEqual({ ok: false, motivo: 'o serviço anterior não encerrou todos os terminais; os que seguem vivos continuam nele' })
    expect(c.passos.filter((p) => p === 'encerrarTodos')).toHaveLength(3)
    expect(c.passos).toContain('desfazerTroca')
    expect(c.passos).not.toContain('soltar')
    expect(c.passos.at(-1)).toBe('procurarDeNovo')
    expect(c.mudancas.at(-1)).toEqual([false, r.motivo])
  })

  it('o processo não é confirmado como o serviço desta pasta: não mata; espera ele sair sozinho, e sem sair, diz', async () => {
    const c = cenario({ verificado: false, processoMorre: false })
    expect(await c.troca.trocar()).toEqual({ ok: false, motivo: 'o serviço anterior não saiu; os terminais dele foram encerrados e voltam quando ele sair' })
    expect(c.passos).not.toContain('apagarVivo 77')
    expect(c.passos.at(-1)).toBe('procurarDeNovo')
  })

  it('enquanto o anterior sai, quem precisa de serviço espera por `aposentando`; uma segunda troca é recusada', async () => {
    const c = cenario()
    let liberar: () => void = () => undefined
    c.deps.encerrarProcesso = () => new Promise((r) => (liberar = () => r(true)))
    c.deps.pidVivo = () => false
    const p = c.troca.trocar()
    await vi.waitFor(() => expect(c.troca.aposentando()).not.toBeNull())
    expect(await c.troca.trocar()).toEqual({ ok: false, motivo: 'a troca de serviço já está em andamento' })
    liberar()
    expect((await p).ok).toBe(true)
    expect(c.troca.aposentando()).toBeNull()
  })

  it('automática: só com o serviço anterior sem terminal vivo; sem perguntar; uma tentativa por serviço', async () => {
    vi.useFakeTimers()
    const cheio = cenario()
    cheio.troca.avaliar(() => true, 10)
    await vi.advanceTimersByTimeAsync(20)
    // Sem terminal deste app, mas o serviço lista dois vivos (órfãos): não troca, e não tenta de novo nesse serviço.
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

  it('a pergunta lista os terminais e corta em 12', () => {
    const muitos = Array.from({ length: 14 }, (_, i) => ({ id: `T-${i}`, titulo: `t${i}`, trabalhando: false }))
    const p = perguntaDaTroca(muitos, false)
    expect(p.detalhe).toContain('• t11\n• e mais 2')
    expect(p.botoes).toEqual(['Trocar agora', 'Agora não'])
    expect(perguntaDaTroca(muitos.slice(0, 1), true)).toMatchObject({ mensagem: 'Encerrar o terminal do serviço de terminais de outra versão?', botoes: ['Encerrar os terminais do serviço antigo', 'Deixar'] })
  })
})
