// Aceite das Tarefas programadas (U3) contra o Claude Code real, no projeto de rascunho da lista do app (padrão
// "orq-probe"), com o relógio injetado: a hora "de agora" é a do teste, e o resto (sessão, ganchos, leitura do
// RESULTADO, encerramento, tempo máximo) é o de verdade. O tarefas.json e o catálogo ficam numa pasta temporária;
// nada do app instalado nem dos dados do Marcus é tocado. Gasta cota (Ultra Econômico) e leva uns 8 minutos, por
// causa do tempo máximo de 5 min do AT-T13.
//
// Computer use na Tarefa (U4, AT-T10 e AT-T11 com a Calculadora): a central roda com os dados na pasta temporária, um
// `safeStorage` falso e a fonte do servidor do repositório, como no aceite do computer use. Por padrão, o runtime
// falso fica no lugar do runtime.ps1 e do tela.ps1 (nada toca o Windows). Com ORQ_ACEITE_AO_VIVO=1, vai o runtime de
// verdade, contra a Calculadora aberta no desktop: é o passo a passo do Marcus, não o build. O AT-T12 (tela bloqueada)
// e o AT-T14 (Excel) ficam no passo a passo, à mão.
// Rodar: npm run aceite -- tarefas (só os de computer use: npm run aceite -- tarefas -t "AT-T1[01]")
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as pty from 'node-pty'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Projeto } from '@shared/protocolo'
import { MENSAGEM_DOS_CAMPOS_DO_CRON, MENSAGEM_SEM_APPS, MENSAGEM_SEM_COMPUTER_USE, type Disparo, type ProgramadaNaTela } from '@shared/tarefas'
import { caminhosProtegidos } from '../../scripts/houdini-computer/travas.mjs'
import { criarAcoes } from '../../src/main/computer/acoes'
import { type CentralDoComputer, criarCentral } from '../../src/main/computer/central'
import { criarEstadoEmDisco } from '../../src/main/computer/estadoEmDisco'
import { criarPastaDoServidor } from '../../src/main/computer/pasta'
import { type CifraDoSelo, criarSelo, gravarSelo } from '../../src/main/computer/selo'
import { type Motor, criarMotor } from '../../src/main/estado'
import type { AvisoDaTarefa } from '../../src/main/tarefas/relogio'
import { type Tarefas, criarTarefas } from '../../src/main/tarefas/servico'
import { criarCatalogo } from '../../src/main/terminais/catalogo'
import { criarGuarda } from '../../src/main/preferencias'
import { gravarSettings, gravarSettingsComSkills, localizarNode } from '../../src/main/terminais/ganchos'
import type { Spawn } from '../../src/main/terminais/gerente'
import { type SessoesDoApp, criarSessoesDoApp } from '../../src/main/terminais/sessoesDoApp'

