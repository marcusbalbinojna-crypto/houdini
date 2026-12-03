import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ErroDoKanban } from '@shared/kanban'
import { LIMITE_DO_ARQUIVO, arquivoDoKanban, ehDoKanban, lerKanban, mudarKanban } from './kanban'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const projeto = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-kanban-'))
  pastas.push(p)
  return p
}
const hash = (arquivo: string) => createHash('sha256').update(readFileSync(arquivo)).digest('hex')
const escrever = (caminho: string, conteudo: string) => {
  const arquivo = arquivoDoKanban(caminho)
  mkdirSync(join(caminho, '.claude', 'orq', 'kanban'), { recursive: true })
  writeFileSync(arquivo, conteudo, 'utf8')
  return arquivo
}
const CRIAR = { tipo: 'criar', id: 'K-0000aaaa', coluna: 'ideias', titulo: 'Revisar a tela de login' } as const

describe('arquivo do kanban (Decisões 116 e 118)', () => {
  it('mora em .claude/orq/kanban/kanban.json do projeto', () => {
    expect(arquivoDoKanban('C:\\Projetos\\x')).toBe(join('C:\\Projetos\\x', '.claude', 'orq', 'kanban', 'kanban.json'))
  })

  it('sem arquivo lê vazio e não cria a pasta', () => {
    const p = projeto()
    expect(lerKanban(p)).toEqual({ arquivo: arquivoDoKanban(p), kanban: { v: 1, cartoes: [] }, erro: null })
    expect(existsSync(join(p, '.claude'))).toBe(false)
  })

  it('a primeira operação cria a pasta e o arquivo com v 1; nenhum .tmp sobra (AT-K02)', () => {
    const p = projeto()
    const gravado = mudarKanban(p, CRIAR, '2026-12-02T14:00:00.000Z')
    mudarKanban(p, { tipo: 'criar', id: 'K-0000bbbb', coluna: 'a-fazer', titulo: 'Trocar o ícone' })
    const arquivo = arquivoDoKanban(p)
    const noDisco = JSON.parse(readFileSync(arquivo, 'utf8'))
    expect(noDisco.v).toBe(1)
    expect(noDisco.cartoes.map((c: { titulo: string; coluna: string }) => [c.titulo, c.coluna])).toEqual([
      ['Revisar a tela de login', 'ideias'],
      ['Trocar o ícone', 'a-fazer']
    ])
    expect(gravado.cartoes[0].criadoEm).toBe('2026-12-02T14:00:00.000Z')
    expect(readdirSync(join(p, '.claude', 'orq', 'kanban'))).toEqual(['kanban.json'])
    expect(lerKanban(p).kanban).toEqual(noDisco)
  })

  it('JSON quebrado: erro com o caminho, e mudarKanban recusa sem tocar no arquivo (AT-K08, SC6)', () => {
    const p = projeto()
    const arquivo = escrever(p, '{ "v": 1, "cartoes": [ ')
    const antes = hash(arquivo)
    const lido = lerKanban(p)
    expect(lido.kanban).toBeNull()
    expect(lido.erro).toContain('o arquivo do kanban não pôde ser lido')
    expect(lido.erro).toContain(arquivo)
    expect(() => mudarKanban(p, CRIAR)).toThrow(ErroDoKanban)
    expect(() => mudarKanban(p, CRIAR)).toThrow(arquivo)
    expect(hash(arquivo)).toBe(antes)
    expect(readdirSync(join(p, '.claude', 'orq', 'kanban'))).toEqual(['kanban.json'])
  })

  it('formato inválido (título vazio) também não é regravado', () => {
    const p = projeto()
    const arquivo = escrever(p, JSON.stringify({ v: 1, cartoes: [{ id: 'K-0000aaaa', titulo: '', descricao: '', coluna: 'ideias', ordem: 0, criadoEm: 'x' }] }))
    const antes = hash(arquivo)
    expect(lerKanban(p).erro).toContain('cartão 1: o título não pode ficar vazio')
    expect(() => mudarKanban(p, { tipo: 'excluir', id: 'K-0000aaaa' })).toThrow('não pôde ser lido')
    expect(hash(arquivo)).toBe(antes)
  })

  it('v 2: mensagem de versão mais nova, e nada é gravado (AT-K09)', () => {
    const p = projeto()
    const arquivo = escrever(p, JSON.stringify({ v: 2, cartoes: [], novidade: true }))
    const antes = hash(arquivo)
    const lido = lerKanban(p)
    expect(lido.erro).toBe(`este kanban foi gravado por uma versão mais nova do app (${arquivo})`)
    expect(() => mudarKanban(p, CRIAR)).toThrow('gravado por uma versão mais nova do app')
    expect(hash(arquivo)).toBe(antes)
  })

  it('arquivo de 6 MB é recusado sem ser lido nem regravado', () => {
    const p = projeto()
    const arquivo = escrever(p, `{"v":1,"cartoes":[],"lixo":"${'x'.repeat(6 * 1024 * 1024)}"}`)
    expect(statSync(arquivo).size).toBeGreaterThan(LIMITE_DO_ARQUIVO)
    const antes = hash(arquivo)
    expect(lerKanban(p).erro).toContain('passou de 5 MB')
    expect(() => mudarKanban(p, CRIAR)).toThrow(ErroDoKanban)
    expect(hash(arquivo)).toBe(antes)
  })

  it('a mudança que passaria de 5 MB é recusada antes de gravar; excluir e encurtar continuam valendo', () => {
    const p = projeto()
    mudarKanban(p, CRIAR)
    const arquivo = arquivoDoKanban(p)
    const base = JSON.parse(readFileSync(arquivo, 'utf8')).cartoes[0]
    const texto = (cartoes: unknown[]) => `${JSON.stringify({ v: 1, cartoes }, null, 2)}\n`
    const bytes = (cartoes: unknown[]) => Buffer.byteLength(texto(cartoes), 'utf8')
    // Cartões com 20 000 caracteres acentuados (40 000 bytes) até perto do limite, e o último completa até sobrar ~100 bytes.
    const cartoes: Record<string, unknown>[] = []
    const novo = (i: number, descricao: string) => ({ ...base, id: `K-${i.toString(16).padStart(8, '0')}`, titulo: `Cartão ${i}`, ordem: i - 1, descricao })
    while (bytes([...cartoes, novo(cartoes.length + 1, 'ç'.repeat(20_000))]) <= LIMITE_DO_ARQUIVO) cartoes.push(novo(cartoes.length + 1, 'ç'.repeat(20_000)))
    const ultimo = novo(cartoes.length + 1, '')
    const folga = LIMITE_DO_ARQUIVO - bytes([...cartoes, ultimo]) - 100
    ultimo.descricao = 'ç'.repeat(Math.floor(folga / 2))
    cartoes.push(ultimo)
    writeFileSync(arquivo, texto(cartoes), 'utf8')
    expect(statSync(arquivo).size).toBeLessThanOrEqual(LIMITE_DO_ARQUIVO)
    expect(statSync(arquivo).size).toBeGreaterThan(LIMITE_DO_ARQUIVO - 200)
    expect(lerKanban(p).erro).toBeNull()
    const antes = hash(arquivo)

    // Criar e aumentar uma descrição passariam do limite: recusa com a frase clara e o arquivo fica igual.
    expect(() => mudarKanban(p, { ...CRIAR, id: 'K-ffffffff' })).toThrow('o kanban passaria de 5 MB')
    expect(() => mudarKanban(p, { tipo: 'editar', id: cartoes[0].id as string, campos: { titulo: 'ã'.repeat(200) } })).toThrow('o kanban passaria de 5 MB')
    expect(hash(arquivo)).toBe(antes)
    expect(readdirSync(join(p, '.claude', 'orq', 'kanban'))).toEqual(['kanban.json'])
    expect(lerKanban(p).erro).toBeNull()

    // Encurtar e excluir diminuem o arquivo e gravam.
    expect(mudarKanban(p, { tipo: 'editar', id: ultimo.id as string, campos: { descricao: 'curta' } }).cartoes).toHaveLength(cartoes.length)
    expect(mudarKanban(p, { tipo: 'excluir', id: cartoes[1].id as string }).cartoes).toHaveLength(cartoes.length - 1)
    expect(statSync(arquivo).size).toBeLessThan(LIMITE_DO_ARQUIVO - 40_000)
    expect(lerKanban(p).erro).toBeNull()
  })

  it('mover para o mesmo lugar não regrava (mtime igual)', () => {
    const p = projeto()
    mudarKanban(p, CRIAR)
    const arquivo = arquivoDoKanban(p)
    const antigo = new Date('2026-01-01T00:00:00Z')
    utimesSync(arquivo, antigo, antigo)
    const antes = statSync(arquivo).mtimeMs
    mudarKanban(p, { tipo: 'mover', id: CRIAR.id, coluna: 'ideias', posicao: 0 })
    mudarKanban(p, { tipo: 'mover', id: CRIAR.id, coluna: 'ideias', posicao: null })
    expect(statSync(arquivo).mtimeMs).toBe(antes)
    mudarKanban(p, { tipo: 'mover', id: CRIAR.id, coluna: 'fazendo', posicao: null })
    expect(statSync(arquivo).mtimeMs).not.toBe(antes)
  })

  it('a operação parte do disco: edição à mão entre duas operações não se perde', () => {
    const p = projeto()
    mudarKanban(p, CRIAR)
    const arquivo = arquivoDoKanban(p)
    const noDisco = JSON.parse(readFileSync(arquivo, 'utf8'))
    noDisco.cartoes[0].descricao = 'escrito à mão'
    writeFileSync(arquivo, JSON.stringify(noDisco), 'utf8')
    const depois = mudarKanban(p, { tipo: 'mover', id: CRIAR.id, coluna: 'fazendo', posicao: null })
    expect(depois.cartoes[0]).toMatchObject({ descricao: 'escrito à mão', coluna: 'fazendo' })
  })

  it('falha ao gravar: recusa com o motivo e nenhum .tmp sobra', () => {
    const p = projeto()
    mudarKanban(p, CRIAR)
    const arquivo = arquivoDoKanban(p)
    // Uma pasta no lugar do temporário faz o gravarJson falhar antes da troca de nome.
    mkdirSync(`${arquivo}.${process.pid}.tmp`)
    try {
      expect(() => mudarKanban(p, { tipo: 'excluir', id: CRIAR.id })).toThrow('o kanban não foi gravado')
    } finally {
      rmSync(`${arquivo}.${process.pid}.tmp`, { recursive: true, force: true })
    }
    expect(lerKanban(p).kanban?.cartoes).toHaveLength(1)
  })
})

describe('vigia do registro (Decisão 124)', () => {
  it('ehDoKanban: o arquivo e a pasta do kanban, com \\ ou /; o resto e nulo não', () => {
    expect(ehDoKanban('kanban\\kanban.json')).toBe(true)
    expect(ehDoKanban('kanban/kanban.json')).toBe(true)
    expect(ehDoKanban(`kanban\\kanban.json.${process.pid}.tmp`)).toBe(true)
    expect(ehDoKanban('kanban')).toBe(true)
    expect(ehDoKanban('tasks/x/task.json')).toBe(false)
    expect(ehDoKanban('tasks\\kanban\\task.json')).toBe(false)
    expect(ehDoKanban('kanban-velho.json')).toBe(false)
    expect(ehDoKanban(null)).toBe(false)
    expect(ehDoKanban(undefined)).toBe(false)
  })
})
