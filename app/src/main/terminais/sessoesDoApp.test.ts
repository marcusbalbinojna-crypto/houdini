import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { proporTask, registrarConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { Projeto, Sessao } from '@shared/protocolo'
import amostras from '../../../test/amostras/ganchos-subagentes.json'
import type { VinculoDoOrquestrador } from '../canal/workers'
import { avisoDeDecisao, criarDecisoes } from '../registro/decisoes'
import { avisoDeGasto, criarAvisosDeGasto } from '../registro/gasto'
import { criarCatalogo } from './catalogo'
import type { ProcessoDeTerminal, Spawn } from './gerente'
import { type DepsDasSessoesDoApp, type SessoesDoApp, criarSessoesDoApp } from './sessoesDoApp'

const pastas: string[] = []
const abertos: SessoesDoApp[] = []
afterEach(() => {
  for (const a of abertos.splice(0)) a.fechar()
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

type Falso = { args: string[]; env: Record<string, string>; escritas: string[]; produzir(d: string): void; sair(c: number): void }

async function montar(
  vinculo: (t: string, k: string) => VinculoDoOrquestrador | null = () => null,
  agora?: () => number,
  orquestradorDaTask: (p: string, k: string) => string | null = () => null,
  opcoes: { extras?: string[]; sessoesGravadas?: (caminho: string) => unknown[]; deps?: Partial<DepsDasSessoesDoApp>; falharAbertura?: () => boolean } = {}
) {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-sessoes-'))
  pastas.push(caminho)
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
    const p: ProcessoDeTerminal = { onData: (o) => (aoDado = o), onExit: (o) => (aoSair = o), write: (d) => f.escritas.push(d), resize: () => undefined, kill: () => f.sair(1) }
    return p
  }
  const eventos: [string, Record<string, string>][] = []
  let mudancas = 0
  const emitidos: string[] = []
  const app = await criarSessoesDoApp({
    spawn,
    catalogo: criarCatalogo(join(caminho, 'dados', 'sessoes.json')),
    settings: join(caminho, 'dados', 'ganchos.json'),
    emitirDados: (_, d) => emitidos.push(d),
    aoMudar: () => {
      mudancas += 1
    },
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    vinculoDoTerminal: vinculo,
    orquestradorDaTask,
    registrarEvento: (_, task, e) => eventos.push([task, e]),
    argumentosExtras: () => opcoes.extras ?? [],
    limiteDeWorkers: () => 8,
    agora,
    ...opcoes.deps
  })
  abertos.push(app)
  return { app, projeto, processos, eventos, emitidos, mudancas: () => mudancas }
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
async function comWorker(agora?: () => number) {
  let orq = ''
  let vinculo: VinculoDoOrquestrador | null = null
  const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), agora, () => orq)
  orq = m.app.novaConversa(m.projeto, 'x').sessao
  vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
  mkdirSync(join(m.projeto.caminho, 'briefs'), { recursive: true })
  writeFileSync(join(m.projeto.caminho, 'briefs', 'b.md'), '# b')
  const envOrq = m.app.ambienteDoTerminal(orq)!
  const comando = (mensagem: Record<string, unknown>) => enviar(envOrq.ORQ_APP_CANAL, { tipo: 'worker', terminal: orq, ficha: envOrq.ORQ_APP_FICHA, ...mensagem })
  const aberto = await comando({ comando: 'abrir', task: 'importar', papel: 'Eco', brief: 'briefs/b.md' })
  expect(aberto.ok, aberto.motivo).toBe(true)
  const w = (aberto.resultado as { id: string }).id
  await gancho(m.app, w, { hook_event_name: 'SessionStart', source: 'startup' })
  await gancho(m.app, orq, { hook_event_name: 'Stop' })
  m.processos[0].produzir('❯ ')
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
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'Importar as notas do mês')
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
    const { conversa } = m.app.novaConversa(m.projeto, 'Corrigir o menu', [imagem])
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
    const { conversa } = m.app.novaConversa(m.projeto, '  ', [imagem])
    const pasta = join(m.projeto.caminho, '.claude', 'orq', 'conversas')
    const copia = join(pasta, conversa, 'anexos', `1-${basename(imagem)}`)
    expect(readFileSync(copia)).toEqual(Buffer.from([4, 5]))
    expect(readFileSync(join(pasta, `${conversa}.md`), 'utf8')).toBe(`# Pedido do Marcus\n\n## Anexos\n\n- ${copia.replace(/\\/g, '/')}\n`)
    expect(m.app.sessoes()[0].titulo).toBe(`Conversa ${conversa}`)
    expect(m.processos).toHaveLength(1)
  })

  it('nova conversa sem texto e sem anexo: recusa e não grava nada', async () => {
    const m = await montar()
    expect(() => m.app.novaConversa(m.projeto, '   ', [])).toThrow('escreva o pedido')
    expect(existsSync(join(m.projeto.caminho, '.claude'))).toBe(false)
    expect(m.app.sessoes()).toHaveLength(0)
  })

  it('nova conversa com anexo relativo ou inexistente: recusa e não grava conversa nem sessão', async () => {
    const m = await montar()
    expect(() => m.app.novaConversa(m.projeto, 'x', ['relativo.png'])).toThrow('caminho de anexo inválido')
    expect(() => m.app.novaConversa(m.projeto, 'x', [join(m.projeto.caminho, 'nao-existe.png')])).toThrow('anexo não encontrado')
    expect(existsSync(join(m.projeto.caminho, '.claude'))).toBe(false)
    expect(m.app.sessoes()).toHaveLength(0)
    expect(m.processos).toHaveLength(0)
  })

  it('ganchos mudam o estado; Stop guarda a última mensagem; /clear troca a sessão e guarda a anterior', async () => {
    const m = await montar()
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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

  it('tracker de uso: a statusline do terminal vai ao serviço com a sessão do Claude Code; Stop e SubagentStop pedem releitura', async () => {
    const statuslines: [string, string | null, string, Record<string, unknown>][] = []
    const paradas: (string | null)[] = []
    const m = await montar(undefined, undefined, undefined, { deps: { aoStatusline: (t, s, conta, dados) => statuslines.push([t, s, conta, dados]), aoParar: (s) => paradas.push(s) } })
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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

  it('permissão recusada com Esc (sem gancho): o pedido some da tela e a sessão volta a parada', async () => {
    let tempo = 1_000_000
    const m = await montar(undefined, () => tempo)
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    const a = m.app.novaConversa(m.projeto, 'a').sessao
    const b = m.app.novaConversa(m.projeto, 'b').sessao
    const envA = m.app.ambienteDoTerminal(a)!
    const r = await enviar(envA.ORQ_APP_CANAL, { tipo: 'gancho', terminal: b, ficha: envA.ORQ_APP_FICHA, evento: { hook_event_name: 'Stop' } })
    expect(r.ok).toBe(false)
    expect(m.app.sessoes().find((s) => s.id === b)?.estado).toBe('working')
  })

  it('aviso fixo só com o terminal pronto, parado, sem pedido e sem rascunho na tela; depois dele conta como trabalhando', async () => {
    const m = await montar()
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/ainda está abrindo/)
    await gancho(m.app, sessao, { hook_event_name: 'SessionStart', source: 'startup' })
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/não está parado/)
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('Qual cor?\r\n❯ 1. Azul\r\n  2. Verde\r\nEnter to select · Esc to cancel')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/pedido aberto/)
    m.processos[0].produzir('\x1b[2J\x1b[H────\r\n❯ meu rascunho\r\n────')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/sendo digitado/)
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
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir(telaSemTerm('> meu rascunho'))
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/sendo digitado/)
    m.processos[0].produzir('\x1b[2J\x1b[H● Resumo do arquivo:\r\n\r\n> citação no meio da resposta\r\n')
    await expect(m.app.digitarAviso(sessao, 'aviso')).rejects.toThrow(/campo de entrada/)
    m.processos[0].produzir(telaSemTerm('> '))
    await m.app.digitarAviso(sessao, 'aviso')
    expect(m.processos[0].escritas).toEqual(['aviso', '\r'])
  })

  it('responder uma decisão com o orquestrador parado no campo ">" entrega o aviso e marca a decisão como avisada', async () => {
    const m = await montar()
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    const r = await Promise.allSettled([m.app.digitarAviso(sessao, 'A'), m.app.digitarAviso(sessao, 'B')])
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(m.processos[0].escritas).toHaveLength(2)
  })

  it('anexar: o retrato traz a tela; os bytes seguintes vão uma vez só à janela', async () => {
    const m = await montar()
    const enviados = m.emitidos
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    const a = m.app.novaConversa(m.projeto, 'a').sessao
    const b = m.app.novaConversa(m.projeto, 'b').sessao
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
    orq = m.app.novaConversa(m.projeto, 'x').sessao
    const outro = m.app.novaConversa(m.projeto, 'y').sessao
    vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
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
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas).toEqual([])
    expect(m.processos[1].escritas).toEqual([])
    // A conversa foi retomada em outro terminal: ele recebe.
    atual = outro
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas).toEqual([])
    expect(m.processos[1].escritas[0]).toContain(`Worker ${w} da task importar parou.`)
  })

  it('worker parado sem o orquestrador esperar: grava worker-terminou e enfileira o aviso; sai só com o orquestrador parado', async () => {
    let orq = ''
    let vinculo: VinculoDoOrquestrador | null = null
    const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), undefined, () => orq)
    orq = m.app.novaConversa(m.projeto, 'x').sessao
    vinculo = { projetoId: 'r1', projetoCaminho: m.projeto.caminho, task: 'importar', confirmada: true, concluida: false, pasta: m.projeto.caminho }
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

    // Orquestrador trabalhando: o aviso fica na fila. Parado e sem pedido na tela: sai.
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas).toEqual([])
    await gancho(m.app, orq, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas[0]).toBe(`Worker ${w} da task importar parou. Rode "orq.mjs worker ler --id ${w}" e continue.`)
    await m.app.entregarAvisosPendentes()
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
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas[0]).toBe(m.aviso)
  })

  it('processo do worker que sai sozinho (crash, /exit): grava worker-terminou e avisa o orquestrador', async () => {
    const m = await comWorker()
    m.processos[1].sair(1)
    expect(m.app.sessoes().find((s) => s.id === m.w)?.encerrada).toBe(true)
    expect(m.terminou()).toBe(1)
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas[0]).toBe(m.aviso)
  })

  it('o Marcus fecha o terminal do worker pelo app: grava worker-terminou e avisa o orquestrador', async () => {
    const m = await comWorker()
    await gancho(m.app, m.w, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
    await m.app.encerrar(m.w)
    expect(m.terminou()).toBe(1)
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas[0]).toBe(m.aviso)
  })

  it('o orquestrador encerra o worker com "worker encerrar": sem worker-terminou e sem aviso', async () => {
    const m = await comWorker()
    const r = await m.comando({ comando: 'encerrar', id: m.w })
    expect(r.ok, r.motivo).toBe(true)
    expect(m.app.sessoes().find((s) => s.id === m.w)?.encerrada).toBe(true)
    expect(m.terminou()).toBe(0)
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas).toEqual([])
  })

  it('o app saindo (encerrarTodos): o worker que sai não gera worker-terminou nem aviso', async () => {
    const m = await comWorker()
    m.app.encerrarTodos()
    expect(m.terminou()).toBe(0)
    // Nada ficou na fila: a conversa retomada e parada não recebe aviso.
    m.app.retomar(m.orq)
    await gancho(m.app, m.orq, { hook_event_name: 'Stop' })
    m.processos[2].produzir('❯ ')
    await m.app.entregarAvisosPendentes()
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
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas).toEqual([])
  })

  it('worker já parado que depois sai: um só worker-terminou e um só aviso, com o aviso na fila ou já entregue', async () => {
    const naFila = await comWorker()
    await gancho(naFila.app, naFila.w, { hook_event_name: 'Stop' })
    naFila.processos[1].sair(0)
    expect(naFila.terminou()).toBe(1)
    await naFila.app.entregarAvisosPendentes()
    await gancho(naFila.app, naFila.orq, { hook_event_name: 'Stop' })
    await naFila.app.entregarAvisosPendentes()
    expect(naFila.processos[0].escritas).toEqual([naFila.aviso, '\r'])

    const entregue = await comWorker()
    await gancho(entregue.app, entregue.w, { hook_event_name: 'Stop' })
    await entregue.app.entregarAvisosPendentes()
    expect(entregue.processos[0].escritas).toEqual([entregue.aviso, '\r'])
    await gancho(entregue.app, entregue.orq, { hook_event_name: 'Stop' })
    entregue.processos[1].sair(0)
    await entregue.app.entregarAvisosPendentes()
    expect(entregue.terminou()).toBe(1)
    expect(entregue.processos[0].escritas).toHaveLength(2)
  })

  it('worker mover: mesmo terminal e processo, task trocada e gravada no catálogo, worker-movido nas duas tasks', async () => {
    let orq = ''
    const vinculos = new Map<string, VinculoDoOrquestrador>()
    const m = await montar((t, k) => (t === orq ? (vinculos.get(k) ?? null) : null), undefined, () => orq)
    orq = m.app.novaConversa(m.projeto, 'x').sessao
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
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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

describe('modelo e effort do worker na linha do claude (U1)', () => {
  /** Orquestrador da task "importar" num terminal do app, que abre workers pelo canal. */
  async function comOrquestrador(extras: string[] = []) {
    let orq = ''
    let vinculo: VinculoDoOrquestrador | null = null
    const m = await montar((t, k) => (t === orq && k === 'importar' ? vinculo : null), undefined, () => orq, { extras })
    orq = m.app.novaConversa(m.projeto, 'x').sessao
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

  it('os quatro ids na posição certa (AT-M03)', async () => {
    const m = await comOrquestrador()
    for (const modelo of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']) {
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
    expect(daConversa.slice(-4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'medium'])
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
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    await m.app.entregarAvisosPendentes()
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
    await m.app.entregarAvisosPendentes()
    expect(m.processos[0].escritas.filter((x) => x === m.aviso)).toHaveLength(1)
  })

  it('a sessão sai com subagente trabalhando: fica interrompido; retomar mantém a lista e soma os novos (AT-S05, M6)', async () => {
    const m = await montar()
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    const { sessao } = m.app.novaConversa(m.projeto, 'x')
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
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'Importar as notas', [], 'economico')
    expect(lerJsonDaConversa(m.projeto.caminho, conversa)).toMatchObject({ gasto: 'economico', gastoAvisado: 'economico', origem: 'app', terminalApp: sessao })
    const args = m.processos[0].args
    expect(args.slice(-5, -1)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'low'])
    expect(args.indexOf('--verbose')).toBeLessThan(args.indexOf('--model'))
    expect(args[args.length - 1]).toMatch(/Modo de gasto: Econômico \(gasto=economico\)\. Leia o pedido do Marcus/)
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ papel: 'orquestrador', gasto: 'economico', modelo: 'claude-opus-5-5', effort: 'low' })
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: 'economico', modelo: 'claude-opus-5-5', effort: 'low' })
  })

  it('Padrão e All In: effort e frase de cada um (AT-G05)', async () => {
    const m = await montar()
    const padrao = m.app.novaConversa(m.projeto, 'a', [], 'padrao')
    expect(fim(m.processos[0].args)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'medium'])
    expect(m.processos[0].args.at(-1)).toContain('Modo de gasto: Padrão (gasto=padrao).')
    expect(lerJsonDaConversa(m.projeto.caminho, padrao.conversa).gasto).toBe('padrao')
    const allIn = m.app.novaConversa(m.projeto, 'b', [], 'all-in')
    expect(fim(m.processos[1].args)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'high'])
    expect(m.processos[1].args.at(-1)).toContain('Modo de gasto: All In (gasto=all-in).')
    expect(lerJsonDaConversa(m.projeto.caminho, allIn.conversa).gasto).toBe('all-in')
  })

  it('valor fora da lista: recusado antes de gravar qualquer coisa (AT-G06)', async () => {
    const m = await montar()
    const imagem = join(m.projeto.caminho, 'print.png')
    writeFileSync(imagem, Buffer.from([1]))
    for (const gasto of ['economico ', 'ECONOMICO', 'modo', '', 42]) {
      expect(() => m.app.novaConversa(m.projeto, 'x', [imagem], gasto)).toThrow('o modo de gasto aceita economico, padrao, all-in')
    }
    expect(existsSync(join(m.projeto.caminho, '.claude'))).toBe(false)
    expect(existsSync(join(m.projeto.caminho, 'dados', 'sessoes.json'))).toBe(false)
    expect(m.app.sessoes()).toHaveLength(0)
    expect(m.processos).toHaveLength(0)
  })

  it('chamada sem gasto (antiga): abre em Padrão (AT-G07)', async () => {
    const m = await montar()
    const { conversa } = m.app.novaConversa(m.projeto, 'x')
    expect(lerJsonDaConversa(m.projeto.caminho, conversa)).toMatchObject({ gasto: 'padrao', gastoAvisado: 'padrao' })
    expect(fim(m.processos[0].args)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'medium'])
  })

  it('o --effort do modo vem depois do --effort da preferência (AT-G08)', async () => {
    const m = await montar(undefined, undefined, undefined, { extras: ['--effort', 'max'] })
    m.app.novaConversa(m.projeto, 'x', [], 'economico')
    const args = m.processos[0].args
    expect(args.lastIndexOf('--effort')).toBeGreaterThan(args.indexOf('--effort'))
    expect(args[args.indexOf('--effort') + 1]).toBe('max')
    expect(args[args.lastIndexOf('--effort') + 1]).toBe('low')
  })

  it('Retomar lê o modo atual da conversa e atualiza o catálogo; aviso ainda pendente não muda a linha (AT-G09, AT-G20)', async () => {
    const m = await montar()
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x', [], 'economico')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.app.encerrarTodos()
    m.app.retomar(sessao)
    let args = ultimaLinha(m)
    expect(args.slice(0, 2)).toEqual(['--resume', claude])
    expect(args.slice(-4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'low'])
    // O modo mudou no arquivo (como a troca da U4 grava): a retomada segue o arquivo, não o catálogo.
    registrarConversa(m.projeto.caminho, conversa, { gasto: 'all-in', gastoAvisado: 'economico' })
    m.processos[m.processos.length - 1].sair(0)
    m.app.retomar(sessao)
    args = ultimaLinha(m)
    expect(args.slice(-4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'high'])
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'all-in', modelo: 'claude-opus-5-5', effort: 'high' })
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: 'all-in', modelo: 'claude-opus-5-5', effort: 'high' })
  })

  it('arquivo da conversa sumiu: vale o modo do catálogo; arquivo sem modo vale mais que o catálogo (Decisão 75)', async () => {
    const m = await montar()
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x', [], 'economico')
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
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x', [], 'economico')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.app.encerrarTodos()
    registrarConversa(m.projeto.caminho, conversa, { gasto: 'all-in', gastoAvisado: 'economico' })
    falhar = true
    const antes = { gasto: 'economico', modelo: 'claude-opus-5-5', effort: 'low' }
    expect(() => m.app.retomar(sessao)).toThrow('o processo não abriu')
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject(antes)
    expect(m.app.sessoes()[0].abertura).toEqual(antes)
    expect(() => m.app.retomarConversa(m.projeto, conversa, claude)).toThrow('o processo não abriu')
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject(antes)
    // Abrindo de novo, o catálogo passa ao modo do arquivo.
    falhar = false
    m.app.retomar(sessao)
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'all-in', modelo: 'claude-opus-5-5', effort: 'high' })
  })

  it('Retomar o orquestrador da task, pelo terminal antigo e por um novo: modo All In do arquivo (AT-G10)', async () => {
    const m = await montar()
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x', [], 'all-in')
    const claude = m.app.sessoes()[0].claudeSessionId as string
    m.app.encerrarTodos()
    expect(m.app.retomarConversa(m.projeto, conversa, claude)).toBe(sessao)
    expect(ultimaLinha(m).slice(-4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'high'])
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'all-in', effort: 'high' })
    // Sem registro no catálogo (apagado): terminal novo, o mesmo modo.
    const outra = 'C-a11a11'
    const outroClaude = '22222222-3333-4444-8555-666666666666'
    registrarConversa(m.projeto.caminho, outra, { agente: 'claude', origem: 'app', claudeSessionId: outroClaude, gasto: 'all-in', gastoAvisado: 'all-in' })
    const novo = m.app.retomarConversa(m.projeto, outra, outroClaude)
    expect(novo).not.toBe(sessao)
    expect(ultimaLinha(m).slice(0, 2)).toEqual(['--resume', outroClaude])
    expect(ultimaLinha(m).slice(-4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'high'])
    expect(doCatalogo(m.projeto.caminho, novo)).toMatchObject({ papel: 'orquestrador', gasto: 'all-in', modelo: 'claude-opus-5-5', effort: 'high' })
  })

  it('Trazer para o app: conversa com modo retoma no perfil; sem modo, como hoje (AT-G11, M12)', async () => {
    const m = await montar()
    registrarConversa(m.projeto.caminho, 'C-b0b0b0', { agente: 'claude', origem: 'app', sessionId: null, gasto: 'padrao' })
    registrarConversa(m.projeto.caminho, 'C-c0c0c0', { agente: 'claude', origem: 'app', sessionId: null })
    const comModo = m.app.trazerDoOrca({ projeto: m.projeto, pasta: m.projeto.caminho, claudeSessionId: '33333333-0000-4000-8000-000000000001', titulo: 'C-b0b0b0', papel: 'orquestrador', conversa: 'C-b0b0b0' })
    expect(m.processos[0].args.slice(-4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'medium'])
    expect(doCatalogo(m.projeto.caminho, comModo)).toMatchObject({ gasto: 'padrao', modelo: 'claude-opus-5-5', effort: 'medium' })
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
    m.app.novaConversa(m.projeto, 'x', [], 'economico')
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
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x', [], 'padrao')
    await gancho(m.app, sessao, { hook_event_name: 'Stop' })
    m.processos[0].produzir('❯ ')
    const entrega = await avisosPara(m, sessao).trocar('r1', conversa, 'economico')
    expect(entrega.aviso).toBe('entregue')
    expect(m.processos[0].escritas).toEqual([avisoDeGasto(conversa, 'economico'), '\r'])
    expect(m.processos[0].escritas.some((t) => t.startsWith('/'))).toBe(false)
    expect(m.processos).toHaveLength(1)
    expect(doCatalogo(m.projeto.caminho, sessao)).toMatchObject({ gasto: 'padrao', modelo: 'claude-opus-5-5', effort: 'medium' })
    expect(m.app.sessoes()[0].abertura).toEqual({ gasto: 'padrao', modelo: 'claude-opus-5-5', effort: 'medium' })
  })

  it('conversa sem modo ganha Padrão pelo seletor: avisa e a retomada seguinte sai com --effort medium (AT-G23)', async () => {
    const m = await montar()
    const { conversa, sessao } = m.app.novaConversa(m.projeto, 'x', [], 'economico')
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
    expect(m.processos[m.processos.length - 1].args.slice(-4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'medium'])
  })
})
