import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { lerConversa, listarAvisos, pastaTask, proporTask, registrarConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { INSTALACAO_ALTERADA, SO_NO_CLAUDE } from '@shared/computer'
import { type AvisoDeFormato, avisosDoConsumo } from '@shared/formatos'
import type { Projeto, Sessao, TaskCartao } from '@shared/protocolo'
import { SKILLS_DESLIGADAS_POR_PADRAO } from '@shared/skillsDoProjeto'
import { type ConsumoDaTask, type UsoNoRetrato, linhaDeConsumo, paraTela, zero } from '@shared/uso'
import amostras from '../../../test/amostras/ganchos-subagentes.json'
import telaComSugestao from '../../../test/amostras/tela-com-sugestao-2.1.332.json'
import { type VinculoDoOrquestrador, avisoDeWorkerInterrompido, avisoDeWorkerNaoRetomado } from '../canal/workers'
import { conferirSemprePermitido } from '../preferencias'
import { ESPERA_PARA_ALERTAR_MS, INTERVALO_DE_REAVISO_MS, avisoDeDecisao, criarDecisoes } from '../registro/decisoes'
import { avisoDeGasto, criarAvisosDeGasto } from '../registro/gasto'
import { avisosPendentes } from '../registro/projetos'
import { criarCatalogo } from './catalogo'
import { criarConversaNaBranch } from './conversaNaBranch'
import { criarEspelho } from './espelho'
import { gravarSettingsComSkills, gravarSettingsDaGeracao, gravarSettingsDoWorkerDaGeracao, settingsComunsComSkills, settingsDaGeracao, settingsDoWorkerComEsteGancho, settingsDoWorkerDaGeracao } from './ganchos'
import type { ProcessoDeTerminal, Spawn } from './gerente'
import type { EventoDoCanalParaOApp, RespostaDeComando, TerminalNoServico } from '../../servico/protocolo'
import type { OuvinteDoCanal, ProcessoDoServico } from './servico/cliente'
import {
  type AgenteDoDaemon,
  type Daemon,
  type ExecutarComando,
  type JobDoDaemon,
  type SaidaDoComando,
  continuacaoDe,
  criarDaemon,
  ehSegundoPlanoDoTerminal,
  emSegundoPlano,
  idAtualPelasTranscricoes,
  idCurto,
  lerAgentes,
  lerJobDe,
  mesmaPasta
} from './segundoPlano'
import { type CanalDoServicoNasSessoes, type ComputerNasSessoes, type DepsDasSessoesDoApp, FERRAMENTAS_FORA_DO_ORQUESTRADOR, LIMPAR_CAMPO, type ServicoDasSessoes, type SessoesDoApp, TEXTO_SEM_LIGACAO, criarSessoesDoApp, impedimentoDaMensagem, telaSemRascunho } from './sessoesDoApp'

const pastas: string[] = []
const abertos: SessoesDoApp[] = []
afterEach(() => {
  for (const a of abertos.splice(0)) a.fechar()
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

type Falso = {
  args: string[]
  env: Record<string, string>
  escritas: string[]
  produzir(d: string): void
  sair(c: number): void
  /** O agente reagindo a uma tecla (limpar o campo, por exemplo). */
  aoEscrever?: (d: string) => void
}

/**
 * `orquestradorDaTask`: quem o motor diria que é o orquestrador da task na hora da entrega dos avisos (`entregar`).
 * `caminho`: reabre o app na mesma pasta (mesmo catálogo e mesmo projeto), como depois de reiniciar.
 */
async function montar(
  vinculo: (t: string, k: string) => VinculoDoOrquestrador | null = () => null,
  agora?: () => number,
  orquestradorDaTask: (p: string, k: string) => string | null = () => null,
  opcoes: { extras?: string[]; sessoesGravadas?: (caminho: string) => unknown[]; deps?: Partial<DepsDasSessoesDoApp>; caminho?: string; falharAbertura?: () => boolean } = {}
) {
  const caminho = opcoes.caminho ?? mkdtempSync(join(tmpdir(), 'orq-app-sessoes-'))
  if (!opcoes.caminho) pastas.push(caminho)
  if (opcoes.sessoesGravadas) {
    mkdirSync(join(caminho, 'dados'), { recursive: true })
    writeFileSync(join(caminho, 'dados', 'sessoes.json'), JSON.stringify({ sessoes: opcoes.sessoesGravadas(caminho) }))
  }
  const projeto: Projeto = { id: 'r1', nome: 'projeto', caminho }
  const processos: Falso[] = []
  const spawn: Spawn = (_arquivo, args, opcoesDoSpawn) => {
    if (opcoes.falharAbertura?.()) throw new Error('o processo não abriu')
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const f: Falso = { args, env: opcoesDoSpawn.env, escritas: [], produzir: (d) => aoDado(d), sair: (c) => aoSair({ exitCode: c }) }
    processos.push(f)
    const p: ProcessoDeTerminal = { onData: (o) => (aoDado = o), onExit: (o) => (aoSair = o), write: (d) => {
        f.escritas.push(d)
        f.aoEscrever?.(d)
      }, resize: () => undefined, kill: () => f.sair(1) }
    return p
  }
  const eventos: [string, Record<string, string>][] = []
  let mudancas = 0
  const emitidos: string[] = []
  const app = await criarSessoesDoApp({
    spawn,
    catalogo: criarCatalogo(join(caminho, 'dados', 'sessoes.json')),
    settings: join(caminho, 'dados', 'ganchos.json'),
    settingsDoWorker: join(caminho, 'dados', 'ganchos-worker.json'),
    emitirDados: (_, d) => emitidos.push(d),
    aoMudar: () => {
      mudancas += 1
    },
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    vinculoDoTerminal: vinculo,
    registrarEvento: (_, task, e) => eventos.push([task, e]),
    argumentosExtras: () => opcoes.extras ?? [],
    limiteDeWorkers: () => 8,
    agora,
    pausa: async () => undefined,
    // Nunca o ~/.codex de verdade: a sessão do Codex e o log do agy ficam na pasta do teste.
    casaDoCodex: join(caminho, 'codex'),
    logsDoAgy: join(caminho, 'dados', 'agy'),
    ...opcoes.deps
  })
  abertos.push(app)
  const entregar = criarEntregador(app, projeto, () => orquestradorDaTask('r1', 'importar'))
  return { app, projeto, processos, eventos, emitidos, mudancas: () => mudancas, entregar }
}

/** Os avisos guardados na pasta da task, como a tela os lê (só os ainda não entregues). */
const guardados = (projeto: Projeto, task = 'importar') => avisosPendentes(listarAvisos(pastaTask(projeto.caminho, task)) as Record<string, unknown>[])

/**
 * Entrega os avisos guardados da task como o motor faz a cada ciclo (`decisoes.entregarPendentes`): ao orquestrador
 * da task naquela hora, só com ele vivo e parado. Cada chamada conta como um ciclo depois do intervalo de reaviso.
 */
function criarEntregador(app: SessoesDoApp, projeto: Projeto, orquestrador: () => string | null, task = 'importar') {
  let tempo = 1_000_000
  const sessao = () => app.sessoes().find((s) => s.id === orquestrador() && !s.encerrada) ?? null
  const decisoes = criarDecisoes({
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    orquestrador: async () => sessao(),
    avisar: (s, texto) => app.digitarAviso(s.id, texto),
    agora: () => tempo
  })
  return async (): Promise<number> => {
    tempo += INTERVALO_DE_REAVISO_MS
    const cartao = { projetoId: 'r1', id: task, orquestradorEstado: sessao()?.estado ?? null, decisoes: [], avisosPendentes: guardados(projeto, task) } as unknown as TaskCartao
    return decisoes.entregarPendentes([cartao])
  }
}

function enviar(caminho: string, mensagem: unknown): Promise<{ ok: boolean; resultado?: unknown; motivo?: string }> {
  return new Promise((resolve, reject) => {
    const s = connect(caminho, () => s.write(`${JSON.stringify(mensagem)}\n`))
    let resto = ''
    s.setEncoding('utf8')
    s.on('data', (c) => (resto += c))
    s.on('end', () => resolve(JSON.parse(resto)))
    s.on('error', reject)
  })
}

const gancho = (app: SessoesDoApp, id: string, evento: Record<string, unknown>) => {
  const env = app.ambienteDoTerminal(id)!
  return enviar(env.ORQ_APP_CANAL, { tipo: 'gancho', terminal: id, ficha: env.ORQ_APP_FICHA, evento })
}

/**
 * Orquestrador da task "importar" parado com o campo vazio na tela, e um worker aberto por ele já trabalhando.
 * `comando` manda um comando de worker pelo canal como o orq.mjs de dentro do terminal do orquestrador.
 */
/**
 * `naTelaDoOrquestrador`: escreve na tela do processo do orquestrador. Sem ela, o processo é o primeiro aberto dentro
 * do app (falha alto se não houver nenhum); com o serviço de terminais, quem chama diz onde está o processo.
 */
async function comWorker(agora?: () => number, deps?: Partial<DepsDasSessoesDoApp>, naTelaDoOrquestrador?: (orq: string, dados: string) => void) {
  let orq = ''
  let vinculo: VinculoDoOrquestrador | null = null
  const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), agora, () => orq, { deps })
  orq = (await m.app.novaConversa(m.projeto, 'x')).sessao
  vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
  proporTask(m.projeto.caminho, { titulo: 'Importar', pedido: 'notas' })
  mkdirSync(join(m.projeto.caminho, 'briefs'), { recursive: true })
  writeFileSync(join(m.projeto.caminho, 'briefs', 'b.md'), '# b')
  const envOrq = m.app.ambienteDoTerminal(orq)!
  const comando = (mensagem: Record<string, unknown>) => enviar(envOrq.ORQ_APP_CANAL, { tipo: 'worker', terminal: orq, ficha: envOrq.ORQ_APP_FICHA, ...mensagem })
  const aberto = await comando({ comando: 'abrir', task: 'importar', papel: 'Eco', brief: 'briefs/b.md' })
  expect(aberto.ok, aberto.motivo).toBe(true)
  const w = (aberto.resultado as { id: string }).id
  await gancho(m.app, w, { hook_event_name: 'SessionStart', source: 'startup' })
  await gancho(m.app, orq, { hook_event_name: 'Stop' })
  if (naTelaDoOrquestrador) naTelaDoOrquestrador(orq, '❯ ')
  else m.processos[0].produzir('❯ ')
  const terminou = (): number => m.eventos.filter(([, e]) => e.tipo === 'worker-terminou' && e.workerApp === w).length
  const aviso = `Worker ${w} da task importar parou. Rode "orq.mjs worker ler --id ${w}" e continue.`
  return { ...m, orq, w, comando, terminou, aviso }
}

/**
 * Retrato real do fim da tela: sonda do Claude Code 2.1.331 retomando a conversa C-b09190 num pty sem TERM (120x32),
 * como o app abria antes. Sem TERM o campo de entrada vem com ">" no lugar de "❯".
 */
const telaSemTerm = (campo: string): string =>
  [
    '\x1b[2J\x1b[H● A task "Aviso de decisão que fica pendente" está proposta no quadro e espera a sua confirmação (D-001 dela).',
    '',
    '  O aviso ainda está quebrado, então quando você confirmar, me avise por aqui também.',
    '',
    '✻ Cogitated for 14s · done 10:28',
    '',
    '─'.repeat(120),
    campo,
    '─'.repeat(120),
    '  ⏵⏵ auto mode on (shift+tab to cycle) · ← 7 agents'
  ].join('\r\n')

describe('sessões do app', () => {
  it('nova conversa: grava o pedido e a sessão do Claude Code na conversa; abre com --session-id, --settings e o pedido por último', async () => {
    const m = await montar()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'Importar as notas do mês')
    const gravada = JSON.parse(readFileSync(join(m.projeto.caminho, '.claude', 'orq', 'conversas', `${conversa}.json`), 'utf8'))
    expect(gravada).toMatchObject({ origem: 'app', terminalApp: sessao })
    const args = m.processos[0].args
    expect(args.slice(0, 2)).toEqual(['--session-id', gravada.claudeSessionId])
    expect(args.slice(2, 4)).toEqual(['--settings', join(m.projeto.caminho, 'dados', 'ganchos.json')])
    expect(args[args.length - 1]).toContain(`Use a skill orq. Conversa ${conversa}.`)
    expect(args[args.length - 1]).not.toContain('Importar as notas')
    expect(m.processos[0].env).toMatchObject({ ORQ_APP_TERMINAL: sessao })
    expect(m.app.sessoes()[0]).toMatchObject({ id: sessao, origem: 'app', encerrada: false, estado: 'working', claudeSessionId: gravada.claudeSessionId })
  })

  it('nova conversa com anexo: copia para a pasta da conversa e lista o caminho da cópia na seção Anexos', async () => {
    const m = await montar()
    const imagem = join(m.projeto.caminho, 'print.png')
    writeFileSync(imagem, Buffer.from([1, 2, 3]))
    const { conversa } = await m.app.novaConversa(m.projeto, 'Corrigir o menu', [imagem])
    const pasta = join(m.projeto.caminho, '.claude', 'orq', 'conversas')
    const copia = join(pasta, conversa, 'anexos', `1-${basename(imagem)}`)
    expect(readFileSync(copia)).toEqual(Buffer.from([1, 2, 3]))
    expect(readFileSync(join(pasta, `${conversa}.md`), 'utf8')).toBe(`# Pedido do Marcus\n\nCorrigir o menu\n\n## Anexos\n\n- ${copia.replace(/\\/g, '/')}\n`)
    expect(m.app.sessoes()[0].titulo).toBe(`Conversa ${conversa} · Corrigir o menu`)
  })

  it('nova conversa só com o print, sem texto: aceita, o pedido fica só com a seção Anexos e o título é o provisório', async () => {
    const m = await montar()
    const imagem = join(m.projeto.caminho, 'print.png')
    writeFileSync(imagem, Buffer.from([4, 5]))
    const { conversa } = await m.app.novaConversa(m.projeto, '  ', [imagem])
    const pasta = join(m.projeto.caminho, '.claude', 'orq', 'conversas')
    const copia = join(pasta, conversa, 'anexos', `1-${basename(imagem)}`)
    expect(readFileSync(copia)).toEqual(Buffer.from([4, 5]))
    expect(readFileSync(join(pasta, `${conversa}.md`), 'utf8')).toBe(`# Pedido do Marcus\n\n## Anexos\n\n- ${copia.replace(/\\/g, '/')}\n`)
    expect(m.app.sessoes()[0].titulo).toBe(`Conversa ${conversa}`)
    expect(m.processos).toHaveLength(1)
  })

  it('nova conversa sem texto e sem anexo: recusa e não grava nada', async () => {
    const m = await montar()
    await expect(m.app.novaConversa(m.projeto, '   ', [])).rejects.toThrow('escreva o pedido')
    expect(existsSync(join(m.projeto.caminho, '.claude'))).toBe(false)
    expect(m.app.sessoes()).toHaveLength(0)
  })

  it('nova conversa com anexo relativo ou inexistente: recusa e não grava conversa nem sessão', async () => {
    const m = await montar()
    await expect(m.app.novaConversa(m.projeto, 'x', ['relativo.png'])).rejects.toThrow('caminho de anexo inválido')
    await expect(m.app.novaConversa(m.projeto, 'x', [join(m.projeto.caminho, 'nao-existe.png')])).rejects.toThrow('anexo não encontrado')
    expect(existsSync(join(m.projeto.caminho, '.claude'))).toBe(false)
    expect(m.app.sessoes()).toHaveLength(0)
    expect(m.processos).toHaveLength(0)
  })

  it('a criação vem do catálogo: atividade não a muda e ela volta igual depois de reabrir o app (ordem estável da lista)', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const criada = m.app.sessoes()[0].criadaEm
    expect(criada).toBeGreaterThan(0)
    await new Promise((r) => setTimeout(r, 5))
    await gancho(m.app, sessao, { hook_event_name: 'Stop', last_assistant_message: 'pronto' })
    const depois = m.app.sessoes()[0]
    expect(depois.criadaEm).toBe(criada)
    expect(depois.atualizadaEm).toBeGreaterThan(criada ?? 0)
    // Gravada só em `criadaEm` do catálogo (dados/sessoes.json), que já existia: reabrir lê o mesmo valor.
    const gravadas = JSON.parse(readFileSync(join(m.projeto.caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes
    const reaberto = await montar(undefined, undefined, undefined, { sessoesGravadas: () => gravadas })
    expect(reaberto.app.sessoes().find((s) => s.id === sessao)?.criadaEm).toBe(criada)
  })

  it('ganchos mudam o estado; Stop guarda a última mensagem; /clear troca a sessão e guarda a anterior', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const inicial = m.app.sessoes()[0].claudeSessionId
    await gancho(m.app, sessao, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    expect(m.app.sessoes()[0].estado).toBe('waiting')
    await gancho(m.app, sessao, { hook_event_name: 'Stop', last_assistant_message: 'pronto e inteiro' })
    expect(m.app.sessoes()[0]).toMatchObject({ estado: 'done', ultimaMensagem: 'pronto e inteiro' })
    await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source: 'clear', session_id: 'sessao-nova' })
    expect(m.app.sessoes()[0].claudeSessionId).toBe('sessao-nova')
    expect(inicial).not.toBe('sessao-nova')
    expect(m.mudancas()).toBeGreaterThan(0)
  })

  it('o gancho só avisa a tela quando muda algo que ela mostra: o PreToolUse e o PostToolUse de quem já trabalha não (S2)', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'UserPromptSubmit', prompt: 'x' })
    expect(m.app.sessoes()[0].estado).toBe('working')
    const antes = m.mudancas()
    for (let i = 0; i < 5; i += 1) {
      await gancho(m.app, sessao, { hook_event_name: 'PreToolUse', tool_name: 'Bash' })
      await gancho(m.app, sessao, { hook_event_name: 'PostToolUse', tool_name: 'Bash' })
    }
    expect(m.mudancas()).toBe(antes)
    // Pedido de permissão: o estado muda e a tela é avisada.
    await gancho(m.app, sessao, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    expect(m.mudancas()).toBeGreaterThan(antes)
    // Subagente novo: a lista da sessão muda, mesmo sem mudar o estado dela.
    await gancho(m.app, sessao, { hook_event_name: 'PostToolUse', tool_name: 'Bash' })
    const comSubagente = m.mudancas()
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' })
    expect(m.app.sessoes()[0].subagentes?.length).toBe(1)
    expect(m.mudancas()).toBeGreaterThan(comSubagente)
    // A última mensagem do Stop.
    const antesDoStop = m.mudancas()
    await gancho(m.app, sessao, { hook_event_name: 'Stop', last_assistant_message: 'feito' })
    expect(m.app.sessoes()[0]).toMatchObject({ estado: 'done', ultimaMensagem: 'feito' })
    expect(m.mudancas()).toBeGreaterThan(antesDoStop)
  })

  it('a frase do que o worker está fazendo vem pela conferência do ciclo, sem gancho (S2)', async () => {
    let tempo = 1_000_000
    const casa = mkdtempSync(join(tmpdir(), 'orq-app-casa-'))
    pastas.push(casa)
    const m = await comWorker(() => tempo, { casaDoClaude: casa })
    const worker = () => m.app.sessoes().find((s) => s.id === m.w)!
    const transcricao = m.app.transcricaoDe(m.w)!
    expect(transcricao.startsWith(casa)).toBe(true)
    const agente = (t: string) => `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: t }] } })}\n`
    mkdirSync(dirname(transcricao), { recursive: true })
    writeFileSync(transcricao, agente('Lendo os arquivos do módulo.'))
    expect(worker().fazendoAgora).toBe('Lendo os arquivos do módulo.')
    expect(m.app.atualizarFazendoAgora()).toBe(false)
    appendFileSync(transcricao, agente('Rodando os testes agora.'))
    // O leitor confere a transcrição no máximo a cada 2 s.
    expect(m.app.atualizarFazendoAgora()).toBe(false)
    tempo += 2_000
    expect(m.app.atualizarFazendoAgora()).toBe(true)
    expect(worker().fazendoAgora).toBe('Rodando os testes agora.')
    expect(m.app.atualizarFazendoAgora()).toBe(false)
  })

  it('tracker de uso: a statusline do terminal vai ao serviço com a sessão do Claude Code; Stop e SubagentStop pedem releitura', async () => {
    const statuslines: [string, string | null, string, Record<string, unknown>][] = []
    const paradas: (string | null)[] = []
    const m = await montar(undefined, undefined, undefined, { deps: { aoStatusline: (t, s, conta, dados) => statuslines.push([t, s, conta, dados]), aoParar: (s) => paradas.push(s) } })
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const claudeSessionId = m.app.sessoes()[0].claudeSessionId
    const env = m.app.ambienteDoTerminal(sessao)!
    const dados = { rate_limits: { seven_day: { used_percentage: 90, resets_at: 1795590000 } } }
    expect(await enviar(env.ORQ_APP_CANAL, { tipo: 'statusline', terminal: sessao, ficha: env.ORQ_APP_FICHA, conta: '', dados })).toEqual({ ok: true })
    expect(statuslines).toEqual([[sessao, claudeSessionId, '', dados]])
    await gancho(m.app, sessao, { hook_event_name: 'Stop', last_assistant_message: 'ok' })
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStop', agent_id: 'a1' })
    await gancho(m.app, sessao, { hook_event_name: 'PreToolUse', tool_name: 'Bash' })
    expect(paradas).toEqual([claudeSessionId, claudeSessionId])
    // O processo abre com o --settings do app (onde está a statusline) e nada além disso muda (M12).
    expect(m.processos[0].args).toContain('--settings')
  })

  it('contexto usado: o context_window da statusline chega à sessão; some com o /clear até a próxima e com o processo', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const env = m.app.ambienteDoTerminal(sessao)!
    const statusline = (dados: Record<string, unknown>) => enviar(env.ORQ_APP_CANAL, { tipo: 'statusline', terminal: sessao, ficha: env.ORQ_APP_FICHA, conta: '', dados })
    const daSessao = () => m.app.sessoes().find((s) => s.id === sessao)
    const claudeSessionId = daSessao()!.claudeSessionId
    // Sem statusline ainda: nada.
    expect(daSessao()!.contexto).toBeUndefined()
    // Antes da primeira resposta o percentual vem nulo: continua sem dado.
    await statusline({ session_id: claudeSessionId, context_window: { used_percentage: null, context_window_size: 200000 } })
    expect(daSessao()!.contexto).toBeUndefined()
    const antes = m.mudancas()
    await statusline({ session_id: claudeSessionId, context_window: { used_percentage: 37, context_window_size: 200000 } })
    expect(daSessao()!.contexto).toEqual({ usadoPct: 37, janela: 200000 })
    expect(m.mudancas()).toBeGreaterThan(antes)
    // O mesmo número de novo não avisa a tela.
    const depois = m.mudancas()
    await statusline({ session_id: claudeSessionId, context_window: { used_percentage: 37, context_window_size: 200000 } })
    expect(m.mudancas()).toBe(depois)
    // /clear: a sessão do Claude Code muda e o número da anterior não vale mais; volta com a statusline da nova.
    await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source: 'clear', session_id: 'sessao-nova' })
    expect(daSessao()!.contexto).toBeUndefined()
    await statusline({ session_id: 'sessao-nova', context_window: { used_percentage: 4, context_window_size: 1000000 } })
    expect(daSessao()!.contexto).toEqual({ usadoPct: 4, janela: 1000000 })
    // O processo saiu: a sessão encerrada não mostra contexto.
    m.processos[0].sair(0)
    expect(daSessao()?.contexto).toBeUndefined()
  })

  it('permissão recusada com Esc (sem gancho): o pedido some da tela e a sessão volta a parada', async () => {
    let tempo = 1_000_000
    const m = await montar(undefined, () => tempo)
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    m.processos[0].produzir('Do you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\nEsc to cancel')
    tempo += 5_000
    expect(await m.app.atualizarAproximados()).toBe(false)
    expect(m.app.sessoes()[0].estado).toBe('waiting')
    m.processos[0].produzir('\x1b[2J\x1b[H  ⎿  Interrupted · What should Claude do instead?\r\n❯ ')
    await m.app.atualizarAproximados()
    expect(m.app.sessoes()[0].estado).toBe('waiting')
    tempo += 3_000
    await m.app.atualizarAproximados()
    expect(m.app.sessoes()[0].estado).toBe('waiting')
    tempo += 2_500
    expect(await m.app.atualizarAproximados()).toBe(true)
    expect(m.app.sessoes()[0].estado).toBe('done')
  })

  it('gancho com ficha de outro terminal é recusado', async () => {
    const m = await montar()
    const a = (await m.app.novaConversa(m.projeto, 'a')).sessao
    const b = (await m.app.novaConversa(m.projeto, 'b')).sessao
    const envA = m.app.ambienteDoTerminal(a)!
    const r = await enviar(envA.ORQ_APP_CANAL, { tipo: 'gancho', terminal: b, ficha: envA.ORQ_APP_FICHA, evento: { hook_event_name: 'Stop' } })
    expect(r.ok).toBe(false)
    expect(m.app.sessoes().find((s) => s.id === b)?.estado).toBe('working')
  })

  it('aviso fixo só com o terminal pronto, parado, sem pedido e sem rascunho na tela; depois dele conta como trabalhando', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/ainda está abrindo/)
    await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source: 'startup' })
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/não está parado/)
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('Qual cor?\r\n❯ 1. Azul\r\n  2. Verde\r\nEnter to select · Esc to cancel')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/pedido aberto/)
    m.processos[0].produzir('\x1b[2J\x1b[H────────────\r\n❯ meu rascunho\r\n  segunda linha\r\n────────────')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/sendo digitado.*mais de uma linha/)
    m.processos[0].produzir('\x1b[2J\x1b[H────\r\n❯ \r\n────\r\n  esc to interrupt')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/trabalhando/)
    m.processos[0].produzir('\x1b[2J\x1b[Hcarregando a conversa')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/campo de entrada/)
    m.processos[0].produzir('\x1b[2J\x1b[H────\r\n❯ \r\n────')
    await m.app.digitarAviso(sessao, 'aviso')
    expect(m.processos[0].escritas).toEqual(['aviso', '\r'])
    expect(m.app.sessoes()[0].estado).toBe('working')
    await expect(m.app.digitarAviso(sessao, 'outro')).rejects.toThrow(/não está parado/)
  })

  it('Claude Code 2.1 aberto sem TERM desenha o campo com ">": o aviso sai; ">" solto na conversa não é o campo', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir(telaSemTerm('> [Pasted text #1 +20 lines]'))
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/sendo digitado.*anexo colado/)
    m.processos[0].produzir('\x1b[2J\x1b[H● Resumo do arquivo:\r\n\r\n> citação no meio da resposta\r\n')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/campo de entrada/)
    m.processos[0].produzir(telaSemTerm('> '))
    await m.app.digitarAviso(sessao, 'aviso')
    expect(m.processos[0].escritas).toEqual(['aviso', '\r'])
  })

  it('rascunho do Marcus no campo (D-001): guarda, limpa, entrega o aviso e devolve o rascunho sem Enter', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('\x1b[2J\x1b[H────────────\r\n❯ meu rascunho\r\n────────────')
    m.processos[0].aoEscrever = (d) => {
      if (d === LIMPAR_CAMPO) m.processos[0].produzir('\x1b[2J\x1b[H────\r\n❯ \r\n────')
    }
    await m.app.digitarAviso(sessao, 'aviso')
    expect(m.processos[0].escritas).toEqual([LIMPAR_CAMPO, 'aviso', '\r', 'meu rascunho'])
    expect(m.app.sessoes()[0].estado).toBe('working')
  })

  it('rascunho que não sai ao limpar: nada é enviado e o orquestrador continua parado', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir(telaSemTerm('> meu rascunho'))
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/não saiu ao limpar/)
    expect(m.processos[0].escritas).toEqual([LIMPAR_CAMPO])
    expect(m.app.sessoes()[0].estado).toBe('done')
  })

  it('sugestão apagada do Claude Code no campo não é rascunho: o aviso sai direto, sem limpar nada', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('\x1b[2J\x1b[H────\r\n❯ \x1b[2mvai com a opção 1\x1b[22m\r\n────')
    await m.app.digitarAviso(sessao, 'aviso')
    expect(m.processos[0].escritas).toEqual(['aviso', '\r'])
  })

  it('A-003: orquestrador parado com a sugestão do próximo pedido em apagado (tela real do Claude Code 2.1.332): o aviso de worker parado sai no ciclo seguinte', async () => {
    const m = await comWorker()
    // A tela do orquestrador como a sonda gravou: o fim do turno e, 1,1 s depois do Stop, a sugestão "ok 3" em apagado
    // no campo. O app instalado (sem o 8a8334e) lia a sugestão como rascunho do Marcus: o aviso esperava até ele
    // digitar alguma coisa (A-002 e A-003 da task atualizar-o-houdini-sem-fechar-os-terminais).
    m.processos[0].produzir('\x1b[2J\x1b[H')
    for (const d of telaComSugestao.ateOFimDoTurno) m.processos[0].produzir(d)
    m.processos[0].produzir(telaComSugestao.sugestao)
    expect(telaComSugestao.msEntreFimDoTurnoESugestao).toBeGreaterThan(1_000)
    await gancho(m.app, m.w, { hook_event_name: 'Stop' })
    expect(guardados(m.projeto)).toHaveLength(1)
    await m.entregar()
    // Digitado por cima da sugestão, sem limpar nada (o Claude Code troca a sugestão pelo que se digita).
    expect(m.processos[0].escritas).toEqual([m.aviso, '\r'])
    expect(guardados(m.projeto)).toEqual([])
  })

  it('diálogo que o Claude Code abre sozinho depois do Stop segura o aviso: o motivo fica anotado, o Marcus é alertado uma vez e o aviso sai quando o diálogo fecha', async () => {
    const m = await comWorker()
    const regua = '─'.repeat(120)
    const parado = ['\x1b[2J\x1b[H● ok', '', '✻ Crunched for 1s · done 13:08', '', regua, '❯ ', regua, '  ⏵⏵ auto mode on (shift+tab to cycle)']
    // Tela real do Claude Code 2.1.332 (sonda): o "Teach auto mode" aparece embaixo do campo, sem gancho nenhum.
    const dialogo = [
      ...parado,
      '',
      regua,
      '  Teach auto mode about your environment?',
      '',
      '  Auto mode works better when it knows your environment. Takes about a minute.',
      '',
      '  ❯ 1. Yes',
      '    2. Not now',
      "    3. Don't show again",
      '',
      '  Enter to confirm · Esc to cancel'
    ]
    m.processos[0].produzir(dialogo.join('\r\n'))
    await gancho(m.app, m.w, { hook_event_name: 'Stop' })
    let tempo = 1_000_000
    const logs: string[] = []
    const alertas: Record<string, string>[] = []
    const sessao = () => m.app.sessoes().find((s) => s.id === m.orq && !s.encerrada) ?? null
    const decisoes = criarDecisoes({
      projeto: (id) => (id === 'r1' ? m.projeto : undefined),
      orquestrador: async () => sessao(),
      avisar: (s, texto) => m.app.digitarAviso(s.id, texto),
      log: (linha) => logs.push(linha),
      alertar: (a) => alertas.push(a),
      agora: () => tempo
    })
    const ciclo = async (): Promise<number> => {
      tempo += INTERVALO_DE_REAVISO_MS
      const cartao = { projetoId: 'r1', id: 'importar', orquestradorEstado: sessao()?.estado ?? null, decisoes: [], avisosPendentes: guardados(m.projeto) } as unknown as TaskCartao
      return decisoes.entregarPendentes([cartao])
    }
    const [guardado] = guardados(m.projeto)

    // Os ganchos dizem parado, mas a tela tem um pedido: nada é digitado (um Enter escolheria "Yes"), e o motivo fica.
    expect(await ciclo()).toBe(0)
    expect(m.processos[0].escritas).toEqual([])
    expect(decisoes.esperaDe('r1', 'importar', guardado.id)).toEqual({ motivo: expect.stringMatching(/pedido aberto/), desde: tempo })
    expect(logs).toEqual([expect.stringMatching(new RegExp(`aviso ${guardado.id} da task importar esperando: a tela mostra um pedido aberto`))])
    // Preso pelo mesmo motivo com o orquestrador parado por ESPERA_PARA_ALERTAR_MS: um alerta só, com o terminal dele.
    const ciclosAteAlertar = ESPERA_PARA_ALERTAR_MS / INTERVALO_DE_REAVISO_MS
    for (let i = 1; i < ciclosAteAlertar; i += 1) await ciclo()
    expect(alertas).toEqual([])
    await ciclo()
    expect(alertas).toEqual([{ projetoId: 'r1', task: 'importar', id: guardado.id, motivo: expect.stringMatching(/pedido aberto/), sessao: m.orq }])
    await ciclo()
    expect(alertas).toHaveLength(1)
    expect(m.processos[0].escritas).toEqual([])

    // O Marcus fecha o diálogo: o aviso sai no ciclo seguinte, a espera some e o log diz quanto esperou.
    m.processos[0].produzir(parado.join('\r\n'))
    expect(await ciclo()).toBe(1)
    expect(m.processos[0].escritas).toEqual([m.aviso, '\r'])
    expect(decisoes.esperaDe('r1', 'importar', guardado.id)).toBeNull()
    expect(logs.at(-1)).toMatch(/entregue depois de \d+ s esperando \(a tela mostra um pedido aberto/)
    expect(guardados(m.projeto)).toEqual([])
  })

  it('worker parado com lista numerada na resposta (e o rodapé de menu citado) aceita o enviar: não é pedido aberto', async () => {
    const m = await comWorker()
    await gancho(m.app, m.w, { hook_event_name: 'Stop' })
    m.processos[1].produzir(
      [
        '\x1b[2J\x1b[H● Duas saídas:',
        '  1. Entregar com rascunho',
        '  2. Esperar a caixa vazia',
        '  O menu do Claude Code mostra "Enter to select · Esc to cancel".',
        '────',
        '❯ \x1b[2m1\x1b[22m',
        '────'
      ].join('\r\n')
    )
    const r = await m.comando({ comando: 'enviar', id: m.w, texto: 'continue' })
    expect(r.ok, r.motivo).toBe(true)
    expect(m.processos[1].escritas.slice(-2)).toEqual(['continue', '\r'])
  })

  it('responder uma decisão com o orquestrador parado no campo ">" entrega o aviso e marca a decisão como avisada', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir(telaSemTerm('> '))
    const { task } = proporTask(m.projeto.caminho, { titulo: 'Importar', pedido: 'notas' })
    const decisoes = criarDecisoes({
      projeto: (id) => (id === 'r1' ? m.projeto : undefined),
      orquestrador: async () => ({ id: sessao, origem: 'app', estado: 'done' }) as Sessao,
      avisar: (s, texto) => m.app.digitarAviso(s.id, texto)
    })
    const entrega = await decisoes.responder({ projetoId: 'r1', task: task.id, id: 'D-001' }, 'Confirmar')
    expect(entrega).toEqual({ gravada: true, aviso: 'entregue', motivo: null })
    expect(m.processos[0].escritas).toEqual([avisoDeDecisao(task.id, 'D-001'), '\r'])
    const gravada = JSON.parse(readFileSync(join(m.projeto.caminho, '.claude', 'orq', 'tasks', task.id, 'decisoes', 'D-001.json'), 'utf8'))
    expect(gravada.avisadaEm).toBeTruthy()
  })

  it('dois avisos ao mesmo tempo: só um é digitado', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    const r = await Promise.allSettled([m.app.digitarAviso(sessao, 'A'), m.app.digitarAviso(sessao, 'B')])
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(m.processos[0].escritas).toHaveLength(2)
  })

  it('anexar: o retrato traz a tela; os bytes seguintes vão uma vez só à janela', async () => {
    const m = await montar()
    const enviados = m.emitidos
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    m.processos[0].produzir('antes ')
    const retrato = m.app.anexar(sessao, 120, 32)
    m.processos[0].produzir('durante ')
    const texto = await retrato
    m.processos[0].produzir('depois')
    await new Promise((r) => setTimeout(r, 40))
    const tudo = texto + enviados.join('')
    expect(tudo.match(/antes/g)).toHaveLength(1)
    expect(tudo.match(/durante/g)).toHaveLength(1)
    expect(tudo.match(/depois/g)).toHaveLength(1)
  })

  it('reserva pela tela: permissão aprovada segue trabalhando enquanto o rodapé mostra "esc to interrupt"; sem rodapé, volta a parada', async () => {
    let tempo = 1_000_000
    const m = await montar(undefined, () => tempo)
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    m.processos[0].produzir('\x1b[2J\x1b[H✶ Running…\r\n❯ \r\n  ⏵⏵ auto mode on · esc to interrupt')
    await m.app.atualizarAproximados()
    tempo += 3_000
    await m.app.atualizarAproximados()
    expect(m.app.sessoes()[0].estado).toBe('working')
    // Interrompido com Esc: o Stop não dispara; a tela fica parada sem rodapé de trabalho.
    m.processos[0].produzir('\x1b[2J\x1b[H  ⎿  Interrupted\r\n❯ \r\n  ⏵⏵ auto mode on')
    await m.app.atualizarAproximados()
    expect(m.app.sessoes()[0].estado).toBe('working')
    // Tela quieta e sem o rodapé de trabalho: só depois de 3 s sem saída e mais 2,5 s de tolerância.
    tempo += 3_000
    await m.app.atualizarAproximados()
    expect(m.app.sessoes()[0].estado).toBe('working')
    tempo += 2_500
    await m.app.atualizarAproximados()
    expect(m.app.sessoes()[0].estado).toBe('done')
  })

  it('reserva pela tela: rodapé fora da tela, mas o spinner redesenhando, segue trabalhando', async () => {
    let tempo = 1_000_000
    const m = await montar(undefined, () => tempo)
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'UserPromptSubmit' })
    for (let i = 0; i < 6; i += 1) {
      m.processos[0].produzir(`\x1b[H✶ Running… (${i}s)`)
      await m.app.atualizarAproximados()
      tempo += 1_000
    }
    expect(m.app.sessoes()[0].estado).toBe('working')
  })

  it('/resume para a sessão de outro terminal aberto é ignorado; gancho que não é SessionStart não troca a sessão', async () => {
    const m = await montar()
    const a = (await m.app.novaConversa(m.projeto, 'a')).sessao
    const b = (await m.app.novaConversa(m.projeto, 'b')).sessao
    const idA = m.app.sessoes().find((s) => s.id === a)?.claudeSessionId
    const idB = m.app.sessoes().find((s) => s.id === b)?.claudeSessionId
    await gancho(m.app, b, { hook_event_name: 'SessionStart', source: 'resume', session_id: idA })
    await gancho(m.app, b, { hook_event_name: 'Stop', session_id: 'outra' })
    expect(m.app.sessoes().find((s) => s.id === b)?.claudeSessionId).toBe(idB)
    expect(m.app.sessoes().find((s) => s.id === b)?.papelNoApp).toBe('orquestrador')
  })

  it('aviso de worker parado vai para quem é o orquestrador da task na hora da entrega; sem orquestrador, espera', async () => {
    let orq = ''
    let atual: string | null = null
    let vinculo: VinculoDoOrquestrador | null = null
    const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), undefined, () => atual)
    orq = (await m.app.novaConversa(m.projeto, 'x')).sessao
    const outro = (await m.app.novaConversa(m.projeto, 'y')).sessao
    vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
    proporTask(m.projeto.caminho, { titulo: 'Importar', pedido: 'notas' })
    mkdirSync(join(m.projeto.caminho, 'briefs'), { recursive: true })
    writeFileSync(join(m.projeto.caminho, 'briefs', 'b.md'), '# b')
    const env = m.app.ambienteDoTerminal(orq)!
    const aberto = await enviar(env.ORQ_APP_CANAL, { tipo: 'worker', comando: 'abrir', terminal: orq, ficha: env.ORQ_APP_FICHA, task: 'importar', papel: 'Eco', brief: 'briefs/b.md' })
    const w = (aberto.resultado as { id: string }).id
    for (const t of [orq, outro]) await gancho(m.app, t, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    m.processos[1].produzir('❯ ')
    await gancho(m.app, w, { hook_event_name: 'Stop' })
    // Depois de um /clear no orquestrador, a task fica sem orquestrador: o aviso não vai a ninguém.
    await m.entregar()
    expect(m.processos[0].escritas).toEqual([])
    expect(m.processos[1].escritas).toEqual([])
    // A conversa foi retomada em outro terminal: ele recebe.
    atual = outro
    await m.entregar()
    expect(m.processos[0].escritas).toEqual([])
    expect(m.processos[1].escritas[0]).toContain(`Worker ${w} da task importar parou.`)
  })

  it('worker parado sem o orquestrador esperar: grava worker-terminou e guarda o aviso no disco; sai só com o orquestrador parado', async () => {
    let orq = ''
    let vinculo: VinculoDoOrquestrador | null = null
    const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), undefined, () => orq)
    orq = (await m.app.novaConversa(m.projeto, 'x')).sessao
    vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
    proporTask(m.projeto.caminho, { titulo: 'Importar', pedido: 'notas' })
    mkdirSync(join(m.projeto.caminho, 'briefs'), { recursive: true })
    writeFileSync(join(m.projeto.caminho, 'briefs', 'b.md'), '# b')
    const envOrq = m.app.ambienteDoTerminal(orq)!
    const aberto = await enviar(envOrq.ORQ_APP_CANAL, { tipo: 'worker', comando: 'abrir', terminal: orq, ficha: envOrq.ORQ_APP_FICHA, task: 'importar', papel: 'Eco', brief: 'briefs/b.md' })
    expect(aberto.ok, aberto.motivo).toBe(true)
    const w = (aberto.resultado as { id: string }).id
    expect(m.eventos[0]).toEqual(['importar', expect.objectContaining({ tipo: 'worker-iniciado', workerApp: w })])
    expect(m.processos[1].args[m.processos[1].args.length - 1]).toContain('Leia o brief em')

    // O worker começa trabalhando (o SessionStart da abertura não o marca como parado) e para.
    await gancho(m.app, w, { hook_event_name: 'SessionStart', source: 'startup' })
    expect(m.app.sessoes().find((s) => s.id === w)?.estado).toBe('working')
    await gancho(m.app, w, { hook_event_name: 'Stop', last_assistant_message: 'feito' })
    expect(m.eventos.some(([, e]) => e.tipo === 'worker-terminou' && e.workerApp === w)).toBe(true)
    // Guardado na pasta da task (D-005): sobrevive a reiniciar o app.
    expect(guardados(m.projeto)).toEqual([expect.objectContaining({ tipo: 'worker-parou', texto: `Worker ${w} da task importar parou. Rode "orq.mjs worker ler --id ${w}" e continue.` })])

    // Orquestrador trabalhando: o aviso fica guardado. Parado e sem pedido na tela: sai, e é marcado como entregue.
    await m.entregar()
    expect(m.processos[0].escritas).toEqual([])
    await gancho(m.app, orq, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    await m.entregar()
    expect(m.processos[0].escritas[0]).toBe(`Worker ${w} da task importar parou. Rode "orq.mjs worker ler --id ${w}" e continue.`)
    expect(guardados(m.projeto)).toEqual([])
    await m.entregar()
    expect(m.processos[0].escritas).toHaveLength(2)
  })

  it('worker com a permissão recusada com Esc (waiting direto para done, pela tela): grava worker-terminou e avisa o orquestrador', async () => {
    let tempo = 1_000_000
    const m = await comWorker(() => tempo)
    await gancho(m.app, m.w, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    m.processos[1].produzir('Do you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\nEsc to cancel')
    tempo += 5_000
    await m.app.atualizarAproximados()
    expect(m.app.sessoes().find((s) => s.id === m.w)?.estado).toBe('waiting')
    m.processos[1].produzir('\x1b[2J\x1b[H  ⎿  Interrupted · What should Claude do instead?\r\n❯ ')
    tempo += 3_000
    await m.app.atualizarAproximados()
    tempo += 2_500
    await m.app.atualizarAproximados()
    expect(m.app.sessoes().find((s) => s.id === m.w)?.estado).toBe('done')
    expect(m.terminou()).toBe(1)
    await m.entregar()
    expect(m.processos[0].escritas[0]).toBe(m.aviso)
  })

  it('saída preparada e desfeita (U3: o instalador não disparou): o worker que sai volta a gerar worker-terminou e aviso', async () => {
    const m = await comWorker()
    const gravadas = (x: { projeto: Projeto }) => JSON.parse(readFileSync(join(x.projeto.caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes as Record<string, unknown>[]
    m.app.prepararSaida()
    expect(gravadas(m).find((r) => r.id === m.w)).toMatchObject({ viviaAoSair: true, estadoAoSair: expect.any(String) })
    m.app.desfazerSaida()
    expect(gravadas(m).find((r) => r.id === m.w)).toMatchObject({ viviaAoSair: true, estadoAoSair: null })
    m.processos[1].sair(1)
    expect(m.app.sessoes().find((s) => s.id === m.w)?.encerrada).toBe(true)
    expect(m.terminou()).toBe(1)
    await m.entregar()
    expect(m.processos[0].escritas[0]).toBe(m.aviso)
  })

  it('processo do worker que sai sozinho (crash, /exit): grava worker-terminou e avisa o orquestrador', async () => {
    const m = await comWorker()
    m.processos[1].sair(1)
    expect(m.app.sessoes().find((s) => s.id === m.w)?.encerrada).toBe(true)
    expect(m.terminou()).toBe(1)
    await m.entregar()
    expect(m.processos[0].escritas[0]).toBe(m.aviso)
  })

  it('o Marcus fecha o terminal do worker pelo app: grava worker-terminou e avisa o orquestrador', async () => {
    const m = await comWorker()
    await gancho(m.app, m.w, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    await m.app.encerrar(m.w)
    expect(m.terminou()).toBe(1)
    await m.entregar()
    expect(m.processos[0].escritas[0]).toBe(m.aviso)
  })

  it('o orquestrador encerra o worker com "worker encerrar": sem worker-terminou e sem aviso', async () => {
    const m = await comWorker()
    const r = await m.comando({ comando: 'encerrar', id: m.w })
    expect(r.ok, r.motivo).toBe(true)
    expect(m.app.sessoes().find((s) => s.id === m.w)?.encerrada).toBe(true)
    expect(m.terminou()).toBe(0)
    await m.entregar()
    expect(m.processos[0].escritas).toEqual([])
  })

  it('o app saindo (encerrarTodos): o worker que sai não gera worker-terminou nem aviso na hora (D-004 avisa na volta)', async () => {
    const m = await comWorker()
    m.app.encerrarTodos()
    expect(m.terminou()).toBe(0)
    // Nada ficou na fila: a conversa retomada e parada não recebe aviso.
    m.app.retomar(m.orq)
    await gancho(m.app, m.orq, { hook_event_name: 'Stop' })
    m.processos[2].produzir('❯ ')
    await m.entregar()
    expect(m.processos[2].escritas).toEqual([])
  })

  it('worker que sai enquanto o orquestrador o espera: o esperar devolve encerrado, sem worker-terminou e sem aviso', async () => {
    const m = await comWorker()
    const espera = m.comando({ comando: 'esperar', id: m.w, limite: 30 })
    await new Promise((r) => setTimeout(r, 50))
    m.processos[1].sair(1)
    const r = await espera
    expect(r.ok, r.motivo).toBe(true)
    expect(r.resultado).toMatchObject({ estado: 'encerrado', esgotou: false })
    expect(m.terminou()).toBe(0)
    await m.entregar()
    expect(m.processos[0].escritas).toEqual([])
  })

  it('o orquestrador lê ou espera o worker já parado: o aviso guardado dele fica entregue sem ser digitado (P-5)', async () => {
    const lido = await comWorker()
    await gancho(lido.app, lido.w, { hook_event_name: 'Stop' })
    expect(guardados(lido.projeto)).toHaveLength(1)
    const r = await lido.comando({ comando: 'ler', id: lido.w })
    expect(r.ok, r.motivo).toBe(true)
    expect(guardados(lido.projeto)).toEqual([])
    expect(lido.terminou()).toBe(1)
    await lido.entregar()
    expect(lido.processos[0].escritas).toEqual([])

    const esperado = await comWorker()
    await gancho(esperado.app, esperado.w, { hook_event_name: 'Stop' })
    expect(guardados(esperado.projeto)).toHaveLength(1)
    expect((await esperado.comando({ comando: 'esperar', id: esperado.w, limite: 30 })).resultado).toMatchObject({ estado: 'done', esgotou: false })
    expect(guardados(esperado.projeto)).toEqual([])
    await esperado.entregar()
    expect(esperado.processos[0].escritas).toEqual([])

    // Trabalhando, o ler não mexe em nada; o aviso que vier quando ele parar sai como sempre.
    const trabalhando = await comWorker()
    await trabalhando.comando({ comando: 'ler', id: trabalhando.w })
    await gancho(trabalhando.app, trabalhando.w, { hook_event_name: 'Stop' })
    await trabalhando.entregar()
    expect(trabalhando.processos[0].escritas).toEqual([trabalhando.aviso, '\r'])
  })

  it('worker já parado que depois sai: um só worker-terminou e um só aviso, com o aviso na fila ou já entregue', async () => {
    const naFila = await comWorker()
    await gancho(naFila.app, naFila.w, { hook_event_name: 'Stop' })
    naFila.processos[1].sair(0)
    expect(naFila.terminou()).toBe(1)
    await naFila.entregar()
    await gancho(naFila.app, naFila.orq, { hook_event_name: 'Stop' })
    await naFila.entregar()
    expect(naFila.processos[0].escritas).toEqual([naFila.aviso, '\r'])

    const entregue = await comWorker()
    await gancho(entregue.app, entregue.w, { hook_event_name: 'Stop' })
    await entregue.entregar()
    expect(entregue.processos[0].escritas).toEqual([entregue.aviso, '\r'])
    await gancho(entregue.app, entregue.orq, { hook_event_name: 'Stop' })
    entregue.processos[1].sair(0)
    await entregue.entregar()
    expect(entregue.terminou()).toBe(1)
    expect(entregue.processos[0].escritas).toHaveLength(2)
  })

  it('worker mover: mesmo terminal e processo, task trocada e gravada no catálogo, worker-movido nas duas tasks', async () => {
    let orq = ''
    const vinculos = new Map<string, VinculoDoOrquestrador>()
    const m = await montar((t, k) => (t === orq ? (vinculos.get(k) ?? null) : null), undefined, () => orq)
    orq = (await m.app.novaConversa(m.projeto, 'x')).sessao
    for (const task of ['importar', 'dividida']) vinculos.set(task, { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task, confirmada: true, concluida: false, pasta: m.projeto.caminho })
    mkdirSync(join(m.projeto.caminho, 'briefs'), { recursive: true })
    writeFileSync(join(m.projeto.caminho, 'briefs', 'b.md'), '# b')
    const env = m.app.ambienteDoTerminal(orq)!
    const comando = (mensagem: Record<string, unknown>) => enviar(env.ORQ_APP_CANAL, { tipo: 'worker', terminal: orq, ficha: env.ORQ_APP_FICHA, ...mensagem })
    const aberto = await comando({ comando: 'abrir', task: 'importar', papel: 'Eco', brief: 'briefs/b.md', modelo: 'claude-opus-5-5', effort: 'high' })
    expect(aberto.ok, aberto.motivo).toBe(true)
    const w = (aberto.resultado as { id: string }).id
    const processos = m.processos.length
    const ambiente = m.app.ambienteDoTerminal(w)

    const movido = await comando({ comando: 'mover', worker: w, de: 'importar', para: 'dividida' })
    expect(movido.ok, movido.motivo).toBe(true)
    expect(m.processos).toHaveLength(processos)
    expect(m.app.ambienteDoTerminal(w)).toEqual(ambiente)
    expect(m.eventos.filter(([, e]) => e.tipo === 'worker-movido').map(([task, e]) => [task, e.de ?? null, e.para ?? null])).toEqual([
      ['dividida', 'importar', null],
      ['importar', null, 'dividida']
    ])
    const gravado = JSON.parse(readFileSync(join(m.projeto.caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes.find((s: { id: string }) => s.id === w)
    expect(gravado).toMatchObject({ task: 'dividida', titulo: 'Eco', modelo: 'claude-opus-5-5', effort: 'high', orquestrador: orq })
    expect(criarCatalogo(join(m.projeto.caminho, 'dados', 'sessoes.json')).obter(w)?.task).toBe('dividida')
    const listar = async (task: string) => ((await comando({ comando: 'listar', task })).resultado as { id: string }[]).map((x) => x.id)
    expect(await listar('dividida')).toEqual([w])
    expect(await listar('importar')).toEqual([])

    const recusa = await comando({ comando: 'mover', worker: w, de: 'importar', para: 'dividida' })
    expect(recusa).toMatchObject({ ok: false, motivo: `o worker ${w} não está na task importar` })
  })

  it('processo que sai: sessão encerrada; retomar abre com --resume a mesma sessão do Claude Code', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.processos[0].sair(0)
    expect(m.app.sessoes()[0]).toMatchObject({ encerrada: true })
    expect(() => m.app.escrever(sessao, 'x')).toThrow(/encerrada/)
    m.app.retomar(sessao)
    expect(m.processos[1].args.slice(0, 2)).toEqual(['--resume', claude])
    expect(m.app.sessoes()[0].encerrada).toBe(false)
    expect(() => m.app.retomar(sessao)).toThrow(/já está aberta/)
  })

  it('trazer do Orca: terminal novo com --resume, sem o bypass de permissões do Orca (Decisões 27 e 31)', async () => {
    const m = await montar()
    const claude = 'c415ec89-a637-4c9d-9da9-aead5530c835'
    expect(m.app.vivoComSessao(claude)).toBe(false)
    const id = m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: claude, titulo: 'Conversa do Orca', papel: 'conversa', conversa: null })
    const args = m.processos[0].args
    expect(args.slice(0, 2)).toEqual(['--resume', claude])
    expect(args).not.toContain('--dangerously-skip-permissions')
    expect(args.some((a) => /permission/i.test(a))).toBe(false)
    expect(m.app.sessoes()[0]).toMatchObject({ id, origem: 'app', papelNoApp: 'conversa', encerrada: false, estado: 'done', claudeSessionId: claude, titulo: 'Conversa do Orca' })
    expect(m.app.vivoComSessao(claude)).toBe(true)
    // A mesma conversa não abre duas vezes no app (M6).
    expect(() => m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: claude, titulo: 'x', papel: 'conversa', conversa: null })).toThrow(/já está aberta no app/)
    expect(m.processos).toHaveLength(1)
  })

  it('orquestrador trazido entra como orquestrador da conversa; depois de sair, Retomar volta à mesma sessão (AT-S21)', async () => {
    const m = await montar()
    const claude = '87bb493c-0000-4000-8000-000000000003'
    const id = m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: claude, titulo: 'Conversa C-9879cc orq', papel: 'orquestrador', conversa: 'C-9879cc' })
    expect(m.app.sessoes()[0]).toMatchObject({ papelNoApp: 'orquestrador', conversa: 'C-9879cc' })
    m.app.encerrarTodos()
    expect(m.app.sessoes()[0]).toMatchObject({ id, encerrada: true, claudeSessionId: claude })
    m.app.retomar(id)
    expect(m.processos[1].args.slice(0, 2)).toEqual(['--resume', claude])
  })
})

