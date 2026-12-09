// Aceite do computer use nas sessões do app (DESIGN_COMPUTER_USE_NO_APP, U1: AT-C01 a AT-C04) contra o Claude Code
// real, num projeto de rascunho (padrão "orq-probe"). Abre duas conversas em terminais do app e encerra tudo ao final.
// Gasta cota. Não usa o computer use de verdade: o `/mcp` só lista o servidor (initialize e tools/list), e o runtime
// do Windows só sobe na primeira ferramenta, que nenhum pedido daqui chama. A central roda com os dados numa pasta
// temporária e um `safeStorage` falso (fora do Electron não há o de verdade); a fonte do servidor é a do repositório.
// Rodar: npm run aceite -- computer
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as pty from 'node-pty'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Projeto, Sessao } from '@shared/protocolo'
import { lerConversa } from '../../../plugin/skill/orq/scripts/registro.mjs'
import { caminhosProtegidos } from '../../scripts/houdini-computer/travas.mjs'
import { criarAcoes } from '../../src/main/computer/acoes'
import { criarCentral } from '../../src/main/computer/central'
import { criarEstadoEmDisco } from '../../src/main/computer/estadoEmDisco'
import { criarPastaDoServidor } from '../../src/main/computer/pasta'
import { type CifraDoSelo, criarSelo } from '../../src/main/computer/selo'
import { type Motor, criarMotor } from '../../src/main/estado'
import { criarCli } from '../../src/main/orca/cli'
import { criarGuarda } from '../../src/main/preferencias'
import { type Catalogo, criarCatalogo } from '../../src/main/terminais/catalogo'
import { gravarSettings, gravarSettingsComSkills, localizarNode } from '../../src/main/terminais/ganchos'
import type { Spawn } from '../../src/main/terminais/gerente'
import { type SessoesDoApp, criarSessoesDoApp } from '../../src/main/terminais/sessoesDoApp'

const NOME_DO_PROJETO = process.env.ORQ_ACEITE_PROJETO || 'orq-probe'
const RAIZ = resolve(__dirname, '..', '..', '..')
const SCRIPTS = join(RAIZ, 'app', 'scripts')
const dados = mkdtempSync(join(tmpdir(), 'orq-aceite-computer-'))
let guardados: Projeto[] = []
let terminais: SessoesDoApp | null = null
let catalogo: Catalogo
let motor: Motor
let projeto: Projeto
/** A conversa aberta com a chave ligada (AT-C02, AT-C03) e a aberta sem (AT-C01, AT-C04). */
let comComputer = { sessao: '', conversa: '' }
let semComputer = { sessao: '', conversa: '' }
/** A linha de cada processo que o app abriu, na ordem: o que o `claude` recebeu de verdade. */
const linhas: string[][] = []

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
  const central = criarCentral({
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
    orca: criarCli(),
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
      return (pty.spawn as unknown as Spawn)(arquivo, args, opcoes)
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
    vinculoDoTerminal: (t, k) => motor.vinculoDoTerminal(t, k),
    guardarAviso: (c, k, a) => motor.guardarAviso(c, k, a),
    aoGravarRegistro: () => motor.marcarRegistro(),
    registrarEvento: (c, k, e) => motor.registrarEvento(c, k, e),
    argumentosExtras: () => [],
    limiteDeWorkers: () => 8,
    log: (m) => console.log(`[app] ${m}`)
  })
  await central.abrir(terminais.vivosAgora())
  await motor.ciclo()
  const achado = motor.projetos().find((p) => p.nome === NOME_DO_PROJETO)
  if (!achado) throw new Error(`projeto "${NOME_DO_PROJETO}" não está registrado`)
  projeto = achado
  const skill = motor.instalarSkill()
  if (!skill.ok) throw new Error(skill.mensagem)
}, 60_000)

afterAll(async () => {
  terminais?.encerrarTodos()
  await pausa(1500)
  terminais?.fechar()
})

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
