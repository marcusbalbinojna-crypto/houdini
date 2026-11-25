// A tabela "Perfis" de references/contrato-worker.md tem de ser a mesma de PERFIS em app/src/shared/gasto.ts
// (DESIGN_MODOS_DE_GASTO, Decisão 73, e SLICE_MODOS_DE_GASTO_3). Também confere a frase de abertura e o aviso de troca
// que o texto da skill cita. Fora do repositório (a cópia instalada em ~/.claude/skills/orq), o app não existe e o
// teste é pulado.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = join(aqui, '..', '..', '..', '..')
const ARQUIVO_DO_GASTO = join(raiz, 'app', 'src', 'shared', 'gasto.ts')
const ARQUIVO_DO_AVISO = join(raiz, 'app', 'src', 'main', 'registro', 'gasto.ts')
const CONTRATO = join(aqui, '..', 'references', 'contrato-worker.md')
const SKILL = join(aqui, '..', 'SKILL.md')

const semApp = !existsSync(ARQUIVO_DO_GASTO) && 'sem o app ao lado (cópia instalada da skill)'

/**
 * Do aviso de troca (app/src/main/registro/gasto.ts), só a função que monta o texto interessa. Os dois módulos de
 * infraestrutura que ele importa puxam o resto do app (que o Node não carrega só tirando os tipos): ficam no lugar
 * deles o mínimo que `gasto.ts` usa na carga.
 */
const SUBSTITUTOS_DO_AVISO = {
  '../orca/envio': 'export class Recusa extends Error {}',
  './decisoes': 'export const INTERVALO_DE_REAVISO_MS = 15000'
}

/** O app importa './modelos' sem extensão e '@shared/...'; o Node só acha o .ts com a extensão e o caminho. */
let ganchoRegistrado = false
function registrarGancho() {
  if (!ganchoRegistrado) {
    registerHooks({
      resolve(especificador, contexto, proximo) {
        if (contexto.parentURL === pathToFileURL(ARQUIVO_DO_AVISO).href && especificador in SUBSTITUTOS_DO_AVISO) {
          return { url: `data:text/javascript,${encodeURIComponent(SUBSTITUTOS_DO_AVISO[especificador])}`, shortCircuit: true }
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

async function carregarAviso() {
  registrarGancho()
  return import(pathToFileURL(ARQUIVO_DO_AVISO).href)
}

/** As linhas da tabela logo abaixo de "### Perfis", como listas de células sem as bordas. */
function tabelaDePerfis(texto) {
  const inicio = texto.indexOf('### Perfis')
  assert.ok(inicio >= 0, 'contrato-worker.md sem a seção "### Perfis"')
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
  const { cabecalho, corpo } = tabelaDePerfis(readFileSync(CONTRATO, 'utf8'))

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
