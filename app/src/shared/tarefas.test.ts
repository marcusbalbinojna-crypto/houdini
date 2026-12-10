import { describe, expect, it } from 'vitest'
import {
  type ConferenciaDoApp,
  type ContextoDoRelogio,
  INSTRUCAO_DO_RESULTADO,
  LIMITE_DE_APPS_DA_TAREFA,
  MENSAGEM_DOS_CAMPOS_DO_CRON,
  MENSAGEM_SEM_APPS,
  MENSAGEM_SEM_COMPUTER_USE,
  MOTIVOS_DA_PERDA,
  atalhoDoCron,
  cronDoAtalho,
  decidirDisparos,
  formatarAtraso,
  lerCron,
  lerResultado,
  motivoDaPerda,
  motivoNoHistorico,
  proximos,
  textoDaNotificacao,
  textoDasPuladas,
  validarProgramada
} from './tarefas'

/** Data local (a das Tarefas é a hora local do Windows). */
const local = (a: number, mes: number, dia: number, h = 0, m = 0): Date => new Date(a, mes - 1, dia, h, m)
const ms = (d: Date): number => d.getTime()

const contexto = (c: Partial<ContextoDoRelogio> = {}): ContextoDoRelogio => ({ emCurso: false, bloqueada: false, iniciadoEm: 0, ligadoEm: 0, intervalos: [], ...c })
const programada = (horario: string, conferidoAte: Date, extra: { computerUse?: boolean } = {}) => ({ id: 'P-1a2b3c', horario, computerUse: extra.computerUse ?? false, conferidoAte: conferidoAte.toISOString() })

describe('cron de 5 campos (T3, Decisão 142)', () => {
  it('recusa cron inválido com a mensagem do campo (AT-T02)', () => {
    const r1 = lerCron('61 * * * *')
    expect(r1.ok).toBe(false)
    expect(!r1.ok && r1.motivo).toMatch(/minuto fora de 0 a 59/)
    const r2 = lerCron('* * *')
    expect(r2).toEqual({ ok: false, motivo: MENSAGEM_DOS_CAMPOS_DO_CRON })
    for (const ruim of ['', '* * * * * *', '0 24 * * *', '0 8 0 * *', '0 8 * 13 *', '0 8 * * 8', '0 8 * * 5-1', '*/0 * * * *', 'a b c d e', 42]) {
      expect(lerCron(ruim).ok).toBe(false)
    }
  })

  it('lê números, listas, faixas, passos, e o domingo como 0 ou 7', () => {
    const r = lerCron('*/15 8-10 1,15 * 7')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.cron.minutos).toEqual([0, 15, 30, 45])
    expect(r.cron.horas).toEqual([8, 9, 10])
    expect([...r.cron.diasDoMes]).toEqual([1, 15])
    expect([...r.cron.diasDaSemana]).toEqual([0])
    const passo = lerCron('5/20 * * * *')
    expect(passo.ok && passo.cron.minutos).toEqual([5, 25, 45])
  })

  it('mostra os próximos horários e respeita a virada do mês', () => {
    const de = local(2026, 12, 30, 9, 0)
    expect(proximos('30 8 * * *', de, 3).map((d) => [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()])).toEqual([
      [12, 31, 8, 30],
      [1, 1, 8, 30],
      [1, 2, 8, 30]
    ])
    // Fevereiro de 2027 não tem dia 30: o próximo "dia 30" depois de 31/01 é em março.
    expect(proximos('0 12 30 * *', local(2027, 1, 31), 1).map((d) => [d.getMonth() + 1, d.getDate()])).toEqual([[3, 30]])
  })

  it('dia do mês e dia da semana restritos valem em "ou", como o cron clássico', () => {
    // 01/12/2026 é terça. "Dia 1 ou sexta": 01 (ter), 04 (sex), 11 (sex).
    const dias = proximos('0 9 1 * 5', local(2026, 11, 30, 23, 0), 3).map((d) => d.getDate())
    expect(dias).toEqual([1, 4, 11])
    // Só o dia da semana restrito: só as sextas.
    expect(proximos('0 9 * * 5', local(2026, 11, 30, 23, 0), 2).map((d) => d.getDate())).toEqual([4, 11])
  })

  it('pula a hora que não existe no dia (horário de verão), sem repetir nem inventar horário', () => {
    // Em 04/11/2018 o Brasil adiantou o relógio à meia-noite: 00:00 não existiu em São Paulo. Em qualquer fuso, os
    // horários devolvidos são 00:00 locais de verdade, em ordem.
    const r = proximos('0 0 * * *', local(2018, 11, 3, 12, 0), 3)
    expect(r).toHaveLength(3)
    for (const d of r) expect([d.getHours(), d.getMinutes()]).toEqual([0, 0])
    expect(r[0] < r[1] && r[1] < r[2]).toBe(true)
  })

  it('os atalhos geram cron e voltam dele para o formulário', () => {
    expect(cronDoAtalho({ tipo: 'todo-dia', hora: 8, minuto: 30, dias: [] })).toBe('30 8 * * *')
    expect(cronDoAtalho({ tipo: 'dias-uteis', hora: 8, minuto: 30, dias: [] })).toBe('30 8 * * 1-5')
    expect(cronDoAtalho({ tipo: 'dias', hora: 8, minuto: 30, dias: [5, 1, 3, 3] })).toBe('30 8 * * 1,3,5')
    expect(cronDoAtalho({ tipo: 'dias', hora: 8, minuto: 30, dias: [] })).toBeNull()
    expect(cronDoAtalho({ tipo: 'todo-dia', hora: 24, minuto: 0, dias: [] })).toBeNull()
    expect(atalhoDoCron('30 8 * * 1,3,5')).toEqual({ tipo: 'dias', hora: 8, minuto: 30, dias: [1, 3, 5] })
    expect(atalhoDoCron('30 8 * * 1-5')).toEqual({ tipo: 'dias-uteis', hora: 8, minuto: 30, dias: [] })
    expect(atalhoDoCron('*/5 * * * *')).toBeNull()
  })
})

