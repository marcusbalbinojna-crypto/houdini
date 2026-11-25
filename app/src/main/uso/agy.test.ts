import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type EstadoDoAgy, type LeituraDeCota, cotaDoAgy, cotaDoAgyNaTela, textoDaJanela, versaoAtende, versaoDoAgy } from '@shared/uso'
import type { ComandoCurto, SaidaDoComando } from '../comandoCurto'
import { AGY_A_CADA_MS, AGY_PRIMEIRA_MS, ARGUMENTOS_DO_USAGE, criarLeitorDoAgy } from './agy'

const USAGE = readFileSync(join(__dirname, '__fixtures__', 'agy-usage.json'), 'utf8')
const AGORA = Date.parse('2026-11-25T04:00:00Z')

describe('cota do agy: parse do /usage', () => {
  it('lê a fixture: 5 h e semana pelo balde de maior uso, reset de reset_time, descarta disabled e sem id', () => {
    const r = cotaDoAgy(`aviso qualquer\n${USAGE}\n`, '', AGORA, '1.5.16')
    expect(r).toEqual({
      tipo: 'cota',
      cota: {
        provedor: 'agy',
        conta: 'agy',
        plano: null,
        lidaEm: AGORA,
        fonte: 'agy',
        origem: 'agy 1.5.16',
        cincoHoras: { tipo: 'valor', usadoPct: 90, zeraEm: Date.parse('2026-11-25T07:00:00Z'), lidaEm: AGORA },
        semana: { tipo: 'valor', usadoPct: 60, zeraEm: Date.parse('2026-11-30T00:00:00Z'), lidaEm: AGORA }
      }
    })
  })

  it('sem balde de uma janela: "não informou" nela', () => {
    const so5h = JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ buckets: [{ id: 'a', window: '5h', remaining_fraction: 1, reset_time: '2026-11-25T08:00:00Z' }] }] } } })
    expect(cotaDoAgy(so5h, '', AGORA, null)).toMatchObject({ tipo: 'cota', cota: { cincoHoras: { tipo: 'valor', usadoPct: 0 }, semana: { tipo: 'naoInformada' }, origem: null } })
  })

  it('saída real do agy 1.5.16 (conversation_id vazio, grupo com reset em 1970) vira cota', () => {
    const r = cotaDoAgy("{\"conversation_id\":\"\",\"status\":\"SUCCESS\",\"response\":\"...\",\"duration_seconds\":0,\"num_turns\":0,\"command\":{\"name\":\"usage\",\"data\":{\"groups\":[{\"name\":\"Gemini Models\",\"buckets\":[{\"id\":\"gemini-weekly\",\"window\":\"weekly\",\"remaining_fraction\":0.989983320236206,\"reset_time\":\"2026-12-02T04:45:16Z\"},{\"id\":\"gemini-5h\",\"window\":\"5h\",\"remaining_fraction\":0.9899333119392395,\"reset_time\":\"2026-11-25T09:45:16Z\"}]},{\"name\":\"Claude and GPT models\",\"buckets\":[{\"id\":\"3p-weekly\",\"window\":\"weekly\",\"remaining_fraction\":1,\"reset_time\":\"1970-01-01T00:00:00Z\"},{\"id\":\"3p-5h\",\"window\":\"5h\",\"remaining_fraction\":1,\"reset_time\":\"1970-01-01T00:00:00Z\"}]}]}}}", '', AGORA, '1.5.16')
    expect(r).toMatchObject({ tipo: 'cota', cota: { cincoHoras: { tipo: 'valor', usadoPct: 1, zeraEm: Date.parse('2026-11-25T09:45:16Z') }, semana: { tipo: 'valor', usadoPct: 1, zeraEm: Date.parse('2026-12-02T04:45:16Z') } } })
  })

  it('erros: status ERROR, sem login, saída sem JSON, resposta de prompt (num_turns ou conversation_id)', () => {
    expect(cotaDoAgy('{"status":"ERROR","error":"quota service unavailable"}', '', AGORA, null)).toMatchObject({ tipo: 'erro', motivo: 'agy-falhou' })
    expect(cotaDoAgy('{"status":"ERROR","error":"UNAUTHENTICATED: run agy login"}', '', AGORA, null)).toMatchObject({ tipo: 'erro', motivo: 'agy-sem-login' })
    expect(cotaDoAgy('', 'Error: not logged in', AGORA, null)).toMatchObject({ tipo: 'erro', motivo: 'agy-sem-login' })
    expect(cotaDoAgy('algo deu errado', '', AGORA, null)).toMatchObject({ tipo: 'erro', motivo: 'agy-falhou' })
    expect(cotaDoAgy('{"type":"result","num_turns":1,"result":"Aqui está seu uso"}', '', AGORA, null)).toMatchObject({ tipo: 'erro', motivo: 'agy-virou-prompt' })
    expect(cotaDoAgy('{"conversation_id":"abc","status":"SUCCESS"}', '', AGORA, null)).toMatchObject({ tipo: 'erro', motivo: 'agy-virou-prompt' })
    expect(cotaDoAgy('{"status":"SUCCESS","command":{"name":"status"}}', '', AGORA, null)).toMatchObject({ tipo: 'erro', motivo: 'agy-falhou' })
  })

  it('guarda de versão: lê x.y.z de qualquer formato e exige 1.1.11 ou mais nova', () => {
    expect(versaoDoAgy('agy 1.5.16\n')).toBe('1.5.16')
    expect(versaoDoAgy('v1.1.9 (abc123)')).toBe('1.1.9')
    expect(versaoDoAgy('sem versão')).toBeNull()
    for (const v of ['1.1.11', '1.5.16', '2.0.0', '1.10.0']) expect(versaoAtende(v)).toBe(true)
    for (const v of ['1.1.10', '1.0.99', '0.9.0']) expect(versaoAtende(v)).toBe(false)
  })

  it('na tela: motivo de login, versão ou bloqueio vence a leitura; falha simples deixa o último valor', () => {
    const r = cotaDoAgy(USAGE, '', AGORA, '1.5.16')
    const leituras = r.tipo === 'cota' ? [r.cota] : []
    const estado = (motivo: EstadoDoAgy['motivo']): EstadoDoAgy => ({ tentadaEm: AGORA, motivo, versao: '1.5.16', bloqueadaNaVersao: null })
    expect(cotaDoAgyNaTela(leituras, estado(null), AGORA).cincoHoras).toMatchObject({ tipo: 'valor', usadoPct: 90 })
    expect(cotaDoAgyNaTela(leituras, estado('agy-falhou'), AGORA).semana).toMatchObject({ tipo: 'valor', usadoPct: 60 })
    expect(cotaDoAgyNaTela([], estado('agy-falhou'), AGORA).semana).toEqual({ tipo: 'semDado', motivo: 'agy-falhou' })
    const antigo = cotaDoAgyNaTela(leituras, estado('agy-antigo'), AGORA)
    expect(antigo.cincoHoras).toEqual({ tipo: 'semDado', motivo: 'agy-antigo' })
    expect(textoDaJanela(antigo.semana, AGORA, 'agy')).toBe('sem dado (precisa do agy 1.1.11 ou mais novo; rode agy update)')
    expect(textoDaJanela(cotaDoAgyNaTela([], null, AGORA).semana, AGORA, 'agy')).toBe('sem dado (nenhuma consulta ao agy ainda)')
    expect(cotaDoAgyNaTela(leituras, estado('agy-sem-login'), AGORA).semana).toEqual({ tipo: 'semDado', motivo: 'agy-sem-login' })
  })
})

