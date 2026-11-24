// Aceite de "sair do Orca" (AT-S10, AT-S11, AT-S15, AT-S16, AT-S21) contra o Orca e o Claude Code reais, no projeto
// de rascunho (padrão "orq-probe"). O teste cria as próprias sessões no Orca, uma com pedido trivial e outra sem
// pedido, e só fecha essas; o `agent list` do começo e do fim vai para o log. Gasta cota: o pedido curto no Orca e
// uma mensagem depois de trazer (a retomada recria o cache da conversa).
// Rodar: npm run aceite -- sair-do-orca
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as pty from 'node-pty'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Projeto, Sessao } from '@shared/protocolo'
import { type Motor, criarMotor } from '../../src/main/estado'
import { type Cli, ErroDoOrca, criarCli } from '../../src/main/orca/cli'
import { pastaDasTranscricoes } from '../../src/main/orca/transcricao'
import type { Trazida } from '../../src/main/preferencias'
import { criarCatalogo } from '../../src/main/terminais/catalogo'
import { gravarSettings, localizarNode } from '../../src/main/terminais/ganchos'
import type { Spawn } from '../../src/main/terminais/gerente'
import { type SessoesDoApp, criarSessoesDoApp } from '../../src/main/terminais/sessoesDoApp'

const NOME_DO_PROJETO = process.env.ORQ_ACEITE_PROJETO || 'orq-probe'
const RAIZ = resolve(__dirname, '..', '..', '..')
const dados = mkdtempSync(join(tmpdir(), 'orq-aceite-sair-'))
const CODIGO = `SAIR-ORCA-${randomBytes(3).toString('hex').toUpperCase()}`
const medicoes: Record<string, number> = {}

const real = criarCli()
/** Ligado só no AT-S16: o `terminal close` falha como se o Orca recusasse; o resto vai ao Orca de verdade. */
let fecharFalha = false
const orca: Cli = <T,>(args: string[], limiteMs?: number): Promise<T> =>
  fecharFalha && args[0] === 'terminal' && args[1] === 'close' ? Promise.reject(new ErroDoOrca('erro', 'falha simulada pelo aceite')) : real<T>(args, limiteMs)

let guardados: Projeto[] = []
let trazidas: Trazida[] = []
let terminais: SessoesDoApp | null = null
let motor: Motor
let projeto: Projeto
let settings: string | null = null
const lancadas: Lancada[] = []
let agentesNoComeco: string[] = []
let comPedido: Lancada | null = null
/** O id definitivo da sessão com pedido no Orca, depois da resposta. */
let idComPedido = ''
let claudeSessionId = ''
let noApp = ''

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function ate<T>(descricao: string, condicao: () => T | null | undefined | false | Promise<T | null | undefined | false>, limiteMs: number): Promise<{ valor: T; ms: number }> {
  const inicio = Date.now()
  while (Date.now() - inicio < limiteMs) {
    await motor.ciclo()
    const valor = await condicao()
    if (valor) return { valor, ms: Date.now() - inicio }
    await pausa(200)
  }
  const retrato = motor.estado().sessoes.map((s) => [s.id, s.origem, s.estado, s.terminal, s.encerrada])
  throw new Error(`não aconteceu em ${limiteMs / 1000} s: ${descricao}; Orca ${JSON.stringify(motor.estado().orca)}; sessões ${JSON.stringify(retrato)}`)
}

const sessao = (id: string): Sessao | undefined => motor.estado().sessoes.find((s) => s.id === id)
const terminaisDoOrca = async (): Promise<string[]> => ((await real<{ terminals: { handle: string }[] }>(['terminal', 'list'])).terminals ?? []).map((t) => t.handle)
const idsDoOrca = async (): Promise<string[]> => ((await real<{ agents: { orcaSessionId: string }[] }>(['agent', 'list'])).agents ?? []).map((a) => a.orcaSessionId)