describe('validarProgramada (T2)', () => {
  const base = { nome: 'Downloads novos', pedido: 'Liste os arquivos novos em Downloads', projetoId: 'P-x', horario: '30 8 * * *' }

  it('aceita o mínimo, com gasto Padrão, ativa e 30 min por padrão', () => {
    const r = validarProgramada(base, ['P-x'])
    expect(r).toEqual({ ok: true, valor: { ...base, gasto: 'padrao', ativa: true, computerUse: false, apps: [], atalhosDeSistema: false, tempoMaximoMin: 30 } })
  })

  it('recusa cada campo com a própria mensagem', () => {
    const r = validarProgramada({ nome: '', pedido: ' ', projetoId: 'P-y', horario: '61 * * * *', gasto: 'turbo', tempoMaximoMin: 4 }, ['P-x'])
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(Object.keys(r.erros).sort()).toEqual(['gasto', 'horario', 'nome', 'pedido', 'projetoId', 'tempoMaximoMin'])
    expect(r.erros.tempoMaximoMin).toBe('o tempo máximo vai de 5 a 120 minutos')
  })

  it('tempo máximo de 5 a 120 (R5)', () => {
    expect(validarProgramada({ ...base, tempoMaximoMin: 5 }, ['P-x']).ok).toBe(true)
    expect(validarProgramada({ ...base, tempoMaximoMin: 120 }, ['P-x']).ok).toBe(true)
    expect(validarProgramada({ ...base, tempoMaximoMin: 121 }, ['P-x']).ok).toBe(false)
    expect(validarProgramada({ ...base, tempoMaximoMin: 30.5 }, ['P-x']).ok).toBe(false)
  })

  it('sem a central do computer use, a Tarefa com computer use é recusada ao salvar', () => {
    const r = validarProgramada({ ...base, computerUse: true, apps: [{ executavel: 'calc', nome: 'Calculadora' }] }, ['P-x'])
    expect(r.ok).toBe(false)
    expect(!r.ok && r.erros.computerUse).toBe(MENSAGEM_SEM_COMPUTER_USE)
  })

  describe('computer use na Tarefa (T11, R1, R4)', () => {
    // A conferência do processo principal (conferirSemprePermitido): a lista negada e os protegidos recusam.
    const conferirApp = (e: unknown): ConferenciaDoApp => {
      const t = typeof e === 'string' ? e.trim().toLowerCase().replace(/\.exe$/, '') : ''
      if (!t) return { chave: null, motivo: 'falta o nome do executável' }
      if (t === 'cmd') return { chave: null, motivo: 'cmd está na lista negada do computer use (shell do Windows)' }
      return { chave: t, motivo: null }
    }
    const computer = { indisponivel: null, conferirApp }

    it('a lista de apps passa pela conferência, sai com a chave e sem repetir; os atalhos de sistema ficam como marcados', () => {
      const r = validarProgramada({ ...base, computerUse: true, atalhosDeSistema: true, apps: [{ executavel: 'Calc.exe', nome: 'Calculadora' }, { executavel: 'calc', nome: 'outra' }, { executavel: 'excel', nome: '' }] }, ['P-x'], { computer })
      expect(r.ok && r.valor).toMatchObject({ computerUse: true, atalhosDeSistema: true, apps: [{ executavel: 'calc', nome: 'Calculadora' }, { executavel: 'excel', nome: 'excel' }] })
    })

    it('app da lista negada é recusado com o motivo, no campo apps', () => {
      const r = validarProgramada({ ...base, computerUse: true, apps: [{ executavel: 'calc', nome: 'Calculadora' }, { executavel: 'cmd', nome: 'Prompt' }] }, ['P-x'], { computer })
      expect(!r.ok && r.erros.apps).toBe('cmd: cmd está na lista negada do computer use (shell do Windows)')
    })

    it('lista vazia é recusada: a lista é a aprovação da Tarefa', () => {
      const r = validarProgramada({ ...base, computerUse: true, apps: [] }, ['P-x'], { computer })
      expect(!r.ok && r.erros.apps).toBe(MENSAGEM_SEM_APPS)
    })

    it('mais de 20 apps é recusado', () => {
      const apps = Array.from({ length: LIMITE_DE_APPS_DA_TAREFA + 1 }, (_, i) => ({ executavel: `app${i}`, nome: `App ${i}` }))
      expect(validarProgramada({ ...base, computerUse: true, apps }, ['P-x'], { computer }).ok).toBe(false)
    })

    it('computer use indisponível (sem node, instalação alterada): recusado com o motivo da chave', () => {
      const r = validarProgramada({ ...base, computerUse: true, apps: [{ executavel: 'calc', nome: 'Calculadora' }] }, ['P-x'], { computer: { ...computer, indisponivel: 'precisa do Node.js instalado, como os ganchos' } })
      expect(!r.ok && r.erros.computerUse).toBe('precisa do Node.js instalado, como os ganchos')
    })

    it('sem computer use, a lista só tem o formato conferido e fica como veio (U3, U5); os atalhos de sistema saem desligados', () => {
      const r = validarProgramada({ ...base, computerUse: false, atalhosDeSistema: true, apps: [{ executavel: 'cmd', nome: 'x' }] }, ['P-x'], { computer })
      expect(r.ok && r.valor).toMatchObject({ computerUse: false, apps: [{ executavel: 'cmd', nome: 'x' }], atalhosDeSistema: false })
      expect(validarProgramada({ ...base, computerUse: false, apps: [null] }, ['P-x']).ok).toBe(false)
      expect(validarProgramada({ ...base, computerUse: false, apps: 'calc' }, ['P-x'])).toMatchObject({ ok: false, erros: { apps: 'lista de apps inválida' } })
      // Ligando a chave, a mesma lista passa pela lista negada.
      expect(validarProgramada({ ...base, computerUse: true, apps: [{ executavel: 'cmd', nome: 'x' }] }, ['P-x'], { computer }).ok).toBe(false)
    })
  })
})

