import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { registrarConversa } from '../../../../skill/orq/scripts/registro.mjs'
import type { Projeto, Sessao } from '@shared/protocolo'
import { INTERVALO_DE_REAVISO_MS } from './decisoes'
import { avisoDeGasto, criarAvisosDeGasto } from './gasto'
import { lerProjeto, montarTasks } from './projetos'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const CONVERSA = 'C-a1b2c3'

/**
 * Conversa aberta no app em `gasto` (ou sem modo, `null`) e o orquestrador dela no estado pedido (`null`: fechado).
 * `avisar` falha como o `digitarAviso` quando ele não está parado ou quando `tela` diz que há algo na frente.
 */
function montar(gasto: string | null, estado: Sessao['estado'] | null, dados: Record<string, unknown> = {}) {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-gasto-'))
  pastas.push(caminho)
  const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
  registrarConversa(caminho, CONVERSA, {
    agente: 'claude',
    origem: 'app',
    sessionId: null,
    claudeSessionId: '11111111-2222-4333-8444-555555555555',
    ...(gasto ? { gasto, gastoAvisado: gasto } : {}),
    ...dados
  })
  const sessao = { id: 'T-0000000a', origem: 'app', estado: estado ?? 'done' } as Sessao
  let aberto = estado !== null
  let tela: string | null = null
  let marcaPresa = false
  const avisos: string[] = []
  let tempo = 1_000_000
  const avisosDeGasto = criarAvisosDeGasto({
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    orquestradorDaConversa: (p, c) => (aberto && p === 'r1' && c === CONVERSA ? sessao : null),
    avisar: async (s, texto) => {
      if (s.estado !== 'done') throw new Error('o orquestrador não está parado; o aviso sai quando ele parar')
      if (tela) throw new Error(`${tela}; o aviso sai quando ele parar`)
      avisos.push(texto)
    },
    gravar: (c, conversa, d) => {
      if (marcaPresa && 'gastoAvisado' in d) throw new Error('EBUSY')
      registrarConversa(c, conversa, d)
    },
    agora: () => tempo
  })
  const arquivo = join(caminho, '.claude', 'orq', 'conversas', `${CONVERSA}.json`)
  return {
    projeto,
    gasto: avisosDeGasto,
    avisos,
    sessao,
    arquivo,
    json: () => JSON.parse(readFileSync(arquivo, 'utf8')),
    bruto: () => readFileSync(arquivo, 'utf8'),
    pendentes: [{ projetoId: 'r1', conversa: CONVERSA }],
    abrir: (e: Sessao['estado']) => {
      aberto = true
      sessao.estado = e
    },
    tela: (t: string | null) => (tela = t),
    prenderMarca: (v: boolean) => (marcaPresa = v),
    avancar: (ms: number) => (tempo += ms)
  }
}

describe('avisoDeGasto', () => {
  it('é a linha fixa de M17, sem nada que comece com "/" (M19)', () => {
    expect(avisoDeGasto('C-a1b2c3', 'economico')).toBe(
      'O Marcus trocou o modo de gasto da conversa C-a1b2c3 para Econômico (gasto=economico). Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.'
    )
    expect(avisoDeGasto('C-a1b2c3', 'maximo')).toContain('para Máximo (gasto=maximo).')
    expect(avisoDeGasto('C-a1b2c3', 'padrao')).not.toMatch(/(^|\s)\/(model|effort)/)
  })
})

