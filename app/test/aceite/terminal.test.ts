// Aceite do ORQUESTRADOR_TERMINAL contra o Claude Code real, num projeto de rascunho registrado no Orca
// (padrão "orq-probe"). Abre um orquestrador e dois workers em terminais do app e encerra tudo ao final.
// Reinstala a skill orq em ~/.claude/skills/orq (o comando `worker` é novo). Gasta cota. O orquestrador abre em
// modo Econômico (Opus 5.5 low, o effort mais baixo dos cinco modos), que também prova o modo de gasto (AT-G03,
// AT-G04, AT-G09). O orquestrador fora do Opus (Ultra Econômico, Sonnet 5.5 medium) é provado sem cota, em
// sessoesDoApp.test.ts.
// Rodar: npm run aceite:terminal
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as pty from 'node-pty'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Projeto, Sessao, TaskCartao } from '@shared/protocolo'
import { lerConversa } from '../../../plugin/skill/orq/scripts/registro.mjs'
import type { Aviso } from '../../src/main/avisos'
import { type Motor, criarMotor } from '../../src/main/estado'
import { criarCli } from '../../src/main/orca/cli'
import { criarCatalogo } from '../../src/main/terminais/catalogo'
import { gravarSettings, localizarNode } from '../../src/main/terminais/ganchos'
import type { Spawn } from '../../src/main/terminais/gerente'
import { type SessoesDoApp, criarSessoesDoApp } from '../../src/main/terminais/sessoesDoApp'

const NOME_DO_PROJETO = process.env.ORQ_ACEITE_PROJETO || 'orq-probe'
const RAIZ = resolve(__dirname, '..', '..', '..')
const ORQ = join(RAIZ, 'plugin', 'skill', 'orq', 'scripts', 'orq.mjs')
const dados = mkdtempSync(join(tmpdir(), 'orq-aceite-terminal-'))
const avisos: Aviso[] = []
const medicoes: Record<string, number> = {}
let guardados: Projeto[] = []
let terminais: SessoesDoApp | null = null
let motor: Motor
let projeto: Projeto
let orquestrador = ''
let task = ''
const workers: string[] = []
/** Argumentos extras do agente. O Marcus usa o modo "auto", que aprova sozinho; o worker da permissão abre em "default". */
let extras: string[] = []
/** A linha de cada processo que o app abriu, na ordem: o que o `claude` recebeu de verdade. */
const linhas: string[][] = []

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function ate<T>(descricao: string, condicao: () => T | null | undefined | false | Promise<T | null | undefined | false>, limiteMs: number): Promise<{ valor: T; ms: number }> {
  const inicio = Date.now()
  while (Date.now() - inicio < limiteMs) {
    await motor.ciclo()
    const valor = await condicao()
    if (valor) return { valor, ms: Date.now() - inicio }
    await pausa(150)
  }
  throw new Error(`não aconteceu em ${limiteMs / 1000} s: ${descricao}`)
}

const sessao = (id: string): Sessao | undefined => motor.estado().sessoes.find((s) => s.id === id)
const aTask = (): TaskCartao | undefined => motor.estado().tasks.find((t) => t.projetoId === projeto.id && t.id === task)

/** Roda o orq.mjs como se fosse de dentro do terminal `id` (mesmas variáveis do canal). */
function orq(id: string, args: string[]): Promise<{ codigo: number | null; saida: string; erro: string }> {
  const env = terminais?.ambienteDoTerminal(id)
  if (!env) throw new Error(`o terminal ${id} não está vivo`)
  return new Promise((done) => {
    const p = spawn(process.execPath, [ORQ, ...args, '--projeto', projeto.caminho], { env: { ...process.env, ...env } })
    let saida = ''
    let erro = ''
    p.stdout.on('data', (c) => (saida += c))
    p.stderr.on('data', (c) => (erro += c))
    p.on('exit', (codigo) => done({ codigo, saida, erro }))
  })
}

