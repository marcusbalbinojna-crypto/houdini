// Linhas automáticas da transcrição viram evento no chat; o que o Marcus escreve continua dele.
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Projeto } from '@shared/protocolo'
import { textoParaOTerminal } from '@shared/regras'
import { avisoDeWorkerInterrompido, avisoDeWorkerNaoRetomado } from '../canal/workers'
import { pedidoDeAbertura } from '../orca/envio'
import { avisoDeDecisao, avisoDeEstrategia, avisoDeFila, avisoEmLote } from '../registro/decisoes'
import { avisoDeGasto } from '../registro/gasto'
import { chaveDoTexto, criarMemoriaDeDigitados, eventoDaNotificacao, eventoDoTexto } from './eventosDoChat'
import { criarLeitorDoChat, entradaDaLinha, entradasDaTranscricao } from './transcricaoDoApp'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const usuario = (content: unknown) => JSON.stringify({ type: 'user', message: { role: 'user', content } })
const agente = (t: string) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: t }] } })
const linhas = (...l: string[]) => `${l.join('\n')}\n`

// Como o Claude Code grava (copiado de transcrições reais, com os caminhos encurtados).
const notificacao = (status: string, summary: string, extra = '') =>
  `<task-notification>\n<task-id>bn63i2row</task-id>\n<tool-use-id>toolu_01QM7eX9</tool-use-id>\n<output-file>C:\\Temp\\tasks\\bn63i2row.output</output-file>\n<status>${status}</status>\n<summary>${summary}</summary>${extra}\n</task-notification>`
const PARADO = 'Worker T-439ce96f da task revisao-da-aba-fluxo parou. Rode "orq.mjs worker ler --id T-439ce96f" e continue.'

describe('avisos que o app digita no orquestrador (padrões de reserva)', () => {
  it.each([
    [PARADO, 'Worker T-439ce96f parou (revisao-da-aba-fluxo)'],
    [avisoDeWorkerInterrompido('T-1a2b3c4d', 'importar'), 'Worker T-1a2b3c4d interrompido pelo reinício do app (importar)'],
    [avisoDeWorkerNaoRetomado('T-1a2b3c4d', 'importar', 'pasta removida'), 'Worker T-1a2b3c4d não foi retomado (importar)'],
    [avisoDeDecisao('revisao-da-aba-fluxo', 'D-002'), 'Decisão D-002 respondida (revisao-da-aba-fluxo)'],
    [avisoEmLote('importar', { parados: ['T-1', 'T-2'], interrompidos: [], decisoes: ['D-003'] }), 'Avisos (importar): workers T-1, T-2 pararam; decisão D-003 respondida'],
    [avisoEmLote('importar', { parados: [], interrompidos: [], decisoes: ['D-001', 'D-002'] }), 'Avisos (importar): decisões D-001, D-002 respondidas'],
    [avisoDeEstrategia('importar', 'direto'), 'Estratégia trocada para direto (importar)'],
    [avisoDeEstrategia('importar', 'autor-revisor'), 'Estratégia trocada para autor-revisor (importar)'],
    [avisoDeGasto('C-f63361', 'economico'), 'Modo de gasto trocado para Econômico (C-f63361)'],
    [avisoDeFila('C-f63361'), 'Seguir a fila da conversa C-f63361']
  ])('%s', (texto, resumo) => {
    expect(eventoDoTexto(texto)).toEqual({ tipo: 'aviso', resumo })
  })
})

describe('pedidos de abertura', () => {
  const projeto: Projeto = { id: 'r1', nome: 'p', caminho: 'C:\\Projetos\\p' }

  it('a conversa aberta pelo app, com e sem branch e modo de gasto', () => {
    expect(eventoDoTexto(pedidoDeAbertura('C-abc123', projeto))).toEqual({ tipo: 'abertura', resumo: 'Conversa aberta pelo app · C-abc123' })
    const naBranch = { branch: 'orq/conversa/C-abc123', worktree: 'C:\\Projetos\\p\\.claude\\worktrees\\c', branchBase: 'main' }
    expect(eventoDoTexto(pedidoDeAbertura('C-abc123', projeto, naBranch, 'maximo'))?.resumo).toBe('Conversa aberta pelo app · C-abc123')
  })

  it('o worker aberto pelo orquestrador, com o papel', () => {
    const texto = 'Você é um worker da task mensagens-automaticas-no-chat (autor). Leia o brief em C:/p/.claude/orq/tasks/x/brief-autor.md e execute.'
    expect(eventoDoTexto(texto)).toEqual({ tipo: 'abertura', resumo: 'Worker aberto pelo orquestrador · mensagens-automaticas-no-chat (autor)' })
  })

  it('papel com parênteses dentro (como nas aberturas reais de avaliador)', () => {
    const texto = 'Você é um worker da task sacramento-e0 (Avaliador das fichas (somente leitura)). Leia o brief em C:/p/brief-avaliador.md e execute.'
    expect(eventoDoTexto(texto)).toEqual({ tipo: 'abertura', resumo: 'Worker aberto pelo orquestrador · sacramento-e0 (Avaliador das fichas (somente leitura))' })
  })
})

