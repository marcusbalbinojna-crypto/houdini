// A tabela "Perfis" de references/contrato-worker.md tem de ser a mesma de PERFIS em app/src/shared/gasto.ts
// (DESIGN_MODOS_DE_GASTO, Decisão 73, e SLICE_MODOS_DE_GASTO_3), e a tabela "Modo OpenCode" a de MODELOS_DO_MODO_OPENCODE
// em app/src/shared/modoOpencode.ts. Também confere as frases de abertura e o aviso de troca que o texto da skill cita, e que
// nenhum id de modelo antigo sobrou na skill nem no kit SDD. Fora do repositório (a cópia instalada em ~/.claude/skills/orq), o app não existe e o
// teste é pulado.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = join(aqui, '..', '..', '..')
const ARQUIVO_DO_GASTO = join(raiz, 'app', 'src', 'shared', 'gasto.ts')
const ARQUIVO_DO_MODO_OPENCODE = join(raiz, 'app', 'src', 'shared', 'modoOpencode.ts')
const ARQUIVO_DO_AVISO = join(raiz, 'app', 'src', 'main', 'registro', 'gasto.ts')
const ARQUIVO_DO_LOTE = join(raiz, 'app', 'src', 'main', 'registro', 'decisoes.ts')
const CONTRATO = join(aqui, '..', 'references', 'contrato-worker.md')
const SKILL = join(aqui, '..', 'SKILL.md')

/**
 * Onde um id de modelo do Claude tem de ser um dos atuais. Ficam fora `.claude/kb` (exemplos do kit de prompt) e os
 * documentos históricos do SDD (`features/`, `reports/`, `archive/`).
 */
const ONDE_PROCURAR_IDS = ['skill/orq', '.claude/commands', '.claude/agents', '.claude/sdd/architecture', '.claude/sdd/templates', '.claude/sdd/README.md']

const semApp = !existsSync(ARQUIVO_DO_GASTO) && 'sem o app ao lado (cópia instalada da skill)'

/**
 * Do aviso de troca (app/src/main/registro/gasto.ts), só a função que monta o texto interessa. Os dois módulos de
 * infraestrutura que ele importa puxam o resto do app (que o Node não carrega só tirando os tipos): ficam no lugar
 * deles o mínimo que `gasto.ts` usa na carga.
 */
const SUBSTITUTOS_DO_AVISO = {
  '../recusa': 'export class Recusa extends Error {}',
  './decisoes': 'export const INTERVALO_DE_REAVISO_MS = 15000'
}

/**
 * Do aviso em lote (app/src/main/registro/decisoes.ts), só `avisoEmLote` interessa. O módulo dos workers, que puxa o
 * resto do app, fica no mínimo que `decisoes.ts` usa na carga; o registro.mjs é o de verdade.
 */
const SUBSTITUTOS_DO_LOTE = {
  '../canal/workers': 'export const avisoDeWorkerInterrompido = () => ""'
}
const SUBSTITUTOS = {
  [pathToFileURL(ARQUIVO_DO_AVISO).href]: SUBSTITUTOS_DO_AVISO,
  [pathToFileURL(ARQUIVO_DO_LOTE).href]: SUBSTITUTOS_DO_LOTE
}

/** O app importa './modelos' sem extensão e '@shared/...'; o Node só acha o .ts com a extensão e o caminho. */
let ganchoRegistrado = false
function registrarGancho() {
  if (!ganchoRegistrado) {
    registerHooks({
      resolve(especificador, contexto, proximo) {
        const substitutos = SUBSTITUTOS[contexto.parentURL]
        if (substitutos && especificador in substitutos) {
          return { url: `data:text/javascript,${encodeURIComponent(substitutos[especificador])}`, shortCircuit: true }
        }
        if (especificador.startsWith('@shared/')) return proximo(pathToFileURL(join(raiz, 'app', 'src', 'shared', `${especificador.slice(8)}.ts`)).href, contexto)
        try {
          return proximo(especificador, contexto)
        } catch (erro) {
          if (especificador.startsWith('.') && !/\.[cm]?[jt]s$/.test(especificador)) return proximo(`${especificador}.ts`, contexto)
          throw erro
        }
      }
    })
    ganchoRegistrado = true
  }
}

async function carregarGasto() {
  registrarGancho()
  return import(pathToFileURL(ARQUIVO_DO_GASTO).href)
}

async function carregarModoOpencode() {
  registrarGancho()
  return import(pathToFileURL(ARQUIVO_DO_MODO_OPENCODE).href)
}

async function carregarAviso() {
  registrarGancho()
  return import(pathToFileURL(ARQUIVO_DO_AVISO).href)
}

async function carregarLote() {
  registrarGancho()
  return import(pathToFileURL(ARQUIVO_DO_LOTE).href)
}

