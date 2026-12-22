import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import {
  ESTRATEGIAS,
  ErroRegistro,
  RESPOSTA_DO_CANCELAMENTO_DO_ORQUESTRADOR,
  RESUMO_DA_TASK_CRIADA,
  TIPOS_DO_ORQUESTRADOR,
  acrescentarEvento,
  ajustarTask,
  analisarWorktrees,
  branchesDaTask,
  cancelarTask,
  concluirTask,
  consumoPorEstrategia,
  confirmarTask,
  criarAviso,
  criarDecisao,
  criarTask,
  deduzirFase,
  definirAgora,
  definirEstrategia,
  definirFase,
  desfazerJuncoesNodeModules,
  fecharConfirmacaoDaCancelada,
  filaDe,
  iniciarTask,
  lerAviso,
  lerConversa,
  lerEventos,
  lerTask,
  lerTempoHumano,
  listarAvisos,
  listarDecisoes,
  listarTasks,
  marcarAvisoEntregue,
  moverNaFila,
  pastaTask,
  proporTask,
  proximaDaFila,
  recusaDeConcluir,
  registrarConversa,
  removerWorktrees,
  responderDecisao,
  situacaoNaFila,
  slug,
  tasksDaConversa,
  textoDasHoras,
  textoDoConsumo,
  validarTask,
  vizinhaNaFila
} from './registro.mjs'

const ORQ = join(dirname(fileURLToPath(import.meta.url)), 'orq.mjs')
let projeto

beforeEach(() => {
  projeto = mkdtempSync(join(tmpdir(), 'orq-teste-'))
})
afterEach(() => {
  rmSync(projeto, { recursive: true, force: true })
})

function novaTask(extra = {}) {
  return proporTask(projeto, { titulo: 'Importar notas de serviço', pedido: 'Trazer as notas do mês', ...extra })
}

test('slug tira acentos e símbolos', () => {
  assert.equal(slug('Relatório de Pendências (v2)!'), 'relatorio-de-pendencias-v2')
  assert.equal(slug('???'), 'task')
})

test('propor cria a pasta, o registro e a decisão de confirmação', () => {
  const { task, decisao } = novaTask({ criterios: ['Notas canceladas ficam de fora'] })
  assert.equal(task.id, 'importar-notas-de-servico')
  assert.equal(task.estado, 'proposta')
  assert.equal(decisao.id, 'D-001')
  assert.equal(decisao.tipo, 'confirmar-task')
  const registro = readFileSync(join(pastaTask(projeto, task.id), 'registro.md'), 'utf8')
  assert.match(registro, /Notas canceladas ficam de fora/)
  assert.deepEqual(
    lerEventos(pastaTask(projeto, task.id)).map((e) => e.tipo),
    ['task-proposta', 'decisao-criada']
  )
})

test('duas tasks com o mesmo título recebem ids diferentes', () => {
  assert.equal(novaTask().task.id, 'importar-notas-de-servico')
  assert.equal(novaTask().task.id, 'importar-notas-de-servico-2')
})

test('estratégia só depois de a task ser confirmada', () => {
  const { task } = novaTask()
  assert.throws(() => definirEstrategia(projeto, task.id, 'explorar-antes', 'código novo'), ErroRegistro)
  confirmarTask(projeto, task.id)
  const depois = definirEstrategia(projeto, task.id, 'explorar-antes', 'código novo')
  assert.deepEqual(depois.estrategia, { nome: 'explorar-antes', motivo: 'código novo' })
  assert.throws(() => definirEstrategia(projeto, task.id, 'inventada', 'x'), /estratégia desconhecida/)
})

test('responder grava uma vez e recusa a segunda', () => {
  const { task } = novaTask()
  const primeira = responderDecisao(projeto, task.id, 'D-001', '  Confirmar  ')
  assert.equal(primeira.jaRespondida, false)
  assert.equal(primeira.decisao.resposta, 'Confirmar')
  const segunda = responderDecisao(projeto, task.id, 'D-001', 'outra coisa')
  assert.equal(segunda.jaRespondida, true)
  assert.equal(listarDecisoes(pastaTask(projeto, task.id))[0].resposta, 'Confirmar')
  assert.throws(() => responderDecisao(projeto, task.id, 'D-001', '   '), /resposta vazia/)
  assert.throws(() => responderDecisao(projeto, task.id, '../x', 'a'), /id de decisão inválido/)
})

test('ajuste pedido pelo Marcus refaz a confirmação, e só antes de confirmar', () => {
  const { task } = novaTask()
  assert.throws(() => ajustarTask(projeto, task.id, { pedido: 'x' }), /já existe uma confirmação/)
  responderDecisao(projeto, task.id, 'D-001', 'Só as notas de serviço, não as de produto')
  const { task: ajustada, decisao } = ajustarTask(projeto, task.id, { pedido: 'Trazer só as notas de serviço do mês' })
  assert.equal(ajustada.pedido, 'Trazer só as notas de serviço do mês')
  assert.equal(ajustada.titulo, task.titulo)
  assert.equal(decisao.id, 'D-002')
  assert.equal(decisao.tipo, 'confirmar-task')
  responderDecisao(projeto, task.id, 'D-002', 'Confirmar')
  confirmarTask(projeto, task.id)
  assert.throws(() => ajustarTask(projeto, task.id, { pedido: 'y' }), /só uma task ainda não confirmada/)
})

test('decisões são numeradas em sequência e validam a categoria', () => {
  const { task } = novaTask()
  const segunda = criarDecisao(projeto, task.id, { categoria: 'irreversivel', pergunta: 'Rodar a migration?' })
  assert.equal(segunda.id, 'D-002')
  assert.throws(() => criarDecisao(projeto, task.id, { categoria: 'gosto', pergunta: 'x' }), /categoria desconhecida/)
})

test('confirmar-tarefa guarda a Tarefa proposta e exige que ela venha (T14); as outras decisões não levam o campo', () => {
  const { task } = novaTask()
  const tarefa = { nome: 'Conferir X', pedido: 'confira X', projetoId: 'r1', horario: '0 9 * * *', computerUse: false, apps: [] }
  const d = criarDecisao(projeto, task.id, { tipo: 'confirmar-tarefa', categoria: 'escopo', pergunta: 'Criar a Tarefa "Conferir X"?', tarefa })
  assert.equal(d.tipo, 'confirmar-tarefa')
  assert.deepEqual(listarDecisoes(pastaTask(projeto, task.id)).find((x) => x.id === d.id).tarefa, tarefa)
  assert.throws(() => criarDecisao(projeto, task.id, { tipo: 'confirmar-tarefa', categoria: 'escopo', pergunta: 'x' }), /exige a Tarefa proposta/)
  const comum = criarDecisao(projeto, task.id, { categoria: 'escopo', pergunta: 'y', tarefa })
  assert.equal('tarefa' in comum, false)
})

test('fase: a fixada vence; senão vem dos documentos SDD', () => {
  const { task } = novaTask({ sdd: 'IMPORTAR_NOTAS' })
  const features = join(projeto, '.claude', 'sdd', 'features')
  mkdirSync(features, { recursive: true })
  assert.equal(deduzirFase(projeto, lerTask(projeto, task.id)), null)
  writeFileSync(join(features, 'BRAINSTORM_IMPORTAR_NOTAS.md'), '')
  assert.equal(deduzirFase(projeto, lerTask(projeto, task.id)), 'brainstorm')
  writeFileSync(join(features, 'DESIGN_IMPORTAR_NOTAS.md'), '')
  assert.equal(deduzirFase(projeto, lerTask(projeto, task.id)), 'design')
  mkdirSync(join(projeto, '.claude', 'sdd', 'reports'), { recursive: true })
  writeFileSync(join(projeto, '.claude', 'sdd', 'reports', 'BUILD_REPORT_IMPORTAR_NOTAS.md'), '')
  assert.equal(deduzirFase(projeto, lerTask(projeto, task.id)), 'build')
  definirFase(projeto, task.id, 'define')
  assert.equal(deduzirFase(projeto, lerTask(projeto, task.id)), 'define')
})

test('uma task com arquivo inválido não derruba a lista', () => {
  const { task } = novaTask()
  mkdirSync(join(projeto, '.claude', 'orq', 'tasks', 'quebrada'), { recursive: true })
  writeFileSync(join(projeto, '.claude', 'orq', 'tasks', 'quebrada', 'task.json'), '{ não é json')
  const lista = listarTasks(projeto)
  assert.equal(lista.length, 2)
  assert.ok(lista.find((t) => t.id === task.id && !t.erro))
  assert.ok(lista.find((t) => t.id === 'quebrada' && t.erro))
})

test('linha de evento cortada é ignorada; tipo desconhecido é recusado', () => {
  const { task } = novaTask()
  const pasta = pastaTask(projeto, task.id)
  writeFileSync(join(pasta, 'eventos.jsonl'), '{"v":1,"tipo":"nota"}\n{"v":1,"tip', 'utf8')
  assert.equal(lerEventos(pasta).length, 1)
  assert.throws(() => acrescentarEvento(pasta, { tipo: 'qualquer' }), /tipo de evento desconhecido/)
})

test('lerEventos com limite lê só a cauda e devolve o mesmo que ler o arquivo inteiro e cortar (S1 do mapa dos travamentos)', () => {
  const { task } = novaTask()
  const pasta = pastaTask(projeto, task.id)
  // O jeito de antes: o arquivo inteiro, linha a linha, e os últimos `limite`.
  const inteiro = (limite) => {
    const eventos = []
    for (const linha of readFileSync(join(pasta, 'eventos.jsonl'), 'utf8').split('\n')) {
      if (!linha.trim()) continue
      try {
        eventos.push(JSON.parse(linha))
      } catch {
        // cortada
      }
    }
    return eventos.slice(-limite)
  }
  // Gerador determinístico: linhas boas (com acentos e emoji, que viram vários bytes), cortadas, em branco, com \r\n,
  // longas (maiores que o pedaço) e o literal null; com e sem \n no fim do arquivo.
  let semente = 7
  const sorteio = (n) => {
    semente = (semente * 1103515245 + 12345) % 2 ** 31
    return semente % n
  }
  const linha = (i) => {
    const tipo = sorteio(10)
    if (tipo === 0) return ''
    if (tipo === 1) return '   '
    if (tipo === 2) return `{"v":1,"tipo":"nota","resumo":"cort`
    if (tipo === 3) return `${JSON.stringify({ v: 1, tipo: 'nota', resumo: `ação ${i} 🚀` })}\r`
    if (tipo === 4) return JSON.stringify({ v: 1, tipo: 'nota', resumo: `longa ${i} ${'é'.repeat(300 + sorteio(500))}` })
    if (tipo === 5) return 'null'
    return JSON.stringify({ v: 1, tipo: 'nota', resumo: `evento ${i} — ${'ç'.repeat(sorteio(40))}` })
  }
  for (let arquivo = 0; arquivo < 20; arquivo += 1) {
    const linhas = Array.from({ length: sorteio(120) }, (_, i) => linha(i))
    writeFileSync(join(pasta, 'eventos.jsonl'), linhas.join('\n') + (sorteio(2) ? '\n' : ''), 'utf8')
    for (const limite of [1, 2, 5, 37, 200, 10_000]) {
      for (const pedaco of [17, 64, 333, 65_536]) {
        assert.deepEqual(lerEventos(pasta, limite, pedaco), inteiro(limite), `arquivo ${arquivo}, limite ${limite}, pedaço ${pedaco}`)
      }
    }
  }
  // Sem limite útil, como antes: o arquivo inteiro.
  for (const limite of [Infinity, 0, Number.NaN, 2.5, -3]) assert.deepEqual(lerEventos(pasta, limite), inteiro(limite), `limite ${limite}`)
  writeFileSync(join(pasta, 'eventos.jsonl'), '', 'utf8')
  assert.deepEqual(lerEventos(pasta, 200), [])
})

test('id de task não pode sair da pasta', () => {
  assert.throws(() => pastaTask(projeto, '../fora'), /id de task inválido/)
})

test('conversa', () => {
  registrarConversa(projeto, 'C-ab12cd', { agente: 'claude', sessionId: 's1' })
  registrarConversa(projeto, 'C-ab12cd', { terminalId: 't1' })
  const conversa = lerConversa(projeto, 'C-ab12cd')
  assert.equal(conversa.sessionId, 's1')
  assert.equal(conversa.terminalId, 't1')
  assert.equal(lerConversa(projeto, 'C-nada00'), null)
  assert.throws(() => registrarConversa(projeto, '../x', {}), /id de conversa inválido/)
})

test('script orq: fluxo completo pela linha de comando', () => {
  const orq = (...args) => JSON.parse(execFileSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' }))
  const { task } = orq('task', 'propor', '--titulo', 'Corrigir testes', '--pedido', 'Suíte falhando', '--criterio', 'Tudo verde')
  assert.equal(task.criterios[0], 'Tudo verde')

  const cedo = spawnSync(process.execPath, [ORQ, 'task', 'confirmar', '--task', task.id, '--projeto', projeto], { encoding: 'utf8' })
  assert.equal(cedo.status, 1)
  assert.match(cedo.stderr, /ainda não respondeu D-001/)

  responderDecisao(projeto, task.id, 'D-001', 'Confirmar')
  assert.equal(orq('task', 'confirmar', '--task', task.id).estado, 'confirmada')
  assert.equal(orq('estrategia', '--task', task.id, '--nome', 'corrigir-ate-passar', '--motivo', 'há testes falhando').estrategia.nome, 'corrigir-ate-passar')
  assert.equal(orq('decisao', '--task', task.id, '--categoria', 'tecnica', '--pergunta', 'A ou B?', '--opcao', 'A', '--opcao', 'B').opcoes.length, 2)
  assert.equal(orq('evento', '--task', task.id, '--tipo', 'worker-entrega', '--resumo', 'feito', '--status', 'DONE').gravado, true)

  const [resumo] = orq('listar', '--task', task.id)
  assert.equal(resumo.decisoes.length, 2)
  assert.equal(resumo.ultimosEventos.at(-1).status, 'DONE')

  const errado = spawnSync(process.execPath, [ORQ, 'evento', '--task', task.id, '--tipo', 'inventado', '--projeto', projeto], { encoding: 'utf8' })
  assert.equal(errado.status, 1)
})

test('agora: grava o resumo com a hora, deixa o histórico e listar devolve o atual', () => {
  const orq = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' })
  const { task } = novaTask()

  const duasLinhas = 'Lendo o pedido.\nDepois: propor os critérios.'
  const primeiro = orq('agora', '--task', task.id, '--texto', 'Lendo o pedido.\r\n\r\nDepois: propor os critérios. ')
  assert.equal(primeiro.status, 0, primeiro.stderr)
  const gravada = JSON.parse(primeiro.stdout)
  assert.equal(gravada.agora.texto, duasLinhas)
  assert.ok(!Number.isNaN(Date.parse(gravada.agora.em)))

  assert.equal(orq('agora', '--task', task.id, '--texto', '  Worker codex escrevendo os testes.  ').status, 0)
  const [listada] = JSON.parse(orq('listar', '--task', task.id).stdout)
  assert.equal(listada.agora.texto, 'Worker codex escrevendo os testes.')
  assert.equal(lerTask(projeto, task.id).agora.texto, 'Worker codex escrevendo os testes.')

  const eventos = lerEventos(pastaTask(projeto, task.id)).filter((e) => e.tipo === 'agora')
  assert.deepEqual(eventos.map((e) => e.resumo), [duasLinhas, 'Worker codex escrevendo os testes.'])
  assert.equal(eventos.at(-1).ator, 'orquestrador')
  assert.equal(eventos.at(-1).em, listada.agora.em)

  for (const [args, erro] of [
    [['--texto', ''], /vazio/],
    [['--texto', '   \n  '], /vazio/],
    [[], /vazio/],
    [['--texto', 'x'.repeat(301)], /301 caracteres; o limite é 300/],
    [['--texto', 'a\nb\nc\nd'], /4 linhas/]
  ]) {
    const recusado = orq('agora', '--task', task.id, ...args)
    assert.equal(recusado.status, 1, `deveria recusar ${JSON.stringify(args)}`)
    assert.match(recusado.stderr, erro)
  }
  assert.equal(lerTask(projeto, task.id).agora.texto, 'Worker codex escrevendo os testes.')
  assert.equal(lerEventos(pastaTask(projeto, task.id)).filter((e) => e.tipo === 'agora').length, 2)
  assert.equal(definirAgora(projeto, task.id, 'y'.repeat(300)).agora.texto.length, 300)
  assert.throws(() => definirAgora(projeto, 'nao-existe', 'oi'), /task não encontrada/)
  assert.match(orq('ajuda').stdout, /agora +--task ID --texto/)
})

const rodar = promisify(execFile)

test('decisões criadas ao mesmo tempo por processos diferentes não se sobrescrevem', async () => {
  const { task } = novaTask()
  const saidas = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      rodar(process.execPath, [ORQ, 'decisao', '--task', task.id, '--categoria', 'tecnica', '--pergunta', `Pergunta ${i}`, '--projeto', projeto])
    )
  )
  const ids = saidas.map((s) => JSON.parse(s.stdout).id)
  assert.equal(new Set(ids).size, 8, `ids repetidos: ${ids.join(', ')}`)
  const decisoes = listarDecisoes(pastaTask(projeto, task.id))
  assert.equal(decisoes.length, 9)
  assert.equal(new Set(decisoes.map((d) => d.pergunta)).size, 9)
})

