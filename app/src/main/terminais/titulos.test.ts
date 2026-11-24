import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarCatalogo } from './catalogo'
import type { ProcessoDeTerminal, Spawn } from './gerente'
import { criarSessoesDoApp } from './sessoesDoApp'
import { type ExecutarProcesso, ambienteDoTitulo, avaliarTitulo, semRotulo, argumentosDoTitulo, criarTitulos, limparTitulo, pedidoDaConversa, precisaDeTitulo, tituloProvisorio } from './titulos'

const pastas: string[] = []
const pastaTemporaria = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-titulos-'))
  pastas.push(p)
  return p
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

type Chamada = { comando: string; argumentos: string[]; entrada: string; pasta: string; env: Record<string, string> }

function montar(executar: ExecutarProcesso, limiteMs?: number) {
  const raiz = pastaTemporaria()
  const projeto = join(raiz, 'projeto')
  const neutra = join(raiz, 'neutra')
  mkdirSync(neutra, { recursive: true })
  const catalogo = criarCatalogo(join(raiz, 'dados', 'sessoes.json'), () => new Date('2026-11-01T10:00:00Z'))
  const logs: string[] = []
  let mudancas = 0
  const titulos = criarTitulos({
    catalogo,
    executar,
    localizar: () => 'C:/claude.exe',
    pasta: () => neutra,
    aoMudar: () => {
      mudancas += 1
    },
    log: (m) => logs.push(m),
    limiteMs
  })
  const sessao = (id: string, conversa: string | null, titulo: string, papel: 'orquestrador' | 'worker' = 'orquestrador') =>
    catalogo.criar({ id, agente: 'claude', papel, projetoId: 'r1', projeto: 'p', pasta: projeto, claudeSessionId: null, titulo, task: null, conversa, orquestrador: null, worktree: null })
  return { catalogo, titulos, logs, projeto, neutra, sessao, mudancas: () => mudancas }
}

const responde =
  (saida: string, codigo = 0, chamadas: Chamada[] = []): ExecutarProcesso =>
  async (comando, argumentos, o) => {
    chamadas.push({ comando, argumentos, entrada: o.entrada, pasta: o.pasta, env: o.env })
    return { saida, codigo }
  }

