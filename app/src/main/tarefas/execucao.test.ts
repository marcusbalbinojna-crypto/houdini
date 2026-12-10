import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EstadoSessao } from '@shared/protocolo'
import { type DadosDaProgramada, type Disparo, MOTIVO_SEM_RESULTADO, MOTIVO_TELA_BLOQUEADA, type Programada } from '@shared/tarefas'
import { type Armazem, criarArmazem, novoIdDoDisparo } from './armazem'
import { MOTIVO_DO_SAIR, MOTIVO_SESSAO_ENCERRADA, type SituacaoDaSessaoDaTarefa, criarExecucao } from './execucao'
import type { AvisoDaTarefa, Temporizador } from './relogio'

let pasta: string
let relogio: number
let armazem: Armazem

const dados = (extra: Partial<DadosDaProgramada> = {}): DadosDaProgramada => ({
  nome: 'Downloads novos',
  pedido: 'Liste',
  projetoId: 'P-x',
  horario: '0 8 * * *',
  gasto: 'padrao',
  ativa: true,
  computerUse: false,
  apps: [],
  atalhosDeSistema: false,
  tempoMaximoMin: 5,
  ...extra
})

function montar(opcoes: { abrir?: () => string } = {}) {
  const avisos: AvisoDaTarefa[] = []
  const encerradas: string[] = []
  const situacoes = new Map<string, SituacaoDaSessaoDaTarefa>()
  const eventos: string[] = []
  let timer: { fn: () => void; em: number } | null = null
  const temporizador: Temporizador = {
    setTimeout: (fn, ms) => (timer = { fn, em: relogio + ms }),
    clearTimeout: (a) => {
      if (a === timer) timer = null
    }
  }
  const sessoes = {
    abrir: opcoes.abrir ?? (() => 'T-0a1b2c3d'),
    situacao: (id: string) => situacoes.get(id) ?? null,
    encerrar: (id: string) => {
      encerradas.push(id)
      const s = situacoes.get(id)
      if (s) situacoes.set(id, { ...s, viva: false })
    }
  }
  const ex = criarExecucao({
    armazem,
    sessoes: () => sessoes,
    agora: () => relogio,
    temporizador,
    notificar: (a) => avisos.push(a),
    aoComecar: (p) => eventos.push(`comecou ${p}`),
    aoTerminar: (p) => eventos.push(`terminou ${p}`)
  })
  /** A sessão muda (um gancho chegou) e o motor avisa a execução. */
  const sessao = (estado: EstadoSessao, ultimaMensagem = '', extra: Partial<SituacaoDaSessaoDaTarefa> = {}) => {
    situacoes.set('T-0a1b2c3d', { viva: true, digitou: false, ...situacoes.get('T-0a1b2c3d'), ...extra, estado, ultimaMensagem })
    ex.aoMudarSessoes()
  }
  const passar = (ms: number) => {
    relogio += ms
    if (timer && timer.em <= relogio) {
      const t = timer
      timer = null
      t.fn()
    }
  }
  return { ex, avisos, encerradas, eventos, sessao, passar, situacoes }
}

function disparoRodando(p: Programada, extra: Partial<Disparo> = {}): Disparo {
  const d: Disparo = { id: novoIdDoDisparo(), previstoPara: new Date(relogio).toISOString(), inicio: new Date(relogio).toISOString(), fim: null, estado: 'rodando', atrasoMin: 0, motivo: null, resumo: null, sessao: null, ...extra }
  armazem.acrescentarDisparo(p.id, d)
  return d
}

const disparoAtual = (p: Programada): Disparo => armazem.obter(p.id)?.disparos[0] as Disparo

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'orq-execucao-'))
  relogio = Date.parse('2026-12-09T11:00:00Z')
  armazem = criarArmazem({ arquivo: join(pasta, 'tarefas.json'), agora: () => relogio })
})
afterEach(() => rmSync(pasta, { recursive: true, force: true }))

