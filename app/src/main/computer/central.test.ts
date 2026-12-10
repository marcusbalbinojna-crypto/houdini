import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AppPermitido, LinhaDeAcao } from '@shared/computer'
import { caminhosProtegidos } from '../../../scripts/houdini-computer/travas.mjs'
import { criarGuarda } from '../preferencias'
import { criarAcoes } from './acoes'
import { AVISO_DO_CARTAO, AVISO_PENDENTE, PAPEL_MUDADO, PedidoRecusado, SEM_COMPUTER_EM_VIGOR, criarCentral } from './central'
import { criarEstadoEmDisco } from './estadoEmDisco'
import type { PastaDoServidor } from './pasta'
import { type CifraDoSelo, criarSelo, gravarSelo, lerSelo } from './selo'

const cifra: CifraDoSelo = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (texto) => Buffer.from(`S:${Buffer.from(texto).toString('base64')}`),
  decryptStringAsync: async (dados) => ({ result: Buffer.from(dados.toString().slice(2), 'base64').toString() })
}

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const pastaFalsa: PastaDoServidor = {
  indisponivel: () => null,
  conferir: () => ({ motivo: 'não usado' }),
  preparar: () => ({ mcp: 'C:\\dados\\computer\\mcp-00000000.json', pasta: 'C:\\base\\computer\\000000000000' }),
  limpar: () => 0
}

function montar(
  o: {
    semprePermitidosNoArquivo?: AppPermitido[]
    selo?: string[]
    notificarCartao?: (titulo: string, corpo: string, sessao: string) => void
    iconeDoApp?: (caminho: string) => Promise<string | null>
    appsDaProgramada?: (programada: string) => string[]
    aoLinha?: (terminal: string, linha: LinhaDeAcao) => void
    /** Os terminais que abriram com o computer use do app (M1), com a programada na Tarefa. Padrão: os dos testes. */
    emVigor?: Record<string, string | null>
    /** A pasta de dados de outra central (a reabertura do app). */
    dados?: string
  } = {}
) {
  const dados = o.dados ?? mkdtempSync(join(tmpdir(), 'central-computer-'))
  if (!o.dados) pastas.push(dados)
  const pastaDoComputer = join(dados, 'computer')
  mkdirSync(pastaDoComputer, { recursive: true })
  if (o.semprePermitidosNoArquivo) {
    const g = criarGuarda(dados)
    g.salvarSemprePermitidos(o.semprePermitidosNoArquivo)
  }
  const log: string[] = []
  const avisos: string[] = []
  const selo = criarSelo({ arquivo: join(pastaDoComputer, 'selo.bin'), cifra, log: (m) => log.push(m) })
  const estado = criarEstadoEmDisco({ pasta: pastaDoComputer, selo, log: (m) => log.push(m), notificar: (_t, c) => avisos.push(c), vigiar: () => () => undefined })
  const guarda = criarGuarda(dados)
  let mudancas = 0
  const central = criarCentral({
    pasta: pastaFalsa,
    estado,
    selo,
    acoes: criarAcoes({ pasta: join(pastaDoComputer, 'acoes') }),
    guarda,
    protegidos: caminhosProtegidos({ dados, baseDoServico: 'C:\\Users\\x\\AppData\\Local\\Houdini\\servico\\abc' }),
    appExe: 'C:\\Programas\\Houdini\\Houdini.exe',
    listarAppsAbertos: async () => [
      { executavel: 'calculatorapp', nome: 'Calculadora', titulo: 'Calculadora' },
      { executavel: 'cmd', nome: 'Prompt de Comando', titulo: 'C:\\' },
      { executavel: 'houdini', nome: 'Houdini', titulo: 'Houdini' },
      { executavel: 'calculatorapp', nome: 'Calculadora', titulo: 'Outra' },
      { executavel: 'mstsc', nome: 'Conexão de Área de Trabalho Remota', titulo: 'Domínio - Conexão de Área de Trabalho Remota' }
    ],
    log: (m) => log.push(m),
    notificar: (_t, c) => avisos.push(c),
    ...(o.notificarCartao ? { notificarCartao: o.notificarCartao } : {}),
    ...(o.iconeDoApp ? { iconeDoApp: o.iconeDoApp } : {}),
    ...(o.appsDaProgramada ? { appsDaProgramada: o.appsDaProgramada } : {}),
    ...(o.aoLinha ? { aoLinha: o.aoLinha } : {}),
    aoMudar: () => {
      mudancas += 1
    }
  })
  const emVigor = o.emVigor ?? { 'T-0a1b2c3d': null, 'T-0000000a': null, 'T-0000000b': null, 'T-0000000c': null }
  for (const [terminal, programada] of Object.entries(emVigor)) central.abriu(terminal, { programada })
  const seloAgora = () => lerSelo(join(pastaDoComputer, 'selo.bin'), cifra)
  const estadoNoDisco = () => JSON.parse(readFileSync(join(pastaDoComputer, 'estado.json'), 'utf8'))
  return { dados, pastaDoComputer, central, guarda, log, avisos, seloAgora, estadoNoDisco, mudancas: () => mudancas }
}