test('tasks com o mesmo título propostas ao mesmo tempo recebem pastas diferentes', async () => {
  const saidas = await Promise.all(
    Array.from({ length: 5 }, () =>
      rodar(process.execPath, [ORQ, 'task', 'propor', '--titulo', 'Mesma task', '--pedido', 'igual', '--projeto', projeto])
    )
  )
  const ids = saidas.map((s) => JSON.parse(s.stdout).task.id)
  assert.equal(new Set(ids).size, 5, `ids repetidos: ${ids.join(', ')}`)
  assert.equal(listarTasks(projeto).filter((t) => !t.erro).length, 5)
})

test('o orquestrador não consegue forjar quem decidiu', () => {
  const { task } = novaTask()
  const orq = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--task', task.id, '--projeto', projeto], { encoding: 'utf8' })
  for (const tipo of ['permissao', 'decisao-respondida', 'task-confirmada', 'estrategia']) {
    const recusado = orq('evento', '--tipo', tipo, '--resumo', 'permitido pelo Marcus')
    assert.equal(recusado.status, 1, `${tipo} deveria ser recusado`)
    assert.match(recusado.stderr, /não pode ser gravado pelo script/)
  }
  assert.equal(orq('evento', '--tipo', 'nota', '--resumo', 'ok', '--ator', 'marcus', '--em', '2000-01-01').status, 0)
  const nota = lerEventos(pastaTask(projeto, task.id)).at(-1)
  assert.equal(nota.ator, 'orquestrador')
  assert.notEqual(nota.em, '2000-01-01')
})

test('arquivo de decisão que não é um objeto vira erro daquele item', () => {
  const { task } = novaTask()
  const pasta = pastaTask(projeto, task.id)
  writeFileSync(join(pasta, 'decisoes', 'D-002.json'), 'null')
  const decisoes = listarDecisoes(pasta)
  assert.equal(decisoes.length, 2)
  assert.equal(decisoes[1].id, 'D-002')
  assert.ok(decisoes[1].erro)
  assert.throws(() => responderDecisao(projeto, task.id, 'D-002', 'x'), /decisão ilegível/)
})

test('executar-por-unidade é aceita e listada na ajuda', () => {
  const { task } = novaTask()
  responderDecisao(projeto, task.id, 'D-001', 'Confirmar')
  confirmarTask(projeto, task.id)
  const depois = definirEstrategia(projeto, task.id, 'executar-por-unidade', 'BRAINSTORM com quebra em unidades')
  assert.equal(depois.estrategia.nome, 'executar-por-unidade')
  assert.equal(ESTRATEGIAS['executar-por-unidade'], 'Executar por unidade')
  assert.match(execFileSync(process.execPath, [ORQ, 'ajuda'], { encoding: 'utf8' }), /executar-por-unidade/)
})

test('toda estratégia, menos direto, tem a sua referência', () => {
  const pasta = join(dirname(fileURLToPath(import.meta.url)), '..', 'references', 'estrategias')
  for (const nome of Object.keys(ESTRATEGIAS).filter((n) => n !== 'direto')) {
    assert.ok(existsSync(join(pasta, `${nome}.md`)), `falta references/estrategias/${nome}.md`)
  }
})

test('nomes herdados de Object não são estratégias', () => {
  const { task } = novaTask()
  responderDecisao(projeto, task.id, 'D-001', 'Confirmar')
  confirmarTask(projeto, task.id)
  for (const nome of ['constructor', 'toString', '__proto__']) {
    assert.throws(() => definirEstrategia(projeto, task.id, nome, 'x'), /estratégia desconhecida/)
  }
})

test('criar: pedido claro entra confirmado, sem decisão, com o evento que diz quem confirmou', () => {
  const { task } = criarTask(projeto, {
    titulo: 'Exportar relatório',
    pedido: 'Botão que exporta o relatório mensal em CSV',
    criterios: ['  O CSV abre no Excel  '],
    sdd: 'EXPORTAR',
    conversa: 'C-ab12cd'
  })
  assert.equal(task.estado, 'confirmada')
  assert.deepEqual(task.criterios, ['O CSV abre no Excel'])
  assert.equal(task.conversa, 'C-ab12cd')
  const pasta = pastaTask(projeto, task.id)
  assert.deepEqual(listarDecisoes(pasta), [])
  const eventos = lerEventos(pasta)
  assert.deepEqual(eventos.map((e) => e.tipo), ['task-confirmada'])
  assert.equal(eventos[0].ator, 'orquestrador')
  assert.equal(eventos[0].origem, 'pedido-claro')
  assert.equal(eventos[0].resumo, RESUMO_DA_TASK_CRIADA)
  assert.match(readFileSync(join(pasta, 'registro.md'), 'utf8'), /O CSV abre no Excel[\s\S]*entrou confirmada/)
  // Estratégia pode vir logo em seguida, sem esperar o Marcus.
  assert.equal(definirEstrategia(projeto, task.id, 'direto', 'um arquivo').estrategia.nome, 'direto')
})

test('criar recusa pedido sem critério, critério vazio, título ou pedido em branco', () => {
  assert.throws(() => criarTask(projeto, { titulo: 'X', pedido: 'p' }), /ao menos um --criterio/)
  assert.throws(() => criarTask(projeto, { titulo: 'X', pedido: 'p', criterios: ['ok', '  '] }), /--criterio vazio/)
  assert.throws(() => criarTask(projeto, { titulo: '  ', pedido: 'p', criterios: ['c'] }), /exige --titulo e --pedido/)
  assert.throws(() => criarTask(projeto, { titulo: 'X', pedido: '', criterios: ['c'] }), /exige --titulo e --pedido/)
  assert.deepEqual(listarTasks(projeto), [])
})

test('ajustar task criada já confirmada corrige sem cartão; a confirmada pelo cartão continua travada', () => {
  const { task } = criarTask(projeto, { titulo: 'Exportar', pedido: 'CSV', criterios: ['abre no Excel'] })
  const { task: ajustada, decisao } = ajustarTask(projeto, task.id, { pedido: 'CSV e XLSX', criterios: ['os dois abrem'] })
  assert.equal(decisao, null)
  assert.equal(ajustada.estado, 'confirmada')
  assert.deepEqual(ajustada.criterios, ['os dois abrem'])
  const pasta = pastaTask(projeto, task.id)
  assert.deepEqual(listarDecisoes(pasta), [])
  assert.match(lerEventos(pasta).at(-1).resumo, /corrigido pelo Marcus: CSV e XLSX/)

  const { task: outra } = novaTask()
  responderDecisao(projeto, outra.id, 'D-001', 'Confirmar')
  confirmarTask(projeto, outra.id)
  assert.throws(() => ajustarTask(projeto, outra.id, { pedido: 'y' }), /só uma task ainda não confirmada/)
})

test('script orq: task criar pela linha de comando e recusa de opções inválidas', () => {
  const orq = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' })
  const ok = orq('task', 'criar', '--titulo', 'Corrigir login', '--pedido', 'Login cai com senha longa', '--criterio', 'Senha de 80 caracteres entra', '--conversa', 'C-ab12cd')
  assert.equal(ok.status, 0, ok.stderr)
  const { task } = JSON.parse(ok.stdout)
  assert.equal(task.estado, 'confirmada')
  assert.deepEqual(listarDecisoes(pastaTask(projeto, task.id)), [])
  assert.equal(lerEventos(pastaTask(projeto, task.id)).at(-1).tipo, 'task-confirmada')

  // Já confirmada: `task confirmar` não grava uma segunda confirmação.
  const deNovo = orq('task', 'confirmar', '--task', task.id)
  assert.equal(deNovo.status, 1)
  assert.match(deNovo.stderr, /não está proposta/)

  for (const [args, erro] of [
    [['--titulo', 'A', '--pedido', 'p'], /falta --criterio/],
    [['--pedido', 'p', '--criterio', 'c'], /falta --titulo/],
    [['--titulo', 'A', '--pedido', 'p', '--criterio', 'c', '--estado', 'concluida'], /não aceita --estado/],
    [['--titulo', 'A', '--pedido', 'p', '--criterio', 'c', '--confirmada', 'sim'], /não aceita --confirmada/],
    [['--titulo', 'A', '--pedido', 'p', '--criterio'], /--criterio exige um valor/]
  ]) {
    const recusado = orq('task', 'criar', ...args)
    assert.equal(recusado.status, 1, `deveria recusar ${JSON.stringify(args)}`)
    assert.match(recusado.stderr, erro)
  }
  assert.equal(listarTasks(projeto).length, 1)
  assert.match(orq('ajuda').stdout, /task criar +--titulo T --pedido P --criterio C/)
})

test('integracao: o orquestrador grava o merge local feito, com commits e arquivos', () => {
  const { task } = criarTask(projeto, { titulo: 'Merge', pedido: 'p', criterios: ['c'] })
  const orq = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' })
  const r = orq('evento', '--task', task.id, '--tipo', 'integracao', '--resumo', 'orq/conversa/C-ab12cd em main', '--branch', 'orq/conversa/C-ab12cd', '--base', 'main', '--commits', 'abc123 feat: x', '--arquivos', 'app/a.ts, README.md')
  assert.equal(r.status, 0, r.stderr)
  const e = lerEventos(pastaTask(projeto, task.id)).at(-1)
  assert.deepEqual(
    { tipo: e.tipo, ator: e.ator, base: e.base, commits: e.commits, arquivos: e.arquivos },
    { tipo: 'integracao', ator: 'orquestrador', base: 'main', commits: 'abc123 feat: x', arquivos: 'app/a.ts, README.md' }
  )
  assert.ok(TIPOS_DO_ORQUESTRADOR.includes('integracao'))
})

test('worker-movido: o app grava pelo registro, mas o script não aceita como evento do orquestrador', () => {
  const { task } = proporTask(projeto, { titulo: 'Dividir', pedido: 'p', criterios: [] })
  const pasta = pastaTask(projeto, task.id)
  acrescentarEvento(pasta, { tipo: 'worker-movido', ator: 'orquestrador', workerApp: 'T-1b50ef1f', para: 'outra', resumo: 'passou para a task outra' })
  assert.deepEqual(
    { tipo: lerEventos(pasta).at(-1).tipo, para: lerEventos(pasta).at(-1).para },
    { tipo: 'worker-movido', para: 'outra' }
  )
  const pelaLinha = spawnSync(process.execPath, [ORQ, 'evento', '--task', task.id, '--tipo', 'worker-movido', '--workerApp', 'T-1b50ef1f', '--projeto', projeto], { encoding: 'utf8' })
  assert.equal(pelaLinha.status, 1)
  assert.match(pelaLinha.stderr, /não pode ser gravado pelo script/)
})

test('evento worker-iniciado: sem --workerApp do app é recusado; com ele, grava', () => {
  const { task } = proporTask(projeto, { titulo: 'Abrir', pedido: 'p', criterios: [] })
  const orq = (...args) => spawnSync(process.execPath, [ORQ, 'evento', '--task', task.id, '--tipo', 'worker-iniciado', '--resumo', 'w', ...args, '--projeto', projeto], { encoding: 'utf8' })
  for (const extra of [[], ['--workerApp', 'ctx_1'], ['--workerApp', '']]) {
    const recusado = orq(...extra)
    assert.equal(recusado.status, 1, extra.join(' '))
    assert.match(recusado.stderr, /worker-iniciado exige --workerApp T-xxxxxxxx .*worker abrir/)
  }
  assert.equal(lerEventos(pastaTask(projeto, task.id)).some((e) => e.tipo === 'worker-iniciado'), false)
  assert.equal(orq('--workerApp', 'T-0000000a').status, 0)
  assert.equal(lerEventos(pastaTask(projeto, task.id)).at(-1).workerApp, 'T-0000000a')
})

// ---- fila de tasks por sessão (frente 5) ----

const CONVERSA = 'C-fila01'
// Task comum exige ao menos um critério (regra do `task criar` desde 2b48122); a rápida dispensa.
const pedidoDoMarcus = (titulo, extra = {}) =>
  criarTask(projeto, { titulo, pedido: `pedido ${titulo}`, conversa: CONVERSA, trecho: `faz ${titulo}`, criterios: [`${titulo} pronta`], ...extra }).task
const situacoes = (conversa = CONVERSA) => tasksDaConversa(projeto, conversa).map((t) => `${t.id}:${situacaoNaFila(t)}`)
const tiposDe = (id) => lerEventos(pastaTask(projeto, id)).map((e) => e.tipo)
const arquivoDa = (id) => join(pastaTask(projeto, id), 'task.json')

/** Grava uma task como o registro anterior à fila gravava (sem o campo `fila`). */
function taskAntiga(id, estado, criadaEm, conversa = CONVERSA) {
  mkdirSync(pastaTask(projeto, id), { recursive: true })
  const task = { v: 1, id, titulo: id, pedido: 'p', criterios: [], estado, estrategia: null, sdd: null, fase: null, conversa, criadaEm }
  writeFileSync(arquivoDa(id), `${JSON.stringify(task, null, 2)}\n`, 'utf8')
  return task
}

test('AT-F01: pedido claro numa conversa vazia vira task em andamento, sem cartão e com o trecho', () => {
  const { task, situacao } = criarTask(projeto, {
    titulo: 'Corrigir título',
    pedido: 'O título some na conversa nova',
    conversa: CONVERSA,
    trecho: '  corrige o título\nque some na conversa nova ',
    criterios: ['título aparece']
  })
  assert.equal(situacao, 'em-andamento')
  assert.equal(task.estado, 'confirmada')
  assert.equal(task.conversa, CONVERSA)
  assert.deepEqual(
    { origem: task.fila.origem, trecho: task.fila.trecho, modo: task.fila.modo, rapida: task.fila.rapida },
    { origem: 'marcus', trecho: 'corrige o título que some na conversa nova', modo: 'fila', rapida: false }
  )
  assert.equal(task.fila.iniciadaEm, task.criadaEm)
  assert.equal(existsSync(join(pastaTask(projeto, task.id), 'decisoes')), false)
  assert.equal(listarDecisoes(pastaTask(projeto, task.id)).length, 0)
  assert.ok(existsSync(join(pastaTask(projeto, task.id), 'registro.md')))
  assert.deepEqual(tiposDe(task.id), ['task-criada', 'task-iniciada'])
  assert.equal(lerEventos(pastaTask(projeto, task.id))[0].trecho, 'corrige o título que some na conversa nova')
})