describe('criarAvisosDeGasto', () => {
  it('orquestrador parado: grava o modo, avisa uma vez com a linha fixa e marca como avisado (AT-G17, AT-G22)', async () => {
    const m = montar('padrao', 'done')
    const entrega = await m.gasto.trocar('r1', CONVERSA, 'economico')
    expect(entrega).toEqual({ gravada: true, aviso: 'entregue', motivo: null })
    expect(m.avisos).toEqual([avisoDeGasto(CONVERSA, 'economico')])
    expect(m.avisos.some((t) => t.startsWith('/'))).toBe(false)
    const json = m.json()
    expect(json).toMatchObject({ gasto: 'economico', gastoAvisado: 'economico' })
    expect(Date.parse(json.gastoTrocadoEm)).not.toBeNaN()
    expect(Date.parse(json.gastoAvisadoEm)).not.toBeNaN()
    // Nada mais a entregar: o ciclo não digita de novo.
    m.avancar(INTERVALO_DE_REAVISO_MS)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(0)
    expect(m.avisos).toHaveLength(1)
  })

  it('orquestrador trabalhando: grava na hora, o aviso fica na fila e sai uma vez quando ele para, depois de 15 s (AT-G18)', async () => {
    const m = montar('padrao', 'working')
    const entrega = await m.gasto.trocar('r1', CONVERSA, 'maximo')
    expect(entrega.gravada).toBe(true)
    expect(entrega.aviso).toBe('pendente')
    expect(entrega.motivo).toContain('o aviso sai quando ele parar')
    expect(m.avisos).toEqual([])
    expect(m.json()).toMatchObject({ gasto: 'maximo', gastoAvisado: 'padrao' })
    // O vínculo do orquestrador mostra "aviso na fila" (M20).
    const sessao = {
      id: 'T-0000000a',
      origem: 'app',
      papelNoApp: 'orquestrador',
      encerrada: false,
      estado: 'working',
      claudeSessionId: '11111111-2222-4333-8444-555555555555',
      projetoId: 'r1'
    } as Sessao
    expect(montarTasks([lerProjeto(m.projeto)], [sessao]).vinculos.get('T-0000000a')).toMatchObject({ gasto: 'maximo', avisoDeGastoPendente: true })

    // Trabalhando: o ciclo não digita nada.
    m.avancar(5_000)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(0)
    expect(m.avisos).toEqual([])
    // Parou, mas a última tentativa (a da troca) foi há menos de 15 s: ainda não.
    m.abrir('done')
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(0)
    m.avancar(INTERVALO_DE_REAVISO_MS - 5_000)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(1)
    expect(m.avisos).toEqual([avisoDeGasto(CONVERSA, 'maximo')])
    expect(m.json().gastoAvisado).toBe('maximo')
    expect(montarTasks([lerProjeto(m.projeto)], [sessao]).vinculos.get('T-0000000a')).toMatchObject({ avisoDeGastoPendente: false })
    m.avancar(INTERVALO_DE_REAVISO_MS)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(0)
    expect(m.avisos).toHaveLength(1)
  })

  it('o aviso diz o modo de agora, não o da troca: duas trocas com ele trabalhando dão um aviso só', async () => {
    const m = montar('padrao', 'working')
    await m.gasto.trocar('r1', CONVERSA, 'economico')
    await m.gasto.trocar('r1', CONVERSA, 'maximo')
    m.abrir('done')
    m.avancar(INTERVALO_DE_REAVISO_MS)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(1)
    expect(m.avisos).toEqual([avisoDeGasto(CONVERSA, 'maximo')])
  })

  it('voltar ao modo anterior antes da entrega cancela o aviso (AT-G19)', async () => {
    const m = montar('padrao', 'working')
    expect((await m.gasto.trocar('r1', CONVERSA, 'economico')).aviso).toBe('pendente')
    const volta = await m.gasto.trocar('r1', CONVERSA, 'padrao')
    expect(volta).toEqual({ gravada: true, aviso: 'entregue', motivo: null })
    m.abrir('done')
    m.avancar(INTERVALO_DE_REAVISO_MS)
    await m.gasto.entregarPendentes(m.pendentes)
    expect(m.avisos).toEqual([])
    expect(m.json()).toMatchObject({ gasto: 'padrao', gastoAvisado: 'padrao' })
  })

  it('orquestrador fechado: pendente; retomado e parado, recebe o aviso (AT-G20)', async () => {
    const m = montar('padrao', null)
    const entrega = await m.gasto.trocar('r1', CONVERSA, 'economico')
    expect(entrega.aviso).toBe('pendente')
    expect(entrega.motivo).toContain('não está aberto no app')
    m.avancar(INTERVALO_DE_REAVISO_MS)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(0)
    // Retomado: trabalha primeiro (lendo a conversa) e só então para.
    m.abrir('working')
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(0)
    m.abrir('done')
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(1)
    expect(m.avisos).toEqual([avisoDeGasto(CONVERSA, 'economico')])
    expect(m.json().gastoAvisado).toBe('economico')
  })

  it('pedido aberto ou rascunho na tela: pendente com o motivo, e o ciclo tenta de novo depois de 15 s', async () => {
    const m = montar('padrao', 'done')
    m.tela('há um pedido aberto na tela')
    const entrega = await m.gasto.trocar('r1', CONVERSA, 'economico')
    expect(entrega).toEqual({ gravada: true, aviso: 'pendente', motivo: 'há um pedido aberto na tela; o aviso sai quando ele parar' })
    m.tela(null)
    m.avancar(INTERVALO_DE_REAVISO_MS - 1)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(0)
    m.avancar(1)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(1)
    expect(m.avisos).toEqual([avisoDeGasto(CONVERSA, 'economico')])
  })

  it('recusas: o mesmo modo, valor fora da lista e conversa sem claudeSessionId; nada gravado, nada digitado (AT-G21)', async () => {
    const m = montar('economico', 'done')
    const antes = m.bruto()
    await expect(m.gasto.trocar('r1', CONVERSA, 'economico')).rejects.toThrow('a conversa já está neste modo')
    await expect(m.gasto.trocar('r1', CONVERSA, 'turbo')).rejects.toThrow('o modo de gasto aceita ultra-economico, economico, padrao, maximo, all-in')
    await expect(m.gasto.trocar('r1', CONVERSA, undefined)).rejects.toThrow('o modo de gasto aceita')
    expect(m.bruto()).toBe(antes)

    // Conversa sem `claudeSessionId`: não foi aberta no app.
    const semClaude = montar(null, 'done', { claudeSessionId: undefined })
    const antesSemClaude = semClaude.bruto()
    await expect(semClaude.gasto.trocar('r1', CONVERSA, 'padrao')).rejects.toThrow('só conversas abertas no app têm modo de gasto')
    await expect(semClaude.gasto.trocar('r1', 'C-ffffff', 'padrao')).rejects.toThrow('só conversas abertas no app têm modo de gasto')
    expect(semClaude.bruto()).toBe(antesSemClaude)
    // Orquestrador no OpenCode (ensaio): sem troca no meio, com o motivo certo.
    const noOpencode = montar(null, 'done', { claudeSessionId: null, agente: 'opencode', orquestradorOpencode: true, terminalApp: 'T-0000000a' })
    const antesNoOpencode = noOpencode.bruto()
    await expect(noOpencode.gasto.trocar('r1', CONVERSA, 'maximo')).rejects.toThrow('a conversa com o orquestrador no OpenCode (experimental) não troca de modo de gasto no meio')
    expect(noOpencode.bruto()).toBe(antesNoOpencode)
    expect([...m.avisos, ...semClaude.avisos, ...noOpencode.avisos]).toEqual([])
  })

  it('conversa antiga, sem modo, aberta no app: escolher Padrão grava e avisa (AT-G23)', async () => {
    const m = montar(null, 'done')
    expect(m.json().gasto).toBeUndefined()
    const entrega = await m.gasto.trocar('r1', CONVERSA, 'padrao')
    expect(entrega.aviso).toBe('entregue')
    expect(m.json()).toMatchObject({ gasto: 'padrao', gastoAvisado: 'padrao' })
    expect(m.avisos).toEqual([avisoDeGasto(CONVERSA, 'padrao')])
  })

  it('marca presa depois do aviso digitado: o texto não sai de novo, só a marca é regravada', async () => {
    const m = montar('padrao', 'done')
    m.prenderMarca(true)
    expect((await m.gasto.trocar('r1', CONVERSA, 'economico')).aviso).toBe('entregue')
    expect(m.json().gastoAvisado).toBe('padrao')
    m.prenderMarca(false)
    m.avancar(INTERVALO_DE_REAVISO_MS)
    expect(await m.gasto.entregarPendentes(m.pendentes)).toBe(1)
    expect(m.avisos).toHaveLength(1)
    expect(m.json().gastoAvisado).toBe('economico')
  })

  it('projeto desconhecido: recusa', async () => {
    const m = montar('padrao', 'done')
    await expect(m.gasto.trocar('outro', CONVERSA, 'economico')).rejects.toThrow('projeto desconhecido')
  })
})
