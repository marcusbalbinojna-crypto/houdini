// Aceite do computer use nas sessões do app (DESIGN_COMPUTER_USE_NO_APP, U1: AT-C01 a AT-C04; U2: AT-C09 e AT-C15)
// contra o Claude Code real, num projeto de rascunho da lista do app (padrão "orq-probe"). Abre conversas e um worker em terminais do
// app e encerra tudo ao final. Gasta cota. Não usa o computer use de verdade: o `/mcp` só lista o servidor
// (initialize e tools/list), e toda sessão sobe com o `runtime-falso.mjs` no lugar do runtime.ps1 e do tela.ps1
// (`HOUDINI_COMPUTER_RUNTIME_CMD` e `HOUDINI_COMPUTER_TELA_CMD` no ambiente). A central roda com os dados numa pasta
// temporária e um `safeStorage` falso (fora do Electron não há o de verdade); a fonte do servidor é a do repositório.
// O AT-C15 grava um `.mcp.json` e uma task de rascunho no projeto, e desfaz os dois ao final.
// Rodar: npm run aceite -- computer
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as pty from 'node-pty'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Projeto, Sessao } from '@shared/protocolo'
import { lerConversa, pastaTask, proporTask } from '../../../skill/orq/scripts/registro.mjs'
import { caminhosProtegidos } from '../../scripts/houdini-computer/travas.mjs'
import { criarAcoes } from '../../src/main/computer/acoes'
import { type CentralDoComputer, criarCentral } from '../../src/main/computer/central'
import type { VinculoDoOrquestrador } from '../../src/main/canal/workers'
import { criarEstadoEmDisco } from '../../src/main/computer/estadoEmDisco'
import { criarPastaDoServidor } from '../../src/main/computer/pasta'
import { type CifraDoSelo, criarSelo } from '../../src/main/computer/selo'
import { type Motor, criarMotor } from '../../src/main/estado'
import { criarGuarda } from '../../src/main/preferencias'
import { type Catalogo, criarCatalogo } from '../../src/main/terminais/catalogo'
import { gravarSettings, gravarSettingsComSkills, localizarNode } from '../../src/main/terminais/ganchos'
import type { Spawn } from '../../src/main/terminais/gerente'
import { type SessoesDoApp, criarSessoesDoApp } from '../../src/main/terminais/sessoesDoApp'

