import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarLeitorDoAgora, ultimoTextoDoAgente } from './fazendoAgora'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function arquivo(conteudo = ''): string {
  const pasta = mkdtempSync(join(tmpdir(), 'orq-agora-'))
  pastas.push(pasta)
  const caminho = join(pasta, 'sessao.jsonl')
  writeFileSync(caminho, conteudo)
  return caminho
}

// Linhas no formato que o Claude Code grava na transcrição.
const usuario = (content: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ type: 'user', message: { role: 'user', content }, ...extra })
const agente = (content: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content }, ...extra })
const texto = (t: string) => ({ type: 'text', text: t })
const ferramenta = (name: string) => ({ type: 'tool_use', id: `t-${name}`, name, input: {} })
const linhas = (...l: string[]) => `${l.join('\n')}\n`

/** Relógio de mentira: o leitor só confere o arquivo de novo quando o intervalo passa. */
function relogio() {
  let t = 1_000
  return { agora: () => t, andar: (ms: number) => (t += ms) }
}

describe('ultimoTextoDoAgente', () => {
  it('o texto da última mensagem do agente com texto; ferramenta sem texto não conta', () => {
    const conteudo = linhas(usuario('Leia o brief'), agente([texto('Vou ler o brief.')]), agente([ferramenta('Read')]), usuario([{ type: 'tool_result', content: 'x' }]))
    expect(ultimoTextoDoAgente(conteudo)).toBe('Vou ler o brief.')
  })

  it('subagente, mensagem injetada e o que o usuário diz ficam de fora', () => {
    const conteudo = linhas(
      agente([texto('Mapeando o fluxo.')]),
      agente([texto('Sou um subagente.')], { isSidechain: true }),
      agente([texto('Meta.')], { isMeta: true }),
      usuario('O Marcus fala "assistant" aqui')
    )
    expect(ultimoTextoDoAgente(conteudo)).toBe('Mapeando o fluxo.')
    expect(ultimoTextoDoAgente(linhas(usuario('oi')))).toBeNull()
  })
})

describe('criarLeitorDoAgora', () => {
  it('lê a primeira frase da última mensagem, sem markdown', () => {
    const caminho = arquivo(linhas(agente([texto('Antes.')]), agente([texto('Editando o **fluxo.ts**. Depois o painel.')])))
    expect(criarLeitorDoAgora().ler(caminho)).toBe('Editando o fluxo.ts.')
  })

  it('arquivo que ainda não existe: nulo, sem erro', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'orq-agora-'))
    pastas.push(pasta)
    expect(criarLeitorDoAgora().ler(join(pasta, 'nao-existe.jsonl'))).toBeNull()
  })

  it('cache: dentro do intervalo não relê; depois, só os bytes novos trocam a frase', () => {
    const r = relogio()
    const caminho = arquivo(linhas(agente([texto('Lendo o brief.')])))
    const leitor = criarLeitorDoAgora({ agora: r.agora, intervaloMs: 2_000 })
    expect(leitor.ler(caminho)).toBe('Lendo o brief.')
    appendFileSync(caminho, linhas(agente([texto('Rodando os testes.')])))
    // Ainda dentro do intervalo: a frase guardada, sem olhar o arquivo.
    r.andar(1_000)
    expect(leitor.ler(caminho)).toBe('Lendo o brief.')
    r.andar(1_500)
    expect(leitor.ler(caminho)).toBe('Rodando os testes.')
    // Linhas novas só de ferramenta e de resultado: a frase continua a última com texto.
    appendFileSync(caminho, linhas(agente([ferramenta('Bash')]), usuario([{ type: 'tool_result', content: 'ok' }])))
    r.andar(2_000)
    expect(leitor.ler(caminho)).toBe('Rodando os testes.')
  })

  it('linha escrita pela metade só conta quando termina', () => {
    const r = relogio()
    const caminho = arquivo(linhas(agente([texto('Primeiro.')])))
    const leitor = criarLeitorDoAgora({ agora: r.agora, intervaloMs: 0 })
    expect(leitor.ler(caminho)).toBe('Primeiro.')
    const nova = agente([texto('Segundo passo.')])
    appendFileSync(caminho, nova.slice(0, 20))
    expect(leitor.ler(caminho)).toBe('Primeiro.')
    appendFileSync(caminho, `${nova.slice(20)}\n`)
    expect(leitor.ler(caminho)).toBe('Segundo passo.')
  })

  it('arquivo grande: lê só a cauda e acha a frase do fim; arquivo reescrito menor recomeça', () => {
    const enchimento = Array.from({ length: 200 }, (_, i) => agente([texto(`Mensagem antiga ${i} ${'x'.repeat(200)}.`)]))
    const caminho = arquivo(linhas(...enchimento, agente([texto('A última, no fim.')])))
    const leitor = criarLeitorDoAgora({ caudaBytes: 4 * 1024, intervaloMs: 0 })
    expect(leitor.ler(caminho)).toBe('A última, no fim.')
    writeFileSync(caminho, linhas(agente([texto('Recomeçou.')])))
    expect(leitor.ler(caminho)).toBe('Recomeçou.')
  })

  it('esquecer: a próxima leitura recomeça pela cauda', () => {
    const caminho = arquivo(linhas(agente([texto('Um.')])))
    const leitor = criarLeitorDoAgora({ intervaloMs: 60_000 })
    expect(leitor.ler(caminho)).toBe('Um.')
    writeFileSync(caminho, linhas(agente([texto('Um.')]), agente([texto('Dois.')])))
    leitor.esquecer(caminho)
    expect(leitor.ler(caminho)).toBe('Dois.')
  })
})
