import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import {
  ESTRATEGIAS,
  ErroRegistro,
  RESUMO_DA_TASK_CRIADA,
  TIPOS_DO_ORQUESTRADOR,
  acrescentarEvento,
  ajustarTask,
  confirmarTask,
  criarAviso,
  criarDecisao,
  criarTask,
  deduzirFase,
  definirAgora,
  definirEstrategia,
  definirFase,
  garantirQuadro,
  lerAviso,
  lerConversa,
  lerEventos,
  lerTask,
  listarAvisos,
  listarDecisoes,
  listarTasks,
  marcarAvisoEntregue,
  pastaTask,
  proporTask,
  registrarConversa,
  responderDecisao,
  slug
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

test('id de task não pode sair da pasta', () => {
  assert.throws(() => pastaTask(projeto, '../fora'), /id de task inválido/)
})

test('quadro e conversa', () => {
  const arquivo = garantirQuadro(projeto, { projectId: 'p1', nome: 'demo' })
  assert.deepEqual(JSON.parse(readFileSync(arquivo, 'utf8')), { v: 1, projectId: 'p1', nome: 'demo' })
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