test('AT-F02: com A em andamento, sem --modo recusa; fila fica pendente; paralelo começa; A não muda', () => {
  const a = pedidoDoMarcus('a')
  const antesDeA = readFileSync(arquivoDa(a.id), 'utf8')
  const eventosDeA = tiposDe(a.id)
  assert.throws(() => pedidoDoMarcus('b'), /a conversa C-fila01 tem a em andamento; diga --modo fila ou paralelo e --motivo/)
  assert.equal(listarTasks(projeto).length, 1, 'a recusa não cria pasta')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'mexe no mesmo Compositor que a' })
  const c = pedidoDoMarcus('c', { modo: 'paralelo', motivo: 'só o Quadro, independente' })
  assert.deepEqual(situacoes(), ['a:em-andamento', 'b:pendente', 'c:em-andamento'])
  assert.deepEqual([b.fila.modo, b.fila.motivo], ['fila', 'mexe no mesmo Compositor que a'])
  assert.deepEqual([c.fila.modo, c.fila.motivo], ['paralelo', 'só o Quadro, independente'])
  assert.deepEqual(tiposDe(b.id), ['task-criada'])
  assert.deepEqual(tiposDe(c.id), ['task-criada', 'task-iniciada'])
  assert.equal(readFileSync(arquivoDa(a.id), 'utf8'), antesDeA)
  assert.deepEqual(tiposDe(a.id), eventosDeA)
  assert.throws(() => pedidoDoMarcus('d'), /a em andamento.*b pendente|c em andamento/)
})

test('fila com só pendentes na frente também espera; fila sem nada na frente começa', () => {
  const a = pedidoDoMarcus('a')
  pedidoDoMarcus('b', { modo: 'fila', motivo: 'depois de a' })
  cancelarTask(projeto, a.id, { motivo: 'o Marcus desistiu' })
  pedidoDoMarcus('c', { modo: 'fila', motivo: 'atrás de b' })
  assert.deepEqual(situacoes(), ['a:cancelada', 'b:pendente', 'c:pendente'])
  const outra = criarTask(projeto, { titulo: 'x', pedido: 'p', conversa: 'C-outra1', trecho: 't', criterios: ['c'], modo: 'fila', motivo: 'm' })
  assert.equal(outra.situacao, 'em-andamento', 'a fila de outra conversa não conta')
})

test('task criar valida conversa, trecho, modo, motivo e resposta antes de criar a pasta', () => {
  const base = { titulo: 'T', pedido: 'p', conversa: CONVERSA, trecho: 'faz', criterios: ['c'] }
  for (const [mudanca, erro] of [
    [{ titulo: '' }, /exige --titulo e --pedido/],
    [{ conversa: undefined }, /exige --conversa C-xxxxxx/],
    [{ conversa: '../x' }, /exige --conversa C-xxxxxx/],
    [{ trecho: '   ' }, /exige --trecho/],
    [{ trecho: 'x'.repeat(301) }, /de 1 a 300 caracteres/],
    [{ modo: 'fila' }, /--modo vai junto de --motivo/],
    [{ motivo: 'porque sim' }, /--motivo vai junto de --modo/],
    [{ modo: 'depois', motivo: 'm' }, /--modo aceita fila ou paralelo/],
    [{ resposta: 'oi' }, /--resposta vai só com --rapida/],
    [{ rapida: true }, /task rápida exige --resposta/],
    [{ rapida: true, resposta: 'r', modo: 'fila', motivo: 'm' }, /task rápida não entra na fila/]
  ]) {
    assert.throws(() => criarTask(projeto, { ...base, ...mudanca }), erro, JSON.stringify(mudanca))
  }
  assert.equal(listarTasks(projeto).length, 0)
  assert.equal(criarTask(projeto, { ...base, trecho: 'x'.repeat(300) }).task.fila.trecho.length, 300)
})

test('Q1: task rápida nasce concluída, sem registro.md nem decisões, com a resposta no evento', () => {
  const a = pedidoDoMarcus('a')
  const { task, situacao } = criarTask(projeto, {
    titulo: 'Quantas tasks abertas?',
    pedido: 'Pergunta sobre o quadro',
    conversa: CONVERSA,
    trecho: 'quantas tasks estão abertas?',
    rapida: true,
    resposta: 'Uma: a, em andamento.'
  })
  assert.equal(situacao, 'concluida')
  assert.equal(task.estado, 'concluida')
  assert.equal(task.fila.rapida, true)
  assert.equal(task.fila.origem, 'marcus')
  assert.equal(task.fila.iniciadaEm, task.criadaEm)
  const pasta = pastaTask(projeto, task.id)
  assert.equal(existsSync(join(pasta, 'registro.md')), false)
  assert.equal(existsSync(join(pasta, 'decisoes')), false)
  const eventos = lerEventos(pasta)
  assert.deepEqual(eventos.map((e) => e.tipo), ['task-criada', 'task-concluida'])
  assert.equal(eventos[1].resumo, 'Uma: a, em andamento.')
  assert.deepEqual(situacoes(), ['a:em-andamento', `${task.id}:concluida`])
  assert.equal(proximaDaFila(projeto, CONVERSA), null)
})

test('M13 / Decisão 63: task antiga sem fila é normalizada só na leitura e nunca vira pendente', () => {
  taskAntiga('antiga-proposta', 'proposta', '2026-11-20T10:00:00.000Z')
  taskAntiga('antiga-confirmada', 'confirmada', '2026-11-20T11:00:00.000Z')
  taskAntiga('antiga-concluida', 'concluida', '2026-11-20T09:00:00.000Z')
  taskAntiga('antiga-cancelada', 'cancelada', '2026-11-20T12:00:00.000Z')
  const antes = Object.fromEntries(listarTasks(projeto).map((t) => [t.id, readFileSync(arquivoDa(t.id), 'utf8')]))
  assert.deepEqual(situacoes(), [
    'antiga-concluida:concluida',
    'antiga-proposta:a-confirmar',
    'antiga-confirmada:em-andamento',
    'antiga-cancelada:cancelada'
  ])
  const confirmada = lerTask(projeto, 'antiga-confirmada')
  assert.deepEqual(filaDe(confirmada), {
    ordem: Date.parse('2026-11-20T11:00:00.000Z'),
    origem: null,
    trecho: null,
    modo: null,
    motivo: null,
    iniciadaEm: '2026-11-20T11:00:00.000Z',
    rapida: false,
    cancelamento: null
  })
  assert.equal(filaDe(lerTask(projeto, 'antiga-proposta')).iniciadaEm, null)
  assert.equal(proximaDaFila(projeto, CONVERSA), null)
  for (const [id, texto] of Object.entries(antes)) assert.equal(readFileSync(arquivoDa(id), 'utf8'), texto, `${id} foi regravada`)
})

test('validarTask confere o campo fila quando ele existe', () => {
  const base = { v: 1, id: 'x', titulo: 't', pedido: 'p', estado: 'confirmada', criadaEm: '2026-11-24T10:00:00.000Z' }
  assert.deepEqual(validarTask(base), [])
  assert.deepEqual(validarTask({ ...base, fila: null }), [])
  assert.deepEqual(validarTask({ ...base, fila: { ordem: 1, origem: 'marcus', modo: 'fila', iniciadaEm: null, rapida: false } }), [])
  assert.match(validarTask({ ...base, fila: 'sim' }).join(), /fila deve ser um objeto/)
  assert.match(validarTask({ ...base, fila: { ordem: '1' } }).join(), /fila.ordem deve ser um número/)
  assert.match(validarTask({ ...base, fila: { ordem: 1, modo: 'depois' } }).join(), /fila.modo desconhecido/)
  assert.match(validarTask({ ...base, fila: { ordem: 1, origem: 'outro' } }).join(), /fila.origem desconhecida/)
  assert.match(validarTask({ ...base, fila: { ordem: 1, iniciadaEm: 3 } }).join(), /fila.iniciadaEm/)
  assert.match(validarTask({ ...base, fila: { ordem: 1, rapida: 'sim' } }).join(), /fila.rapida/)
  // Mexido à mão: a task volta como erro na lista, como hoje.
  const { id } = pedidoDoMarcus('a')
  writeFileSync(arquivoDa(id), JSON.stringify({ ...lerTask(projeto, id), fila: { ordem: 'primeiro' } }), 'utf8')
  assert.match(listarTasks(projeto).find((t) => t.id === id).erro, /fila.ordem/)
  assert.deepEqual(tasksDaConversa(projeto, CONVERSA), [])
})

test('AT-F04/F05: proposta entra no fim como a confirmar; ao confirmar com fila fica pendente', () => {
  const a = pedidoDoMarcus('a')
  const { task: b } = proporTask(projeto, { titulo: 'b', pedido: 'dividir a', conversa: CONVERSA })
  assert.equal(b.fila.origem, 'orquestrador')
  assert.equal(b.fila.modo, null)
  assert.deepEqual(situacoes(), ['a:em-andamento', 'b:a-confirmar'])
  assert.ok(b.fila.ordem > a.fila.ordem)
  responderDecisao(projeto, b.id, 'D-001', 'Confirmar')
  const confirmada = confirmarTask(projeto, b.id, { modo: 'fila', motivo: 'depende do que a entregar' })
  assert.deepEqual([situacaoNaFila(confirmada), confirmada.fila.modo, confirmada.fila.motivo], ['pendente', 'fila', 'depende do que a entregar'])
  assert.deepEqual(tiposDe(b.id).slice(-1), ['task-confirmada'])
  assert.equal(confirmarTask(projeto, a.id, { modo: 'fila', motivo: 'x' }).fila.iniciadaEm, a.fila.iniciadaEm, 'task já confirmada volta como está')
  assert.throws(() => confirmarTask(projeto, 'nao-existe'), ErroRegistro)
  assert.equal(confirmarTask(projeto, b.id).fila.iniciadaEm, null, 'confirmar de novo devolve como está')
})

test('AT-F19 (b): confirmar sem --modo, com outra em andamento, começa já em paralelo com "confirmada sem modo"', () => {
  pedidoDoMarcus('a')
  const { task } = proporTask(projeto, { titulo: 'b', pedido: 'p', conversa: CONVERSA })
  responderDecisao(projeto, task.id, 'D-001', 'Confirmar')
  const orq = (...args) => JSON.parse(execFileSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' }))
  const confirmada = orq('task', 'confirmar', '--task', task.id)
  assert.equal(confirmada.estado, 'confirmada')
  assert.equal(confirmada.situacao, 'em-andamento')
  assert.deepEqual([confirmada.fila.modo, confirmada.fila.motivo], ['paralelo', 'confirmada sem modo'])
  // Os mesmos eventos de antes da fila: a confirmação é o início (o quadro e o Fluxo leem como sempre leram).
  assert.deepEqual(tiposDe(task.id), ['task-proposta', 'decisao-criada', 'decisao-respondida', 'task-confirmada'])
  assert.ok(confirmada.fila.iniciadaEm)
})

test('AT-F19: proposta do script novo confirmada pelo script de antes (que só troca o estado) fica em andamento', () => {
  pedidoDoMarcus('a')
  const { task } = proporTask(projeto, { titulo: 'b', pedido: 'p', conversa: CONVERSA })
  assert.equal(Object.hasOwn(task.fila, 'iniciadaEm'), false, 'a proposta não grava iniciadaEm')
  // O confirmarTask de antes da fila: mudarTask(projeto, id, { estado: 'confirmada' }), que mantém o resto do arquivo.
  const arquivo = join(pastaTask(projeto, task.id), 'task.json')
  writeFileSync(arquivo, JSON.stringify({ ...JSON.parse(readFileSync(arquivo, 'utf8')), estado: 'confirmada' }, null, 2))
  const lida = lerTask(projeto, task.id)
  assert.equal(situacaoNaFila(lida), 'em-andamento')
  assert.equal(filaDe(lida).iniciadaEm, lida.criadaEm)
  // Só o null gravado pelo código novo faz uma pendente.
  const { task: c } = proporTask(projeto, { titulo: 'c', pedido: 'p', conversa: CONVERSA })
  responderDecisao(projeto, c.id, 'D-001', 'Confirmar')
  assert.equal(situacaoNaFila(confirmarTask(projeto, c.id, { modo: 'fila', motivo: 'depois de a' })), 'pendente')
})

test('AT-F19 (a): task confirmada gravada pelo registro antigo (sem fila) é lida em andamento', () => {
  // Formato exato do confirmarTask antigo: o propor antigo (sem fila) seguido de estado confirmada.
  taskAntiga('importar', 'confirmada', '2026-11-22T08:00:00.000Z', 'C-velha1')
  assert.equal(situacaoNaFila(lerTask(projeto, 'importar')), 'em-andamento')
  assert.deepEqual(tasksDaConversa(projeto, 'C-velha1').map((t) => t.id), ['importar'])
})

test('iniciar: só pendente, e a primeira da fila salvo com motivo (M6, AT-F07)', () => {
  const a = pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'm' })
  const c = pedidoDoMarcus('c', { modo: 'fila', motivo: 'm' })
  assert.throws(() => iniciarTask(projeto, a.id), /a task a está em andamento; só uma pendente começa/)
  assert.throws(() => iniciarTask(projeto, c.id), /a primeira da fila da conversa C-fila01 é b; para começar c antes, diga --motivo/)
  assert.throws(() => iniciarTask(projeto, c.id, { motivo: '   ' }), /diga --motivo/)
  const furou = iniciarTask(projeto, c.id, { motivo: 'o Marcus pediu esta primeiro na conversa' })
  assert.equal(situacaoNaFila(furou), 'em-andamento')
  const evento = lerEventos(pastaTask(projeto, c.id)).at(-1)
  assert.deepEqual([evento.tipo, evento.ator, evento.motivo], ['task-iniciada', 'orquestrador', 'o Marcus pediu esta primeiro na conversa'])
  assert.equal(situacaoNaFila(iniciarTask(projeto, b.id)), 'em-andamento')
  const { task: d } = proporTask(projeto, { titulo: 'd', pedido: 'p', conversa: CONVERSA })
  assert.throws(() => iniciarTask(projeto, d.id), /está a confirmar/)
})

test('AT-F06: cancelar uma pendente; ela não começa, sai da próxima e não conclui', () => {
  const a = pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'm' })
  const c = pedidoDoMarcus('c', { modo: 'fila', motivo: 'm' })
  assert.throws(() => cancelarTask(projeto, b.id, { motivo: '' }), /cancelar exige --motivo/)
  const cancelada = cancelarTask(projeto, b.id, { ator: 'marcus', motivo: 'cancelada pelo Marcus no painel' })
  assert.equal(cancelada.estado, 'cancelada')
  assert.deepEqual(
    { por: cancelada.fila.cancelamento.por, motivo: cancelada.fila.cancelamento.motivo },
    { por: 'marcus', motivo: 'cancelada pelo Marcus no painel' }
  )
  const evento = lerEventos(pastaTask(projeto, b.id)).at(-1)
  assert.deepEqual([evento.tipo, evento.ator, evento.situacao], ['task-cancelada', 'marcus', 'pendente'])
  assert.throws(() => iniciarTask(projeto, b.id), /a task b está cancelada; só uma pendente começa/)
  assert.throws(() => concluirTask(projeto, b.id), /foi cancelada/)
  assert.throws(() => cancelarTask(projeto, b.id, { motivo: 'de novo' }), /já está cancelada/)
  assert.throws(() => confirmarTask(projeto, b.id), /foi cancelada; não há o que confirmar/)
  concluirTask(projeto, a.id)
  assert.deepEqual(proximaDaFila(projeto, CONVERSA), { id: c.id, titulo: 'c', podeComecar: true })
  assert.throws(() => cancelarTask(projeto, a.id, { motivo: 'x' }), /já está concluída/)
})