describe('consumo da task pelo canal, ligado ao retrato do tracker (U2 de AJUSTES_ORQUESTRACAO, Decisão 6)', () => {
  const tokens = { ...zero(), entrada: 215_000, saida: 12_300, cacheLido: 4_000_000, cacheGravado5m: 50_000 }
  const daTask = (extra: { parcial?: boolean; lendo?: boolean } = {}): ConsumoDaTask => ({
    total: paraTela({ 'claude-opus-5-5': tokens }, extra.parcial ?? false),
    orquestrador: null,
    orquestradorOrigem: null,
    workers: zero(),
    subagentes: zero(),
    semTask: null,
    porWorker: {},
    lendo: extra.lendo ?? false
  })
  const AGORA = Date.parse('2026-11-26T15:04:00.000Z')

  /** O tracker como o app o tem: o painel e o comando leem o mesmo retrato, que muda entre os pedidos. */
  function comTracker() {
    let tasks: Record<string, ConsumoDaTask> = {}
    let formatos: AvisoDeFormato[] | undefined
    const retratoDoUso = (): UsoNoRetrato => ({ cotas: [], semNode: false, tasks, parado: false, ...(formatos ? { formatos } : {}) })
    return {
      retratoDoUso,
      mudar: (novas: Record<string, ConsumoDaTask>) => (tasks = novas),
      comFormatos: (novos: AvisoDeFormato[]) => (formatos = novos)
    }
  }

  it('o orquestrador da task recebe o total que o painel mostra; sem dado da task no tracker, nulo', async () => {
    const tracker = comTracker()
    const m = await comWorker(() => AGORA, { retratoDoUso: tracker.retratoDoUso })
    // Tracker sem nada da task (ou só de outra): nulo, e o `task concluir` avisa e conclui sem consumo.
    tracker.mudar({ 'r1/outra': daTask(), 'r2/importar': daTask() })
    expect(await m.comando({ comando: 'consumo', task: 'importar' })).toEqual({ ok: true, resultado: null })
    // Com dado: o mesmo total do painel (chave `projetoId/task`), lido na hora do pedido.
    const daImportar = daTask()
    tracker.mudar({ 'r1/importar': daImportar })
    const r = await m.comando({ comando: 'consumo', task: 'importar' })
    expect(r.ok, r.motivo).toBe(true)
    expect(r.resultado).toEqual({
      custo: daImportar.total.custo,
      semPreco: false,
      tokens,
      parcial: false,
      motivoParcial: null,
      lidoEm: '2026-11-26T15:04:00.000Z',
      linha: linhaDeConsumo(daImportar.total)
    })
    expect((r.resultado as { custo: number }).custo).toBeGreaterThan(0)
  })

  it('a primeira leitura em curso e a parte sem transcrição chegam como parcial (AT-C02)', async () => {
    const tracker = comTracker()
    const m = await comWorker(() => AGORA, { retratoDoUso: tracker.retratoDoUso })
    tracker.mudar({ 'r1/importar': daTask({ parcial: true, lendo: true }) })
    const r = await m.comando({ comando: 'consumo', task: 'importar' })
    expect(r.resultado).toMatchObject({ parcial: true, motivoParcial: 'há parte sem transcrição; a primeira leitura não terminou' })
  })

  it('formato desconhecido no retrato (o que põe a etiqueta no painel) chega como parcial com o motivo (A1)', async () => {
    const tracker = comTracker()
    const m = await comWorker(() => AGORA, { retratoDoUso: tracker.retratoDoUso })
    tracker.mudar({ 'r1/importar': daTask() })
    tracker.comFormatos([{ formato: 'transcricao-claude', campos: ['message.usage'], vezes: 3, origem: 'x.jsonl', vistoEm: AGORA }])
    expect(avisosDoConsumo(tracker.retratoDoUso().formatos)).toHaveLength(1)
    const r = await m.comando({ comando: 'consumo', task: 'importar' })
    expect(r.resultado).toMatchObject({ parcial: true, motivoParcial: 'formato desconhecido: transcricao-claude' })
  })

  it('o worker não lê o consumo da task; sem o tracker ligado, o comando recusa (AT-C04, AT-C07)', async () => {
    const tracker = comTracker()
    tracker.mudar({ 'r1/importar': daTask() })
    const m = await comWorker(() => AGORA, { retratoDoUso: tracker.retratoDoUso })
    const env = m.app.ambienteDoTerminal(m.w)!
    const doWorker = await enviar(env.ORQ_APP_CANAL, { tipo: 'worker', comando: 'consumo', terminal: m.w, ficha: env.ORQ_APP_FICHA, task: 'importar' })
    expect(doWorker.ok).toBe(false)
    const semTracker = await comWorker(() => AGORA)
    expect(await semTracker.comando({ comando: 'consumo', task: 'importar' })).toMatchObject({ ok: false, motivo: expect.stringContaining('tracker de uso') })
  })
})

describe('trava dos workers: papel e --settings por sessão (U1 de AJUSTES_ORQUESTRACAO)', () => {
  const comum = (caminho: string) => join(caminho, 'dados', 'ganchos.json')
  const doWorker = (caminho: string) => join(caminho, 'dados', 'ganchos-worker.json')
  const settingsDe = (args: string[]) => (args.includes('--settings') ? args[args.indexOf('--settings') + 1] : null)
  const ultimo = <T,>(lista: T[]): T => lista[lista.length - 1]

  it('worker abre com ORQ_APP_PAPEL=worker e o settings do worker; o orquestrador, com o papel dele e o comum (Decisões 1 e 2)', async () => {
    const m = await comWorker()
    const [orquestrador, worker] = m.processos
    expect(worker.env).toMatchObject({ ORQ_APP_PAPEL: 'worker', ORQ_APP_TERMINAL: m.w })
    expect(settingsDe(worker.args)).toBe(doWorker(m.projeto.caminho))
    // O pedido continua o último argumento: o --settings não o engole.
    expect(ultimo(worker.args)).toContain('Leia o brief em')
    expect(orquestrador.env).toMatchObject({ ORQ_APP_PAPEL: 'orquestrador', ORQ_APP_TERMINAL: m.orq })
    expect(settingsDe(orquestrador.args)).toBe(comum(m.projeto.caminho))
  })

  it('worker retomado ganha o papel e o settings do worker; o orquestrador retomado segue com o comum (AT-G10)', async () => {
    const m = await comWorker()
    m.app.encerrarTodos()
    m.app.retomar(m.w)
    const worker = ultimo(m.processos)
    expect(worker.args[0]).toBe('--resume')
    expect(worker.env).toMatchObject({ ORQ_APP_PAPEL: 'worker', ORQ_APP_TERMINAL: m.w })
    expect(settingsDe(worker.args)).toBe(doWorker(m.projeto.caminho))
    m.app.retomar(m.orq)
    const orquestrador = ultimo(m.processos)
    expect(orquestrador.env).toMatchObject({ ORQ_APP_PAPEL: 'orquestrador', ORQ_APP_TERMINAL: m.orq })
    expect(settingsDe(orquestrador.args)).toBe(comum(m.projeto.caminho))
  })

  it('só o orquestrador abre e retoma sem as ferramentas embutidas que não usa; worker e conversa, sem a flag (P-1 da revisão de tokens)', async () => {
    const FLAG = '--disallowedTools=SendFeedback,ScheduleWakeup,ReportFindings'
    const m = await comWorker()
    const [orquestrador, worker] = m.processos
    expect(orquestrador.args).toContain(FLAG)
    // Numa peça só, com `=`: a flag aceita vários valores e não pode engolir o pedido, que segue o último argumento.
    expect(orquestrador.args.filter((a) => /disallowed/i.test(a))).toEqual([FLAG])
    expect(ultimo(orquestrador.args)).toMatch(/Leia o pedido do Marcus/)
    expect(worker.args.some((a) => /disallowed/i.test(a))).toBe(false)
    m.app.encerrarTodos()
    m.app.retomar(m.orq)
    expect(ultimo(m.processos).args).toContain(FLAG)
    m.app.retomar(m.w)
    expect(ultimo(m.processos).args.some((a) => /disallowed/i.test(a))).toBe(false)
    const c = await montar()
    c.app.trazerDoOrca({ projeto: c.projeto, pasta: c.projeto.caminho, claudeSessionId: 'c415ec89-a637-4c9d-9da9-aead5530c835', titulo: 'Conversa do Orca', papel: 'conversa', conversa: null })
    expect(c.processos[0].args.some((a) => /disallowed/i.test(a))).toBe(false)
    expect(FERRAMENTAS_FORA_DO_ORQUESTRADOR).toEqual(['SendFeedback', 'ScheduleWakeup', 'ReportFindings'])
  })

  it('conversa trazida do Orca: papel conversa e o settings comum (P1)', async () => {
    const m = await montar()
    m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: 'c415ec89-a637-4c9d-9da9-aead5530c835', titulo: 'Conversa do Orca', papel: 'conversa', conversa: null })
    expect(m.processos[0].env).toMatchObject({ ORQ_APP_PAPEL: 'conversa' })
    expect(settingsDe(m.processos[0].args)).toBe(comum(m.projeto.caminho))
  })

  it('sem o settings do worker (arquivo não gravado), o worker abre com o comum e mantém o papel (a trava de comandos vem do gancho)', async () => {
    const m = await comWorker(undefined, { settingsDoWorker: null })
    const worker = m.processos[1]
    expect(worker.env).toMatchObject({ ORQ_APP_PAPEL: 'worker' })
    expect(settingsDe(worker.args)).toBe(comum(m.projeto.caminho))
  })

  it('sem node (settings comum nulo), o worker ainda abre com o settings dele: os segredos não dependem do gancho', async () => {
    const m = await comWorker(undefined, { settings: null })
    expect(settingsDe(m.processos[1].args)).toBe(doWorker(m.projeto.caminho))
    expect(settingsDe(m.processos[0].args)).toBeNull()
  })
})

describe('skills desligadas por projeto nas sessões do app (P-4 da revisão de tokens)', () => {
  const settingsDe = (args: string[]) => (args.includes('--settings') ? args[args.indexOf('--settings') + 1] : null)
  const ultimo = <T,>(lista: T[]): T => lista[lista.length - 1]
  const DO_AXION = ['dominio-db', 'dominio-instrutor', 'dominio-sistema', 'escala-trabalho', 'reforma-tributaria', 'orcamento']
  const NODE = 'C:\\node\\node.exe'
  const GANCHO = 'C:\\app\\scripts\\gancho.cjs'
  const skillsDo = (arquivo: string | null) => Object.keys((JSON.parse(readFileSync(arquivo as string, 'utf8')) as { skillOverrides?: Record<string, string> }).skillOverrides ?? {})

  /** O `settingsComSkills` como o index.ts o entrega: grava o arquivo de verdade na pasta de dados do teste. */
  const comArquivos = (pedidos: [boolean, number][] = []): Partial<DepsDasSessoesDoApp> & { dados: string } => {
    const dados = mkdtempSync(join(tmpdir(), 'orq-skills-dados-'))
    pastas.push(dados)
    return {
      dados,
      settingsComSkills: (worker, desligadas) => {
        pedidos.push([worker, desligadas.length])
        return gravarSettingsComSkills(dados, worker, NODE, GANCHO, null, desligadas)
      }
    }
  }

  it('orquestrador, worker e conversa abrem com a lista toda desligada num projeto sem liberadas; cada um com o settings do papel dele', async () => {
    const pedidos: [boolean, number][] = []
    const { dados: _dados, ...deps } = comArquivos(pedidos)
    const m = await comWorker(undefined, deps)
    const [orquestrador, worker] = m.processos
    expect(skillsDo(settingsDe(orquestrador.args))).toEqual([...SKILLS_DESLIGADAS_POR_PADRAO])
    expect(skillsDo(settingsDe(worker.args))).toEqual([...SKILLS_DESLIGADAS_POR_PADRAO])
    expect(settingsDe(orquestrador.args)).toMatch(/[\\/]ganchos-[0-9a-f]{8}\.json$/)
    expect(settingsDe(worker.args)).toMatch(/[\\/]ganchos-worker-[0-9a-f]{8}\.json$/)
    // O do worker continua com os segredos negados; o do orquestrador, sem permissões.
    expect(JSON.parse(readFileSync(settingsDe(worker.args) as string, 'utf8'))).toHaveProperty('permissions')
    expect(JSON.parse(readFileSync(settingsDe(orquestrador.args) as string, 'utf8'))).not.toHaveProperty('permissions')
    expect(pedidos).toEqual([[false, 22], [true, 22]])
    // O pedido continua o último argumento.
    expect(ultimo(worker.args)).toContain('Leia o brief em')
    m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: 'c415ec89-a637-4c9d-9da9-aead5530c835', titulo: 'Conversa do Orca', papel: 'conversa', conversa: null })
    expect(skillsDo(settingsDe(ultimo(m.processos).args))).toHaveLength(22)
  })

  it('as liberadas no projeto ficam fora da chave; a edição na tela Projetos vale para a sessão aberta ou retomada depois', async () => {
    const { dados: _dados, ...deps } = comArquivos()
    const m = await comWorker(undefined, deps)
    const antes = settingsDe(m.processos[1].args) as string
    const conteudoDeAntes = readFileSync(antes, 'utf8')
    // O Marcus libera as do escritório neste projeto.
    m.projeto.skillsLiberadas = DO_AXION
    m.app.encerrarTodos()
    m.app.retomar(m.w)
    const worker = ultimo(m.processos)
    expect(worker.args[0]).toBe('--resume')
    expect(settingsDe(worker.args)).not.toBe(antes)
    expect(skillsDo(settingsDe(worker.args))).toHaveLength(16)
    for (const s of DO_AXION) expect(skillsDo(settingsDe(worker.args))).not.toContain(s)
    m.app.retomar(m.orq)
    expect(skillsDo(settingsDe(ultimo(m.processos).args))).toEqual(skillsDo(settingsDe(worker.args)))
    // O arquivo com que as sessões tinham aberto não foi regravado.
    expect(readFileSync(antes, 'utf8')).toBe(conteudoDeAntes)
    // Todas liberadas: nada a desligar, e a sessão abre com o settings de sempre.
    m.projeto.skillsLiberadas = [...SKILLS_DESLIGADAS_POR_PADRAO]
    const nova = await m.app.novaConversa(m.projeto, 'outra')
    expect(nova.sessao).toBeTruthy()
    expect(settingsDe(ultimo(m.processos).args)).toBe(join(m.projeto.caminho, 'dados', 'ganchos.json'))
  })

  it('sem conseguir gravar o settings com as skills, a sessão abre com o de sempre: nunca falha', async () => {
    const m = await comWorker(undefined, { settingsComSkills: () => null })
    expect(settingsDe(m.processos[0].args)).toBe(join(m.projeto.caminho, 'dados', 'ganchos.json'))
    expect(settingsDe(m.processos[1].args)).toBe(join(m.projeto.caminho, 'dados', 'ganchos-worker.json'))
  })
})

