import { describe, expect, it } from 'vitest'
import { type AvisoDeFormato, avisosDoConsumo } from './formatos'
import {
  type ConsumoDaTask,
  chaveDaResposta,
  consumoNaConclusao,
  contaDoClaude,
  contaDoCodex,
  contextoDaStatusline,
  cotaDoCodex,
  cotaNaTela,
  curtoDaJanela,
  dicaDoFable,
  fableDoUso,
  fableNaTela,
  deltaDoCodex,
  formatarHoras,
  formatarTokens,
  hashCurto,
  idade,
  linhaDeConsumo,
  janelaNaTela,
  lerStatusline,
  paraTela,
  respostaDoClaude,
  rotuloDoTempoHumano,
  semDadoNaTela,
  somarTempoHumano,
  taskEmFoco,
  tempoHumanoDoEvento,
  tempoHumanoDosEventos,
  tempoHumanoPorPeriodo,
  textoDaSomaDoTempoHumano,
  textoDaJanela,
  textoDoCusto,
  textoDosTokens,
  zero
} from './uso'

const assistente = (extra: Record<string, unknown> = {}, usage: Record<string, unknown> = {}) => ({
  type: 'assistant',
  uuid: 'u-1',
  requestId: 'req_1',
  timestamp: '2026-11-24T12:00:00.000Z',
  ...extra,
  message: { id: 'msg_1', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 412, cache_read_input_tokens: 1000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_1h_input_tokens: 100 }, ...usage }, ...((extra.message as object) ?? {}) }
})

describe('resposta do Claude (M1, M3, M6)', () => {
  it('chave: message.id + requestId; sem requestId, message.id; sem os dois, uuid (AT-U03)', () => {
    expect(chaveDaResposta({ message: { id: 'm' }, requestId: 'r', uuid: 'u' })).toBe('msg:m:r')
    expect(chaveDaResposta({ message: { id: 'm' }, uuid: 'u' })).toBe('msg:m')
    expect(chaveDaResposta({ message: {}, uuid: 'u' })).toBe('uuid:u')
    expect(chaveDaResposta({})).toBeNull()
  })

  it('separa o cache gravado de 1 h do de 5 min e soma o resto como vem', () => {
    const r = respostaDoClaude(assistente())!
    expect(r.modelo).toBe('claude-opus-5-5')
    expect(r.tokens).toEqual({ entrada: 10, saida: 412, cacheLido: 1000, cacheGravado5m: 200, cacheGravado1h: 100, raciocinio: 0 })
    expect(r.hash).toBe(hashCurto('msg:msg_1:req_1'))
    expect(r.hash).toMatch(/^[0-9a-f]{16}$/)
  })

  it('<synthetic>, linha do usuário e resposta sem chave não contam', () => {
    expect(respostaDoClaude(assistente({ message: { model: '<synthetic>' } }))).toBeNull()
    expect(respostaDoClaude({ type: 'user', message: { content: 'x' } })).toBeNull()
    expect(respostaDoClaude({ type: 'assistant', message: { model: 'claude-opus-5-5', usage: {} } })).toBeNull()
    expect(respostaDoClaude(null)).toBeNull()
  })

  it('Haiku 5.5 acima de 100 mil de entrada vai para a faixa longa do preço', () => {
    const r = respostaDoClaude(assistente({ message: { model: 'claude-haiku-5-5' } }, { input_tokens: 5, cache_read_input_tokens: 120_000 }))!
    expect(r.modelo).toBe('claude-haiku-5-5|longo')
  })
})

