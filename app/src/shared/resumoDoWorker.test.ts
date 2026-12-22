import { describe, expect, it } from 'vitest'
import type { WorkerDaTask } from './protocolo'
import { LIMITE_DO_TITULO_DO_WORKER, apresentarWorker, cortar, linhaDoModelo, papelLimpo, primeiraFrase, resumoNaLista, workerDaSessao } from './resumoDoWorker'

const worker = (mudanca: Partial<WorkerDaTask> = {}): WorkerDaTask => ({
  chave: 'T-00000001',
  agente: 'claude',
  resumo: 'Corrigir o envio pelo chat',
  iniciadoEm: '2026-11-28T10:00:00.000Z',
  workerApp: 'T-00000001',
  sessao: 'T-00000001',
  estado: 'working',
  entrega: null,
  modelo: { id: 'claude-opus-5-5', effort: 'high', motivo: 'bug sutil' },
  papel: 'Corrigir o envio pelo chat',
  ...mudanca
})

describe('título do worker', () => {
  it('com papel: o título é o papel; agente, modelo e effort vão para o detalhe', () => {
    const ap = apresentarWorker(worker())
    expect(ap.titulo).toBe('Corrigir o envio pelo chat')
    expect(ap.tituloInteiro).toBe('Corrigir o envio pelo chat')
    expect(ap.detalhe).toBe('claude · Opus 5.5 · high')
  })

  it('tira os prefixos redundantes e a etiqueta, e põe a primeira letra maiúscula', () => {
    expect(papelLimpo('autor: chat nas conversas do app')).toBe('Chat nas conversas do app')
    expect(papelLimpo('Worker - testes do registro')).toBe('Testes do registro')
    expect(papelLimpo('[orq:importar]   avaliar o logo')).toBe('Avaliar o logo')
    // O que diz o papel fica: "revisor" e "avaliador" não são redundantes.
    expect(papelLimpo('revisor somente leitura da aba Fluxo')).toBe('Revisor somente leitura da aba Fluxo')
    expect(papelLimpo('autoria do relatório')).toBe('Autoria do relatório')
  })

  it(`corta com reticências acima de ${LIMITE_DO_TITULO_DO_WORKER} caracteres e guarda o inteiro para a dica`, () => {
    const longo = 'Revisar a lista lateral de Conversas e o painel da task inteiro'
    const ap = apresentarWorker(worker({ papel: longo }))
    expect(ap.titulo.length).toBeLessThanOrEqual(LIMITE_DO_TITULO_DO_WORKER)
    expect(ap.titulo.endsWith('…')).toBe(true)
    expect(longo.startsWith(ap.titulo.slice(0, -1))).toBe(true)
    expect(ap.tituloInteiro).toBe(longo)
    // Exatamente no limite, não corta.
    const justo = `X${'x'.repeat(LIMITE_DO_TITULO_DO_WORKER - 1)}`
    expect(apresentarWorker(worker({ papel: justo })).titulo).toBe(justo)
  })

  it('cortar: no espaço quando dá, sem pontuação solta antes da reticência; palavra longa corta no meio', () => {
    expect(cortar('Avaliar o logo, paleta e fontes', 17)).toBe('Avaliar o logo…')
    expect(cortar('Avaliar o logo, a paleta e as fontes', 20)).toBe('Avaliar o logo, a…')
    expect(cortar('a'.repeat(30), 10)).toBe(`${'a'.repeat(9)}…`)
    expect(cortar('curto', 10)).toBe('curto')
  })

  it('sem papel (worker antigo do app, sem o campo gravado): agente e modelo como antes, sem detalhe', () => {
    const doApp = apresentarWorker(worker({ papel: undefined }))
    expect(doApp).toMatchObject({ titulo: 'claude · Opus 5.5 · high', tituloInteiro: 'claude · Opus 5.5 · high', detalhe: null })
    const semModelo = apresentarWorker(worker({ papel: null, modelo: null, agente: 'codex' }))
    expect(semModelo).toMatchObject({ titulo: 'codex', detalhe: null })
    expect(apresentarWorker(worker({ papel: '   ', modelo: null, agente: '' })).titulo).toBe('Worker')
  })

  it('modelo para a etiqueta da lista: sem o agente; nulo sem modelo conhecido, para o agente não aparecer duas vezes', () => {
    expect(apresentarWorker(worker()).modelo).toBe('Opus 5.5 · high')
    expect(apresentarWorker(worker({ modelo: null, agente: 'codex' })).modelo).toBeNull()
    expect(apresentarWorker(worker({ modelo: { id: 'claude-opus-5-6', effort: 'high', motivo: null } })).modelo).toBe('Opus 5.6 · high')
    expect(apresentarWorker(worker({ modelo: { id: 'claude-sonnet-5-6', effort: null, motivo: null } })).modelo).toBe('Sonnet 5.6')
  })

  it('linhaDoModelo: sem effort escolhido, só agente e modelo; modelo padrão dito assim', () => {
    expect(linhaDoModelo({ agente: 'claude', modelo: { id: 'claude-haiku-5-5', effort: null, motivo: null } })).toBe('claude · Haiku 5.5')
    expect(linhaDoModelo({ agente: 'claude', modelo: { id: null, effort: 'low', motivo: null } })).toBe('claude · modelo padrão · low')
  })
})