describe('modelo e effort do worker na linha do claude (U1)', () => {
  /** Orquestrador da task "importar" num terminal do app, que abre workers pelo canal. */
  async function comOrquestrador(extras: string[] = []) {
    let orq = ''
    let vinculo: VinculoDoOrquestrador | null = null
    const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), undefined, () => orq, { extras })
    orq = (await m.app.novaConversa(m.projeto, 'x')).sessao
    vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
    mkdirSync(join(m.projeto.caminho, 'briefs'), { recursive: true })
    writeFileSync(join(m.projeto.caminho, 'briefs', 'b.md'), '# b')
    const env = m.app.ambienteDoTerminal(orq)!
    const abrir = async (dados: Record<string, unknown>) => {
      const r = await enviar(env.ORQ_APP_CANAL, { tipo: 'worker', comando: 'abrir', terminal: orq, ficha: env.ORQ_APP_FICHA, task: 'importar', papel: 'Eco', brief: 'briefs/b.md', ...dados })
      expect(r.ok, r.motivo).toBe(true)
      const id = (r.resultado as { id: string }).id
      return { id, args: m.processos[m.processos.length - 1].args }
    }
    return { ...m, orq, abrir }
  }
  const antes = (args: string[], a: string, b: string) => args.indexOf(a) < args.indexOf(b)

  it('abre com --model e --effort depois dos extras e antes do pedido; o motivo não vai à linha (AT-M01, AT-M14)', async () => {
    const m = await comOrquestrador()
    const { args } = await m.abrir({ modelo: 'claude-haiku-5-5', effort: 'low', motivoModelo: 'leitura curta, sem raciocínio' })
    const i = args.indexOf('--model')
    expect(args.slice(i, i + 4)).toEqual(['--model', 'claude-haiku-5-5', '--effort', 'low'])
    expect(args.indexOf('--effort')).toBe(args.length - 3)
    expect(args[args.length - 1]).toContain('Leia o brief em')
    expect(args.indexOf('--settings')).toBeLessThan(i)
    expect(args.join(' ')).not.toContain('leitura curta')
  })

  it('os seis ids na posição certa, os dois do 5.5 inclusos (AT-M03)', async () => {
    const m = await comOrquestrador()
    for (const modelo of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5']) {
      const { args } = await m.abrir({ modelo })
      expect(args[args.indexOf('--model') + 1]).toBe(modelo)
      expect(args.indexOf('--model')).toBe(args.length - 3)
      expect(args).not.toContain('--effort')
    }
  })

  it('os cinco níveis, com e sem --modelo, depois dos extras e do --model e antes do pedido (AT-M15)', async () => {
    const m = await comOrquestrador(['--verbose'])
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
      const com = (await m.abrir({ modelo: 'claude-opus-5-5', effort })).args
      expect(com[com.indexOf('--effort') + 1]).toBe(effort)
      expect(antes(com, '--verbose', '--model')).toBe(true)
      expect(antes(com, '--model', '--effort')).toBe(true)
      expect(com.indexOf('--effort')).toBe(com.length - 3)
      const sem = (await m.abrir({ effort, motivoModelo: 'm' })).args
      expect(sem).not.toContain('--model')
      expect(antes(sem, '--verbose', '--effort')).toBe(true)
      expect(sem.indexOf('--effort')).toBe(sem.length - 3)
      // O limite é de 8 workers vivos por task: os dois saem antes do próximo nível.
      for (const p of m.processos.slice(-2)) p.sair(0)
    }
  })

  it('sem --modelo e sem --effort: nenhum dos dois na linha (AT-M06); só --modelo: sem --effort (AT-M18)', async () => {
    const m = await comOrquestrador()
    const padrao = (await m.abrir({})).args
    expect(padrao).not.toContain('--model')
    expect(padrao).not.toContain('--effort')
    const soModelo = (await m.abrir({ modelo: 'claude-haiku-5-5' })).args
    expect(soModelo).toContain('--model')
    expect(soModelo).not.toContain('--effort')
  })

  it('o --model e o --effort do worker vêm depois dos da preferência (AT-M10, AT-M20)', async () => {
    const m = await comOrquestrador(['--model', 'claude-opus-5-5', '--effort', 'max'])
    const { args } = await m.abrir({ modelo: 'claude-haiku-5-5', effort: 'low' })
    expect(args.lastIndexOf('--model')).toBeGreaterThan(args.indexOf('--model'))
    expect(args[args.lastIndexOf('--model') + 1]).toBe('claude-haiku-5-5')
    expect(args.lastIndexOf('--effort')).toBeGreaterThan(args.indexOf('--effort'))
    expect(args[args.lastIndexOf('--effort') + 1]).toBe('low')
  })

  it('o catálogo guarda modelo e effort; retomar repassa os dois depois dos extras (AT-M09, AT-M19)', async () => {
    const m = await comOrquestrador(['--verbose'])
    const { id } = await m.abrir({ modelo: 'claude-haiku-5-5', effort: 'low' })
    m.app.encerrarTodos()
    const gravado = JSON.parse(readFileSync(join(m.projeto.caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes.find((s: { id: string }) => s.id === id)
    expect(gravado).toMatchObject({ modelo: 'claude-haiku-5-5', effort: 'low' })
    m.app.retomar(id)
    const args = m.processos[m.processos.length - 1].args
    expect(args.slice(0, 2)).toEqual(['--resume', gravado.claudeSessionId])
    expect(args.slice(args.indexOf('--model'))).toEqual(['--model', 'claude-haiku-5-5', '--effort', 'low'])
    expect(antes(args, '--verbose', '--model')).toBe(true)
  })

  it('worker só com modelo retoma sem --effort; o orquestrador retoma no modo da conversa (AT-M21, Decisão 74)', async () => {
    const m = await comOrquestrador()
    const { id } = await m.abrir({ modelo: 'claude-fable-5-2' })
    m.app.encerrarTodos()
    m.app.retomar(id)
    const args = m.processos[m.processos.length - 1].args
    expect(args).toContain('claude-fable-5-2')
    expect(args).not.toContain('--effort')
    // A conversa abriu sem `gasto` na chamada: Padrão, com os dois flags explícitos. Sem modo, ver "modos de gasto".
    m.app.retomar(m.orq)
    const daConversa = m.processos[m.processos.length - 1].args
    expect(daConversa.slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'medium'])
  })

  it('sessão gravada antes desta frente (sem as chaves modelo e effort): lida e retomada sem --model nem --effort (AT-M08, AT-M21)', async () => {
    const antigo = (pasta: string) => ({
      id: 'T-0000abcd',
      agente: 'claude',
      papel: 'worker',
      projetoId: 'r1',
      projeto: 'projeto',
      pasta,
      claudeSessionId: '11111111-2222-4333-8444-555555555555',
      sessoesAnteriores: [],
      transcricao: null,
      titulo: 'Eco antigo',
      task: 'importar',
      conversa: null,
      orquestrador: 'T-0000dcba',
      worktree: null,
      estado: 'done',
      ultimaMensagem: 'pronto',
      criadaEm: '2026-11-01T10:00:00.000Z',
      atualizadaEm: '2026-11-01T10:05:00.000Z',
      encerradaEm: '2026-11-01T10:05:00.000Z',
      codigoSaida: 0
    })
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (caminho) => [antigo(caminho)] })
    expect(m.app.sessoes()).toHaveLength(1)
    expect(m.app.sessoes()[0]).toMatchObject({ id: 'T-0000abcd', encerrada: true })
    m.app.retomar('T-0000abcd')
    const args = m.processos[0].args
    expect(args.slice(0, 2)).toEqual(['--resume', '11111111-2222-4333-8444-555555555555'])
    expect(args).not.toContain('--model')
    expect(args).not.toContain('--effort')
  })
})

describe('subagentes das sessões do app (frente 4)', () => {
  const SID = '11111111-2222-4333-8444-555555555555'
  const esperar = async (condicao: () => boolean, ms = 3000) => {
    const ate = Date.now() + ms
    while (!condicao() && Date.now() < ate) await new Promise((r) => setTimeout(r, 50))
    return condicao()
  }
  /** Transcrição de mentira numa pasta de projeto, com a pasta subagents/ do jeito do Claude Code (F7). */
  const transcricaoEm = (caminho: string, sid: string, arquivos: Record<string, unknown> = {}) => {
    const pastaProjeto = join(caminho, 'projeto-claude')
    mkdirSync(join(pastaProjeto, sid, 'subagents'), { recursive: true })
    const transcricao = join(pastaProjeto, `${sid}.jsonl`)
    writeFileSync(transcricao, '')
    for (const [nome, conteudo] of Object.entries(arquivos)) {
      const arquivo = join(pastaProjeto, sid, 'subagents', nome)
      mkdirSync(join(arquivo, '..'), { recursive: true })
      writeFileSync(arquivo, Array.isArray(conteudo) ? conteudo.map((l) => JSON.stringify(l)).join('\n') : JSON.stringify(conteudo))
    }
    return { transcricao, subagents: join(pastaProjeto, sid, 'subagents') }
  }
  const subs = (m: { app: SessoesDoApp }, id: string) => m.app.sessoes().find((s) => s.id === id)?.subagentes ?? []

  it('SubagentStart cria o node trabalhando; o .meta.json corrige a descrição; SubagentStop termina; a sessão não muda (AT-S01, M2, M3)', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const sid = m.app.sessoes()[0].claudeSessionId as string
    const { transcricao, subagents } = transcricaoEm(m.projeto.caminho, sid)
    await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source: 'startup', session_id: sid, transcript_path: transcricao })
    expect(subs(m, sessao)).toEqual([])

    await gancho(m.app, sessao, { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Agent', tool_use_id: 'toolu_1', tool_input: { description: 'pareada', subagent_type: 'Explore' } })
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStart', session_id: sid, agent_id: 'adf9a924a603a7d5a', agent_type: 'Explore' })
    expect(subs(m, sessao)).toEqual([expect.objectContaining({ id: 'adf9a924a603a7d5a', tipo: 'Explore', descricao: 'pareada', estado: 'trabalhando', pai: null, fim: null })])
    // A sessão termina o turno com o subagente ainda rodando (segundo plano).
    await gancho(m.app, sessao, { hook_event_name: 'Stop', session_id: sid })

    // O .meta.json aparece depois do início (passo 0) e vence o pareamento.
    writeFileSync(join(subagents, 'agent-adf9a924a603a7d5a.meta.json'), JSON.stringify({ agentType: 'Explore', description: 'listar arquivos fg', toolUseId: 'toolu_1', spawnDepth: 1 }))
    expect(await esperar(() => subs(m, sessao)[0]?.descricao === 'listar arquivos fg')).toBe(true)

    await gancho(m.app, sessao, { hook_event_name: 'SubagentStop', session_id: sid, agent_id: 'adf9a924a603a7d5a', agent_type: 'Explore' })
    expect(subs(m, sessao)[0]).toMatchObject({ estado: 'terminou' })
    expect(m.app.sessoes()[0].estado).toBe('done')
  })

  it('segundo plano sem SubagentStart: o resultado "async_launched" do Agent cria o subagente e o .meta.json completa (lista de Conversas)', async () => {
    const m = await comWorker()
    const sid = m.app.sessoes().find((s) => s.id === m.w)?.claudeSessionId as string
    const { transcricao, subagents } = transcricaoEm(m.projeto.caminho, sid)
    await gancho(m.app, m.w, { hook_event_name: 'SessionStart', source: 'startup', session_id: sid, transcript_path: transcricao })
    // Como no worker do print (Claude Code 2.1.332): sem run_in_background, o resultado diz que foi para o segundo plano.
    await gancho(m.app, m.w, { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Agent', tool_use_id: 'toolu_1', tool_input: { description: 'Anthropic oficial (web)', subagent_type: 'general-purpose' } })
    const resultado = { status: 'async_launched', isAsync: true, agentId: 'a52a1c196f33982a0', description: 'Anthropic oficial (web)' }
    await gancho(m.app, m.w, { hook_event_name: 'PostToolUse', session_id: sid, tool_name: 'Agent', tool_use_id: 'toolu_1', tool_input: { description: 'Anthropic oficial (web)', subagent_type: 'general-purpose' }, tool_response: resultado })
    await gancho(m.app, m.w, { hook_event_name: 'Stop', session_id: sid })
    expect(subs(m, m.w)).toEqual([expect.objectContaining({ id: 'a52a1c196f33982a0', tipo: 'general-purpose', descricao: 'Anthropic oficial (web)', estado: 'trabalhando' })])
    writeFileSync(join(subagents, 'agent-a52a1c196f33982a0.meta.json'), JSON.stringify({ agentType: 'general-purpose', description: 'Anthropic oficial', requestShape: 'background' }))
    expect(await esperar(() => subs(m, m.w)[0]?.descricao === 'Anthropic oficial')).toBe(true)
    // O SubagentStart atrasado só confirma: não duplica.
    await gancho(m.app, m.w, { hook_event_name: 'SubagentStart', session_id: sid, agent_id: 'a52a1c196f33982a0', agent_type: 'general-purpose' })
    expect(subs(m, m.w)).toHaveLength(1)
  })

  it('subagente em segundo plano depois do Stop: ferramentas dele não reacendem a sessão e o aviso fixo sai (AT-S07, M7)', async () => {
    const m = await comWorker()
    await gancho(m.app, m.orq, { hook_event_name: 'SubagentStart', agent_id: 'ab1493597ef389664', agent_type: 'general-purpose' })
    // O worker para: o aviso entra na fila do orquestrador.
    await gancho(m.app, m.w, { hook_event_name: 'Stop', last_assistant_message: 'feito' })
    // O subagente do orquestrador segue rodando Bash e Read.
    await gancho(m.app, m.orq, { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_id: 'ab1493597ef389664', agent_type: 'general-purpose' })
    await gancho(m.app, m.orq, { hook_event_name: 'PostToolUse', tool_name: 'Bash', agent_id: 'ab1493597ef389664', agent_type: 'general-purpose' })
    await gancho(m.app, m.orq, { hook_event_name: 'PostToolUseFailure', tool_name: 'Read', agent_id: 'ab1493597ef389664', agent_type: 'general-purpose' })
    expect(m.app.sessoes().find((s) => s.id === m.orq)?.estado).toBe('done')
    expect(subs(m, m.orq)[0]).toMatchObject({ estado: 'trabalhando' })
    await m.entregar()
    expect(m.processos[0].escritas[0]).toBe(m.aviso)
  })

  it('PermissionRequest de subagente põe o worker em "esperando você"; o subagente continua trabalhando (AT-S08)', async () => {
    const m = await comWorker()
    await gancho(m.app, m.w, { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' })
    await gancho(m.app, m.w, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', agent_id: 'a1', agent_type: 'Explore' })
    expect(m.app.sessoes().find((s) => s.id === m.w)?.estado).toBe('waiting')
    expect(subs(m, m.w)[0]).toMatchObject({ estado: 'trabalhando', tipo: 'Explore' })
  })

  it('pedido de subagente respondido depois do Stop: a próxima ferramenta dele devolve "parado", sem segundo aviso de parada (AT-S08, Decisão 44)', async () => {
    const m = await comWorker()
    await gancho(m.app, m.w, { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'general-purpose' })
    // O worker termina o turno com o subagente em segundo plano: o aviso de parada entra na fila do orquestrador.
    await gancho(m.app, m.w, { hook_event_name: 'Stop', last_assistant_message: 'feito' })
    await gancho(m.app, m.w, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', agent_id: 'a1', agent_type: 'general-purpose' })
    await gancho(m.app, m.w, { hook_event_name: 'Notification', notification_type: 'permission_prompt' })
    expect(m.app.sessoes().find((s) => s.id === m.w)?.estado).toBe('waiting')
    // O Marcus aprova: o Bash do subagente roda.
    await gancho(m.app, m.w, { hook_event_name: 'PostToolUse', tool_name: 'Bash', agent_id: 'a1', agent_type: 'general-purpose' })
    expect(m.app.sessoes().find((s) => s.id === m.w)?.estado).toBe('done')
    expect(subs(m, m.w)[0]).toMatchObject({ estado: 'trabalhando' })
    await m.entregar()
    expect(m.processos[0].escritas.filter((x) => x === m.aviso)).toHaveLength(1)
  })

  it('a sessão sai com subagente trabalhando: fica interrompido; retomar mantém a lista e soma os novos (AT-S05, M6)', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'general-purpose' })
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStart', agent_id: 'a2', agent_type: 'general-purpose' })
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStop', agent_id: 'a2', agent_type: 'general-purpose' })
    m.processos[0].sair(0)
    expect(subs(m, sessao).map((x) => [x.id, x.estado])).toEqual([
      ['a1', 'interrompido'],
      ['a2', 'terminou']
    ])
    m.app.retomar(sessao)
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStart', agent_id: 'a3', agent_type: 'Explore' })
    expect(subs(m, sessao).map((x) => [x.id, x.estado])).toEqual([
      ['a1', 'interrompido'],
      ['a2', 'terminou'],
      ['a3', 'trabalhando']
    ])
  })

  it('app reaberto: sessão encerrada mostra os subagentes da transcrição, terminados e interrompidos (AT-S04, AT-S05)', async () => {
    const encerrada = (caminho: string) => ({
      id: 'T-0000abcd',
      agente: 'claude',
      papel: 'orquestrador',
      projetoId: 'r1',
      projeto: 'projeto',
      pasta: caminho,
      claudeSessionId: SID,
      sessoesAnteriores: [],
      transcricao: transcricaoEm(caminho, SID, { ...amostras.rodada1.subagents, ...amostras.rodada2.subagents }).transcricao,
      titulo: 'orquestrador',
      task: null,
      conversa: 'C-abc123',
      orquestrador: null,
      worktree: null,
      estado: 'done',
      ultimaMensagem: '',
      criadaEm: '2026-11-24T10:00:00.000Z',
      atualizadaEm: '2026-11-24T10:05:00.000Z',
      encerradaEm: '2026-11-24T10:05:00.000Z',
      codigoSaida: 0
    })
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (caminho) => [encerrada(caminho)] })
    const lista = subs(m, 'T-0000abcd')
    expect(lista).toHaveLength(8)
    expect(lista.filter((x) => x.estado === 'trabalhando')).toEqual([])
    expect(lista.find((x) => x.descricao === 'texto grande')?.estado).toBe('interrompido')
    expect(lista.filter((x) => x.workflow?.id === 'wf_5ddbc129-ab8').map((x) => x.estado)).toEqual(['terminou', 'terminou'])
    expect(lista.find((x) => x.descricao === 'neto fg')?.pai).toBe('a3f440b19301453fd')
    // Lida uma vez só: o mesmo objeto nos retratos seguintes.
    expect(subs(m, 'T-0000abcd')).toBe(lista)

    // Retomar: a lista parte da transcrição (SessionStart de retomada) e os ganchos novos somam a ela.
    m.app.retomar('T-0000abcd')
    expect(subs(m, 'T-0000abcd')).toEqual([])
    await gancho(m.app, 'T-0000abcd', { hook_event_name: 'SessionStart', source: 'resume', session_id: SID })
    expect(subs(m, 'T-0000abcd')).toHaveLength(8)
    await gancho(m.app, 'T-0000abcd', { hook_event_name: 'SubagentStart', session_id: SID, agent_id: 'b1', agent_type: 'Explore' })
    expect(subs(m, 'T-0000abcd')).toHaveLength(9)
  })

  it('reserva do fim: sem SubagentStop, o "finished" do .meta.json termina o subagente depois de 10 s (M11, AT-S11)', async () => {
    let tempo = 1_000_000
    const m = await montar(undefined, () => tempo)
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const sid = m.app.sessoes()[0].claudeSessionId as string
    const { transcricao, subagents } = transcricaoEm(m.projeto.caminho, sid)
    await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source: 'startup', session_id: sid, transcript_path: transcricao })
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStart', session_id: sid, agent_id: 'a195356734c56276b', agent_type: 'general-purpose' })
    writeFileSync(join(subagents, 'agent-a195356734c56276b.meta.json'), JSON.stringify({ agentType: 'general-purpose', description: 'texto grande' }))
    tempo += 11_000
    expect(m.app.atualizarSubagentes()).toBe(false)
    writeFileSync(join(subagents, 'agent-a195356734c56276b.meta.json'), JSON.stringify({ agentType: 'general-purpose', description: 'texto grande', finished: true }))
    // No máximo a cada 5 s por terminal.
    expect(m.app.atualizarSubagentes()).toBe(false)
    tempo += 5_000
    expect(m.app.atualizarSubagentes()).toBe(true)
    expect(subs(m, sessao)[0]).toMatchObject({ estado: 'terminou', fim: tempo })
    expect(m.app.atualizarSubagentes()).toBe(false)
  })

  it('agentes internos (agent_type vazio) e SubagentStop sem início não criam nada (AT-S10, M8)', async () => {
    const m = await montar()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStart', agent_id: 'interno', agent_type: '' })
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStop', agent_id: 'interno', agent_type: '' })
    await gancho(m.app, sessao, { hook_event_name: 'SubagentStop', agent_id: 'fantasma', agent_type: 'Explore' })
    expect(subs(m, sessao)).toEqual([])
  })
})

describe('modos de gasto do orquestrador (U1 de MODOS_DE_GASTO)', () => {
  const pastaDasConversas = (caminho: string) => join(caminho, '.claude', 'orq', 'conversas')
  const lerJsonDaConversa = (caminho: string, conversa: string) => JSON.parse(readFileSync(join(pastaDasConversas(caminho), `${conversa}.json`), 'utf8'))
  const doCatalogo = (caminho: string, id: string) => JSON.parse(readFileSync(join(caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes.find((s: { id: string }) => s.id === id)
  const ultimaLinha = (m: { processos: Falso[] }) => m.processos[m.processos.length - 1].args
  const fim = (args: string[]) => args.slice(args.indexOf('--model'), args.indexOf('--model') + 4)

  it('abre em Econômico: grava gasto e gastoAvisado, abre com --model/--effort depois dos extras e antes do pedido, frase na linha, catálogo com os três (AT-G03)', async () => {
    const m = await montar(undefined, undefined, undefined, { extras: ['--verbose'] })
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'Importar as notas', [], 'economico')
    expect(lerJsonDaConversa(m.projeto.caminho, conversa)).toMatchObject({ gasto: 'economico', gastoAvisado: 'economico', origem: 'app', terminalApp: sessao })
    const args = m.processos[0].args
    expect(args.slice(-5, -1)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'low'])
    expect(args.indexOf('--verbose')).toBeLessThan(args.indexOf('--model'))
    expect(args[args.length - 1]).toMatch(/Modo de gasto: Econômico \(gasto=economico\)\. Leia o pedido do Marcus/)
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ papel: 'orquestrador', gasto: 'economico', modelo: 'claude-opus-5-6', effort: 'low' })
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: 'economico', modelo: 'claude-opus-5-6', effort: 'low' })
  })

  it('Padrão, Máximo e All In: modelo, effort e frase de cada um (AT-G05)', async () => {
    const m = await montar()
    const padrao = await m.app.novaConversa(m.projeto, 'a', [], 'padrao')
    expect(fim(m.processos[0].args)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'medium'])
    expect(m.processos[0].args.at(-1)).toContain('Modo de gasto: Padrão (gasto=padrao).')
    expect(lerJsonDaConversa(m.projeto.caminho, padrao.conversa).gasto).toBe('padrao')
    const maximo = await m.app.novaConversa(m.projeto, 'b', [], 'maximo')
    expect(fim(m.processos[1].args)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'high'])
    expect(m.processos[1].args.at(-1)).toContain('Modo de gasto: Máximo (gasto=maximo).')
    expect(lerJsonDaConversa(m.projeto.caminho, maximo.conversa).gasto).toBe('maximo')
    expect(doCatalogo(m.projeto.caminho, maximo.sessao)).toMatchObject({ gasto: 'maximo', modelo: 'claude-opus-5-6', effort: 'high' })
    const allIn = await m.app.novaConversa(m.projeto, 'c', [], 'all-in')
    expect(fim(m.processos[2].args)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'xhigh'])
    expect(m.processos[2].args.at(-1)).toContain('Modo de gasto: All In (gasto=all-in).')
    expect(lerJsonDaConversa(m.projeto.caminho, allIn.conversa)).toMatchObject({ gasto: 'all-in', gastoAvisado: 'all-in' })
    expect(doCatalogo(m.projeto.caminho, allIn.sessao)).toMatchObject({ papel: 'orquestrador', gasto: 'all-in', modelo: 'claude-opus-5-6', effort: 'xhigh' })
    expect(m.app.sessoes().find((s) => s.id === allIn.sessao)?.abertura).toEqual({ gasto: 'all-in', modelo: 'claude-opus-5-6', effort: 'xhigh' })
  })

  it('Ultra Econômico: o orquestrador abre fora do Opus, no Sonnet 5.6 medium (AT-G05)', async () => {
    const m = await montar(undefined, undefined, undefined, { extras: ['--verbose'] })
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'ultra-economico')
    const args = m.processos[0].args
    expect(args.slice(-5, -1)).toEqual(['--model', 'claude-sonnet-5-6', '--effort', 'medium'])
    expect(args.indexOf('--verbose')).toBeLessThan(args.indexOf('--model'))
    expect(args.at(-1)).toContain('Modo de gasto: Ultra Econômico (gasto=ultra-economico). Leia o pedido do Marcus')
    expect(lerJsonDaConversa(m.projeto.caminho, conversa)).toMatchObject({ gasto: 'ultra-economico', gastoAvisado: 'ultra-economico' })
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ papel: 'orquestrador', gasto: 'ultra-economico', modelo: 'claude-sonnet-5-6', effort: 'medium' })
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: 'ultra-economico', modelo: 'claude-sonnet-5-6', effort: 'medium' })
    // Retomar repassa o modelo do modo, não só o effort.
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.app.encerrarTodos()
    m.app.retomar(sessao)
    expect(ultimaLinha(m).slice(0, 2)).toEqual(['--resume', claude])
    expect(ultimaLinha(m).slice(-4)).toEqual(['--model', 'claude-sonnet-5-6', '--effort', 'medium'])
  })

  it('valor fora da lista: recusado antes de gravar qualquer coisa (AT-G06)', async () => {
    const m = await montar()
    const imagem = join(m.projeto.caminho, 'print.png')
    writeFileSync(imagem, Buffer.from([1]))
    for (const gasto of ['economico ', 'ECONOMICO', 'ultra', 'modo', '', 42]) {
      await expect(m.app.novaConversa(m.projeto, 'x', [imagem], gasto)).rejects.toThrow('o modo de gasto aceita ultra-economico, economico, padrao, maximo, all-in')
    }
    expect(existsSync(join(m.projeto.caminho, '.claude'))).toBe(false)
    expect(existsSync(join(m.projeto.caminho, 'dados', 'sessoes.json'))).toBe(false)
    expect(m.app.sessoes()).toHaveLength(0)
    expect(m.processos).toHaveLength(0)
  })

  it('Modo OpenCode: grava opencode true ao lado do gasto e diz na linha de abertura; o orquestrador continua no Claude, no perfil do gasto', async () => {
    const m = await montar()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'Importar as notas', [], 'economico', true)
    expect(lerJsonDaConversa(m.projeto.caminho, conversa)).toMatchObject({ gasto: 'economico', gastoAvisado: 'economico', opencode: true, agente: 'claude' })
    expect(fim(m.processos[0].args)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'low'])
    expect(m.processos[0].args.at(-1)).toContain('Modo de gasto: Econômico (gasto=economico). Modo OpenCode: ligado (opencode=true). Leia o pedido do Marcus')
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ agente: 'claude', papel: 'orquestrador' })
    // Desligado (ou chamada antiga): nem o campo, nem a frase.
    const sem = await m.app.novaConversa(m.projeto, 'x', [], 'economico', false)
    expect(lerJsonDaConversa(m.projeto.caminho, sem.conversa)).not.toHaveProperty('opencode')
    expect(m.processos[1].args.at(-1)).not.toContain('Modo OpenCode')
    await expect(m.app.novaConversa(m.projeto, 'x', [], 'economico', 'true' as unknown as boolean)).rejects.toThrow('o Modo OpenCode aceita true ou false')
  })

  it('orquestrador no OpenCode (ensaio): abre sem claudeSessionId, em projeto com .env, digita a abertura e os avisos com o campo vazio, e retoma pela mesma sessão', async () => {
    const telas = JSON.parse(readFileSync(join(__dirname, '__fixtures__', 'opencode-telas.json'), 'utf8')) as Record<'parado' | 'trabalhando' | 'permissao', string[]>
    const desenhar = (linhas: string[]) => `\x1b[2J\x1b[H${linhas.join('\r\n')}`
    const inicial = telas.parado.map((l) => l.replace('GLM-5.3-Flash OpenCode Go', 'Hy4 OpenCode Go'))
    const naSessao = telas.trabalhando.map((l) => (/esc interrupt/.test(l) ? '  …/worktrees/T-0000000a   shift+tab agents  ctrl+p commands' : l.replace('GLM-5.3-Flash', 'Hy4')))
    let tempo = 1_000_000
    const voltas: (() => void)[] = []
    const pausa = (ms: number) => (ms === 500 ? new Promise<void>((r) => voltas.push(r)) : Promise.resolve())
    const ate = async (condicao: () => boolean) => {
      for (let i = 0; i < 200 && !condicao(); i += 1) await new Promise((r) => setTimeout(r, 10))
      expect(condicao()).toBe(true)
    }
    const soltar = async (n: number) => {
      for (let i = 0; i < n; i += 1) {
        await ate(() => voltas.length > 0)
        voltas.shift()!()
        await new Promise((r) => setTimeout(r, 20))
      }
    }
    const exportados: string[] = []
    const exportarDoOpencode = async (sessao: string) => {
      exportados.push(sessao)
      return { messages: [{ type: 'user', content: [] }, { type: 'assistant', content: [{ type: 'text', text: 'Entendi o pedido; proposta no quadro.' }] }, { type: 'idle' }] }
    }
    const semHy4 = { agente: 'opencode' as const, fonte: 'lido' as const, modelos: [{ id: 'opencode-go/qwen4-max', rotulo: 'Qwen4 Max', efforts: [] }] }
    let catalogoDoOpencode = semHy4
    const m = await montar(undefined, () => tempo, undefined, {
      deps: { pausa, exportarDoOpencode, skillDoOrquestrador: 'C:\\skills\\orq', catalogoDeModelos: async () => catalogoDoOpencode }
    })
    // O hy4 fora do catálogo do `opencode models`: a reserva.
    expect(await m.app.modeloDoOrquestradorNoOpencode()).toBe('opencode-go/qwen4-max')
    catalogoDoOpencode = { ...semHy4, modelos: [] }
    await expect(m.app.modeloDoOrquestradorNoOpencode()).rejects.toThrow('o opencode instalado não oferece opencode-go/hy4 nem opencode-go/qwen4-max')
    // Modelo fora da linha do orquestrador: recusado antes de gravar qualquer coisa.
    await expect(m.app.novaConversa(m.projeto, 'x', [], 'padrao', false, { modelo: 'opencode-go/glm-5.3' })).rejects.toThrow('o orquestrador no OpenCode abre só com opencode-go/hy4 ou opencode-go/qwen4-max')
    expect(existsSync(join(m.projeto.caminho, '.claude'))).toBe(false)

    // Projeto com .env (Hub e Flow): o orquestrador abre mesmo assim (decisão do Marcus); a config nega ler o .env.
    writeFileSync(join(m.projeto.caminho, '.env'), 'SEGREDO=1')
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'Importar as notas', [], 'economico', true, { modelo: 'opencode-go/hy4' })
    const doArquivo = lerJsonDaConversa(m.projeto.caminho, conversa)
    expect(doArquivo).toMatchObject({ agente: 'opencode', origem: 'app', claudeSessionId: null, terminalApp: sessao, orquestradorOpencode: true, opencode: true, gasto: 'economico', gastoAvisado: 'economico' })
    expect(doArquivo.sessaoDoAgente).toMatch(/^ses_[0-9A-Za-z]{26}$/)
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ agente: 'opencode', papel: 'orquestrador', claudeSessionId: null, sessaoDoAgente: doArquivo.sessaoDoAgente, modelo: 'opencode-go/hy4', effort: null, conversa })
    const p = m.processos[0]
    expect(p.args.slice(-3)).toEqual(['--standalone', '--session', doArquivo.sessaoDoAgente])
    expect(p.args.join(' ')).not.toMatch(/--auto|--prompt|skill orq/)
    const config = JSON.parse(p.env.OPENCODE_CONFIG_CONTENT)
    expect(config).toMatchObject({ model: 'opencode-go/hy4', skills: ['C:/skills/orq'] })
    expect(config.permissions).toContainEqual({ action: 'read', resource: '.env', effect: 'deny' })
    expect(config.permissions).toContainEqual({ action: 'skill', resource: 'orq', effect: 'allow' })
    expect(p.env).toMatchObject({ OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1', ORQ_APP_TERMINAL: sessao, ORQ_APP_PAPEL: 'orquestrador' })
    expect(m.app.sessoes()[0]).toMatchObject({ agente: 'opencode', papelNoApp: 'orquestrador', claudeSessionId: null, conversa })

    // Aberto há mais que a espera sem ganchos, mas a abertura ainda não foi digitada: nenhum aviso passa na frente.
    tempo += 10_000
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow('o pedido de abertura do OpenCode ainda não foi digitado')
    // A abertura sai quando a tela mostra o modelo pedido, como no worker.
    p.produzir(desenhar(inicial))
    await soltar(1)
    await ate(() => p.escritas.length === 2)
    expect(p.escritas[0]).toBe(
      `Use a skill orq. Conversa ${conversa}. Projeto em ${m.projeto.caminho.replace(/\\/g, '/')}. Modo de gasto: Econômico (gasto=economico). Modo OpenCode: ligado (opencode=true). Você roda no OpenCode: siga também a seção No OpenCode da skill. Leia o pedido do Marcus em .claude/orq/conversas/${conversa}.md e siga a skill.`
    )
    expect(p.escritas[1]).toBe('\r')

    // Estado pela tela: trabalhando não recebe aviso; parado só depois de a última mensagem sair do export.
    const estado = () => m.app.sessoes().find((s) => s.id === sessao)?.estado
    tempo += 25_000
    p.produzir(desenhar(telas.trabalhando))
    await m.app.atualizarAproximados()
    expect(estado()).toBe('working')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow('o orquestrador não está parado')
    p.produzir(desenhar(naSessao.map((l, i) => (i === 34 ? '  ┃  me explica o plano' : l))))
    tempo += 5_000
    await m.app.atualizarAproximados()
    await ate(() => m.app.sessoes().find((s) => s.id === sessao)?.ultimaMensagem === 'Entendi o pedido; proposta no quadro.')
    await m.app.atualizarAproximados()
    expect(estado()).toBe('done')
    expect(exportados).toEqual([doArquivo.sessaoDoAgente])
    // Rascunho do Marcus no campo: o aviso espera (o app não limpa o campo do OpenCode).
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow('há texto no campo do OpenCode (rascunho)')
    expect(p.escritas).toHaveLength(2)
    // Campo vazio no meio da sessão: o aviso é digitado, com o Enter separado, sem o Ctrl+E/Ctrl+U do Claude Code.
    p.produzir(desenhar(naSessao))
    const aviso = 'Worker T-0000000b da task importar parou. Rode "orq.mjs worker ler --id T-0000000b" e continue.'
    await m.app.digitarAviso(sessao, aviso)
    expect(p.escritas.slice(2)).toEqual([aviso, '\r'])

    // Retomar: o mesmo terminal, a mesma sessão do OpenCode e a mesma config, sem pedido.
    p.sair(0)
    expect(m.app.retomarOrquestradorNoOpencode(m.projeto, conversa, sessao)).toBe(sessao)
    const retomado = m.processos[m.processos.length - 1]
    expect(retomado).not.toBe(p)
    expect(retomado.args.slice(-3)).toEqual(['--standalone', '--session', doArquivo.sessaoDoAgente])
    expect(JSON.parse(retomado.env.OPENCODE_CONFIG_CONTENT)).toMatchObject({ model: 'opencode-go/hy4', skills: ['C:/skills/orq'] })
    expect(voltas).toEqual([])
    // Terminal que não é o orquestrador do OpenCode desta conversa: recusa.
    expect(() => m.app.retomarOrquestradorNoOpencode(m.projeto, 'C-ffffff', sessao)).toThrow('o terminal do orquestrador no OpenCode desta conversa não está mais no app')
  })

  it('chamada sem gasto (antiga): abre em Padrão (AT-G07)', async () => {
    const m = await montar()
    const { conversa } = await m.app.novaConversa(m.projeto, 'x')
    expect(lerJsonDaConversa(m.projeto.caminho, conversa)).toMatchObject({ gasto: 'padrao', gastoAvisado: 'padrao' })
    expect(fim(m.processos[0].args)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'medium'])
  })

  it('o --effort do modo vem depois do --effort da preferência (AT-G08)', async () => {
    const m = await montar(undefined, undefined, undefined, { extras: ['--effort', 'max'] })
    await m.app.novaConversa(m.projeto, 'x', [], 'economico')
    const args = m.processos[0].args
    expect(args.lastIndexOf('--effort')).toBeGreaterThan(args.indexOf('--effort'))
    expect(args[args.indexOf('--effort') + 1]).toBe('max')
    expect(args[args.lastIndexOf('--effort') + 1]).toBe('low')
  })

  it('Retomar lê o modo atual da conversa e atualiza o catálogo; aviso ainda pendente não muda a linha (AT-G09, AT-G20)', async () => {
    const m = await montar()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'economico')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.app.encerrarTodos()
    m.app.retomar(sessao)
    let args = ultimaLinha(m)
    expect(args.slice(0, 2)).toEqual(['--resume', claude])
    expect(args.slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'low'])
    // O modo mudou no arquivo (como a troca da U4 grava): a retomada segue o arquivo, não o catálogo.
    registrarConversa(m.projeto.caminho, conversa, { gasto: 'ultra-economico', gastoAvisado: 'economico' })
    m.processos[m.processos.length - 1].sair(0)
    m.app.retomar(sessao)
    args = ultimaLinha(m)
    expect(args.slice(-4)).toEqual(['--model', 'claude-sonnet-5-6', '--effort', 'medium'])
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'ultra-economico', modelo: 'claude-sonnet-5-6', effort: 'medium' })
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: 'ultra-economico', modelo: 'claude-sonnet-5-6', effort: 'medium' })
  })

  it('arquivo da conversa sumiu: vale o modo do catálogo; arquivo sem modo vale mais que o catálogo (Decisão 75)', async () => {
    const m = await montar()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'economico')
    m.app.encerrarTodos()
    const arquivo = join(pastaDasConversas(m.projeto.caminho), `${conversa}.json`)
    const gravado = JSON.parse(readFileSync(arquivo, 'utf8'))
    rmSync(arquivo)
    m.app.retomar(sessao)
    expect(ultimaLinha(m).slice(-2)).toEqual(['--effort', 'low'])
    m.processos[m.processos.length - 1].sair(0)
    delete gravado.gasto
    delete gravado.gastoAvisado
    writeFileSync(arquivo, JSON.stringify(gravado))
    m.app.retomar(sessao)
    expect(ultimaLinha(m)).not.toContain('--model')
    expect(ultimaLinha(m)).not.toContain('--effort')
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: null, modelo: null, effort: null })
  })

  it('a retomada que não abre o processo deixa no catálogo o perfil com que ele abriu da última vez (M7)', async () => {
    let falhar = false
    const m = await montar(undefined, undefined, undefined, { falharAbertura: () => falhar })
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'economico')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.app.encerrarTodos()
    registrarConversa(m.projeto.caminho, conversa, { gasto: 'maximo', gastoAvisado: 'economico' })
    falhar = true
    const antes = { gasto: 'economico', modelo: 'claude-opus-5-6', effort: 'low' }
    expect(() => m.app.retomar(sessao)).toThrow('o processo não abriu')
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject(antes)
    expect(m.app.sessoes()[0].abertura).toEqual(antes)
    expect(() => m.app.retomarConversa(m.projeto, conversa, claude)).toThrow('o processo não abriu')
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject(antes)
    // Abrindo de novo, o catálogo passa ao modo do arquivo.
    falhar = false
    m.app.retomar(sessao)
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'maximo', modelo: 'claude-opus-5-6', effort: 'high' })
  })

  it('Retomar o orquestrador da task, pelo terminal antigo e por um novo: modo All In do arquivo (AT-G10)', async () => {
    const m = await montar()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'all-in')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.app.encerrarTodos()
    expect(m.app.retomarConversa(m.projeto, conversa, claude)).toBe(sessao)
    expect(ultimaLinha(m).slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'xhigh'])
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'all-in', effort: 'xhigh' })
    // Sem registro no catálogo (apagado): terminal novo, o mesmo modo.
    const outra = 'C-a11a11'
    const outroClaude = '22222222-3333-4444-8555-666666666666'
    registrarConversa(m.projeto.caminho, outra, { agente: 'claude', origem: 'app', claudeSessionId: outroClaude, gasto: 'all-in', gastoAvisado: 'all-in' })
    const novo = m.app.retomarConversa(m.projeto, outra, outroClaude)
    expect(novo).not.toBe(sessao)
    expect(ultimaLinha(m).slice(0, 2)).toEqual(['--resume', outroClaude])
    expect(ultimaLinha(m).slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'xhigh'])
    expect(doCatalogo(m.projeto.caminho, novo)).toMatchObject({ papel: 'orquestrador', gasto: 'all-in', modelo: 'claude-opus-5-6', effort: 'xhigh' })
  })

  it('Trazer para o app: conversa com modo retoma no perfil; sem modo, como hoje (AT-G11, M12)', async () => {
    const m = await montar()
    registrarConversa(m.projeto.caminho, 'C-b0b0b0', { agente: 'claude', origem: 'app', sessionId: null, gasto: 'padrao' })
    registrarConversa(m.projeto.caminho, 'C-c0c0c0', { agente: 'claude', origem: 'app', sessionId: null })
    const comModo = m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: '33333333-0000-4000-8000-000000000001', titulo: 'C-b0b0b0', papel: 'orquestrador', conversa: 'C-b0b0b0' })
    expect(m.processos[0].args.slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'medium'])
    expect(doCatalogo(m.projeto.caminho, comModo)).toMatchObject({ gasto: 'padrao', modelo: 'claude-opus-5-6', effort: 'medium' })
    const semModo = m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: '33333333-0000-4000-8000-000000000002', titulo: 'C-c0c0c0', papel: 'orquestrador', conversa: 'C-c0c0c0' })
    expect(m.processos[1].args).not.toContain('--model')
    expect(m.processos[1].args).not.toContain('--effort')
    expect(doCatalogo(m.projeto.caminho, semModo)).toMatchObject({ gasto: null, modelo: null, effort: null })
    // Conversa comum (não orquestrador) nunca ganha modo.
    const comum = m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: '33333333-0000-4000-8000-000000000003', titulo: 'x', papel: 'conversa', conversa: null })
    expect(m.processos[2].args).not.toContain('--effort')
    expect(m.app.sessoes().find((s) => s.id === comum)?.abertura).toBeNull()
  })

  it('orquestrador gravado antes da feature e conversa sem modo (ou com valor mexido à mão): retoma sem flags (AT-G14)', async () => {
    const antigo = (pasta: string) => ({
      id: 'T-00000001',
      agente: 'claude',
      papel: 'orquestrador',
      projetoId: 'r1',
      projeto: 'projeto',
      pasta,
      claudeSessionId: '44444444-2222-4333-8444-555555555555',
      sessoesAnteriores: [],
      transcricao: null,
      titulo: 'Conversa antiga',
      task: null,
      conversa: 'C-0dd0dd',
      orquestrador: null,
      worktree: null,
      estado: 'done',
      ultimaMensagem: '',
      criadaEm: '2026-11-01T10:00:00.000Z',
      atualizadaEm: '2026-11-01T10:05:00.000Z',
      encerradaEm: '2026-11-01T10:05:00.000Z',
      codigoSaida: 0
    })
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (caminho) => [antigo(caminho)] })
    registrarConversa(m.projeto.caminho, 'C-0dd0dd', { agente: 'claude', origem: 'app', claudeSessionId: '44444444-2222-4333-8444-555555555555', terminalApp: 'T-00000001' })
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: null, modelo: null, effort: null })
    m.app.retomar('T-00000001')
    expect(m.processos[0].args).not.toContain('--model')
    expect(m.processos[0].args).not.toContain('--effort')
    m.processos[0].sair(0)
    registrarConversa(m.projeto.caminho, 'C-0dd0dd', { gasto: 'turbo' })
    m.app.retomar('T-00000001')
    expect(m.processos[1].args).not.toContain('--effort')
  })

  it('o app não põe variáveis CLAUDE_CODE_ no terminal do orquestrador (AT-G16)', async () => {
    const m = await montar()
    await m.app.novaConversa(m.projeto, 'x', [], 'economico')
    expect(Object.keys(m.processos[0].env).filter((k) => k.startsWith('CLAUDE_CODE_'))).toEqual([])
  })
})