test('mover na fila grava só a task movida, com o evento e a ordem nova (Decisão 64, AT-F07)', () => {
  const a = pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'm' })
  const c = pedidoDoMarcus('c', { modo: 'fila', motivo: 'm' })
  const antes = { a: readFileSync(arquivoDa(a.id), 'utf8'), b: readFileSync(arquivoDa(b.id), 'utf8') }
  assert.equal(vizinhaNaFila(projeto, c.id, 'subir'), b.id)
  assert.equal(vizinhaNaFila(projeto, c.id, 'descer'), null)
  assert.equal(vizinhaNaFila(projeto, b.id, 'subir'), null, 'a em andamento não conta como vizinha')
  moverNaFila(projeto, c.id, { antesDe: b.id }, { ator: 'marcus', motivo: 'movida pelo Marcus no painel' })
  assert.deepEqual(situacoes(), ['a:em-andamento', 'c:pendente', 'b:pendente'])
  assert.deepEqual(antes, { a: readFileSync(arquivoDa(a.id), 'utf8'), b: readFileSync(arquivoDa(b.id), 'utf8') })
  const evento = lerEventos(pastaTask(projeto, c.id)).at(-1)
  assert.deepEqual([evento.tipo, evento.ator, evento.antesDe, evento.motivo], ['fila-movida', 'marcus', 'b', 'movida pelo Marcus no painel'])
  assert.equal(Number(evento.ordem), lerTask(projeto, c.id).fila.ordem)
  assert.throws(() => iniciarTask(projeto, b.id), /a primeira da fila da conversa C-fila01 é c/)
  concluirTask(projeto, a.id)
  assert.equal(proximaDaFila(projeto, CONVERSA).id, c.id)
  moverNaFila(projeto, c.id, { depoisDe: b.id }, { motivo: 'o Marcus pediu b primeiro' })
  assert.deepEqual(situacoes(), ['a:concluida', 'b:pendente', 'c:pendente'])
})

test('mover recusa o que não é pendente, alvo inválido, alvo duplo e falta de motivo', () => {
  const a = pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'm' })
  criarTask(projeto, { titulo: 'z', pedido: 'p', conversa: 'C-outra1', trecho: 't', criterios: ['c'] })
  const motivo = { motivo: 'x' }
  assert.throws(() => moverNaFila(projeto, a.id, { antesDe: b.id }, motivo), /a task a está em andamento; só uma pendente muda de lugar/)
  assert.throws(() => moverNaFila(projeto, b.id, { antesDe: a.id }, motivo), /a task a não é uma pendente da conversa C-fila01/)
  assert.throws(() => moverNaFila(projeto, b.id, { antesDe: 'z' }, motivo), /a task z não é uma pendente/)
  assert.throws(() => moverNaFila(projeto, b.id, {}, motivo), /--antes-de ou --depois-de/)
  assert.throws(() => moverNaFila(projeto, b.id, { antesDe: a.id, depoisDe: a.id }, motivo), /--antes-de ou --depois-de/)
  assert.throws(() => moverNaFila(projeto, b.id, { antesDe: b.id }, motivo), /ela mesma/)
  const c = pedidoDoMarcus('c', { modo: 'fila', motivo: 'm' })
  assert.throws(() => moverNaFila(projeto, c.id, { antesDe: b.id }, { motivo: ' ' }), /exige --motivo/)
  assert.throws(() => vizinhaNaFila(projeto, a.id, 'subir'), /só uma pendente muda de lugar/)
  assert.throws(() => vizinhaNaFila(projeto, b.id, 'lado'), /subir ou descer/)
})

test('Decisão 64: com o vão esgotado, as pendentes são espaçadas de novo e a troca continua certa', () => {
  pedidoDoMarcus('a')
  const ids = ['b', 'c', 'd'].map((t) => pedidoDoMarcus(t, { modo: 'fila', motivo: 'm' }).id)
  // Alterna d entre b e c no mesmo vão: cada troca corta o intervalo ao meio até ele acabar.
  for (let i = 0; i < 80; i += 1) {
    moverNaFila(projeto, 'd', i % 2 ? { depoisDe: 'c' } : { antesDe: 'c' }, { motivo: `troca ${i}` })
    const esperado = i % 2 ? ['b', 'c', 'd'] : ['b', 'd', 'c']
    assert.deepEqual(tasksDaConversa(projeto, CONVERSA).slice(1).map((t) => t.id), esperado, `troca ${i}`)
  }
  const ordens = ids.map((id) => lerTask(projeto, id).fila.ordem)
  assert.equal(new Set(ordens).size, 3)
})

test('task nova entra no fim mesmo depois de uma pendente levada para o fim', () => {
  pedidoDoMarcus('a')
  pedidoDoMarcus('b', { modo: 'fila', motivo: 'm' })
  pedidoDoMarcus('c', { modo: 'fila', motivo: 'm' })
  moverNaFila(projeto, 'b', { depoisDe: 'c' }, { motivo: 'por último' })
  pedidoDoMarcus('d', { modo: 'fila', motivo: 'm' })
  assert.deepEqual(situacoes(), ['a:em-andamento', 'c:pendente', 'b:pendente', 'd:pendente'])
})

test('Decisão 66: concluir recusa pendente e a confirmar', () => {
  pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'm' })
  assert.throws(() => concluirTask(projeto, b.id), /a task b está pendente na fila; inicie-a ou cancele-a/)
  const { task: c } = proporTask(projeto, { titulo: 'c', pedido: 'p', conversa: CONVERSA })
  assert.throws(() => concluirTask(projeto, c.id), /ainda está a confirmar; confirme ou cancele antes/)
})

test('AT-F12: task confirmada antiga aceita concluir, agora e estratégia sem ganhar o campo fila', () => {
  taskAntiga('antiga', 'confirmada', '2026-11-20T11:00:00.000Z')
  definirAgora(projeto, 'antiga', 'Worker escrevendo os testes.')
  definirEstrategia(projeto, 'antiga', 'direto', 'pequena')
  assert.equal('fila' in JSON.parse(readFileSync(arquivoDa('antiga'), 'utf8')), false)
  const orq = (...args) => JSON.parse(execFileSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' }))
  const concluida = orq('task', 'concluir', '--task', 'antiga')
  assert.equal(concluida.estado, 'concluida')
  assert.equal(concluida.proxima, null)
  assert.equal('fila' in JSON.parse(readFileSync(arquivoDa('antiga'), 'utf8')), false)
})

test('script orq: criar, fila, mover, iniciar, cancelar e concluir pela linha de comando (AT-F08, S4)', () => {
  const rodar = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' })
  const orq = (...args) => {
    const r = rodar(...args)
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  }
  const criada = orq('task', 'criar', '--conversa', CONVERSA, '--titulo', 'A', '--pedido', 'pa', '--trecho', 'faz a', '--criterio', 'ok')
  assert.deepEqual([criada.situacao, criada.task.fila.origem, criada.task.criterios[0]], ['em-andamento', 'marcus', 'ok'])
  const semModo = rodar('task', 'criar', '--conversa', CONVERSA, '--titulo', 'B', '--pedido', 'pb', '--trecho', 'faz b', '--criterio', 'ok')
  assert.equal(semModo.status, 1)
  assert.match(semModo.stderr, /orq: a conversa C-fila01 tem a em andamento; diga --modo fila ou paralelo e --motivo/)
  orq('task', 'criar', '--conversa', CONVERSA, '--titulo', 'B', '--pedido', 'pb', '--trecho', 'faz b', '--criterio', 'ok', '--modo', 'fila', '--motivo', 'mesmo arquivo')
  orq('task', 'criar', '--conversa', CONVERSA, '--titulo', 'C', '--pedido', 'pc', '--trecho', 'faz c', '--criterio', 'ok', '--modo', 'fila', '--motivo', 'depois')
  const rapida = orq('task', 'criar', '--conversa', CONVERSA, '--titulo', 'Pergunta', '--pedido', 'pq', '--trecho', 'o que falta?', '--rapida', '--resposta', 'Falta b e c.')
  assert.equal(rapida.situacao, 'concluida')

  const fila = orq('fila', '--conversa', CONVERSA)
  assert.deepEqual(fila.tasks.map((t) => `${t.id}:${t.situacao}`), ['a:em-andamento', 'b:pendente', 'c:pendente', 'pergunta:concluida'])
  assert.deepEqual([fila.tasks[1].modo, fila.tasks[1].motivo], ['fila', 'mesmo arquivo'])
  assert.equal(fila.tasks[3].rapida, true)
  assert.deepEqual(fila.proxima, { id: 'b', titulo: 'B', podeComecar: false })

  const movida = orq('fila', 'mover', '--task', 'c', '--antes-de', 'b', '--motivo', 'o Marcus pediu "deixa a C antes da B"')
  assert.deepEqual(movida.tasks.map((t) => t.id), ['a', 'c', 'b', 'pergunta'])
  const cancelada = orq('task', 'cancelar', '--task', 'b', '--motivo', 'o Marcus pediu "cancela a B"')
  assert.equal(cancelada.situacao, 'cancelada')
  assert.equal(cancelada.fila.cancelamento.por, 'orquestrador')
  for (const id of ['b', 'c']) {
    const ultimo = lerEventos(pastaTask(projeto, id)).at(-1)
    assert.equal(ultimo.ator, 'orquestrador')
    assert.match(ultimo.motivo, /o Marcus pediu/)
  }
  const foraDeOrdem = rodar('task', 'iniciar', '--task', 'b')
  assert.equal(foraDeOrdem.status, 1)
  assert.match(foraDeOrdem.stderr, /a task b está cancelada/)

  const concluida = orq('task', 'concluir', '--task', 'a')
  assert.deepEqual(concluida.proxima, { id: 'c', titulo: 'C', podeComecar: true })
  assert.equal(orq('task', 'iniciar', '--task', 'c').situacao, 'em-andamento')

  const [listada] = orq('listar', '--task', 'c')
  assert.equal(listada.situacao, 'em-andamento')
  assert.equal(listada.fila.modo, 'fila')
  assert.equal(rodar('fila').status, 1)
})

test('os eventos da fila não podem ser gravados pelo evento do script', () => {
  const { id } = pedidoDoMarcus('a')
  for (const tipo of ['task-criada', 'task-iniciada', 'task-cancelada', 'fila-movida']) {
    const r = spawnSync(process.execPath, [ORQ, 'evento', '--task', id, '--tipo', tipo, '--projeto', projeto], { encoding: 'utf8' })
    assert.equal(r.status, 1, tipo)
    assert.match(r.stderr, /não pode ser gravado pelo script/)
  }
  const ajuda = execFileSync(process.execPath, [ORQ, 'ajuda'], { encoding: 'utf8' })
  for (const trecho of [/task criar +--conversa/, /task iniciar +--task ID/, /task cancelar +--task ID --motivo/, /fila +--conversa/, /fila mover +--task ID/, /--rapida --resposta/]) {
    assert.match(ajuda, trecho)
  }
})

// Canal falso do app, como em canal.test.mjs: responde ao `worker listar` do `task cancelar`.
function canalFalso(responder) {
  const caminho = `\\\\.\\pipe\\orq-teste-fila-${process.pid}-${Math.random().toString(16).slice(2, 10)}`
  const recebidas = []
  const servidor = net.createServer((s) => {
    let resto = ''
    s.setEncoding('utf8')
    s.on('data', (c) => {
      resto += c
      const fim = resto.indexOf('\n')
      if (fim < 0) return
      const m = JSON.parse(resto.slice(0, fim))
      recebidas.push(m)
      s.end(`${JSON.stringify(responder(m))}\n`)
    })
  })
  return new Promise((r) => servidor.listen(caminho, () => r({ caminho, recebidas, fechar: () => servidor.close() })))
}

test('AT-F09: cancelar uma em andamento com worker aberto é recusado; com os workers encerrados, cancela', async () => {
  const a = pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'm' })
  let workers = [{ id: 'T-00000001', estado: 'done' }, { id: 'T-00000002', estado: 'encerrado' }]
  const canal = await canalFalso(() => ({ ok: true, resultado: workers }))
  const env = { ...process.env, ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' }
  const cancelar = (id) => rodar(process.execPath, [ORQ, 'task', 'cancelar', '--task', id, '--motivo', 'o Marcus pediu', '--projeto', projeto], { env }).then(
    (r) => ({ status: 0, ...r }),
    (erro) => ({ status: erro.code, stdout: erro.stdout, stderr: erro.stderr })
  )
  try {
    const recusa = await cancelar(a.id)
    assert.equal(recusa.status, 1)
    assert.match(recusa.stderr, /a task a tem workers abertos \(T-00000001\): encerre cada um com worker encerrar antes de cancelar/)
    assert.equal(lerTask(projeto, a.id).estado, 'confirmada')
    assert.deepEqual(canal.recebidas.map((m) => [m.comando, m.task]), [['listar', 'a']])
    workers = workers.map((w) => ({ ...w, estado: 'encerrado' }))
    const ok = await cancelar(a.id)
    assert.equal(ok.status, 0, ok.stderr)
    assert.equal(JSON.parse(ok.stdout).situacao, 'cancelada')
    assert.deepEqual(JSON.parse(ok.stdout).proxima, { id: b.id, titulo: 'b', podeComecar: true })
    const pendente = await cancelar(b.id)
    assert.equal(pendente.status, 0, pendente.stderr)
    assert.equal(canal.recebidas.length, 2, 'pendente não consulta os workers')
  } finally {
    canal.fechar()
  }
})

// ---- P-6: --agora nos comandos de marco, gravado na mesma chamada da ação ----

test('--agora: evento e estratégia gravam o agora na mesma chamada, e o texto não vai para o evento', () => {
  const orq = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' })
  const { task } = novaTask()
  confirmarTask(projeto, task.id)
  const pasta = pastaTask(projeto, task.id)

  const evento = orq('evento', '--task', task.id, '--tipo', 'nota', '--resumo', 'Brief pronto', '--agora', ' Worker abrindo.\n\nDepois: conferir. ')
  assert.equal(evento.status, 0, evento.stderr)
  assert.equal(JSON.parse(evento.stdout).agora.texto, 'Worker abrindo.\nDepois: conferir.')
  const nota = lerEventos(pasta).find((e) => e.tipo === 'nota')
  assert.equal(nota.resumo, 'Brief pronto')
  assert.equal('agora' in nota, false)
  assert.equal(lerTask(projeto, task.id).agora.texto, 'Worker abrindo.\nDepois: conferir.')

  const estrategia = orq('estrategia', '--task', task.id, '--nome', 'direto', '--motivo', 'um arquivo', '--agora', 'Eu mesmo editando o arquivo.')
  assert.equal(estrategia.status, 0, estrategia.stderr)
  const saida = JSON.parse(estrategia.stdout)
  assert.equal(saida.estrategia.nome, 'direto')
  assert.equal(saida.agora.texto, 'Eu mesmo editando o arquivo.')
  assert.deepEqual(lerEventos(pasta).filter((e) => e.tipo === 'agora').map((e) => e.resumo), ['Worker abrindo.\nDepois: conferir.', 'Eu mesmo editando o arquivo.'])

  // Agora recusado não deixa a ação feita; ação recusada não grava o agora.
  const antes = lerEventos(pasta).length
  const longo = orq('evento', '--task', task.id, '--tipo', 'nota', '--resumo', 'x', '--agora', 'x'.repeat(301))
  assert.equal(longo.status, 1)
  assert.match(longo.stderr, /301 caracteres; o limite é 300/)
  const errada = orq('estrategia', '--task', task.id, '--nome', 'inventada', '--motivo', 'm', '--agora', 'Não deve gravar.')
  assert.equal(errada.status, 1)
  assert.match(errada.stderr, /estratégia desconhecida/)
  assert.equal(lerEventos(pasta).length, antes)
  assert.equal(lerTask(projeto, task.id).agora.texto, 'Eu mesmo editando o arquivo.')

  const foraDoMarco = orq('fase', '--task', task.id, '--fase', 'build', '--agora', 'x')
  assert.equal(foraDoMarco.status, 1)
  assert.match(foraDoMarco.stderr, /--agora só vale em evento, estrategia, decisao, task concluir, worker abrir, worker encerrar/)
  assert.match(orq('ajuda').stdout, /--agora "<texto>" em evento, estrategia, decisao, task concluir, worker abrir e worker encerrar/)
})

