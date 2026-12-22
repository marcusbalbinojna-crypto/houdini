import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SUFIXO_DA_COPIA, copiarAntes, ehDoOrca, semOrca } from './semOrca'
import { criarServicoDeUso } from './servico'
import { executarPedidos } from './varredura'

// A pasta somente leitura é simulada pelo copyFileSync falso: no Windows, o atributo de leitura numa pasta não impede
// criar arquivo dentro dela. `gravacoes`: quantas gravações do temporário do serviço (`*.tmp`) falham.
const falha = vi.hoisted(() => ({ codigo: null as string | null, gravacoes: 0 }))
vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>()
  return {
    ...real,
    copyFileSync: (...args: Parameters<typeof real.copyFileSync>) => {
      if (falha.codigo) throw Object.assign(new Error(`${falha.codigo}: cópia recusada`), { code: falha.codigo })
      return real.copyFileSync(...args)
    },
    writeFileSync: (...args: Parameters<typeof real.writeFileSync>) => {
      if (falha.gravacoes > 0 && String(args[0]).endsWith('.tmp')) {
        falha.gravacoes--
        throw Object.assign(new Error('ENOSPC: disco cheio'), { code: 'ENOSPC' })
      }
      return real.writeFileSync(...args)
    }
  }
})

const pastas: string[] = []
afterEach(() => {
  falha.codigo = null
  falha.gravacoes = 0
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const S = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const T = 'C:/casa/.claude/projects/C--proj'

const doApp = [
  { sessao: S(1), arquivo: `${T}/${S(1)}.jsonl`, projetoId: 'p1', conversa: 'C-aaaa01', task: null, papel: 'orquestrador', worker: null, origem: 'app', agente: 'claude' },
  { sessao: S(2), arquivo: `${T}/${S(2)}.jsonl`, projetoId: 'p1', conversa: null, task: 'importar', papel: 'worker', worker: 'T-0000000a', origem: 'app', agente: 'claude' },
  { sessao: 'codex:r1', arquivo: 'C:/casa/.codex/sessions/2026/12/01/r1.jsonl', projetoId: 'p1', conversa: null, task: 'importar', papel: 'worker', worker: 'T-0000000b', origem: 'app', agente: 'codex' }
]
const doOrca = [
  { sessao: S(20), arquivo: `${T}/${S(20)}.jsonl`, projetoId: 'p1', conversa: 'C-0rca01', task: null, papel: 'orquestrador', worker: null, origem: 'orca', agente: 'claude' },
  { sessao: S(21), arquivo: `${T}/${S(21)}.jsonl`, projetoId: 'p1', conversa: null, task: 'importar', papel: 'worker', worker: `orca:${S(21)}`, origem: 'orca', agente: 'claude' },
  // Só a chave `orca:` (sem `origem`) também é do Orca.
  { sessao: S(22), arquivo: `${T}/${S(22)}.jsonl`, projetoId: 'p1', conversa: null, task: 'importar', papel: 'worker', worker: `orca:${S(22)}`, agente: 'claude' }
]
const semOrigem = (l: Record<string, unknown>) => {
  const { origem: _, ...resto } = l
  return resto
}

/** Um uso.json no formato de antes da 0.9.0, com as ligações do app e do Orca misturadas. */
function usoAntigo(): string {
  const arquivo = { tipo: 'claude', deslocamento: 10, tamanho: 10, mtimeMs: 1, existe: true, lido: true, sessao: S(1), subagente: false, porModelo: { 'claude-opus-5-5': { entrada: 1, saida: 2, cacheLido: 0, cacheGravado5m: 0, cacheGravado1h: 0, raciocinio: 0 } }, chaves: ['h1'], recentes: [] }
  const ligacoes = [doApp[0], doOrca[0], doApp[1], doOrca[1], doApp[2], doOrca[2]]
  return JSON.stringify({ versao: 1, arquivos: { [`${T}/${S(1)}.jsonl`]: arquivo }, citacoes: {}, metas: {}, ligacoes, cotas: [] })
}

function pasta(): string {
  const p = mkdtempSync(join(tmpdir(), 'orq-uso-sem-orca-'))
  pastas.push(p)
  mkdirSync(join(p, 'dados'), { recursive: true })
  return p
}

function abrir(raiz: string, log: string[] = []) {
  return criarServicoDeUso({
    arquivo: join(raiz, 'dados', 'uso.json'),
    projetos: () => [],
    catalogo: () => [],
    ler: async (p) => executarPedidos(p),
    casa: join(raiz, 'casa'),
    casaDoCodex: join(raiz, 'casa', '.codex'),
    log: (m) => log.push(m)
  })
}

describe('semOrca e copiarAntes (Decisão 161)', () => {
  it('tira as ligações do Orca (por origem ou pela chave orca:) e a origem das outras; sem nada a mudar, nulo', () => {
    expect(doOrca.map(ehDoOrca)).toEqual([true, true, true])
    expect(doApp.map(ehDoOrca)).toEqual([false, false, false])
    const novas = semOrca(JSON.parse(usoAntigo()).ligacoes)
    expect(novas).toEqual(doApp.map(semOrigem))
    expect(semOrca(novas ?? [])).toBeNull()
    expect(semOrca([])).toBeNull()
  })

  it('entrada que não é lista: nulo; item que não é objeto fica como está, sem lançar', () => {
    for (const nada of [null, undefined, {}, 'x', 3]) expect(semOrca(nada as never)).toBeNull()
    expect(semOrca([null, doOrca[0], 7, doApp[0]])).toEqual([null, 7, semOrigem(doApp[0])])
    expect(semOrca([null, 'x', doApp.map(semOrigem)[0]])).toBeNull()
  })

  it('copia com EXCL: a segunda vez não sobrescreve; erro que não é EEXIST falha', () => {
    const raiz = pasta()
    const arquivo = join(raiz, 'dados', 'uso.json')
    writeFileSync(arquivo, 'original', 'utf8')
    expect(copiarAntes(arquivo)).toBe('copiado')
    writeFileSync(arquivo, 'mudou', 'utf8')
    expect(copiarAntes(arquivo)).toBe('ja-havia')
    expect(readFileSync(arquivo + SUFIXO_DA_COPIA, 'utf8')).toBe('original')
    expect(copiarAntes(join(raiz, 'dados', 'nao-existe.json'))).toBe('falhou')
    falha.codigo = 'EACCES'
    expect(copiarAntes(join(raiz, 'outro.json'))).toBe('falhou')
  })
})

describe('migração do uso.json ao abrir o serviço (AT-R15)', () => {
  it('primeira abertura: cópia byte a byte e uso.json sem o Orca; segunda: nada muda', () => {
    const raiz = pasta()
    const arquivo = join(raiz, 'dados', 'uso.json')
    const original = Buffer.from(usoAntigo(), 'utf8')
    writeFileSync(arquivo, original)

    abrir(raiz)
    const copia = readFileSync(arquivo + SUFIXO_DA_COPIA)
    expect(copia.equals(original)).toBe(true)
    const migrado = JSON.parse(readFileSync(arquivo, 'utf8'))
    expect(migrado.ligacoes).toEqual(doApp.map(semOrigem))
    expect(migrado.ligacoes.some((l: Record<string, unknown>) => 'origem' in l)).toBe(false)
    // O resto do arquivo fica como estava.
    const antes = JSON.parse(original.toString('utf8'))
    expect({ versao: migrado.versao, arquivos: migrado.arquivos, citacoes: migrado.citacoes, metas: migrado.metas, cotas: migrado.cotas }).toEqual({
      versao: antes.versao,
      arquivos: antes.arquivos,
      citacoes: antes.citacoes,
      metas: antes.metas,
      cotas: antes.cotas
    })

    // Segunda abertura: nada a mudar, nada copiado nem gravado.
    const depoisDaPrimeira = readFileSync(arquivo)
    const mtime = statSync(arquivo).mtimeMs
    expect(semOrca(migrado.ligacoes)).toBeNull()
    abrir(raiz)
    expect(readFileSync(arquivo).equals(depoisDaPrimeira)).toBe(true)
    expect(statSync(arquivo).mtimeMs).toBe(mtime)
    expect(readFileSync(arquivo + SUFIXO_DA_COPIA).equals(original)).toBe(true)
  })

  it('cópia válida de uma tentativa anterior: fica como está, e a migração segue', () => {
    const raiz = pasta()
    const arquivo = join(raiz, 'dados', 'uso.json')
    const anterior = usoAntigo().replace('"citacoes":{}', '"citacoes":{},"daTentativaAnterior":true')
    writeFileSync(arquivo, usoAntigo(), 'utf8')
    writeFileSync(arquivo + SUFIXO_DA_COPIA, anterior, 'utf8')
    abrir(raiz)
    expect(readFileSync(arquivo + SUFIXO_DA_COPIA, 'utf8')).toBe(anterior)
    expect(JSON.parse(readFileSync(arquivo, 'utf8')).ligacoes).toEqual(doApp.map(semOrigem))
  })

  it('cópia anterior truncada ou de outra versão: nada muda no uso.json e o motivo vai para o log', () => {
    for (const ruim of [usoAntigo().slice(0, 40), usoAntigo().replace('"versao":1', '"versao":0'), 'null']) {
      const raiz = pasta()
      const arquivo = join(raiz, 'dados', 'uso.json')
      const original = Buffer.from(usoAntigo(), 'utf8')
      writeFileSync(arquivo, original)
      writeFileSync(arquivo + SUFIXO_DA_COPIA, ruim, 'utf8')
      const log: string[] = []
      abrir(raiz, log)
      expect(readFileSync(arquivo).equals(original)).toBe(true)
      expect(readFileSync(arquivo + SUFIXO_DA_COPIA, 'utf8')).toBe(ruim)
      expect(log.some((l) => l.includes(`uso.json${SUFIXO_DA_COPIA} já existe`))).toBe(true)
    }
  })

  it('a cópia é feita e a gravação falha: uso.json original, cópia ao lado; a abertura seguinte conclui pela cópia', () => {
    const raiz = pasta()
    const arquivo = join(raiz, 'dados', 'uso.json')
    const original = Buffer.from(usoAntigo(), 'utf8')
    writeFileSync(arquivo, original)
    falha.gravacoes = 1
    const log: string[] = []
    abrir(raiz, log)
    expect(falha.gravacoes).toBe(0)
    expect(log.some((l) => l.includes('não gravou uso.json'))).toBe(true)
    expect(readFileSync(arquivo).equals(original)).toBe(true)
    expect(readFileSync(arquivo + SUFIXO_DA_COPIA).equals(original)).toBe(true)

    abrir(raiz)
    expect(JSON.parse(readFileSync(arquivo, 'utf8')).ligacoes).toEqual(doApp.map(semOrigem))
    expect(readFileSync(arquivo + SUFIXO_DA_COPIA).equals(original)).toBe(true)
  })

  it('ligacoes nula ou com item nulo no uso.json: a subida do serviço não lança', () => {
    const base = JSON.parse(usoAntigo())
    for (const ligacoes of [null, [null], [null, doOrca[0], doApp[0]]]) {
      const raiz = pasta()
      const arquivo = join(raiz, 'dados', 'uso.json')
      writeFileSync(arquivo, JSON.stringify({ ...base, ligacoes }), 'utf8')
      expect(() => abrir(raiz)).not.toThrow()
    }
  })

  it('ligacoes que não é lista no uso.json: a primeira passada vale como nenhuma gravada, sem lançar', async () => {
    const base = JSON.parse(usoAntigo())
    for (const ligacoes of [null, {}, 'x', 3]) {
      const raiz = pasta()
      const arquivo = join(raiz, 'dados', 'uso.json')
      writeFileSync(arquivo, JSON.stringify({ ...base, ligacoes }), 'utf8')
      const log: string[] = []
      const servico = abrir(raiz, log)
      servico.passo(true)
      await servico.esperar()
      expect(log.filter((l) => l.includes('TypeError'))).toEqual([])
      servico.gravar()
      expect(JSON.parse(readFileSync(arquivo, 'utf8')).ligacoes).toEqual([])
    }
  })

  it('a cópia falha: o uso.json fica intacto, sem cópia, e o motivo vai para o log', () => {
    const raiz = pasta()
    const arquivo = join(raiz, 'dados', 'uso.json')
    const original = Buffer.from(usoAntigo(), 'utf8')
    writeFileSync(arquivo, original)
    falha.codigo = 'EPERM'
    const log: string[] = []
    abrir(raiz, log)
    expect(readFileSync(arquivo).equals(original)).toBe(true)
    expect(existsSync(arquivo + SUFIXO_DA_COPIA)).toBe(false)
    expect(log.some((l) => l.includes('não copiou uso.json'))).toBe(true)
  })

  it('uso.json que não existe: nada é copiado nem criado', () => {
    const raiz = pasta()
    const arquivo = join(raiz, 'dados', 'uso.json')
    abrir(raiz)
    expect(existsSync(arquivo)).toBe(false)
    expect(existsSync(arquivo + SUFIXO_DA_COPIA)).toBe(false)
  })
})