describe('Codex: diferença entre totais (Decisão 56, AT-U16)', () => {
  it('soma só as diferenças positivas; a queda da compactação não conta e vira a base', () => {
    let base = null
    const somas = []
    for (const t of [
      { entrada: 1000, emCache: 200, saida: 100, raciocinio: 40 },
      { entrada: 1000, emCache: 200, saida: 100, raciocinio: 40 }, // evento repetido
      { entrada: 3000, emCache: 1200, saida: 300, raciocinio: 90 },
      { entrada: 800, emCache: 0, saida: 50, raciocinio: 0 }, // compactação: o acumulado caiu
      { entrada: 1800, emCache: 500, saida: 150, raciocinio: 10 }
    ]) {
      const d = deltaDoCodex(base, t)
      base = d.base
      somas.push(d.soma)
    }
    const total = somas.reduce((a, b) => ({ entrada: a.entrada + b.entrada, saida: a.saida + b.saida, cacheLido: a.cacheLido + b.cacheLido, raciocinio: a.raciocinio + b.raciocinio }), { entrada: 0, saida: 0, cacheLido: 0, raciocinio: 0 })
    // 1º: 800 nova + 200 cache; 3º: +2000 (1000 cache) → 1000 nova; 4º: nada; 5º: +1000 (500 cache) → 500 nova.
    expect(total).toEqual({ entrada: 800 + 1000 + 500, cacheLido: 200 + 1000 + 500, saida: 100 + 200 + 100, raciocinio: 40 + 50 + 10 })
    expect(somas[3]).toEqual(zero())
  })
})