test('--agora: decisão e conclusão gravam o agora; worker encerrar exige --task e não manda o texto ao app', async () => {
  const orq = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' })
  const { task } = novaTask()
  confirmarTask(projeto, task.id)

  const decisao = orq('decisao', '--task', task.id, '--categoria', 'escopo', '--pergunta', 'Inclui as canceladas?', '--opcao', 'Sim', '--opcao', 'Não', '--agora', 'Esperando o Marcus decidir as canceladas.')
  assert.equal(decisao.status, 0, decisao.stderr)
  assert.equal(JSON.parse(decisao.stdout).id, 'D-002')
  assert.equal(lerTask(projeto, task.id).agora.texto, 'Esperando o Marcus decidir as canceladas.')

  const canal = await canalFalso(() => ({ ok: true, resultado: { encerrado: true, worktreeRemovida: false, motivo: null } }))
  const env = { ...process.env, ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f1' }
  const encerrar = (...args) => rodar(process.execPath, [ORQ, 'worker', 'encerrar', '--id', 'T-00000001', ...args, '--projeto', projeto], { env }).then(
    (r) => ({ status: 0, ...r }),
    (erro) => ({ status: erro.code, stdout: erro.stdout, stderr: erro.stderr })
  )
  try {
    const semTask = await encerrar('--agora', 'Integrando.')
    assert.equal(semTask.status, 1)
    assert.match(semTask.stderr, /--agora exige --task \(a task do worker\)/)
    assert.equal(canal.recebidas.length, 0, 'recusa antes de falar com o app')
    const ok = await encerrar('--task', task.id, '--agora', 'Worker encerrado; integrando a entrega.')
    assert.equal(ok.status, 0, ok.stderr)
    assert.equal(JSON.parse(ok.stdout).encerrado, true)
    assert.equal(JSON.parse(ok.stdout).agora.texto, 'Worker encerrado; integrando a entrega.')
    assert.deepEqual(canal.recebidas.map((m) => [m.comando, m.id, 'agora' in m]), [['encerrar', 'T-00000001', false]])
  } finally {
    canal.fechar()
  }

  const concluir = orq('task', 'concluir', '--task', task.id, '--agora', 'Entregue.')
  assert.equal(concluir.status, 0, concluir.stderr)
  assert.equal(JSON.parse(concluir.stdout).situacao, 'concluida')
  assert.equal(lerTask(projeto, task.id).agora.texto, 'Entregue.')
})

// ---- task criar unificado: a chamada da skill de antes da fila (2b48122) e a da fila no mesmo script ----

const orqLinha = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' })

/** A chamada exata do passo 1 da skill instalada antes da fila: sem --trecho, --modo nem --motivo. */
const criarComoASkillInstalada = (titulo, ...extra) =>
  orqLinha('task', 'criar', '--conversa', CONVERSA, '--titulo', titulo, '--pedido', `Pedido entendido de ${titulo}`, '--criterio', `${titulo} feita`, '--criterio', 'o check passa', ...extra)

test('skill instalada: task criar --titulo --pedido --criterio numa conversa vazia entra em andamento, com o evento de antes e a fila', () => {
  const r = criarComoASkillInstalada('Corrigir login', '--sdd', 'LOGIN')
  assert.equal(r.status, 0, r.stderr)
  const { task, situacao } = JSON.parse(r.stdout)
  assert.equal(task.estado, 'confirmada')
  assert.equal(situacao, 'em-andamento')
  assert.deepEqual(task.criterios, ['Corrigir login feita', 'o check passa'])
  assert.deepEqual(task.sdd, { feature: 'LOGIN' })
  assert.deepEqual(
    { origem: task.fila.origem, trecho: task.fila.trecho, modo: task.fila.modo, motivo: task.fila.motivo, rapida: task.fila.rapida },
    { origem: 'marcus', trecho: 'Pedido entendido de Corrigir login', modo: 'fila', motivo: 'nada na frente na conversa', rapida: false }
  )
  assert.equal(task.fila.iniciadaEm, task.criadaEm)
  const pasta = pastaTask(projeto, task.id)
  assert.equal(existsSync(join(pasta, 'decisoes')), false)
  // Os mesmos eventos de 2b48122: só task-confirmada, com quem confirmou e o resumo que o painel mostra.
  const eventos = lerEventos(pasta)
  assert.deepEqual(eventos.map((e) => e.tipo), ['task-confirmada'])
  assert.deepEqual([eventos[0].ator, eventos[0].origem, eventos[0].resumo], ['orquestrador', 'pedido-claro', RESUMO_DA_TASK_CRIADA])
  assert.deepEqual(validarTask(lerTask(projeto, task.id)), [])
  assert.match(readFileSync(join(pasta, 'registro.md'), 'utf8'), /o check passa[\s\S]*entrou confirmada/)
})

test('skill instalada: com outra task em andamento ou pendente, a mesma chamada não é recusada e entra em paralelo', () => {
  const a = pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'depois de a' })
  const antes = { a: readFileSync(arquivoDa(a.id), 'utf8'), b: readFileSync(arquivoDa(b.id), 'utf8') }
  const r = criarComoASkillInstalada('C')
  assert.equal(r.status, 0, r.stderr)
  const { task, situacao } = JSON.parse(r.stdout)
  assert.equal(situacao, 'em-andamento')
  assert.deepEqual([task.fila.modo, task.fila.motivo], ['paralelo', 'criada sem modo'])
  assert.deepEqual(tiposDe(task.id), ['task-confirmada'])
  assert.deepEqual(situacoes(), ['a:em-andamento', 'b:pendente', 'c:em-andamento'])
  assert.deepEqual(antes, { a: readFileSync(arquivoDa(a.id), 'utf8'), b: readFileSync(arquivoDa(b.id), 'utf8') }, 'a e b não mudam')

  // Só com pendente na frente (nada em andamento) também entra, em paralelo.
  concluirTask(projeto, a.id)
  concluirTask(projeto, task.id)
  const d = criarComoASkillInstalada('D')
  assert.equal(d.status, 0, d.stderr)
  assert.deepEqual([JSON.parse(d.stdout).situacao, JSON.parse(d.stdout).task.fila.motivo], ['em-andamento', 'criada sem modo'])

  // A chamada da fila (com --trecho) e sem --modo continua recusada: a regra da fila vale para quem a conhece.
  const daFila = orqLinha('task', 'criar', '--conversa', CONVERSA, '--titulo', 'E', '--pedido', 'pe', '--trecho', 'faz e', '--criterio', 'ok')
  assert.equal(daFila.status, 1)
  assert.match(daFila.stderr, /diga --modo fila ou paralelo e --motivo/)

  // Sem --conversa, como o script instalado aceitava: task sem fila de conversa, em andamento.
  const solta = orqLinha('task', 'criar', '--titulo', 'Solta', '--pedido', 'p', '--criterio', 'c')
  assert.equal(solta.status, 0, solta.stderr)
  assert.deepEqual([JSON.parse(solta.stdout).task.conversa, JSON.parse(solta.stdout).situacao], [null, 'em-andamento'])

  // Sem critério continua recusada (task comum); a rápida dispensa.
  const semCriterio = orqLinha('task', 'criar', '--conversa', CONVERSA, '--titulo', 'F', '--pedido', 'pf')
  assert.equal(semCriterio.status, 1)
  assert.match(semCriterio.stderr, /falta --criterio/)
  assert.throws(() => criarTask(projeto, { titulo: 'F', pedido: 'pf', conversa: CONVERSA, trecho: 'faz f', modo: 'paralelo', motivo: 'm' }), /ao menos um --criterio/)
})

test('trecho opcional: sem --trecho, o trecho sai do pedido, numa linha e cortado em 300 caracteres', () => {
  const longo = `${'palavra '.repeat(60)}\nfim`
  const { task } = criarTask(projeto, { titulo: 'Longa', pedido: longo, conversa: CONVERSA, criterios: ['c'], modo: 'fila', motivo: 'primeira' })
  assert.equal(task.fila.trecho.length, 300)
  assert.ok(task.fila.trecho.endsWith('…'))
  assert.ok(!task.fila.trecho.includes('\n'))
  // Com --modo, é a chamada da fila: grava os eventos dela.
  assert.deepEqual(tiposDe(task.id), ['task-criada', 'task-iniciada'])
  const rapida = criarTask(projeto, { titulo: 'Quantas?', pedido: 'quantas tasks há', conversa: CONVERSA, rapida: true, resposta: 'Uma.' })
  assert.deepEqual([rapida.situacao, rapida.task.fila.trecho, rapida.task.criterios], ['concluida', 'quantas tasks há', []])
})