describe('decidirDisparos (T8, Decisão 138)', () => {
  it('nenhum horário no período: nada, e o conferidoAte vai para agora', () => {
    const agora = local(2026, 12, 9, 8, 0)
    const d = decidirDisparos(programada('30 8 * * *', local(2026, 12, 9, 7, 0)), agora, contexto())
    expect(d).toEqual({ disparo: null, pulados: [], conferidoAte: agora.toISOString(), esperando: null })
  })

  it('no horário: dispara sem atraso', () => {
    const agora = local(2026, 12, 9, 8, 31)
    const d = decidirDisparos(programada('30 8 * * *', local(2026, 12, 9, 8, 29)), agora, contexto())
    expect(d.disparo).toEqual({ previstoPara: local(2026, 12, 9, 8, 30).toISOString(), atrasoMin: 0, motivo: null })
    expect(d.conferidoAte).toBe(agora.toISOString())
  })

  it('Houdini fechado das 8h às 10h: roda uma vez, com 2h00 de atraso (AT-T06)', () => {
    const agora = local(2026, 12, 9, 10, 0)
    const d = decidirDisparos(programada('0 8 * * *', local(2026, 12, 8, 23, 0)), agora, contexto({ iniciadoEm: ms(agora) - 5_000, ligadoEm: ms(local(2026, 12, 9, 7, 0)) }))
    expect(d.disparo).toEqual({ previstoPara: local(2026, 12, 9, 8, 0).toISOString(), atrasoMin: 120, motivo: MOTIVOS_DA_PERDA.fechado })
    expect(d.pulados).toEqual([])
    expect(motivoNoHistorico({ estado: 'feito', ...(d.disparo as { atrasoMin: number; motivo: string }) })).toBe('rodou com 2h00 de atraso: o Houdini estava fechado')
  })

  it('aberto só no dia seguinte: o de ontem vira pulado, com o motivo (AT-T06)', () => {
    const agora = local(2026, 12, 10, 7, 0)
    const d = decidirDisparos(programada('0 8 * * *', local(2026, 12, 8, 23, 0)), agora, contexto({ iniciadoEm: ms(agora) - 1_000, ligadoEm: ms(local(2026, 12, 9, 6, 0)) }))
    expect(d.disparo).toBeNull()
    expect(d.pulados).toEqual([{ previstoPara: local(2026, 12, 9, 8, 0).toISOString(), motivo: MOTIVOS_DA_PERDA.fechado }])
  })

  it('a cada 5 min com o Houdini fechado por 1 h: uma execução atrasada, não doze (AT-T07)', () => {
    const agora = local(2026, 12, 9, 15, 2)
    const d = decidirDisparos(programada('*/5 * * * *', local(2026, 12, 9, 13, 59)), agora, contexto({ iniciadoEm: ms(agora) }))
    expect(d.disparo?.previstoPara).toBe(local(2026, 12, 9, 15, 0).toISOString())
    expect(d.disparo?.atrasoMin).toBe(0)
    const fechadoUmaHora = decidirDisparos(programada('*/5 * * * *', local(2026, 12, 9, 13, 59)), local(2026, 12, 9, 15, 4), contexto({ iniciadoEm: ms(local(2026, 12, 9, 15, 4)) }))
    expect(fechadoUmaHora.disparo?.atrasoMin).toBe(4)
    expect(fechadoUmaHora.pulados).toEqual([])
  })

  it('vários dias perdidos: um pulado por dia', () => {
    const agora = local(2026, 12, 12, 7, 0)
    const d = decidirDisparos(programada('0 8 * * *', local(2026, 12, 8, 23, 0)), agora, contexto({ iniciadoEm: ms(agora) }))
    expect(d.pulados.map((p) => new Date(p.previstoPara).getDate())).toEqual([9, 10, 11])
    expect(d.disparo).toBeNull()
  })

  it('execução em curso: o horário de hoje espera, e o conferidoAte não passa dele (AT-T15)', () => {
    const agora = local(2026, 12, 9, 9, 1)
    const p = programada('* * * * *', local(2026, 12, 9, 9, 0))
    const d = decidirDisparos(p, agora, contexto({ emCurso: true }))
    expect(d.disparo).toBeNull()
    expect(d.esperando).toBe(MOTIVOS_DA_PERDA.emCurso)
    expect(Date.parse(d.conferidoAte)).toBeLessThan(ms(local(2026, 12, 9, 9, 1)))
    // A execução terminou às 9h05: o pendente roda atrasado, com o motivo do intervalo em curso.
    const depois = decidirDisparos(
      { ...p, conferidoAte: d.conferidoAte },
      local(2026, 12, 9, 9, 5, ),
      contexto({ intervalos: [{ de: ms(local(2026, 12, 9, 9, 0)), ate: ms(local(2026, 12, 9, 9, 4)), tipo: 'em-curso', programada: 'P-1a2b3c' }] })
    )
    expect(depois.disparo?.previstoPara).toBe(local(2026, 12, 9, 9, 5).toISOString())
    expect(depois.disparo?.atrasoMin).toBe(0)
  })

  it('tela bloqueada só segura a Tarefa com computer use (R6)', () => {
    const agora = local(2026, 12, 9, 8, 30)
    const conferido = local(2026, 12, 9, 8, 0)
    expect(decidirDisparos(programada('30 8 * * *', conferido), agora, contexto({ bloqueada: true })).disparo).not.toBeNull()
    const com = decidirDisparos(programada('30 8 * * *', conferido, { computerUse: true }), agora, contexto({ bloqueada: true }))
    expect(com.disparo).toBeNull()
    expect(com.esperando).toBe(MOTIVOS_DA_PERDA.bloqueada)
    // Desbloqueou às 8h40: roda atrasada com o motivo da tela bloqueada.
    const intervalos = [{ de: ms(local(2026, 12, 9, 8, 20)), ate: ms(local(2026, 12, 9, 8, 40)), tipo: 'bloqueada' as const }]
    const depois = decidirDisparos(programada('30 8 * * *', new Date(com.conferidoAte), { computerUse: true }), local(2026, 12, 9, 8, 40), contexto({ intervalos }))
    expect(depois.disparo).toEqual({ previstoPara: local(2026, 12, 9, 8, 30).toISOString(), atrasoMin: 10, motivo: MOTIVOS_DA_PERDA.bloqueada })
  })

  it('conferidoAte no futuro (relógio mudado) volta para agora, sem disparar', () => {
    const agora = local(2026, 12, 9, 8, 0)
    const d = decidirDisparos(programada('* * * * *', local(2026, 12, 10, 8, 0)), agora, contexto())
    expect(d).toEqual({ disparo: null, pulados: [], conferidoAte: agora.toISOString(), esperando: null })
  })
})