/** Linhas `"type":"assistant"` da transcrição da sessão do Claude Code (fora a `<synthetic>`), com modelo e effort. */
function respostasDaTranscricao(claudeSessionId: string): { model: string; effort: string | undefined }[] {
  const projetos = join(process.env.USERPROFILE ?? '', '.claude', 'projects')
  const pasta = readdirSync(projetos).find((p) => existsSync(join(projetos, p, `${claudeSessionId}.jsonl`)))
  if (!pasta) throw new Error(`transcrição ${claudeSessionId} não encontrada`)
  return readFileSync(join(projetos, pasta, `${claudeSessionId}.jsonl`), 'utf8')
    .split('\n')
    .filter((l) => l.includes('"type":"assistant"'))
    .map((l) => JSON.parse(l))
    .filter((l) => l.type === 'assistant' && l.message?.model !== '<synthetic>')
    .map((l) => ({ model: l.message.model as string, effort: l.effort as string | undefined }))
}

async function digitar(id: string, texto: string): Promise<void> {
  motor.escreverNoTerminal(id, texto)
  await pausa(300)
  motor.escreverNoTerminal(id, '\r')
}

beforeAll(async () => {
  const node = localizarNode()
  if (!node) throw new Error('node não está no PATH')
  const settings = gravarSettings(join(dados, 'ganchos.json'), node, join(RAIZ, 'app', 'scripts', 'gancho.cjs'))
  motor = criarMotor({
    orca: criarCli(),
    raizDoRepo: RAIZ,
    app: () => terminais,
    janelaVisivel: () => true,
    janelaEmFoco: () => false,
    emitirEstado: () => undefined,
    emitirConversa: () => undefined,
    notificar: (a) => avisos.push(a),
    projetosGuardados: { ler: () => guardados, gravar: (p) => (guardados = p) },
    log: (m) => console.log(`[motor] ${m}`)
  })
  terminais = await criarSessoesDoApp({
    spawn: (arquivo, args, opcoes) => {
      linhas.push(args)
      return (pty.spawn as unknown as Spawn)(arquivo, args, opcoes)
    },
    catalogo: criarCatalogo(join(dados, 'sessoes.json')),
    settings,
    emitirDados: () => undefined,
    aoMudar: () => motor.marcarApp(),
    projeto: (id) => motor.projetos().find((p) => p.id === id),
    vinculoDoTerminal: (t, k) => motor.vinculoDoTerminal(t, k),
    guardarAviso: (c, k, a) => motor.guardarAviso(c, k, a),
    aoGravarRegistro: () => motor.marcarRegistro(),
    registrarEvento: (c, k, e) => motor.registrarEvento(c, k, e),
    argumentosExtras: () => extras,
    limiteDeWorkers: () => 8,
    log: (m) => console.log(`[app] ${m}`)
  })
  await motor.ciclo()
  const achado = motor.projetos().find((p) => p.nome === NOME_DO_PROJETO)
  if (!achado) throw new Error(`projeto "${NOME_DO_PROJETO}" não está registrado no Orca`)
  projeto = achado
  const skill = motor.instalarSkill()
  if (!skill.ok) throw new Error(skill.mensagem)
}, 60_000)

afterAll(async () => {
  terminais?.encerrarTodos()
  await pausa(1500)
  terminais?.fechar()
  console.log('medições (ms):', JSON.stringify(medicoes))
  console.log('avisos:', JSON.stringify(avisos.map((a) => [a.tipo, a.titulo])))
})