/** O script de antes da integração: o instalado em ~/.claude/skills/orq e o de 2b48122, tirado do git. */
function scriptsDeAntes() {
  const scripts = []
  const instalado = process.env.ORQ_SCRIPT_INSTALADO ?? join(homedir(), '.claude', 'skills', 'orq', 'scripts', 'orq.mjs')
  if (existsSync(instalado)) scripts.push({ nome: 'instalado', orq: instalado })
  const raiz = join(dirname(ORQ), '..', '..', '..')
  const pasta = mkdtempSync(join(tmpdir(), 'orq-2b48122-'))
  try {
    for (const arquivo of ['orq.mjs', 'registro.mjs', 'canal.mjs']) {
      const texto = execFileSync('git', ['-C', raiz, 'show', `2b48122:plugin/skill/orq/scripts/${arquivo}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      })
      writeFileSync(join(pasta, arquivo), texto, 'utf8')
    }
    scripts.push({ nome: '2b48122', orq: join(pasta, 'orq.mjs'), pasta })
  } catch {
    rmSync(pasta, { recursive: true, force: true })
  }
  return scripts
}

test('o script de antes da integração (instalado e 2b48122) lê sem erro as tasks criadas pelo integrado', (t) => {
  const comoAntes = JSON.parse(criarComoASkillInstalada('Como antes').stdout).task
  const a = pedidoDoMarcus('a', { modo: 'paralelo', motivo: 'independente' })
  const pendente = pedidoDoMarcus('pendente', { modo: 'fila', motivo: 'depois de a' })
  const rapida = criarTask(projeto, { titulo: 'Pergunta', pedido: 'p', conversa: CONVERSA, trecho: 'quantas?', rapida: true, resposta: 'Duas.' }).task
  const { task: proposta } = proporTask(projeto, { titulo: 'Proposta', pedido: 'p', conversa: CONVERSA })
  const { task: desistida } = proporTask(projeto, { titulo: 'Desistida', pedido: 'p', conversa: CONVERSA })
  assert.equal(orqLinha('task', 'cancelar', '--task', desistida.id, '--motivo', 'o Marcus desistiu').status, 0)
  const ids = [comoAntes.id, a.id, pendente.id, rapida.id, proposta.id, desistida.id]

  const scripts = scriptsDeAntes()
  assert.ok(scripts.length > 0, 'nem o script instalado nem o de 2b48122 (git) estão disponíveis')
  try {
    for (const { nome, orq } of scripts) {
      t.diagnostic(`script ${nome}: ${orq}`)
      const rodarAntigo = (...args) => spawnSync(process.execPath, [orq, ...args, '--projeto', projeto], { encoding: 'utf8' })
      const lista = rodarAntigo('listar')
      assert.equal(lista.status, 0, `${nome}: ${lista.stderr}`)
      const tasks = JSON.parse(lista.stdout)
      for (const id of ids) {
        const lida = tasks.find((x) => x.id === id)
        assert.ok(lida, `${nome} não listou ${id}`)
        assert.equal(lida.erro, undefined, `${nome} leu ${id} com erro: ${lida.erro}`)
        const detalhe = rodarAntigo('listar', '--task', id)
        assert.equal(detalhe.status, 0, `${nome} listar --task ${id}: ${detalhe.stderr}`)
        assert.equal(JSON.parse(detalhe.stdout)[0].estado, lerTask(projeto, id).estado)
      }
    }
  } finally {
    for (const { pasta } of scripts) if (pasta) rmSync(pasta, { recursive: true, force: true })
  }
})

test('cancelar pelo script uma task a confirmar fecha o cartão: "Cancelada pelo orquestrador", sem aviso a ninguém', () => {
  const a = pedidoDoMarcus('a')
  const { task: b, decisao } = proporTask(projeto, { titulo: 'b', pedido: 'dividir a', conversa: CONVERSA })
  const r = orqLinha('task', 'cancelar', '--task', b.id, '--motivo', 'o Marcus pediu "esquece a b"')
  assert.equal(r.status, 0, r.stderr)
  const saida = JSON.parse(r.stdout)
  assert.deepEqual([saida.situacao, saida.cartoesFechados], ['cancelada', [decisao.id]])
  const [cartao] = listarDecisoes(pastaTask(projeto, b.id))
  assert.equal(cartao.resposta, RESPOSTA_DO_CANCELAMENTO_DO_ORQUESTRADOR)
  assert.equal(cartao.resposta, 'Cancelada pelo orquestrador')
  assert.ok(cartao.respondidaEm)
  // Quem seria avisado da resposta é o próprio orquestrador, que cancelou: o app e o plugin não digitam nada.
  assert.ok(cartao.avisadaEm)
  const respondida = lerEventos(pastaTask(projeto, b.id)).at(-1)
  assert.deepEqual([respondida.tipo, respondida.ator, respondida.id], ['decisao-respondida', 'orquestrador', decisao.id])
  assert.deepEqual(tiposDe(b.id).slice(-2), ['task-cancelada', 'decisao-respondida'])
  // Nada mais espera o Marcus, e a task não volta: confirmar é recusado.
  assert.equal(listarDecisoes(pastaTask(projeto, b.id)).filter((d) => !d.resposta).length, 0)
  const confirmar = orqLinha('task', 'confirmar', '--task', b.id)
  assert.equal(confirmar.status, 1)
  assert.match(confirmar.stderr, /não está proposta \(cancelada\)/)

  // Cancelar uma pendente não mexe em decisão nenhuma; a decisão aberta de outro tipo continua aberta.
  const c = pedidoDoMarcus('c', { modo: 'fila', motivo: 'm' })
  criarDecisao(projeto, c.id, { categoria: 'escopo', pergunta: 'Inclui o rodapé?', opcoes: ['Sim', 'Não'] })
  const pendente = orqLinha('task', 'cancelar', '--task', c.id, '--motivo', 'o Marcus pediu')
  assert.equal(pendente.status, 0, pendente.stderr)
  assert.equal(JSON.parse(pendente.stdout).cartoesFechados, undefined)
  assert.equal(listarDecisoes(pastaTask(projeto, c.id))[0].resposta, undefined)

  // O cancelamento do painel (ator marcus, pelo registro) deixa o cartão para o app responder e avisar o orquestrador.
  const { task: d } = proporTask(projeto, { titulo: 'd', pedido: 'p', conversa: CONVERSA })
  cancelarTask(projeto, d.id, { ator: 'marcus', motivo: 'cancelada pelo Marcus no painel' })
  assert.equal(listarDecisoes(pastaTask(projeto, d.id))[0].resposta, undefined)
  assert.throws(() => fecharConfirmacaoDaCancelada(projeto, a.id), /não está cancelada/)
})

test('avisos ao orquestrador: um por assunto até a entrega, numerados, e a troca de estratégia repetida vale a última', () => {
  const { task } = novaTask()
  const pasta = pastaTask(projeto, task.id)
  const parou = criarAviso(projeto, task.id, { tipo: 'worker-parou', chave: 'worker-parou:T-0000000a', texto: 'Worker T-0000000a da task x parou.' })
  assert.equal(parou.id, 'A-001')
  assert.equal(parou.avisadoEm, null)
  // O mesmo worker parado de novo antes da entrega: o mesmo aviso.
  assert.equal(criarAviso(projeto, task.id, { tipo: 'worker-parou', chave: 'worker-parou:T-0000000a', texto: 'Worker T-0000000a da task x parou.' }).id, 'A-001')
  const estrategia = criarAviso(projeto, task.id, { tipo: 'estrategia', chave: 'estrategia', texto: 'trocou para direto' })
  const outra = criarAviso(projeto, task.id, { tipo: 'estrategia', chave: 'estrategia', texto: 'trocou para conselheiro' })
  assert.equal(outra.id, estrategia.id)
  assert.equal(lerAviso(projeto, task.id, estrategia.id).texto, 'trocou para conselheiro')
  assert.deepEqual(listarAvisos(pasta).map((a) => [a.id, a.tipo]), [['A-001', 'worker-parou'], ['A-002', 'estrategia']])
  // Entregue, o próximo do mesmo assunto ganha arquivo novo; marcar de novo não troca a hora.
  const marcado = marcarAvisoEntregue(projeto, task.id, 'A-001')
  assert.ok(marcado.avisadoEm)
  assert.equal(marcarAvisoEntregue(projeto, task.id, 'A-001').avisadoEm, marcado.avisadoEm)
  assert.equal(criarAviso(projeto, task.id, { tipo: 'worker-parou', chave: 'worker-parou:T-0000000a', texto: 'Worker T-0000000a da task x parou.' }).id, 'A-003')
})

test('aviso: recusa tipo desconhecido, texto de várias linhas ou que vira comando, e task inexistente', () => {
  const { task } = novaTask()
  assert.throws(() => criarAviso(projeto, task.id, { tipo: 'inventado', chave: 'c', texto: 'x' }), ErroRegistro)
  assert.throws(() => criarAviso(projeto, task.id, { tipo: 'worker-parou', chave: 'c', texto: 'linha 1\nlinha 2' }), /uma linha só/)
  assert.throws(() => criarAviso(projeto, task.id, { tipo: 'worker-parou', chave: 'c', texto: '/clear' }), /uma linha só/)
  assert.throws(() => criarAviso(projeto, task.id, { tipo: 'worker-parou', chave: ' ', texto: 'x' }), /chave/)
  assert.throws(() => criarAviso(projeto, 'nao-existe', { tipo: 'worker-parou', chave: 'c', texto: 'x' }), /task não encontrada/)
  assert.throws(() => lerAviso(projeto, task.id, '../x'), /id de aviso inválido/)
  mkdirSync(join(pastaTask(projeto, task.id), 'avisos'), { recursive: true })
  writeFileSync(join(pastaTask(projeto, task.id), 'avisos', 'A-001.json'), '[1]')
  assert.deepEqual(listarAvisos(pastaTask(projeto, task.id)), [{ id: 'A-001', erro: 'arquivo de aviso inválido' }])
})

// ---- fila junto: a quinta condição do merge pré-autorizado (SKILL, passo 6) ----

test('branchesDaTask: a branch do worker-iniciado e a do worker-movido de chegada, sem repetir; a de saída não traz branch', () => {
  const { task } = novaTask()
  const pasta = pastaTask(projeto, task.id)
  assert.deepEqual(branchesDaTask(projeto, task.id), [])
  acrescentarEvento(pasta, { tipo: 'worker-iniciado', ator: 'orquestrador', workerApp: 'T-0000000a', branch: 'orq/x/a' })
  acrescentarEvento(pasta, { tipo: 'worker-iniciado', ator: 'orquestrador', workerApp: 'T-0000000b' })
  acrescentarEvento(pasta, { tipo: 'worker-movido', ator: 'orquestrador', workerApp: 'T-0000000c', de: 'outra', branch: 'orq/outra/c' })
  acrescentarEvento(pasta, { tipo: 'worker-movido', ator: 'orquestrador', workerApp: 'T-0000000a', para: 'mais-uma' })
  acrescentarEvento(pasta, { tipo: 'worker-iniciado', ator: 'orquestrador', workerApp: 'T-0000000d', branch: 'orq/x/a' })
  assert.deepEqual(branchesDaTask(projeto, task.id), ['orq/x/a', 'orq/outra/c'])
})

const CONVERSA_DO_MERGE = 'C-junto1'
const BRANCH_DA_CONVERSA = `orq/conversa/${CONVERSA_DO_MERGE}`
const tarefa = (titulo, extra = {}) =>
  criarTask(projeto, { titulo, pedido: `pedido ${titulo}`, conversa: CONVERSA_DO_MERGE, trecho: `faz ${titulo}`, criterios: [`${titulo} pronta`], ...extra })
    .task
const junto = (...args) => spawnSync(process.execPath, [ORQ, 'fila', 'junto', ...args, '--projeto', projeto], { encoding: 'utf8' })
const juntoOk = (...args) => {
  const saida = junto(...args)
  assert.equal(saida.status, 0, saida.stderr)
  return JSON.parse(saida.stdout)
}

/** Repositório git de verdade na pasta do projeto: `main`, a branch da conversa saindo dela e registrada na conversa. */
function repositorioDaConversa({ registrarBranch = true } = {}) {
  const g = (...args) => execFileSync('git', ['-C', projeto, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  g('init', '-q', '-b', 'main')
  g('config', 'user.name', 'Teste')
  g('config', 'user.email', 'teste@exemplo.invalid')
  g('config', 'commit.gpgsign', 'false')
  // O registro do orquestrador (.claude/orq) fica fora do git neste teste.
  writeFileSync(join(projeto, '.gitignore'), '.claude/\n')
  g('add', '.gitignore')
  g('commit', '-q', '-m', 'início')
  g('branch', BRANCH_DA_CONVERSA)
  registrarConversa(projeto, CONVERSA_DO_MERGE, registrarBranch ? { branch: BRANCH_DA_CONVERSA, branchBase: 'main' } : {})
  return {
    g,
    /** Um commit na branch, com um arquivo novo; devolve "hash curto título", como o `fila junto`. */
    commit(branch, arquivo) {
      g('switch', '-q', branch)
      writeFileSync(join(projeto, arquivo), `${arquivo}\n`)
      g('add', arquivo)
      g('commit', '-q', '-m', `muda ${arquivo}`)
      return `${g('rev-parse', '--short', 'HEAD')} muda ${arquivo}`
    },
    /** Worker da task como o app abre: branch orq/<task>/<nome> saindo da branch da conversa e o evento com a branch. */
    worker(task, nome, { gravarBranch = true } = {}) {
      const branch = `orq/${task}/${nome}`
      g('branch', branch, BRANCH_DA_CONVERSA)
      acrescentarEvento(pastaTask(projeto, task), {
        tipo: 'worker-iniciado',
        ator: 'orquestrador',
        agente: 'claude',
        resumo: nome,
        workerApp: 'T-0000000a',
        ...(gravarBranch ? { branch } : {})
      })
      return branch
    },
    /** Integração normal da task: o orquestrador junta a branch do worker na da conversa. */
    juntar(branch) {
      g('switch', '-q', BRANCH_DA_CONVERSA)
      g('merge', '-q', '--no-ff', '--no-edit', branch)
    }
  }
}

test('fila junto: outra task em andamento com commit já juntado vai junto, só com o que é dela; concluída, não vai mais', () => {
  const r = repositorioDaConversa()
  const a = tarefa('a')
  const b = tarefa('b', { modo: 'paralelo', motivo: 'arquivos diferentes' })
  tarefa('c', { modo: 'fila', motivo: 'depende de a' })
  assert.deepEqual(situacoes(CONVERSA_DO_MERGE), ['a:em-andamento', 'b:em-andamento', 'c:pendente'])
  // A entrega primeiro: a1 entra na branch da conversa.
  const wa = r.worker(a.id, 'w')
  const a1 = r.commit(wa, 'a1.txt')
  r.juntar(wa)
  // O worker de B sai da branch da conversa já com a1, entrega b1 (juntado) e segue com b2 (ainda não juntado).
  const wb = r.worker(b.id, 'w')
  const b1 = r.commit(wb, 'b1.txt')
  r.juntar(wb)
  r.commit(wb, 'b2.txt')

  const deA = juntoOk('--task', a.id)
  assert.deepEqual(
    { task: deA.task, branch: deA.branch, base: deA.base, conversa: deA.conversa, entram: deA.entram, outrasAtivas: deA.outrasAtivas },
    { task: 'a', branch: BRANCH_DA_CONVERSA, base: 'main', conversa: CONVERSA_DO_MERGE, entram: 4, outrasAtivas: ['b', 'c'] }
  )
  // a1 já estava na branch da conversa quando o worker de B abriu: não é de B. b2 ainda não foi juntado: não entra.
  assert.deepEqual(deA.junto, [{ id: 'b', titulo: 'b', situacao: 'em-andamento', branches: [wb], commits: [b1] }])

  // Do lado de B, é A que iria junto.
  assert.deepEqual(juntoOk('--task', b.id).junto, [{ id: 'a', titulo: 'a', situacao: 'em-andamento', branches: [wa], commits: [a1] }])

  // B concluída: não é mais outra task ativa; C, pendente e sem trabalho, não vai junto.
  concluirTask(projeto, b.id)
  const depois = juntoOk('--task', a.id)
  assert.deepEqual(depois.outrasAtivas, ['c'])
  assert.deepEqual(depois.junto, [])
  // As opções da linha de comando valem sobre o registro da conversa: com a base na própria branch, nada entra.
  assert.deepEqual(juntoOk('--task', a.id, '--branch', BRANCH_DA_CONVERSA, '--base', BRANCH_DA_CONVERSA), {
    ...depois,
    base: BRANCH_DA_CONVERSA,
    entram: 0
  })
})

test('fila junto: pendente com trabalho juntado vai junto, achada pela branch orq/<task>/<nome> mesmo sem a branch no evento', () => {
  const r = repositorioDaConversa()
  const a = tarefa('a')
  const p = tarefa('p', { modo: 'fila', motivo: 'depois de a' })
  const wp = r.worker(p.id, 'w', { gravarBranch: false })
  const p1 = r.commit(wp, 'p1.txt')
  r.juntar(wp)
  // Worker de A que ainda não entregou nada, saindo da conversa já com p1: A não ganha commit nenhum por isso.
  r.worker(a.id, 'w')
  assert.deepEqual(juntoOk('--task', a.id).junto, [{ id: 'p', titulo: 'p', situacao: 'pendente', branches: [wp], commits: [p1] }])
})

test('fila junto: branch de worker sem o reflog da criação conta tudo desde a base (falha a mais, nunca a menos)', () => {
  const r = repositorioDaConversa()
  const a = tarefa('a')
  const b = tarefa('b', { modo: 'paralelo', motivo: 'arquivos diferentes' })
  const wa = r.worker(a.id, 'w')
  const a1 = r.commit(wa, 'a1.txt')
  r.juntar(wa)
  const mergeDeA = r.g('log', '-1', '--format=%h %s', BRANCH_DA_CONVERSA)
  const wb = r.worker(b.id, 'w')
  // Com o reflog, a branch de B saiu depois de a1 e não traz nada.
  assert.deepEqual(juntoOk('--task', a.id).junto, [])
  // Sem ele, não há como saber de onde ela saiu: a1 e o merge dele, que vieram antes, também contam.
  r.g('reflog', 'expire', '--expire=now', '--all')
  assert.deepEqual(juntoOk('--task', a.id).junto, [{ id: 'b', titulo: 'b', situacao: 'em-andamento', branches: [wb], commits: [mergeDeA, a1] }])
})

test('fila junto: recusa sem conversa, sem branch registrada, com branch que não existe ou nome que vira opção', () => {
  repositorioDaConversa({ registrarBranch: false })
  const a = tarefa('a')
  const semBranch = junto('--task', a.id)
  assert.equal(semBranch.status, 1)
  assert.match(semBranch.stderr, /a conversa C-junto1 não registra a branch dela e a branchBase: passe --branch/)
  assert.equal(juntoOk('--task', a.id, '--branch', BRANCH_DA_CONVERSA, '--base', 'main').entram, 0)
  assert.match(junto('--task', a.id, '--branch', 'nao-existe', '--base', 'main').stderr, /--branch nao-existe não existe no repositório do projeto/)
  assert.match(junto('--task', a.id, '--branch', BRANCH_DA_CONVERSA, '--base', '-x').stderr, /--base inválida: -x/)
  const { task: solta } = proporTask(projeto, { titulo: 'solta', pedido: 'p' })
  assert.match(junto('--task', solta.id).stderr, /a task solta não está ligada a uma conversa/)
  assert.match(junto().stderr, /falta --task/)
})

// ---- fila arquivos: o que as tasks em andamento já tocaram, antes de escolher paralelo (SKILL, "Fila ou paralelo") ----

const arquivos = (...args) => spawnSync(process.execPath, [ORQ, 'fila', 'arquivos', ...args, '--projeto', projeto], { encoding: 'utf8' })
const arquivosOk = (...args) => {
  const saida = arquivos(...args)
  assert.equal(saida.status, 0, saida.stderr)
  return JSON.parse(saida.stdout)
}

test('fila arquivos: task com worker e commits lista o que a branch dele mudou desde que saiu, e o que está sem commit na worktree', () => {
  const r = repositorioDaConversa()
  const a = tarefa('a')
  const b = tarefa('b', { modo: 'paralelo', motivo: 'arquivos diferentes' })
  tarefa('c', { modo: 'fila', motivo: 'depende de a' })
  // A entrega a1 (já juntado na branch da conversa) e segue com a2: os dois são dela.
  const wa = r.worker(a.id, 'w')
  r.commit(wa, 'a1.txt')
  r.juntar(wa)
  r.commit(wa, 'a2.txt')
  // O worker de B sai da branch da conversa já com a1: a1 não é dele. Ele tem b1 e um rascunho sem commit na worktree.
  const wb = r.worker(b.id, 'w')
  r.commit(wb, 'b1.txt')
  r.g('switch', '-q', 'main')
  const pastaDeB = join(projeto, '.claude', 'wt-b')
  r.g('worktree', 'add', '-q', pastaDeB, wb)
  writeFileSync(join(pastaDeB, 'rascunho.txt'), 'ainda sem commit\n')

  // C está pendente: não entra. Nenhuma das duas tem motivo nem aviso.
  assert.deepEqual(arquivosOk('--conversa', CONVERSA_DO_MERGE), {
    conversa: CONVERSA_DO_MERGE,
    base: 'main',
    tasks: [
      { id: 'a', titulo: 'a', workers: 1, branches: [{ branch: wa, arquivos: ['a1.txt', 'a2.txt'] }], arquivos: ['a1.txt', 'a2.txt'] },
      {
        id: 'b',
        titulo: 'b',
        workers: 1,
        branches: [{ branch: wb, arquivos: ['b1.txt'], semCommit: ['rascunho.txt'] }],
        arquivos: ['b1.txt', 'rascunho.txt']
      }
    ]
  })
})

test('fila arquivos: lista vazia diz se é task sem worker ou worker sem branch própria (aberto sem --worktree)', () => {
  const r = repositorioDaConversa()
  const a = tarefa('a')
  const b = tarefa('b', { modo: 'paralelo', motivo: 'arquivos diferentes' })
  // Worker de B aberto sem worktree: o evento não traz branch e o commit dele cai na branch da conversa.
  acrescentarEvento(pastaTask(projeto, b.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', resumo: 'w', workerApp: 'T-0000000b' })
  r.commit(BRANCH_DA_CONVERSA, 'b-na-conversa.txt')

  const [deA, deB] = arquivosOk('--conversa', CONVERSA_DO_MERGE).tasks
  assert.deepEqual(deA, { id: 'a', titulo: 'a', workers: 0, branches: [], arquivos: [], motivo: 'sem worker: a task ainda não abriu worker' })
  assert.equal(deB.workers, 1)
  assert.deepEqual([deB.branches, deB.arquivos], [[], []])
  assert.match(deB.motivo, /^worker sem branch própria: /)
  assert.match(deB.aviso, /^1 worker sem branch própria no registro \(T-0000000b\): aberto sem --worktree/)

  // Com um worker de verdade ao lado, a lista de B vem cheia, mas o aviso do worker sem worktree continua.
  const wb = r.worker(b.id, 'w2')
  r.commit(wb, 'b1.txt')
  const deBDepois = arquivosOk('--conversa', CONVERSA_DO_MERGE).tasks[1]
  assert.deepEqual([deBDepois.workers, deBDepois.arquivos, deBDepois.motivo], [2, ['b1.txt'], undefined])
  assert.match(deBDepois.aviso, /\(T-0000000b\)/)
})

test('fila arquivos: branch orq/<task>/* explica o evento sem branch; worker que saiu da task não conta; sem reflog, conta desde a base', () => {
  const r = repositorioDaConversa()
  r.commit(BRANCH_DA_CONVERSA, 'antes.txt')
  const a = tarefa('a')
  const b = tarefa('b', { modo: 'paralelo', motivo: 'arquivos diferentes' })
  const wa = r.worker(a.id, 'w', { gravarBranch: false })
  r.commit(wa, 'a1.txt')
  // Um worker que passou por B e foi para outra task sai da conta de B.
  acrescentarEvento(pastaTask(projeto, b.id), { tipo: 'worker-iniciado', ator: 'orquestrador', workerApp: 'T-0000000c' })
  acrescentarEvento(pastaTask(projeto, b.id), { tipo: 'worker-movido', ator: 'orquestrador', workerApp: 'T-0000000c', para: a.id })
  // Worker antigo, sem o id do terminal do app: não conta, igual ao app (Decisão 160).
  acrescentarEvento(pastaTask(projeto, b.id), { tipo: 'worker-iniciado', ator: 'orquestrador', agente: 'claude', dispatch: 'ctx_1', resumo: 'antigo' })

  const [deA, deB] = arquivosOk('--conversa', CONVERSA_DO_MERGE).tasks
  assert.deepEqual(deA, { id: 'a', titulo: 'a', workers: 1, branches: [{ branch: wa, arquivos: ['a1.txt'] }], arquivos: ['a1.txt'] })
  assert.equal(deB.workers, 0)
  assert.match(deB.motivo, /^sem worker/)

  // Sem o reflog, não há como saber de onde a branch saiu: o que a conversa tinha desde a base também entra.
  r.g('reflog', 'expire', '--expire=now', '--all')
  assert.deepEqual(arquivosOk('--conversa', CONVERSA_DO_MERGE).tasks[0].arquivos, ['a1.txt', 'antes.txt'])
  assert.deepEqual(arquivosOk('--conversa', CONVERSA_DO_MERGE, '--base', BRANCH_DA_CONVERSA).tasks[0].arquivos, ['a1.txt'])
})

test('fila arquivos: recusa sem conversa, base que não existe e branch sem reflog numa conversa sem branchBase', () => {
  const r = repositorioDaConversa({ registrarBranch: false })
  const a = tarefa('a')
  assert.deepEqual(arquivosOk('--conversa', CONVERSA_DO_MERGE).tasks[0].motivo, 'sem worker: a task ainda não abriu worker')
  assert.match(arquivos().stderr, /falta --conversa/)
  assert.match(arquivos('--conversa', CONVERSA_DO_MERGE, '--base', 'nao-existe').stderr, /--base nao-existe não existe no repositório do projeto/)
  r.commit(r.worker(a.id, 'w'), 'a1.txt')
  r.g('reflog', 'expire', '--expire=now', '--all')
  const semBase = arquivos('--conversa', CONVERSA_DO_MERGE)
  assert.equal(semBase.status, 1)
  assert.match(semBase.stderr, /não guarda de onde saiu e a conversa C-junto1 não registra a branchBase: passe --base/)
  assert.deepEqual(arquivosOk('--conversa', CONVERSA_DO_MERGE, '--base', 'main').tasks[0].arquivos, ['a1.txt'])
})

// ---- U2: consumo gravado na conclusão (DESIGN_AJUSTES_ORQUESTRACAO, Decisão 7) ----

const CONSUMO = {
  custo: 4.2,
  semPreco: false,
  tokens: { entrada: 215_000, saida: 12_300, cacheLido: 4_000_000, cacheGravado5m: 50_000, cacheGravado1h: 50_000, raciocinio: 0 },
  parcial: false,
  motivoParcial: null,
  lidoEm: '2026-11-26T15:04:00.000Z',
  linha: '12 mil saída · 215 mil entrada · 4,1 mi cache · ≈ US$ 4,20 (preço de API)'
}
const PARCIAL = { ...CONSUMO, parcial: true, motivoParcial: 'há parte sem transcrição; a primeira leitura não terminou', lidoEm: '2026-11-26T18:30:00.000Z' }
const doisDig = (n) => String(n).padStart(2, '0')
const quando = (iso) => {
  const d = new Date(iso)
  return `${doisDig(d.getDate())}/${doisDig(d.getMonth() + 1)}/${d.getFullYear()} ${doisDig(d.getHours())}:${doisDig(d.getMinutes())}`
}
const registroDa = (id) => readFileSync(join(pastaTask(projeto, id), 'registro.md'), 'utf8')
const ultimoConcluido = (id) => lerEventos(pastaTask(projeto, id)).filter((e) => e.tipo === 'task-concluida').at(-1)

test('U2: concluir com consumo grava resumo e consumo no evento e a linha em ## Consumo (AT-C01)', () => {
  const a = pedidoDoMarcus('a')
  const antes = registroDa(a.id)
  const task = concluirTask(projeto, a.id, CONSUMO)
  assert.equal(task.estado, 'concluida')
  assert.equal('aviso' in task, false)
  const evento = ultimoConcluido(a.id)
  assert.equal(evento.ator, 'orquestrador')
  assert.equal(evento.resumo, `consumo na conclusão: ${CONSUMO.linha}`)
  const { linha, ...semLinha } = CONSUMO
  assert.deepEqual(evento.consumo, semLinha)
  assert.equal('linha' in evento.consumo, false)
  assert.equal(registroDa(a.id), `${antes.replace(/\n*$/, '')}\n\n## Consumo\n\n- ${quando(CONSUMO.lidoEm)}, na conclusão: ${linha}\n`)
})

test('U2: parcial marca o evento e a linha em ## Consumo, com o motivo (AT-C02)', () => {
  const a = pedidoDoMarcus('a')
  concluirTask(projeto, a.id, PARCIAL)
  const evento = ultimoConcluido(a.id)
  assert.equal(evento.consumo.parcial, true)
  assert.equal(evento.consumo.motivoParcial, PARCIAL.motivoParcial)
  assert.equal(evento.resumo, `consumo na conclusão: ${PARCIAL.linha} · parcial (${PARCIAL.motivoParcial})`)
  const registro = registroDa(a.id)
  assert.equal(registro.match(/^## Consumo$/gm).length, 1)
  assert.ok(registro.endsWith(`## Consumo\n\n- ${quando(PARCIAL.lidoEm)}, na conclusão: ${PARCIAL.linha} · parcial (${PARCIAL.motivoParcial})\n`), registro)
  assert.equal(textoDoConsumo({ ...CONSUMO, parcial: true, motivoParcial: null }), `${CONSUMO.linha} · parcial (o tracker não leu tudo)`)
})

test('A1: formato desconhecido sai no resumo do evento e na linha do registro.md, ao lado dos outros motivos', () => {
  const a = pedidoDoMarcus('a')
  // O motivo como o `consumoNaConclusao` do app monta com um aviso de formato do consumo (uso.test.ts).
  const motivo = 'há parte sem transcrição; formato desconhecido: transcricao-claude'
  concluirTask(projeto, a.id, { ...CONSUMO, parcial: true, motivoParcial: motivo })
  const evento = ultimoConcluido(a.id)
  assert.equal(evento.consumo.parcial, true)
  assert.equal(evento.consumo.motivoParcial, motivo)
  assert.equal(evento.resumo, `consumo na conclusão: ${CONSUMO.linha} · parcial (${motivo})`)
  assert.ok(registroDa(a.id).endsWith(`## Consumo\n\n- ${quando(CONSUMO.lidoEm)}, na conclusão: ${CONSUMO.linha} · parcial (${motivo})\n`))
})

test('A4: concluir de novo uma task concluída recusa e não grava outro evento nem outra linha de consumo', () => {
  const a = pedidoDoMarcus('a')
  concluirTask(projeto, a.id, CONSUMO)
  const registro = registroDa(a.id)
  const eventos = tiposDe(a.id)
  assert.equal(recusaDeConcluir(projeto, a.id), `a task ${a.id} já está concluída; não há o que concluir de novo`)
  assert.throws(() => concluirTask(projeto, a.id, PARCIAL), /já está concluída; não há o que concluir de novo/)
  assert.throws(() => concluirTask(projeto, a.id), /já está concluída/)
  assert.equal(registroDa(a.id), registro)
  assert.deepEqual(tiposDe(a.id), eventos)
  assert.equal(lerEventos(pastaTask(projeto, a.id)).filter((e) => e.tipo === 'task-concluida').length, 1)
  assert.equal(lerTask(projeto, a.id).estado, 'concluida')
})

test('U2: com ## Consumo no meio do registro.md, a linha entra no fim dela, antes da seção seguinte', () => {
  const a = pedidoDoMarcus('a')
  const arquivo = join(pastaTask(projeto, a.id), 'registro.md')
  writeFileSync(arquivo, '# a\n\n## Consumo\n\n- antiga\n\n## Notas\n\nfim\n', 'utf8')
  concluirTask(projeto, a.id, CONSUMO)
  assert.equal(readFileSync(arquivo, 'utf8'), `# a\n\n## Consumo\n\n- antiga\n- ${quando(CONSUMO.lidoEm)}, na conclusão: ${CONSUMO.linha}\n\n## Notas\n\nfim\n`)
})

test('U2: task sem registro.md fica só com o evento, sem criar o arquivo (AT-C05)', () => {
  taskAntiga('sem-registro', 'confirmada', '2026-11-20T11:00:00.000Z')
  concluirTask(projeto, 'sem-registro', CONSUMO)
  assert.equal(existsSync(join(pastaTask(projeto, 'sem-registro'), 'registro.md')), false)
  assert.equal(ultimoConcluido('sem-registro').consumo.custo, 4.2)
})

test('U2: sem consumo, o evento é o de antes, campo por campo, e o registro.md não muda (AT-C03)', () => {
  const a = pedidoDoMarcus('a')
  const antes = registroDa(a.id)
  concluirTask(projeto, a.id)
  const { v, em, ...resto } = ultimoConcluido(a.id)
  assert.equal(v, 1)
  assert.ok(em)
  assert.deepEqual(resto, { tipo: 'task-concluida', ator: 'orquestrador' })
  assert.equal(registroDa(a.id), antes)
})

test('U2: as recusas de concluir não gravam nada, nem com consumo', () => {
  pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'fila', motivo: 'm' })
  const registro = registroDa(b.id)
  const eventos = tiposDe(b.id)
  assert.match(recusaDeConcluir(projeto, b.id), /está pendente na fila/)
  assert.throws(() => concluirTask(projeto, b.id, CONSUMO), /está pendente na fila/)
  assert.equal(registroDa(b.id), registro)
  assert.deepEqual(tiposDe(b.id), eventos)
  assert.equal(lerTask(projeto, b.id).estado, 'confirmada')
})

test('U2: task concluída antes desta entrega continua sendo lida pelo script (AT-C06)', () => {
  const a = pedidoDoMarcus('a')
  concluirTask(projeto, a.id)
  const orq = (...args) => JSON.parse(execFileSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8' }))
  const [lida] = orq('listar', '--task', a.id)
  assert.equal(lida.ultimosEventos.at(-1).tipo, 'task-concluida')
  assert.equal('consumo' in lida.ultimosEventos.at(-1), false)
  assert.equal(orq('fila', '--conversa', CONVERSA).tasks.length, 1)
})

test('consumo: médias por estratégia e por modo, com parcial e sem consumo fora da média', () => {
  const a = pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'paralelo', motivo: 'x' })
  const c = pedidoDoMarcus('c', { modo: 'paralelo', motivo: 'x' })
  const d = pedidoDoMarcus('d', { modo: 'paralelo', motivo: 'x' })
  definirEstrategia(projeto, a.id, 'direto', 'x')
  definirEstrategia(projeto, b.id, 'direto', 'x')
  concluirTask(projeto, a.id, CONSUMO)
  concluirTask(projeto, b.id, { ...CONSUMO, custo: 1.8 })
  concluirTask(projeto, c.id, PARCIAL)
  concluirTask(projeto, d.id)
  const r = consumoPorEstrategia(projeto)
  assert.equal(r.tasksNaMedia, 2)
  assert.equal(r.porEstrategia.direto.tasks, 2)
  assert.equal(r.porEstrategia.direto.custoMedio, 3)
  assert.equal(r.porEstrategia.direto.tokensMedios, 4_327_300)
  assert.equal(r.porModo['sem modo'].tasks, 2)
  assert.deepEqual(r.foraDaMedia.parciais.map((p) => p.task), [c.id])
  assert.deepEqual(r.foraDaMedia.semConsumo.map((p) => p.task), [d.id])
})

// ---- worktrees: varredura das worktrees já integradas ----

/**
 * Repositório git de verdade com a pasta `.claude/worktrees` do app: `main` com `app/` (subpasta de primeiro nível)
 * e o registro fora do git. `fora` é uma pasta temporária fora do projeto, apagada no fim do teste.
 */
function repositorioDeWorktrees(t) {
  const g = (...args) => execFileSync('git', ['-C', projeto, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  g('init', '-q', '-b', 'main')
  g('config', 'user.name', 'Teste')
  g('config', 'user.email', 'teste@exemplo.invalid')
  g('config', 'commit.gpgsign', 'false')
  writeFileSync(join(projeto, '.gitignore'), '.claude/\nnode_modules/\n')
  mkdirSync(join(projeto, 'app'))
  writeFileSync(join(projeto, 'app', 'app.txt'), 'app\n')
  g('add', '.')
  g('commit', '-q', '-m', 'início')
  const fora = mkdtempSync(join(tmpdir(), 'orq-fora-'))
  t.after(() => rmSync(fora, { recursive: true, force: true }))
  const pasta = join(projeto, '.claude', 'worktrees')
  mkdirSync(pasta, { recursive: true })
  return {
    g,
    fora,
    pasta,
    /** Worktree como o app cria: em `.claude/worktrees/<nome>`, branch nova saindo de `de`. */
    worktree(nome, branch, de = 'main') {
      const caminho = join(pasta, nome)
      g('worktree', 'add', '-q', caminho, '-b', branch, de)
      return caminho
    },
    commitNa(caminho, arquivo) {
      writeFileSync(join(caminho, arquivo), `${arquivo}\n`)
      execFileSync('git', ['-C', caminho, 'add', arquivo], { stdio: 'ignore' })
      execFileSync('git', ['-C', caminho, 'commit', '-q', '-m', `muda ${arquivo}`], { stdio: 'ignore' })
    }
  }
}

const porNome = (itens) => Object.fromEntries(itens.map((i) => [i.nome, i]))
const existeBranch = (branch) => spawnSync('git', ['-C', projeto, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).status === 0
const worktreesCli = (...args) => spawnSync(process.execPath, [ORQ, 'worktrees', ...args, '--projeto', projeto], { encoding: 'utf8', cwd: tmpdir() })

/** O cenário dos testes de worktrees: uma de cada caso. */
function cenarioDeWorktrees(t) {
  const r = repositorioDeWorktrees(t)
  // Conversa integrada e limpa, com o registro dizendo a branchBase.
  registrarConversa(projeto, 'C-wt0001', { branch: 'orq/conversa/C-wt0001', branchBase: 'main' })
  const integrada = r.worktree('conversa-C-wt0001', 'orq/conversa/C-wt0001')
  // Conversa sem registro (base main) com arquivo sem commit.
  const suja = r.worktree('conversa-C-wt0002', 'orq/conversa/C-wt0002')
  writeFileSync(join(suja, 'rascunho.txt'), 'sem commit\n')
  // Conversa com commit que não está na base.
  const adiante = r.worktree('conversa-C-wt0003', 'orq/conversa/C-wt0003')
  r.commitNa(adiante, 'novo.txt')
  // Conversa integrada, mas com task em andamento.
  registrarConversa(projeto, 'C-wt0004', { branch: 'orq/conversa/C-wt0004', branchBase: 'main' })
  r.worktree('conversa-C-wt0004', 'orq/conversa/C-wt0004')
  const ativa = criarTask(projeto, { titulo: 'ativa', pedido: 'p', conversa: 'C-wt0004', trecho: 't', criterios: ['c'] }).task
  // Worker de uma task: a branch dele entrou na branch da conversa da task (a base dele), que não entrou na main.
  registrarConversa(projeto, 'C-wt0005', { branch: 'orq/conversa/C-wt0005', branchBase: 'main' })
  r.g('branch', 'orq/conversa/C-wt0005', 'main')
  const doWorker = criarTask(projeto, { titulo: 'do worker', pedido: 'p', conversa: 'C-wt0005', trecho: 't', criterios: ['c'] }).task
  const worker = r.worktree(`${doWorker.id}-w`, `orq/${doWorker.id}/w`, 'orq/conversa/C-wt0005')
  r.commitNa(worker, 'w.txt')
  r.g('branch', '-f', 'orq/conversa/C-wt0005', `orq/${doWorker.id}/w`)
  // Worktree que não é do app, mesmo integrada.
  r.worktree('feature', 'feat/qualquer')
  // Worktree fora de .claude/worktrees: fora da varredura.
  r.g('worktree', 'add', '-q', join(r.fora, 'de-fora'), '-b', 'orq/conversa/C-wt0009', 'main')
  // Pastas soltas.
  mkdirSync(join(r.pasta, 'solta-vazia'))
  mkdirSync(join(r.pasta, 'solta-cheia'))
  writeFileSync(join(r.pasta, 'solta-cheia', 'resto.txt'), 'resto\n')
  return { ...r, integrada, suja, adiante, ativa, doWorker, worker }
}

test('worktrees: lista cada item de .claude/worktrees com remover ou fica e o motivo', (t) => {
  const c = cenarioDeWorktrees(t)
  const analise = analisarWorktrees(projeto, { aqui: tmpdir() })
  const itens = porNome(analise.itens)
  assert.deepEqual(Object.keys(itens).sort(), [
    'conversa-C-wt0001',
    'conversa-C-wt0002',
    'conversa-C-wt0003',
    'conversa-C-wt0004',
    `${c.doWorker.id}-w`,
    'feature',
    'solta-cheia',
    'solta-vazia'
  ].sort())

  assert.equal(itens['conversa-C-wt0001'].acao, 'remover')
  assert.equal(itens['conversa-C-wt0001'].tipo, 'conversa')
  assert.equal(itens['conversa-C-wt0001'].base, 'main')
  assert.deepEqual([itens['conversa-C-wt0002'].acao, itens['conversa-C-wt0002'].motivo], ['fica', '1 arquivo sem commit'])
  assert.deepEqual([itens['conversa-C-wt0003'].acao, itens['conversa-C-wt0003'].motivo], ['fica', '1 commit fora da base main'])
  assert.deepEqual([itens['conversa-C-wt0004'].acao, itens['conversa-C-wt0004'].motivo], ['fica', `conversa com task ${c.ativa.id} em andamento`])
  const doWorker = itens[`${c.doWorker.id}-w`]
  assert.deepEqual([doWorker.tipo, doWorker.dono, doWorker.base, doWorker.acao, doWorker.motivo], [
    'worker',
    c.doWorker.id,
    'orq/conversa/C-wt0005',
    'fica',
    `task ${c.doWorker.id} em andamento`
  ])
  assert.deepEqual([itens.feature.acao, itens.feature.motivo, itens.feature.branch], ['fica', 'não é do app', 'feat/qualquer'])
  assert.deepEqual([itens['solta-vazia'].acao, itens['solta-vazia'].motivo], ['remover', 'pasta solta vazia'])
  assert.deepEqual([itens['solta-cheia'].acao, itens['solta-cheia'].motivo], ['fica', 'pasta solta com 1 item (conferir à mão)'])
  assert.deepEqual([analise.remover, analise.fica], [2, 6])

  // Task do worker concluída: a branch dele está na branch da conversa, que é a base dele (não a main).
  concluirTask(projeto, c.doWorker.id)
  assert.equal(porNome(analisarWorktrees(projeto, { aqui: tmpdir() }).itens)[`${c.doWorker.id}-w`].acao, 'remover')

  // A worktree de onde o comando roda nunca sai, nem rodando de uma subpasta dela.
  const daqui = porNome(analisarWorktrees(projeto, { aqui: join(c.integrada, 'app') }).itens)['conversa-C-wt0001']
  assert.deepEqual([daqui.acao, daqui.motivo], ['fica', 'é a worktree de onde o comando está rodando'])

  // Só listar não muda nada; a linha de comando dá a mesma análise em JSON e um texto para ler.
  const json = worktreesCli('--json')
  assert.equal(json.status, 0, json.stderr)
  assert.deepEqual(JSON.parse(json.stdout).itens.map((i) => `${i.nome}:${i.acao}`), analisarWorktrees(projeto, { aqui: tmpdir() }).itens.map((i) => `${i.nome}:${i.acao}`))
  const texto = worktreesCli()
  assert.match(texto.stdout, /remover \(3\):\n {2}conversa-C-wt0001 \[orq\/conversa\/C-wt0001\]: integrada em main/)
  assert.match(texto.stdout, /só a lista: nada foi removido/)
  assert.ok(existsSync(c.integrada) && existsSync(join(c.pasta, 'solta-vazia')))
  assert.match(worktreesCli('--base', 'main').stderr, /worktrees não aceita --base/)
})

test('worktrees --remover: tira só os "remover", mantém as branches e o resto, e limpa o registro do git', (t) => {
  const c = cenarioDeWorktrees(t)
  concluirTask(projeto, c.doWorker.id)
  const r = removerWorktrees(projeto, { aqui: tmpdir() })
  assert.deepEqual(r.saiu.map((i) => i.nome).sort(), ['conversa-C-wt0001', `${c.doWorker.id}-w`, 'solta-vazia'].sort())
  assert.deepEqual(r.ficou.map((i) => i.nome).sort(), ['conversa-C-wt0002', 'conversa-C-wt0003', 'conversa-C-wt0004', 'feature', 'solta-cheia'].sort())
  assert.equal(r.aviso, undefined)
  assert.ok(!existsSync(c.integrada) && !existsSync(c.worker) && !existsSync(join(c.pasta, 'solta-vazia')))
  assert.ok(existsSync(join(c.suja, 'rascunho.txt')) && existsSync(join(c.pasta, 'solta-cheia', 'resto.txt')))
  // Nenhuma branch apagada; as worktrees removidas saíram do registro do git, a de fora ficou.
  for (const b of ['orq/conversa/C-wt0001', `orq/${c.doWorker.id}/w`, 'orq/conversa/C-wt0002', 'feat/qualquer']) assert.ok(existeBranch(b), b)
  const lista = c.g('worktree', 'list', '--porcelain')
  assert.doesNotMatch(lista, /conversa-C-wt0001|-w\n/)
  assert.match(lista, /de-fora/)
  // Rodar de novo não acha mais nada para tirar.
  assert.equal(analisarWorktrees(projeto, { aqui: tmpdir() }).remover, 0)
})

test('worktrees --remover: junção node_modules para uma pasta de fora sai sem apagar o conteúdo do alvo', { skip: process.platform !== 'win32' && 'junção (mklink /J) só no Windows' }, (t) => {
  const r = repositorioDeWorktrees(t)
  registrarConversa(projeto, 'C-wt0001', { branch: 'orq/conversa/C-wt0001', branchBase: 'main' })
  const wt = r.worktree('conversa-C-wt0001', 'orq/conversa/C-wt0001')
  const alvo = join(r.fora, 'node_modules-do-repo')
  const alvoDoApp = join(r.fora, 'node_modules-do-app')
  for (const pasta of [alvo, alvoDoApp]) {
    mkdirSync(join(pasta, 'pacote'), { recursive: true })
    writeFileSync(join(pasta, 'pacote', 'index.js'), 'module.exports = 1\n')
  }
  const juncoes = [join(wt, 'node_modules'), join(wt, 'app', 'node_modules')]
  execFileSync('cmd.exe', ['/d', '/c', 'mklink', '/J', juncoes[0], alvo], { stdio: 'ignore' })
  execFileSync('cmd.exe', ['/d', '/c', 'mklink', '/J', juncoes[1], alvoDoApp], { stdio: 'ignore' })
  // Se o teste falhar no meio, a junção sai antes da limpeza recursiva da pasta do projeto.
  t.after(() => {
    for (const j of juncoes) if (existsSync(j)) execFileSync('cmd.exe', ['/d', '/c', 'rmdir', j], { stdio: 'ignore' })
  })
  // A junção é ignorada pelo .gitignore: a worktree conta como limpa.
  assert.equal(porNome(analisarWorktrees(projeto, { aqui: tmpdir() }).itens)['conversa-C-wt0001'].acao, 'remover')

  const saida = worktreesCli('--remover', '--json')
  assert.equal(saida.status, 0, saida.stderr)
  const { saiu, ficou } = JSON.parse(saida.stdout)
  assert.deepEqual(ficou, [])
  assert.deepEqual(saiu.map((i) => i.nome), ['conversa-C-wt0001'])
  assert.deepEqual(saiu[0].juncoesDesfeitas.sort(), juncoes.sort())
  assert.ok(!existsSync(wt))
  assert.equal(readFileSync(join(alvo, 'pacote', 'index.js'), 'utf8'), 'module.exports = 1\n')
  assert.equal(readFileSync(join(alvoDoApp, 'pacote', 'index.js'), 'utf8'), 'module.exports = 1\n')
  assert.ok(existeBranch('orq/conversa/C-wt0001'))
})

test('worktrees: pasta solta com junção avisa que o link sai antes de apagar; desfazerJuncoesNodeModules só tira o link', { skip: process.platform !== 'win32' && 'junção (mklink /J) só no Windows' }, (t) => {
  const r = repositorioDeWorktrees(t)
  const solta = join(r.pasta, 'solta')
  mkdirSync(join(solta, 'app'), { recursive: true })
  const alvo = join(r.fora, 'alvo')
  mkdirSync(alvo)
  writeFileSync(join(alvo, 'importante.txt'), 'fica\n')
  const juncao = join(solta, 'app', 'node_modules')
  execFileSync('cmd.exe', ['/d', '/c', 'mklink', '/J', juncao, alvo], { stdio: 'ignore' })
  t.after(() => {
    if (existsSync(juncao)) execFileSync('cmd.exe', ['/d', '/c', 'rmdir', juncao], { stdio: 'ignore' })
  })
  const item = porNome(analisarWorktrees(projeto, { aqui: tmpdir() }).itens).solta
  assert.equal(item.acao, 'fica')
  assert.equal(item.motivo, `pasta solta com 1 item (conferir à mão); tem link, desfazer antes de apagar: ${juncao}`)
  assert.deepEqual(desfazerJuncoesNodeModules(solta), [juncao])
  assert.ok(!existsSync(juncao) && existsSync(join(solta, 'app')))
  assert.equal(readFileSync(join(alvo, 'importante.txt'), 'utf8'), 'fica\n')
})

// ---- tempo humano estimado por task (task tempo-humano-estimado-por-task) ----

const ESTIMATIVA = { horas: 1.5, motivo: 'ler o fluxo de conclusão, mudar script e painel, testar e revisar' }

test('tempo humano: concluir com a estimativa grava tempoHumano no evento e a linha em ## Consumo', () => {
  const a = pedidoDoMarcus('a')
  const antes = registroDa(a.id)
  const task = concluirTask(projeto, a.id, null, ESTIMATIVA)
  assert.equal(task.estado, 'concluida')
  assert.equal('aviso' in task, false)
  const evento = ultimoConcluido(a.id)
  assert.deepEqual(evento.tempoHumano, ESTIMATIVA)
  assert.equal(evento.resumo, 'tempo humano estimado: ~1,5 h')
  assert.equal('consumo' in evento, false)
  assert.equal(registroDa(a.id), `${antes.replace(/\n*$/, '')}\n\n## Consumo\n\n- Tempo humano estimado: ~1,5 h (${ESTIMATIVA.motivo})\n`)
})

test('tempo humano: com consumo, as duas linhas vão para ## Consumo e os dois campos para o evento', () => {
  const a = pedidoDoMarcus('a')
  concluirTask(projeto, a.id, CONSUMO, { horas: 12, motivo: 'tela nova' })
  const evento = ultimoConcluido(a.id)
  assert.equal(evento.consumo.custo, 4.2)
  assert.deepEqual(evento.tempoHumano, { horas: 12, motivo: 'tela nova' })
  assert.equal(evento.resumo, `consumo na conclusão: ${CONSUMO.linha}; tempo humano estimado: ~12 h`)
  assert.ok(registroDa(a.id).endsWith(`## Consumo\n\n- ${quando(CONSUMO.lidoEm)}, na conclusão: ${CONSUMO.linha}\n- Tempo humano estimado: ~12 h (tela nova)\n`))
})

test('tempo humano: sem os flags, nulo; horas com ponto ou vírgula; texto das horas com vírgula', () => {
  assert.equal(lerTempoHumano(undefined, undefined), null)
  assert.deepEqual(lerTempoHumano('1.5', '  motivo  '), { horas: 1.5, motivo: 'motivo' })
  assert.deepEqual(lerTempoHumano('0,25', 'm'), { horas: 0.25, motivo: 'm' })
  assert.deepEqual(lerTempoHumano('8', 'm'), { horas: 8, motivo: 'm' })
  assert.equal(textoDasHoras(1.5), '1,5 h')
  assert.equal(textoDasHoras(12), '12 h')
  assert.equal(textoDasHoras(1 / 3), '0,33 h')
})

test('tempo humano: valor inválido é recusado com mensagem clara', () => {
  for (const ruim of ['0', '-1', 'abc', '1h', '1.5.2', '', 'NaN', 'Infinity', '1e3']) {
    assert.throws(() => lerTempoHumano(ruim, 'm'), /--tempo-humano ".*" não vale: passe as horas como número maior que zero/, ruim)
  }
  assert.throws(() => lerTempoHumano('1500', 'm'), /passa de 1000 h; a estimativa é em horas, não em minutos/)
  assert.throws(() => lerTempoHumano('2', undefined), /--tempo-humano exige --tempo-humano-motivo/)
  assert.throws(() => lerTempoHumano(undefined, 'm'), /--tempo-humano-motivo exige --tempo-humano/)
  assert.throws(() => lerTempoHumano('2', '   '), /--tempo-humano-motivo está vazio/)
  assert.throws(() => lerTempoHumano('2', 'uma\nduas'), /mais de uma linha/)
  assert.throws(() => lerTempoHumano('2', 'x'.repeat(301)), /301 caracteres; o limite é 300/)
})

test('tempo humano pela linha de comando: grava com os flags, conclui sem eles e recusa valor inválido sem gravar nada', () => {
  const env = { ...process.env, ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '' }
  const rodar = (...args) => spawnSync(process.execPath, [ORQ, ...args, '--projeto', projeto], { encoding: 'utf8', env })
  const a = pedidoDoMarcus('a')
  const b = pedidoDoMarcus('b', { modo: 'paralelo', motivo: 'x' })

  const registro = registroDa(a.id)
  const eventos = tiposDe(a.id)
  const ruim = rodar('task', 'concluir', '--task', a.id, '--tempo-humano', 'duas', '--tempo-humano-motivo', 'm')
  assert.equal(ruim.status, 1)
  assert.match(ruim.stderr, /orq: --tempo-humano "duas" não vale/)
  assert.equal(lerTask(projeto, a.id).estado, 'confirmada')
  assert.equal(registroDa(a.id), registro)
  assert.deepEqual(tiposDe(a.id), eventos)

  const ok = rodar('task', 'concluir', '--task', a.id, '--tempo-humano', '2.5', '--tempo-humano-motivo', 'script, testes e skill')
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(JSON.parse(ok.stdout).estado, 'concluida')
  assert.deepEqual(ultimoConcluido(a.id).tempoHumano, { horas: 2.5, motivo: 'script, testes e skill' })
  assert.match(registroDa(a.id), /## Consumo\n\n- Tempo humano estimado: ~2,5 h \(script, testes e skill\)\n$/)

  const semFlags = rodar('task', 'concluir', '--task', b.id)
  assert.equal(semFlags.status, 0, semFlags.stderr)
  const { v, em, ...resto } = ultimoConcluido(b.id)
  assert.deepEqual(resto, { tipo: 'task-concluida', ator: 'orquestrador' })
  assert.equal(/## Consumo/.test(registroDa(b.id)), false)

  assert.match(rodar('ajuda').stdout, /--tempo-humano <horas> --tempo-humano-motivo/)
})