describe('cota (M8 a M11, Decisões 55 a 58)', () => {
  const agora = new Date(2026, 10, 24, 13, 0).getTime()

  it('sem leitura: "sem dado", nunca 0% (AT-U12)', () => {
    const c = cotaNaTela([], 'claude', agora)
    expect(c.cincoHoras).toEqual({ tipo: 'semDado', motivo: 'sem-leitura' })
    expect(textoDaJanela(c.semana, agora, 'claude')).toBe('sem dado (nenhuma sessão do app respondeu ainda)')
    expect(curtoDaJanela(c.semana, 'claude')).toBe('sem dado')
    expect(curtoDaJanela(cotaNaTela([], 'codex', agora).semana, 'codex')).toBe('sem dado')
    expect(textoDaJanela(cotaNaTela([], 'codex', agora).semana, agora, 'codex')).toBe('sem dado (nenhum arquivo de sessão do Codex)')
    expect(cotaNaTela([], 'claude', agora, true).semana).toEqual({ tipo: 'semDado', motivo: 'sem-node' })
    expect(janelaNaTela(undefined, agora)).toEqual({ tipo: 'semDado', motivo: 'sem-leitura' })
  })

  it('janela que passou do reset: "zerou às 14:00, sem leitura nova"; a semanal segue com a idade (AT-U13)', () => {
    const zera5h = new Date(2026, 10, 24, 14, 0).getTime()
    const lida = lerStatusline(null, 'claude:~/.claude', { five_hour: { used_percentage: 40, resets_at: zera5h / 1000 }, seven_day: { used_percentage: 90, resets_at: (agora + 3 * 86_400_000) / 1000 } }, agora, 'T-00000001')!
    const antes = cotaNaTela([lida], 'claude', agora + 60_000)
    expect(antes.cincoHoras).toMatchObject({ tipo: 'valor', usadoPct: 40 })
    const depois = agora + 2 * 3_600_000 // 15:00
    const c = cotaNaTela([lida], 'claude', depois)
    expect(c.cincoHoras).toEqual({ tipo: 'semDado', motivo: 'zerou', zerouEm: zera5h })
    expect(textoDaJanela(c.cincoHoras, depois, 'claude')).toBe('zerou às 14:00, sem leitura nova')
    expect(textoDaJanela(c.semana, depois, 'claude')).toMatch(/^90% · zera .+ · lida há 2 h$/)
  })

  it('janela vencida: no Codex vira 0% (sem uso desde o reset), no Claude segue "zerou"', () => {
    const zera5h = new Date(2026, 10, 24, 14, 0).getTime()
    const depois = agora + 2 * 3_600_000 // 15:00
    const codex = cotaDoCodex(
      { limit_id: 'codex', primary: { used_percent: 85, window_minutes: 300, resets_at: zera5h / 1000 }, secondary: { used_percent: 44, window_minutes: 10080, resets_at: (agora + 3 * 86_400_000) / 1000 } },
      agora,
      'codex:~/.codex',
      'arquivo'
    )!
    const c = cotaNaTela([codex], 'codex', depois)
    expect(c.cincoHoras).toEqual({ tipo: 'semDado', motivo: 'zerou', zerouEm: zera5h })
    expect(curtoDaJanela(c.cincoHoras, 'codex')).toBe('0%')
    expect(semDadoNaTela(c.cincoHoras, 'codex')).toBe(false)
    expect(textoDaJanela(c.cincoHoras, depois, 'codex')).toBe('0% · zerou às 14:00, sem uso desde então')
    expect(curtoDaJanela(c.semana, 'codex')).toBe('44%')

    const claude = lerStatusline(null, 'claude:~/.claude', { five_hour: { used_percentage: 85, resets_at: zera5h / 1000 } }, agora, 'T-1')!
    const k = cotaNaTela([claude], 'claude', depois)
    expect(curtoDaJanela(k.cincoHoras, 'claude')).toBe('zerou')
    expect(semDadoNaTela(k.cincoHoras, 'claude')).toBe(true)
    expect(textoDaJanela(k.cincoHoras, depois, 'claude')).toBe('zerou às 14:00, sem leitura nova')
    expect(curtoDaJanela(k.semana, 'claude')).toBe('sem dado')
  })

  it('statusline sem rate_limits não muda nada; só com seven_day, a de 5 h vira "a sessão não informou" (AT-U14)', () => {
    const primeira = lerStatusline(null, 'claude:~/.claude', { five_hour: { used_percentage: 12, resets_at: agora / 1000 + 3600 }, seven_day: { used_percentage: 88, resets_at: agora / 1000 + 86400 } }, agora, 'T-1')!
    expect(lerStatusline(primeira, 'claude:~/.claude', undefined, agora + 5000, 'T-1')).toBe(primeira)
    const segunda = lerStatusline(primeira, 'claude:~/.claude', { seven_day: { used_percentage: 90, resets_at: agora / 1000 + 86400 } }, agora + 10_000, 'T-1')!
    const c = cotaNaTela([segunda], 'claude', agora + 20_000)
    expect(c.semana).toMatchObject({ tipo: 'valor', usadoPct: 90 })
    expect(c.cincoHoras).toEqual({ tipo: 'semDado', motivo: 'nao-informou' })
    expect(textoDaJanela(c.cincoHoras, agora, 'claude')).toBe('sem dado (a sessão não informou)')
  })

  it('Codex: a janela vem por window_minutes, não pela posição; plano e reset (AT-U15)', () => {
    const r = cotaDoCodex(
      { limit_id: 'codex', primary: { used_percent: 44, window_minutes: 10080, resets_at: 1795590000 }, secondary: { used_percent: 3, window_minutes: 300, resets_at: 1795144996 }, plan_type: 'team' },
      1795140000000,
      'codex:~/.codex',
      'arquivo'
    )!
    expect(r.cincoHoras).toEqual({ tipo: 'valor', usadoPct: 3, zeraEm: 1795144996000, lidaEm: 1795140000000 })
    expect(r.semana).toMatchObject({ tipo: 'valor', usadoPct: 44 })
    expect(r.plano).toBe('team')
    expect(cotaDoCodex({ limit_id: 'outro', primary: { used_percent: 1, window_minutes: 300, resets_at: 1 } }, 0, 'c', 'a')).toBeNull()
    expect(cotaDoCodex(null, 0, 'c', 'a')).toBeNull()
  })

  it('conta pela pasta de configuração; a padrão tem um nome só (AT-U17, Decisão 58)', () => {
    expect(contaDoClaude('', 'C:\\Users\\M')).toBe('claude:~/.claude')
    expect(contaDoClaude('C:\\Users\\M\\.claude\\', 'C:\\Users\\M')).toBe('claude:~/.claude')
    expect(contaDoClaude('C:\\Contas\\Trabalho', 'C:\\Users\\M')).toBe('claude:c:/contas/trabalho')
    expect(contaDoCodex(undefined, 'C:\\Users\\M')).toBe('codex:~/.codex')
  })

  it('idade da leitura', () => {
    expect(idade(agora, agora + 30_000)).toBe('agora')
    expect(idade(agora, agora + 3 * 60_000)).toBe('há 3 min')
    expect(idade(agora, agora + 5 * 3_600_000)).toBe('há 5 h')
    expect(idade(agora, agora + 3 * 86_400_000)).toBe('há 3 d')
  })
})