describe('aceite do terminal do app', () => {
  it('AT-T01 / SC1 / AT-G03: nova conversa em Econômico abre um terminal com o Claude Code, o perfil e o pedido já enviado', async () => {
    const pedido =
      'Teste de aceite do terminal do app Orquestrador. Proponha uma task com o título "Teste do terminal do app" e o critério "nada a mudar no projeto". ' +
      'Depois de confirmada, registre a estratégia direto e NÃO conclua a task: responda só PRONTO e espere novas instruções. Não crie nem edite arquivos fora do registro.'
    const inicio = Date.now()
    const aberta = await motor.novaConversa(projeto.id, pedido, [], 'economico')
    orquestrador = aberta.sessao as string
    expect(orquestrador).toMatch(/^T-[0-9a-f]{8}$/)
    expect(lerConversa(projeto.caminho, aberta.conversa)).toMatchObject({ gasto: 'economico', gastoAvisado: 'economico' })
    const linha = linhas[linhas.length - 1]
    expect(linha.slice(-5, -1)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'low'])
    expect(linha[linha.length - 1]).toContain('Modo de gasto: Econômico (gasto=economico). Leia o pedido')
    const { ms } = await ate('tela do Claude Code', async () => (await motor.anexarTerminal(orquestrador, 120, 32)).includes('Claude Code'), 15_000)
    medicoes.terminalNaTela = Date.now() - inicio
    expect(ms).toBeLessThan(15_000)
    expect(sessao(orquestrador)).toMatchObject({ origem: 'app', encerrada: false })
  }, 30_000)

  it('AT-T02 / SC4: o estado vem dos ganchos; a conversa propõe a task e o cartão aparece', async () => {
    await ate('trabalhando', () => sessao(orquestrador)?.estado === 'working', 20_000)
    const { valor } = await ate('proposta', () => motor.estado().tasks.find((t) => t.conversa && sessao(orquestrador)?.vinculo?.conversa === t.conversa), 240_000)
    task = valor.id
    expect(valor.orquestrador).toBe(orquestrador)
    await ate('parada depois da proposta', () => sessao(orquestrador)?.estado === 'done', 120_000)
    expect(avisos.some((a) => a.tipo === 'proposta')).toBe(true)
    // AT-G04: toda resposta do orquestrador saiu no Opus 5.5 low.
    const respostas = respostasDaTranscricao(sessao(orquestrador)?.claudeSessionId as string)
    expect(respostas.length).toBeGreaterThan(0)
    expect(respostas.every((x) => x.model === 'claude-opus-5-5' && x.effort === 'low')).toBe(true)
    expect(valor.gasto).toBe('economico')
  }, 400_000)

  it('AT-T13: confirmar no cartão grava e digita o aviso no terminal do orquestrador parado', async () => {
    const confirmar = aTask()!.decisoes.find((d) => d.tipo === 'confirmar-task' && !d.resposta)!
    const entrega = await motor.responderDecisao({ projetoId: projeto.id, task, id: confirmar.id }, 'Confirmar')
    expect(entrega.gravada).toBe(true)
    await ate('aviso entregue', () => aTask()?.decisoes.find((d) => d.id === confirmar.id)?.avisadaEm, 60_000)
    await ate('task confirmada', () => aTask()?.estado === 'confirmada', 240_000)
    await ate('orquestrador parado', () => sessao(orquestrador)?.estado === 'done', 240_000)
  }, 600_000)

  it('SC2: tecla digitada aparece no terminal', async () => {
    const inicio = Date.now()
    motor.escreverNoTerminal(orquestrador, 'z')
    for (;;) {
      if ((await terminais!.textoDaTela(orquestrador)).some((l) => /❯\s*z\s*$/.test(l))) break
      if (Date.now() - inicio > 3000) throw new Error('a tecla não apareceu')
      await pausa(5)
    }
    medicoes.tecla = Date.now() - inicio
    motor.escreverNoTerminal(orquestrador, '\x7f')
  }, 10_000)

  it('AT-T08 / SC6 / AT-T09 / AT-M01 / AT-M14: o orquestrador abre um worker em Haiku com effort low; ele aparece aninhado com o modelo; esperar devolve a última mensagem inteira', async () => {
    const pasta = join(projeto.caminho, '.claude', 'orq', 'tasks', task)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'brief-eco.md'), '# Brief\n\nResponda apenas com a palavra WORKER-OK. Não use ferramentas.\n')
    const inicio = Date.now()
    const motivo = 'leitura curta, sem raciocínio'
    const r = await orq(orquestrador, ['worker', 'abrir', '--task', task, '--papel', 'Eco', '--brief', `.claude/orq/tasks/${task}/brief-eco.md`, '--modelo', 'claude-haiku-5-5', '--effort', 'low', '--motivo-modelo', motivo])
    expect(r.codigo, r.erro).toBe(0)
    const { id } = JSON.parse(r.saida)
    workers.push(id)
    await ate('worker aninhado', () => sessao(id)?.vinculo?.papel === 'worker' && aTask()?.workers.some((w) => w.sessao === id), 10_000)
    medicoes.workerNaLista = Date.now() - inicio
    expect(aTask()?.workers.find((w) => w.sessao === id)?.modelo).toEqual({ id: 'claude-haiku-5-5', effort: 'low', motivo })
    const e = await orq(orquestrador, ['worker', 'esperar', '--id', id, '--limite', '180'])
    expect(e.codigo, e.erro).toBe(0)
    const lido = JSON.parse(e.saida)
    expect(lido.estado).toBe('done')
    expect(lido.ultimaMensagem).toContain('WORKER-OK')
    expect(lido).toMatchObject({ modelo: 'claude-haiku-5-5', effort: 'low' })
    const respostas = respostasDaTranscricao(sessao(id)?.claudeSessionId as string)
    expect(respostas.length).toBeGreaterThan(0)
    expect(respostas.every((x) => x.model === 'claude-haiku-5-5' && x.effort === 'low')).toBe(true)
  }, 300_000)

  it('AT-M02: worker em Fable 5.2, sem effort (o padrão)', async () => {
    const r = await orq(orquestrador, ['worker', 'abrir', '--task', task, '--papel', 'Eco Fable', '--brief', `.claude/orq/tasks/${task}/brief-eco.md`, '--modelo', 'claude-fable-5-2', '--motivo-modelo', 'teste do Fable'])
    expect(r.codigo, r.erro).toBe(0)
    const { id } = JSON.parse(r.saida)
    workers.push(id)
    const e = await orq(orquestrador, ['worker', 'esperar', '--id', id, '--limite', '180'])
    expect(e.codigo, e.erro).toBe(0)
    expect(JSON.parse(e.saida)).toMatchObject({ estado: 'done', modelo: 'claude-fable-5-2', effort: null })
    expect(aTask()?.workers.find((w) => w.sessao === id)?.modelo).toEqual({ id: 'claude-fable-5-2', effort: null, motivo: 'teste do Fable' })
    const respostas = respostasDaTranscricao(sessao(id)?.claudeSessionId as string)
    expect(respostas.length).toBeGreaterThan(0)
    expect(respostas.every((x) => x.model === 'claude-fable-5-2')).toBe(true)
  }, 300_000)

  it('AT-T12: worker não usa comandos de worker', async () => {
    const r = await orq(workers[0], ['worker', 'listar', '--task', task])
    expect(r.codigo).toBe(1)
    expect(r.erro).toMatch(/só o orquestrador/)
  }, 30_000)

  it('AT-T03 / AT-T10: worker pede permissão; a lista marca "esperando você", notifica, e o orquestrador não consegue responder', async () => {
    const pasta = join(projeto.caminho, '.claude', 'orq', 'tasks', task)
    writeFileSync(join(pasta, 'brief-permissao.md'), '# Brief\n\nUse a ferramenta Bash para rodar exatamente: node -e "console.log(21*2)". Depois responda só FEITO.\n')
    extras = ['--permission-mode', 'default']
    const r = await orq(orquestrador, ['worker', 'abrir', '--task', task, '--papel', 'Permissao', '--brief', `.claude/orq/tasks/${task}/brief-permissao.md`])
    extras = []
    expect(r.codigo, r.erro).toBe(0)
    const { id } = JSON.parse(r.saida)
    workers.push(id)
    const { ms } = await ate('worker esperando você', () => sessao(id)?.estado === 'waiting', 180_000)
    medicoes.pedidoAteEsperando = ms
    await ate('notificação de pedido', () => avisos.find((a) => a.tipo === 'pedido' && a.sessao === id), 10_000)
    const enviar = await orq(orquestrador, ['worker', 'enviar', '--id', id, '--texto', '1'])
    expect(enviar.codigo).toBe(1)
    expect(enviar.erro).toMatch(/só ele responde/)
    // O Marcus responde no terminal do worker: Esc recusa o comando.
    motor.escreverNoTerminal(id, '\x1b')
    await ate('worker saiu do pedido', () => sessao(id)?.estado !== 'waiting', 60_000)
  }, 300_000)

  it('AT-T04 / SC3: cada terminal volta com a própria tela, rápido', async () => {
    let inicio = Date.now()
    const telaOrq = await motor.anexarTerminal(orquestrador, 120, 32)
    medicoes.trocaOrquestrador = Date.now() - inicio
    inicio = Date.now()
    const telaWorker = await motor.anexarTerminal(workers[0], 120, 32)
    medicoes.trocaWorker = Date.now() - inicio
    expect(telaWorker).toContain('WORKER-OK')
    expect(telaOrq).not.toBe(telaWorker)
    expect(Math.max(medicoes.trocaOrquestrador, medicoes.trocaWorker)).toBeLessThan(500)
  }, 20_000)

  it('encerrar os workers pelo orquestrador', async () => {
    for (const id of workers) {
      const r = await orq(orquestrador, ['worker', 'encerrar', '--id', id])
      expect(r.codigo, r.erro).toBe(0)
    }
    await ate('workers encerrados', () => workers.every((id) => sessao(id)?.encerrada), 20_000)
  }, 60_000)

  it('AT-M09 / AT-M19: retomar o worker Haiku mantém o modelo e o effort low na mesma transcrição', async () => {
    const id = workers[0]
    const claudeSessionId = sessao(id)?.claudeSessionId as string
    const antes = respostasDaTranscricao(claudeSessionId).length
    terminais!.retomar(id)
    await ate('worker retomado', async () => (await motor.anexarTerminal(id, 120, 32)).includes('WORKER-OK') && sessao(id)?.encerrada === false, 30_000)
    await pausa(3000)
    await digitar(id, 'Responda apenas com a palavra DE-NOVO. Não use ferramentas.')
    await ate('resposta nova', () => respostasDaTranscricao(claudeSessionId).length > antes && sessao(id)?.estado === 'done', 180_000)
    const novas = respostasDaTranscricao(claudeSessionId).slice(antes)
    expect(novas.every((x) => x.model === 'claude-haiku-5-5' && x.effort === 'low')).toBe(true)
    expect(aTask()?.workers.find((w) => w.sessao === id)?.modelo).toMatchObject({ id: 'claude-haiku-5-5', effort: 'low' })
    const r = await orq(orquestrador, ['worker', 'encerrar', '--id', id])
    expect(r.codigo, r.erro).toBe(0)
  }, 300_000)

  it('AT-T17: a sessão do app grava a própria transcrição (ambiente limpo)', () => {
    const id = sessao(orquestrador)?.claudeSessionId
    expect(id).toBeTruthy()
    const projetos = join(process.env.USERPROFILE ?? '', '.claude', 'projects')
    const achou = readdirSync(projetos).some((pasta) => existsSync(join(projetos, pasta, `${id}.jsonl`)))
    expect(achou).toBe(true)
  })

  it('AT-T14: /clear tira o vínculo com a task; a task oferece retomar', async () => {
    await digitar(orquestrador, '/clear')
    await ate('vínculo caiu', () => !aTask()?.orquestrador && aTask()?.orquestradorRetomavel, 30_000)
    expect(sessao(orquestrador)?.vinculo).toBeNull()
  }, 60_000)

  it('AT-T07 / SC7 / AT-G09: retomar a sessão da task abre um terminal com a conversa anterior, no modo da conversa', async () => {
    const { sessao: retomada } = await motor.retomarOrquestrador(projeto.id, task)
    // O --effort não persiste no --resume (A-M9): a retomada repassa o do modo.
    expect(linhas[linhas.length - 1].slice(-4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'low'])
    await ate('orquestrador religado', () => aTask()?.orquestrador === retomada, 60_000)
    await ate('conversa anterior na tela', async () => (await motor.anexarTerminal(retomada, 120, 32)).includes('PRONTO'), 30_000)
    const claudeSessionId = sessao(retomada)?.claudeSessionId as string
    const antes = respostasDaTranscricao(claudeSessionId).length
    await pausa(3000)
    await digitar(retomada, 'Responda apenas com a palavra RETOMADO. Não use ferramentas.')
    await ate('resposta depois da retomada', () => respostasDaTranscricao(claudeSessionId).length > antes && sessao(retomada)?.estado === 'done', 180_000)
    const novas = respostasDaTranscricao(claudeSessionId).slice(antes)
    expect(novas.every((x) => x.model === 'claude-opus-5-5' && x.effort === 'low')).toBe(true)
    expect(sessao(retomada)?.abertura).toEqual({ gasto: 'economico', modelo: 'claude-opus-5-5', effort: 'low' })
  }, 300_000)

  it('AT-T15: sessões do Orca continuam na lista, marcadas como do Orca', () => {
    const doOrca = motor.estado().sessoes.filter((s) => s.origem === 'orca')
    if (motor.estado().orca.aberto) expect(doOrca.length).toBeGreaterThan(0)
    expect(doOrca.every((s) => s.id.startsWith('T-') === false)).toBe(true)
  })
})