describe('resumo do worker', () => {
  it('a. com entrega: "STATUS: resumo da entrega", mesmo trabalhando e com frase de agora', () => {
    const ap = apresentarWorker(worker({ entrega: { status: 'DONE', resumo: 'chat corrigido', em: '' }, fazendoAgora: 'Rodando os testes.' }))
    expect(ap).toMatchObject({ resumo: 'DONE: chat corrigido', origemDoResumo: 'entrega' })
    // Entrega sem resumo: cai no resumo do worker-iniciado, como o Fluxo fazia.
    expect(apresentarWorker(worker({ entrega: { status: 'BLOCKED', resumo: '', em: '' } })).resumo).toBe('BLOCKED: Corrigir o envio pelo chat')
  })

  it('b. trabalhando e sem entrega: o que está fazendo agora', () => {
    expect(apresentarWorker(worker({ fazendoAgora: 'Lendo o envio do chat.' }))).toMatchObject({ resumo: 'Lendo o envio do chat.', origemDoResumo: 'agora' })
  })

  it('b. só vale trabalhando: parado, esperando ou fechado cai no resumo do worker-iniciado', () => {
    const resumo = 'veio da task antiga: Corrigir o envio pelo chat'
    for (const estado of ['done', 'waiting', 'blocked', 'fechada', 'desconhecido'] as const) {
      expect(apresentarWorker(worker({ estado, resumo, fazendoAgora: 'Lendo o envio do chat.' }))).toMatchObject({ resumo, origemDoResumo: 'papel' })
    }
    expect(apresentarWorker(worker({ resumo, fazendoAgora: '   ' })).origemDoResumo).toBe('papel')
  })

  it('resumo igual ao título não se repete: "Começando…" trabalhando, nada parado', () => {
    // Igual depois de limpo: o "autor:" do resumo não o torna diferente do título.
    const comecando = apresentarWorker(worker({ papel: 'autor: corrigir o chat', resumo: 'autor: corrigir o chat' }))
    expect(comecando).toMatchObject({ titulo: 'Corrigir o chat', resumo: 'Começando…', origemDoResumo: 'comecando' })
    expect(resumoNaLista(comecando)).toBeNull()
    for (const estado of ['done', 'waiting', 'blocked', 'fechada', 'desconhecido'] as const) {
      const parado = apresentarWorker(worker({ estado }))
      expect(parado).toMatchObject({ resumo: '', origemDoResumo: 'vazio' })
      expect(resumoNaLista(parado)).toBeNull()
    }
    // A frase de agora e a entrega continuam na frente.
    expect(apresentarWorker(worker({ fazendoAgora: 'Lendo o chat.' })).origemDoResumo).toBe('agora')
    expect(apresentarWorker(worker({ estado: 'done', entrega: { status: 'DONE', resumo: '', em: '' } })).resumo).toBe('DONE: Corrigir o envio pelo chat')
    // Sem papel o título é agente e modelo: o resumo nunca o repete e aparece como veio.
    expect(apresentarWorker(worker({ papel: null }))).toMatchObject({ resumo: 'Corrigir o envio pelo chat', origemDoResumo: 'papel' })
    expect(resumoNaLista(apresentarWorker(worker({ fazendoAgora: 'Lendo o chat.' })))).toBe('Lendo o chat.')
  })

  it('c. sem entrega nem frase: o resumo do worker-iniciado, ou "sem resumo"', () => {
    expect(apresentarWorker(worker({ resumo: 'veio da task antiga: Corrigir o chat' }))).toMatchObject({ resumo: 'veio da task antiga: Corrigir o chat', origemDoResumo: 'papel' })
    expect(apresentarWorker(worker({ resumo: '' }))).toMatchObject({ resumo: 'sem resumo', origemDoResumo: 'nenhum' })
  })
})