describe('contexto usado pela statusline', () => {
  it('lê o percentual e a janela; percentual nulo ou bloco ausente é sem dado; janela inválida fica nula', () => {
    expect(contextoDaStatusline({ used_percentage: 37, context_window_size: 200000 })).toEqual({ usadoPct: 37, janela: 200000 })
    expect(contextoDaStatusline({ used_percentage: 140, context_window_size: 0 })).toEqual({ usadoPct: 100, janela: null })
    expect(contextoDaStatusline({ used_percentage: null, context_window_size: 200000 })).toBeNull()
    expect(contextoDaStatusline(undefined)).toBeNull()
    expect(contextoDaStatusline([37])).toBeNull()
  })
})

describe('task em foco (M5, Decisão 54, AT-U07)', () => {
  const focos = [
    { em: 100, task: 'a' },
    { em: 200, task: 'b' },
    { em: 300, task: 'a' }
  ]
  it('a do último evento até a resposta; antes de qualquer evento, nenhuma', () => {
    expect(taskEmFoco(focos, 50)).toBeNull()
    expect(taskEmFoco(focos, 100)).toBe('a')
    expect(taskEmFoco(focos, 250)).toBe('b')
    expect(taskEmFoco(focos, 1000)).toBe('a')
    expect(taskEmFoco([], 10)).toBeNull()
  })
})

describe('consumo na tela (S1, AT-U23)', () => {
  it('modelo fora da tabela: "sem preço" e custo parcial, sem somar 0', () => {
    const t = { ...zero(), entrada: 1_000_000, saida: 1_000_000 }
    const c = paraTela({ 'claude-opus-5-5': t, 'modelo-novo-9': t })
    expect(c.custo).toBeCloseTo(24, 6)
    expect(c.semPreco).toBe(true)
    expect(c.porModelo.find((m) => m.modelo === 'modelo-novo-9')?.custo).toBeNull()
    expect(textoDoCusto(c)).toBe('≈ US$ 24,00 (preço de API, parcial: há modelo sem preço)')
    expect(textoDoCusto(paraTela({ 'modelo-novo-9': t }))).toBe('sem preço')
  })

  it('a faixa longa entra no mesmo modelo na tela', () => {
    const t = { ...zero(), entrada: 1000 }
    const c = paraTela({ 'claude-haiku-5-5': t, 'claude-haiku-5-5|longo': t })
    expect(c.porModelo).toHaveLength(1)
    expect(c.porModelo[0].tokens.entrada).toBe(2000)
  })

  it('números em mil e mi', () => {
    expect(formatarTokens(412)).toBe('412')
    expect(formatarTokens(12_345)).toBe('12 mil')
    expect(formatarTokens(4_100_000)).toBe('4,1 mi')
  })
})