describe('troca do modo de gasto com o orquestrador vivo (U4 de MODOS_DE_GASTO)', () => {
  const pastaDasConversas = (caminho: string) => join(caminho, '.claude', 'orq', 'conversas')
  const doCatalogo = (caminho: string, id: string) => JSON.parse(readFileSync(join(caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes.find((s: { id: string }) => s.id === id)

  /** A troca pelo mesmo `digitarAviso` que o motor usa, com o orquestrador desta conversa ligado pelo id. */
  function avisosPara(m: Awaited<ReturnType<typeof montar>>, sessao: string) {
    return criarAvisosDeGasto({
      projeto: (id) => (id === 'r1' ? m.projeto : undefined),
      orquestradorDaConversa: () => m.app.sessoes().find((s) => s.id === sessao && !s.encerrada) ?? null,
      avisar: (s, texto) => m.app.digitarAviso(s.id, texto)
    })
  }

  it('o único texto digitado é a linha fixa; nenhum processo reabre e o orquestrador segue em medium (AT-G22, M19)', async () => {
    const m = await montar()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'padrao')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    const entrega = await avisosPara(m, sessao).trocar('r1', conversa, 'economico')
    expect(entrega.aviso).toBe('entregue')
    expect(m.processos[0].escritas).toEqual([avisoDeGasto(conversa, 'economico'), '\r'])
    expect(m.processos[0].escritas.some((t) => t.startsWith('/'))).toBe(false)
    expect(m.processos).toHaveLength(1)
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'padrao', modelo: 'claude-opus-5-6', effort: 'medium' })
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: 'padrao', modelo: 'claude-opus-5-6', effort: 'medium' })
  })

  it('conversa sem modo ganha Padrão pelo seletor: avisa e a retomada seguinte sai com --effort medium (AT-G23)', async () => {
    const m = await montar()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'economico')
    // Conversa de antes da feature: o JSON não tem modo.
    const arquivo = join(pastaDasConversas(m.projeto.caminho), `${conversa}.json`)
    const gravado = JSON.parse(readFileSync(arquivo, 'utf8'))
    delete gravado.gasto
    delete gravado.gastoAvisado
    writeFileSync(arquivo, JSON.stringify(gravado))
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    expect((await avisosPara(m, sessao).trocar('r1', conversa, 'padrao')).aviso).toBe('entregue')
    expect(m.processos[0].escritas[0]).toBe(avisoDeGasto(conversa, 'padrao'))
    m.app.encerrarTodos()
    m.app.retomar(sessao)
    expect(m.processos[m.processos.length - 1].args.slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'medium'])
  })
})

describe('segundo plano do Claude Code e retomada depois de reiniciar (D-002 a D-005)', () => {
  const NOVO = 'cf6b36db-57de-4754-9d05-ab2fceec88d9'
  const SPARE = 'ea9f9745-0000-4000-8000-000000000000'
  const esperar = async (condicao: () => boolean, ms = 3000) => {
    const ate = Date.now() + ms
    while (!condicao() && Date.now() < ate) await new Promise((r) => setTimeout(r, 10))
    return condicao()
  }

  /** Daemon falso: jobs, a lista do `claude agents` e o `claude stop` em memória. Nenhum teste chama o claude real. */
  function daemonFalso() {
    const jobs = new Map<string, JobDoDaemon>()
    let agentes: AgenteDoDaemon[] | null = []
    const paradas: string[] = []
    let falhaDoStop: SaidaDoComando | null = null
    const daemon: Daemon = {
      lerJob: (id) => jobs.get(id) ?? null,
      agentes: async () => (agentes ? [...agentes] : null),
      parar: async (id) => {
        paradas.push(id)
        if (falhaDoStop) return falhaDoStop
        agentes = (agentes ?? []).filter((a) => a.id !== id)
        return { codigo: 0, saida: `stopped ${id}` }
      }
    }
    return {
      daemon,
      jobs,
      paradas,
      /** A sessão passa a rodar em segundo plano, como o `claude agents` a listaria. */
      emSegundoPlano: (sessionId: string, cwd: string) => (agentes = [...(agentes ?? []), { id: idCurto(sessionId), sessionId, kind: 'background', state: 'blocked', cwd }]),
      /** O job que o daemon grava no /bg: template bg, o id novo, a pasta do terminal, nascido de sessão interativa. */
      bg: (sessionId: string, cwd: string) => jobs.set(sessionId, { template: 'bg', sessionId, resumeSessionId: sessionId, cwd, interactiveLineage: true }),
      falharStop: (saida: SaidaDoComando | null) => (falhaDoStop = saida),
      semLista: () => (agentes = null),
      comLista: () => (agentes = agentes ?? [])
    }
  }

  /** Transcrição de mentira; `continuouEm` grava a marca do handoff para o segundo plano, como o Claude Code. */
  function transcricao(pasta: string, sid: string, continuouEm?: string): string {
    mkdirSync(pasta, { recursive: true })
    const linhas: unknown[] = [{ type: 'user', message: { role: 'user', content: 'oi' } }]
    if (continuouEm) linhas.push({ type: 'continued-in', timestamp: '2026-11-24T14:54:56.820Z', sessionId: sid, continuedInSessionId: continuouEm })
    linhas.push({ type: 'last-prompt', lastPrompt: 'respondi' })
    const arquivo = join(pasta, `${sid}.jsonl`)
    writeFileSync(arquivo, `${linhas.map((l) => JSON.stringify(l)).join('\n')}\n`)
    return arquivo
  }

  const conversaGravada = (m: { projeto: Projeto }, conversa: string) => lerConversa(m.projeto.caminho, conversa) as { claudeSessionId?: string }

  /** Orquestrador do app com o daemon falso, parado, com a transcrição ligada pelo SessionStart. */
  async function orquestradorComDaemon() {
    const d = daemonFalso()
    const notificacoes: { titulo: string; corpo: string; sessao: string }[] = []
    const m = await montar(undefined, undefined, undefined, { deps: { daemon: d.daemon, notificar: (a) => notificacoes.push(a) } })
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x')
    const antigo = m.app.sessoes()[0].claudeSessionId as string
    const pastaDasTranscricoes = join(m.projeto.caminho, 'transcricoes')
    await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source: 'startup', session_id: antigo, transcript_path: transcricao(pastaDasTranscricoes, antigo) })
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    /** O /bg como o Claude Code faz: a marca na transcrição antiga, o job no daemon e o SessionStart da sessão nova. */
    const irParaSegundoPlano = async (source = 'startup') => {
      transcricao(pastaDasTranscricoes, antigo, NOVO)
      d.bg(NOVO, m.projeto.caminho)
      d.emSegundoPlano(NOVO, m.projeto.caminho)
      await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source, session_id: NOVO, transcript_path: join(pastaDasTranscricoes, `${NOVO}.jsonl`) })
    }
    return { ...m, d, notificacoes, conversa, sessao, antigo, pastaDasTranscricoes, irParaSegundoPlano }
  }

  it('/bg do orquestrador: id novo no catálogo e no arquivo da conversa, aviso ao Marcus, claude stop e --resume no mesmo terminal', async () => {
    const m = await orquestradorComDaemon()
    expect(conversaGravada(m, m.conversa).claudeSessionId).toBe(m.antigo)
    await m.irParaSegundoPlano()
    // O vínculo segue o terminal: a task continua ligada a ele pelo id novo.
    expect(m.app.sessoes()[0].claudeSessionId).toBe(NOVO)
    expect(conversaGravada(m, m.conversa).claudeSessionId).toBe(NOVO)
    expect(m.notificacoes).toEqual([{ titulo: 'O orquestrador foi para o segundo plano · projeto', corpo: expect.stringContaining('trazendo de volta'), sessao: m.sessao }])
    expect(await esperar(() => m.processos.length === 2)).toBe(true)
    // O processo antigo (cliente do daemon) foi fechado, a cópia de segundo plano parada pelo id curto, e a conversa
    // voltou ao mesmo terminal com as flags de sempre.
    expect(m.d.paradas).toEqual(['cf6b36db'])
    expect(m.processos[1].args.slice(0, 4)).toEqual(['--resume', NOVO, '--settings', join(m.projeto.caminho, 'dados', 'ganchos.json')])
    expect(m.processos[1].env).toMatchObject({ ORQ_APP_TERMINAL: m.sessao })
    expect(m.app.sessoes()[0]).toMatchObject({ id: m.sessao, encerrada: false, claudeSessionId: NOVO, retomada: null })
    // O SessionStart da conversa retomada (mesmo id) não dispara nada de novo.
    await gancho(m.app, m.sessao, { hook_event_name: 'SessionStart', source: 'resume', session_id: NOVO })
    expect(m.d.paradas).toHaveLength(1)
    expect(m.processos).toHaveLength(2)
  })

  it('/bg com o claude stop falhando: não tenta em laço; o painel mostra o motivo e a saída, e o Retomar resolve depois', async () => {
    const m = await orquestradorComDaemon()
    m.d.falharStop({ codigo: 1, saida: 'Error: session cf6b36db is busy' })
    await m.irParaSegundoPlano('resume')
    expect(await esperar(() => m.app.sessoes()[0].retomada?.tipo === 'falhou')).toBe(true)
    const retomada = m.app.sessoes()[0].retomada
    expect(retomada?.texto).toContain('Não consegui trazer de volta do segundo plano: o "claude stop cf6b36db" falhou (saída 1)')
    expect(retomada?.saida).toBe('Error: session cf6b36db is busy')
    expect(m.app.sessoes()[0]).toMatchObject({ encerrada: true, claudeSessionId: NOVO })
    expect(m.processos).toHaveLength(1)
    expect(m.d.paradas).toEqual(['cf6b36db'])
    // Nenhum aviso é digitado no terminal fechado; o Retomar (um clique, uma tentativa) para a cópia e retoma.
    m.d.falharStop(null)
    await m.app.retomarConferindo(m.sessao)
    expect(m.d.paradas).toEqual(['cf6b36db', 'cf6b36db'])
    expect(m.processos[1].args.slice(0, 2)).toEqual(['--resume', NOVO])
    expect(m.app.sessoes()[0].retomada).toBeNull()
  })

  it('/clear e sessão "spare" do daemon não são /bg: o /clear desfaz o vínculo como antes; a spare e o bg de outra pasta são ignorados', async () => {
    const m = await orquestradorComDaemon()
    // Spare: o daemon pré-aquece uma sessão que herda o terminal e manda SessionStart; não tem job.
    await gancho(m.app, m.sessao, { hook_event_name: 'SessionStart', source: 'startup', session_id: SPARE })
    expect(m.app.sessoes()[0].claudeSessionId).toBe(m.antigo)
    // Job bg de outra pasta (segundo plano de outro projeto) também não é deste terminal.
    const outro = '11111111-2222-4333-8444-555555555555'
    m.d.bg(outro, 'C:\\outro-projeto')
    await gancho(m.app, m.sessao, { hook_event_name: 'SessionStart', source: 'startup', session_id: outro })
    expect(m.app.sessoes()[0].claudeSessionId).toBe(m.antigo)
    // /clear: troca na hora e o arquivo da conversa continua com o id antigo (AT-T14: a task deixa de seguir o terminal).
    const limpo = '22222222-2222-4333-8444-555555555555'
    await gancho(m.app, m.sessao, { hook_event_name: 'SessionStart', source: 'clear', session_id: limpo })
    expect(m.app.sessoes()[0]).toMatchObject({ claudeSessionId: limpo, encerrada: false })
    expect(conversaGravada(m, m.conversa).claudeSessionId).toBe(m.antigo)
    expect(m.d.paradas).toEqual([])
    expect(m.processos).toHaveLength(1)
    expect(m.notificacoes).toEqual([])
  })

  it('worker que vai para o segundo plano e o processo sai: detectado pela marca da transcrição, trazido de volta com modelo e effort, sem "worker parou"', async () => {
    const d = daemonFalso()
    const m = await comWorker(undefined, { daemon: d.daemon })
    const pasta = join(m.projeto.caminho, 'transcricoes-worker')
    const sid = m.app.sessoes().find((s) => s.id === m.w)?.claudeSessionId as string
    await gancho(m.app, m.w, { hook_event_name: 'SessionStart', source: 'startup', session_id: sid, transcript_path: transcricao(pasta, sid) })
    transcricao(pasta, sid, NOVO)
    d.bg(NOVO, m.projeto.caminho)
    d.emSegundoPlano(NOVO, m.projeto.caminho)
    // Sem SessionStart da sessão nova: o processo do terminal sai depois do /bg.
    m.processos[1].sair(0)
    expect(await esperar(() => m.processos.length === 3)).toBe(true)
    expect(d.paradas).toEqual(['cf6b36db'])
    expect(m.processos[2].args.slice(0, 2)).toEqual(['--resume', NOVO])
    expect(m.app.sessoes().find((s) => s.id === m.w)).toMatchObject({ claudeSessionId: NOVO, encerrada: false })
    expect(m.terminou()).toBe(0)
    expect(guardados(m.projeto)).toEqual([])
  })

  it('Retomar com a conversa em segundo plano: claude stop antes do --resume; sem a lista do daemon, abre direto', async () => {
    const d = daemonFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { daemon: d.daemon } })
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const sid = m.app.sessoes()[0].claudeSessionId as string
    m.processos[0].sair(0)
    d.emSegundoPlano(sid, m.projeto.caminho)
    await m.app.retomarConferindo(sessao)
    expect(d.paradas).toEqual([idCurto(sid)])
    expect(m.processos[1].args.slice(0, 2)).toEqual(['--resume', sid])
    await expect(m.app.retomarConferindo(sessao)).rejects.toThrow(/já está aberta/)
    m.processos[1].sair(0)
    d.semLista()
    await m.app.retomarConferindo(sessao)
    expect(d.paradas).toHaveLength(1)
    expect(m.processos).toHaveLength(3)
  })

  it('saída preparada e desfeita com uma sessão no meio da retomada: a marca dela volta ao que era (revisão da U3, achado 9)', async () => {
    const d = daemonFalso()
    let liberar: (lista: AgenteDoDaemon[] | null) => void = () => undefined
    d.daemon.agentes = () => new Promise((r) => (liberar = r))
    const m = await montar(undefined, undefined, undefined, { deps: { daemon: d.daemon } })
    const gravada = (id: string) => (JSON.parse(readFileSync(join(m.projeto.caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes as Record<string, unknown>[]).find((r) => r.id === id)
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    m.processos[0].sair(0)
    expect(gravada(sessao)).toMatchObject({ viviaAoSair: false })
    const retomando = m.app.retomarConferindo(sessao)
    await new Promise((r) => setTimeout(r, 0))
    m.app.prepararSaida()
    expect(gravada(sessao)).toMatchObject({ viviaAoSair: true, estadoAoSair: 'done' })
    m.app.desfazerSaida()
    expect(gravada(sessao)).toMatchObject({ viviaAoSair: false, estadoAoSair: null })
    liberar([])
    await retomando
  })

  it('retomado que sai logo com status 1: o painel diz que a conversa roda em segundo plano, com a tela, em vez de terminal mudo', async () => {
    const d = daemonFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { daemon: d.daemon } })
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    const sid = m.app.sessoes()[0].claudeSessionId as string
    m.processos[0].sair(0)
    // A lista não veio na hora de retomar (comando falhou): o --resume abre e o Claude Code recusa.
    d.semLista()
    m.app.retomar(sessao)
    d.comLista()
    d.emSegundoPlano(sid, m.projeto.caminho)
    m.processos[1].produzir('This session is running in the background. Run claude attach cf6b36db\r\n')
    m.processos[1].sair(1)
    expect(await esperar(() => Boolean(m.app.sessoes()[0].retomada))).toBe(true)
    expect(m.app.sessoes()[0].retomada).toMatchObject({ tipo: 'em-segundo-plano', texto: expect.stringContaining('roda em segundo plano'), saida: expect.stringContaining('running in the background') })
    // Retomar agora para a cópia e traz de volta.
    await m.app.retomarConferindo(sessao)
    expect(d.paradas).toEqual([idCurto(sid)])
    expect(m.app.sessoes()[0].retomada).toBeNull()
    // Saída com erro sem segundo plano: diz só que saiu.
    m.processos[2].sair(1)
    expect(await esperar(() => m.app.sessoes()[0].retomada?.tipo === 'falhou')).toBe(true)
    expect(m.app.sessoes()[0].retomada?.texto).toBe('O Claude Code saiu com status 1 logo ao retomar.')
  })

  it('"Retomar o orquestrador" segue o /bg que o arquivo da conversa não registrou (caso C-b09190) e corrige o arquivo', async () => {
    const ANTIGO = '5697a8a8-c6b8-4821-b5d9-ff76f83e1051'
    const d = daemonFalso()
    const orquestrador = (caminho: string) => ({
      id: 'T-eacb614a',
      agente: 'claude',
      papel: 'orquestrador',
      projetoId: 'r1',
      projeto: 'projeto',
      pasta: caminho,
      claudeSessionId: NOVO,
      sessoesAnteriores: [ANTIGO, SPARE],
      transcricao: transcricao(join(caminho, 'transcricoes'), NOVO),
      titulo: 'Conversa C-b09190',
      task: null,
      conversa: 'C-b09190',
      orquestrador: null,
      worktree: null,
      estado: 'done',
      ultimaMensagem: '',
      criadaEm: '2026-11-24T13:00:00.000Z',
      atualizadaEm: '2026-11-24T14:54:57.804Z',
      encerradaEm: null,
      codigoSaida: null
    })
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (caminho) => [orquestrador(caminho)], deps: { daemon: d.daemon } })
    transcricao(join(m.projeto.caminho, 'transcricoes'), ANTIGO, NOVO)
    registrarConversa(m.projeto.caminho, 'C-b09190', { claudeSessionId: ANTIGO, terminalApp: 'T-eacb614a' })
    d.emSegundoPlano(NOVO, m.projeto.caminho)
    const id = await m.app.retomarConversaConferindo(m.projeto, 'C-b09190', ANTIGO)
    expect(id).toBe('T-eacb614a')
    expect(d.paradas).toEqual(['cf6b36db'])
    expect(m.processos[0].args.slice(0, 2)).toEqual(['--resume', NOVO])
    expect(m.app.sessoes()[0]).toMatchObject({ id: 'T-eacb614a', claudeSessionId: NOVO, encerrada: false })
    expect(conversaGravada(m, 'C-b09190').claudeSessionId).toBe(NOVO)
  })

  it('ao sair, marca quem estava vivo; ao abrir, retoma orquestrador antes do worker e o worker interrompido gera aviso guardado (D-003, D-004)', async () => {
    const m = await comWorker()
    const orqSid = m.app.sessoes().find((s) => s.id === m.orq)?.claudeSessionId
    const wSid = m.app.sessoes().find((s) => s.id === m.w)?.claudeSessionId
    // O worker trabalha quando o app sai: o `saindo` não gera "worker parou".
    m.app.encerrarTodos()
    expect(m.terminou()).toBe(0)
    expect(guardados(m.projeto)).toEqual([])
    const gravadas = JSON.parse(readFileSync(join(m.projeto.caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes as { id: string }[]
    expect(gravadas.find((s) => s.id === m.orq)).toMatchObject({ viviaAoSair: true, estadoAoSair: 'done' })
    expect(gravadas.find((s) => s.id === m.w)).toMatchObject({ viviaAoSair: true, estadoAoSair: 'working' })

    // O app reabre na mesma pasta: tudo começa encerrado e volta sozinho, um por vez.
    let orqDaTask = ''
    const reaberto = await montar(undefined, undefined, () => orqDaTask, { caminho: m.projeto.caminho })
    expect(reaberto.app.sessoes().every((s) => s.encerrada)).toBe(true)
    const resumo = await reaberto.app.retomarOQueEstavaAberto()
    expect(resumo).toEqual({ retomadas: [m.orq, m.w], naoRetomadas: [] })
    expect(reaberto.processos.map((p) => [p.env.ORQ_APP_TERMINAL, p.args.slice(0, 2)])).toEqual([
      [m.orq, ['--resume', orqSid]],
      [m.w, ['--resume', wSid]]
    ])
    expect(guardados(m.projeto)).toEqual([expect.objectContaining({ tipo: 'worker-interrompido', texto: avisoDeWorkerInterrompido(m.w, 'importar') })])
    expect(avisoDeWorkerInterrompido(m.w, 'importar')).toBe(
      `Worker ${m.w} da task importar foi interrompido pelo reinício do app e retomado parado. Leia com "orq.mjs worker ler --id ${m.w}" e decida: continuar (worker enviar), trocar ou encerrar.`
    )
    // O app não digita "continue" no worker; o aviso vai ao orquestrador quando ele estiver pronto e parado.
    expect(reaberto.processos[1].escritas).toEqual([])
    orqDaTask = m.orq
    await gancho(reaberto.app, m.orq, { hook_event_name: 'SessionStart', source: 'resume', session_id: orqSid })
    reaberto.processos[0].produzir('❯ ')
    expect(await reaberto.entregar()).toBe(1)
    expect(reaberto.processos[0].escritas).toEqual([avisoDeWorkerInterrompido(m.w, 'importar'), '\r'])
    expect(guardados(m.projeto)).toEqual([])
    // As marcas saíram: outra abertura não retoma de novo.
    expect((await reaberto.app.retomarOQueEstavaAberto()).retomadas).toEqual([])
  })

  it('o app morre sem o "Sair" (kill do instalador, Gerenciador de Tarefas): ao abrir, os orquestradores vivos voltam; o encerrado com o app aberto, não (D-003)', async () => {
    const m = await montar()
    const a = (await m.app.novaConversa(m.projeto, 'a', [], 'padrao')).sessao
    const b = (await m.app.novaConversa(m.projeto, 'b', [], 'padrao')).sessao
    const c = (await m.app.novaConversa(m.projeto, 'c', [], 'padrao')).sessao
    // O Marcus encerrou o terceiro com o app aberto (/exit): não é para voltar.
    m.processos[2].sair(0)
    // Sem encerrarTodos: o processo do app some sem before-quit. O que está no disco é o que a próxima abertura vê.
    const gravadas = JSON.parse(readFileSync(join(m.projeto.caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes as { id: string }[]
    expect(gravadas.find((s) => s.id === a)).toMatchObject({ viviaAoSair: true })
    expect(gravadas.find((s) => s.id === b)).toMatchObject({ viviaAoSair: true })
    expect(gravadas.find((s) => s.id === c)).toMatchObject({ viviaAoSair: false })
    const reaberto = await montar(undefined, undefined, undefined, { caminho: m.projeto.caminho })
    const resumo = await reaberto.app.retomarOQueEstavaAberto()
    expect([...resumo.retomadas].sort()).toEqual([a, b].sort())
    expect(resumo.naoRetomadas).toEqual([])
    expect(reaberto.processos.map((p) => p.args[0])).toEqual(['--resume', '--resume'])
  })

  it('o app morre sem o "Sair" com o worker trabalhando: volta parado e o orquestrador recebe o aviso de interrompido (D-004)', async () => {
    const m = await comWorker()
    const reaberto = await montar(undefined, undefined, () => m.orq, { caminho: m.projeto.caminho })
    expect((await reaberto.app.retomarOQueEstavaAberto()).retomadas).toEqual([m.orq, m.w])
    expect(guardados(m.projeto)).toEqual([expect.objectContaining({ tipo: 'worker-interrompido', texto: avisoDeWorkerInterrompido(m.w, 'importar') })])
  })

  it('OpenCode: abre com --standalone --session e a config segura; digita o pedido quando a tela mostra o modelo; estado pela tela; retoma pela mesma sessão; recusa pasta com .env', async () => {
    const telas = JSON.parse(readFileSync(join(__dirname, '__fixtures__', 'opencode-telas.json'), 'utf8')) as Record<'parado' | 'trabalhando' | 'permissao', string[]>
    const desenhar = (linhas: string[]) => `\x1b[2J\x1b[H${linhas.filter((l) => l.trim()).join('\r\n')}`
    let tempo = 1_000_000
    // Só as voltas do pedido inicial (500 ms) esperam o teste soltar; as outras pausas passam direto.
    const voltas: (() => void)[] = []
    const pausa = (ms: number) => (ms === 500 ? new Promise<void>((r) => voltas.push(r)) : Promise.resolve())
    const ate = async (condicao: () => boolean) => {
      for (let i = 0; i < 200 && !condicao(); i += 1) await new Promise((r) => setTimeout(r, 10))
      expect(condicao()).toBe(true)
    }
    const soltar = async (n: number) => {
      for (let i = 0; i < n; i += 1) {
        await ate(() => voltas.length > 0)
        voltas.shift()!()
        await new Promise((r) => setTimeout(r, 20))
      }
    }
    // A sessão exportada: o export real do worker T-bb9a63a0 (`__fixtures__/opencode-export.json`).
    const exportados: string[] = []
    const exportarDoOpencode = async (sessao: string) => {
      exportados.push(sessao)
      return JSON.parse(readFileSync(join(__dirname, '__fixtures__', 'opencode-export.json'), 'utf8')) as unknown
    }
    const m = await comWorker(() => tempo, { pausa, exportarDoOpencode })
    const pedido = 'Você é um worker da task importar (OC). Leia o brief em'
    const r = await m.comando({ comando: 'abrir', task: 'importar', papel: 'OC', brief: 'briefs/b.md', agente: 'opencode', modelo: 'opencode-go/glm-5.3-flash' })
    expect(r.ok, r.motivo).toBe(true)
    const oc = (r.resultado as { id: string }).id
    const p = m.processos[m.processos.length - 1]
    const arquivoDoCatalogo = join(m.projeto.caminho, 'dados', 'sessoes.json')
    const sessao = criarCatalogo(arquivoDoCatalogo).obter(oc)?.sessaoDoAgente as string
    expect(sessao).toMatch(/^ses_[0-9A-Za-z]{26}$/)
    // Sem pedido, sem modelo e sem --auto na linha; a config vai no ambiente.
    expect(p.args.slice(-3)).toEqual(['--standalone', '--session', sessao])
    expect(p.args.join(' ')).not.toMatch(/--auto|--prompt|worker da task|glm/)
    expect(JSON.parse(p.env.OPENCODE_CONFIG_CONTENT)).toMatchObject({ model: 'opencode-go/glm-5.3-flash', enabled_providers: ['opencode-go'], permissions: expect.any(Array) })
    expect(p.env).toMatchObject({ OPENCODE_DISABLE_FREE_MODELS: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1', ORQ_APP_TERMINAL: oc })

    // A TUI ainda no modelo padrão do servidor: o pedido espera, e o orquestrador não escreve antes dele.
    p.produzir(desenhar(telas.parado.map((l) => l.replace('GLM-5.3-Flash OpenCode Go', 'Gemini 4 Neon OpenCode'))))
    await soltar(3)
    expect(p.escritas).toEqual([])
    const antes = await m.comando({ comando: 'enviar', id: oc, texto: 'continue' })
    expect(antes.ok).toBe(false)
    // O modelo da config no rodapé: o pedido é digitado, e o Enter separado.
    p.produzir(desenhar(telas.parado))
    await soltar(1)
    await ate(() => p.escritas.length === 2)
    expect(p.escritas[0]).toContain(pedido)
    expect(p.escritas[1]).toBe('\r')

    // Estado pela tela, depois da espera do primeiro gancho (o OpenCode não tem ganchos).
    const estado = () => m.app.sessoes().find((s) => s.id === oc)?.estado
    tempo += 25_000
    p.produzir(desenhar(telas.permissao))
    await m.app.atualizarAproximados()
    expect(estado()).toBe('waiting')
    // Com a caixa de permissão na tela, nada é digitado: um Enter aprovaria o comando.
    const naPermissao = await m.comando({ comando: 'enviar', id: oc, texto: 'continue' })
    expect(naPermissao.ok).toBe(false)
    expect(p.escritas).toHaveLength(2)
    p.produzir(desenhar(telas.trabalhando))
    await m.app.atualizarAproximados()
    expect(estado()).toBe('working')
    expect(exportados).toEqual([])
    p.produzir(desenhar(telas.parado))
    tempo += 5_000
    // Parado pela tela: primeiro a última resposta sai do export da sessão, depois o estado muda, para o `esperar` e
    // o `ler` já a levarem.
    await m.app.atualizarAproximados()
    expect(exportados).toEqual([sessao])
    await ate(() => Boolean(m.app.sessoes().find((s) => s.id === oc)?.ultimaMensagem))
    await m.app.atualizarAproximados()
    expect(estado()).toBe('done')
    const lido = await m.comando({ comando: 'ler', id: oc })
    expect(lido.ok, lido.motivo).toBe(true)
    expect((lido.resultado as { ultimaMensagem: string }).ultimaMensagem).toBe(
      'STATUS: DONE\nSUMMARY: Criado `teste-opencode.txt` na raiz do worktree com a linha única `ola do opencode` e arquivos da raiz conferidos via listagem.'
    )
    expect(exportados).toEqual([sessao])

    // Retomar: a mesma sessão, a mesma config, sem pedido.
    p.sair(0)
    m.app.retomar(oc)
    const retomado = m.processos[m.processos.length - 1]
    expect(retomado).not.toBe(p)
    expect(retomado.args.slice(-3)).toEqual(['--standalone', '--session', sessao])
    expect(JSON.parse(retomado.env.OPENCODE_CONFIG_CONTENT).model).toBe('opencode-go/glm-5.3-flash')
    expect(voltas).toEqual([])

    // Um .env na pasta: nem abre outro worker (sem registro novo) nem retoma este.
    writeFileSync(join(m.projeto.caminho, '.env'), 'SEGREDO=1')
    const registros = criarCatalogo(arquivoDoCatalogo).lista().length
    const recusado = await m.comando({ comando: 'abrir', task: 'importar', papel: 'OC2', brief: 'briefs/b.md', agente: 'opencode', modelo: 'opencode-go/glm-5.3-flash' })
    expect(recusado.ok).toBe(false)
    expect(recusado.motivo).toContain('a pasta do worker tem .env')
    expect(criarCatalogo(arquivoDoCatalogo).lista()).toHaveLength(registros)
    retomado.sair(0)
    expect(() => m.app.retomar(oc)).toThrow('a pasta do worker tem .env')
  })

  it('Codex e agy abertos quando o app saiu voltam na mesma sessão do CLI (codex resume, agy --conversation), com o modelo gravado', async () => {
    const m = await comWorker()
    const abrir = async (papel: string, extra: Record<string, unknown>) => {
      const r = await m.comando({ comando: 'abrir', task: 'importar', papel, brief: 'briefs/b.md', ...extra })
      expect(r.ok, r.motivo).toBe(true)
      return (r.resultado as { id: string }).id
    }
    const codex = await abrir('Codex', { agente: 'codex', modelo: 'gpt-6.2-sol', effort: 'ultra', motivoModelo: 'mecânico com teste que pega erro' })
    const agy = await abrir('Agy', { agente: 'agy' })
    const arquivoDoCatalogo = join(m.projeto.caminho, 'dados', 'sessoes.json')
    const logDoAgy = join(m.projeto.caminho, 'dados', 'agy', `${agy}.log`)
    // O agy abre com o --log-file do terminal, antes do -i com o pedido.
    const linhaDoAgy = m.processos[m.processos.length - 1].args
    expect(linhaDoAgy.slice(linhaDoAgy.indexOf('--log-file'), linhaDoAgy.indexOf('--log-file') + 3)).toEqual(['--log-file', logDoAgy, '-i'])

    // O que os CLIs deixam no disco: o arquivo de sessão do Codex e o log do agy.
    const CODEX_ID = '019a0b1c-2d3e-7f40-8a5b-6c7d8e9f0a1b'
    const AGY_ID = '9ef80dcb-50b7-4b9f-8d91-ce693b6455be'
    const registroCodex = criarCatalogo(arquivoDoCatalogo).obter(codex)!
    const ts = registroCodex.criadaEm
    const dia = new Date(ts)
    const pastaDoDia = join(m.projeto.caminho, 'codex', 'sessions', String(dia.getFullYear()), String(dia.getMonth() + 1).padStart(2, '0'), String(dia.getDate()).padStart(2, '0'))
    mkdirSync(pastaDoDia, { recursive: true })
    const linhas = [
      { timestamp: ts, type: 'session_meta', payload: { id: CODEX_ID, cwd: registroCodex.pasta, timestamp: ts } },
      { timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Você é um worker da task importar (Codex). Leia o brief.' }] } }
    ]
    writeFileSync(join(pastaDoDia, `rollout-x-${CODEX_ID}.jsonl`), `${linhas.map((l) => JSON.stringify(l)).join('\n')}\n`)
    mkdirSync(join(m.projeto.caminho, 'dados', 'agy'), { recursive: true })
    writeFileSync(logDoAgy, `I1125 server.go:1269] Created conversation ${AGY_ID} (backend=BACKEND_TYPE_UNSPECIFIED)\n`)

    // O app morre sem o "Sair" e reabre na mesma pasta.
    const reaberto = await montar(undefined, undefined, () => m.orq, { caminho: m.projeto.caminho })
    const resumo = await reaberto.app.retomarOQueEstavaAberto()
    expect(resumo.naoRetomadas).toEqual([])
    expect(resumo.retomadas).toEqual([m.orq, m.w, codex, agy])
    const linha = (terminal: string) => reaberto.processos.find((p) => p.env.ORQ_APP_TERMINAL === terminal)!.args
    const doCodex = linha(codex)
    expect(doCodex.slice(doCodex.indexOf('resume'))).toEqual(['resume', '-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort=ultra', CODEX_ID])
    const doAgy = linha(agy)
    expect(doAgy.slice(doAgy.indexOf('--conversation'))).toEqual(['--conversation', AGY_ID, '--log-file', logDoAgy])
    // O id descoberto fica no registro: a próxima retomada não procura de novo.
    const gravado = criarCatalogo(arquivoDoCatalogo)
    expect(gravado.obter(codex)?.sessaoDoAgente).toBe(CODEX_ID)
    expect(gravado.obter(agy)?.sessaoDoAgente).toBe(AGY_ID)
    // Trabalhavam quando o app saiu: o orquestrador recebe o aviso de interrompido, não o de "não foi retomado".
    expect(guardados(m.projeto).map((a) => a.texto)).toEqual([avisoDeWorkerInterrompido(m.w, 'importar'), avisoDeWorkerInterrompido(codex, 'importar'), avisoDeWorkerInterrompido(agy, 'importar')])

    // Saiu de novo e o Retomar do Marcus: o id gravado, mesmo com o arquivo do Codex apagado.
    rmSync(join(pastaDoDia, `rollout-x-${CODEX_ID}.jsonl`))
    reaberto.processos.find((p) => p.env.ORQ_APP_TERMINAL === codex)!.sair(0)
    reaberto.app.retomar(codex)
    const deNovo = reaberto.processos[reaberto.processos.length - 1].args
    expect(deNovo.slice(deNovo.indexOf('resume'))).toEqual(['resume', '-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort=ultra', CODEX_ID])
  })

  it('retomada ao abrir: Codex, pasta removida, mesma conversa em dois terminais, limite de workers e segundo plano conferido antes de cada uma', async () => {
    const d = daemonFalso()
    const base = (caminho: string, id: string, mudanca: Record<string, unknown>) => ({
      id,
      agente: 'claude',
      papel: 'worker',
      projetoId: 'r1',
      projeto: 'projeto',
      pasta: caminho,
      claudeSessionId: `${id.slice(2)}-0000-4000-8000-000000000000`,
      sessoesAnteriores: [],
      transcricao: null,
      titulo: id,
      task: 'importar',
      conversa: null,
      orquestrador: 'T-0000000f',
      worktree: null,
      estado: 'working',
      ultimaMensagem: '',
      criadaEm: '2026-11-24T10:00:00.000Z',
      atualizadaEm: '2026-11-24T10:00:00.000Z',
      encerradaEm: null,
      codigoSaida: null,
      viviaAoSair: true,
      estadoAoSair: 'working',
      ...mudanca
    })
    const gravadas = (caminho: string) => [
      // Worker criado antes do orquestrador: mesmo assim abre depois dele.
      base(caminho, 'T-0000000a', { criadaEm: '2026-11-24T09:00:00.000Z' }),
      base(caminho, 'T-0000000b', { agente: 'codex', claudeSessionId: null }),
      base(caminho, 'T-0000000c', { pasta: join(caminho, 'worktree-removida') }),
      base(caminho, 'T-0000000d', { estadoAoSair: 'done' }),
      base(caminho, 'T-0000000f', { papel: 'orquestrador', task: null, orquestrador: null, conversa: 'C-abc123', estadoAoSair: 'done', criadaEm: '2026-11-24T09:30:00.000Z' }),
      base(caminho, 'T-00000010', { papel: 'orquestrador', task: null, orquestrador: null, conversa: 'C-abc123', claudeSessionId: '0000000f-0000-4000-8000-000000000000', estadoAoSair: 'done' }),
      // Encerrada antes de o app sair: não volta.
      base(caminho, 'T-00000011', { viviaAoSair: undefined, estadoAoSair: undefined, encerradaEm: '2026-11-24T09:59:00.000Z' })
    ]
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: gravadas, deps: { daemon: d.daemon, limiteDeWorkers: () => 1 } })
    proporTask(m.projeto.caminho, { titulo: 'Importar', pedido: 'notas' })
    d.emSegundoPlano('0000000f-0000-4000-8000-000000000000', m.projeto.caminho)
    const resumo = await m.app.retomarOQueEstavaAberto()
    expect(resumo.retomadas).toEqual(['T-0000000f', 'T-0000000a'])
    expect(Object.fromEntries(resumo.naoRetomadas.map((n) => [n.id, n.motivo]))).toEqual({
      'T-00000010': 'a mesma conversa já está aberta em outro terminal do app',
      'T-0000000b': 'não achei a sessão do Codex deste terminal para retomar',
      'T-0000000c': `a pasta ${join(m.projeto.caminho, 'worktree-removida')} não existe mais`,
      'T-0000000d': 'a task importar já tem 1 workers abertos; o limite é 1'
    })
    // O orquestrador rodava em segundo plano: parado antes de abrir.
    expect(d.paradas).toEqual(['0000000f'])
    expect(m.processos.map((p) => p.env.ORQ_APP_TERMINAL)).toEqual(['T-0000000f', 'T-0000000a'])
    expect(m.app.sessoes().find((s) => s.id === 'T-0000000b')?.retomada).toMatchObject({ tipo: 'nao-retomada', texto: 'Estava aberta quando o app saiu e não foi retomada ao abrir: não achei a sessão do Codex deste terminal para retomar.' })
    // Avisos ao orquestrador: o interrompido retomado e os que não voltaram (inclusive o que estava parado).
    expect(guardados(m.projeto).map((a) => a.texto)).toEqual([
      avisoDeWorkerInterrompido('T-0000000a', 'importar'),
      avisoDeWorkerNaoRetomado('T-0000000b', 'importar', 'não achei a sessão do Codex deste terminal para retomar'),
      avisoDeWorkerNaoRetomado('T-0000000c', 'importar', `a pasta ${join(m.projeto.caminho, 'worktree-removida')} não existe mais`),
      avisoDeWorkerNaoRetomado('T-0000000d', 'importar', 'a task importar já tem 1 workers abertos; o limite é 1')
    ])
    expect(m.app.sessoes().find((s) => s.id === 'T-00000011')?.encerrada).toBe(true)
  })

  it('/bg que chega como /resume com o job atrasado e o processo saindo durante a conferência: ainda é trazido de volta', async () => {
    const m = await orquestradorComDaemon()
    transcricao(m.pastaDasTranscricoes, m.antigo, NOVO)
    await gancho(m.app, m.sessao, { hook_event_name: 'SessionStart', source: 'resume', session_id: NOVO })
    // Aceito como /resume (como antes), ainda sem o job: nada parado, nada reaberto.
    expect(m.app.sessoes()[0].claudeSessionId).toBe(NOVO)
    expect(m.processos).toHaveLength(1)
    m.d.bg(NOVO, m.projeto.caminho)
    m.d.emSegundoPlano(NOVO, m.projeto.caminho)
    m.processos[0].sair(0)
    expect(await esperar(() => m.processos.length === 2)).toBe(true)
    expect(m.d.paradas).toEqual(['cf6b36db'])
    expect(m.processos[1].args.slice(0, 2)).toEqual(['--resume', NOVO])
    expect(conversaGravada(m, m.conversa).claudeSessionId).toBe(NOVO)
  })

  it('retomada ao abrir segue o /bg que aconteceu com o app fechado: retoma o id novo, para a cópia de lá e corrige a conversa', async () => {
    const ANTIGO = '5697a8a8-c6b8-4821-b5d9-ff76f83e1051'
    const d = daemonFalso()
    const orquestrador = (caminho: string) => ({
      id: 'T-eacb614a',
      agente: 'claude',
      papel: 'orquestrador',
      projetoId: 'r1',
      projeto: 'projeto',
      pasta: caminho,
      claudeSessionId: ANTIGO,
      sessoesAnteriores: [],
      transcricao: transcricao(join(caminho, 'transcricoes'), ANTIGO, NOVO),
      titulo: 'Conversa C-b09190',
      task: null,
      conversa: 'C-b09190',
      orquestrador: null,
      worktree: null,
      estado: 'done',
      ultimaMensagem: '',
      criadaEm: '2026-11-24T13:00:00.000Z',
      atualizadaEm: '2026-11-24T14:54:57.804Z',
      encerradaEm: '2026-11-24T16:00:00.000Z',
      codigoSaida: null,
      viviaAoSair: true,
      estadoAoSair: 'done'
    })
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (caminho) => [orquestrador(caminho)], deps: { daemon: d.daemon } })
    registrarConversa(m.projeto.caminho, 'C-b09190', { claudeSessionId: ANTIGO, terminalApp: 'T-eacb614a' })
    d.emSegundoPlano(NOVO, m.projeto.caminho)
    expect((await m.app.retomarOQueEstavaAberto()).retomadas).toEqual(['T-eacb614a'])
    expect(d.paradas).toEqual(['cf6b36db'])
    expect(m.processos[0].args.slice(0, 2)).toEqual(['--resume', NOVO])
    expect(m.app.sessoes()[0]).toMatchObject({ claudeSessionId: NOVO, encerrada: false })
    expect(conversaGravada(m, 'C-b09190').claudeSessionId).toBe(NOVO)
  })

  // Modos de gasto (M7, M8): os caminhos de retomada do segundo plano e da reabertura também abrem o orquestrador no
  // modo atual da conversa, e o catálogo passa a ele só depois que o processo abriu.
  const doCatalogo = (caminho: string, id: string) => JSON.parse(readFileSync(join(caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes.find((s: { id: string }) => s.id === id)

  it('retomada ao abrir o app: o orquestrador volta no modo atual da conversa, não no de quando abriu (M8, D-003)', async () => {
    const m = await montar()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'padrao')
    // Trocado para Econômico com o app aberto; o aviso ainda não saiu quando o app fecha.
    registrarConversa(m.projeto.caminho, conversa, { gasto: 'economico' })
    m.app.encerrarTodos()
    const reaberto = await montar(undefined, undefined, undefined, { caminho: m.projeto.caminho })
    expect((await reaberto.app.retomarOQueEstavaAberto()).retomadas).toEqual([sessao])
    expect(reaberto.processos[0].args.slice(0, 2)).toEqual(['--resume', m.app.sessoes()[0].claudeSessionId])
    expect(reaberto.processos[0].args.slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'low'])
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'economico', modelo: 'claude-opus-5-6', effort: 'low' })
    expect(lerConversa(m.projeto.caminho, conversa)).toMatchObject({ gasto: 'economico', gastoAvisado: 'padrao' })
  })

  it('/bg do orquestrador: volta no modo atual da conversa e o arquivo dela guarda o modo ao passar ao id novo (M8, D-002)', async () => {
    const m = await orquestradorComDaemon()
    registrarConversa(m.projeto.caminho, m.conversa, { gasto: 'maximo' })
    await m.irParaSegundoPlano()
    expect(await esperar(() => m.processos.length === 2)).toBe(true)
    expect(m.processos[1].args.slice(0, 2)).toEqual(['--resume', NOVO])
    expect(m.processos[1].args.slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'high'])
    expect(lerConversa(m.projeto.caminho, m.conversa)).toMatchObject({ claudeSessionId: NOVO, gasto: 'maximo', gastoAvisado: 'padrao' })
    expect(doCatalogo(m.projeto.caminho, m.sessao)).toMatchObject({ gasto: 'maximo', modelo: 'claude-opus-5-6', effort: 'high' })
  })

  it('"Retomar o orquestrador" conferindo o segundo plano: claude stop e abre no modo atual da conversa (M8, AT-G10)', async () => {
    const d = daemonFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { daemon: d.daemon } })
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], 'padrao')
    const sid = m.app.sessoes()[0].claudeSessionId as string
    m.processos[0].sair(0)
    registrarConversa(m.projeto.caminho, conversa, { gasto: 'maximo' })
    d.emSegundoPlano(sid, m.projeto.caminho)
    expect(await m.app.retomarConversaConferindo(m.projeto, conversa, sid)).toBe(sessao)
    expect(d.paradas).toEqual([idCurto(sid)])
    expect(m.processos[1].args.slice(-4)).toEqual(['--model', 'claude-opus-5-6', '--effort', 'high'])
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'maximo', modelo: 'claude-opus-5-6', effort: 'high' })
  })
})