describe('motivoDaPerda (Decisão 138)', () => {
  const p = { id: 'P-1a2b3c', computerUse: true }
  const h = 1_000_000
  const i = (tipo: 'suspenso' | 'bloqueada' | 'em-curso', programadaId?: string) => ({ de: h - 10, ate: h + 10, tipo, ...(programadaId ? { programada: programadaId } : {}) })

  it('cada um dos seis motivos', () => {
    expect(motivoDaPerda(h, p, contexto({ intervalos: [i('em-curso', 'P-1a2b3c')] }))).toBe(MOTIVOS_DA_PERDA.emCurso)
    expect(motivoDaPerda(h, p, contexto({ intervalos: [i('bloqueada')] }))).toBe(MOTIVOS_DA_PERDA.bloqueada)
    expect(motivoDaPerda(h, p, contexto({ intervalos: [i('suspenso')] }))).toBe(MOTIVOS_DA_PERDA.suspenso)
    expect(motivoDaPerda(h, p, contexto({ ligadoEm: h + 1, iniciadoEm: h + 2 }))).toBe(MOTIVOS_DA_PERDA.desligado)
    expect(motivoDaPerda(h, p, contexto({ ligadoEm: h - 1, iniciadoEm: h + 2 }))).toBe(MOTIVOS_DA_PERDA.fechado)
    expect(motivoDaPerda(h, p, contexto({ ligadoEm: h - 2, iniciadoEm: h - 1 }))).toBe(MOTIVOS_DA_PERDA.semConferir)
  })

  it('a precedência: em curso, bloqueada, suspenso, desligado, fechado', () => {
    const todos = contexto({ ligadoEm: h + 1, iniciadoEm: h + 2, intervalos: [i('suspenso'), i('bloqueada'), i('em-curso', 'P-1a2b3c')] })
    expect(motivoDaPerda(h, p, todos)).toBe(MOTIVOS_DA_PERDA.emCurso)
    // Em curso de outra Tarefa não conta; bloqueada sem computer use também não.
    expect(motivoDaPerda(h, { ...p, computerUse: false }, contexto({ ligadoEm: h + 1, iniciadoEm: h + 2, intervalos: [i('em-curso', 'P-outra'), i('bloqueada'), i('suspenso')] }))).toBe(MOTIVOS_DA_PERDA.suspenso)
    expect(motivoDaPerda(h, p, contexto({ ligadoEm: h + 1, iniciadoEm: h + 2, intervalos: [i('suspenso')] }))).toBe(MOTIVOS_DA_PERDA.suspenso)
    // Intervalo ainda aberto (ate nulo) cobre o horário.
    expect(motivoDaPerda(h, p, contexto({ intervalos: [{ de: h - 1, ate: null, tipo: 'suspenso' }] }))).toBe(MOTIVOS_DA_PERDA.suspenso)
  })
})