function montar(opcoes: { versao?: string; usage?: Partial<SaidaDoComando>; semAgy?: boolean; anterior?: EstadoDoAgy | null } = {}) {
  let tempo = AGORA
  const chamadas: string[][] = []
  const lidos: { estado: EstadoDoAgy; cota: LeituraDeCota | null }[] = []
  const ambientes: unknown[] = []
  const comando: ComandoCurto = async (exe, args, op) => {
    chamadas.push([exe, ...args])
    ambientes.push(op?.env)
    if (args[0] === '--version') return { codigo: 0, saida: `agy ${opcoes.versao ?? '1.5.16'}\n`, erro: '', estourou: false }
    return { codigo: 0, saida: USAGE, erro: '', estourou: false, ...opcoes.usage }
  }
  const leitor = criarLeitorDoAgy({
    comando,
    localizar: () => (opcoes.semAgy ? null : 'C:/agy/agy.exe'),
    agora: () => tempo,
    anterior: opcoes.anterior ?? null,
    aoLer: (estado, cota) => lidos.push({ estado, cota })
  })
  const andar = async (ms: number) => {
    tempo += ms
    leitor.passo()
    await leitor.esperar()
  }
  return { leitor, chamadas, lidos, ambientes, andar }
}

describe('leitor do agy', () => {
  it('primeira consulta só depois de alguns segundos; versão e /usage com os argumentos do Orca; depois a cada 15 min', async () => {
    const m = montar()
    await m.andar(0)
    expect(m.chamadas).toEqual([])
    await m.andar(AGY_PRIMEIRA_MS)
    expect(m.chamadas).toEqual([
      ['C:/agy/agy.exe', '--version'],
      ['C:/agy/agy.exe', ...ARGUMENTOS_DO_USAGE]
    ])
    expect(ARGUMENTOS_DO_USAGE).toEqual(['-p', '/usage', '--output-format', 'json', '--print-timeout', '20s'])
    for (const env of m.ambientes) expect(env).toEqual({ AGY_CLI_DISABLE_AUTO_UPDATE: 'true' })
    expect(m.lidos[0].estado).toMatchObject({ motivo: null, versao: '1.5.16', bloqueadaNaVersao: null })
    expect(m.lidos[0].cota?.semana).toMatchObject({ usadoPct: 60 })
    await m.andar(AGY_A_CADA_MS - 1)
    expect(m.chamadas).toHaveLength(2)
    await m.andar(1)
    expect(m.chamadas).toHaveLength(4)
  })

  it('versão abaixo de 1.1.11: "agy-antigo" sem rodar o /usage', async () => {
    const m = montar({ versao: '1.1.10' })
    await m.andar(AGY_PRIMEIRA_MS)
    expect(m.chamadas).toEqual([['C:/agy/agy.exe', '--version']])
    expect(m.lidos[0]).toEqual({ estado: { tentadaEm: AGORA + AGY_PRIMEIRA_MS, motivo: 'agy-antigo', versao: '1.1.10', bloqueadaNaVersao: null }, cota: null })
  })

  it('sem agy no PATH: "sem-agy", nada roda', async () => {
    const m = montar({ semAgy: true })
    await m.andar(AGY_PRIMEIRA_MS)
    expect(m.chamadas).toEqual([])
    expect(m.lidos[0].estado.motivo).toBe('sem-agy')
  })

  it('/usage respondido como prompt bloqueia a versão: as próximas consultas só olham a versão', async () => {
    const m = montar({ usage: { saida: '{"num_turns":2,"result":"..."}' } })
    await m.andar(AGY_PRIMEIRA_MS)
    expect(m.lidos[0].estado).toMatchObject({ motivo: 'agy-virou-prompt', bloqueadaNaVersao: '1.5.16' })
    await m.andar(AGY_A_CADA_MS)
    expect(m.chamadas.filter((c) => c[1] === '-p')).toHaveLength(1)
    expect(m.lidos[1].estado).toMatchObject({ motivo: 'agy-virou-prompt', bloqueadaNaVersao: '1.5.16' })
  })

  it('bloqueio gravado vale para a mesma versão; versão nova pergunta de novo', async () => {
    const mesma = montar({ anterior: { tentadaEm: AGORA - AGY_A_CADA_MS, motivo: 'agy-virou-prompt', versao: '1.5.16', bloqueadaNaVersao: '1.5.16' } })
    await mesma.andar(AGY_PRIMEIRA_MS)
    expect(mesma.chamadas.map((c) => c[1])).toEqual(['--version'])
    const nova = montar({ anterior: { tentadaEm: AGORA - AGY_A_CADA_MS, motivo: 'agy-virou-prompt', versao: '1.5.15', bloqueadaNaVersao: '1.5.15' } })
    await nova.andar(AGY_PRIMEIRA_MS)
    expect(nova.chamadas.map((c) => c[1])).toEqual(['--version', '-p'])
    expect(nova.lidos[0].estado).toMatchObject({ motivo: null, bloqueadaNaVersao: null })
  })

  it('tempo esgotado no /usage: "agy-falhou"; recarregar consulta de novo só depois de 1 min', async () => {
    const m = montar({ usage: { estourou: true, saida: '' } })
    await m.andar(AGY_PRIMEIRA_MS)
    expect(m.lidos[0].estado.motivo).toBe('agy-falhou')
    await m.leitor.recarregar()
    expect(m.chamadas).toHaveLength(2)
    await m.andar(60_000)
    await m.leitor.recarregar()
    expect(m.chamadas).toHaveLength(4)
  })
})