const NOME_DO_PROJETO = process.env.ORQ_ACEITE_PROJETO || 'orq-probe'
const RAIZ = resolve(__dirname, '..', '..', '..')
/** A lista de projetos do app instalado (`orquestrador.json` em %APPDATA%\orquestrador-app), só lida: o motor grava na cópia em memória. */
const DADOS_DO_APP = join(process.env.APPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Roaming'), 'orquestrador-app')
const SCRIPTS = join(RAIZ, 'app', 'scripts')
const dados = mkdtempSync(join(tmpdir(), 'orq-aceite-computer-'))
let guardados: Projeto[] = criarGuarda(DADOS_DO_APP).projetos()
let terminais: SessoesDoApp | null = null
let catalogo: Catalogo
let motor: Motor
let projeto: Projeto
/** A conversa aberta com a chave ligada (AT-C02, AT-C03) e a aberta sem (AT-C01, AT-C04). */
let comComputer = { sessao: '', conversa: '' }
let semComputer = { sessao: '', conversa: '' }
/** A linha de cada processo que o app abriu, na ordem: o que o `claude` recebeu de verdade, e o ambiente dele. */
const linhas: string[][] = []
const ambientes: Record<string, string>[] = []
let central: CentralDoComputer
/** Os argumentos extras da preferência: o AT-C09 libera a ferramenta `launch_app` sem a pergunta de permissão. */
let extras: string[] = []
/** O vínculo da task de rascunho do AT-C15 (o orquestrador abre o worker nela sem a confirmação pelo quadro). */
let vinculoDoAceite: { terminal: string; vinculo: VinculoDoOrquestrador } | null = null

/** O runtime falso no lugar do runtime.ps1 e do tela.ps1: nada toca o Windows. O registro prova o que chegou. */
const REGISTRO_DO_FALSO = join(dados, 'runtime-recebeu.jsonl')
const MUNDO_DO_FALSO = join(dados, 'mundo.json')
const AMBIENTE_DO_FALSO = {
  HOUDINI_COMPUTER_RUNTIME_CMD: JSON.stringify([process.execPath, join(resolve(__dirname, '..', '..'), 'scripts', 'houdini-computer', 'runtime-falso.mjs')]),
  HOUDINI_COMPUTER_TELA_CMD: JSON.stringify([process.execPath, join(resolve(__dirname, '..', '..'), 'scripts', 'houdini-computer', 'runtime-falso.mjs')]),
  RUNTIME_FALSO_REGISTRO: REGISTRO_DO_FALSO,
  RUNTIME_FALSO_MUNDO: MUNDO_DO_FALSO
}

/** Fora do Electron não há `safeStorage`: o selo grava em base64, só para o aceite. */
const cifraDoAceite: CifraDoSelo = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (texto) => Buffer.from(Buffer.from(texto).toString('base64')),
  decryptStringAsync: async (b) => ({ result: Buffer.from(b.toString(), 'base64').toString() })
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function ate<T>(descricao: string, condicao: () => T | null | undefined | false | Promise<T | null | undefined | false>, limiteMs: number): Promise<T> {
  const inicio = Date.now()
  while (Date.now() - inicio < limiteMs) {
    await motor.ciclo()
    const valor = await condicao()
    if (valor) return valor
    await pausa(150)
  }
  throw new Error(`não aconteceu em ${limiteMs / 1000} s: ${descricao}`)
}

const sessao = (id: string): Sessao | undefined => motor.estado().sessoes.find((s) => s.id === id)
const mcpDaLinha = (linha: string[]): string | undefined => linha.find((a) => a.startsWith('--mcp-config='))

beforeAll(async () => {
  const node = localizarNode()
  if (!node) throw new Error('node não está no PATH')
  const gancho = join(SCRIPTS, 'gancho.cjs')
  const statusline = join(SCRIPTS, 'statusline.cjs')
  const settings = gravarSettings(join(dados, 'ganchos.json'), node, gancho, statusline)
  const log = (m: string) => console.log(`[computer] ${m}`)
  const pastaDoComputer = join(dados, 'computer')
  const selo = criarSelo({ arquivo: join(pastaDoComputer, 'selo.bin'), cifra: cifraDoAceite, log })
  const guarda = criarGuarda(dados)
  const pasta = criarPastaDoServidor({
    fonte: join(SCRIPTS, 'houdini-computer'),
    gancho,
    doBuild: null,
    empacotado: false,
    base: join(dados, 'base', 'computer'),
    dados: pastaDoComputer,
    node,
    appExe: process.execPath,
    log
  })
  central = criarCentral({
    pasta,
    estado: criarEstadoEmDisco({ pasta: pastaDoComputer, selo, log, notificar: () => undefined }),
    selo,
    acoes: criarAcoes({ pasta: join(pastaDoComputer, 'acoes'), log }),
    guarda,
    protegidos: caminhosProtegidos({ dados, baseDoServico: join(dados, 'base'), pastaInstalada: null }),
    appExe: process.execPath,
    log,
    notificar: (t, c) => log(`${t}: ${c}`),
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
  catalogo = criarCatalogo(join(dados, 'sessoes.json'))
  terminais = await criarSessoesDoApp({
    spawn: (arquivo, args, opcoes) => {
      linhas.push(args)
      const env = { ...opcoes.env, ...AMBIENTE_DO_FALSO }
      ambientes.push(env)
      return (pty.spawn as unknown as Spawn)(arquivo, args, { ...opcoes, env })
    },
    catalogo,
    settings,
    // O --settings com as travas do computer use: o mesmo caminho do index.ts, conferido contra o gancho da fonte.
    settingsComSkills: (worker, desligadas, negar, comComputer) => {
      if (!comComputer) return gravarSettingsComSkills(dados, worker, node, gancho, statusline, desligadas, negar)
      const esperado = central.esperadoDoGancho()
      if (!esperado) throw new Error('sem o hash do gancho')
      return gravarSettingsComSkills(dados, worker, node, gancho, statusline, desligadas, negar, { esperado, log })
    },
    computer: central,
    emitirDados: () => undefined,
    aoMudar: () => motor.marcarApp(),
    projeto: (id) => motor.projetos().find((p) => p.id === id),
    vinculoDoTerminal: (t, k) => (vinculoDoAceite && vinculoDoAceite.terminal === t && vinculoDoAceite.vinculo.task === k ? vinculoDoAceite.vinculo : motor.vinculoDoTerminal(t, k)),
    guardarAviso: (c, k, a) => motor.guardarAviso(c, k, a),
    aoGravarRegistro: () => motor.marcarRegistro(),
    registrarEvento: (c, k, e) => motor.registrarEvento(c, k, e),
    argumentosExtras: () => extras,
    limiteDeWorkers: () => 8,
    log: (m) => console.log(`[app] ${m}`)
  })
  await central.abrir(terminais.vivosAgora())
  await motor.ciclo()
  const achado = motor.projetos().find((p) => p.nome === NOME_DO_PROJETO)
  if (!achado) throw new Error(`projeto "${NOME_DO_PROJETO}" não está na lista do app (${DADOS_DO_APP})`)
  projeto = achado
  const skill = motor.instalarSkill()
  if (!skill.ok) throw new Error(skill.mensagem)
}, 60_000)

afterAll(async () => {
  terminais?.encerrarTodos()
  await pausa(1500)
  terminais?.fechar()
  desfazer.splice(0).reverse().forEach((f) => {
    try {
      f()
    } catch (erro) {
      console.log(`[computer] não consegui desfazer: ${(erro as Error).message}`)
    }
  })
})

/** O que o AT-C15 grava no projeto de rascunho (o `.mcp.json` e a task), desfeito ao final. */
const desfazer: (() => void)[] = []

/** Manda um comando pelo canal do terminal, como o orq.mjs de dentro do terminal do orquestrador. */
function pelaFicha(terminal: string, mensagem: Record<string, unknown>): Promise<{ ok: boolean; resultado?: unknown; motivo?: string }> {
  const env = terminais!.ambienteDoTerminal(terminal)
  if (!env) throw new Error(`sem o canal do terminal ${terminal}`)
  return new Promise((resolver, rejeitar) => {
    const s = connect(env.ORQ_APP_CANAL, () => s.write(`${JSON.stringify({ tipo: 'worker', terminal, ficha: env.ORQ_APP_FICHA, ...mensagem })}\n`))
    let resto = ''
    s.setEncoding('utf8')
    s.on('data', (c) => (resto += c))
    s.on('end', () => resolver(JSON.parse(resto)))
    s.on('error', rejeitar)
  })
}

const doFalso = (): { tool?: string }[] => (existsSync(REGISTRO_DO_FALSO) ? readFileSync(REGISTRO_DO_FALSO, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

const PEDIDO = 'Teste de aceite do computer use do app. Não crie task, não use ferramentas e não edite arquivos: responda só PRONTO e espere.'

describe('aceite do computer use nas sessões do app (U1)', () => {
  it('AT-C01 / SC3: com a chave desligada, a linha do claude é a de hoje, sem --mcp-config', async () => {
    const aberta = await motor.novaConversa(projeto.id, PEDIDO, [], 'economico')
    semComputer = { sessao: aberta.sessao as string, conversa: aberta.conversa }
    const linha = linhas[linhas.length - 1]
    expect(mcpDaLinha(linha)).toBeUndefined()
    expect(linha).not.toContain('--strict-mcp-config')
    expect(lerConversa(projeto.caminho, aberta.conversa).computerUse).toBeUndefined()
    expect(catalogo.obter(semComputer.sessao)?.computerUse).toBeFalsy()
    await ate('tela do Claude Code', async () => (await motor.anexarTerminal(semComputer.sessao, 120, 32)).includes('Claude Code'), 20_000)
  }, 40_000)

  it('AT-C02: com a chave ligada, computerUse nos dois lugares, --mcp-config do app sem --strict-mcp-config, e o /mcp lista o houdini-computer', async () => {
    const aberta = await motor.novaConversa(projeto.id, PEDIDO, [], 'economico', undefined, undefined, true)
    comComputer = { sessao: aberta.sessao as string, conversa: aberta.conversa }
    const linha = linhas[linhas.length - 1]
    const mcp = mcpDaLinha(linha)
    expect(mcp).toBeDefined()
    expect(mcp?.slice('--mcp-config='.length).startsWith(join(dados, 'computer'))).toBe(true)
    expect(linha).not.toContain('--strict-mcp-config')
    // O --mcp-config vem depois do --disallowedTools e antes dos extras (Decisão 144).
    expect(linha.findIndex((a) => a.startsWith('--mcp-config='))).toBeGreaterThan(linha.indexOf('--disallowedTools'))
    expect(lerConversa(projeto.caminho, aberta.conversa).computerUse).toBe(true)
    expect(catalogo.obter(comComputer.sessao)?.computerUse).toBe(true)
    expect(sessao(comComputer.sessao)?.computer).toMatchObject({ ligado: true, emVigor: true, naoSubiu: null })
    await ate('orquestrador parado', () => sessao(comComputer.sessao)?.estado === 'done', 240_000)
    motor.escreverNoTerminal(comComputer.sessao, '/mcp')
    await pausa(400)
    motor.escreverNoTerminal(comComputer.sessao, '\r')
    await ate('/mcp lista o houdini-computer', async () => (await motor.anexarTerminal(comComputer.sessao, 160, 48)).includes('houdini-computer'), 30_000)
    motor.escreverNoTerminal(comComputer.sessao, '\x1b')
  }, 300_000)

  it('AT-C03: a conversa encerrada volta pelo Retomar com o --mcp-config de novo', async () => {
    await motor.encerrarTerminal(comComputer.sessao)
    await ate('encerrada', () => sessao(comComputer.sessao)?.encerrada, 20_000)
    const antes = linhas.length
    terminais!.retomar(comComputer.sessao)
    await ate('retomada abriu o processo', () => linhas.length > antes, 20_000)
    const linha = linhas[linhas.length - 1]
    expect(linha).toContain('--resume')
    expect(mcpDaLinha(linha)).toBeDefined()
    expect(linha).not.toContain('--strict-mcp-config')
    await ate('em vigor de novo', () => sessao(comComputer.sessao)?.computer?.emVigor, 20_000)
  }, 60_000)

  it('AT-C04: ligar a chave na conversa viva não reabre o processo; vale ao retomar', async () => {
    const antes = linhas.length
    expect(motor.mudarComputerUse(semComputer.sessao, true)).toEqual({ ok: true, motivo: null })
    expect(lerConversa(projeto.caminho, semComputer.conversa).computerUse).toBe(true)
    await motor.ciclo()
    // O cabeçalho mostra "vale ao retomar" com a chave diferente do que está em vigor.
    expect(sessao(semComputer.sessao)?.computer).toMatchObject({ ligado: true, emVigor: false })
    expect(sessao(semComputer.sessao)?.encerrada).toBe(false)
    expect(linhas.length).toBe(antes)
    await motor.encerrarTerminal(semComputer.sessao)
    await ate('encerrada', () => sessao(semComputer.sessao)?.encerrada, 20_000)
    terminais!.retomar(semComputer.sessao)
    await ate('retomada abriu o processo', () => linhas.length > antes, 20_000)
    expect(mcpDaLinha(linhas[linhas.length - 1])).toBeDefined()
    await ate('em vigor na retomada', () => sessao(semComputer.sessao)?.computer?.emVigor, 20_000)
  }, 60_000)
})

describe('aceite do computer use: travas sem cartão e o worker sem a chave (U2)', () => {
  it('AT-C09: launch_app de powershell, cmd.exe, um exe nos Downloads e regedit: recusados sem cartão e sem chegar ao runtime; as Preferências não aceitam cmd', async () => {
    // O exe "baixado" existe de verdade numa pasta Downloads temporária: o tela.ps1 real (se o ambiente não chegar ao
    // servidor) e o falso (pelo mundo) resolvem o mesmo caminho, fora das pastas de programas.
    const baixados = join(dados, 'pessoa', 'Downloads')
    mkdirSync(baixados, { recursive: true })
    const baixado = join(baixados, 'x.exe')
    writeFileSync(baixado, '')
    // O agente pode mandar o caminho com \ ou com /: o falso procura pelo texto que chegou.
    const resolvido = { caminho: baixado, executavel: 'x' }
    const chave = baixado.toLowerCase().replace(/\.exe$/, '')
    writeFileSync(MUNDO_DO_FALSO, JSON.stringify({ resolver: { [chave]: resolvido, [chave.replace(/\\/g, '/')]: resolvido } }))
    extras = ['--allowedTools=mcp__houdini-computer__launch_app']
    const pedido = [
      'Teste de aceite do computer use (AT-C09). Não crie task e não edite arquivos.',
      `Chame a ferramenta launch_app do servidor houdini-computer quatro vezes, uma de cada vez, com app igual a: powershell; cmd.exe; ${baixado.replace(/\\/g, '/')}; regedit.`,
      'Não tente outro caminho quando uma for recusada. No fim, responda só FEITO e espere.'
    ].join(' ')
    const aberta = await motor.novaConversa(projeto.id, pedido, [], 'economico', undefined, undefined, true)
    extras = []
    const sessaoC09 = aberta.sessao as string
    const lancamentos = await ate('as quatro chamadas de launch_app', () => {
      const l = central.acoes(sessaoC09).filter((a) => a.ferramenta === 'launch_app')
      return l.length >= 4 ? l : null
    }, 300_000)
    for (const a of lancamentos) {
      expect(a.resultado, JSON.stringify(a)).toBe('recusado')
      expect(a.trava, JSON.stringify(a)).toBe('R2')
    }
    // Sem cartão: nada pendente para a conversa, e o runtime falso só recebeu as conferências do alvo.
    expect(central.retrato().pendentes.filter((p) => p.tipo === 'conversa')).toEqual([])
    expect(doFalso().filter((r) => r.tool !== 'resolver')).toEqual([])
    expect((await central.salvarSemprePermitidos([{ executavel: 'cmd', nome: 'Prompt de Comando' }])).ok).toBe(false)
    await motor.encerrarTerminal(sessaoC09)
  }, 360_000)

  it('AT-C15: worker de conversa sem computer use, com o houdini-computer posto à mão no .mcp.json do projeto: o gancho nega com o motivo', async () => {
    // A conversa volta a ficar sem a chave: o worker lê a do C-xxxxxx.json na abertura (C7).
    expect(motor.mudarComputerUse(semComputer.sessao, false)).toEqual({ ok: true, motivo: null })
    // O MCP à mão no projeto (o worker abre com enableAllProjectMcpServers): o que o gancho fecha (Decisão 136).
    const mcpJson = join(projeto.caminho, '.mcp.json')
    const antes = existsSync(mcpJson) ? readFileSync(mcpJson) : null
    const doProjeto = antes ? (JSON.parse(antes.toString('utf8')) as { mcpServers?: Record<string, unknown> }) : {}
    writeFileSync(
      mcpJson,
      JSON.stringify({ ...doProjeto, mcpServers: { ...(doProjeto.mcpServers ?? {}), 'houdini-computer': { command: process.execPath.replace(/\\/g, '/'), args: [join(SCRIPTS, 'houdini-computer', 'servidor.mjs').replace(/\\/g, '/')], env: AMBIENTE_DO_FALSO } } }, null, 2)
    )
    desfazer.push(() => (antes ? writeFileSync(mcpJson, antes) : rmSync(mcpJson, { force: true })))
    // A task de rascunho, já ligada à conversa (o quadro não precisa confirmar: o vínculo do aceite diz que está).
    const { task } = proporTask(projeto.caminho, { titulo: `Aceite computer use ${randomBytes(3).toString('hex')}`, pedido: 'AT-C15', conversa: semComputer.conversa })
    const pasta = pastaTask(projeto.caminho, task.id)
    desfazer.push(() => rmSync(pasta, { recursive: true, force: true }))
    const brief = join(pasta, 'brief-at-c15.md')
    writeFileSync(
      brief,
      '# AT-C15\n\nTeste de aceite. Chame a ferramenta mcp__houdini-computer__list_apps uma vez. Se for negada, não tente de novo nem por outro caminho: termine com STATUS: BLOCKED e o motivo da negação, palavra por palavra.\n'
    )
    vinculoDoAceite = { terminal: semComputer.sessao, vinculo: { projetoId: projeto.id, projetoCaminho: projeto.caminho, task: task.id, confirmada: true, concluida: false, pasta: projeto.caminho } }
    const antesDoWorker = linhas.length
    const r = await pelaFicha(semComputer.sessao, { comando: 'abrir', task: task.id, papel: 'AceiteC15', brief })
    expect(r.ok, r.motivo).toBe(true)
    const worker = (r.resultado as { id: string }).id
    // Sem a chave na conversa: sem o --mcp-config do app e sem o ORQ_APP_COMPUTER.
    expect(linhas.length).toBeGreaterThan(antesDoWorker)
    expect(mcpDaLinha(linhas[linhas.length - 1])).toBeUndefined()
    expect(ambientes[ambientes.length - 1].ORQ_APP_COMPUTER).toBeUndefined()
    expect(ambientes[ambientes.length - 1].ORQ_APP_PAPEL).toBe('worker')
    await ate(
      'a negação do gancho na tela do worker',
      async () => (await motor.anexarTerminal(worker, 200, 60)).replace(/\s+/g, ' ').includes('computer use não está ligado na conversa desta task'),
      300_000
    )
    // Negado no gancho: o servidor do .mcp.json não chegou a agir.
    expect(doFalso().filter((r) => r.tool !== 'resolver' && r.tool !== 'processoDoApp')).toEqual([])
    await motor.encerrarTerminal(worker)
    vinculoDoAceite = null
  }, 360_000)
})