/** As linhas da tabela logo abaixo de um título ("### Perfis", "### Modo OpenCode"), como listas de células sem as bordas. */
function tabelaAbaixoDe(texto, titulo) {
  const inicio = texto.indexOf(titulo)
  assert.ok(inicio >= 0, `contrato-worker.md sem a seção "${titulo}"`)
  const linhas = texto.slice(inicio).split('\n')
  const primeira = linhas.findIndex((l) => l.startsWith('|'))
  const tabela = []
  for (const linha of linhas.slice(primeira)) {
    if (!linha.startsWith('|')) break
    tabela.push(linha.slice(1, -1).split('|').map((c) => c.trim()))
  }
  const [cabecalho, , ...corpo] = tabela
  return { cabecalho, corpo }
}

const ROTULO_DA_LINHA = { build: 'Build', julgamento: 'Julgamento', fatos: 'Levantar fatos', mecanico: 'Mecânico com checagem' }
const INICIO_DO_FABLE = { nunca: 'Nunca', excecao: 'Só em exceção', liberado: 'Liberado' }

const escolha = (e) => `\`${e.modelo}\` \`${e.effort}\``
const ROTULO_DO_AGENTE = { codex: 'Codex', agy: 'Antigravity' }

/** Célula de um destino: Claude só com modelo e effort; Codex e agy com o agente antes, e o effort só se houver. */
const celulaDe = (d) =>
  !d.agente || d.agente === 'claude' ? escolha(d) : `${ROTULO_DO_AGENTE[d.agente]} (\`--agente ${d.agente}\`) \`${d.modelo}\`${d.effort ? ` \`${d.effort}\`` : ''}`

function conferirDestino(celula, destino, onde) {
  assert.ok(celula.startsWith(celulaDe(destino)), `${onde}: devia começar com ${celulaDe(destino)}, está "${celula}"`)
  if (destino.agente !== 'claude') {
    assert.doesNotMatch(celula, /claude-/, `${onde}: o ${ROTULO_DO_AGENTE[destino.agente]} não leva modelo do Claude`)
    if (destino.alternativa) {
      const { quando, ...alt } = destino.alternativa
      assert.ok(celula.includes(`(${celulaDe(alt)} em ${quando})`), `${onde}: falta a variação "(${celulaDe(alt)} em ${quando})" em "${celula}"`)
    }
    return
  }
  const modelosCitados = celula.match(/claude-[a-z0-9-]+/g) ?? []
  if (destino.alternativa) {
    const { quando, ...alt } = destino.alternativa
    assert.ok(celula.includes(`(${escolha(alt)} em ${quando})`), `${onde}: falta a variação "(${escolha(alt)} em ${quando})" em "${celula}"`)
    assert.equal(modelosCitados.length, 2, `${onde}: modelos demais em "${celula}"`)
  } else {
    assert.equal(modelosCitados.length, 1, `${onde}: a tabela do app não tem variação aqui, e a célula tem "${celula}"`)
  }
}

test('a tabela de perfis do contrato do worker é a de PERFIS (gasto.ts)', { skip: semApp }, async () => {
  const { GASTOS, PERFIS, ROTULO_DO_GASTO } = await carregarGasto()
  const { cabecalho, corpo } = tabelaAbaixoDe(readFileSync(CONTRATO, 'utf8'), '### Perfis')

  assert.deepEqual(cabecalho, ['Trabalho', ...GASTOS.map((g) => ROTULO_DO_GASTO[g])], 'colunas da tabela fora da ordem ou dos rótulos de GASTOS')
  const linha = (rotulo) => {
    const achada = corpo.find((c) => c[0] === rotulo || c[0].startsWith(`${rotulo} (`))
    assert.ok(achada, `a tabela não tem a linha "${rotulo}"`)
    return achada
  }

  const tipos = Object.keys(PERFIS[GASTOS[0]].workers)
  assert.deepEqual(tipos.sort(), Object.keys(ROTULO_DA_LINHA).sort(), 'gasto.ts tem um tipo de trabalho que o teste não conhece')
  GASTOS.forEach((g, i) => {
    const perfil = PERFIS[g]
    for (const tipo of tipos) conferirDestino(linha(ROTULO_DA_LINHA[tipo])[i + 1], perfil.workers[tipo], `${ROTULO_DA_LINHA[tipo]} no ${ROTULO_DO_GASTO[g]}`)
    const fable = linha('Fable 5.2')[i + 1]
    assert.ok(fable.startsWith(INICIO_DO_FABLE[perfil.fable]), `Fable no ${ROTULO_DO_GASTO[g]}: devia começar com "${INICIO_DO_FABLE[perfil.fable]}", está "${fable}"`)
    assert.equal(linha('Orquestrador')[i + 1], escolha(perfil.orquestrador), `orquestrador no ${ROTULO_DO_GASTO[g]}`)
  })
  assert.equal(corpo.length, tipos.length + 2, 'a tabela tem linhas que o app não tem')
})

test('a tabela do Modo OpenCode do contrato do worker é a de MODELOS_DO_MODO_OPENCODE e ORQUESTRADOR_DO_MODO_OPENCODE (modoOpencode.ts)', { skip: semApp || (!existsSync(ARQUIVO_DO_MODO_OPENCODE) && 'o Modo OpenCode ainda não está nesta branch') }, async () => {
  const { MODELOS_DO_MODO_OPENCODE, ORQUESTRADOR_DO_MODO_OPENCODE } = await carregarModoOpencode()
  const { cabecalho, corpo } = tabelaAbaixoDe(readFileSync(CONTRATO, 'utf8'), '### Modo OpenCode')
  assert.deepEqual(cabecalho, ['Trabalho', 'Principal', 'Reserva'])
  assert.deepEqual(Object.keys(MODELOS_DO_MODO_OPENCODE).sort(), Object.keys(ROTULO_DA_LINHA).sort(), 'modoOpencode.ts tem um tipo de trabalho que o teste não conhece')
  // A linha do orquestrador tem um parêntese depois do rótulo; ela é conferida pelo começo.
  const ehOrquestrador = (c) => c[0] === 'Orquestrador' || c[0].startsWith('Orquestrador (')
  const orquestrador = corpo.filter(ehOrquestrador)
  assert.equal(orquestrador.length, 1, 'a tabela "Modo OpenCode" do contrato devia ter uma linha "Orquestrador"')
  assert.deepEqual(orquestrador[0].slice(1), [`\`${ORQUESTRADOR_DO_MODO_OPENCODE.principal}\``, `\`${ORQUESTRADOR_DO_MODO_OPENCODE.reserva}\``], 'a linha do orquestrador não é a do app')
  const esperado = Object.entries(MODELOS_DO_MODO_OPENCODE).map(([tipo, m]) => [ROTULO_DA_LINHA[tipo], `\`${m.principal}\``, `\`${m.reserva}\``])
  assert.deepEqual(
    corpo.filter((c) => !ehOrquestrador(c)).sort((a, b) => a[0].localeCompare(b[0])),
    esperado.sort((a, b) => a[0].localeCompare(b[0])),
    'a tabela "Modo OpenCode" do contrato não é a do app'
  )
})

