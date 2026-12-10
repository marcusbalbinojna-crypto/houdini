import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PedidoDeAprovacao } from '@shared/computer'
import { PRAZO_DO_CARTAO_MS, type QuemPede, criarAprovacoes } from './aprovacoes'

const CONVERSA = 'r1/C-1a2b3c'
const orquestrador: QuemPede = { chave: CONVERSA, sessao: 'T-0000000a', quem: 'Orquestrador da conversa C-1a2b3c', dona: 'T-0000000a', programada: null }
const worker: QuemPede = { chave: CONVERSA, sessao: 'T-0000000b', quem: 'Worker Preencher planilha da conversa C-1a2b3c', dona: 'T-0000000a', programada: null }
const outraConversa: QuemPede = { chave: 'r1/C-ffffff', sessao: 'T-0000000c', quem: 'Orquestrador da conversa C-ffffff', dona: 'T-0000000c', programada: null }
const excel = { executavel: 'excel', nome: 'Microsoft Excel', caminho: 'C:\\Program Files\\Microsoft Office\\EXCEL.EXE' }
const notepad = { executavel: 'notepad', nome: 'Bloco de Notas', caminho: 'C:\\Windows\\notepad.exe' }
const onde = { janela: 'Pasta1 - Excel', ferramenta: 'get_app_state' }

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function montar(o: { sempre?: (app: { executavel: string }) => Promise<string | null>; lista?: string[] } = {}) {
  const abertos: PedidoDeAprovacao[] = []
  let mudancas = 0
  const a = criarAprovacoes({
    aoAbrir: (p) => abertos.push(p),
    aoMudar: () => {
      mudancas += 1
    },
    semprePermitir: o.sempre,
    appsDaProgramada: (p) => (p === 'P-1a2b3c' ? (o.lista ?? []) : [])
  })
  return { a, abertos, mudancas: () => mudancas }
}