describe('título curto da conversa', () => {
  it('título válido: grava no catálogo uma vez, sem mexer em atualizadaEm, e avisa a mudança', async () => {
    const chamadas: Chamada[] = []
    const m = montar(responde('"Importar notas do mês."\n', 0, chamadas))
    const r = m.sessao('T-0000000a', 'C-abc123', tituloProvisorio('C-abc123', 'Importar as notas do mês de outubro'))
    await m.titulos.gerar(r.id, 'Importar as notas do mês de outubro')
    expect(m.catalogo.obter(r.id)).toMatchObject({ titulo: 'Importar notas do mês', atualizadaEm: r.atualizadaEm })
    expect(m.mudancas()).toBe(1)
    expect(chamadas).toHaveLength(1)
    expect(chamadas[0].comando).toBe('C:/claude.exe')
    expect(chamadas[0].pasta).toBe(m.neutra)
    expect(chamadas[0].entrada).toContain('Importar as notas do mês de outubro')
    expect(chamadas[0].argumentos.slice(0, 4)).toEqual(['-p', '--model', 'haiku', '--no-session-persistence'])
    // Relido do disco, o título continua lá.
    expect(criarCatalogo(join(m.projeto, '..', 'dados', 'sessoes.json')).obter(r.id)?.titulo).toBe('Importar notas do mês')
  })

  it('não gera de novo quando a sessão já tem título, nem para worker', async () => {
    const chamadas: Chamada[] = []
    const m = montar(responde('Outro nome', 0, chamadas))
    const r = m.sessao('T-0000000a', 'C-abc123', tituloProvisorio('C-abc123', 'x'))
    await m.titulos.gerar(r.id, 'x')
    await m.titulos.gerar(r.id, 'x')
    expect(chamadas).toHaveLength(1)
    const ja = m.sessao('T-0000000b', 'C-def456', 'Importar notas do mês')
    const worker = m.sessao('T-0000000c', null, 'Autor: título curto', 'worker')
    await m.titulos.gerar(ja.id, 'x')
    await m.titulos.gerar(worker.id, 'x')
    await m.titulos.revisarTodas()
    expect(chamadas).toHaveLength(1)
    expect(m.catalogo.obter(ja.id)?.titulo).toBe('Importar notas do mês')
    expect(precisaDeTitulo({ ...worker, conversa: 'C-abc123', titulo: 'Conversa C-abc123' })).toBe(false)
  })

  it('falha do processo, código de saída diferente de zero e resposta inválida mantêm o nome, com uma linha no log', async () => {
    const provisorio = tituloProvisorio('C-abc123', 'pedido')
    for (const executar of [
      (async () => {
        throw new Error('spawn ENOENT')
      }) as ExecutarProcesso,
      responde('Título bom', 1),
      responde(''),
      responde('Primeira linha\nSegunda linha'),
      responde('Um título longo demais com mais de seis palavras aqui')
    ]) {
      const m = montar(executar)
      m.sessao('T-0000000a', 'C-abc123', provisorio)
      await m.titulos.gerar('T-0000000a', 'pedido')
      expect(m.catalogo.obter('T-0000000a')?.titulo).toBe(provisorio)
      expect(m.mudancas()).toBe(0)
      expect(m.logs).toHaveLength(1)
      expect(m.logs[0]).toContain('C-abc123')
    }
  })

  it('resposta recusada por tamanho: segunda tentativa na hora, com a resposta recusada e o motivo', async () => {
    const chamadas: Chamada[] = []
    const respostas = ['Gerar o título curto para a conversa do orquestrador', 'Título curto da conversa']
    const executar: ExecutarProcesso = async (comando, argumentos, o) => {
      chamadas.push({ comando, argumentos, entrada: o.entrada, pasta: o.pasta, env: o.env })
      return { saida: `${respostas[chamadas.length - 1]}\n`, codigo: 0 }
    }
    const m = montar(executar)
    m.sessao('T-0000000a', 'C-abc123', tituloProvisorio('C-abc123', 'pedido do título'))
    await m.titulos.gerar('T-0000000a', 'pedido do título')
    expect(chamadas).toHaveLength(2)
    expect(chamadas[1].entrada).toContain('<pedido>\npedido do título\n</pedido>')
    expect(chamadas[1].entrada).toContain('<resposta_recusada>\nGerar o título curto para a conversa do orquestrador\n</resposta_recusada>')
    expect(chamadas[1].entrada).toContain('passou de 6 palavras: encurte')
    expect(m.catalogo.obter('T-0000000a')?.titulo).toBe('Título curto da conversa')
    expect(m.logs).toEqual([])
  })

  it('segunda tentativa também recusada: fica o nome, com os dois motivos no log; falha do processo não tenta de novo', async () => {
    const chamadas: Chamada[] = []
    const respostas = ['um\ndois', 'um dois três quatro cinco seis sete']
    const executar: ExecutarProcesso = async (comando, argumentos, o) => {
      chamadas.push({ comando, argumentos, entrada: o.entrada, pasta: o.pasta, env: o.env })
      return { saida: respostas[chamadas.length - 1], codigo: 0 }
    }
    const m = montar(executar)
    const provisorio = tituloProvisorio('C-abc123', 'p')
    m.sessao('T-0000000a', 'C-abc123', provisorio)
    await m.titulos.gerar('T-0000000a', 'p')
    expect(chamadas).toHaveLength(2)
    expect(chamadas[1].entrada).toContain('veio em várias linhas')
    expect(m.catalogo.obter('T-0000000a')?.titulo).toBe(provisorio)
    expect(m.logs).toHaveLength(1)
    expect(m.logs[0]).toMatch(/várias linhas.*segunda tentativa.*passou de 6 palavras/)

    const falhas: Chamada[] = []
    const n = montar(responde('Título bom', 1, falhas))
    n.sessao('T-0000000a', 'C-abc123', provisorio)
    await n.titulos.gerar('T-0000000a', 'p')
    expect(falhas).toHaveLength(1)
  })

  it('tempo esgotado: aborta o processo, mantém o nome e a fila segue', async () => {
    let abortado = false
    const executar: ExecutarProcesso = (_c, _a, o) =>
      new Promise((resolve) => {
        o.sinal.addEventListener('abort', () => {
          abortado = true
          // Mesmo se o processo responder depois de morto, não vale mais.
          resolve({ saida: 'Tarde demais', codigo: 0 })
        })
      })
    const m = montar(executar, 30)
    const provisorio = tituloProvisorio('C-abc123', 'pedido')
    m.sessao('T-0000000a', 'C-abc123', provisorio)
    await m.titulos.gerar('T-0000000a', 'pedido')
    expect(abortado).toBe(true)
    expect(m.catalogo.obter('T-0000000a')?.titulo).toBe(provisorio)
    expect(m.logs[0]).toMatch(/sem resposta/)
  })

  it('conversa antiga ganha título uma vez, lendo o pedido do arquivo da conversa', async () => {
    const chamadas: Chamada[] = []
    const m = montar(responde('Conferir totais por CFOP', 0, chamadas))
    const pasta = join(m.projeto, '.claude', 'orq', 'conversas')
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'C-abc123.md'), '# Pedido do Marcus\n\nConferir os totais das notas por CFOP\n', 'utf8')
    m.sessao('T-0000000a', 'C-abc123', 'Conversa C-abc123 · Conferir os totais das notas por CFOP')
    m.sessao('T-0000000b', 'C-def456', 'Conversa C-def456')
    await m.titulos.revisarTodas()
    expect(m.catalogo.obter('T-0000000a')?.titulo).toBe('Conferir totais por CFOP')
    expect(chamadas[0].entrada).toContain('Conferir os totais das notas por CFOP')
    expect(chamadas[0].entrada).not.toContain('# Pedido do Marcus')
    // A segunda não tem arquivo do pedido: fica como está, sem chamar o Haiku.
    expect(m.catalogo.obter('T-0000000b')?.titulo).toBe('Conversa C-def456')
    expect(chamadas).toHaveLength(1)
    await m.titulos.revisarTodas()
    expect(chamadas).toHaveLength(1)
  })

  it('a sessão ganha outro nome enquanto o Haiku responde: não sobrescreve', async () => {
    let soltar: () => void = () => undefined
    const executar: ExecutarProcesso = () => new Promise((resolve) => (soltar = () => resolve({ saida: 'Nome do Haiku', codigo: 0 })))
    const m = montar(executar)
    m.sessao('T-0000000a', 'C-abc123', tituloProvisorio('C-abc123', 'p'))
    const pronto = m.titulos.gerar('T-0000000a', 'p')
    await new Promise((r) => setTimeout(r, 0))
    m.catalogo.renomear('T-0000000a', 'Nome escolhido')
    soltar()
    await pronto
    expect(m.catalogo.obter('T-0000000a')?.titulo).toBe('Nome escolhido')
  })
})