describe('consumo na conclusão (U2, Decisão 6, AT-C01, AT-C02)', () => {
  const t = { ...zero(), entrada: 215_000, saida: 12_300, cacheLido: 4_000_000, cacheGravado5m: 50_000, cacheGravado1h: 50_000, raciocinio: 7 }
  const daTask = (porModelo: Record<string, typeof t>, extra: { parcial?: boolean; lendo?: boolean } = {}): ConsumoDaTask => ({
    total: paraTela(porModelo, extra.parcial ?? false),
    orquestrador: null,
    orquestradorOrigem: null,
    workers: zero(),
    subagentes: zero(),
    semTask: null,
    porWorker: {},
    lendo: extra.lendo ?? false
  })
  const agora = new Date('2026-11-26T15:04:00.000Z')

  it('completo: custo, tokens e a linha com os mesmos textos do painel', () => {
    const c = daTask({ 'claude-opus-5-5': t })
    const r = consumoNaConclusao(c, agora)
    expect(r).toEqual({
      custo: c.total.custo,
      semPreco: false,
      tokens: t,
      parcial: false,
      motivoParcial: null,
      lidoEm: '2026-11-26T15:04:00.000Z',
      linha: `${textoDosTokens(c.total.tokens)} · ${textoDoCusto(c.total)}`
    })
    expect(r?.custo).toBeGreaterThan(0)
    expect(r?.linha).toBe('12 mil saída · 215 mil entrada · 4,1 mi cache · ' + textoDoCusto(c.total))
    // Sem a parte "parcial", a linha é a mesma do painel.
    expect(r?.linha).toBe(linhaDeConsumo(c.total))
  })

  it('parcial por parte sem transcrição, pela primeira leitura e pelos dois', () => {
    expect(consumoNaConclusao(daTask({ 'claude-opus-5-5': t }, { parcial: true }), agora)).toMatchObject({ parcial: true, motivoParcial: 'há parte sem transcrição' })
    expect(consumoNaConclusao(daTask({ 'claude-opus-5-5': t }, { lendo: true }), agora)).toMatchObject({ parcial: true, motivoParcial: 'a primeira leitura não terminou' })
    const dois = consumoNaConclusao(daTask({ 'claude-opus-5-5': t }, { parcial: true, lendo: true }), agora)
    expect(dois).toMatchObject({ parcial: true, motivoParcial: 'há parte sem transcrição; a primeira leitura não terminou' })
    expect(dois?.linha).not.toContain('parcial (')
  })

  it('modelo sem preço: semPreco e o texto do painel; nenhum com preço: custo nulo', () => {
    const misto = consumoNaConclusao(daTask({ 'claude-opus-5-5': t, 'modelo-novo-9': t }), agora)
    expect(misto?.semPreco).toBe(true)
    expect(misto?.linha).toContain('parcial: há modelo sem preço')
    const semNenhum = consumoNaConclusao(daTask({ 'modelo-novo-9': t }), agora)
    expect(semNenhum).toMatchObject({ custo: null, semPreco: true })
    expect(semNenhum?.linha.endsWith('sem preço')).toBe(true)
  })

  it('task sem consumo no tracker: nulo', () => {
    expect(consumoNaConclusao(undefined, agora)).toBeNull()
  })

  it('formato desconhecido (A1): o mesmo aviso que põe a etiqueta no painel marca o consumo gravado como parcial', () => {
    const aviso = (formato: AvisoDeFormato['formato']): AvisoDeFormato => ({ formato, campos: ['message.usage'], vezes: 2, origem: 'x.jsonl', vistoEm: 1 })
    // O `UsoNoRetrato.formatos` como o painel o recebe: um formato do consumo e um que não é (cota do Codex).
    const formatos = [aviso('transcricao-claude'), aviso('rate-limits-codex')]
    expect(avisosDoConsumo(formatos).map((a) => a.formato)).toEqual(['transcricao-claude'])
    const r = consumoNaConclusao(daTask({ 'claude-opus-5-5': zero() }), agora, formatos)
    expect(r).toMatchObject({ parcial: true, motivoParcial: 'formato desconhecido: transcricao-claude' })
    expect(r?.linha).not.toContain('parcial (')
    // Ao lado dos outros motivos, na ordem de sempre; dois formatos do consumo saem juntos.
    const todos = consumoNaConclusao(daTask({ 'claude-opus-5-5': t }, { parcial: true, lendo: true }), agora, [...formatos, aviso('token-count-codex')])
    expect(todos?.motivoParcial).toBe('há parte sem transcrição; a primeira leitura não terminou; formato desconhecido: transcricao-claude, token-count-codex')
    // Sem aviso do consumo (o painel não mostra a etiqueta), nada muda.
    expect(consumoNaConclusao(daTask({ 'claude-opus-5-5': t }), agora, [aviso('rate-limits-codex')])).toMatchObject({ parcial: false, motivoParcial: null })
    expect(consumoNaConclusao(daTask({ 'claude-opus-5-5': t }), agora, undefined)).toMatchObject({ parcial: false, motivoParcial: null })
  })

  it('os tokens gravados não mudam quando o tracker segue somando', () => {
    const c = daTask({ 'claude-opus-5-5': t })
    const r = consumoNaConclusao(c, agora)
    c.total.tokens.saida += 1
    expect(r?.tokens.saida).toBe(12_300)
  })
})