describe('central do computer use', () => {
  it('atende estado com o hash do último gravado (nulo antes da abertura) e recusa pedido desconhecido', async () => {
    const m = montar()
    expect(await m.central.atender('T-0a1b2c3d', { pedido: 'estado' })).toEqual({ hash: null })
    await m.central.abrir([])
    const r = (await m.central.atender('T-0a1b2c3d', { pedido: 'estado' })) as { hash: string }
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/)
    await expect(m.central.atender('T-0a1b2c3d', { pedido: 'outro' })).rejects.toBeInstanceOf(PedidoRecusado)
  })

  it('aprovar: "Sempre permitir" na hora, sem entrar nos aprovados da chave; parado e negado-fixo sem cartão', async () => {
    const m = montar()
    await m.central.abrir([])
    expect((await m.central.salvarSemprePermitidos([{ executavel: 'CalculatorApp.exe', nome: 'Calculadora' }, { executavel: 'mstsc|Domínio - Conexão', nome: 'Domínio' }])).ok).toBe(true)
    const aprovar = (executavel: string, janela = '') => m.central.atender('T-0a1b2c3d', { pedido: 'aprovar', app: { executavel, nome: executavel, caminho: null }, janela, ferramenta: 'click' })
    expect(await aprovar('calculatorapp')).toEqual({ decisao: 'permitido', aprovados: [] })
    expect(await aprovar('mstsc', 'Dominio - Conexão de Área de Trabalho Remota')).toMatchObject({ decisao: 'permitido' })
    expect(await aprovar('cmd')).toMatchObject({ decisao: 'negado-fixo' })
    expect(await aprovar('Houdini.exe')).toMatchObject({ decisao: 'negado-fixo' })
    expect(m.central.retrato().pendentes).toEqual([])
    await m.central.parar('T-0a1b2c3d')
    expect(await aprovar('calculatorapp')).toMatchObject({ decisao: 'parado' })
  })

  it('C5: app novo abre o cartão da conversa, notificado com a sessão dona; Permitir vale para a chave inteira (C7)', async () => {
    const notificados: [string, string][] = []
    const m = montar({ notificarCartao: (_t, corpo, sessao) => notificados.push([corpo, sessao]), iconeDoApp: async () => 'data:image/png;base64,AAAA' })
    await m.central.abrir([])
    const worker = { chave: 'r1/C-1a2b3c', sessao: 'T-0000000b', quem: 'Worker Planilha da conversa C-1a2b3c', dona: 'T-0000000a', programada: null }
    const orquestrador = { ...worker, sessao: 'T-0000000a', quem: 'Orquestrador da conversa C-1a2b3c' }
    const pedido = m.central.atender(worker.sessao, { pedido: 'aprovar', app: { executavel: 'EXCEL.EXE', nome: 'Microsoft Excel', caminho: 'C:\\Office\\EXCEL.EXE' }, janela: 'Pasta1 - Excel', ferramenta: 'get_app_state' }, undefined, worker)
    const [cartao] = m.central.retrato().pendentes
    expect(cartao).toMatchObject({ tipo: 'conversa', chave: 'r1/C-1a2b3c', sessao: 'T-0000000b', dona: 'T-0000000a', quem: worker.quem, app: { executavel: 'excel', nome: 'Microsoft Excel' }, janela: 'Pasta1 - Excel' })
    expect(notificados).toEqual([[AVISO_DO_CARTAO('Microsoft Excel', worker.quem), 'T-0000000a']])
    await new Promise((r) => setTimeout(r, 0))
    expect(m.central.retrato().pendentes[0].icone).toBe('data:image/png;base64,AAAA')
    expect(await m.central.responder(cartao.id, 'permitir')).toEqual({ ok: true, motivo: null })
    expect(await pedido).toEqual({ decisao: 'permitido', aprovados: ['excel'] })
    // O orquestrador da mesma conversa usa sem cartão.
    expect(await m.central.atender(orquestrador.sessao, { pedido: 'aprovar', app: { executavel: 'excel' }, janela: '', ferramenta: 'click' }, undefined, orquestrador)).toEqual({ decisao: 'permitido', aprovados: ['excel'] })
    expect(m.central.retrato().pendentes).toEqual([])
  })

  it('C6: "Sempre permitir este app" no cartão grava nos três (preferências, estado.json, selo) e responde permitido', async () => {
    const m = montar()
    await m.central.abrir([])
    const pedido = m.central.atender('T-0a1b2c3d', { pedido: 'aprovar', app: { executavel: 'excel', nome: 'Excel' }, janela: '', ferramenta: 'click' })
    const [cartao] = m.central.retrato().pendentes
    expect(await m.central.responder(cartao.id, 'sempre')).toEqual({ ok: true, motivo: null })
    expect(await pedido).toEqual({ decisao: 'permitido', aprovados: [] })
    expect(m.central.retrato().semprePermitidos).toEqual([{ executavel: 'excel', nome: 'Excel' }])
    expect(m.estadoNoDisco().semprePermitidos).toEqual([{ executavel: 'excel', nome: 'Excel' }])
    expect((await m.seloAgora())?.semprePermitidos).toEqual(['excel'])
    // Tirar da lista volta a pedir cartão (AT-C08).
    await m.central.salvarSemprePermitidos([])
    void m.central.atender('T-0a1b2c3d', { pedido: 'aprovar', app: { executavel: 'excel', nome: 'Excel' }, janela: '', ferramenta: 'click' })
    expect(m.central.retrato().pendentes.map((p) => p.app.executavel)).toEqual(['excel'])
  })

  it('C11, C12 e C10: a vez do mouse no retrato; o Parar tira a vez; parado responde "parado"', async () => {
    const m = montar()
    await m.central.abrir([])
    const a = { chave: 'T-0000000a', sessao: 'T-0000000a', quem: 'Conversa A', dona: 'T-0000000a', programada: null }
    const b = { chave: 'T-0000000b', sessao: 'T-0000000b', quem: 'Conversa B', dona: 'T-0000000b', programada: null }
    expect(await m.central.atender(a.sessao, { pedido: 'vez', ferramenta: 'screen_click' }, undefined, a)).toEqual({ vez: 'concedida' })
    expect(m.central.retrato().mouse).toEqual({ sessao: 'T-0000000a', quem: 'Conversa A' })
    const deB = m.central.atender(b.sessao, { pedido: 'vez', ferramenta: 'screen_click' }, undefined, b)
    await m.central.parar(a.sessao)
    expect(await deB).toEqual({ vez: 'concedida' })
    expect(m.central.retrato().mouse?.sessao).toBe('T-0000000b')
    expect(await m.central.atender(a.sessao, { pedido: 'vez', ferramenta: 'screen_click' }, undefined, a)).toEqual({ vez: 'parado' })
    expect(await m.central.atender(b.sessao, { pedido: 'soltar' }, undefined, b)).toEqual({ ok: true })
    expect(m.central.retrato().mouse).toBeNull()
  })

  it('C6: Sempre permitir recusa app da lista negada e cliente remoto sem título; grava nos dois arquivos e no selo', async () => {
    const m = montar()
    await m.central.abrir([])
    expect(await m.central.salvarSemprePermitidos([{ executavel: 'powershell', nome: 'PowerShell' }])).toMatchObject({ ok: false, motivo: expect.stringMatching(/lista negada/) })
    expect(await m.central.salvarSemprePermitidos([{ executavel: 'mstsc', nome: 'Remota' }])).toMatchObject({ ok: false, motivo: expect.stringMatching(/título/) })
    expect(await m.central.salvarSemprePermitidos([{ executavel: 'houdini', nome: 'Houdini' }])).toMatchObject({ ok: false })
    const muitos = Array.from({ length: 51 }, (_, i) => ({ executavel: `app${i}`, nome: `App ${i}` }))
    expect(await m.central.salvarSemprePermitidos(muitos)).toMatchObject({ ok: false, motivo: expect.stringMatching(/50/) })
    await m.central.salvarSemprePermitidos([{ executavel: 'calc', nome: 'Calculadora' }])
    expect(m.estadoNoDisco().semprePermitidos).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
    expect(JSON.parse(readFileSync(join(m.dados, 'orquestrador.json'), 'utf8')).appsSemprePermitidos).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
    expect((await m.seloAgora())?.semprePermitidos).toEqual(['calc'])
    // Tirar também vai aos três.
    await m.central.salvarSemprePermitidos([])
    expect((await m.seloAgora())?.semprePermitidos).toEqual([])
    expect(m.estadoNoDisco().semprePermitidos).toEqual([])
  })

  it('Decisão 151: app no orquestrador.json fora do selo vira pendência, notificada; Permitir sempre regrava o selo; Descartar some', async () => {
    const m = montar({ semprePermitidosNoArquivo: [{ executavel: 'calc', nome: 'Calculadora' }, { executavel: 'excel', nome: 'Excel' }, { executavel: 'notepad', nome: 'Bloco de Notas' }] })
    await gravarSelo(join(m.pastaDoComputer, 'selo.bin'), cifra, { v: 1, semprePermitidos: ['calc'], pararTudo: false, parados: [] })
    await m.central.abrir([])
    const r = m.central.retrato()
    expect(r.semprePermitidos).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
    expect(r.pendentes.map((p) => [p.tipo, p.app.executavel])).toEqual([
      ['fora-do-houdini', 'excel'],
      ['fora-do-houdini', 'notepad']
    ])
    expect(m.avisos).toEqual([AVISO_PENDENTE('Excel'), AVISO_PENDENTE('Bloco de Notas')])
    // O arquivo fica com a lista adotada.
    expect(JSON.parse(readFileSync(join(m.dados, 'orquestrador.json'), 'utf8')).appsSemprePermitidos).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
    const [excel, notepad] = r.pendentes
    expect(await m.central.responderPendente(excel.id, true)).toMatchObject({ ok: true })
    expect((await m.seloAgora())?.semprePermitidos).toEqual(['calc', 'excel'])
    expect(m.estadoNoDisco().semprePermitidos.map((a: AppPermitido) => a.executavel)).toEqual(['calc', 'excel'])
    expect(await m.central.responderPendente(notepad.id, false)).toMatchObject({ ok: true })
    expect(m.central.retrato().pendentes).toEqual([])
    expect(m.central.retrato().semprePermitidos.map((a) => a.executavel)).toEqual(['calc', 'excel'])
    expect((await m.central.responderPendente('A-naoexiste', true)).ok).toBe(false)
  })

  it('Parar, Retomar, Parar tudo, atalhos e a sessão no retrato', async () => {
    const m = montar()
    await m.central.abrir(['T-0a1b2c3d'])
    await m.central.parar('T-0a1b2c3d')
    m.central.mudarAtalhos('T-0a1b2c3d', true)
    m.central.linha('T-0a1b2c3d', { n: 1, ts: '', sessao: 'T-0a1b2c3d', ferramenta: 'get_app_state', app: 'calc', janela: null, args: {}, resultado: 'recusado', trava: 'C10', delivery: null, ms: 1 })
    expect(m.central.daSessao('T-0a1b2c3d', { ligado: true, emVigor: true, naoSubiu: null })).toMatchObject({ ligado: true, emVigor: true, parado: true, atalhos: true, contagem: 1, ultima: { trava: 'C10' } })
    await m.central.retomar('T-0a1b2c3d')
    await m.central.mudarPararTudo(true)
    expect(m.central.retrato().pararTudo).toBe(true)
    expect(m.central.daSessao('T-11112222', { ligado: true, emVigor: true, naoSubiu: null }).parado).toBe(true)
    await m.central.encerrou('T-0a1b2c3d')
    expect(m.estadoNoDisco().atalhos).toEqual([])
    expect(m.mudancas()).toBeGreaterThan(3)
  })

  it('regras e protegidos: só Edit(...), e o ORQ_APP_PROTEGIDOS separado por ;', () => {
    const m = montar()
    expect(m.central.regras().every((r) => r.startsWith('Edit('))).toBe(true)
    expect(m.central.regras().some((r) => r.endsWith('/computer/**)'))).toBe(true)
    expect(m.central.protegidosNoAmbiente().split(';')).toHaveLength(4)
  })

  it('apps abertos: sem os da lista negada, sem os protegidos e sem repetir', async () => {
    const m = montar()
    expect(await m.central.appsAbertos()).toEqual([
      { executavel: 'calculatorapp', nome: 'Calculadora', titulo: 'Calculadora' },
      // O cliente remoto entra pela chave com o título (R1): é o que o "Sempre permitir" aceita.
      { executavel: 'mstsc|dominio', nome: 'Conexão de Área de Trabalho Remota', titulo: 'Domínio - Conexão de Área de Trabalho Remota' }
    ])
  })

  describe('Tarefa com computer use (U4, T11, R1)', () => {
    const tarefa = { chave: 'programada:P-0a1b2c', sessao: 'T-0a1b2c3d', quem: 'Tarefa: Somar', dona: 'T-0a1b2c3d', programada: 'P-0a1b2c' }

    it('a lista da programada é a aprovação, sem cartão; fora dela, fora-da-lista; o "Sempre permitir" não conta', async () => {
      const cartoes: string[] = []
      const m = montar({ semprePermitidosNoArquivo: [{ executavel: 'excel', nome: 'Excel' }], appsDaProgramada: (p) => (p === 'P-0a1b2c' ? ['calc'] : []), notificarCartao: (_t, c) => cartoes.push(c), emVigor: { 'T-0a1b2c3d': 'P-0a1b2c' } })
      await gravarSelo(join(m.pastaDoComputer, 'selo.bin'), cifra, { v: 1, semprePermitidos: ['excel'], pararTudo: false, parados: [] })
      await m.central.abrir([])
      expect(m.central.retrato().semprePermitidos.map((a) => a.executavel)).toEqual(['excel'])
      expect(await m.central.atender('T-0a1b2c3d', { pedido: 'aprovar', app: { executavel: 'calc' } }, undefined, tarefa)).toEqual({ decisao: 'permitido', aprovados: ['calc'] })
      expect(await m.central.atender('T-0a1b2c3d', { pedido: 'aprovar', app: { executavel: 'excel' } }, undefined, tarefa)).toEqual({ decisao: 'fora-da-lista', aprovados: ['calc'] })
      expect(await m.central.atender('T-0a1b2c3d', { pedido: 'aprovar', app: { executavel: 'cmd' } }, undefined, tarefa)).toMatchObject({ decisao: 'negado-fixo' })
      expect(cartoes).toEqual([])
      expect(m.central.retrato().pendentes).toEqual([])
    })

    it('os apps do formulário passam pela lista negada e pelos protegidos', () => {
      const m = montar()
      expect(m.central.conferirAppDaTarefa('Calc.exe')).toEqual({ chave: 'calc', motivo: null })
      expect(m.central.conferirAppDaTarefa('powershell').motivo).toMatch(/lista negada/)
      expect(m.central.conferirAppDaTarefa('Houdini.exe').motivo).not.toBeNull()
      expect(m.central.conferirAppDaTarefa('mstsc').motivo).toMatch(/título da janela/)
    })

    it('cada linha de ação nova vai ao aoLinha uma vez (a execução ouve a trava R6)', async () => {
      const vistas: [string, string | null][] = []
      const m = montar({ aoLinha: (t, l) => vistas.push([t, l.trava]) })
      await m.central.abrir(['T-0a1b2c3d'])
      const linha = { n: 1, ts: '', sessao: 'T-0a1b2c3d', ferramenta: 'screen_click', app: 'calc', janela: null, args: {}, resultado: 'recusado', trava: 'R6', delivery: null, ms: 1 }
      m.central.linha('T-0a1b2c3d', linha)
      m.central.linha('T-0a1b2c3d', linha)
      expect(vistas).toEqual([['T-0a1b2c3d', 'R6']])
    })

    it('o selo das Tarefas: sem selo legível, nulo; selo antes da U4, sem o campo; depois de gravar, o que foi gravado', async () => {
      const sem = montar()
      await sem.central.abrir([])
      expect(sem.central.seloDasTarefas().tarefas()).toBeNull()

      const antigo = montar()
      await gravarSelo(join(antigo.pastaDoComputer, 'selo.bin'), cifra, { v: 1, semprePermitidos: [], pararTudo: false, parados: [] })
      await antigo.central.abrir([])
      const selo = antigo.central.seloDasTarefas()
      expect(selo.tarefas()).toBeUndefined()
      expect(await selo.gravar({ 'P-0a1b2c': { hash: 'abc', conferidoAte: '2026-12-09T10:00:00.000Z' } })).toBe(true)
      expect(selo.tarefas()).toEqual({ 'P-0a1b2c': { hash: 'abc', conferidoAte: '2026-12-09T10:00:00.000Z' } })
      // Os outros campos do selo ficam.
      const noDisco = await antigo.seloAgora()
      expect(noDisco).toMatchObject({ semprePermitidos: [], pararTudo: false, tarefas: { 'P-0a1b2c': { hash: 'abc' } } })
    })
  })
})