describe('o que o Claude Code injeta como mensagem do usuário', () => {
  it('comando em segundo plano: status e código de saída tirados do summary, sem XML no resumo', () => {
    const ok = notificacao('completed', 'Background command "cd app &amp;&amp; npm run release -- patch --sim; echo "saida=$?"" completed (exit code 0)')
    const evento = eventoDaNotificacao(ok)
    expect(evento.tipo).toBe('segundo-plano')
    expect(evento.resumo).toMatch(/^Comando em segundo plano concluído · código 0 · cd app && npm run release/)
    expect(evento.resumo).not.toMatch(/[<>]|&amp;/)
    expect(eventoDaNotificacao(notificacao('completed', 'Background command "Buscar o padrão" completed (exit code 1: No matches found)')).resumo).toBe(
      'Comando em segundo plano concluído · código 1 · Buscar o padrão'
    )
    expect(eventoDaNotificacao(notificacao('failed', 'Background command "Rodar os testes" failed with exit code 1')).resumo).toBe(
      'Comando em segundo plano falhou · código 1 · Rodar os testes'
    )
    expect(eventoDaNotificacao(notificacao('killed', 'Background command "Subir o app" was stopped because the system is running low on memory')).resumo).toBe(
      'Comando em segundo plano interrompido · Subir o app'
    )
    expect(eventoDaNotificacao(notificacao('stopped', "Background shell command didn't finish before the previous session ended")).resumo).toBe('Comando em segundo plano interrompido')
  })

  it('subagente, monitor, MCP e formato desconhecido', () => {
    expect(eventoDaNotificacao(notificacao('completed', 'Agent "Explorar o Fluxo" finished', '\n<result>pronto</result>'))).toEqual({ tipo: 'subagente', resumo: 'Subagente concluído · Explorar o Fluxo' })
    expect(eventoDaNotificacao(notificacao('failed', 'Agent "Revisar" failed: Agent terminated early due to an API error')).resumo).toBe('Subagente falhou · Revisar')
    expect(eventoDaNotificacao('<task-notification>\n<task-id>m1</task-id>\n<summary>Monitor event: "build terminou"</summary>\n<event>x</event>\n</task-notification>')).toEqual({
      tipo: 'monitor',
      resumo: 'Evento do monitor · build terminou'
    })
    expect(eventoDaNotificacao(notificacao('failed', 'MCP task k0djdy6ed (chrome-devtools/evaluate_script) failed.')).resumo).toBe('Tarefa de MCP falhou · chrome-devtools/evaluate_script')
    expect(eventoDaNotificacao(notificacao('completed', 'Algo novo do Claude Code'))).toEqual({ tipo: 'notificacao', resumo: 'Notificação do Claude Code · concluído' })
  })

  it('interrupção do turno e mensagem de orquestração do Orca', () => {
    expect(eventoDoTexto('[Request interrupted by user]')).toEqual({ tipo: 'interrupcao', resumo: 'Turno interrompido' })
    expect(eventoDoTexto('[Request interrupted by user for tool use]')).toEqual({ tipo: 'interrupcao', resumo: 'Turno interrompido durante uma ferramenta' })
    expect(eventoDoTexto('You have 1 orchestration message. Run `orca orchestration check --run run_daef --terminal term_5730`.')?.tipo).toBe('notificacao')
  })

  it('texto comum do Marcus não é evento', () => {
    for (const t of ['siga', 'como estão os workers?', 'O worker T-1 parou? Me diga.', 'Use a skill orq para isso']) expect(eventoDoTexto(t)).toBeNull()
  })
})

