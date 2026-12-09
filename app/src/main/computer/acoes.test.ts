import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { LinhaDeAcao } from '@shared/computer'
import { criarAcoes, lerDoFim } from './acoes'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const pasta = () => {
  const p = join(mkdtempSync(join(tmpdir(), 'acoes-')), 'acoes')
  mkdirSync(p, { recursive: true })
  pastas.push(join(p, '..'))
  return p
}
const T = 'T-0a1b2c3d'
const linha = (n: number, extra: Partial<LinhaDeAcao> = {}): LinhaDeAcao => ({
  n, ts: `2026-12-09T10:00:${String(n % 60).padStart(2, '0')}.000Z`, sessao: T, ferramenta: 'get_app_state', app: 'calc', janela: 'Calculadora',
  args: { app: 'calc' }, resultado: 'ok', trava: null, delivery: null, ms: 10, ...extra
})

describe('ações do computer use (C9)', () => {
  it('linha do canal entra uma vez só por n e avisa a tela', () => {
    const avisadas: number[] = []
    const acoes = criarAcoes({ pasta: pasta(), aoLinha: (_t, l) => avisadas.push(l.n) })
    acoes.receber(T, linha(1))
    acoes.receber(T, linha(2, { resultado: 'recusado', trava: 'R2' }))
    acoes.receber(T, linha(2))
    expect(acoes.lista(T).map((l) => l.n)).toEqual([2, 1])
    expect(avisadas).toEqual([1, 2])
    expect(acoes.resumo(T)).toMatchObject({ contagem: 2, ultima: { n: 2, trava: 'R2' } })
    // Terminal com outro formato e linha sem os campos não entram.
    expect(acoes.receber('../x', linha(3))).toBeNull()
    expect(acoes.receber(T, { n: 'x' })).toBeNull()
  })

  it('sessão sem linhas na memória: lê o JSONL do fim, até 200, e o canal não repete o que já estava lá', () => {
    const p = pasta()
    const arquivo = join(p, `${T}.jsonl`)
    for (let n = 1; n <= 250; n += 1) appendFileSync(arquivo, `${JSON.stringify(linha(n))}\n`)
    appendFileSync(arquivo, '{ estragada\n')
    const acoes = criarAcoes({ pasta: p })
    const lista = acoes.lista(T)
    expect(lista).toHaveLength(200)
    expect(lista[0].n).toBe(250)
    expect(lista.at(-1)?.n).toBe(51)
    expect(acoes.receber(T, linha(250))).toBeNull()
    expect(acoes.receber(T, linha(251))?.n).toBe(251)
    expect(lerDoFim(join(p, 'nao-existe.jsonl'))).toEqual([])
  })

  it('apaga os JSONL com mais de 60 dias, menos os das sessões a manter', () => {
    const p = pasta()
    const agora = Date.parse('2026-12-09T12:00:00Z')
    const velho = new Date(agora - 61 * 24 * 3600 * 1000)
    for (const t of ['T-11111111', 'T-22222222', 'T-33333333']) writeFileSync(join(p, `${t}.jsonl`), `${JSON.stringify(linha(1))}\n`)
    utimesSync(join(p, 'T-11111111.jsonl'), velho, velho)
    utimesSync(join(p, 'T-22222222.jsonl'), velho, velho)
    const acoes = criarAcoes({ pasta: p, agora: () => agora })
    expect(acoes.limpar(new Set(['T-22222222']))).toBe(1)
    expect(existsSync(join(p, 'T-11111111.jsonl'))).toBe(false)
    expect(existsSync(join(p, 'T-22222222.jsonl'))).toBe(true)
    expect(existsSync(join(p, 'T-33333333.jsonl'))).toBe(true)
  })
})