describe('workerDaSessao', () => {
  it('acha o worker da sessão entre as tasks; repetido, vale o iniciado por último', () => {
    const antigo = worker({ chave: 'a', iniciadoEm: '2026-11-27T10:00:00.000Z' })
    const novo = worker({ chave: 'b', iniciadoEm: '2026-11-28T10:00:00.000Z' })
    const outro = worker({ chave: 'c', sessao: 'T-00000002' })
    expect(workerDaSessao('T-00000001', [{ workers: [novo] }, { workers: [antigo, outro] }])?.chave).toBe('b')
    expect(workerDaSessao('T-00000002', [{ workers: [novo] }, { workers: [antigo, outro] }])?.chave).toBe('c')
    expect(workerDaSessao('T-00000009', [{ workers: [novo] }])).toBeNull()
  })
})

describe('primeiraFrase', () => {
  it('a primeira frase, sem markdown', () => {
    expect(primeiraFrase('Li o **fluxo.ts** e o `protocolo.ts`. Agora vou escrever o teste.')).toBe('Li o fluxo.ts e o protocolo.ts.')
    expect(primeiraFrase('## Plano\n\nPrimeiro o módulo novo. Depois as telas.')).toBe('Plano')
    expect(primeiraFrase('- [x] item feito\n- outro')).toBe('item feito')
    expect(primeiraFrase('> citação *importante* aqui! E mais.')).toBe('citação importante aqui!')
    expect(primeiraFrase('Veja [o brief](C:/x/brief.md) antes')).toBe('Veja o brief antes')
  })

  it('o ponto de um nome de arquivo não acaba a frase; snake_case fica', () => {
    expect(primeiraFrase('Editando app/src/shared/fluxo.ts agora')).toBe('Editando app/src/shared/fluxo.ts agora')
    expect(primeiraFrase('O campo nome_do_worker some')).toBe('O campo nome_do_worker some')
  })

  it('pula blocos de código, réguas e tabelas; nada de texto dá nulo', () => {
    expect(primeiraFrase('```ts\nconst x = 1\n```\nRodei o check.')).toBe('Rodei o check.')
    expect(primeiraFrase('---\n| a | b |\n|---|---|\nDepois da tabela.')).toBe('Depois da tabela.')
    expect(primeiraFrase('```\nsó código\n```')).toBeNull()
    expect(primeiraFrase('   \n\n')).toBeNull()
  })

  it('frase longa é cortada na palavra com reticências', () => {
    const frase = primeiraFrase(`${'palavra '.repeat(40)}fim.`, 50) as string
    expect(frase.length).toBeLessThanOrEqual(50)
    expect(frase.endsWith('…')).toBe(true)
  })
})