describe('lerResultado (T9)', () => {
  it('lê as três palavras, em qualquer das últimas 5 linhas, com variações', () => {
    expect(lerResultado('Pronto.\nRESULTADO: FEITO — 3 arquivos novos listados')).toEqual({ estado: 'feito', resumo: '3 arquivos novos listados' })
    expect(lerResultado('resultado: precisa de voce - falta a senha do portal')).toEqual({ estado: 'precisa-de-voce', resumo: 'falta a senha do portal' })
    expect(lerResultado('RESULTADO: PRECISA DE VOCÊ – login pedido')).toEqual({ estado: 'precisa-de-voce', resumo: 'login pedido' })
    expect(lerResultado('**RESULTADO: FALHOU** — pasta não existe')).toEqual({ estado: 'falhou', resumo: 'pasta não existe' })
    expect(lerResultado('RESULTADO: FEITO')).toEqual({ estado: 'feito', resumo: '' })
    expect(lerResultado('RESULTADO: FEITO — ok\n\nqualquer coisa\nmais\numa\nlinha')).toEqual({ estado: 'feito', resumo: 'ok' })
    // Achado baixo da revisão: ponto ou dois-pontos no lugar do travessão não viram "sem resultado".
    expect(lerResultado('RESULTADO: FEITO. 3 arquivos listados')).toEqual({ estado: 'feito', resumo: '3 arquivos listados' })
    expect(lerResultado('RESULTADO: FALHOU: a pasta não existe')).toEqual({ estado: 'falhou', resumo: 'a pasta não existe' })
    expect(lerResultado('RESULTADO: FEITO.')).toEqual({ estado: 'feito', resumo: '' })
  })

  it('sem a linha nas últimas 5, ou com outra palavra: nulo', () => {
    expect(lerResultado('RESULTADO: FEITO — ok\n1\n2\n3\n4\n5')).toBeNull()
    expect(lerResultado('Terminei tudo.')).toBeNull()
    expect(lerResultado('RESULTADO: TALVEZ — não sei')).toBeNull()
    expect(lerResultado(null)).toBeNull()
  })

  it('corta o resumo em 300', () => {
    const r = lerResultado(`RESULTADO: FEITO — ${'x'.repeat(400)}`)
    expect(r?.resumo.length).toBe(300)
  })

  it('a instrução fixa pede a linha e proíbe digitar senha', () => {
    expect(INSTRUCAO_DO_RESULTADO).toContain('RESULTADO: FEITO | RESULTADO: PRECISA DE VOCÊ | RESULTADO: FALHOU')
    expect(INSTRUCAO_DO_RESULTADO).toContain('Nunca digite senha')
  })
})

