import { describe, expect, it } from 'vitest'
import { PERFIS, fraseDoGasto } from './gasto'
import { CATALOGO_FIXO, conferirEscolha, modeloBloqueadoDoOpencode } from './modelos'
import {
  FRASE_DO_MODO_OPENCODE,
  FRASE_DO_ORQUESTRADOR_NO_OPENCODE,
  MODELOS_ACEITOS_NO_MODO_OPENCODE,
  MODELOS_DO_MODO_OPENCODE,
  ORQUESTRADOR_DO_MODO_OPENCODE,
  dicaDoModoOpencode,
  dicaDoOrquestradorNoOpencode,
  ehModoOpencode,
  ehOrquestradorNoOpencode,
  modeloDoOrquestradorNoOpencode,
  recusaDoModoOpencode,
  resumoDoModoOpencode
} from './modoOpencode'

const SEGURO_NA_LINHA_DE_COMANDO = /^[^"%^&|<>!\x00-\x1f]*$/

describe('Modo OpenCode', () => {
  it('a tabela é a escolhida pelo Marcus: um principal e uma reserva por tipo de trabalho, nos nomes de PERFIS', () => {
    expect(MODELOS_DO_MODO_OPENCODE).toEqual({
      build: { principal: 'opencode-go/kimi-k3.1-pro', reserva: 'opencode-go/glm-5.3' },
      julgamento: { principal: 'opencode-go/qwen4-max', reserva: 'opencode-go/glm-5.3' },
      fatos: { principal: 'opencode-go/mimo-v2.6-flash', reserva: 'opencode-go/deepseek-v4.1-flash' },
      mecanico: { principal: 'opencode-go/glm-5.3-flash', reserva: 'opencode-go/deepseek-v4.1-flash' }
    })
    expect(Object.keys(MODELOS_DO_MODO_OPENCODE).sort()).toEqual(Object.keys(PERFIS.padrao.workers).sort())
    expect(MODELOS_ACEITOS_NO_MODO_OPENCODE).toEqual([
      'opencode-go/kimi-k3.1-pro',
      'opencode-go/glm-5.3',
      'opencode-go/qwen4-max',
      'opencode-go/mimo-v2.6-flash',
      'opencode-go/deepseek-v4.1-flash',
      'opencode-go/glm-5.3-flash'
    ])
  })

  it('o orquestrador tem a linha dele, fora dos modelos aceitos em worker abrir', () => {
    expect(ORQUESTRADOR_DO_MODO_OPENCODE).toEqual({ principal: 'opencode-go/hy4', reserva: 'opencode-go/qwen4-max' })
    expect(MODELOS_ACEITOS_NO_MODO_OPENCODE).not.toContain('opencode-go/hy4')
    expect(recusaDoModoOpencode('opencode', 'opencode-go/hy4')).toBe(`no Modo OpenCode o --modelo aceita só ${MODELOS_ACEITOS_NO_MODO_OPENCODE.join(', ')}`)
  })

  it('só modelos pagos do OpenCode Go, todos na lista fixa (vale quando a leitura do catálogo falha) e sem effort', () => {
    for (const id of [...MODELOS_ACEITOS_NO_MODO_OPENCODE, ORQUESTRADOR_DO_MODO_OPENCODE.principal, ORQUESTRADOR_DO_MODO_OPENCODE.reserva]) {
      expect(id.startsWith('opencode-go/')).toBe(true)
      expect(modeloBloqueadoDoOpencode(id)).toBe(false)
      expect(conferirEscolha(CATALOGO_FIXO.opencode, id, null)).toEqual({ modelo: id, effort: null })
    }
  })

  it('recusa outro agente e modelo fora da tabela, com a lista dos aceitos', () => {
    const aceitos = MODELOS_ACEITOS_NO_MODO_OPENCODE.join(', ')
    for (const agente of ['claude', 'codex', 'agy'] as const) {
      expect(recusaDoModoOpencode(agente, null)).toBe(`a conversa está no Modo OpenCode: todo worker abre com --agente opencode e um destes modelos: ${aceitos}`)
    }
    for (const modelo of [null, 'opencode-go/grok-4.7', 'opencode-go/gemini-4-argon', 'opencode-go/glm-5.3-free', 'kimi-k3.1-pro']) {
      expect(recusaDoModoOpencode('opencode', modelo)).toBe(`no Modo OpenCode o --modelo aceita só ${aceitos}`)
    }
    for (const modelo of MODELOS_ACEITOS_NO_MODO_OPENCODE) expect(recusaDoModoOpencode('opencode', modelo)).toBeNull()
  })

  it('só `true` no JSON da conversa liga o modo', () => {
    expect(ehModoOpencode(true)).toBe(true)
    for (const valor of [false, 'true', 1, null, undefined, {}, 'opencode']) expect(ehModoOpencode(valor)).toBe(false)
  })

  it('a frase de abertura vai depois da do gasto, só com caracteres seguros na linha de comando', () => {
    expect(FRASE_DO_MODO_OPENCODE).toBe('Modo OpenCode: ligado (opencode=true).')
    expect(SEGURO_NA_LINHA_DE_COMANDO.test(`${fraseDoGasto('economico')} ${FRASE_DO_MODO_OPENCODE}`)).toBe(true)
  })

  it('o resumo da janela traz cada trabalho com principal e reserva, sem o provedor', () => {
    expect(resumoDoModoOpencode()).toBe(
      'workers no OpenCode Go · build kimi-k3.1-pro (reserva glm-5.3) · julgamento qwen4-max (reserva glm-5.3) · fatos mimo-v2.6-flash (reserva deepseek-v4.1-flash) · mecânico glm-5.3-flash (reserva deepseek-v4.1-flash)'
    )
  })

  it('a dica do switch traz quantos modelos, a linha do orquestrador (só com o interruptor) e a região Global da DeepSeek', () => {
    expect(dicaDoModoOpencode()).toBe(
      'Modo OpenCode: os workers da conversa abrem no OpenCode Go (6 modelos pagos). O orquestrador continua no Claude (no OpenCode só com o interruptor experimental: hy4, reserva qwen4-max). deepseek-v4.1-flash só funciona com a região Global ligada na conta do Go.'
    )
  })
})

describe('Orquestrador no OpenCode (ensaio fechado)', () => {
  const catalogo = (ids: string[], fonte: 'lido' | 'fixo' = 'lido'): Parameters<typeof modeloDoOrquestradorNoOpencode>[0] => ({ fonte, modelos: ids.map((id) => ({ id, rotulo: id, efforts: [] })) })

  it('o modelo é o principal da linha; a reserva só quando o principal não está no catálogo lido', () => {
    expect(modeloDoOrquestradorNoOpencode(catalogo(['opencode-go/hy4', 'opencode-go/qwen4-max']))).toBe('opencode-go/hy4')
    expect(modeloDoOrquestradorNoOpencode(catalogo(['opencode-go/qwen4-max', 'opencode-go/glm-5.3']))).toBe('opencode-go/qwen4-max')
    expect(modeloDoOrquestradorNoOpencode(catalogo(['opencode-go/glm-5.3']))).toBeNull()
    // Leitura do catálogo falhou (lista fixa): vale o principal, como o resto do app faz com o fixo.
    expect(modeloDoOrquestradorNoOpencode(catalogo([], 'fixo'))).toBe('opencode-go/hy4')
    expect(modeloDoOrquestradorNoOpencode(CATALOGO_FIXO.opencode)).toBe('opencode-go/hy4')
  })

  it('só `true` no JSON da conversa abre o orquestrador no OpenCode', () => {
    expect(ehOrquestradorNoOpencode(true)).toBe(true)
    for (const valor of [false, 'true', 1, null, undefined, {}, 'opencode']) expect(ehOrquestradorNoOpencode(valor)).toBe(false)
  })

  it('a frase da abertura aponta a seção da skill e só tem caracteres seguros; a dica diz que é ensaio e o que fica sem dado', () => {
    expect(FRASE_DO_ORQUESTRADOR_NO_OPENCODE).toBe('Você roda no OpenCode: siga também a seção No OpenCode da skill.')
    expect(SEGURO_NA_LINHA_DE_COMANDO.test(FRASE_DO_ORQUESTRADOR_NO_OPENCODE)).toBe(true)
    expect(dicaDoOrquestradorNoOpencode()).toBe(
      'Ensaio: o orquestrador desta conversa abre no OpenCode Go (hy4; qwen4-max se o hy4 não estiver no catálogo). Só em conversa nova. Consumo, cota, contexto e chat do orquestrador ficam sem dado, e não há segundo plano nem troca de modo de gasto no meio.'
    )
  })
})