describe('Fable pelo /api/oauth/usage (D-003)', () => {
  const AGORA = Date.parse('2026-11-24T15:00:00.000Z')
  const ZERA = Date.parse('2026-11-28T03:00:00.000Z')

  it('limits[] com weekly_scoped e modelo "fable": usa percent e resets_at em ISO', () => {
    const r = {
      five_hour: { utilization: 12, resets_at: '2026-11-24T18:00:00Z' },
      limits: [
        { kind: 'weekly_scoped', percent: 90, resets_at: '2026-11-28T03:00:00Z', scope: { model: { display_name: 'Opus' } } },
        { kind: 'session', percent: 50, resets_at: '2026-11-28T03:00:00Z', scope: { model: { display_name: 'Fable' } } },
        { kind: 'weekly_scoped', percent: 37, resets_at: '2026-11-28T03:00:00Z', scope: { model: { display_name: '  Fable ' } } }
      ]
    }
    expect(fableDoUso(r, AGORA)).toEqual({ tipo: 'valor', usadoPct: 37, zeraEm: ZERA, lidaEm: AGORA })
  })

  it('nomes antigos: fable_weekly, fable_seven_day e seven_day_fable, com utilization ou used_percentage e epoch em segundos', () => {
    const epoch = ZERA / 1000
    expect(fableDoUso({ fable_weekly: { utilization: 20, resets_at: epoch } }, AGORA)).toMatchObject({ tipo: 'valor', usadoPct: 20, zeraEm: ZERA })
    expect(fableDoUso({ fable_seven_day: { used_percentage: 21, resets_at: epoch } }, AGORA)).toMatchObject({ usadoPct: 21, zeraEm: ZERA })
    expect(fableDoUso({ seven_day_fable: { utilization: 22, resets_at: '2026-11-28T03:00:00Z' } }, AGORA)).toMatchObject({ usadoPct: 22, zeraEm: ZERA })
    // limits[] sem o Fable cai nos nomes antigos
    expect(fableDoUso({ limits: [{ kind: 'weekly_scoped', percent: 5, scope: { model: { display_name: 'Opus' } } }], fable_weekly: { utilization: 7, resets_at: epoch } }, AGORA)).toMatchObject({ usadoPct: 7 })
  })

  it('resposta sem o Fable: "a conta não informou", nunca 0%', () => {
    const l = fableDoUso({ five_hour: { utilization: 10, resets_at: '2026-11-24T18:00:00Z' }, seven_day: { utilization: 30, resets_at: '2026-11-28T03:00:00Z' } }, AGORA)
    expect(l).toEqual({ tipo: 'naoInformada', lidaEm: AGORA })
    expect(fableDoUso(null, AGORA).tipo).toBe('naoInformada')
    expect(fableDoUso({ fable_weekly: { utilization: 'x', resets_at: 1 } }, AGORA).tipo).toBe('naoInformada')
    const f = { conta: 'claude:~/.claude', semana: l, tentadaEm: AGORA, motivo: null, proximaEm: null }
    expect(dicaDoFable(f, AGORA)).toContain('a conta não informou')
  })

  it('valores fora de faixa ficam entre 0 e 100', () => {
    expect(fableDoUso({ fable_weekly: { utilization: 130, resets_at: ZERA } }, AGORA)).toMatchObject({ usadoPct: 100 })
    expect(fableDoUso({ limits: [{ kind: 'weekly_scoped', percent: -4, resets_at: ZERA, scope: { model: { display_name: 'fable' } } }] }, AGORA)).toMatchObject({ usadoPct: 0 })
  })

  it('na tela: credencial vence o valor, limite guarda o último valor, janela vencida "zerou" (regra do Claude)', () => {
    const semana = { tipo: 'valor' as const, usadoPct: 37, zeraEm: ZERA, lidaEm: AGORA }
    const base = { conta: 'claude:~/.claude', semana, tentadaEm: AGORA, motivo: null, proximaEm: null }
    expect(fableNaTela(null, AGORA)).toEqual({ tipo: 'semDado', motivo: 'sem-leitura' })
    expect(curtoDaJanela(fableNaTela(base, AGORA), 'claude')).toBe('37%')
    expect(fableNaTela({ ...base, motivo: 'token-vencido' }, AGORA)).toEqual({ tipo: 'semDado', motivo: 'token-vencido' })
    expect(fableNaTela({ ...base, motivo: 'sem-login', semana: null }, AGORA)).toEqual({ tipo: 'semDado', motivo: 'sem-login' })
    expect(fableNaTela({ ...base, motivo: 'limite', proximaEm: AGORA + 3_600_000 }, AGORA).tipo).toBe('valor')
    expect(fableNaTela({ ...base, semana: null, motivo: 'limite', proximaEm: AGORA + 3_600_000 }, AGORA)).toEqual({ tipo: 'semDado', motivo: 'limite' })
    const vencida = fableNaTela(base, ZERA + 1)
    expect(curtoDaJanela(vencida, 'claude')).toBe('zerou')
    expect(dicaDoFable({ ...base, motivo: 'token-vencido' }, AGORA)).toContain('token vencido')
    expect(dicaDoFable({ ...base, semana: null, motivo: 'limite', proximaEm: AGORA + 3_600_000 }, AGORA)).toContain('limite de consultas: nova tentativa às')
    expect(dicaDoFable({ ...base, semana: null, motivo: 'falha' }, AGORA)).toContain('a consulta falhou')
  })
})