describe('textos (T12, T13)', () => {
  const d = (estado: Parameters<typeof textoDaNotificacao>[0]['estado'], extra: { atrasoMin?: number; motivo?: string | null; resumo?: string | null } = {}) => ({ estado, atrasoMin: 0, motivo: null, resumo: null, ...extra })

  it('um texto por estado', () => {
    expect(formatarAtraso(125)).toBe('2h05')
    expect(textoDaNotificacao(d('feito'))).toBe('feito')
    expect(textoDaNotificacao(d('feito', { atrasoMin: 120, motivo: MOTIVOS_DA_PERDA.fechado }))).toBe('atrasada e feita (2h00 de atraso: o Houdini estava fechado)')
    expect(textoDaNotificacao(d('precisa-de-voce'))).toBe('precisa de você')
    expect(textoDaNotificacao(d('precisa-de-voce', { motivo: 'tela bloqueada' }))).toBe('precisa de você (tela bloqueada)')
    expect(textoDaNotificacao(d('falhou', { resumo: 'pasta não existe' }))).toBe('falhou: pasta não existe')
    expect(textoDaNotificacao(d('sem-resultado', { motivo: 'a sessão parou sem a linha RESULTADO' }))).toBe('falhou: a sessão parou sem a linha RESULTADO')
    expect(textoDaNotificacao(d('parado-pelo-tempo'))).toBe('parada pelo tempo máximo')
    expect(textoDaNotificacao(d('pulado', { motivo: MOTIVOS_DA_PERDA.suspenso }))).toBe('pulada (o computador estava suspenso)')
    expect(textoDasPuladas(1, MOTIVOS_DA_PERDA.fechado)).toBe('pulada (o Houdini estava fechado)')
    expect(textoDasPuladas(3, MOTIVOS_DA_PERDA.fechado)).toBe('pulada 3 vezes (o Houdini estava fechado)')
  })
})