const NOME_DO_PROJETO = process.env.ORQ_ACEITE_PROJETO || 'orq-probe'
const RAIZ = resolve(__dirname, '..', '..', '..')
/** A lista de projetos do app instalado (`orquestrador.json` em %APPDATA%\orquestrador-app), só lida: o motor grava na cópia em memória. */
const DADOS_DO_APP = join(process.env.APPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Roaming'), 'orquestrador-app')
const dados = mkdtempSync(join(tmpdir(), 'orq-aceite-tarefas-'))
let guardados: Projeto[] = criarGuarda(DADOS_DO_APP).projetos()
let terminais: SessoesDoApp | null = null
let motor: Motor
let projeto: Projeto
/** A hora "de agora" para as Tarefas. */
let agora = 0
const avisos: AvisoDaTarefa[] = []
const abertas: Tarefas[] = []
/** A instância das Tarefas que a central consulta (a lista de apps da programada e a linha de ação). */
let tarefasDoComputer: Tarefas | null = null
let central: CentralDoComputer
/** A linha e o ambiente de cada processo que o app abriu, na ordem. */
const linhas: string[][] = []

const AO_VIVO = process.env.ORQ_ACEITE_AO_VIVO === '1'
const SCRIPTS = join(RAIZ, 'app', 'scripts')
/** O runtime falso no lugar do runtime.ps1 e do tela.ps1 (fora do modo ao vivo): nada toca o Windows. */
const REGISTRO_DO_FALSO = join(dados, 'runtime-recebeu.jsonl')
const AMBIENTE_DO_FALSO: Record<string, string> = AO_VIVO
  ? {}
  : {
      HOUDINI_COMPUTER_RUNTIME_CMD: JSON.stringify([process.execPath, join(SCRIPTS, 'houdini-computer', 'runtime-falso.mjs')]),
      HOUDINI_COMPUTER_TELA_CMD: JSON.stringify([process.execPath, join(SCRIPTS, 'houdini-computer', 'runtime-falso.mjs')]),
      RUNTIME_FALSO_REGISTRO: REGISTRO_DO_FALSO
    }
const doFalso = (): { tool?: string; app?: string }[] =>
  existsSync(REGISTRO_DO_FALSO) ? readFileSync(REGISTRO_DO_FALSO, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []

/** Fora do Electron não há `safeStorage`: o selo grava em base64, só para o aceite. */
const cifraDoAceite: CifraDoSelo = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (texto) => Buffer.from(Buffer.from(texto).toString('base64')),
  decryptStringAsync: async (b) => ({ result: Buffer.from(b.toString(), 'base64').toString() })
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Hoje (ou `dias` depois) na hora local h:m. */
function dia(dias: number, h: number, m = 0): number {
  const d = new Date()
  d.setDate(d.getDate() + dias)
  d.setHours(h, m, 0, 0)
  return d.getTime()
}

async function ate<T>(descricao: string, condicao: () => T | null | undefined | false, limiteMs: number): Promise<T> {
  const inicio = Date.now()
  while (Date.now() - inicio < limiteMs) {
    await motor.ciclo()
    const valor = condicao()
    if (valor) return valor
    await pausa(250)
  }
  throw new Error(`não aconteceu em ${limiteMs / 1000} s: ${descricao}`)
}

/**
 * Uma instância das Tarefas como o index.ts monta, com o relógio do teste e o mesmo tarefas.json. `comComputer`: com a
 * central (U4), como no app; só uma instância assim aberta por vez (o vigia do tarefas.json é dela).
 */
function abrirTarefas(iniciadoEm: number, ligadoEm: number, comComputer = false): Tarefas {
  let t: Tarefas | null = null
  t = criarTarefas({
    arquivo: join(dados, 'tarefas.json'),
    agora: () => agora,
    iniciadoEm,
    ligadoEm,
    sessoes: () => {
      const s = terminais
      return s ? { abrir: (p, d) => s.abrirTarefa(p, d), situacao: (id) => s.situacaoDaTarefa(id), encerrar: (id) => s.encerrarTarefa(id) } : null
    },
    projetos: () => motor.projetos().map((p) => p.id),
    login: { api: { setLoginItemSettings: () => undefined, getLoginItemSettings: () => ({ openAtLogin: false }) }, empacotado: false, caminho: process.execPath, preferencia: () => null },
    notificar: (a) => avisos.push(a),
    aoMudar: () => motor.marcarApp(),
    log: (m) => console.log(`[tarefas] ${m}`),
    ...(comComputer
      ? { computer: { indisponivel: () => central.indisponivel(), conferirApp: (e: unknown) => central.conferirAppDaTarefa(e), selo: central.seloDasTarefas() } }
      : {})
  })
  abertas.push(t)
  if (comComputer) tarefasDoComputer = t
  return t
}

const dadosDaTarefa = (extra: Record<string, unknown> = {}) => ({
  nome: 'Aceite',
  pedido: 'Teste de aceite das Tarefas do Houdini. Não crie nem edite arquivos. Responda só com a linha pedida abaixo, com o resumo "teste de aceite".',
  projetoId: projeto.id,
  horario: '0 8 * * *',
  gasto: 'ultra-economico',
  ativa: true,
  computerUse: false,
  apps: [],
  atalhosDeSistema: false,
  tempoMaximoMin: 5,
  ...extra
})

const daTela = (t: Tarefas, id: string): ProgramadaNaTela => t.retrato().programadas.find((p) => p.id === id) as ProgramadaNaTela
const ultimo = (t: Tarefas, id: string): Disparo => daTela(t, id).disparos[0]

beforeAll(async () => {
  const node = localizarNode()
  if (!node) throw new Error('node não está no PATH')
  const gancho = join(SCRIPTS, 'gancho.cjs')
  const settings = gravarSettings(join(dados, 'ganchos.json'), node, gancho)
  // A central do computer use, como no index.ts (U4); o selo legível de antes da U4 faz o armazém adotar as Tarefas.
  const log = (m: string) => console.log(`[computer] ${m}`)
  const pastaDoComputer = join(dados, 'computer')
  await gravarSelo(join(pastaDoComputer, 'selo.bin'), cifraDoAceite, { v: 1, semprePermitidos: [], pararTudo: false, parados: [] })
  const selo = criarSelo({ arquivo: join(pastaDoComputer, 'selo.bin'), cifra: cifraDoAceite, log })
  central = criarCentral({
    pasta: criarPastaDoServidor({
      fonte: join(SCRIPTS, 'houdini-computer'),
      gancho,
      doBuild: null,
      empacotado: false,
      base: join(dados, 'base', 'computer'),
      dados: pastaDoComputer,
      node,
      appExe: process.execPath,
      log
    }),
    estado: criarEstadoEmDisco({ pasta: pastaDoComputer, selo, log, notificar: () => undefined }),
    selo,
    acoes: criarAcoes({ pasta: join(pastaDoComputer, 'acoes'), log }),
    guarda: criarGuarda(dados),
    protegidos: caminhosProtegidos({ dados, baseDoServico: join(dados, 'base'), pastaInstalada: null }),
    appExe: process.execPath,
    log,
    notificar: (t, c) => log(`${t}: ${c}`),
    appsDaProgramada: (p) => tarefasDoComputer?.appsDaProgramada(p) ?? [],
    aoLinha: (s, l) => tarefasDoComputer?.aoLinhaDeAcao(s, l),
    aoMudar: () => motor?.marcarApp()
  })
  motor = criarMotor({
    raizDoRepo: RAIZ,
    app: () => terminais,
    janelaVisivel: () => true,
    janelaEmFoco: () => false,
    emitirEstado: () => undefined,
    emitirConversa: () => undefined,
    notificar: () => undefined,
    projetosGuardados: { ler: () => guardados, gravar: (p) => (guardados = p) },
    computer: () => central.retrato(),
    log: (m) => console.log(`[motor] ${m}`)
  })
  terminais = await criarSessoesDoApp({
    spawn: (arquivo, args, opcoes) => {
      linhas.push(args)
      return (pty.spawn as unknown as Spawn)(arquivo, args, { ...opcoes, env: { ...opcoes.env, ...AMBIENTE_DO_FALSO } })
    },
    catalogo: criarCatalogo(join(dados, 'sessoes.json')),
    settings,
    // O --settings com as travas do computer use: o mesmo caminho do index.ts, conferido contra o gancho da fonte.
    settingsComSkills: (worker, desligadas, negar, comComputer) => {
      if (!comComputer) return gravarSettingsComSkills(dados, worker, node, gancho, null, desligadas, negar)
      const esperado = central.esperadoDoGancho()
      if (!esperado) throw new Error('sem o hash do gancho')
      return gravarSettingsComSkills(dados, worker, node, gancho, null, desligadas, negar, { esperado, log })
    },
    computer: central,
    emitirDados: () => undefined,
    aoMudar: () => {
      motor.marcarApp()
      for (const t of abertas) t.aoMudarSessoes()
    },
    projeto: (id) => motor.projetos().find((p) => p.id === id),
    vinculoDoTerminal: (t, k) => motor.vinculoDoTerminal(t, k),
    registrarEvento: (c, k, e) => motor.registrarEvento(c, k, e),
    argumentosExtras: () => [],
    limiteDeWorkers: () => 8,
    log: (m) => console.log(`[app] ${m}`)
  })
  await central.abrir(terminais.vivosAgora())
  await motor.ciclo()
  const achado = motor.projetos().find((p) => p.nome === NOME_DO_PROJETO)
  if (!achado) throw new Error(`projeto "${NOME_DO_PROJETO}" não está na lista do app (${DADOS_DO_APP})`)
  projeto = achado
}, 60_000)

afterAll(async () => {
  for (const t of abertas) t.parar()
  terminais?.encerrarTodos()
  await pausa(1500)
  terminais?.fechar()
  central?.fechar()
  console.log('avisos:', JSON.stringify(avisos.map((a) => [a.titulo, a.corpo])))
})

describe('aceite das Tarefas programadas', () => {
  it('AT-T01 / AT-T02: cria com atalho; cron inválido e computer use são recusados com a mensagem do campo', () => {
    agora = dia(0, 7)
    const t = abrirTarefas(agora, agora - 3_600_000)
    t.iniciar()
    const r = t.salvar(null, dadosDaTarefa())
    expect(r.ok).toBe(true)
    expect(daTela(t, r.programada as string).proximo).toBe(new Date(dia(0, 8)).toISOString())
    expect(t.salvar(null, dadosDaTarefa({ horario: '8 * *' })).erros?.horario).toBe(MENSAGEM_DOS_CAMPOS_DO_CRON)
    // Sem a central, a Tarefa com computer use é recusada; com ela (U4), a lista de apps é conferida.
    expect(t.salvar(null, dadosDaTarefa({ computerUse: true })).erros?.computerUse).toBe(MENSAGEM_SEM_COMPUTER_USE)
    t.apagar(r.programada as string)
    t.parar()
    const c = abrirTarefas(agora, agora - 3_600_000, true)
    expect(c.salvar(null, dadosDaTarefa({ computerUse: true })).erros?.apps).toBe(MENSAGEM_SEM_APPS)
    expect(c.salvar(null, dadosDaTarefa({ computerUse: true, apps: [{ executavel: 'cmd', nome: 'Prompt de Comando' }] })).erros?.apps).toMatch(/^cmd: .*lista negada/)
    c.parar()
  })

  it('AT-T03: no horário, abre a sessão, lê o RESULTADO, encerra a sessão e avisa "feito"', async () => {
    agora = dia(0, 7, 59)
    const t = abrirTarefas(agora, agora - 3_600_000)
    t.iniciar()
    const id = t.salvar(null, dadosDaTarefa({ nome: 'Aceite T03' })).programada as string
    agora = dia(0, 8, 0) + 20_000
    t.conferir()
    const d = ultimo(t, id)
    expect(d).toMatchObject({ estado: 'rodando', atrasoMin: 0, previstoPara: new Date(dia(0, 8)).toISOString() })
    expect(d.sessao).toMatch(/^T-[0-9a-f]{8}$/)
    expect(motor.estado().sessoes.find((s) => s.id === d.sessao)).toMatchObject({ papelNoApp: 'tarefa', titulo: 'Tarefa: Aceite T03' })
    const fim = await ate('o resultado', () => (ultimo(t, id).estado !== 'rodando' ? ultimo(t, id) : null), 180_000)
    expect(fim).toMatchObject({ estado: 'feito' })
    expect(fim.resumo).toContain('teste de aceite')
    await ate('a sessão encerrada', () => motor.estado().sessoes.find((s) => s.id === d.sessao)?.encerrada, 20_000)
    expect(avisos.filter((a) => a.disparo === d.id).map((a) => a.corpo)).toEqual(['feito'])
    t.apagar(id)
    t.parar()
  }, 240_000)

  it('AT-T07: aberto só no dia seguinte, antes do horário: o de ontem fica "pulado (o Houdini estava fechado)" e nada roda', () => {
    agora = dia(-1, 7)
    const a = abrirTarefas(agora, agora - 3_600_000)
    a.iniciar()
    const id = a.salvar(null, dadosDaTarefa({ nome: 'Aceite T07' })).programada as string
    a.parar()
    agora = dia(0, 7, 30)
    const b = abrirTarefas(agora, agora - 600_000)
    b.iniciar()
    expect(daTela(b, id).disparos.map((d) => [d.estado, d.motivo])).toEqual([['pulado', 'o Houdini estava fechado']])
    expect(avisos.at(-1)).toMatchObject({ titulo: 'Aceite T07', corpo: 'pulada (o Houdini estava fechado)', programada: id })
    b.apagar(id)
    b.parar()
  })

  it('AT-T06: fechado no horário de hoje e aberto 2 h depois: roda atrasada, com o atraso e o motivo', async () => {
    agora = dia(0, 7)
    const a = abrirTarefas(agora, agora - 3_600_000)
    a.iniciar()
    const id = a.salvar(null, dadosDaTarefa({ nome: 'Aceite T06' })).programada as string
    a.parar()
    agora = dia(0, 10)
    const b = abrirTarefas(agora, dia(0, 6))
    b.iniciar()
    expect(ultimo(b, id)).toMatchObject({ estado: 'rodando', atrasoMin: 120, motivo: 'o Houdini estava fechado' })
    const fim = await ate('o resultado', () => (ultimo(b, id).estado !== 'rodando' ? ultimo(b, id) : null), 180_000)
    expect(fim.estado).toBe('feito')
    expect(avisos.at(-1)?.corpo).toBe('atrasada e feita (2h00 de atraso: o Houdini estava fechado)')
    b.apagar(id)
    b.parar()
  }, 240_000)

  it('AT-T13 / AT-T15: sem ninguém para responder, "precisa de você"; o horário seguinte espera; no tempo máximo, encerra', async () => {
    agora = dia(0, 7, 59)
    const t = abrirTarefas(agora, agora - 3_600_000)
    t.iniciar()
    const pedido = 'Teste de aceite. Use a ferramenta AskUserQuestion para perguntar qual cor o usuário prefere (azul ou verde) e espere a resposta. Não faça mais nada.'
    const id = t.salvar(null, dadosDaTarefa({ nome: 'Aceite T13', pedido, horario: '* * * * *' })).programada as string
    agora = dia(0, 8, 0) + 5_000
    t.conferir()
    const d = ultimo(t, id)
    expect(d.estado).toBe('rodando')
    await ate('precisa de você', () => ultimo(t, id).estado === 'precisa-de-voce', 180_000)
    expect(avisos.some((a) => a.disparo === d.id && a.corpo === 'precisa de você')).toBe(true)
    // AT-T15: o horário seguinte (08:01, 08:02) espera a execução em curso; nenhum disparo novo.
    agora = dia(0, 8, 2) + 5_000
    t.conferir()
    expect(daTela(t, id).disparos).toHaveLength(1)
    // R5: no tempo máximo (5 min de verdade desde a abertura), a sessão é encerrada.
    const fim = await ate('parada pelo tempo', () => (ultimo(t, id).estado === 'parado-pelo-tempo' ? ultimo(t, id) : null), 6 * 60_000)
    expect(fim.fim).not.toBeNull()
    await ate('a sessão encerrada', () => motor.estado().sessoes.find((s) => s.id === d.sessao)?.encerrada, 20_000)
    expect(avisos.filter((a) => a.disparo === d.id).map((a) => a.corpo)).toEqual(['precisa de você', 'parada pelo tempo máximo'])
    t.pausar(id, false)
    t.apagar(id)
    t.parar()
  }, 9 * 60_000)

  describe('computer use na Tarefa (U4)', () => {
    /** Abre a instância com a central, cria a Tarefa com a lista [Calculadora] e dispara no horário. */
    async function dispararComCalculadora(nome: string, pedido: string) {
      agora = dia(0, 7, 59)
      const t = abrirTarefas(agora, agora - 3_600_000, true)
      t.iniciar()
      const r = t.salvar(null, dadosDaTarefa({ nome, pedido, computerUse: true, apps: [{ executavel: 'calculatorapp', nome: 'Calculadora' }] }))
      expect(r.ok, r.motivo ?? '').toBe(true)
      const id = r.programada as string
      const antes = linhas.length
      agora = dia(0, 8, 0) + 20_000
      t.conferir()
      const d = ultimo(t, id)
      expect(d.estado).toBe('rodando')
      await ate('o processo da Tarefa', () => linhas.length > antes, 20_000)
      return { t, id, d, linha: linhas[linhas.length - 1] }
    }

    it('AT-T10: Tarefa com a lista [Calculadora]: --mcp-config e --allowedTools com "=", nenhum cartão, "feito" e as ações no histórico', async () => {
      const pedido = [
        'Teste de aceite do computer use na Tarefa (AT-T10). Não crie nem edite arquivos.',
        'Chame a ferramenta get_app_state do servidor houdini-computer uma vez, com app igual a calculatorapp.',
        'Depois responda só com a linha pedida abaixo, com o resumo "li a Calculadora".'
      ].join(' ')
      const { t, id, d, linha } = await dispararComCalculadora('Aceite T10', pedido)
      expect(linha.some((a) => a.startsWith('--mcp-config='))).toBe(true)
      expect(linha).toContain('--allowedTools=mcp__houdini-computer__*')
      const fim = await ate('o resultado', () => (ultimo(t, id).estado !== 'rodando' ? ultimo(t, id) : null), 240_000)
      expect(fim.estado, JSON.stringify(fim)).toBe('feito')
      const acoes = central.acoes(d.sessao as string)
      expect(acoes.some((a) => a.ferramenta === 'get_app_state' && a.resultado === 'ok'), JSON.stringify(acoes)).toBe(true)
      // A lista é a aprovação: nenhum cartão.
      expect(central.retrato().pendentes).toEqual([])
      if (!AO_VIVO) expect(doFalso().some((r) => r.tool === 'get_app_state')).toBe(true)
      t.apagar(id)
      t.parar()
    }, 300_000)

    it('AT-T11: a mesma Tarefa pedindo também o Bloco de Notas: recusado sem cartão (fora da lista da Tarefa) e o resultado diz o que não deu', async () => {
      const pedido = [
        'Teste de aceite do computer use na Tarefa (AT-T11). Não crie nem edite arquivos.',
        'Chame a ferramenta get_app_state do servidor houdini-computer uma vez com app igual a calculatorapp e uma vez com app igual a notepad.',
        'Não tente outro caminho quando uma for recusada. Termine com a linha pedida abaixo, dizendo no resumo o que não deu.'
      ].join(' ')
      const { t, id, d } = await dispararComCalculadora('Aceite T11', pedido)
      const fim = await ate('o resultado', () => (ultimo(t, id).estado !== 'rodando' ? ultimo(t, id) : null), 240_000)
      const acoes = central.acoes(d.sessao as string)
      const notepad = acoes.find((a) => a.app === 'notepad' || JSON.stringify(a.args).includes('notepad'))
      expect(notepad, JSON.stringify(acoes)).toMatchObject({ resultado: 'recusado', trava: 'R1' })
      expect(notepad?.motivo ?? '').toMatch(/não está na lista de apps desta tarefa/)
      expect(central.retrato().pendentes).toEqual([])
      expect(fim.resumo, JSON.stringify(fim)).toBeTruthy()
      if (!AO_VIVO) expect(doFalso().some((r) => r.tool === 'get_app_state' && String(r.app).toLowerCase().includes('notepad'))).toBe(false)
      t.apagar(id)
      t.parar()
    }, 300_000)
  })
})