/** O detector do segundo plano (segundoPlano.ts), sem o claude real: job, marca continued-in e claude agents. */
describe('detector do segundo plano do Claude Code', () => {
  const temporaria = () => {
    const p = mkdtempSync(join(tmpdir(), 'orq-segundo-plano-'))
    pastas.push(p)
    return p
  }

  const ANTIGO = '5697a8a8-c6b8-4821-b5d9-ff76f83e1051'
  const NOVO = 'cf6b36db-57de-4754-9d05-ab2fceec88d9'
  const SPARE = 'ea9f9745-0000-4000-8000-000000000000'

  /** Transcrição como a da C-b09190: a marca do handoff e, depois dela, as linhas que o processo ainda gravou. */
  function transcricaoDoDetector(pasta: string, sid: string, continuouEm?: string, antes = 3): void {
    const linhas: unknown[] = Array.from({ length: antes }, (_, i) => ({ type: 'user', message: { role: 'user', content: `pedido ${i}` } }))
    if (continuouEm) linhas.push({ type: 'continued-in', timestamp: '2026-11-24T14:54:56.820Z', sessionId: sid, continuedInSessionId: continuouEm })
    linhas.push({ type: 'last-prompt', lastPrompt: 'respondi' }, { type: 'summary', modelUsage: {} })
    writeFileSync(join(pasta, `${sid}.jsonl`), `${linhas.map((l) => JSON.stringify(l)).join('\n')}\n`)
  }

  const job = (mudanca: Partial<JobDoDaemon> = {}): JobDoDaemon => ({ template: 'bg', sessionId: NOVO, resumeSessionId: NOVO, cwd: 'C:\\Projetos\\orq\\.claude\\worktrees\\conversa-C-b09190', interactiveLineage: true, ...mudanca })

  it('lê o state.json do job pelo id curto; ausente, ilegível ou id estranho dá nulo', () => {
    const casa = temporaria()
    mkdirSync(join(casa, 'jobs', 'cf6b36db'), { recursive: true })
    writeFileSync(
      join(casa, 'jobs', 'cf6b36db', 'state.json'),
      JSON.stringify({ state: 'done', template: 'bg', sessionId: NOVO, resumeSessionId: NOVO, cwd: 'C:\\x', interactiveLineage: true, respawnFlags: ['--settings', 'ganchos.json'] })
    )
    expect(lerJobDe(casa, NOVO)).toEqual({ template: 'bg', sessionId: NOVO, resumeSessionId: NOVO, cwd: 'C:\\x', interactiveLineage: true })
    expect(lerJobDe(casa, SPARE)).toBeNull()
    expect(lerJobDe(casa, '../../etc')).toBeNull()
    mkdirSync(join(casa, 'jobs', 'ea9f9745'), { recursive: true })
    writeFileSync(join(casa, 'jobs', 'ea9f9745', 'state.json'), '{ quebrado')
    expect(lerJobDe(casa, SPARE)).toBeNull()
  })

  it('acha a marca continued-in no fim da transcrição antiga, mesmo com linhas depois dela; só a da própria sessão', () => {
    const pasta = temporaria()
    transcricaoDoDetector(pasta, ANTIGO, NOVO, 5_000)
    expect(continuacaoDe(pasta, ANTIGO)).toBe(NOVO)
    // Sem a marca (o /clear não grava), ou transcrição que não existe: nulo.
    transcricaoDoDetector(pasta, SPARE)
    expect(continuacaoDe(pasta, SPARE)).toBeNull()
    expect(continuacaoDe(pasta, '11111111-2222-4333-8444-555555555555')).toBeNull()
    // Marca de outra sessão copiada para dentro do arquivo não conta.
    writeFileSync(join(pasta, `${SPARE}.jsonl`), `${JSON.stringify({ type: 'continued-in', sessionId: ANTIGO, continuedInSessionId: NOVO })}\n`)
    expect(continuacaoDe(pasta, SPARE)).toBeNull()
  })

  it('segue as marcas em cadeia até o id atual, sem laço', () => {
    const pasta = temporaria()
    transcricaoDoDetector(pasta, ANTIGO, NOVO)
    transcricaoDoDetector(pasta, NOVO, SPARE)
    transcricaoDoDetector(pasta, SPARE)
    expect(idAtualPelasTranscricoes(pasta, ANTIGO)).toBe(SPARE)
    expect(idAtualPelasTranscricoes(pasta, SPARE)).toBe(SPARE)
    transcricaoDoDetector(pasta, SPARE, ANTIGO)
    expect([ANTIGO, NOVO, SPARE]).toContain(idAtualPelasTranscricoes(pasta, ANTIGO))
  })

  it('/bg deste terminal: job "bg" com o id novo, na pasta do terminal e ligado à sessão anterior', () => {
    const pasta = 'C:\\Projetos\\orq\\.claude\\worktrees\\conversa-C-b09190'
    expect(ehSegundoPlanoDoTerminal(job(), NOVO, pasta, NOVO)).toBe(true)
    expect(ehSegundoPlanoDoTerminal(job(), NOVO, `${pasta.toUpperCase()}\\`, null)).toBe(true)
    // Spare do daemon: não tem job. /clear também não.
    expect(ehSegundoPlanoDoTerminal(null, SPARE, pasta, null)).toBe(false)
    // Job de outra pasta (segundo plano de outro projeto), de outro tipo, ou de outro id.
    expect(ehSegundoPlanoDoTerminal(job({ cwd: 'C:\\outro' }), NOVO, pasta, NOVO)).toBe(false)
    expect(ehSegundoPlanoDoTerminal(job({ template: 'cron' }), NOVO, pasta, NOVO)).toBe(false)
    expect(ehSegundoPlanoDoTerminal(job({ sessionId: SPARE, resumeSessionId: SPARE }), NOVO, pasta, NOVO)).toBe(false)
    // Sem ligação com a sessão anterior: nem a marca, nem a origem interativa.
    expect(ehSegundoPlanoDoTerminal(job({ interactiveLineage: false }), NOVO, pasta, null)).toBe(false)
    expect(ehSegundoPlanoDoTerminal(job({ interactiveLineage: false }), NOVO, pasta, NOVO)).toBe(true)
    expect(mesmaPasta(null, pasta)).toBe(false)
  })

  it('lê o claude agents --json e acha a sessão que roda em segundo plano (não as interativas nem as terminadas)', () => {
    const saida = `aviso qualquer antes\n${JSON.stringify([
      { id: 'cf6b36db', cwd: 'C:\\x', kind: 'background', startedAt: 1, sessionId: NOVO, name: 'Conversa', state: 'blocked' },
      { pid: 55024, cwd: 'C:\\x', kind: 'interactive', startedAt: 2, sessionId: ANTIGO, name: 'orq', status: 'idle' },
      { id: 'ea9f9745', kind: 'background', sessionId: SPARE, state: 'done' },
      { sem: 'sessionId' }
    ])}`
    const agentes = lerAgentes(saida)
    expect(agentes).toHaveLength(3)
    expect(emSegundoPlano(agentes ?? [], NOVO)).toMatchObject({ id: 'cf6b36db', kind: 'background' })
    expect(emSegundoPlano(agentes ?? [], ANTIGO)).toBeNull()
    expect(emSegundoPlano(agentes ?? [], SPARE)).toBeNull()
    expect(lerAgentes('nada aqui')).toBeNull()
    expect(lerAgentes('{"a":1}')).toBeNull()
  })

  it('o daemon de verdade roda "claude agents --json" e "claude stop <id curto>" pelo executor; id inválido não vai à linha', async () => {
    const chamadas: string[][] = []
    const executar: ExecutarComando = async (comando, argumentos) => {
      chamadas.push([comando, ...argumentos])
      return argumentos[0] === 'agents' ? { codigo: 0, saida: JSON.stringify([{ id: 'cf6b36db', kind: 'background', sessionId: NOVO, state: 'working' }]) } : { codigo: 0, saida: 'stopped' }
    }
    const daemon = criarDaemon({ claude: () => 'C:\\claude.exe', casa: temporaria(), executar })
    expect(await daemon.agentes()).toEqual([{ id: 'cf6b36db', kind: 'background', sessionId: NOVO, state: 'working', cwd: null }])
    expect(await daemon.parar('cf6b36db')).toEqual({ codigo: 0, saida: 'stopped' })
    expect(await daemon.parar('x; rm -rf')).toMatchObject({ codigo: null })
    expect(chamadas).toEqual([
      ['C:\\claude.exe', 'agents', '--json'],
      ['C:\\claude.exe', 'stop', 'cf6b36db']
    ])
    const semClaude = criarDaemon({ claude: () => null, executar })
    expect(await semClaude.agentes()).toBeNull()
    expect((await semClaude.parar('cf6b36db')).codigo).toBeNull()
    const falha = criarDaemon({ claude: () => 'claude', executar: async () => ({ codigo: 1, saida: 'erro' }) })
    expect(await falha.agentes()).toBeNull()
  })
})