describe('memória do que o app digitou', () => {
  it('a origem manda: aviso sem padrão vira evento da origem; o do Marcus nunca vira evento', () => {
    expect(eventoDoTexto('O app reiniciou no meio do seu trabalho. Confira as prévias.', 'orquestrador')).toEqual({ tipo: 'orquestrador', resumo: 'Mensagem do orquestrador' })
    expect(eventoDoTexto('linha nova de aviso', 'aviso')).toEqual({ tipo: 'aviso', resumo: 'Aviso do app ao orquestrador' })
    expect(eventoDoTexto(avisoDeDecisao('x', 'D-001'), 'aviso')?.resumo).toBe('Decisão D-001 respondida (x)')
    expect(eventoDoTexto(PARADO, 'marcus')).toBeNull()
    expect(eventoDoTexto(notificacao('completed', 'Background command "x" completed (exit code 0)'), 'marcus')).toBeNull()
  })

  it('a chave ignora colagem e espaços; a última vez vale; tem teto por sessão e de sessões', () => {
    expect(chaveDoTexto(textoParaOTerminal('linha 1\nlinha 2'))).toBe(chaveDoTexto('linha 1\nlinha 2'))
    expect(chaveDoTexto('a  b\n c ')).toBe(chaveDoTexto('a b c'))
    const memoria = criarMemoriaDeDigitados({ porSessao: 2, sessoes: 2 })
    memoria.lembrar('s1', PARADO, 'aviso')
    expect(memoria.origem('s1', PARADO)).toBe('aviso')
    expect(memoria.origem('s2', PARADO)).toBeNull()
    memoria.lembrar('s1', PARADO, 'marcus')
    expect(memoria.origem('s1', PARADO)).toBe('marcus')
    memoria.lembrar('s1', 'b', 'aviso')
    memoria.lembrar('s1', 'c', 'aviso')
    expect(memoria.origem('s1', PARADO)).toBeNull()
    memoria.lembrar('s2', 'x', 'aviso')
    memoria.lembrar('s3', 'x', 'aviso')
    expect(memoria.origem('s1', 'c')).toBeNull()
    expect(memoria.origem('s3', 'x')).toBe('aviso')
  })
})

describe('na transcrição', () => {
  it('a mensagem do Marcus pelo chat que parece aviso continua balão dele; o aviso digitado pelo app vira evento', () => {
    const memoria = criarMemoriaDeDigitados()
    const doMarcus = avisoDeDecisao('importar', 'D-009')
    memoria.lembrar('s1', textoParaOTerminal(doMarcus), 'marcus')
    memoria.lembrar('s1', PARADO, 'aviso')
    const origemDe = (t: string) => memoria.origem('s1', t)
    const entradas = entradasDaTranscricao(linhas(usuario(PARADO), agente('Vou ler o worker.'), usuario(doMarcus), usuario('siga')), origemDe)
    expect(entradas.map((e) => [e.papel, e.evento?.tipo ?? null])).toEqual([
      ['user', 'aviso'],
      ['assistant', null],
      ['user', null],
      ['user', null]
    ])
    expect(entradas[0].texto).toBe(PARADO)
  })

  it('a notificação em segundo plano sai com o texto original inteiro para o expandido', () => {
    const xml = notificacao('completed', 'Background command "Rodar check" completed (exit code 0)')
    const entrada = entradaDaLinha(usuario(xml))
    expect(entrada?.evento).toEqual({ tipo: 'segundo-plano', resumo: 'Comando em segundo plano concluído · código 0 · Rodar check' })
    expect(entrada?.texto).toBe(xml)
  })

  it('o leitor incremental classifica as linhas novas com a memória da sessão', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'orq-evento-'))
    pastas.push(pasta)
    const caminho = join(pasta, 's.jsonl')
    writeFileSync(caminho, linhas(usuario(pedidoDeAbertura('C-1', { id: 'r1', nome: 'p', caminho: 'C:\\p' }))))
    const memoria = criarMemoriaDeDigitados()
    const leitor = criarLeitorDoChat()
    expect(leitor.ler(caminho, (t) => memoria.origem('s', t)).entradas[0].evento?.tipo).toBe('abertura')
    memoria.lembrar('s', 'Confira o worker e continue.', 'orquestrador')
    appendFileSync(caminho, linhas(usuario('Confira o worker e continue.')))
    const { entradas } = leitor.ler(caminho, (t) => memoria.origem('s', t))
    expect(entradas[1].evento).toEqual({ tipo: 'orquestrador', resumo: 'Mensagem do orquestrador' })
  })
})
