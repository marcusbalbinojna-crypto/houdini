import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarLeitorDoChat, entradaDaLinha, entradasDaTranscricao, textoDoUsuario } from './transcricaoDoApp'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function arquivo(conteudo = ''): string {
  const pasta = mkdtempSync(join(tmpdir(), 'orq-chat-'))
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
const resultado = { type: 'tool_result', tool_use_id: 't', content: 'saída' }
const linhas = (...l: string[]) => `${l.join('\n')}\n`

describe('entradas da transcrição da sessão do app', () => {
  it('mantém a ordem do arquivo e separa o Marcus do agente', () => {
    const entradas = entradasDaTranscricao(
      linhas(
        JSON.stringify({ type: 'summary', summary: 'x' }),
        usuario('Lê o README'),
        agente([texto('Vou ler.')]),
        agente([ferramenta('Read')]),
        usuario([resultado]),
        agente([texto('Pronto: o README fala do app.')]),
        usuario('Obrigado')
      )
    )
    expect(entradas).toEqual([
      { papel: 'user', texto: 'Lê o README', ferramentas: [] },
      { papel: 'assistant', texto: 'Vou ler.', ferramentas: ['Read'] },
      { papel: 'assistant', texto: 'Pronto: o README fala do app.', ferramentas: [] },
      { papel: 'user', texto: 'Obrigado', ferramentas: [] }
    ])
  })

  it('junta as ferramentas seguidas numa entrada só, sem contar o resultado delas como mensagem do Marcus', () => {
    const entradas = entradasDaTranscricao(
      linhas(
        usuario('roda os testes'),
        agente([ferramenta('Bash')]),
        usuario([resultado]),
        agente([ferramenta('Bash')]),
        usuario([resultado]),
        agente([ferramenta('Bash'), ferramenta('Read')]),
        usuario([resultado]),
        agente([texto('Passaram.')])
      )
    )
    expect(entradas).toEqual([
      { papel: 'user', texto: 'roda os testes', ferramentas: [] },
      { papel: 'assistant', texto: '', ferramentas: ['Bash', 'Bash', 'Bash', 'Read'] },
      { papel: 'assistant', texto: 'Passaram.', ferramentas: [] }
    ])
  })

  it('deixa de fora subagente, mensagem injetada, resumo da compactação, pensamento e saída de comando local', () => {
    expect(entradaDaLinha(agente([texto('do subagente')], { isSidechain: true }))).toBeNull()
    expect(entradaDaLinha(usuario('Caveat: injetada', { isMeta: true }))).toBeNull()
    expect(entradaDaLinha(usuario('This session is being continued…', { isCompactSummary: true }))).toBeNull()
    expect(entradaDaLinha(agente([{ type: 'thinking', thinking: 'hmm' }]))).toBeNull()
    expect(entradaDaLinha(usuario('<local-command-stdout>ok</local-command-stdout>'))).toBeNull()
    expect(entradaDaLinha('{"type":"user","message":')).toBeNull()
    expect(entradaDaLinha('')).toBeNull()
  })

  it('mostra o comando que o Marcus digitou, não as marcas do Claude Code', () => {
    expect(textoDoUsuario('<command-message>clear</command-message>\n<command-name>/clear</command-name>\n<command-args></command-args>')).toBe('/clear')
    expect(textoDoUsuario('<command-name>/model</command-name><command-args>opus</command-args>')).toBe('/model opus')
    expect(textoDoUsuario('<bash-input>git status</bash-input>')).toBe('! git status')
    expect(textoDoUsuario('oi<system-reminder>lembrete</system-reminder>')).toBe('oi')
    expect(entradaDaLinha(usuario([texto('olha isto'), { type: 'image', source: {} }]))).toEqual({ papel: 'user', texto: 'olha isto\n[imagem]', ferramentas: [] })
  })
})

describe('leitor incremental do chat', () => {
  it('lê só o que entrou desde a última leitura, e a linha pela metade espera terminar', () => {
    const caminho = arquivo(linhas(usuario('primeira')))
    const leitor = criarLeitorDoChat()
    expect(leitor.ler(caminho)).toEqual({ entradas: [{ papel: 'user', texto: 'primeira', ferramentas: [] }], mudou: true })
    expect(leitor.ler(caminho).mudou).toBe(false)

    const resposta = agente([texto('resposta com acentuação: ção')])
    const meio = Buffer.from(resposta).length - 3
    // Corta no meio de um caractere de dois bytes: nada aparece até a linha fechar.
    appendFileSync(caminho, Buffer.from(resposta).subarray(0, meio))
    expect(leitor.ler(caminho)).toMatchObject({ mudou: false, entradas: [{ texto: 'primeira' }] })
    appendFileSync(caminho, Buffer.concat([Buffer.from(resposta).subarray(meio), Buffer.from('\n')]))
    const depois = leitor.ler(caminho)
    expect(depois.mudou).toBe(true)
    expect(depois.entradas.map((e) => e.texto)).toEqual(['primeira', 'resposta com acentuação: ção'])
  })

  it('a ferramenta nova junta na entrada anterior sem mudar a que já foi entregue', () => {
    const caminho = arquivo(linhas(agente([texto('Vou ver.')])))
    const leitor = criarLeitorDoChat()
    const antes = leitor.ler(caminho).entradas
    appendFileSync(caminho, linhas(agente([ferramenta('Grep')])))
    const depois = leitor.ler(caminho)
    expect(depois.mudou).toBe(true)
    expect(depois.entradas).toEqual([{ papel: 'assistant', texto: 'Vou ver.', ferramentas: ['Grep'] }])
    expect(antes).toEqual([{ papel: 'assistant', texto: 'Vou ver.', ferramentas: [] }])
  })

  it('na primeira leitura de um arquivo grande, só a cauda, sem a linha cortada do começo', () => {
    const velhas = Array.from({ length: 50 }, (_, i) => usuario(`velha ${i}`))
    const caminho = arquivo(linhas(...velhas, usuario('recente')))
    const leitor = criarLeitorDoChat({ caudaBytes: 120 })
    const { entradas } = leitor.ler(caminho)
    expect(entradas.at(-1)?.texto).toBe('recente')
    expect(entradas.length).toBeLessThan(5)
    for (const e of entradas) expect(e.texto).toMatch(/^(velha \d+|recente)$/)
  })

  it('guarda só as últimas entradas do limite', () => {
    const caminho = arquivo(linhas(...Array.from({ length: 10 }, (_, i) => usuario(`m${i}`))))
    const leitor = criarLeitorDoChat({ limite: 3 })
    expect(leitor.ler(caminho).entradas.map((e) => e.texto)).toEqual(['m7', 'm8', 'm9'])
    appendFileSync(caminho, linhas(usuario('m10')))
    expect(leitor.ler(caminho).entradas.map((e) => e.texto)).toEqual(['m8', 'm9', 'm10'])
  })

  it('arquivo reescrito menor recomeça; arquivo que ainda não existe é conversa vazia, sem erro', () => {
    const caminho = arquivo(linhas(usuario('um'), usuario('dois')))
    const leitor = criarLeitorDoChat()
    expect(leitor.ler(caminho).entradas).toHaveLength(2)
    writeFileSync(caminho, linhas(usuario('novo')))
    expect(leitor.ler(caminho)).toEqual({ entradas: [{ papel: 'user', texto: 'novo', ferramentas: [] }], mudou: true })
    expect(leitor.ler(join(tmpdir(), 'nao-existe-orq-chat', 'x.jsonl'))).toEqual({ entradas: [], mudou: false })
  })
})