describe('aprovação por app, por conversa (C5)', () => {
  it('Permitir: o cartão abre uma vez, responde permitido com a lista da chave, e o segundo uso não pede cartão', async () => {
    const m = montar()
    const pedido = m.a.pedir(orquestrador, excel, onde)
    expect(m.abertos).toHaveLength(1)
    const cartao = m.a.pendentes()[0]
    expect(cartao).toMatchObject({ tipo: 'conversa', chave: CONVERSA, sessao: orquestrador.sessao, quem: orquestrador.quem, dona: orquestrador.dona, janela: 'Pasta1 - Excel', app: excel })
    expect(await m.a.responder(cartao.id, 'permitir')).toEqual({ ok: true, motivo: null })
    expect(await pedido).toEqual({ decisao: 'permitido', aprovados: ['excel'] })
    expect(m.a.pendentes()).toEqual([])
    expect(await m.a.pedir(orquestrador, excel, onde)).toEqual({ decisao: 'permitido', aprovados: ['excel'] })
    expect(m.abertos).toHaveLength(1)
  })

  it('Negar: "negado", sem entrar na chave; o próximo pedido abre outro cartão', async () => {
    const m = montar()
    const pedido = m.a.pedir(orquestrador, notepad, onde)
    await m.a.responder(m.a.pendentes()[0].id, 'negar')
    expect(await pedido).toEqual({ decisao: 'negado', aprovados: [] })
    void m.a.pedir(orquestrador, notepad, onde)
    expect(m.abertos).toHaveLength(2)
  })

  it('AT-C07: sem resposta em 5 min conta como negado ("sem-resposta") e o cartão some', async () => {
    const m = montar()
    const pedido = m.a.pedir(orquestrador, excel, onde)
    vi.advanceTimersByTime(PRAZO_DO_CARTAO_MS - 1)
    expect(m.a.pendentes()).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(await pedido).toEqual({ decisao: 'sem-resposta', aprovados: [] })
    expect(m.a.pendentes()).toEqual([])
    expect((await m.a.responder('A-00000000', 'permitir')).ok).toBe(false)
  })

  it('o mesmo app na mesma chave espera o mesmo cartão; outra chave abre o dela', async () => {
    const m = montar()
    const primeiro = m.a.pedir(orquestrador, excel, onde)
    const segundo = m.a.pedir(worker, excel, { janela: null, ferramenta: 'screen_click' })
    const outra = m.a.pedir(outraConversa, excel, onde)
    expect(m.abertos).toHaveLength(2)
    await m.a.responder(m.abertos[0].id, 'permitir')
    expect(await primeiro).toMatchObject({ decisao: 'permitido' })
    expect(await segundo).toMatchObject({ decisao: 'permitido' })
    expect(m.a.pendentes().map((p) => p.chave)).toEqual(['r1/C-ffffff'])
    await m.a.responder(m.abertos[1].id, 'negar')
    expect(await outra).toMatchObject({ decisao: 'negado' })
  })

  it('C7: a aprovação do worker vale para o orquestrador da mesma conversa, e a do orquestrador para o worker', async () => {
    const m = montar()
    const doWorker = m.a.pedir(worker, excel, onde)
    expect(m.a.pendentes()[0].quem).toBe('Worker Preencher planilha da conversa C-1a2b3c')
    await m.a.responder(m.a.pendentes()[0].id, 'permitir')
    await doWorker
    expect(await m.a.pedir(orquestrador, excel, onde)).toMatchObject({ decisao: 'permitido' })
    const doOrquestrador = m.a.pedir(orquestrador, notepad, onde)
    await m.a.responder(m.a.pendentes()[0].id, 'permitir')
    await doOrquestrador
    expect(await m.a.pedir(worker, notepad, onde)).toEqual({ decisao: 'permitido', aprovados: ['excel', 'notepad'] })
    expect(m.abertos).toHaveLength(2)
    // Outra conversa não herda.
    void m.a.pedir(outraConversa, excel, onde)
    expect(m.abertos).toHaveLength(3)
  })

  it('C6: Sempre permitir grava na lista e responde permitido sem entrar na chave; a recusa deixa o cartão aberto', async () => {
    const gravados: string[] = []
    const m = montar({
      sempre: async (app) => {
        if (app.executavel === 'regedit') return 'regedit está na lista negada'
        gravados.push(app.executavel)
        return null
      }
    })
    const pedido = m.a.pedir(orquestrador, excel, onde)
    expect(await m.a.responder(m.a.pendentes()[0].id, 'sempre')).toEqual({ ok: true, motivo: null })
    expect(await pedido).toEqual({ decisao: 'permitido', aprovados: [] })
    expect(gravados).toEqual(['excel'])
    // Não entrou na chave: a lista "Sempre permitir" é quem vale (AT-C08, tirar da lista volta a pedir).
    expect(m.a.aprovados(CONVERSA)).toEqual([])
    void m.a.pedir(orquestrador, { executavel: 'regedit', nome: 'Editor do Registro', caminho: null }, onde)
    const cartao = m.a.pendentes()[0]
    expect(await m.a.responder(cartao.id, 'sempre')).toEqual({ ok: false, motivo: 'regedit está na lista negada' })
    expect(m.a.pendentes()).toHaveLength(1)
  })

  it('a conexão do pedido fechou: sai da espera; sem ninguém esperando, o cartão some', async () => {
    const m = montar()
    const c1 = new AbortController()
    const c2 = new AbortController()
    const p1 = m.a.pedir(orquestrador, excel, onde, c1.signal)
    const p2 = m.a.pedir(worker, excel, onde, c2.signal)
    c1.abort()
    expect(await p1).toMatchObject({ decisao: 'sem-resposta' })
    expect(m.a.pendentes()).toHaveLength(1)
    c2.abort()
    await p2
    expect(m.a.pendentes()).toEqual([])
  })

  it('C10: parar a sessão responde "parado" aos pedidos dela; parar tudo responde a todos', async () => {
    const m = montar()
    const doWorker = m.a.pedir(worker, excel, onde)
    const doOrquestrador = m.a.pedir(orquestrador, excel, onde)
    const outra = m.a.pedir(outraConversa, notepad, onde)
    m.a.parar(worker.sessao)
    expect(await doWorker).toMatchObject({ decisao: 'parado' })
    expect(m.a.pendentes()).toHaveLength(2)
    m.a.parar(null)
    expect(await doOrquestrador).toMatchObject({ decisao: 'parado' })
    expect(await outra).toMatchObject({ decisao: 'parado' })
    expect(m.a.pendentes()).toEqual([])
  })

  it('T11: a Tarefa usa a lista da programada, sem cartão: fora dela, "fora-da-lista"', async () => {
    const m = montar({ lista: ['calc'] })
    const tarefa: QuemPede = { chave: 'programada:P-1a2b3c', sessao: 'T-0000000d', quem: 'Tarefa: Somar', dona: 'T-0000000d', programada: 'P-1a2b3c' }
    expect(await m.a.pedir(tarefa, { executavel: 'calc', nome: 'Calculadora', caminho: null }, onde)).toEqual({ decisao: 'permitido', aprovados: ['calc'] })
    expect(await m.a.pedir(tarefa, excel, onde)).toEqual({ decisao: 'fora-da-lista', aprovados: ['calc'] })
    expect(m.abertos).toEqual([])
    expect(m.a.pendentes()).toEqual([])
  })

  it('o ícone chega depois e entra no cartão (S2)', () => {
    const m = montar()
    void m.a.pedir(orquestrador, excel, onde)
    const antes = m.mudancas()
    m.a.mudarIcone(m.a.pendentes()[0].id, 'data:image/png;base64,AAAA')
    expect(m.a.pendentes()[0].icone).toBe('data:image/png;base64,AAAA')
    expect(m.mudancas()).toBe(antes + 1)
  })
})