describe('tempo humano estimado por task', () => {
  const concluida = (extra: Record<string, unknown> = {}) => ({ v: 1, em: '2026-12-10T15:00:00.000Z', tipo: 'task-concluida', ator: 'orquestrador', ...extra })

  it('lê o tempoHumano do último task-concluida; evento sem o campo (task antiga) dá nulo', () => {
    const eventos = [{ tipo: 'task-criada', em: '2026-12-10T10:00:00.000Z' }, concluida({ tempoHumano: { horas: 1.5, motivo: 'script e painel' } })]
    expect(tempoHumanoDosEventos(eventos)).toEqual({ horas: 1.5, motivo: 'script e painel', em: '2026-12-10T15:00:00.000Z' })
    expect(tempoHumanoDosEventos([concluida()])).toBeNull()
    expect(tempoHumanoDosEventos([concluida({ consumo: { custo: 4.2 } })])).toBeNull()
    expect(tempoHumanoDosEventos([{ tipo: 'task-criada' }])).toBeNull()
    expect(tempoHumanoDosEventos([])).toBeNull()
  })

  it('valor torto no evento não quebra: horas não positivas ou não numéricas dão nulo; motivo ausente vira vazio', () => {
    for (const t of [null, 'duas', { horas: '2' }, { horas: 0 }, { horas: -1 }, { horas: Number.NaN }, { horas: Number.POSITIVE_INFINITY }]) {
      expect(tempoHumanoDoEvento(concluida({ tempoHumano: t }))).toBeNull()
    }
    expect(tempoHumanoDoEvento(concluida({ tempoHumano: { horas: 3 } }))).toEqual({ horas: 3, motivo: '' })
    expect(tempoHumanoDoEvento(null)).toBeNull()
  })

  it('texto: "humano: ~1,5 h", vírgula decimal e até duas casas', () => {
    expect(rotuloDoTempoHumano({ horas: 1.5, motivo: '' })).toBe('humano: ~1,5 h')
    expect(formatarHoras(12)).toBe('12 h')
    expect(formatarHoras(1 / 3)).toBe('0,33 h')
  })

  it('soma por período pela hora da conclusão; task sem estimativa fica de fora', () => {
    const agora = new Date(2026, 11, 10, 15, 0).getTime()
    const em = (dias: number, hora = 12) => ({ horas: 0, motivo: '', em: new Date(2026, 11, 10 - dias, hora, 0).toISOString() })
    const tasks = [
      { tempoHumano: { ...em(0, 9), horas: 1.5 } },
      { tempoHumano: { ...em(1), horas: 2 } },
      { tempoHumano: { ...em(10), horas: 8 } },
      { tempoHumano: { ...em(60), horas: 40 } },
      { tempoHumano: null },
      {},
      { tempoHumano: { horas: 3, motivo: '', em: 'sem hora' } }
    ]
    const somas = tempoHumanoPorPeriodo(tasks, agora)
    expect(somas.hoje).toEqual({ horas: 1.5, tasks: 1 })
    expect(somas.semana).toEqual({ horas: 3.5, tasks: 2 })
    expect(somas.mes).toEqual({ horas: 11.5, tasks: 3 })
    expect(somas.tudo).toEqual({ horas: 54.5, tasks: 5 })
    expect(somarTempoHumano([], null)).toEqual({ horas: 0, tasks: 0 })
    expect(textoDaSomaDoTempoHumano(somas.semana)).toBe('~3,5 h (2 tasks)')
    expect(textoDaSomaDoTempoHumano(somas.hoje)).toBe('~1,5 h (1 task)')
    expect(textoDaSomaDoTempoHumano({ horas: 0, tasks: 0 })).toBe('nada')
  })
})