describe('M1: o computer use só vale pelo que o app gravou e selou', () => {
  const tarefa = { chave: 'programada:P-0a1b2c', sessao: 'T-0a1b2c3d', quem: 'Tarefa: Somar', dona: 'T-0a1b2c3d', programada: 'P-0a1b2c' }

  it('terminal que não abriu com o --mcp-config do app (servidor posto à mão) é recusado em todo pedido, e a linha dele não entra', async () => {
    const vistas: string[] = []
    const m = montar({ semprePermitidosNoArquivo: [{ executavel: 'calc', nome: 'Calculadora' }], emVigor: { 'T-0a1b2c3d': null }, aoLinha: (t) => vistas.push(t) })
    await gravarSelo(join(m.pastaDoComputer, 'selo.bin'), cifra, { v: 1, semprePermitidos: ['calc'], pararTudo: false, parados: [] })
    await m.central.abrir(['T-0a1b2c3d', 'T-99999999'])
    const sem = 'T-99999999'
    for (const pedido of [{ pedido: 'estado' }, { pedido: 'aprovar', app: { executavel: 'calc' } }, { pedido: 'vez', ferramenta: 'screen_click' }, { pedido: 'soltar' }]) {
      await expect(m.central.atender(sem, pedido), pedido.pedido).rejects.toThrow(SEM_COMPUTER_EM_VIGOR)
    }
    expect(m.central.retrato().mouse).toBeNull()
    expect(m.central.linha(sem, { n: 1, ts: '', sessao: sem, ferramenta: 'screen_click', app: 'calc', janela: null, args: {}, resultado: 'recusado', trava: 'R6', delivery: null, ms: 1 })).toBeNull()
    expect(m.central.acoes(sem)).toEqual([])
    expect(vistas).toEqual([])
    // O terminal que o app abriu com o computer use segue atendido ("Sempre permitir" sem cartão).
    expect(await m.central.atender('T-0a1b2c3d', { pedido: 'aprovar', app: { executavel: 'calc' } })).toEqual({ decisao: 'permitido', aprovados: [] })
    // Encerrado, deixa de estar em vigor.
    await m.central.encerrou('T-0a1b2c3d')
    await expect(m.central.atender('T-0a1b2c3d', { pedido: 'estado' })).rejects.toThrow(SEM_COMPUTER_EM_VIGOR)
  })

  it('a programada da abertura vale: a sessão que vira Tarefa no sessoes.json, ou troca de programada, é recusada', async () => {
    const m = montar({ appsDaProgramada: () => ['calc'], emVigor: { 'T-0a1b2c3d': null, 'T-0000000a': 'P-0a1b2c' } })
    await m.central.abrir([])
    await expect(m.central.atender('T-0a1b2c3d', { pedido: 'aprovar', app: { executavel: 'calc' } }, undefined, tarefa)).rejects.toThrow(PAPEL_MUDADO)
    const outra = { ...tarefa, sessao: 'T-0000000a', programada: 'P-ffffff', chave: 'programada:P-ffffff' }
    await expect(m.central.atender('T-0000000a', { pedido: 'aprovar', app: { executavel: 'calc' } }, undefined, outra)).rejects.toThrow(PAPEL_MUDADO)
    expect(await m.central.atender('T-0000000a', { pedido: 'aprovar', app: { executavel: 'calc' } }, undefined, { ...tarefa, sessao: 'T-0000000a' })).toEqual({ decisao: 'permitido', aprovados: ['calc'] })
  })

  it('as chaves e os terminais em vigor vão ao selo e voltam na reabertura do app (só os vivos); sem selo legível, nada', async () => {
    const chave = 'conversa:C:\\projetos\\r1\nC-1a2b3c'
    const a = montar({ emVigor: {}, semprePermitidosNoArquivo: [{ executavel: 'excel', nome: 'Excel' }] })
    await gravarSelo(join(a.pastaDoComputer, 'selo.bin'), cifra, { v: 1, semprePermitidos: ['excel'], pararTudo: false, parados: [] })
    // Antes da abertura, nada vai ao disco (gravar o selo antes de lê-lo apagaria o resto); vale por cima do lido.
    a.central.selarChave('sessao:T-0000000c', true)
    a.central.abriu('T-0000000a', { programada: null })
    await a.central.abrir(['T-0000000a'])
    a.central.selarChave(chave, true)
    a.central.abriu('T-0000000b', { programada: 'P-0a1b2c' })
    a.central.selarChave('sessao:T-0000000c', false)
    await new Promise((r) => setTimeout(r, 20))
    expect(await a.seloAgora()).toMatchObject({ semprePermitidos: ['excel'], computerLigado: [chave], computerEmVigor: { 'T-0000000a': null, 'T-0000000b': 'P-0a1b2c' } })
    expect(a.central.chaveSelada(chave)).toBe(true)
    expect(a.central.chaveSelada('sessao:T-0000000c')).toBe(false)

    // Reabertura: o T-0000000b morreu com o app; o T-0000000a segue vivo no serviço.
    const b = montar({ dados: a.dados, emVigor: {} })
    expect(b.central.chaveSelada(chave)).toBe(false)
    await b.central.abrir(['T-0000000a'])
    expect(b.central.chaveSelada(chave)).toBe(true)
    expect(b.central.emVigor('T-0000000a')).toBe(true)
    expect(b.central.emVigor('T-0000000b')).toBe(false)
    expect(await b.central.atender('T-0000000a', { pedido: 'estado' })).toMatchObject({ hash: expect.any(String) })
    expect(b.central.retrato().semprePermitidos.map((x) => x.executavel)).toEqual(['excel'])

    // O selo escrito por fora (ilegível): nenhuma chave e nenhum terminal em vigor.
    writeFileSync(join(a.pastaDoComputer, 'selo.bin'), '{"v":1,"computerLigado":["x"]}')
    const c = montar({ dados: a.dados, emVigor: {} })
    await c.central.abrir(['T-0000000a'])
    expect(c.central.chaveSelada(chave)).toBe(false)
    expect(c.central.emVigor('T-0000000a')).toBe(false)
  })
})
