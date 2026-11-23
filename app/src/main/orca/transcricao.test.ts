import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Conversa } from '@shared/protocolo'
import { MARCA_DE_CORTE, criarCompletador, pastaDasTranscricoes, prefixoCortado, textoInteiro, textosDaTranscricao } from './transcricao'

const LONGO = `Resumo do trabalho.\n\n${'Linha de explicação com acentuação. '.repeat(60)}\n\n## Um ponto para conferir\n\nO final que o Orca corta.`
const cortado = (texto: string, em = 1200): string => `${texto.slice(0, em)}\n${MARCA_DE_CORTE}`
const linha = (tipo: string, content: unknown): string => JSON.stringify({ type: tipo, message: { role: tipo, content } })

const conversaCom = (texto: string): Conversa => ({
  sessao: 'sessao-1',
  entradas: [
    { papel: 'user', texto: 'oi', ferramentas: [] },
    { papel: 'assistant', texto, ferramentas: [] }
  ],
  estado: null,
  lidaEm: 1,
  erro: null
})

const pastas: string[] = []
function casaCom(workspace: string, arquivos: Record<string, string>): string {
  const casa = mkdtempSync(join(tmpdir(), 'orq-transcricao-'))
  pastas.push(casa)
  const pasta = pastaDasTranscricoes(workspace, casa)
  mkdirSync(pasta, { recursive: true })
  for (const [nome, conteudo] of Object.entries(arquivos)) writeFileSync(join(pasta, nome), conteudo)
  return casa
}

afterEach(() => {
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true })
})

describe('transcrição do Claude Code', () => {
  it('a pasta das transcrições troca tudo que não é letra ou número por hífen', () => {
    expect(pastaDasTranscricoes('C:/Users/Fulano/Projetos/meu.app', 'C:/casa').replace(/\\/g, '/')).toBe(
      'C:/casa/.claude/projects/C--Users-Fulano-Projetos-meu-app'
    )
  })

  it('reconhece a mensagem cortada e ignora a inteira ou curta demais', () => {
    expect(prefixoCortado(cortado(LONGO))).toBe(LONGO.slice(0, 1200).trimEnd())
    expect(prefixoCortado(LONGO)).toBeNull()
    expect(prefixoCortado(`ok\n${MARCA_DE_CORTE}`)).toBeNull()
  })

  it('extrai os textos de mensagens em texto puro e em blocos, pulando ferramentas e linhas quebradas', () => {
    const conteudo = [
      linha('user', 'pedido do usuário'),
      '{"quebrada": "content"',
      linha('assistant', [{ type: 'tool_use', name: 'Bash' }, { type: 'text', text: 'resposta' }]),
      JSON.stringify({ type: 'summary', summary: 'sem mensagem' })
    ].join('\n')
    expect(textosDaTranscricao(conteudo)).toEqual(['pedido do usuário', 'resposta'])
  })

  it('escolhe o texto mais recente que começa pelo trecho cortado', () => {
    const prefixo = LONGO.slice(0, 1200).trimEnd()
    expect(textoInteiro(prefixo, [`${LONGO} primeira versão`, 'outra coisa', LONGO])).toBe(LONGO)
    expect(textoInteiro(prefixo, ['outra coisa', prefixo])).toBeNull()
  })

  it('completa a mensagem cortada com o texto da transcrição do workspace', () => {
    const casa = casaCom('C:/proj/app', { 'a.jsonl': [linha('user', 'oi'), linha('assistant', [{ type: 'text', text: LONGO }])].join('\n') })
    const completar = criarCompletador({ casa })
    const resultado = completar(conversaCom(cortado(LONGO)), 'C:/proj/app')
    expect(resultado.entradas[1].texto).toBe(LONGO)
    expect(resultado.entradas[0].texto).toBe('oi')
  })

  it('sem transcrição, ou sem o texto nela, a conversa volta igual', () => {
    const conversa = conversaCom(cortado(LONGO))
    expect(criarCompletador({ casa: casaCom('C:/proj/app', {}) })(conversa, 'C:/proj/app')).toBe(conversa)
    expect(criarCompletador({ casa: casaCom('C:/proj/app', { 'a.jsonl': linha('assistant', 'nada a ver') }) })(conversa, 'C:/proj/app')).toBe(conversa)
    expect(criarCompletador({ casa: join(tmpdir(), 'orq-pasta-que-nao-existe') })(conversa, 'C:/proj/app')).toBe(conversa)
  })

  it('não confunde com a transcrição de outro workspace', () => {
    const casa = casaCom('C:/proj/outro', { 'a.jsonl': linha('assistant', LONGO) })
    const conversa = conversaCom(cortado(LONGO))
    expect(criarCompletador({ casa })(conversa, 'C:/proj/app')).toBe(conversa)
  })
})