describe('processo do título', () => {
  it('limpa aspas, ponto final e prefixo; recusa vazio, várias linhas e longo demais', () => {
    expect(limparTitulo('  “Importar notas do mês.”  \n')).toBe('Importar notas do mês')
    expect(limparTitulo('Título: Conferir CFOP')).toBe('Conferir CFOP')
    expect(limparTitulo('Título sugerido: Conferir CFOP')).toBe('Conferir CFOP')
    expect(limparTitulo('**Conferir CFOP**')).toBe('Conferir CFOP')
    expect(limparTitulo('')).toBeNull()
    expect(limparTitulo('...')).toBeNull()
    expect(limparTitulo('um\ndois')).toBeNull()
    expect(limparTitulo('um dois três quatro cinco seis sete')).toBeNull()
    expect(limparTitulo('x'.repeat(61))).toBeNull()
    expect(avaliarTitulo('um dois três quatro cinco seis sete')).toMatchObject({ titulo: null, motivo: 'passou de 6 palavras: encurte' })
  })

  it('tira o rótulo inicial só quando o que vem antes dos dois-pontos contém a palavra título', () => {
    expect(limparTitulo('Gerar título: Título do Orquestrador com Haiku')).toBe('Título do Orquestrador com Haiku')
    expect(limparTitulo('**Título:** Conferir CFOP')).toBe('Conferir CFOP')
    expect(limparTitulo('TITULO: Conferir CFOP')).toBe('Conferir CFOP')
    expect(limparTitulo('Axion Flow: botão salvar')).toBe('Axion Flow: botão salvar')
    expect(semRotulo('Subtítulo: algo')).toBe('Subtítulo: algo')
    expect(semRotulo('Sem dois-pontos aqui')).toBe('Sem dois-pontos aqui')
  })

  it('não é confundido com um terminal do app: sem ORQ_APP_*, sem marcas do Claude Code e do Orca, ganchos desligados, sem sessão gravada', () => {
    const env = ambienteDoTitulo({ PATH: 'C:/bin', ORQ_APP_CANAL: 'x', ORQ_APP_TERMINAL: 'T-0000000a', ORQ_APP_FICHA: 'f', CLAUDECODE: '1', ORCA_TERMINAL: 't' })
    expect(env).toEqual({ PATH: 'C:/bin' })
    const args = argumentosDoTitulo('C:/neutra')
    expect(args).toEqual(expect.arrayContaining(['-p', '--no-session-persistence', '--strict-mcp-config', '--setting-sources']))
    expect(args[args.indexOf('--settings') + 1]).toBe(join('C:/neutra', 'settings.json'))
    expect(args[args.indexOf('--tools') + 1]).toBe('')
  })
})