async function montar(): Promise<void> {
  motor = criarMotor({
    orca,
    raizDoRepo: RAIZ,
    app: () => terminais,
    janelaVisivel: () => true,
    janelaEmFoco: () => true,
    emitirEstado: () => undefined,
    emitirConversa: () => undefined,
    notificar: () => undefined,
    projetosGuardados: { ler: () => guardados, gravar: (p) => (guardados = p) },
    trazidasGuardadas: { ler: () => trazidas, gravar: (t) => (trazidas = t) },
    log: (m) => console.log(`[motor] ${m}`)
  })
  terminais = await criarSessoesDoApp({
    spawn: pty.spawn as unknown as Spawn,
    catalogo: criarCatalogo(join(dados, 'sessoes.json')),
    settings,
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
  await motor.ciclo()
}

type Lancada = { handle: string; painel: string }

/** Sessão descartável no Orca, criada por este teste. Sem pedido, não gasta modelo. */
async function lancar(pedido: string | null): Promise<Lancada> {
  const args = ['agent', 'launch', '--agent', 'claude', '--worktree', `path:${projeto.caminho}`, '--surface', 'terminal']
  if (pedido) args.push('--prompt', pedido)
  const { outcome } = await real<{ outcome?: { handle?: string; paneKey?: string } }>(args, 60_000)
  if (!outcome?.handle || !outcome.paneKey) throw new Error(`agent launch sem terminal: ${JSON.stringify(outcome)}`)
  const lancada = { handle: outcome.handle, painel: outcome.paneKey }
  lancadas.push(lancada)
  return lancada
}

/**
 * A sessão lançada no retrato do motor, pelo painel e pelo terminal. O Orca lista uma sessão recém-aberta com um id
 * provisório e troca pelo definitivo quando o Claude Code sobe: o id só vale depois disso.
 */
const lancadaNoRetrato = (l: Lancada): Sessao | undefined => motor.estado().sessoes.find((s) => s.origem === 'orca' && s.painel === l.painel && s.terminal === l.handle)

const linhasDa = (id: string): number => {
  const arquivo = join(pastaDasTranscricoes(projeto.caminho), `${id}.jsonl`)
  return existsSync(arquivo) ? readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).length : 0
}

beforeAll(async () => {
  const node = localizarNode()
  if (!node) throw new Error('node não está no PATH')
  settings = gravarSettings(join(dados, 'ganchos.json'), node, join(RAIZ, 'app', 'scripts', 'gancho.cjs'))
  agentesNoComeco = await idsDoOrca()
  console.log('agent list no começo:', JSON.stringify(agentesNoComeco))
  await montar()
  const achado = motor.projetos().find((p) => p.nome === NOME_DO_PROJETO)
  if (!achado) throw new Error(`projeto "${NOME_DO_PROJETO}" não está registrado no Orca`)
  projeto = achado
}, 60_000)

afterAll(async () => {
  terminais?.encerrarTodos()
  await pausa(1500)
  terminais?.fechar()
  // Só as sessões que este teste criou, e só se ainda tiverem terminal no Orca.
  const vivos = await terminaisDoOrca().catch(() => [] as string[])
  for (const l of lancadas) if (vivos.includes(l.handle)) await real(['terminal', 'close', '--terminal', l.handle]).catch(() => undefined)
  const fim = await idsDoOrca().catch(() => [] as string[])
  console.log('agent list no fim:', JSON.stringify(fim))
  console.log('sessões do começo que sumiram:', JSON.stringify(agentesNoComeco.filter((id) => !fim.includes(id))))
  console.log('medições (ms):', JSON.stringify(medicoes))
}, 60_000)

describe('aceite de sair do Orca', () => {
  it('AT-S15: sessão do Orca sem conversa é recusada antes de fechar qualquer coisa', async () => {
    const vazia = await lancar(null)
    await ate('sessão vazia no retrato, com terminal', () => lancadaNoRetrato(vazia), 30_000)
    // O Claude Code sobe e o Orca troca o id provisório pelo definitivo.
    await pausa(6_000)
    const { valor } = await ate('sessão vazia com o id definitivo', () => lancadaNoRetrato(vazia), 15_000)
    await expect(motor.prepararTrazer(valor.id)).rejects.toThrow('esta sessão ainda não tem conversa')
    await expect(motor.trazer(valor.id, randomUUID())).rejects.toThrow('esta sessão ainda não tem conversa')
    expect(await terminaisDoOrca()).toContain(vazia.handle)
    await real(['terminal', 'close', '--terminal', vazia.handle])
  }, 120_000)

  it('AT-S16: o Orca não fecha: nada abre no app e a sessão continua no Orca', async () => {
    comPedido = await lancar(`Teste descartável do aceite "sair do Orca". Não use nenhuma ferramenta e não edite nada. Responda apenas: ${CODIGO}`)
    const lancada = comPedido
    const { valor: respondida } = await ate(
      'resposta da sessão de teste',
      () => {
        const s = lancadaNoRetrato(lancada)
        return s?.estado === 'done' && s.ultimaMensagem.includes(CODIGO) ? s : null
      },
      180_000
    )
    const id = respondida.id
    idComPedido = id
    const preparo = await motor.prepararTrazer(id)
    expect(preparo.candidatas).toHaveLength(1)
    claudeSessionId = preparo.candidatas[0].claudeSessionId
    fecharFalha = true
    try {
      await expect(motor.trazer(id, claudeSessionId)).rejects.toThrow('a sessão continua no Orca')
    } finally {
      fecharFalha = false
    }
    expect(motor.estado().sessoes.filter((s) => s.origem === 'app')).toEqual([])
    expect(await terminaisDoOrca()).toContain(comPedido.handle)
    expect(sessao(id)).toMatchObject({ origem: 'orca', terminal: comPedido.handle })
  }, 240_000)

  it('AT-S10: em até 10 s o terminal some do Orca e a mesma conversa aparece num terminal do app, numa entrada só', async () => {
    if (!comPedido || !idComPedido) throw new Error('o AT-S16 não preparou a sessão')
    const id = idComPedido
    const inicio = Date.now()
    noApp = (await motor.trazer(id, claudeSessionId)).sessao
    medicoes.trazer = Date.now() - inicio
    const { ms } = await ate('conversa anterior na tela do terminal do app', async () => (await motor.anexarTerminal(noApp, 120, 32)).includes(CODIGO), 10_000)
    medicoes.conversaNaTela = Date.now() - inicio
    expect(Date.now() - inicio).toBeLessThan(10_000)
    expect(ms).toBeLessThan(10_000)
    expect(await terminaisDoOrca()).not.toContain(comPedido.handle)
    await motor.ciclo()
    const lista = motor.estado().sessoes
    expect(lista.filter((s) => s.id === id)).toEqual([])
    expect(lista.filter((s) => s.claudeSessionId === claudeSessionId).map((s) => [s.id, s.origem, s.encerrada])).toEqual([[noApp, 'app', false]])
    expect(trazidas.map((t) => [t.orcaSessionId, t.claudeSessionId, t.terminalApp])).toEqual([[id, claudeSessionId, noApp]])
  }, 60_000)

  it('AT-S11: a pergunta no terminal do app tem o contexto do Orca e cai no mesmo .jsonl', async () => {
    const antes = linhasDa(claudeSessionId)
    expect(antes).toBeGreaterThan(0)
    await ate('terminal do app pronto', async () => (await terminais?.textoDaTela(noApp))?.some((l) => /^\s*❯/.test(l)), 30_000)
    motor.escreverNoTerminal(noApp, 'Sem usar ferramentas: qual foi o código exato que você respondeu na mensagem anterior desta conversa? Responda só o código.')
    await pausa(300)
    motor.escreverNoTerminal(noApp, '\r')
    await ate('trabalhando', () => sessao(noApp)?.estado === 'working', 30_000)
    await ate('parou', () => sessao(noApp)?.estado === 'done', 180_000)
    expect(linhasDa(claudeSessionId)).toBeGreaterThan(antes)
    const transcricao = readFileSync(join(pastaDasTranscricoes(projeto.caminho), `${claudeSessionId}.jsonl`), 'utf8')
    const ultima = transcricao.split('\n').filter(Boolean).map((l) => JSON.parse(l) as { type?: string; message?: { content?: { type?: string; text?: string }[] } }).filter((r) => r.type === 'assistant').flatMap((r) => (Array.isArray(r.message?.content) ? r.message.content : [])).filter((b) => b.type === 'text').pop()?.text
    expect(ultima).toContain(CODIGO)
    expect(sessao(noApp)?.claudeSessionId).toBe(claudeSessionId)
  }, 300_000)

  it('AT-S21: depois de sair e abrir de novo, a sessão aparece encerrada, do app, e Retomar volta à mesma conversa', async () => {
    terminais?.encerrarTodos()
    await pausa(1500)
    terminais?.fechar()
    await montar()
    await ate('sessão trazida encerrada no retrato', () => sessao(noApp)?.encerrada, 15_000)
    expect(motor.estado().sessoes.filter((s) => s.id === idComPedido)).toEqual([])
    expect(sessao(noApp)).toMatchObject({ origem: 'app', claudeSessionId })
    motor.retomarSessao(noApp)
    await ate('conversa anterior na tela depois de retomar', async () => (await motor.anexarTerminal(noApp, 120, 32)).includes(CODIGO), 20_000)
    expect(sessao(noApp)).toMatchObject({ encerrada: false, claudeSessionId })
  }, 90_000)
})