describe('serviço de terminais (Decisões 93 a 95, onda 1)', () => {
  /**
   * `abrir`: o serviço respondeu ao `abrir` (o processo existe de fato). `linhas`: o que foi digitado pelo
   * `digitarLinha` do serviço. `aoEscrever`: o agente reagindo a uma tecla (limpar o campo).
   */
  type Controle = {
    id: string
    args: string[]
    env: Record<string, string>
    escritas: string[]
    linhas: [string, string | undefined][]
    mortos: number
    produzir(d: string): void
    sair(c: number): void
    abrir(): void
    aoEscrever?: (d: string) => void
  }

  const CANAL_DO_SERVICO = '\\\\.\\pipe\\houdini-canal-falso'

  /**
   * Serviço falso: o Spawn remoto, o --settings da geração e o reanexar com a tela que o "serviço" guardou. Com
   * `canal` (onda 2), abre os terminais com o canal dele e tem a fila do que chegou com o app fora (`guardar`), o que
   * chega ao vivo (`emitir`), as confirmações e as respostas aos comandos. Com `digitarLinha`, o aviso sai por ele.
   */
  function servicoFalso(opcoes: { telas?: Record<string, string>; falharReanexo?: boolean; canal?: boolean; digitarLinha?: boolean; falhaDaLinha?: () => Error | null } = {}) {
    const abertos: Controle[] = []
    const reanexados: string[] = []
    const esquecidos: string[] = []
    const controles = new Map<string, Controle>()
    function processo(id: string, args: string[], env: Record<string, string>): { p: ProcessoDoServico; c: Controle } {
      let aoDado: (d: string) => void = () => undefined
      let aoSair: (s: { exitCode: number }) => void = () => undefined
      let aoAbrir: (pid: number) => void = () => undefined
      const c: Controle = {
        id,
        args,
        env,
        escritas: [],
        linhas: [],
        mortos: 0,
        produzir: (d) => aoDado(d),
        sair: (n) => aoSair({ exitCode: n }),
        abrir: () => {
          if (opcoes.canal) p.canal = { caminho: CANAL_DO_SERVICO, ficha: `ficha-${id}` }
          aoAbrir(4242)
        }
      }
      controles.set(id, c)
      const p: ProcessoDoServico = {
        remoto: true,
        canal: null,
        onData: (o) => (aoDado = o),
        onExit: (o) => (aoSair = o),
        onResize: () => undefined,
        onSpawn: (o) => (aoAbrir = o),
        write: (d) => {
          c.escritas.push(d)
          c.aoEscrever?.(d)
        },
        resize: () => undefined,
        kill: () => {
          c.mortos += 1
          c.sair(1)
        },
        ...(opcoes.digitarLinha
          ? {
              digitarLinha: (texto: string, depois?: string) => {
                const falha = opcoes.falhaDaLinha?.() ?? null
                if (!falha || (falha as { semConfirmacao?: boolean }).semConfirmacao) c.linhas.push([texto, depois])
                return falha ? Promise.reject(falha) : Promise.resolve()
              }
            }
          : {})
      }
      return { p, c }
    }
    let ouvinte: OuvinteDoCanal | null = null
    /** O serviço de agora (pid e subida); `trocar` faz outro subir no lugar, com a numeração do 1. */
    let chave = 'servico-falso:1'
    const fila: EventoDoCanalParaOApp[] = []
    let perdidos: Record<string, number> = {}
    const confirmados: number[] = []
    const confirmadosPorServico: [string, number][] = []
    const respostas: [number, RespostaDeComando][] = []
    const canal: CanalDoServicoNasSessoes = {
      ouvir: (o) => void (ouvinte = o),
      async entregar() {
        const ate = Math.max(0, ...fila.map((e) => e.seq))
        ouvinte?.entregando(chave)
        for (const e of fila.splice(0)) ouvinte?.evento(e, chave)
        const r = { perdidos, ate }
        perdidos = {}
        ouvinte?.entregue(r, chave)
        return r
      },
      confirmar: (ate, servico) => {
        confirmados.push(ate)
        confirmadosPorServico.push([servico, ate])
      },
      responder: (seq, r) => void respostas.push([seq, r]),
      ambiente: async (id) => ({ ORQ_APP_CANAL: CANAL_DO_SERVICO, ORQ_APP_TERMINAL: id, ORQ_APP_FICHA: `ficha-${id}` })
    }
    const servico: ServicoDasSessoes = {
      spawn: (_arquivo, args, o) => {
        const { p, c } = processo(o.id as string, args, o.env)
        abertos.push(c)
        return p
      },
      settings: () => 'C:/Houdini/servico/abc/g1/ganchos-abcd1234.json',
      settingsDoWorker: () => 'C:/Houdini/servico/abc/g1/ganchos-worker-abcd1234.json',
      reanexar: async (id) => {
        reanexados.push(id)
        if (opcoes.falharReanexo) throw new Error('o terminal sumiu do serviço')
        const espelho = criarEspelho(100, 30)
        espelho.escrever(opcoes.telas?.[id] ?? '')
        const r = await espelho.retratoComPosicao()
        espelho.descartar()
        return { id, processo: processo(id, [], {}).p, cols: r.cols, rows: r.rows, retrato: { texto: r.texto, ate: r.ate }, vivo: true, codigo: null }
      },
      esquecer: async (id) => void esquecidos.push(id),
      ...(opcoes.canal ? { canal } : {})
    }
    return {
      servico,
      abertos,
      reanexados,
      esquecidos,
      controles,
      /** Chegou ao serviço com o app fora: vai na próxima entrega. */
      guardar: (e: EventoDoCanalParaOApp) => void fila.push(e),
      /** Chega ao vivo, com o app já recebendo. */
      emitir: (e: EventoDoCanalParaOApp) => ouvinte?.evento(e, chave),
      trocar: (nova: string) => void (chave = nova),
      confirmadosPorServico,
      perder: (p: Record<string, number>) => void (perdidos = p),
      confirmados,
      respostas
    }
  }

  const noServico = (id: string, vivo = true, extra: Partial<TerminalNoServico> = {}): TerminalNoServico => ({ id, pid: 900, vivo, cols: 100, rows: 30, abertoEm: 1, saiuEm: vivo ? null : 1_795_000_000_000, codigo: vivo ? null : 0, ...extra })
  const gravadas = (m: { projeto: Projeto }) => JSON.parse(readFileSync(join(m.projeto.caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes as Record<string, unknown>[]

  /** Uma sessão gravada como o app de antes a deixou ao morrer com ela viva. */
  const viva = (pasta: string, mudanca: Record<string, unknown> = {}) => ({
    id: 'T-0000abcd',
    agente: 'claude',
    papel: 'orquestrador',
    projetoId: 'r1',
    projeto: 'projeto',
    pasta,
    claudeSessionId: '11111111-2222-4333-8444-555555555555',
    sessoesAnteriores: [],
    transcricao: null,
    titulo: 'Conversa viva',
    task: null,
    conversa: null,
    orquestrador: null,
    worktree: null,
    estado: 'working',
    viviaAoSair: true,
    estadoAoSair: null,
    ultimaMensagem: '',
    criadaEm: '2026-11-25T10:00:00.000Z',
    atualizadaEm: '2026-11-25T10:05:00.000Z',
    encerradaEm: null,
    codigoSaida: null,
    ...mudanca
  })

  it('terminal novo abre no serviço com o --settings da geração; com ondeRodam "app", dentro do app como hoje (M10, AT-S08)', async () => {
    const s = servicoFalso()
    let modo: 'servico' | 'app' = 'servico'
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico, ondeRodam: () => modo } })
    const a = (await m.app.novaConversa(m.projeto, 'no serviço')).sessao
    expect(m.processos).toHaveLength(0)
    expect(s.abertos.map((c) => c.id)).toEqual([a])
    expect(s.abertos[0].args).toContain('C:/Houdini/servico/abc/g1/ganchos-abcd1234.json')
    expect(s.abertos[0].env).toMatchObject({ ORQ_APP_TERMINAL: a })
    modo = 'app'
    const b = (await m.app.novaConversa(m.projeto, 'dentro do app')).sessao
    expect(m.processos).toHaveLength(1)
    expect(m.processos[0].args).toContain(join(m.projeto.caminho, 'dados', 'ganchos.json'))
    expect(m.processos[0].env.ORQ_APP_TERMINAL).toBe(b)
    expect(m.app.vivosNoServico()).toBe(1)
  })

  it('worker aberto e retomado no serviço: ORQ_APP_PAPEL=worker vai no pedido ao serviço e o --settings é o do worker na geração; o orquestrador, com o da geração (U1 de AJUSTES_ORQUESTRACAO)', async () => {
    const settingsDe = (args: string[]) => (args.includes('--settings') ? args[args.indexOf('--settings') + 1] : null)
    const s = servicoFalso()
    const m = await comWorker(undefined, { servico: s.servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
    expect(m.processos).toHaveLength(0)
    const [orquestrador, worker] = s.abertos
    expect(worker.id).toBe(m.w)
    expect(worker.env).toMatchObject({ ORQ_APP_PAPEL: 'worker', ORQ_APP_TERMINAL: m.w })
    expect(settingsDe(worker.args)).toBe('C:/Houdini/servico/abc/g1/ganchos-worker-abcd1234.json')
    // O pedido continua o último argumento: o --settings não o engole.
    expect(worker.args[worker.args.length - 1]).toContain('Leia o brief em')
    expect(orquestrador.env).toMatchObject({ ORQ_APP_PAPEL: 'orquestrador', ORQ_APP_TERMINAL: m.orq })
    expect(settingsDe(orquestrador.args)).toBe('C:/Houdini/servico/abc/g1/ganchos-abcd1234.json')
    // O worker sai e é retomado: volta ao serviço com o papel e o settings dele (AT-G10).
    s.controles.get(m.w)?.abrir()
    s.controles.get(m.w)?.sair(0)
    m.app.retomar(m.w)
    const retomado = s.abertos[s.abertos.length - 1]
    expect(retomado.id).toBe(m.w)
    expect(retomado.args[0]).toBe('--resume')
    expect(retomado.env).toMatchObject({ ORQ_APP_PAPEL: 'worker', ORQ_APP_TERMINAL: m.w })
    expect(settingsDe(retomado.args)).toBe('C:/Houdini/servico/abc/g1/ganchos-worker-abcd1234.json')
  })

  it('serviço sem o settings do worker: o worker abre no serviço com o da geração e mantém o papel (a trava de comandos vem do gancho)', async () => {
    const s = servicoFalso()
    const { settingsDoWorker: _semEle, ...semSettingsDoWorker } = s.servico
    const m = await comWorker(undefined, { servico: semSettingsDoWorker }, (orq, d) => s.controles.get(orq)?.produzir(d))
    const worker = s.abertos[1]
    expect(worker.id).toBe(m.w)
    expect(worker.env).toMatchObject({ ORQ_APP_PAPEL: 'worker' })
    expect(worker.args).toContain('C:/Houdini/servico/abc/g1/ganchos-abcd1234.json')
  })

  it('skills por projeto no serviço: settings() e settingsDoWorker() recebem as desligadas do projeto da sessão, ao abrir e ao retomar (P-4)', async () => {
    const settingsDe = (args: string[]) => (args.includes('--settings') ? args[args.indexOf('--settings') + 1] : null)
    const s = servicoFalso()
    const pedidos: [string, number][] = []
    const servico: ServicoDasSessoes = {
      ...s.servico,
      settings: (desligadas = []) => {
        pedidos.push(['comum', desligadas.length])
        return `C:/g1/ganchos-${desligadas.length}.json`
      },
      settingsDoWorker: (desligadas = []) => {
        pedidos.push(['worker', desligadas.length])
        return `C:/g1/ganchos-worker-${desligadas.length}.json`
      }
    }
    const m = await comWorker(undefined, { servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
    const [orquestrador, worker] = s.abertos
    expect(settingsDe(orquestrador.args)).toBe('C:/g1/ganchos-22.json')
    expect(settingsDe(worker.args)).toBe('C:/g1/ganchos-worker-22.json')
    m.projeto.skillsLiberadas = ['dominio-db', 'dominio-instrutor', 'dominio-sistema', 'escala-trabalho', 'reforma-tributaria', 'orcamento']
    s.controles.get(m.w)?.abrir()
    s.controles.get(m.w)?.sair(0)
    m.app.retomar(m.w)
    expect(settingsDe(s.abertos[s.abertos.length - 1].args)).toBe('C:/g1/ganchos-worker-16.json')
    expect(pedidos).toEqual([['comum', 22], ['worker', 22], ['worker', 16]])
  })

  it('modo escritório no serviço: settings() e settingsDoWorker() recebem as regras das outras pessoas; desligado, uma lista vazia (U3, M15)', async () => {
    const s = servicoFalso()
    const pedidos: [string, readonly string[]][] = []
    const servico: ServicoDasSessoes = {
      ...s.servico,
      settings: (_desligadas = [], negar = []) => {
        pedidos.push(['comum', negar])
        return 'C:/g1/ganchos-comum.json'
      },
      settingsDoWorker: (_desligadas = [], negar = []) => {
        pedidos.push(['worker', negar])
        return 'C:/g1/ganchos-worker.json'
      }
    }
    let ligado = true
    const deps: Partial<DepsDasSessoesDoApp> = {
      servico,
      escritorioNaLinha: () => (ligado ? { pessoa: 'pessoa-a', pastaBase: 'Z:\\projetos' } : null),
      listarSubpastas: () => ['pessoa-a', 'pessoa-b']
    }
    const m = await comWorker(undefined, deps, (orq, d) => s.controles.get(orq)?.produzir(d))
    expect(pedidos).toEqual([
      ['comum', ['Read(//z/projetos/pessoa-b/**)']],
      ['worker', ['Read(//z/projetos/pessoa-b/**)']]
    ])
    ligado = false
    s.controles.get(m.w)?.abrir()
    s.controles.get(m.w)?.sair(0)
    m.app.retomar(m.w)
    expect(pedidos[2]).toEqual(['worker', []])
  })

  describe('serviço de geração anterior (D-007)', () => {
    const NODE = 'C:\\node\\node.exe'
    const GANCHO = resolve(__dirname, '..', '..', '..', 'scripts', 'gancho.cjs')
    const settingsDe = (args: string[]) => (args.includes('--settings') ? args[args.indexOf('--settings') + 1] : null)
    /** Os scripts que os ganchos de um --settings rodam (o segundo caminho entre aspas de cada comando). */
    const scriptsDo = (arquivo: string) => {
      const s = JSON.parse(readFileSync(arquivo, 'utf8')) as { hooks: Record<string, { hooks: { command: string }[] }[]> }
      return [...new Set(Object.values(s.hooks).flatMap((l) => l.flatMap((h) => h.hooks.map((x) => x.command.match(/^"[^"]+" "([^"]+)"$/)?.[1]))))]
    }

    /**
     * A pasta de um serviço adotado de geração anterior, e o serviço como o index.ts o entrega às sessões. `comSkills`:
     * com as skills desligadas no projeto (P-4), como o index.ts faz; sem ele, só a trava (D-007), isolada.
     */
    function servicoAntigo(log: string[], comSkills = false) {
      const pasta = mkdtempSync(join(tmpdir(), 'orq-geracao-antiga-'))
      pastas.push(pasta)
      mkdirSync(join(pasta, 'scripts'))
      writeFileSync(join(pasta, 'scripts', 'gancho.cjs'), "'use strict'\n// o gancho de uma geração anterior, sem a trava de comandos\n")
      writeFileSync(join(pasta, 'scripts', 'statusline.cjs'), '// a statusline da geração\n')
      gravarSettingsDaGeracao(pasta, NODE)
      gravarSettingsDoWorkerDaGeracao(pasta, NODE)
      const s = servicoFalso()
      const servico: ServicoDasSessoes = {
        ...s.servico,
        settings: (desligadas = []) => settingsComunsComSkills(pasta, NODE, comSkills ? desligadas : [], (mensagem) => log.push(mensagem)),
        settingsDoWorker: (desligadas = []) => settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (mensagem) => log.push(mensagem), comSkills ? desligadas : [])
      }
      return { s, servico, pasta, barra: pasta.replace(/\\/g, '/') }
    }

    it('com as skills do projeto: worker e orquestrador abrem com um arquivo novo na pasta da geração, com a chave; nada da geração é regravado e nada falha (P-4)', async () => {
      const log: string[] = []
      const { s, servico, pasta, barra } = servicoAntigo(log, true)
      const daGeracao = [settingsDaGeracao(pasta, NODE).arquivo, settingsDoWorkerDaGeracao(pasta, NODE).arquivo]
      const antes = daGeracao.map((a) => readFileSync(a, 'utf8'))
      const m = await comWorker(undefined, { servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
      const [orquestrador, worker] = s.abertos
      const skillsDo = (arquivo: string) => Object.keys((JSON.parse(readFileSync(arquivo, 'utf8')) as { skillOverrides?: Record<string, string> }).skillOverrides ?? {})
      const doWorker = settingsDe(worker.args) as string
      const doOrquestrador = settingsDe(orquestrador.args) as string
      // Projeto sem liberadas: a lista toda. O worker segue com o gancho deste build e os segredos negados.
      expect(skillsDo(doWorker)).toEqual([...SKILLS_DESLIGADAS_POR_PADRAO])
      expect(scriptsDo(doWorker)[0]).toMatch(/\/gancho-[0-9a-f]{8}\.cjs$/)
      expect(JSON.parse(readFileSync(doWorker, 'utf8'))).toHaveProperty('permissions')
      // O orquestrador, com o gancho da geração, como antes, mais a chave.
      expect(skillsDo(doOrquestrador)).toEqual([...SKILLS_DESLIGADAS_POR_PADRAO])
      expect(scriptsDo(doOrquestrador)).toEqual([`${barra}/scripts/gancho.cjs`])
      expect(daGeracao).not.toContain(doWorker)
      expect(daGeracao).not.toContain(doOrquestrador)
      expect(daGeracao.map((a) => readFileSync(a, 'utf8'))).toEqual(antes)
      // O Marcus libera uma skill; o worker retomado abre com outro arquivo, sem ela na chave.
      m.projeto.skillsLiberadas = ['orcamento']
      s.controles.get(m.w)?.abrir()
      s.controles.get(m.w)?.sair(0)
      m.app.retomar(m.w)
      const retomado = settingsDe(s.abertos[s.abertos.length - 1].args) as string
      expect(retomado).not.toBe(doWorker)
      expect(skillsDo(retomado)).toHaveLength(21)
      expect(skillsDo(retomado)).not.toContain('orcamento')
      expect(log).toEqual([])
    })

    it('com as skills do projeto e a pasta da geração sem deixar gravar: as sessões abrem com os arquivos da geração, sem a chave, e a falha vai ao log', async () => {
      const log: string[] = []
      const { s, servico, pasta } = servicoAntigo(log, true)
      // A mesma geração deste build (sem cópia do gancho a gravar); o temporário de cada arquivo novo é uma pasta.
      writeFileSync(join(pasta, 'scripts', 'gancho.cjs'), readFileSync(GANCHO))
      const todas = [...SKILLS_DESLIGADAS_POR_PADRAO]
      mkdirSync(`${settingsDaGeracao(pasta, NODE, todas).arquivo}.${process.pid}.tmp`)
      mkdirSync(`${settingsDoWorkerDaGeracao(pasta, NODE, undefined, todas).arquivo}.${process.pid}.tmp`)
      await comWorker(undefined, { servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
      const [orquestrador, worker] = s.abertos
      expect(settingsDe(orquestrador.args)).toBe(settingsDaGeracao(pasta, NODE).arquivo)
      expect(settingsDe(worker.args)).toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
      expect(log).toHaveLength(2)
      for (const linha of log) expect(linha).toMatch(/com as skills do projeto .+ abre sem as skills desligadas$/)
    })

    it('o worker abre e é retomado com o gancho deste build, gravado na pasta da geração; o orquestrador fica com o gancho da geração', async () => {
      const log: string[] = []
      const { s, servico, pasta, barra } = servicoAntigo(log)
      const m = await comWorker(undefined, { servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
      const [orquestrador, worker] = s.abertos
      expect(worker.id).toBe(m.w)
      expect(worker.env).toMatchObject({ ORQ_APP_PAPEL: 'worker' })
      const doWorker = settingsDe(worker.args) as string
      expect(doWorker).not.toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
      const [gancho, ...outros] = scriptsDo(doWorker)
      expect(outros).toEqual([])
      expect(gancho?.startsWith(`${barra}/scripts/`)).toBe(true)
      expect(gancho).toMatch(/\/gancho-[0-9a-f]{8}\.cjs$/)
      expect(readFileSync(gancho as string)).toEqual(readFileSync(GANCHO))
      // O orquestrador, no mesmo serviço, segue com o settings da geração, que roda o gancho dela.
      expect(settingsDe(orquestrador.args)).toBe(settingsDaGeracao(pasta, NODE).arquivo)
      expect(scriptsDo(settingsDaGeracao(pasta, NODE).arquivo)).toEqual([`${barra}/scripts/gancho.cjs`])
      // Retomado, volta com o mesmo settings.
      s.controles.get(m.w)?.abrir()
      s.controles.get(m.w)?.sair(0)
      m.app.retomar(m.w)
      const retomado = s.abertos[s.abertos.length - 1]
      expect(retomado.id).toBe(m.w)
      expect(retomado.args[0]).toBe('--resume')
      expect(settingsDe(retomado.args)).toBe(doWorker)
      expect(log).toEqual([])
    })

    it('falha ao gravar o gancho: o worker abre mesmo assim, com o settings do worker da geração, e a falha vai ao log (D-003)', async () => {
      const log: string[] = []
      const { s, servico, pasta } = servicoAntigo(log)
      // O temporário da cópia do gancho é uma pasta: a gravação falha.
      mkdirSync(join(pasta, 'scripts', `gancho-${createHash('sha256').update(readFileSync(GANCHO)).digest('hex').slice(0, 8)}.cjs.${process.pid}.tmp`))
      const m = await comWorker(undefined, { servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
      const worker = s.abertos[1]
      expect(worker.id).toBe(m.w)
      expect(worker.env).toMatchObject({ ORQ_APP_PAPEL: 'worker' })
      expect(settingsDe(worker.args)).toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
      expect(log).toHaveLength(1)
      expect(log[0]).toMatch(/não gravei o gancho desta versão/)
    })

    it('sem o --settings dos workers na geração (a adoção não o gravou): o worker abre e é retomado com o settings comum da geração, nunca com um arquivo que não existe', async () => {
      const log: string[] = []
      const { s, servico, pasta } = servicoAntigo(log)
      // A mesma geração deste build, e a gravação do arquivo do worker na adoção falhou.
      writeFileSync(join(pasta, 'scripts', 'gancho.cjs'), readFileSync(GANCHO))
      rmSync(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
      const comum = settingsDaGeracao(pasta, NODE).arquivo
      const m = await comWorker(undefined, { servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
      const [orquestrador, worker] = s.abertos
      expect(worker.id).toBe(m.w)
      expect(worker.env).toMatchObject({ ORQ_APP_PAPEL: 'worker' })
      expect(settingsDe(worker.args)).toBe(comum)
      expect(existsSync(settingsDe(worker.args) as string)).toBe(true)
      expect(settingsDe(orquestrador.args)).toBe(comum)
      s.controles.get(m.w)?.abrir()
      s.controles.get(m.w)?.sair(0)
      m.app.retomar(m.w)
      expect(settingsDe(s.abertos[s.abertos.length - 1].args)).toBe(comum)
      expect(log).toHaveLength(2)
      for (const linha of log) expect(linha).toMatch(/o --settings dos workers não existe na geração do serviço/)
    })
  })

  it('reanexar ao abrir: mesmo processo, sem spawn nem --resume; tela inteira; sem ligação; estado pela tela na primeira volta (AT-S01, AT-S16)', async () => {
    const antes = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { servico: antes.servico } })
    const id = (await m.app.novaConversa(m.projeto, 'trabalho longo')).sessao
    // O app morre sem preparar a saída (Finalizar tarefa): o terminal segue no serviço.
    const depois = servicoFalso({ telas: { [id]: 'linha escrita com o app fechado\r\n─────\r\n❯ \r\n─────' } })
    const reaberto = await montar(undefined, undefined, undefined, { caminho: m.projeto.caminho, deps: { servico: depois.servico, conferencia: { situacao: 'ligado', lista: [noServico(id)] } } })
    expect(depois.reanexados).toEqual([id])
    expect(depois.abertos).toEqual([])
    expect(reaberto.processos).toEqual([])
    const sessao = reaberto.app.sessoes().find((s) => s.id === id)
    expect(sessao).toMatchObject({ encerrada: false, estado: 'working', estadoAproximado: true, retomada: { tipo: 'sem-ligacao', texto: TEXTO_SEM_LIGACAO } })
    expect((await reaberto.app.textoDaTela(id)).join('\n')).toContain('linha escrita com o app fechado')
    // A ligação morreu com o app anterior: nada de canal para este terminal.
    expect(reaberto.app.ambienteDoTerminal(id)).toBeNull()
    expect(await reaberto.app.atualizarAproximados()).toBe(true)
    expect(reaberto.app.sessoes().find((s) => s.id === id)?.estado).toBe('done')
    expect((await reaberto.app.retomarOQueEstavaAberto()).retomadas).toEqual([])
    reaberto.app.escrever(id, 'continua')
    expect(depois.controles.get(id)?.escritas).toEqual(['continua'])
    expect(gravadas(reaberto).find((r) => r.id === id)).toMatchObject({ viviaAoSair: true, estadoAoSair: null, encerradaEm: null })
  })

  it('worker que saiu com o app fora: encerrado com o código, aviso guardado ao orquestrador e o serviço esquece; o orquestrador é reanexado (AT-S07, M4)', async () => {
    const s = servicoFalso()
    const m = await comWorker(undefined, { servico: s.servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
    expect(s.abertos.map((c) => c.id)).toEqual([m.orq, m.w])
    const depois = servicoFalso({ telas: { [m.orq]: '❯ ' } })
    const reaberto = await montar(undefined, undefined, () => m.orq, {
      caminho: m.projeto.caminho,
      deps: { servico: depois.servico, conferencia: { situacao: 'ligado', lista: [noServico(m.orq), noServico(m.w, false, { codigo: 0 })] } }
    })
    expect(depois.reanexados).toEqual([m.orq])
    expect(depois.esquecidos).toEqual([m.w])
    expect(reaberto.app.sessoes().find((x) => x.id === m.w)).toMatchObject({ encerrada: true })
    expect(gravadas(reaberto).find((r) => r.id === m.w)).toMatchObject({ codigoSaida: 0, viviaAoSair: false })
    expect(guardados(m.projeto)).toEqual([expect.objectContaining({ tipo: 'worker-parou' })])
    expect((await reaberto.app.retomarOQueEstavaAberto()).retomadas).toEqual([])
  })

  it('subagentes do reanexado: o que não terminou fica "trabalhando" e passa a "terminou" pela reserva do fim (AT-S13, P8)', async () => {
    let deslocamento = 0
    const sid = '11111111-2222-4333-8444-555555555555'
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-sessoes-'))
    pastas.push(caminho)
    const transcricao = join(caminho, 'transcricoes', `${sid}.jsonl`)
    const subagents = join(caminho, 'transcricoes', sid, 'subagents')
    mkdirSync(subagents, { recursive: true })
    writeFileSync(transcricao, '')
    writeFileSync(join(subagents, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'general-purpose', description: 'em segundo plano' }))
    writeFileSync(join(subagents, 'agent-a2.meta.json'), JSON.stringify({ agentType: 'Explore', description: 'já foi', finished: true }))
    const s = servicoFalso()
    const m = await montar(undefined, () => Date.now() + deslocamento, undefined, {
      caminho,
      sessoesGravadas: (pasta) => [viva(pasta, { transcricao })],
      deps: { servico: s.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd')] } }
    })
    const subs = () => m.app.sessoes()[0].subagentes ?? []
    expect(subs().map((x) => [x.descricao, x.estado])).toEqual([
      ['em segundo plano', 'trabalhando'],
      ['já foi', 'terminou']
    ])
    writeFileSync(join(subagents, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'general-purpose', description: 'em segundo plano', finished: true }))
    deslocamento = 20_000
    expect(m.app.atualizarSubagentes()).toBe(true)
    expect(subs().map((x) => x.estado)).toEqual(['terminou', 'terminou'])
  })

  it('serviço inalcançável: nada é retomado sozinho e o Retomar da sessão que pode estar viva lá é recusado (AT-S06, M5)', async () => {
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (pasta) => [viva(pasta)], deps: { servico: s.servico, conferencia: { situacao: 'inalcancavel', lista: [] } } })
    expect(m.app.podeRetomar()).toBe(false)
    expect(m.app.sessoes()[0].retomada).toMatchObject({ tipo: 'nao-retomada', texto: expect.stringMatching(/não consegue falar/) })
    expect(await m.app.retomarOQueEstavaAberto()).toEqual({ retomadas: [], naoRetomadas: [] })
    expect(() => m.app.retomar('T-0000abcd')).toThrow(/não consegue falar/)
    expect([...m.processos, ...s.abertos]).toEqual([])
    // Tentar de novo: o serviço responde e não tem a sessão; a retomada volta a valer.
    await m.app.conferirServico({ situacao: 'ligado', lista: [] })
    expect(m.app.sessoes()[0].retomada ?? null).toBeNull()
    expect((await m.app.retomarOQueEstavaAberto()).retomadas).toEqual(['T-0000abcd'])
    expect(s.abertos[0].args.slice(0, 2)).toEqual(['--resume', '11111111-2222-4333-8444-555555555555'])
  })

  it('serviço de outro protocolo: a sessão viva lá fica "em outro serviço", não é retomada; encerrado o serviço antigo, volta por --resume (AT-S11, M8)', async () => {
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (pasta) => [viva(pasta)], deps: { servico: s.servico, conferencia: { situacao: 'nucleo', lista: [noServico('T-0000abcd')] } } })
    expect(m.app.sessoes()[0]).toMatchObject({ encerrada: true, retomada: { tipo: 'em-outro-servico' } })
    expect(m.app.plano()).toMatchObject({ emOutroServico: ['T-0000abcd'], podeRetomar: false })
    expect(() => m.app.retomar('T-0000abcd')).toThrow(/outra versão/)
    expect(await m.app.retomarOQueEstavaAberto()).toEqual({ retomadas: [], naoRetomadas: [] })
    expect(s.reanexados).toEqual([])
    await m.app.conferirServico({ situacao: 'ausente', lista: [] })
    expect(m.app.sessoes()[0].retomada ?? null).toBeNull()
    expect((await m.app.retomarOQueEstavaAberto()).retomadas).toEqual(['T-0000abcd'])
  })

  it('U4: os terminais vivos de cada lado, com título e quem trabalha, para o aviso antes de atualizar', async () => {
    const s = servicoFalso()
    let modo: 'servico' | 'app' = 'servico'
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico, ondeRodam: () => modo } })
    const noServico = (await m.app.novaConversa(m.projeto, 'no serviço')).sessao
    modo = 'app'
    const dentro = (await m.app.novaConversa(m.projeto, 'dentro do app')).sessao
    expect(m.app.terminaisVivos('servico').map((t) => t.id)).toEqual([noServico])
    expect(m.app.terminaisVivos('app')).toEqual([{ id: dentro, titulo: expect.any(String), trabalhando: true }])
    m.processos[0].sair(0)
    expect(m.app.terminaisVivos('app')).toEqual([])
  })

  it('U4, "Trocar para o serviço novo": os terminais do serviço saem com a marca de retomada, sem aviso, e voltam por --resume no serviço novo', async () => {
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico, ondeRodam: () => 'servico' } })
    const a = (await m.app.novaConversa(m.projeto, 'no serviço anterior')).sessao
    const sid = m.app.sessoes().find((x) => x.id === a)?.claudeSessionId
    expect(m.app.prepararTroca()).toEqual([a])
    expect(gravadas(m).find((r) => r.id === a)).toMatchObject({ viviaAoSair: true, estadoAoSair: 'working' })
    // encerrarTodos no serviço anterior: o processo sai.
    s.controles.get(a)?.sair(1)
    expect(m.app.sessoes().find((x) => x.id === a)).toMatchObject({ encerrada: true })
    expect(gravadas(m).find((r) => r.id === a)).toMatchObject({ viviaAoSair: true, codigoSaida: 1 })
    expect(m.app.sessoes().find((x) => x.id === a)?.retomada ?? null).toBeNull()
    // O serviço anterior se foi; o novo está no lugar: a sessão volta por --resume, uma só.
    await m.app.conferirServico({ situacao: 'ausente', lista: [] })
    expect((await m.app.retomarOQueEstavaAberto()).retomadas).toEqual([a])
    expect(s.abertos.at(-1)?.args.slice(0, 2)).toEqual(['--resume', sid])
    expect(s.abertos.filter((c) => c.id === a)).toHaveLength(2)
  })

  it('U4: a troca desfeita (o serviço anterior não saiu) deixa a saída do terminal como antes: encerrado de fato não volta sozinho', async () => {
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico, ondeRodam: () => 'servico' } })
    const a = (await m.app.novaConversa(m.projeto, 'no serviço anterior')).sessao
    m.app.prepararTroca()
    m.app.desfazerTroca()
    expect(gravadas(m).find((r) => r.id === a)).toMatchObject({ viviaAoSair: true, estadoAoSair: null })
    s.controles.get(a)?.sair(0)
    expect(gravadas(m).find((r) => r.id === a)).toMatchObject({ viviaAoSair: false })
  })

  it('serviço ausente (caiu, Windows reiniciou, catálogo de antes desta entrega): as marcadas voltam por --resume, como hoje (AT-S04, AT-S05, AT-S14, M13)', async () => {
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (pasta) => [viva(pasta, { viviaAoSair: true })], deps: { servico: s.servico, conferencia: { situacao: 'ausente', lista: [] } } })
    expect(m.app.sessoes()).toHaveLength(1)
    expect((await m.app.retomarOQueEstavaAberto()).retomadas).toEqual(['T-0000abcd'])
    expect(s.abertos.map((c) => c.args.slice(0, 2))).toEqual([['--resume', '11111111-2222-4333-8444-555555555555']])
    expect((await m.app.retomarOQueEstavaAberto()).retomadas).toEqual([])
  })

  it('vivo no serviço e o reanexo falha: a sessão não é retomada por cima (a invariante da Decisão 94)', async () => {
    const s = servicoFalso({ falharReanexo: true })
    const m = await montar(undefined, undefined, undefined, { sessoesGravadas: (pasta) => [viva(pasta)], deps: { servico: s.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd')] } } })
    expect(s.reanexados).toEqual(['T-0000abcd'])
    expect(m.app.sessoes()[0]).toMatchObject({ encerrada: true, retomada: { tipo: 'falhou' } })
    expect(() => m.app.retomar('T-0000abcd')).toThrow(/não conseguiu reanexá-la/)
    const resumo = await m.app.retomarOQueEstavaAberto()
    expect(resumo.retomadas).toEqual([])
    expect(s.abertos).toEqual([])
  })

  it('vivo no serviço sem registro no catálogo: órfão, não é encerrado nem mostrado', async () => {
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-00000fff')] } } })
    expect(m.app.plano()?.orfaos).toEqual(['T-00000fff'])
    expect(s.reanexados).toEqual([])
    expect(m.app.sessoes()).toEqual([])
  })

  it('preparar a saída marca quem está vivo sem matar ninguém; encerrar os do app deixa os do serviço vivos (Decisão 96)', async () => {
    const s = servicoFalso()
    let modo: 'servico' | 'app' = 'servico'
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico, ondeRodam: () => modo } })
    const remoto = (await m.app.novaConversa(m.projeto, 'no serviço')).sessao
    modo = 'app'
    const local = (await m.app.novaConversa(m.projeto, 'no app')).sessao
    m.app.prepararSaida()
    expect(gravadas(m).filter((r) => r.viviaAoSair).map((r) => r.id).sort()).toEqual([remoto, local].sort())
    expect(s.controles.get(remoto)?.mortos).toBe(0)
    expect(m.app.vivo(local)).toBe(true)
    m.app.encerrarOsDoApp()
    expect(m.app.vivo(local)).toBe(false)
    expect(m.app.vivo(remoto)).toBe(true)
    expect(s.controles.get(remoto)?.mortos).toBe(0)
    // Com a saída preparada, a marca de quem morreu com o app fica: volta na próxima abertura.
    expect(gravadas(m).find((r) => r.id === local)).toMatchObject({ viviaAoSair: true })
  })

  it('perder o contato com o serviço sem prova de queda: nada sai nem fica encerrado, e a retomada fica bloqueada nos dois modos (achado 2)', async () => {
    const s = servicoFalso()
    let modo: 'servico' | 'app' = 'servico'
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico, ondeRodam: () => modo } })
    const id = (await m.app.novaConversa(m.projeto, 'x')).sessao
    const sid = m.app.sessoes()[0].claudeSessionId as string
    m.app.aoPerderContatoComOServico([id])
    expect(m.app.sessoes()[0]).toMatchObject({ encerrada: false, retomada: { tipo: 'falhou', texto: expect.stringMatching(/perdeu o contato/) } })
    expect(gravadas(m)[0]).toMatchObject({ viviaAoSair: true, encerradaEm: null })
    expect(m.app.podeRetomar()).toBe(false)
    // Nos dois modos: nem o Retomar dela, nem outra sessão com a mesma conversa, nem a retomada ao abrir.
    for (const agora of ['servico', 'app'] as const) {
      modo = agora
      expect(() => m.app.retomar(id)).toThrow(/já está aberta/)
      expect(m.app.vivoComSessao(sid)).toBe(true)
      expect(await m.app.retomarOQueEstavaAberto()).toEqual({ retomadas: [], naoRetomadas: [] })
    }
    expect(m.processos).toEqual([])
    expect(s.abertos).toHaveLength(1)
    // O mesmo serviço volta a responder: a faixa sai e a retomada volta a valer.
    await m.app.conferirServico({ situacao: 'ligado', lista: [noServico(id)] })
    expect(m.app.sessoes()[0].retomada ?? null).toBeNull()
    expect(m.app.podeRetomar()).toBe(true)
  })

  it('aviso não é digitado antes de o processo abrir de fato no serviço; o relógio da abertura conta dali (achado 10)', async () => {
    let tempo = 1_000_000
    const s = servicoFalso()
    const m = await montar(undefined, () => tempo, undefined, { deps: { servico: s.servico } })
    const id = m.app.retomarConversa(m.projeto, 'C-aaaaaa', '11111111-2222-4333-8444-555555555555')
    const c = s.controles.get(id) as Controle
    // O serviço demora a subir (primeira cópia): muito mais que os 8 s da abertura sem ganchos.
    tempo += 60_000
    c.produzir('❯ ')
    await expect(m.app.digitarAviso(id, 'aviso')).rejects.toThrow(/ainda está abrindo/)
    expect(m.app.sessoes()[0].estadoAproximado).toBe(false)
    c.abrir()
    await expect(m.app.digitarAviso(id, 'aviso')).rejects.toThrow(/ainda está abrindo/)
    tempo += 9_000
    c.produzir('')
    await m.app.digitarAviso(id, 'aviso')
    expect(c.escritas).toEqual(['aviso', '\r'])
  })

  it('agentes trabalhando dentro do app contam para a pergunta do "Reiniciar"; os do serviço, não (item 18)', async () => {
    const s = servicoFalso()
    let modo: 'servico' | 'app' = 'servico'
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico, ondeRodam: () => modo } })
    await m.app.novaConversa(m.projeto, 'no serviço')
    expect([m.app.trabalhando(), m.app.trabalhandoDentroDoApp()]).toEqual([1, 0])
    modo = 'app'
    await m.app.novaConversa(m.projeto, 'dentro do app')
    expect([m.app.trabalhando(), m.app.trabalhandoDentroDoApp()]).toEqual([2, 1])
  })

  it('Retomar recusa a conversa que está viva em outro terminal (mesmo claudeSessionId), no app ou no serviço', async () => {
    const sid = '11111111-2222-4333-8444-555555555555'
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, {
      sessoesGravadas: (pasta) => [viva(pasta, { id: 'T-0000aaaa', viviaAoSair: false, encerradaEm: '2026-11-25T10:00:00.000Z' }), viva(pasta, { id: 'T-0000bbbb', viviaAoSair: false, encerradaEm: '2026-11-25T10:00:00.000Z' })],
      deps: { servico: s.servico }
    })
    m.app.retomar('T-0000aaaa')
    expect(s.abertos.map((c) => c.args.slice(0, 2))).toEqual([['--resume', sid]])
    expect(() => m.app.retomar('T-0000bbbb')).toThrow(/a mesma conversa já está aberta em outro terminal/)
    expect(s.abertos).toHaveLength(1)
    // Viva no serviço sem estar ligada ao app (reanexo que falhou): também conta.
    const fora = servicoFalso({ falharReanexo: true })
    const r = await montar(undefined, undefined, undefined, {
      caminho: m.projeto.caminho,
      deps: { servico: fora.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000aaaa')] } }
    })
    expect(() => r.app.retomar('T-0000bbbb')).toThrow(/a mesma conversa já está aberta em outro terminal/)
    expect(fora.abertos).toEqual([])
  })

  it('o serviço cai com o app aberto: a sessão fica encerrada com -1 e o motivo, sem retomar sozinha (pergunta 3 do DEFINE)', async () => {
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico } })
    const id = (await m.app.novaConversa(m.projeto, 'x')).sessao
    s.controles.get(id)?.sair(-1)
    m.app.aoCairOServico([id])
    expect(m.app.sessoes()[0]).toMatchObject({ encerrada: true, retomada: { tipo: 'falhou' } })
    expect(m.app.sessoes()[0].retomada?.texto).toMatch(/serviço de terminais caiu/)
    expect(gravadas(m)[0]).toMatchObject({ codigoSaida: -1, viviaAoSair: false })
    // O Retomar reabre no serviço (um novo, quando o app o subir).
    m.app.retomar(id)
    expect(s.abertos).toHaveLength(2)
  })

  // ---- onda 2: o canal do serviço (Decisões 98 a 100, AT-S17 a AT-S25) ----

  let seq = 0
  const doCanal = (terminal: string, evento: Record<string, unknown>): EventoDoCanalParaOApp => ({ t: 'canal', seq: ++seq, terminal, tipo: 'gancho', corpo: { tipo: 'gancho', terminal, evento } })
  const comandoDoCanal = (terminal: string, corpo: Record<string, unknown>, recebidoEm = Date.now()): EventoDoCanalParaOApp => ({ t: 'comando', seq: ++seq, terminal, corpo: { tipo: 'worker', terminal, ...corpo }, recebidoEm })
  const volta = () => new Promise((r) => setTimeout(r, 0))
  const vinculoDe = (m: { projeto: Projeto }): VinculoDoOrquestrador => ({ projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho })

  it('terminal novo com o canal do serviço: ao abrir passa à ligação "servico", com o ambiente do serviço; a ficha do canal do app deixa de valer (Decisão 98, AT-S23)', async () => {
    const s = servicoFalso({ canal: true })
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico } })
    const id = (await m.app.novaConversa(m.projeto, 'x')).sessao
    const c = s.controles.get(id) as Controle
    // No pedido vai o canal do app; o serviço com a capacidade põe o dele por cima (cliente.test e servidor.test).
    const doApp = m.app.ambienteDoTerminal(id) as Record<string, string>
    expect(c.env).toMatchObject(doApp)
    c.abrir()
    expect(m.app.ambienteDoTerminal(id)).toEqual({ ORQ_APP_CANAL: CANAL_DO_SERVICO, ORQ_APP_TERMINAL: id, ORQ_APP_FICHA: `ficha-${id}` })
    expect(await enviar(doApp.ORQ_APP_CANAL, { tipo: 'gancho', terminal: id, ficha: doApp.ORQ_APP_FICHA, evento: { hook_event_name: 'Stop' } })).toEqual({ ok: false, motivo: 'ficha desconhecida' })
    expect(m.app.sessoes()[0].estado).toBe('working')
    // O gancho pelo canal do serviço chega às mesmas funções.
    await m.app.conferirServico({ situacao: 'ligado', lista: [noServico(id, true, { canal: true })] })
    s.emitir(doCanal(id, { hook_event_name: 'Stop', last_assistant_message: 'pronto' }))
    expect(m.app.sessoes()[0]).toMatchObject({ estado: 'done', ultimaMensagem: 'pronto' })
    await volta()
    expect(s.confirmados.at(-1)).toBe(seq)
  })

  it('serviço sem a capacidade (onda 1) adotado pelo app da onda 2: o terminal novo fica com o canal do app (M22, AT-S25)', async () => {
    const s = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico } })
    const id = (await m.app.novaConversa(m.projeto, 'x')).sessao
    s.controles.get(id)?.abrir()
    const env = m.app.ambienteDoTerminal(id) as Record<string, string>
    expect(env.ORQ_APP_CANAL).not.toBe(CANAL_DO_SERVICO)
    expect(await gancho(m.app, id, { hook_event_name: 'Stop' })).toEqual({ ok: true })
    expect(m.app.sessoes()[0].estado).toBe('done')
  })

  it('reanexado com o canal do serviço: sem a faixa "sem ligação", estado pelos ganchos, e um redesenho da tela não vira "trabalhando" (M15, teste da U1)', async () => {
    const s = servicoFalso({ canal: true, telas: { 'T-0000abcd': '────────────\r\n❯ \r\n────────────' } })
    const m = await montar(undefined, undefined, undefined, {
      sessoesGravadas: (pasta) => [viva(pasta, { estado: 'done' })],
      deps: { servico: s.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd', true, { canal: true })] } }
    })
    expect(m.app.sessoes()[0]).toMatchObject({ encerrada: false, estado: 'done', estadoAproximado: false })
    expect(m.app.sessoes()[0].retomada ?? null).toBeNull()
    await volta()
    expect(m.app.ambienteDoTerminal('T-0000abcd')).toEqual({ ORQ_APP_CANAL: CANAL_DO_SERVICO, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: 'ficha-T-0000abcd' })
    // O app redesenha a tela (anexar a janela): saída recente, sem rodapé de trabalho. Com ganchos, parado continua parado.
    s.controles.get('T-0000abcd')?.produzir('\x1b[2J\x1b[H────────────\r\n❯ \r\n────────────')
    expect(await m.app.atualizarAproximados()).toBe(false)
    expect(m.app.sessoes()[0].estado).toBe('done')
    // Sem o canal (nasceu num serviço da onda 1), o mesmo redesenho vira "trabalhando": é o passageiro que a U1 viu.
    const sem = servicoFalso({ telas: { 'T-0000abcd': '❯ ' } })
    const r = await montar(undefined, undefined, undefined, { caminho: m.projeto.caminho, deps: { servico: sem.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd')] } } })
    expect(r.app.sessoes()[0].retomada).toMatchObject({ tipo: 'sem-ligacao' })
    sem.controles.get('T-0000abcd')?.produzir('\x1b[2J\x1b[H❯ ')
    await r.app.atualizarAproximados()
    expect(r.app.sessoes()[0].estado).toBe('working')
  })

  it('ordem ao voltar: o Stop guardado do worker que saiu com o app fora vale antes da saída, com a última mensagem e um aviso só (AT-S18, AT-S19, SC7)', async () => {
    const s = servicoFalso({ canal: true })
    const m = await comWorker(undefined, { servico: s.servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
    const depois = servicoFalso({ canal: true, telas: { [m.orq]: '────────────\r\n❯ \r\n────────────' } })
    // Com o app fora: o worker terminou o turno (Stop) e o processo dele saiu; o orquestrador começou e terminou um turno.
    depois.guardar(doCanal(m.w, { hook_event_name: 'Stop', last_assistant_message: 'importação concluída' }))
    depois.guardar(doCanal(m.orq, { hook_event_name: 'UserPromptSubmit' }))
    depois.guardar(doCanal(m.w, { hook_event_name: 'SessionEnd' }))
    depois.guardar(doCanal(m.orq, { hook_event_name: 'Stop', last_assistant_message: 'esperando o worker' }))
    const ultimo = seq
    const reaberto = await montar(undefined, undefined, () => m.orq, {
      caminho: m.projeto.caminho,
      deps: { servico: depois.servico, conferencia: { situacao: 'ligado', lista: [noServico(m.orq, true, { canal: true }), noServico(m.w, false, { codigo: 0, canal: true })] } }
    })
    expect(depois.reanexados).toEqual([m.orq])
    expect(depois.esquecidos).toEqual([m.w])
    const worker = reaberto.app.sessoes().find((x) => x.id === m.w)
    expect(worker).toMatchObject({ encerrada: true, ultimaMensagem: 'importação concluída' })
    expect(gravadas(reaberto).find((r) => r.id === m.w)).toMatchObject({ codigoSaida: 0, viviaAoSair: false })
    // O aviso de "parou" saiu uma vez (do Stop), não de novo na saída do processo.
    expect(guardados(m.projeto)).toEqual([expect.objectContaining({ tipo: 'worker-parou', texto: m.aviso })])
    expect(reaberto.eventos.filter(([, e]) => e.tipo === 'worker-terminou' && e.workerApp === m.w)).toHaveLength(1)
    expect(reaberto.app.sessoes().find((x) => x.id === m.orq)).toMatchObject({ encerrada: false, estado: 'done', ultimaMensagem: 'esperando o worker', estadoAproximado: false })
    expect(reaberto.app.sessoes().find((x) => x.id === m.orq)?.retomada ?? null).toBeNull()
    await volta()
    expect(depois.confirmados).toContain(ultimo)
    expect((await reaberto.app.retomarOQueEstavaAberto()).retomadas).toEqual([])
  })

  it('worker esperar segurado com o app fora: o Stop dele não gera aviso; o esperar é atendido depois de liberar, com o estado certo (AT-S17, SC8)', async () => {
    const s = servicoFalso({ canal: true })
    const m = await comWorker(undefined, { servico: s.servico }, (orq, d) => s.controles.get(orq)?.produzir(d))
    const depois = servicoFalso({ canal: true, telas: { [m.orq]: '❯ ' } })
    const esperar = comandoDoCanal(m.orq, { comando: 'esperar', id: m.w, limite: 540 }, Date.now() - 30_000)
    depois.guardar(esperar)
    depois.guardar(doCanal(m.w, { hook_event_name: 'Stop', last_assistant_message: 'pronto' }))
    const reaberto = await montar((t, k) => (t === m.orq && k === 'importar' ? vinculoDe(m) : null), undefined, () => m.orq, {
      caminho: m.projeto.caminho,
      deps: { servico: depois.servico, conferencia: { situacao: 'ligado', lista: [noServico(m.orq, true, { canal: true }), noServico(m.w, true, { canal: true })] } }
    })
    expect(reaberto.app.sessoes().find((x) => x.id === m.w)).toMatchObject({ encerrada: false, estado: 'done' })
    expect(guardados(m.projeto)).toEqual([])
    // Antes de liberar (o motor ainda não tem o retrato), nada é respondido.
    await volta()
    expect(depois.respostas).toEqual([])
    reaberto.app.liberarComandos()
    for (let i = 0; i < 20 && !depois.respostas.length; i += 1) await volta()
    expect(depois.respostas).toEqual([[esperar.seq, { ok: true, resultado: expect.objectContaining({ id: m.w, estado: 'done', ultimaMensagem: 'pronto', esgotou: false }) }]])
  })

  it('subagentes do reanexado com o canal: os ganchos guardados não duplicam o que veio da transcrição e fecham o que terminou (A-S12, AT-S19)', async () => {
    const sid = '11111111-2222-4333-8444-555555555555'
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-sessoes-'))
    pastas.push(caminho)
    const transcricao = join(caminho, 'transcricoes', `${sid}.jsonl`)
    const subagents = join(caminho, 'transcricoes', sid, 'subagents')
    mkdirSync(subagents, { recursive: true })
    writeFileSync(transcricao, '')
    writeFileSync(join(subagents, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'general-purpose', description: 'em segundo plano' }))
    const s = servicoFalso({ canal: true })
    s.guardar(doCanal('T-0000abcd', { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'general-purpose' }))
    s.guardar(doCanal('T-0000abcd', { hook_event_name: 'SubagentStart', agent_id: 'a2', agent_type: 'Explore' }))
    s.guardar(doCanal('T-0000abcd', { hook_event_name: 'SubagentStop', agent_id: 'a1', agent_type: 'general-purpose' }))
    const m = await montar(undefined, undefined, undefined, {
      caminho,
      sessoesGravadas: (pasta) => [viva(pasta, { transcricao })],
      deps: { servico: s.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd', true, { canal: true })] } }
    })
    expect((m.app.sessoes()[0].subagentes ?? []).map((x) => [x.id, x.estado])).toEqual([
      ['a1', 'terminou'],
      ['a2', 'trabalhando']
    ])
  })

  it('a fila do serviço encheu (eventos perdidos): o estado do terminal vem da tela e os subagentes, da transcrição', async () => {
    const s = servicoFalso({ canal: true, telas: { 'T-0000abcd': 'trabalhando\r\n✻ Imagining… (esc to interrupt)' } })
    s.perder({ 'T-0000abcd': 12 })
    const m = await montar(undefined, undefined, undefined, {
      sessoesGravadas: (pasta) => [viva(pasta, { estado: 'done' })],
      deps: { servico: s.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd', true, { canal: true })] } }
    })
    for (let i = 0; i < 20 && m.app.sessoes()[0].estado !== 'working'; i += 1) await volta()
    expect(m.app.sessoes()[0].estado).toBe('working')
  })

  it('aviso pelo serviço: texto e Enter numa operação só (digitarLinha); o rascunho vai ao log antes de limpar e volta pelo serviço (Decisão 100, AT-S24)', async () => {
    const logs: string[] = []
    const s = servicoFalso({ canal: true, digitarLinha: true, telas: { 'T-0000abcd': '\x1b[2J\x1b[H────────────\r\n❯ meu rascunho\r\n────────────' } })
    const m = await montar(undefined, undefined, undefined, {
      sessoesGravadas: (pasta) => [viva(pasta, { estado: 'done' })],
      deps: { servico: s.servico, log: (l) => void logs.push(l), conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd', true, { canal: true })] } }
    })
    const c = s.controles.get('T-0000abcd') as Controle
    c.aoEscrever = (d) => {
      if (d === LIMPAR_CAMPO) c.produzir('\x1b[2J\x1b[H────────────\r\n❯ \r\n────────────')
    }
    await m.app.digitarAviso('T-0000abcd', 'Worker T-1 parou.')
    // Só a limpeza do campo sai do app; o aviso e o rascunho vão inteiros pelo serviço.
    expect(c.escritas).toEqual([LIMPAR_CAMPO])
    expect(c.linhas).toEqual([['Worker T-1 parou.', 'meu rascunho']])
    expect(logs.findIndex((l) => l.includes('rascunho do campo guardado antes do aviso: meu rascunho'))).toBeGreaterThanOrEqual(0)
    expect(m.app.sessoes()[0].estado).toBe('working')
    // Sem a capacidade, a sequência de sempre, pelo app.
    const sem = servicoFalso({ canal: true, telas: { 'T-0000abcd': '────────────\r\n❯ \r\n────────────' } })
    const r = await montar(undefined, undefined, undefined, { caminho: m.projeto.caminho, deps: { servico: sem.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd', true, { canal: true })] } } })
    sem.emitir(doCanal('T-0000abcd', { hook_event_name: 'Stop' }))
    await r.app.digitarAviso('T-0000abcd', 'aviso')
    expect(sem.controles.get('T-0000abcd')?.escritas).toEqual(['aviso', '\r'])
  })

  it('o serviço cai com o app aberto e o Retomar sobe outro, que numera do 1: os ganchos dele são aplicados e confirmados a ele (revisão da U2, achado 1)', async () => {
    const s = servicoFalso({ canal: true })
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico } })
    const id = (await m.app.novaConversa(m.projeto, 'x')).sessao
    s.controles.get(id)?.abrir()
    // O serviço 1 numerou até 5.
    for (let i = 1; i <= 5; i += 1) s.emitir({ t: 'canal', seq: i, terminal: id, tipo: 'gancho', corpo: { evento: { hook_event_name: 'PreToolUse' } } })
    s.emitir({ t: 'canal', seq: 6, terminal: id, tipo: 'gancho', corpo: { evento: { hook_event_name: 'Stop', last_assistant_message: 'antes da queda' } } })
    await volta()
    expect(m.app.sessoes()[0]).toMatchObject({ estado: 'done', ultimaMensagem: 'antes da queda' })
    // O serviço caiu (provado) e o Retomar abre num serviço novo.
    s.controles.get(id)?.sair(-1)
    m.app.aoCairOServico([id])
    m.app.retomar(id)
    s.trocar('servico-falso:2')
    s.controles.get(id)?.abrir()
    s.emitir({ t: 'canal', seq: 1, terminal: id, tipo: 'gancho', corpo: { evento: { hook_event_name: 'UserPromptSubmit' } } })
    expect(m.app.sessoes()[0].estado).toBe('working')
    s.emitir({ t: 'canal', seq: 2, terminal: id, tipo: 'gancho', corpo: { evento: { hook_event_name: 'Stop', last_assistant_message: 'depois da troca' } } })
    await volta()
    expect(m.app.sessoes()[0]).toMatchObject({ estado: 'done', ultimaMensagem: 'depois da troca' })
    expect(s.confirmadosPorServico.at(-1)).toEqual(['servico-falso:2', 2])
  })

  it('um Stop pelo canal do serviço vai ao disco antes de ser confirmado: o serviço só descarta o que o catálogo já tem (revisão da U2, achado 4)', async () => {
    const s = servicoFalso({ canal: true })
    const m = await montar(undefined, undefined, undefined, { deps: { servico: s.servico } })
    const id = (await m.app.novaConversa(m.projeto, 'x')).sessao
    s.controles.get(id)?.abrir()
    s.emitir({ t: 'canal', seq: 1, terminal: id, tipo: 'gancho', corpo: { evento: { hook_event_name: 'Stop', last_assistant_message: 'turno concluído' } } })
    // A gravação comum do catálogo espera 500 ms; a confirmação sai na mesma volta, já com o arquivo gravado.
    await volta()
    expect(s.confirmados.at(-1)).toBe(1)
    expect(gravadas(m).find((r) => r.id === id)).toMatchObject({ ultimaMensagem: 'turno concluído', estado: 'done' })
  })

  it('o digitarLinha saiu e a confirmação não chegou: o aviso conta como entregue e não é digitado de novo; o que não saiu volta a esperar (revisão da U2, achado 5)', async () => {
    const logs: string[] = []
    let falha: Error | null = Object.assign(new Error('a conexão com o serviço de terminais caiu'), { semConfirmacao: true })
    const s = servicoFalso({ canal: true, digitarLinha: true, falhaDaLinha: () => falha, telas: { 'T-0000abcd': '────────────\r\n❯ \r\n────────────' } })
    const m = await montar(undefined, undefined, undefined, {
      sessoesGravadas: (pasta) => [viva(pasta, { estado: 'done' })],
      deps: { servico: s.servico, log: (l) => void logs.push(l), conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd', true, { canal: true })] } }
    })
    const c = s.controles.get('T-0000abcd') as Controle
    // O serviço recebeu e termina a sequência: para o app o aviso saiu (o motor o marca como entregue e não repete).
    await m.app.digitarAviso('T-0000abcd', 'Worker T-1 parou.')
    expect(c.linhas).toEqual([['Worker T-1 parou.', undefined]])
    expect(logs.some((l) => l.includes('conta como entregue'))).toBe(true)
    // Sem conexão (nada saiu): o aviso volta a esperar, para sair na próxima volta.
    falha = new Error('sem conexão com o serviço de terminais; nada foi digitado')
    s.emitir(doCanal('T-0000abcd', { hook_event_name: 'Stop' }))
    await expect(m.app.digitarAviso('T-0000abcd', 'Outro aviso.')).rejects.toThrow(/nada foi digitado/)
    expect(c.linhas).toHaveLength(1)
  })

  it('o digitarLinha recusou e nada foi digitado: o orquestrador volta a parado, e o aviso guardado sai no ciclo seguinte (envio-pelo-chat-nao-chega-ao-agente)', async () => {
    let falha: Error | null = new Error('sem conexão com o serviço de terminais; nada foi digitado')
    const s = servicoFalso({ canal: true, digitarLinha: true, falhaDaLinha: () => falha, telas: { 'T-0000abcd': '────────────\r\n❯ \r\n────────────' } })
    const m = await montar(undefined, undefined, undefined, {
      sessoesGravadas: (pasta) => [viva(pasta, { estado: 'done' })],
      deps: { servico: s.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd', true, { canal: true })] } }
    })
    const c = s.controles.get('T-0000abcd') as Controle
    s.emitir(doCanal('T-0000abcd', { hook_event_name: 'Stop' }))
    await volta()
    expect(m.app.sessoes()[0].estado).toBe('done')
    await expect(m.app.digitarAviso('T-0000abcd', 'Worker T-1 parou.')).rejects.toThrow(/nada foi digitado/)
    expect(c.linhas).toEqual([])
    // Nada chegou ao terminal: nenhum UserPromptSubmit nem Stop vai chegar. Preso em "trabalhando", o orquestrador
    // ficava parado na tela e o motor não tentava mais o aviso guardado (só tenta com ele parado).
    expect(m.app.sessoes()[0].estado).toBe('done')
    falha = null
    await m.app.digitarAviso('T-0000abcd', 'Worker T-1 parou.')
    expect(c.linhas).toEqual([['Worker T-1 parou.', undefined]])
    expect(m.app.sessoes()[0].estado).toBe('working')
  })

  it('mensagem do chat que o serviço recusou sem digitar: não entregue, com o motivo, e a sessão segue parada para os avisos', async () => {
    let falha: Error | null = new Error('sem conexão com o serviço de terminais; nada foi digitado')
    const s = servicoFalso({ canal: true, digitarLinha: true, falhaDaLinha: () => falha, telas: { 'T-0000abcd': '────────────\r\n❯ \r\n────────────' } })
    const m = await montar(undefined, undefined, undefined, {
      sessoesGravadas: (pasta) => [viva(pasta, { estado: 'done' })],
      deps: { servico: s.servico, conferencia: { situacao: 'ligado', lista: [noServico('T-0000abcd', true, { canal: true })] } }
    })
    const c = s.controles.get('T-0000abcd') as Controle
    s.emitir(doCanal('T-0000abcd', { hook_event_name: 'Stop' }))
    await volta()
    expect(await m.app.enviarMensagem('T-0000abcd', 'continue', [])).toEqual({ situacao: 'nao-entregue', motivo: expect.stringMatching(/nada foi digitado/) })
    expect(m.app.sessoes()[0].estado).toBe('done')
    falha = null
    expect(await m.app.enviarMensagem('T-0000abcd', 'continue', [])).toEqual({ situacao: 'entregue', motivo: null })
    expect(c.linhas).toEqual([['continue', undefined]])
  })
  it('M4: sessão de Tarefa viva no serviço depois de o app cair; reanexada na volta, continua sem a marca de "voltar sozinha" (a execução a encerra)', async () => {
    const antes = servicoFalso()
    const m = await montar(undefined, undefined, undefined, { deps: { servico: antes.servico } })
    const programada = { id: 'P-0a1b2c', nome: 'Somar', pedido: 'Some 2 e 3', projetoId: 'r1', horario: '0 8 * * *', gasto: 'economico', ativa: true, computerUse: false, apps: [], atalhosDeSistema: false, tempoMaximoMin: 30, criadaEm: '2026-12-09T10:00:00.000Z', origem: 'marcus', conferidoAte: '2026-12-09T10:00:00.000Z', disparos: [] } as unknown as Parameters<SessoesDoApp['abrirTarefa']>[0]
    const disparo = { id: 'E-0a1b2c3d', previstoPara: '2026-12-09T11:00:00.000Z', inicio: '2026-12-09T11:00:00.000Z', fim: null, estado: 'rodando', atrasoMin: 0, motivo: null, resumo: null, sessao: null } as Parameters<SessoesDoApp['abrirTarefa']>[1]
    const id = m.app.abrirTarefa(programada, disparo)
    const depois = servicoFalso()
    const reaberto = await montar(undefined, undefined, undefined, { caminho: m.projeto.caminho, deps: { servico: depois.servico, conferencia: { situacao: 'ligado', lista: [noServico(id)] } } })
    expect(depois.reanexados).toEqual([id])
    expect(reaberto.app.situacaoDaTarefa(id)).toMatchObject({ viva: true, digitou: false })
    expect(gravadas(reaberto).find((r) => r.id === id)).toMatchObject({ papel: 'tarefa', viviaAoSair: false, encerradaEm: null })
    // Uma segunda saída do app também não a marca.
    reaberto.app.prepararSaida()
    expect(gravadas(reaberto).find((r) => r.id === id)?.viviaAoSair).toBe(false)
  })
})

describe('mensagem do chat no terminal da sessão do app', () => {
  const caixa = (campo: string) => ['● resposta anterior', '─'.repeat(40), `❯ ${campo}`, '─'.repeat(40), '  ? for shortcuts']

  it('campo vazio recebe; agente trabalhando também (o Claude Code põe na fila)', () => {
    expect(impedimentoDaMensagem(caixa(''), true)).toBeNull()
    expect(impedimentoDaMensagem(['✻ Pensando… (esc to interrupt)', ...caixa('')], true)).toBeNull()
  })

  it('não digita por cima de rascunho do Marcus, de menu aberto nem antes de o campo aparecer', () => {
    expect(impedimentoDaMensagem(caixa('meio escrito'), true)).toMatch(/texto digitado no campo/)
    expect(impedimentoDaMensagem(['Do you want to proceed?', '❯ 1. Yes', '  2. No', 'Esc to cancel'], true)).toMatch(/pedido esperando você/)
    expect(impedimentoDaMensagem(['carregando…'], true)).toMatch(/ainda não apareceu/)
    // O texto em apagado (sugestão do Claude Code) não é rascunho.
    expect(impedimentoDaMensagem(caixa('sugestão'), true, caixa(''))).toBeNull()
  })
})

describe('diário das esperas dos avisos: a tela que contou, sem o rascunho do Marcus (envio-pelo-chat-nao-chega-ao-agente)', () => {
  const regua = '─'.repeat(40)

  it('o texto do campo vira "[rascunho omitido]", com as linhas de continuação; a sugestão em apagado fica', () => {
    const fim = ['● resposta anterior', '', '✻ Crunched for 3s · done 11:53', regua]
    expect(telaSemRascunho([...fim, '❯ meu texto secreto', regua, '  ⏵⏵ auto mode on'])).toEqual([...fim.filter(Boolean), '❯ [rascunho omitido]', regua, '  ⏵⏵ auto mode on'])
    // Várias linhas: todas as da caixa saem, até a régua de baixo.
    expect(telaSemRascunho([...fim, '❯ primeira linha', '  segunda linha secreta', regua, '  ? for shortcuts'])).toEqual([...fim.filter(Boolean), '❯ [rascunho omitido]', regua, '  ? for shortcuts'])
    // Sugestão em apagado (sem ela, a linha "sem apagado" fica vazia no campo): não é do Marcus.
    expect(telaSemRascunho([...fim, '❯ vai com a opção 1', regua], [...fim, '❯', regua])).toEqual([...fim.filter(Boolean), '❯ vai com a opção 1', regua])
    // Campo vazio e tela sem campo: como estão, só as linhas com texto, no máximo 15.
    expect(telaSemRascunho([...fim, '❯ ', regua])).toEqual([...fim.filter(Boolean), '❯', regua])
    const longa = Array.from({ length: 40 }, (_, i) => `linha ${i}`)
    expect(telaSemRascunho(longa)).toEqual(longa.slice(-15))
  })

  it('recusa pela tela: o diário recebe o estado e a tela que a conferência leu, sem o rascunho; sem tentativa, a tela de agora', async () => {
    const m = await comWorker()
    const telaComRascunho = ['\x1b[2J\x1b[H● pronto', regua, '❯ primeira linha do Marcus', '  segunda linha do Marcus', regua, '  ⏵⏵ auto mode on'].join('\r\n')
    m.processos[0].produzir(telaComRascunho)
    await expect(m.app.digitarAviso(m.orq, m.aviso)).rejects.toThrow(/mais de uma linha/)
    // A tela muda depois da recusa: o diário grava a que contou.
    m.processos[0].produzir(`\x1b[2J\x1b[H● outra coisa\r\n${regua}\r\n❯ \r\n${regua}`)
    const r = await m.app.retratoParaODiario(m.orq)
    expect(r).toEqual({ estado: 'done', tela: ['● pronto', regua, '❯ [rascunho omitido]', regua, '  ⏵⏵ auto mode on'] })
    expect(JSON.stringify(r)).not.toMatch(/Marcus/)
    expect(await m.app.retratoParaODiario('T-inexistente')).toEqual({ estado: null, tela: null })
    // O laço nem tentou (nenhuma conferência de aviso neste terminal): vale a tela de agora.
    const n = await comWorker()
    n.processos[0].produzir(`\x1b[2J\x1b[H✻ Pensando… (esc to interrupt)\r\n${regua}\r\n❯ \r\n${regua}`)
    expect(await n.app.retratoParaODiario(n.orq)).toEqual({ estado: 'done', tela: ['✻ Pensando… (esc to interrupt)', regua, '❯', regua] })
  })
})

describe('linha do claude no PC preparado do modo escritório (U3, Decisões 142 e 143)', () => {
  /** Os extras de hoje de quem usa bypass e modo forçado, mais um que fica. */
  const EXTRAS = ['--dangerously-skip-permissions', '--permission-mode', 'auto', '--verbose']
  const PREPARADO = { pessoa: 'pessoa-a', pastaBase: 'Z:\\projetos' }
  const REGRA_B = 'Read(//z/projetos/pessoa-b/**)'
  const REGRA_C = 'Read(//z/projetos/pessoa-c/**)'
  const WORKER_NA_WORKTREE = { caminho: 'C:\\repo\\.claude\\worktrees\\T-0000000b', branch: 'orq/T-0000000b', repo: 'C:\\repo' }
  const g = (p: string, ...a: string[]) => execFileSync('git', ['-C', p, ...a], { windowsHide: true, encoding: 'utf8' }).trim()
  const settingsDe = (args: string[]) => args[args.indexOf('--settings') + 1]
  const lerSettings = (arquivo: string) => readFileSync(arquivo, 'utf8')

  /** O projeto num repositório git de verdade, com a worktree de uma conversa criada como o app cria. */
  async function projetoComConversa() {
    const caminho = mkdtempSync(join(tmpdir(), 'orq-escritorio-linha-'))
    pastas.push(caminho)
    g(caminho, 'init', '-q', '-b', 'main')
    g(caminho, '-c', 'user.email=t@e.invalid', '-c', 'user.name=T', 'commit', '-q', '--allow-empty', '-m', 'inicio')
    const conversa = await criarConversaNaBranch(caminho, 'C-abc123', () => undefined)
    if (!conversa) throw new Error('a worktree da conversa não foi criada')
    return { caminho, conversa }
  }

  /** Quatro sessões encerradas: orquestrador na worktree da conversa, orquestrador sem worktree, worker numa worktree e conversa. */
  function registros(caminho: string, conversa: NonNullable<Awaited<ReturnType<typeof criarConversaNaBranch>>>) {
    const base = (id: string, n: number, mudanca: Record<string, unknown>) => ({
      id,
      agente: 'claude',
      papel: 'conversa',
      projetoId: 'r1',
      projeto: 'projeto',
      pasta: caminho,
      claudeSessionId: `11111111-2222-4333-8444-00000000000${n}`,
      sessoesAnteriores: [],
      transcricao: null,
      titulo: id,
      task: null,
      conversa: null,
      orquestrador: null,
      worktree: null,
      estado: 'done',
      ultimaMensagem: null,
      criadaEm: '2026-12-01T10:00:00.000Z',
      atualizadaEm: '2026-12-01T10:05:00.000Z',
      encerradaEm: '2026-12-01T10:05:00.000Z',
      codigoSaida: 0,
      ...mudanca
    })
    return [
      base('T-0000000a', 1, { papel: 'orquestrador', conversa: 'C-abc123', pasta: conversa.worktree, worktree: conversa.catalogo }),
      base('T-0000000c', 2, { papel: 'orquestrador' }),
      base('T-0000000b', 3, { papel: 'worker', task: 'importar', orquestrador: 'T-0000000a', worktree: WORKER_NA_WORKTREE }),
      base('T-0000000d', 4, {})
    ]
  }
  const IDS = ['T-0000000a', 'T-0000000c', 'T-0000000b', 'T-0000000d']

  /** Abre o app no projeto e retoma as quatro sessões; devolve a linha de cada uma, na ordem de `IDS`. */
  async function retomarTodas(caminho: string, conversa: NonNullable<Awaited<ReturnType<typeof criarConversaNaBranch>>>, deps: Partial<DepsDasSessoesDoApp> = {}, extras = EXTRAS) {
    const m = await montar(undefined, undefined, undefined, { caminho, extras, sessoesGravadas: (c) => registros(c, conversa), deps })
    for (const id of IDS) m.app.retomar(id)
    expect(m.processos).toHaveLength(IDS.length)
    return { m, linhas: m.processos.map((p) => p.args) }
  }

  /** O `settingsComSkills` como o index.ts o entrega: grava de verdade na pasta de dados do teste e anota as regras. */
  function comArquivos(pedidos: (readonly string[])[] = []): Pick<DepsDasSessoesDoApp, 'settingsComSkills'> {
    const dados = mkdtempSync(join(tmpdir(), 'orq-escritorio-dados-'))
    pastas.push(dados)
    return {
      settingsComSkills: (worker, desligadas, negar) => {
        pedidos.push(negar)
        return gravarSettingsComSkills(dados, worker, 'C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs', null, desligadas, negar)
      }
    }
  }

  it('modo desligado: a linha com escritorioNaLinha nulo é igual à de sem a dep, extras inclusos; sem --add-dir e sem listar a pasta base (AT-ESC-01 parte 1, AT-U3-4)', async () => {
    const { caminho, conversa } = await projetoComConversa()
    const hoje = (await retomarTodas(caminho, conversa)).linhas
    let listou = 0
    const desligado = (
      await retomarTodas(caminho, conversa, {
        escritorioNaLinha: () => null,
        listarSubpastas: () => {
          listou += 1
          return ['pessoa-b']
        }
      })
    ).linhas
    expect(desligado).toEqual(hoje)
    expect(listou).toBe(0)
    for (const linha of desligado) {
      expect(linha.some((a) => a.startsWith('--add-dir'))).toBe(false)
      expect(linha).toEqual(expect.arrayContaining(EXTRAS))
    }
  })

  it('PC preparado: --add-dir da raiz só nas sessões em worktree, depois do --disallowedTools e antes dos extras (AT-U3-2)', async () => {
    const { caminho, conversa } = await projetoComConversa()
    const { linhas } = await retomarTodas(caminho, conversa, { escritorioNaLinha: () => PREPARADO, listarSubpastas: () => ['pessoa-a', 'pessoa-b'] })
    const [orquestrador, semWorktree, worker, conversaDoMarcus] = linhas
    const addDir = `--add-dir=${conversa.catalogo.repo}`
    expect(orquestrador.filter((a) => a.startsWith('--add-dir'))).toEqual([addDir])
    expect(orquestrador.indexOf(addDir)).toBe(orquestrador.findIndex((a) => a.startsWith('--disallowedTools=')) + 1)
    expect(orquestrador.indexOf(addDir)).toBeLessThan(orquestrador.indexOf('--verbose'))
    expect(worker.filter((a) => a.startsWith('--add-dir'))).toEqual(['--add-dir=C:\\repo'])
    expect(worker.indexOf('--add-dir=C:\\repo')).toBe(worker.indexOf('--verbose') - 1)
    expect(semWorktree.some((a) => a.startsWith('--add-dir'))).toBe(false)
    expect(conversaDoMarcus.some((a) => a.startsWith('--add-dir'))).toBe(false)
  })

  it('PC preparado: nenhuma linha tem o bypass nem --permission-mode; o que fica dos extras segue; o log diz o que foi ignorado (AT-U3-3, AT-U3-7)', async () => {
    const { caminho, conversa } = await projetoComConversa()
    const log: string[] = []
    const { linhas } = await retomarTodas(caminho, conversa, { escritorioNaLinha: () => PREPARADO, listarSubpastas: () => ['pessoa-a'], log: (m) => log.push(m) })
    for (const linha of linhas) {
      expect(linha).not.toContain('--dangerously-skip-permissions')
      expect(linha.some((a) => /^--permission-mode/i.test(a))).toBe(false)
      expect(linha).not.toContain('auto')
      expect(linha).toContain('--verbose')
    }
    const ignorei = log.filter((l) => l.includes('ignorei'))
    expect(ignorei).toHaveLength(IDS.length)
    expect(ignorei[0]).toContain('--dangerously-skip-permissions --permission-mode auto')
  })

  it('PC preparado: --settings= dos extras é ignorado; a linha tem um só --settings, o do app (AT-U3-9)', async () => {
    const { caminho, conversa } = await projetoComConversa()
    const { m, linhas } = await retomarTodas(caminho, conversa, { escritorioNaLinha: () => PREPARADO, listarSubpastas: () => ['pessoa-a'] }, ['--settings=C:\\houdini-teste\\r3-1.json'])
    for (const linha of linhas) {
      expect(linha.filter((a) => a.startsWith('--settings'))).toEqual(['--settings'])
      expect(linha.join(' ')).not.toContain('houdini-teste')
    }
    expect(settingsDe(linhas[3])).toBe(join(m.projeto.caminho, 'dados', 'ganchos.json'))
  })

  it('PC preparado: o --settings de cada sessão nega a leitura da pasta de cada outra pessoa e não cita a da pessoa (AT-U3-5)', async () => {
    const { caminho, conversa } = await projetoComConversa()
    const pedidos: (readonly string[])[] = []
    const { linhas } = await retomarTodas(caminho, conversa, { escritorioNaLinha: () => PREPARADO, listarSubpastas: () => ['pessoa-a', 'pessoa-b'], ...comArquivos(pedidos) })
    expect(pedidos).toEqual(IDS.map(() => [REGRA_B]))
    for (const linha of linhas) {
      const settings = JSON.parse(lerSettings(settingsDe(linha))) as { permissions: { deny: string[] } }
      expect(settings.permissions.deny).toContain(REGRA_B)
      expect(lerSettings(settingsDe(linha))).not.toContain('pessoa-a')
    }
    // O worker segue com os segredos negados, e a regra vem no fim.
    const doWorker = JSON.parse(lerSettings(settingsDe(linhas[2]))) as { permissions: { deny: string[] } }
    expect(doWorker.permissions.deny[doWorker.permissions.deny.length - 1]).toBe(REGRA_B)
    expect(doWorker.permissions.deny).toContain('Read(//**/.env)')
  })

  it('PC preparado: pasta de pessoa nova vale na próxima sessão; o --settings da que já abriu não muda (AT-U3-6)', async () => {
    let subpastas = ['pessoa-a', 'pessoa-b']
    const m = await montar(undefined, undefined, undefined, {
      deps: { escritorioNaLinha: () => PREPARADO, listarSubpastas: () => subpastas, ...comArquivos() }
    })
    await m.app.novaConversa(m.projeto, 'primeira')
    const primeira = settingsDe(m.processos[0].args)
    const antes = lerSettings(primeira)
    subpastas = ['pessoa-a', 'pessoa-b', 'pessoa-c']
    await m.app.novaConversa(m.projeto, 'segunda')
    const segunda = settingsDe(m.processos[1].args)
    expect(segunda).not.toBe(primeira)
    expect(lerSettings(segunda)).toContain(REGRA_C)
    expect(lerSettings(primeira)).toBe(antes)
    expect(antes).not.toContain('pessoa-c')
  })

  it('PC preparado com a pasta base ilegível: a sessão abre sem nenhuma regra Read e o motivo vai ao log (AT-U3-8)', async () => {
    const log: string[] = []
    const m = await montar(undefined, undefined, undefined, {
      deps: {
        escritorioNaLinha: () => PREPARADO,
        listarSubpastas: () => {
          throw new Error('ENOENT: no such file or directory')
        },
        log: (l) => log.push(l),
        ...comArquivos()
      }
    })
    const { sessao } = await m.app.novaConversa(m.projeto, 'oi')
    expect(sessao).toBeTruthy()
    expect(m.processos).toHaveLength(1)
    expect(lerSettings(settingsDe(m.processos[0].args))).not.toContain('Read(')
    expect(log.some((l) => l.includes('não consegui listar Z:\\projetos') && l.includes('ENOENT'))).toBe(true)
  })
})

describe('sessão de uma Tarefa programada (U3, Decisão 137)', () => {
  const programada = (extra: Record<string, unknown> = {}) =>
    ({
      id: 'P-0a1b2c',
      nome: 'Downloads novos',
      pedido: 'Liste os arquivos novos da pasta Downloads',
      projetoId: 'r1',
      horario: '0 8 * * *',
      gasto: 'economico',
      ativa: true,
      computerUse: false,
      apps: [],
      atalhosDeSistema: false,
      tempoMaximoMin: 30,
      criadaEm: '2026-12-09T10:00:00.000Z',
      origem: 'marcus',
      conferidoAte: '2026-12-09T10:00:00.000Z',
      disparos: [],
      ...extra
    }) as unknown as Parameters<SessoesDoApp['abrirTarefa']>[0]
  const disparo = { id: 'E-0a1b2c3d', previstoPara: '2026-12-09T11:00:00.000Z', inicio: '2026-12-09T11:00:00.000Z', fim: null, estado: 'rodando', atrasoMin: 0, motivo: null, resumo: null, sessao: null } as Parameters<SessoesDoApp['abrirTarefa']>[1]
  const gravados = (caminho: string) => JSON.parse(readFileSync(join(caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes as Record<string, unknown>[]

  it('abre com o papel tarefa na pasta do projeto, sem task nem branch, com o título, o pedido e a instrução da linha RESULTADO', async () => {
    const m = await montar()
    const id = m.app.abrirTarefa(programada(), disparo)
    const s = m.app.sessoes().find((x) => x.id === id)
    expect(s).toMatchObject({ papelNoApp: 'tarefa', titulo: 'Tarefa: Downloads novos' })
    const [processo] = m.processos
    expect(processo.env).toMatchObject({ ORQ_APP_PAPEL: 'tarefa', ORQ_APP_TERMINAL: id })
    // O settings comum: a trava dos workers não vale para a Tarefa.
    expect(processo.args[processo.args.indexOf('--settings') + 1]).toBe(join(m.projeto.caminho, 'dados', 'ganchos.json'))
    const pedido = processo.args[processo.args.length - 1]
    expect(pedido).toContain('Liste os arquivos novos da pasta Downloads')
    expect(pedido).toContain('RESULTADO:')
    const registro = gravados(m.projeto.caminho).find((r) => r.id === id)
    expect(registro).toMatchObject({ papel: 'tarefa', programada: 'P-0a1b2c', viviaAoSair: false, pasta: m.projeto.caminho, gasto: 'economico', task: null, worktree: null })
  })

  it('o Marcus escrevendo na sessão fica marcado; o pedido de abertura, não (Decisão 139)', async () => {
    const m = await montar()
    const id = m.app.abrirTarefa(programada(), disparo)
    const pedido = m.processos[0].args[m.processos[0].args.length - 1]
    await gancho(m.app, id, { hook_event_name: 'UserPromptSubmit', prompt: pedido })
    expect(m.app.situacaoDaTarefa(id)).toMatchObject({ viva: true, digitou: false })
    await gancho(m.app, id, { hook_event_name: 'UserPromptSubmit', prompt: 'use a pasta D:\\Downloads' })
    expect(m.app.situacaoDaTarefa(id)?.digitou).toBe(true)
    await gancho(m.app, id, { hook_event_name: 'Stop', last_assistant_message: 'RESULTADO: FEITO — ok' })
    expect(m.app.situacaoDaTarefa(id)).toMatchObject({ estado: 'done', ultimaMensagem: expect.stringContaining('RESULTADO: FEITO') })
  })

  it('projeto fora da lista: recusa antes de abrir qualquer processo', async () => {
    const m = await montar()
    expect(() => m.app.abrirTarefa(programada({ projetoId: 'P-sumiu' }), disparo)).toThrow('o projeto não está mais na lista')
    expect(m.processos).toEqual([])
  })

  it('não volta sozinha ao reabrir o app: prepararSaida não a marca como viva', async () => {
    const m = await montar()
    const id = m.app.abrirTarefa(programada(), disparo)
    m.app.prepararSaida()
    m.app.fechar()
    abertos.splice(abertos.indexOf(m.app), 1)
    expect(gravados(m.projeto.caminho).find((r) => r.id === id)?.viviaAoSair).toBe(false)
  })

})

describe('computer use nas sessões do app (DESIGN_COMPUTER_USE_NO_APP, U1)', () => {
  const MCP = 'C:\\dados\\computer\\mcp-0a1b2c3d.json'
  const SETTINGS_COM_REGRAS = 'C:\\dados\\computer\\ganchos-c0ffee00.json'
  const REGRA = 'Edit(//c/dados/computer/**)'

  function centralFalsa(o: { preparo?: () => { mcp: string } | { motivo: string }; indisponivel?: string | null } = {}) {
    const chamadas = { preparar: 0, naoSubiu: [] as [string, string][], linhas: [] as [string, unknown][], atendidos: [] as [string, Record<string, unknown>][], quem: [] as unknown[], encerrados: [] as string[], atalhos: [] as [string, boolean][], abertos: [] as [string, { programada: string | null } | null][] }
    // M1: as chaves seladas pelo app, como a central as guarda no selo.
    const seladas = new Set<string>()
    const computer: ComputerNasSessoes = {
      chaveSelada: (chave) => seladas.has(chave),
      selarChave: (chave, ligada) => void (ligada ? seladas.add(chave) : seladas.delete(chave)),
      abriu: (t, c) => void chamadas.abertos.push([t, c]),
      indisponivel: () => o.indisponivel ?? null,
      regras: () => [REGRA],
      protegidosNoAmbiente: () => 'C:\\dados\\computer;C:\\dados\\orquestrador.json',
      preparar: () => {
        chamadas.preparar += 1
        return o.preparo ? o.preparo() : { mcp: MCP }
      },
      atender: async (t, m, _sinal, quem) => {
        chamadas.atendidos.push([t, m])
        chamadas.quem.push(quem)
        return { hash: 'abc' }
      },
      linha: (t, l) => void chamadas.linhas.push([t, l]),
      daSessao: (_t, p) => ({ ...p, parado: false, atalhos: false, contagem: 0, ultima: null }),
      naoSubiu: (t, m) => void chamadas.naoSubiu.push([t, m]),
      encerrou: async (t) => void chamadas.encerrados.push(t),
      mudarAtalhos: (t, ligado) => void chamadas.atalhos.push([t, ligado]),
      conferirAppDaTarefa: (e) => conferirSemprePermitido(e, 'C:\\Houdini\\Houdini.exe')
    }
    return { computer, chamadas, seladas }
  }

  /** O app com a central falsa e o --settings com computer use gravado (ou não) pelo `settingsComSkills`. */
  async function comComputer(o: { preparo?: () => { mcp: string } | { motivo: string }; indisponivel?: string | null; semSettings?: boolean; extras?: string[]; sessoesGravadas?: (caminho: string) => unknown[] } = {}) {
    const central = centralFalsa(o)
    const pedidos: { worker: boolean; negar: readonly string[]; comComputer: boolean }[] = []
    const m = await montar(undefined, undefined, undefined, {
      extras: o.extras,
      ...(o.sessoesGravadas ? { sessoesGravadas: o.sessoesGravadas } : {}),
      deps: {
        computer: central.computer,
        settingsComSkills: (worker, _desligadas, negar, comComputer) => {
          pedidos.push({ worker, negar, comComputer: comComputer === true })
          return comComputer && !o.semSettings ? SETTINGS_COM_REGRAS : null
        }
      }
    })
    return { ...m, ...central, pedidos }
  }
  const settingsDe = (args: string[]) => args[args.indexOf('--settings') + 1]
  const gravadas = (caminho: string) => JSON.parse(readFileSync(join(caminho, 'dados', 'sessoes.json'), 'utf8')).sessoes as Record<string, unknown>[]

  it('C2: nova conversa com computer use: --mcp-config= com "=", depois do --disallowedTools e antes dos extras, sem --strict-mcp-config; o --settings com as regras; as variáveis do gancho', async () => {
    const m = await comComputer({ extras: ['--verbose'] })
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'Somar na calculadora', [], undefined, false, null, true)
    const args = m.processos[0].args
    const negadas = args.findIndex((a) => a.startsWith('--disallowedTools='))
    expect(args[negadas + 1]).toBe(`--mcp-config=${MCP}`)
    expect(args[negadas + 2]).toBe('--verbose')
    expect(args).not.toContain('--strict-mcp-config')
    expect(args).not.toContain('--mcp-config')
    expect(settingsDe(args)).toBe(SETTINGS_COM_REGRAS)
    expect(m.pedidos).toEqual([{ worker: false, negar: [REGRA], comComputer: true }])
    expect(m.chamadas.preparar).toBe(1)
    expect(m.processos[0].env).toMatchObject({ ORQ_APP_COMPUTER: '1', ORQ_APP_PROTEGIDOS: 'C:\\dados\\computer;C:\\dados\\orquestrador.json', ORQ_APP_PAPEL: 'orquestrador' })
    // C1: grava nos dois lugares; o retrato mostra a chave e o servidor no ar.
    expect(lerConversa(m.projeto.caminho, conversa)).toMatchObject({ computerUse: true })
    expect(gravadas(m.projeto.caminho).find((r) => r.id === sessao)).toMatchObject({ computerUse: true })
    expect(m.app.sessoes()[0].computer).toMatchObject({ ligado: true, emVigor: true, naoSubiu: null })
  })

  it('SC3: sem computer use a linha, o --settings e o ambiente são os de sempre, e a central nem é chamada', async () => {
    const m = await comComputer()
    const { conversa } = await m.app.novaConversa(m.projeto, 'Sem computer use')
    const args = m.processos[0].args
    expect(args.some((a) => a.startsWith('--mcp-config'))).toBe(false)
    expect(settingsDe(args)).toBe(join(m.projeto.caminho, 'dados', 'ganchos.json'))
    expect(m.processos[0].env.ORQ_APP_COMPUTER).toBeUndefined()
    expect(m.processos[0].env.ORQ_APP_PROTEGIDOS).toBeUndefined()
    expect(m.chamadas.preparar).toBe(0)
    expect(lerConversa(m.projeto.caminho, conversa)).not.toHaveProperty('computerUse')
    expect(gravadas(m.projeto.caminho)[0]).not.toHaveProperty('computerUse')
    expect(m.app.sessoes()[0].computer).toMatchObject({ ligado: false, emVigor: false })
  })

  it('C1/C2: a retomada repete o --mcp-config e confere de novo; a troca da chave não reabre o processo e vale ao retomar', async () => {
    const m = await comComputer()
    const { conversa, sessao } = await m.app.novaConversa(m.projeto, 'x', [], undefined, false, null, true)
    m.processos[0].sair(0)
    m.app.retomar(sessao)
    expect(m.processos[1].args[0]).toBe('--resume')
    expect(m.processos[1].args).toContain(`--mcp-config=${MCP}`)
    expect(m.chamadas.preparar).toBe(2)
    expect(m.pedidos).toHaveLength(2)
    // Desliga com a sessão viva: grava, não abre processo, e o retrato diz que vale ao retomar (ligado ≠ emVigor).
    expect(m.app.mudarComputerUse(sessao, false)).toEqual({ ok: true, motivo: null })
    expect(m.processos).toHaveLength(2)
    expect(lerConversa(m.projeto.caminho, conversa)).toMatchObject({ computerUse: false })
    expect(m.app.sessoes()[0].computer).toMatchObject({ ligado: false, emVigor: true })
    m.processos[1].sair(0)
    expect(m.chamadas.encerrados).toEqual([sessao, sessao])
    m.app.retomar(sessao)
    expect(m.processos[2].args.some((a) => a.startsWith('--mcp-config'))).toBe(false)
    expect(m.processos[2].env.ORQ_APP_COMPUTER).toBeUndefined()
    expect(gravadas(m.projeto.caminho)[0]).toMatchObject({ computerUse: false })
    expect(m.chamadas.preparar).toBe(2)
    // Liga de novo, ainda viva: só na próxima retomada.
    m.app.mudarComputerUse(sessao, true)
    expect(m.app.sessoes()[0].computer).toMatchObject({ ligado: true, emVigor: false })
  })

  it('C2: a cópia ou o --mcp-config falham ("instalação alterada"): abre sem --mcp-config, com o --settings de sempre, e o motivo vai ao retrato e à central', async () => {
    const m = await comComputer({ preparo: () => ({ motivo: INSTALACAO_ALTERADA }) })
    const { sessao } = await m.app.novaConversa(m.projeto, 'x', [], undefined, false, null, true)
    const args = m.processos[0].args
    expect(args.some((a) => a.startsWith('--mcp-config'))).toBe(false)
    expect(settingsDe(args)).toBe(join(m.projeto.caminho, 'dados', 'ganchos.json'))
    expect(m.processos[0].env.ORQ_APP_COMPUTER).toBeUndefined()
    expect(m.chamadas.naoSubiu).toEqual([[sessao, INSTALACAO_ALTERADA]])
    expect(m.app.sessoes()[0].computer).toMatchObject({ ligado: true, emVigor: false, naoSubiu: INSTALACAO_ALTERADA })
  })

  it('C2: o --settings com as regras não foi gravado: abre sem --mcp-config, com o motivo', async () => {
    const m = await comComputer({ semSettings: true })
    const { sessao } = await m.app.novaConversa(m.projeto, 'x', [], undefined, false, null, true)
    expect(m.processos[0].args.some((a) => a.startsWith('--mcp-config'))).toBe(false)
    expect(m.chamadas.naoSubiu).toEqual([[sessao, 'o --settings com as travas do computer use não foi gravado']])
  })

  it('C2: no serviço sem a variante com as regras (geração subindo): abre sem --mcp-config', async () => {
    const abertos: { args: string[]; env: Record<string, string> }[] = []
    const pedidos: (boolean | undefined)[] = []
    const servico: ServicoDasSessoes = {
      spawn: (_arquivo, args, o) => {
        abertos.push({ args, env: o.env })
        return { remoto: true, canal: null, onData: () => undefined, onExit: () => undefined, onResize: () => undefined, onSpawn: () => undefined, write: () => undefined, resize: () => undefined, kill: () => undefined } as unknown as ProcessoDoServico
      },
      settings: (_d, _n, comComputer) => {
        pedidos.push(comComputer)
        return comComputer ? null : 'C:/Houdini/servico/abc/g1/ganchos-abcd1234.json'
      },
      reanexar: async () => {
        throw new Error('não usado')
      },
      esquecer: async () => undefined
    }
    const central = centralFalsa()
    const m = await montar(undefined, undefined, undefined, { deps: { servico, computer: central.computer } })
    const { sessao } = await m.app.novaConversa(m.projeto, 'x', [], undefined, false, null, true)
    expect(pedidos).toEqual([true, undefined])
    expect(abertos[0].args.some((a) => a.startsWith('--mcp-config'))).toBe(false)
    expect(abertos[0].args).toContain('C:/Houdini/servico/abc/g1/ganchos-abcd1234.json')
    expect(central.chamadas.naoSubiu.map(([t]) => t)).toEqual([sessao])
  })

  it('R10 e recusas: Modo OpenCode e indisponível recusam antes de gravar; worker e agente que não é o Claude Code não mudam a chave', async () => {
    const m = await comComputer({ indisponivel: 'precisa do Node.js instalado, como os ganchos' })
    await expect(m.app.novaConversa(m.projeto, 'x', [], undefined, true, null, true)).rejects.toThrow(SO_NO_CLAUDE)
    await expect(m.app.novaConversa(m.projeto, 'x', [], undefined, false, null, true)).rejects.toThrow(/Node\.js/)
    expect(m.processos).toHaveLength(0)
    const { sessao } = await m.app.novaConversa(m.projeto, 'x')
    expect(() => m.app.mudarComputerUse(sessao, true)).toThrow(/Node\.js/)
    // Desligar sempre pode.
    expect(m.app.mudarComputerUse(sessao, false).ok).toBe(true)
  })

  /** Conversa com (ou sem) computer use e um worker aberto pelo orquestrador dela pelo canal (C7, item 38). */
  async function workerDaConversa(ligado: boolean, extra: Record<string, unknown> = {}) {
    const central = centralFalsa()
    const pedidos: { worker: boolean; comComputer: boolean }[] = []
    let orq = ''
    let vinculo: VinculoDoOrquestrador | null = null
    const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), undefined, () => orq, {
      deps: {
        computer: central.computer,
        settingsComSkills: (worker, _desligadas, _negar, comComputer) => {
          pedidos.push({ worker, comComputer: comComputer === true })
          return comComputer ? SETTINGS_COM_REGRAS : null
        }
      }
    })
    const aberta = await m.app.novaConversa(m.projeto, 'Preencher a planilha', [], undefined, false, null, ligado)
    orq = aberta.sessao
    vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
    proporTask(m.projeto.caminho, { titulo: 'Importar', pedido: 'notas' })
    mkdirSync(join(m.projeto.caminho, 'briefs'), { recursive: true })
    writeFileSync(join(m.projeto.caminho, 'briefs', 'b.md'), '# b')
    const envOrq = m.app.ambienteDoTerminal(orq)!
    const r = await enviar(envOrq.ORQ_APP_CANAL, { tipo: 'worker', terminal: orq, ficha: envOrq.ORQ_APP_FICHA, comando: 'abrir', task: 'importar', papel: 'Planilha', brief: 'briefs/b.md', ...extra })
    expect(r.ok, r.motivo).toBe(true)
    const w = (r.resultado as { id: string }).id
    return { ...m, ...central, pedidos, orq, w, conversa: aberta.conversa }
  }

  it('C7: o worker da conversa com computer use abre com o --mcp-config, as travas e as variáveis; a chave é a da conversa', async () => {
    const m = await workerDaConversa(true)
    const linha = m.processos[1].args
    expect(linha).toContain(`--mcp-config=${MCP}`)
    expect(settingsDe(linha)).toBe(SETTINGS_COM_REGRAS)
    expect(m.pedidos.at(-1)).toEqual({ worker: true, comComputer: true })
    expect(m.processos[1].env).toMatchObject({ ORQ_APP_COMPUTER: '1', ORQ_APP_PROTEGIDOS: 'C:\\dados\\computer;C:\\dados\\orquestrador.json', ORQ_APP_PAPEL: 'worker' })
    expect(m.chamadas.preparar).toBe(2)
    expect(gravadas(m.projeto.caminho).find((r) => r.id === m.w)).toMatchObject({ computerUse: true })
    expect(m.app.sessoes().find((s) => s.id === m.w)?.computer).toMatchObject({ ligado: true, emVigor: true })
    // A chave é da conversa: o worker não muda a dele.
    expect(() => m.app.mudarComputerUse(m.w, false)).toThrow(/worker/)
  })

  it('C7: o worker da conversa sem computer use abre sem o --mcp-config e sem as variáveis', async () => {
    const m = await workerDaConversa(false)
    expect(m.processos[1].args.some((a) => a.startsWith('--mcp-config'))).toBe(false)
    expect(m.processos[1].env.ORQ_APP_COMPUTER).toBeUndefined()
    expect(m.chamadas.preparar).toBe(0)
    expect(m.app.sessoes().find((s) => s.id === m.w)?.computer).toMatchObject({ ligado: false, emVigor: false })
  })

  it('C7: a retomada do worker relê a chave da conversa (desligada no orquestrador, o worker volta sem)', async () => {
    const m = await workerDaConversa(true)
    expect(m.app.mudarComputerUse(m.orq, false).ok).toBe(true)
    expect(m.app.sessoes().find((s) => s.id === m.w)?.computer).toMatchObject({ ligado: false, emVigor: true })
    m.processos[1].sair(0)
    m.app.retomar(m.w)
    const retomado = m.processos[m.processos.length - 1]
    expect(retomado.args[0]).toBe('--resume')
    expect(retomado.args.some((a) => a.startsWith('--mcp-config'))).toBe(false)
    expect(retomado.env.ORQ_APP_COMPUTER).toBeUndefined()
    // Ligada de novo: a próxima retomada volta com.
    m.app.mudarComputerUse(m.orq, true)
    retomado.sair(0)
    m.app.retomar(m.w)
    expect(m.processos[m.processos.length - 1].args).toContain(`--mcp-config=${MCP}`)
  })

  it('R10: o worker Codex da conversa com computer use abre sem o --mcp-config', async () => {
    const m = await workerDaConversa(true, { agente: 'codex', modelo: 'gpt-6.2-sol', effort: 'ultra', motivoModelo: 'mecânico' })
    const codex = m.processos[m.processos.length - 1]
    expect(codex.args.some((a) => a.includes('mcp-config'))).toBe(false)
    expect(codex.env.ORQ_APP_COMPUTER).toBeUndefined()
    expect(m.chamadas.preparar).toBe(1)
    expect(m.app.sessoes().find((s) => s.id === m.w)?.computer).toBeUndefined()
  })

  it('Decisão 130: o pedido do worker vai à central com a chave da conversa, e o cartão abre no orquestrador', async () => {
    const m = await workerDaConversa(true)
    const env = m.app.ambienteDoTerminal(m.w)!
    const r = await enviar(env.ORQ_APP_CANAL, { tipo: 'worker', terminal: m.w, ficha: env.ORQ_APP_FICHA, comando: 'computer', pedido: 'aprovar', app: { executavel: 'excel' } })
    expect(r.ok, r.motivo).toBe(true)
    const envOrq = m.app.ambienteDoTerminal(m.orq)!
    await enviar(envOrq.ORQ_APP_CANAL, { tipo: 'worker', terminal: m.orq, ficha: envOrq.ORQ_APP_FICHA, comando: 'computer', pedido: 'estado' })
    expect(m.chamadas.quem[0]).toEqual({ chave: `r1/${m.conversa}`, sessao: m.w, quem: `Worker Planilha da conversa ${m.conversa}`, dona: m.orq, programada: null })
    expect(m.chamadas.quem[1]).toMatchObject({ chave: `r1/${m.conversa}`, sessao: m.orq, dona: m.orq, programada: null })
  })

  it('Decisão 128: o comando "computer" e a linha HoudiniComputer vão à central, antes dos workers e dos ganchos', async () => {
    const m = await comComputer()
    const { sessao } = await m.app.novaConversa(m.projeto, 'x', [], undefined, false, null, true)
    const env = m.app.ambienteDoTerminal(sessao)!
    const r = await enviar(env.ORQ_APP_CANAL, { tipo: 'worker', terminal: sessao, ficha: env.ORQ_APP_FICHA, comando: 'computer', pedido: 'estado' })
    expect(r).toEqual({ ok: true, resultado: { hash: 'abc' } })
    expect(m.chamadas.atendidos).toEqual([[sessao, expect.objectContaining({ comando: 'computer', pedido: 'estado' })]])
    const antes = m.app.sessoes()[0].estado
    const linha = { n: 1, ferramenta: 'get_app_state', resultado: 'ok' }
    await gancho(m.app, sessao, { hook_event_name: 'HoudiniComputer', linha })
    expect(m.chamadas.linhas).toEqual([[sessao, linha]])
    expect(m.app.sessoes()[0].estado).toBe(antes)
  })

  describe('M1: a chave só vale pelo que o app gravou e selou', () => {
    const gravada = (caminho: string, id: string, n: number, mudanca: Record<string, unknown>) => ({
      id,
      agente: 'claude',
      papel: 'conversa',
      projetoId: 'r1',
      projeto: 'projeto',
      pasta: caminho,
      claudeSessionId: `11111111-2222-4333-8444-00000000000${n}`,
      sessoesAnteriores: [],
      transcricao: null,
      titulo: id,
      task: null,
      conversa: null,
      orquestrador: null,
      worktree: null,
      estado: 'done',
      ultimaMensagem: null,
      criadaEm: '2026-12-01T10:00:00.000Z',
      atualizadaEm: '2026-12-01T10:05:00.000Z',
      encerradaEm: '2026-12-01T10:05:00.000Z',
      codigoSaida: 0,
      ...mudanca
    })
    const ultimo = (m: { processos: { args: string[] }[] }) => m.processos[m.processos.length - 1]
    const comMcp = (args: string[]) => args.some((a) => a.startsWith('--mcp-config'))

    it('"computerUse": true escrito por fora no C-xxxxxx.json não liga o computer use, nem na retomada nem no worker; o cabeçalho do app liga', async () => {
      const m = await workerDaConversa(false)
      registrarConversa(m.projeto.caminho, m.conversa, { computerUse: true })
      expect(lerConversa(m.projeto.caminho, m.conversa)).toMatchObject({ computerUse: true })
      m.processos[1].sair(0)
      m.app.retomar(m.w)
      expect(comMcp(ultimo(m).args)).toBe(false)
      m.processos[0].sair(0)
      m.app.retomar(m.orq)
      expect(comMcp(ultimo(m).args)).toBe(false)
      expect(m.chamadas.preparar).toBe(0)
      expect(m.app.sessoes().find((s) => s.id === m.orq)?.computer).toMatchObject({ ligado: false, emVigor: false })
      // Ligada pelo app, vale na próxima retomada.
      expect(m.app.mudarComputerUse(m.orq, true).ok).toBe(true)
      m.processos[m.processos.length - 1].sair(0)
      m.app.retomar(m.orq)
      expect(ultimo(m).args).toContain(`--mcp-config=${MCP}`)
    })

    it('"computerUse": true escrito por fora no sessoes.json não liga a sessão conversa nem uma "Tarefa" forjada; o cabeçalho do app liga', async () => {
      const m = await comComputer({
        sessoesGravadas: (caminho) => [gravada(caminho, 'T-0000000d', 4, { computerUse: true }), gravada(caminho, 'T-0000000e', 5, { papel: 'tarefa', programada: 'P-0a1b2c', computerUse: true })]
      })
      m.app.retomar('T-0000000d')
      expect(comMcp(ultimo(m).args)).toBe(false)
      expect(m.processos[0].env.ORQ_APP_COMPUTER).toBeUndefined()
      expect(m.app.sessoes().find((s) => s.id === 'T-0000000d')?.computer).toMatchObject({ ligado: false })
      let tarefa: string | null = null
      try {
        m.app.retomar('T-0000000e')
        tarefa = 'T-0000000e'
      } catch {
        // O app pode recusar retomar uma sessão de Tarefa: também não liga nada.
      }
      if (tarefa) {
        expect(comMcp(ultimo(m).args)).toBe(false)
        expect(ultimo(m).args.some((a) => a.startsWith('--allowedTools'))).toBe(false)
      }
      expect(m.chamadas.preparar).toBe(0)
      expect(m.chamadas.abertos.every(([, c]) => c === null)).toBe(true)
      // O cabeçalho do app sela a chave da sessão: a próxima retomada abre com o computer use.
      m.processos[0].sair(0)
      expect(m.app.mudarComputerUse('T-0000000d', true).ok).toBe(true)
      m.app.retomar('T-0000000d')
      expect(ultimo(m).args).toContain(`--mcp-config=${MCP}`)
      expect(m.chamadas.abertos.at(-1)).toEqual(['T-0000000d', { programada: null }])
    })

    it('um --mcp-config= nos argumentos extras não liga o ORQ_APP_COMPUTER nem o computer use em vigor na central', async () => {
      const m = await comComputer({ extras: ['--mcp-config=C:\\agente\\mcp.json'] })
      const { sessao } = await m.app.novaConversa(m.projeto, 'x')
      expect(m.processos[0].args).toContain('--mcp-config=C:\\agente\\mcp.json')
      expect(m.processos[0].env.ORQ_APP_COMPUTER).toBeUndefined()
      expect(m.processos[0].env.ORQ_APP_PROTEGIDOS).toBeUndefined()
      expect(m.chamadas.abertos).toEqual([[sessao, null]])
      expect(m.app.sessoes()[0].computer).toMatchObject({ emVigor: false })
    })

    it('a central recebe o terminal da conversa em vigor sem programada (a da Tarefa, no teste T11 abaixo)', async () => {
      const m = await comComputer()
      const { sessao } = await m.app.novaConversa(m.projeto, 'x', [], undefined, false, null, true)
      expect(m.chamadas.abertos).toEqual([[sessao, { programada: null }]])
      expect(m.seladas.has(`sessao:${sessao}`)).toBe(true)
    })
  })

  describe('Tarefa com computer use (U4, T11, R4)', () => {
    const programada = (extra: Record<string, unknown> = {}) =>
      ({
        id: 'P-0a1b2c',
        nome: 'Somar',
        pedido: 'Some 2 e 3 na Calculadora',
        projetoId: 'r1',
        horario: '0 8 * * *',
        gasto: 'economico',
        ativa: true,
        computerUse: true,
        apps: [{ executavel: 'calc', nome: 'Calculadora' }],
        atalhosDeSistema: false,
        tempoMaximoMin: 30,
        criadaEm: '2026-12-09T10:00:00.000Z',
        origem: 'marcus',
        conferidoAte: '2026-12-09T10:00:00.000Z',
        disparos: [],
        ...extra
      }) as unknown as Parameters<SessoesDoApp['abrirTarefa']>[0]
    const disparo = { id: 'E-0a1b2c3d', previstoPara: '2026-12-09T11:00:00.000Z', inicio: null, fim: null, estado: 'rodando', atrasoMin: 0, motivo: null, resumo: null, sessao: null } as Parameters<SessoesDoApp['abrirTarefa']>[1]

    it('T11: abre com --mcp-config= e --allowedTools=mcp__houdini-computer__*, os dois com "=", depois do --settings com as regras e antes dos extras', async () => {
      const m = await comComputer({ extras: ['--verbose'] })
      const id = m.app.abrirTarefa(programada(), disparo)
      const args = m.processos[0].args
      const mcp = args.indexOf(`--mcp-config=${MCP}`)
      expect(mcp).toBeGreaterThan(args.indexOf('--settings'))
      expect(args[mcp + 1]).toBe('--allowedTools=mcp__houdini-computer__*')
      expect(args[mcp + 2]).toBe('--verbose')
      expect(args).not.toContain('--allowedTools')
      expect(args).not.toContain('--strict-mcp-config')
      // A Tarefa não leva o corte de ferramentas do orquestrador.
      expect(args.some((a) => a.startsWith('--disallowedTools'))).toBe(false)
      expect(settingsDe(args)).toBe(SETTINGS_COM_REGRAS)
      expect(m.processos[0].env).toMatchObject({ ORQ_APP_COMPUTER: '1', ORQ_APP_PAPEL: 'tarefa' })
      expect(gravadas(m.projeto.caminho).find((r) => r.id === id)).toMatchObject({ papel: 'tarefa', programada: 'P-0a1b2c', computerUse: true })
      expect(m.app.sessoes().find((s) => s.id === id)?.computer).toMatchObject({ ligado: true, emVigor: true })
      // M1: a central recebe o terminal em vigor com a programada da abertura.
      expect(m.chamadas.abertos).toEqual([[id, { programada: 'P-0a1b2c' }]])
      // Sem o campo "Atalhos de sistema", os atalhos ficam desligados.
      expect(m.chamadas.atalhos).toEqual([])
    })

    it('T11: o pedido "aprovar" da sessão vai à central pela programada (a lista dela, sem cartão)', async () => {
      const m = await comComputer()
      const id = m.app.abrirTarefa(programada(), disparo)
      const env = m.app.ambienteDoTerminal(id)!
      const r = await enviar(env.ORQ_APP_CANAL, { tipo: 'worker', terminal: id, ficha: env.ORQ_APP_FICHA, comando: 'computer', pedido: 'aprovar', app: { executavel: 'calc' } })
      expect(r.ok, r.motivo).toBe(true)
      expect(m.chamadas.quem[0]).toEqual({ chave: 'programada:P-0a1b2c', sessao: id, quem: 'Tarefa: Somar', dona: id, programada: 'P-0a1b2c' })
    })

    it('SC3: Tarefa sem computer use abre sem --mcp-config nem --allowedTools, e a central não é chamada', async () => {
      const m = await comComputer()
      m.app.abrirTarefa(programada({ computerUse: false, apps: [] }), disparo)
      const args = m.processos[0].args
      expect(args.some((a) => a.startsWith('--mcp-config') || a.startsWith('--allowedTools'))).toBe(false)
      expect(m.processos[0].env.ORQ_APP_COMPUTER).toBeUndefined()
      expect(m.chamadas.preparar).toBe(0)
    })

    it('--allowedTools só no papel tarefa: a conversa com computer use não o leva', async () => {
      const m = await comComputer()
      await m.app.novaConversa(m.projeto, 'x', [], undefined, false, null, true)
      expect(m.processos[0].args).toContain(`--mcp-config=${MCP}`)
      expect(m.processos[0].args.some((a) => a.startsWith('--allowedTools'))).toBe(false)
    })

    it('o computer use não subiu: abre sem --mcp-config e sem --allowedTools, com o motivo, e sem ligar os atalhos', async () => {
      const m = await comComputer({ preparo: () => ({ motivo: INSTALACAO_ALTERADA }) })
      const id = m.app.abrirTarefa(programada({ atalhosDeSistema: true }), disparo)
      const args = m.processos[0].args
      expect(args.some((a) => a.startsWith('--mcp-config') || a.startsWith('--allowedTools'))).toBe(false)
      expect(m.chamadas.naoSubiu).toEqual([[id, INSTALACAO_ALTERADA]])
      expect(m.chamadas.atalhos).toEqual([])
    })

    it('R4: com o campo "Atalhos de sistema", a sessão entra nos atalhos ao abrir', async () => {
      const m = await comComputer()
      const id = m.app.abrirTarefa(programada({ atalhosDeSistema: true }), disparo)
      expect(m.chamadas.atalhos).toEqual([[id, true]])
    })

    it('T14: a Tarefa proposta pelo orquestrador com --computer-use passa pela conferência da central (a lista negada recusa)', async () => {
      let orq = ''
      let vinculo: VinculoDoOrquestrador | null = null
      const central = centralFalsa()
      const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), undefined, undefined, { deps: { computer: central.computer } })
      orq = (await m.app.novaConversa(m.projeto, 'x')).sessao
      vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
      proporTask(m.projeto.caminho, { titulo: 'Importar', pedido: 'notas' })
      const env = m.app.ambienteDoTerminal(orq)!
      const propor = (apps: string[]) =>
        enviar(env.ORQ_APP_CANAL, { tipo: 'worker', terminal: orq, ficha: env.ORQ_APP_FICHA, comando: 'tarefa-propor', task: 'importar', nome: 'Somar', pedido: 'Some 2 e 3 na Calculadora.', horario: '0 9 * * *', computerUse: true, apps })
      const aceita = await propor(['calculatorapp=Calculadora'])
      expect(aceita.ok, aceita.motivo).toBe(true)
      expect(aceita.resultado).toMatchObject({ tarefa: { computerUse: true, apps: [{ executavel: 'calculatorapp', nome: 'Calculadora' }] } })
      const recusada = await propor(['cmd'])
      expect(recusada.ok).toBe(false)
      expect(recusada.motivo).toMatch(/proposta de Tarefa recusada: --app: cmd: .*lista negada/)
    })

    it('a retomada da sessão da Tarefa repete o --mcp-config e o --allowedTools', async () => {
      const m = await comComputer()
      const id = m.app.abrirTarefa(programada(), disparo)
      m.processos[0].sair(0)
      m.app.retomar(id)
      expect(m.processos[1].args[0]).toBe('--resume')
      expect(m.processos[1].args).toContain(`--mcp-config=${MCP}`)
      expect(m.processos[1].args).toContain('--allowedTools=mcp__houdini-computer__*')
      expect(m.chamadas.preparar).toBe(2)
    })
  })
})