describe('pedidoDaConversa', () => {
  it('lê o pedido sem o cabeçalho e ignora a seção Anexos', () => {
    const projeto = pastaTemporaria()
    const pasta = join(projeto, '.claude', 'orq', 'conversas')
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'C-abc123.md'), '# Pedido do Marcus\n\nCorrigir o menu\nque some\n\n## Anexos\n\n- C:/p/.claude/orq/conversas/C-abc123/anexos/1-print.png\n', 'utf8')
    expect(pedidoDaConversa(projeto, 'C-abc123')).toBe('Corrigir o menu\nque some')
    writeFileSync(join(pasta, 'C-abc124.md'), '# Pedido do Marcus\r\n\r\nSó texto\r\n', 'utf8')
    expect(pedidoDaConversa(projeto, 'C-abc124')).toBe('Só texto')
    expect(pedidoDaConversa(projeto, 'C-ffffff')).toBeNull()
  })
})

describe('título na conversa nova do app', () => {
  it('o terminal abre na hora com o nome provisório; o título curto chega depois e o código segue na sessão', async () => {
    const raiz = pastaTemporaria()
    const projeto = { id: 'r1', nome: 'projeto', caminho: raiz }
    const spawn: Spawn = () => ({ onData: () => undefined, onExit: () => undefined, write: () => undefined, resize: () => undefined, kill: () => undefined }) as ProcessoDeTerminal
    let soltar: () => void = () => undefined
    const pedidos: string[] = []
    const executarTitulo: ExecutarProcesso = (_c, _a, o) =>
      new Promise((resolve) => {
        pedidos.push(o.entrada)
        soltar = () => resolve({ saida: 'Importar notas do mês', codigo: 0 })
      })
    const app = await criarSessoesDoApp({
      spawn,
      catalogo: criarCatalogo(join(raiz, 'dados', 'sessoes.json')),
      settings: null,
      emitirDados: () => undefined,
      aoMudar: () => undefined,
      projeto: () => projeto,
      vinculoDoTerminal: () => null,
      orquestradorDaTask: () => null,
      registrarEvento: () => undefined,
      argumentosExtras: () => [],
      limiteDeWorkers: () => 8,
      executarTitulo
    })
    try {
      const { conversa } = app.novaConversa(projeto, 'Importar as notas do mês')
      expect(app.sessoes()[0]).toMatchObject({ titulo: `Conversa ${conversa} · Importar as notas do mês`, conversa })
      for (let i = 0; i < 50 && !pedidos.length; i += 1) await new Promise((r) => setTimeout(r, 10))
      expect(pedidos[0]).toContain('Importar as notas do mês')
      soltar()
      for (let i = 0; i < 50 && app.sessoes()[0].titulo !== 'Importar notas do mês'; i += 1) await new Promise((r) => setTimeout(r, 10))
      expect(app.sessoes()[0]).toMatchObject({ titulo: 'Importar notas do mês', conversa })
    } finally {
      app.fechar()
    }
  })
})
