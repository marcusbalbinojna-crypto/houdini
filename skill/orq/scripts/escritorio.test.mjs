// U5 do modo escritório (DESIGN_HOUDINI_NO_ESCRITORIO, Decisão 146 e Padrão 9; DEFINE M18, M19, AT-U5-1): a regra da
// recusa da trava está com o mesmo parágrafo em "Limites" do SKILL.md e na seção "Trava do PC" do contrato do worker;
// quem responde permissão e decisão é "a pessoa"; as regras do orquestrador no OpenCode moram em
// references/orquestrador-no-opencode.md, e a seção "No OpenCode" do SKILL.md manda lê-las. O texto só fala de "PC preparado",
// então no PC sem a trava (modo escritório desligado, o padrão) nada muda para o agente (AT-ESC-01). O README fica no
// repositório, não na cópia instalada da skill: o teste dele é pulado lá.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const SKILL = join(aqui, '..', 'SKILL.md')
const CONTRATO = join(aqui, '..', 'references', 'contrato-worker.md')
const NO_OPENCODE = join(aqui, '..', 'references', 'orquestrador-no-opencode.md')
/** Os blocos que saíram do SKILL.md: cada um só vale em parte das conversas, e o SKILL.md diz quando ler. */
const SAIRAM_DO_SKILL = [
  NO_OPENCODE,
  ...['tarefa-programada.md', 'modo-opencode-na-conversa.md', 'computer-use-na-conversa.md'].map((n) => join(aqui, '..', 'references', n))
]
const README = join(aqui, '..', '..', '..', 'README.md')

const FRASE = 'nunca tente de novo por script, por shell nem por outro comando'
const PARAGRAFO =
  '- **Recusa da trava e pedido de "sim".** Num PC preparado, o Claude Code recusa gravar fora da pasta de trabalho e pede "sim" para apagar, mudar permissão de pasta e mandar algo para a rede. Quando um Write ou Edit for recusado pela trava, ou um comando pedir "sim", pare e avise; nunca tente de novo por script, por shell nem por outro comando. Quem responde o "sim" é a pessoa.'

const ler = (arquivo) => readFileSync(arquivo, 'utf8').replace(/\r\n/g, '\n')

/** O texto de `## <titulo>` até o próximo `## ` (ou o fim); `null` sem a seção. */
function secao(texto, titulo) {
  const linhas = texto.split('\n')
  const inicio = linhas.indexOf(`## ${titulo}`)
  if (inicio < 0) return null
  const fim = linhas.findIndex((l, i) => i > inicio && l.startsWith('## '))
  return linhas.slice(inicio + 1, fim < 0 ? undefined : fim).join('\n')
}

test('M18: o mesmo parágrafo da trava em "Limites" do SKILL.md e em "Trava do PC" do contrato', () => {
  const limites = secao(ler(SKILL), 'Limites')
  const trava = secao(ler(CONTRATO), 'Trava do PC')
  assert.ok(limites, 'SKILL.md sem "## Limites"')
  assert.ok(trava, 'contrato-worker.md sem "## Trava do PC"')
  for (const [nome, texto] of [['Limites', limites], ['Trava do PC', trava]]) {
    assert.ok(texto.includes(FRASE), `"${nome}" sem a frase "${FRASE}"`)
    assert.ok(texto.split('\n').includes(PARAGRAFO), `"${nome}" sem o parágrafo inteiro do Padrão 9`)
  }
})

test('M18: em "Limites", a regra da trava vem logo depois da de permissão de worker', () => {
  const itens = secao(ler(SKILL), 'Limites').split('\n').filter((l) => l.startsWith('- '))
  assert.match(itens[0], /^- \*\*Nunca aprove um pedido de permissão de worker\*\*/)
  assert.equal(itens[1], PARAGRAFO)
})

test('AT-ESC-01: a regra só fala do PC preparado, e a frase aparece uma vez em cada arquivo', () => {
  // Fora de um PC preparado nada é recusado pela trava: o texto não pede nada a mais ao agente.
  assert.ok(PARAGRAFO.includes('Num PC preparado,'))
  for (const arquivo of [SKILL, CONTRATO]) {
    const texto = ler(arquivo)
    assert.equal(texto.split(FRASE).length - 1, 1, `${arquivo}: a frase deve aparecer uma vez`)
  }
})

test('M19: quem responde permissão e decisão é "a pessoa"', () => {
  const limites = secao(ler(SKILL), 'Limites')
  assert.ok(limites.includes('Permissão é da pessoa que usa o app neste PC.'))
  assert.ok(!limites.includes('Permissão é do Marcus'))
  assert.ok(limites.includes('O script recusa `task confirmar` enquanto a pessoa não respondeu'))
  assert.ok(!limites.includes('enquanto o Marcus não respondeu'))

  const contrato = ler(CONTRATO)
  assert.ok(contrato.includes('suba a dúvida à pessoa que usa o app antes de iniciar o worker'))
  assert.ok(contrato.includes('cada comando de shell espera a pessoa aprovar na tela'))
  assert.ok(contrato.includes('quem aprova é a pessoa que usa o app'))
  for (const antiga of ['suba a dúvida ao Marcus', 'espera o Marcus aprovar', 'quem aprova é o Marcus']) {
    assert.ok(!contrato.includes(antiga), `o contrato ainda diz "${antiga}"`)
  }
})

test('M19: a seção "No OpenCode" manda ler o arquivo, e ele continua com a linha das pastas ("fora delas é negado")', () => {
  // O app escreve na abertura "siga também a seção No OpenCode da skill": o título fica no SKILL.md.
  const chamada = secao(ler(SKILL), 'No OpenCode')
  assert.ok(chamada, 'SKILL.md sem "## No OpenCode"')
  assert.ok(chamada.includes('`Você roda no OpenCode`'), 'a seção não diz quando ler')
  assert.ok(chamada.includes('leia `references/orquestrador-no-opencode.md`'), 'a seção não aponta para o arquivo')
  assert.ok(!chamada.includes(FRASE))

  const opencode = ler(NO_OPENCODE)
  assert.ok(opencode.includes('fora delas é negado'))
  assert.ok(opencode.includes('Qualquer outro comando espera o Marcus aprovar na tela'))
  assert.ok(!opencode.includes(FRASE))
})

test('nenhum caminho de rede (UNC) no texto da skill', () => {
  for (const arquivo of [SKILL, CONTRATO, ...SAIRAM_DO_SKILL]) assert.doesNotMatch(ler(arquivo), /\\\\[A-Za-z]/, arquivo)
})

const semReadme = !existsSync(README) && 'sem o README ao lado (cópia instalada da skill)'

test('README: "Modo escritório" diz que vem desligado, mostra o caminho e o limite (M10)', { skip: semReadme }, () => {
  const s = secao(ler(README), 'Modo escritório')
  assert.ok(s, 'README sem "## Modo escritório"')
  assert.ok(s.includes('**Vem desligado.**'))
  assert.ok(s.includes('**Modo escritório**'))
  assert.ok(s.includes('**Preparar este PC**'))
  assert.ok(s.includes('C:\\Program Files\\ClaudeCode\\managed-settings.d\\houdini.json'))
  assert.ok(s.includes('**O limite.**'))
  for (const palavra of ['shell', 'script', 'Explorer', 'administrador']) assert.ok(s.includes(palavra), `limite sem "${palavra}"`)
  // Decisão 134: nada que identifique o escritório (servidor, compartilhamento, letra ou pasta da unidade).
  assert.doesNotMatch(s, /\\\\[A-Za-z]/)
  assert.doesNotMatch(s, /\b[D-Z]:\\/)
})