test('a frase do Modo OpenCode citada pela skill é a que o app escreve', { skip: semApp || (!existsSync(ARQUIVO_DO_MODO_OPENCODE) && 'o Modo OpenCode ainda não está nesta branch') }, async () => {
  const { FRASE_DO_MODO_OPENCODE } = await carregarModoOpencode()
  assert.equal(FRASE_DO_MODO_OPENCODE, 'Modo OpenCode: ligado (opencode=true).')
  for (const arquivo of [CONTRATO, SKILL]) assert.ok(readFileSync(arquivo, 'utf8').includes(`\`${FRASE_DO_MODO_OPENCODE}\``), `${arquivo} não cita "${FRASE_DO_MODO_OPENCODE}"`)
})

test('a frase de abertura citada pela skill é a que o app escreve', { skip: semApp }, async () => {
  const { GASTOS, ROTULO_DO_GASTO, fraseDoGasto } = await carregarGasto()
  const modelo = 'Modo de gasto: <Rótulo> (gasto=<valor>).'
  for (const arquivo of [CONTRATO, SKILL]) assert.ok(readFileSync(arquivo, 'utf8').includes(modelo), `${arquivo} não cita "${modelo}"`)
  for (const g of GASTOS) assert.equal(fraseDoGasto(g), modelo.replace('<Rótulo>', ROTULO_DO_GASTO[g]).replace('<valor>', g))
})

test('o aviso de troca citado pela skill é o que o app digita', { skip: semApp || (!existsSync(ARQUIVO_DO_AVISO) && 'o aviso de troca (U4) ainda não está nesta branch') }, async () => {
  const modelo = 'O Marcus trocou o modo de gasto da conversa C-xxxxxx para <Rótulo> (gasto=<valor>). Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.'
  assert.ok(readFileSync(CONTRATO, 'utf8').includes(modelo), `contrato-worker.md não cita "${modelo}"`)
  const { GASTOS, ROTULO_DO_GASTO } = await carregarGasto()
  const { avisoDeGasto } = await carregarAviso()
  // O texto inteiro de cada modo, como o app digita.
  for (const g of GASTOS) assert.equal(avisoDeGasto('C-xxxxxx', g), modelo.replace('<Rótulo>', ROTULO_DO_GASTO[g]).replace('<valor>', g), `aviso no ${ROTULO_DO_GASTO[g]}`)
})