describe('execução de um disparo (T9, T10, T12, R5)', () => {
  it('Stop com RESULTADO: FEITO grava o resumo, encerra a sessão e avisa "feito" (AT-T03)', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, encerradas, eventos, sessao } = montar()
    const d = disparoRodando(p)
    ex.disparar(p, d)
    expect(disparoAtual(p)).toMatchObject({ sessao: 'T-0a1b2c3d', estado: 'rodando' })
    expect(ex.emCurso(p.id)).toBe(true)
    sessao('working')
    relogio += 90_000
    sessao('done', 'Listei.\nRESULTADO: FEITO — 3 arquivos novos')
    expect(disparoAtual(p)).toMatchObject({ estado: 'feito', resumo: '3 arquivos novos', fim: new Date(relogio).toISOString() })
    expect(encerradas).toEqual(['T-0a1b2c3d'])
    expect(avisos).toEqual([{ titulo: 'Downloads novos', corpo: 'feito', programada: p.id, disparo: d.id }])
    expect(eventos).toEqual([`comecou ${p.id}`, `terminou ${p.id}`])
    expect(ex.emCurso(p.id)).toBe(false)
  })

  it('atrasada e feita leva o atraso e o motivo no aviso', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, sessao } = montar()
    ex.disparar(p, disparoRodando(p, { atrasoMin: 120, motivo: 'o Houdini estava fechado' }))
    sessao('done', 'RESULTADO: FEITO — ok')
    expect(avisos[0].corpo).toBe('atrasada e feita (2h00 de atraso: o Houdini estava fechado)')
  })

  it('Stop sem a linha: sem-resultado, encerra e avisa a falha', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, encerradas, sessao } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('done', 'Terminei.')
    expect(disparoAtual(p)).toMatchObject({ estado: 'sem-resultado', motivo: MOTIVO_SEM_RESULTADO })
    expect(encerradas).toHaveLength(1)
    expect(avisos[0].corpo).toBe(`falhou: ${MOTIVO_SEM_RESULTADO}`)
  })

  it('RESULTADO: FALHOU avisa com o resumo', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, sessao } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('done', 'RESULTADO: FALHOU — a pasta Downloads não existe')
    expect(disparoAtual(p)).toMatchObject({ estado: 'falhou', resumo: 'a pasta Downloads não existe' })
    expect(avisos[0].corpo).toBe('falhou: a pasta Downloads não existe')
  })

  it('o Marcus escreveu na sessão: o app não encerra; o próximo Stop com a linha decide', () => {
    const p = armazem.criar(dados())
    const { ex, encerradas, sessao } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('done', 'Qual pasta?', { digitou: true })
    expect(disparoAtual(p).estado).toBe('rodando')
    expect(encerradas).toEqual([])
    sessao('working')
    sessao('done', 'RESULTADO: FEITO — feito na pasta certa')
    expect(disparoAtual(p)).toMatchObject({ estado: 'feito', resumo: 'feito na pasta certa' })
    // Com o Marcus na sessão, ela fica aberta para ele.
    expect(encerradas).toEqual([])
    expect(ex.emCurso(p.id)).toBe(true)
  })

  it('pedido de permissão sem ninguém: precisa de você, com aviso; respondeu, volta a rodar (T10, AT-T04)', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, sessao } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('waiting')
    expect(disparoAtual(p).estado).toBe('precisa-de-voce')
    expect(avisos.map((a) => a.corpo)).toEqual(['precisa de você'])
    sessao('working', '', { digitou: true })
    expect(disparoAtual(p).estado).toBe('rodando')
  })

  it('sem resposta, para no tempo máximo: encerra, "parado-pelo-tempo", com aviso (R5, AT-T13)', () => {
    const p = armazem.criar(dados({ tempoMaximoMin: 5 }))
    const { ex, avisos, encerradas, sessao, passar } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('waiting')
    passar(4 * 60_000)
    expect(encerradas).toEqual([])
    passar(60_000)
    expect(disparoAtual(p)).toMatchObject({ estado: 'parado-pelo-tempo', fim: new Date(relogio).toISOString() })
    expect(encerradas).toEqual(['T-0a1b2c3d'])
    expect(avisos.map((a) => a.corpo)).toEqual(['precisa de você', 'parada pelo tempo máximo'])
    expect(ex.emCurso(p.id)).toBe(false)
  })

  it('RESULTADO: PRECISA DE VOCÊ grava, avisa e deixa a sessão aberta até o tempo máximo', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, encerradas, sessao, passar } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('done', 'RESULTADO: PRECISA DE VOCÊ — o portal pediu login')
    expect(disparoAtual(p)).toMatchObject({ estado: 'precisa-de-voce', resumo: 'o portal pediu login' })
    expect(encerradas).toEqual([])
    expect(avisos.map((a) => a.corpo)).toEqual(['precisa de você'])
    passar(5 * 60_000)
    expect(encerradas).toEqual(['T-0a1b2c3d'])
    expect(disparoAtual(p).estado).toBe('parado-pelo-tempo')
  })

  it('sessão encerrada pelo Marcus antes do resultado: sem-resultado, com o motivo', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, encerradas, sessao } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('working', '', { viva: false })
    expect(disparoAtual(p)).toMatchObject({ estado: 'sem-resultado', motivo: MOTIVO_SESSAO_ENCERRADA })
    expect(encerradas).toEqual([])
    expect(avisos).toHaveLength(1)
  })

  it('falha ao abrir: falhou com o motivo e aviso, sem execução em curso', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, eventos } = montar({
      abrir: () => {
        throw new Error('o projeto não está mais na lista')
      }
    })
    ex.disparar(p, disparoRodando(p))
    expect(disparoAtual(p)).toMatchObject({ estado: 'falhou', motivo: 'o projeto não está mais na lista' })
    expect(avisos[0].corpo).toBe('falhou: o projeto não está mais na lista')
    expect(eventos).toEqual([])
    expect(ex.emCurso(p.id)).toBe(false)
  })

  it('um aviso por fim: mudanças repetidas da sessão não repetem a notificação', () => {
    const p = armazem.criar(dados())
    const { ex, avisos, sessao } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('done', 'RESULTADO: FEITO — ok')
    sessao('done', 'RESULTADO: FEITO — ok')
    expect(avisos).toHaveLength(1)
  })

  it('o app sai: as execuções abertas viram falhou ("o Houdini saiu"); na volta, o que ficou rodando também', () => {
    const p = armazem.criar(dados())
    const { ex, encerradas, sessao } = montar()
    ex.disparar(p, disparoRodando(p))
    sessao('working')
    ex.aoSair()
    expect(disparoAtual(p)).toMatchObject({ estado: 'falhou', motivo: MOTIVO_DO_SAIR })
    // Sem o Marcus nela, a sessão não fica viva no serviço de terminais depois do app.
    expect(encerradas).toEqual(['T-0a1b2c3d'])
    // Caiu sem passar pelo aoSair: na próxima abertura, recuperar fecha o que ficou rodando.
    const q = armazem.criar(dados({ nome: 'Outra' }))
    disparoRodando(q)
    montar().ex.recuperar()
    expect(disparoAtual(q)).toMatchObject({ estado: 'falhou', motivo: MOTIVO_DO_SAIR })
  })

  it('M4: o app caiu com a Tarefa rodando e a sessão seguiu viva no serviço: na volta, recuperar a encerra (sem tempo máximo, não fica)', () => {
    const p = armazem.criar(dados({ computerUse: true, apps: [{ executavel: 'calc', nome: 'Calculadora' }] }))
    disparoRodando(p, { sessao: 'T-0a1b2c3d' })
    const q = armazem.criar(dados({ nome: 'Pediu você' }))
    disparoRodando(q, { estado: 'precisa-de-voce', sessao: 'T-0000000e' })
    const r = armazem.criar(dados({ nome: 'Já morta' }))
    disparoRodando(r, { sessao: 'T-0000000f' })
    const { ex, encerradas, situacoes } = montar()
    // Reanexadas antes do recuperar (index.ts): duas vivas; a terceira não voltou.
    situacoes.set('T-0a1b2c3d', { viva: true, digitou: false, estado: 'working', ultimaMensagem: '' })
    situacoes.set('T-0000000e', { viva: true, digitou: false, estado: 'waiting', ultimaMensagem: '' })
    situacoes.set('T-0000000f', { viva: false, digitou: false, estado: 'done', ultimaMensagem: '' })
    ex.recuperar()
    expect(encerradas).toEqual(['T-0a1b2c3d', 'T-0000000e'])
    expect(disparoAtual(p)).toMatchObject({ estado: 'falhou', motivo: MOTIVO_DO_SAIR })
    expect(disparoAtual(q).fim).not.toBeNull()
  })

  it('R6: uma ação real recusada pela tela bloqueada no meio vira "precisa de você (tela bloqueada)", com um aviso só; a sessão fica até o tempo máximo', () => {
    const p = armazem.criar(dados({ computerUse: true, apps: [{ executavel: 'calc', nome: 'Calculadora' }] }))
    const { ex, avisos, encerradas, sessao, passar } = montar()
    const d = disparoRodando(p)
    ex.disparar(p, d)
    sessao('working')
    // Linhas que não são a trava R6, ou de outra sessão, não mudam nada.
    ex.aoLinhaDeAcao('T-0a1b2c3d', { n: 1, ferramenta: 'screen_click', resultado: 'ok', trava: null })
    ex.aoLinhaDeAcao('T-ffffffff', { n: 1, ferramenta: 'screen_click', resultado: 'recusado', trava: 'R6' })
    expect(disparoAtual(p).estado).toBe('rodando')
    ex.aoLinhaDeAcao('T-0a1b2c3d', { n: 2, ferramenta: 'screen_click', resultado: 'recusado', trava: 'R6', motivo: 'tela bloqueada' })
    expect(disparoAtual(p)).toMatchObject({ estado: 'precisa-de-voce', motivo: MOTIVO_TELA_BLOQUEADA })
    expect(avisos).toEqual([{ titulo: 'Downloads novos', corpo: 'precisa de você (tela bloqueada)', programada: p.id, disparo: d.id }])
    // O agente segue trabalhando (a recusa volta para ele) e tenta de novo: continua "precisa de você", sem outro aviso.
    sessao('working')
    ex.aoLinhaDeAcao('T-0a1b2c3d', { n: 3, ferramenta: 'screen_click', resultado: 'recusado', trava: 'R6' })
    expect(disparoAtual(p).estado).toBe('precisa-de-voce')
    // Termina com PRECISA DE VOCÊ, como a instrução pede: grava o resumo e não avisa de novo.
    sessao('done', 'RESULTADO: PRECISA DE VOCÊ — a tela está bloqueada')
    expect(disparoAtual(p)).toMatchObject({ estado: 'precisa-de-voce', motivo: MOTIVO_TELA_BLOQUEADA, resumo: 'a tela está bloqueada' })
    expect(avisos).toHaveLength(1)
    expect(encerradas).toEqual([])
    passar(5 * 60_000)
    expect(disparoAtual(p).estado).toBe('parado-pelo-tempo')
    expect(encerradas).toEqual(['T-0a1b2c3d'])
  })
})