test('o aviso em lote citado pela skill é o que o app digita', { skip: semApp || (!existsSync(ARQUIVO_DO_LOTE) && 'o aviso em lote (P-5) ainda não está nesta branch') }, async () => {
  const { avisoEmLote } = await carregarLote()
  const skill = readFileSync(SKILL, 'utf8')
  // O início do app aparece na skill (na descrição, que dispara a skill, e no texto).
  const INICIO = 'Avisos da task'
  const variantes = [
    { parados: ['W1', 'W2'], interrompidos: ['W3'], decisoes: ['D-001'] },
    { parados: ['W1'], interrompidos: [], decisoes: ['D-001'] },
    { parados: [], interrompidos: ['W3'], decisoes: ['D-001', 'D-002'] },
    { parados: [], interrompidos: [], decisoes: ['D-001', 'D-002'] }
  ]
  for (const itens of variantes) assert.ok(avisoEmLote('T', itens).startsWith(`${INICIO} T: `), `o lote do app não começa por "${INICIO}": ${avisoEmLote('T', itens)}`)
  assert.ok(skill.split('\n')[2].includes(`"${INICIO} ..."`), `a descrição da skill não cita "${INICIO} ..."`)
  // O exemplo do parágrafo de Paralelismo, com singular e plural, é o começo do texto do app.
  const exemplo = 'Avisos da task T: workers W1, W2 pararam; worker W3 foi interrompido pelo reinício do app; decisão D-001 respondida. '
  assert.ok(skill.includes(`"${exemplo}..."`), 'SKILL.md não cita o exemplo do aviso em lote')
  assert.ok(avisoEmLote('T', variantes[0]).startsWith(exemplo), `o exemplo da skill não é o que o app digita: ${avisoEmLote('T', variantes[0])}`)
  // "um só traz o id; vários, <W> ou <D>; só decisões: "As respostas estão em ...""
  assert.ok(skill.includes('um só traz o id; vários, <W> ou <D>; só decisões: "As respostas estão em ..."'), 'SKILL.md não descreve as variantes do aviso em lote')
  const umDeCada = avisoEmLote('T', variantes[1])
  assert.ok(umDeCada.includes('leia o worker com "orq.mjs worker ler --id W1"') && umDeCada.includes('a resposta está em .claude/orq/tasks/T/decisoes/D-001.json'), `com um só, o app não traz o id: ${umDeCada}`)
  const varios = avisoEmLote('T', { parados: ['W1', 'W2'], interrompidos: [], decisoes: ['D-001', 'D-002'] })
  assert.ok(varios.includes('--id <W>"') && varios.includes('decisoes/<D>.json'), `com vários, o app não usa <W> e <D>: ${varios}`)
  assert.ok(avisoEmLote('T', variantes[3]).includes('respondidas. As respostas estão em '), `só com decisões, o app não começa o passo por "As respostas estão em": ${avisoEmLote('T', variantes[3])}`)
})

/** Os ids das quatro constantes de gasto.ts (`const opus: ModeloDoClaude = '...'`), que são os modelos em uso. */
function idsAtuais() {
  const ids = [...readFileSync(ARQUIVO_DO_GASTO, 'utf8').matchAll(/^const \w+: ModeloDoClaude = '([^']+)'/gm)].map((m) => m[1])
  assert.equal(ids.length, 4, `gasto.ts devia ter as constantes de opus, sonnet, haiku e fable, e o teste achou: ${ids.join(', ') || 'nenhuma'}`)
  return new Set(ids)
}

function arquivosDe(caminho) {
  if (statSync(caminho).isFile()) return [caminho]
  return readdirSync(caminho, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.endsWith('.test.mjs'))
    .map((e) => join(e.parentPath, e.name))
}

test('a skill e o kit SDD só citam os modelos do Claude de gasto.ts', { skip: semApp }, () => {
  const atuais = idsAtuais()
  const antigos = []
  for (const arquivo of ONDE_PROCURAR_IDS.flatMap((c) => arquivosDe(join(raiz, c)))) {
    readFileSync(arquivo, 'utf8').split('\n').forEach((linha, i) => {
      for (const [id] of linha.matchAll(/claude-[a-z]+-\d+(?:[.-]\d+)*/g)) {
        if (!atuais.has(id)) antigos.push(`${relative(raiz, arquivo).replaceAll('\\', '/')}:${i + 1}: ${id}`)
      }
    })
  }
  assert.deepEqual(antigos, [], `id de modelo que não está em gasto.ts:\n${antigos.join('\n')}`)
})
