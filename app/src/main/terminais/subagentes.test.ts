import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { daTranscricao } from '@shared/subagentes'
import amostras from '../../../test/amostras/ganchos-subagentes.json'
import { lerMeta, lerTodosOsMetas, pastaDosSubagentes } from './subagentes'

const SESSAO = '11111111-2222-4333-8444-555555555555'
const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

/** Pasta de projeto do Claude Code com a transcrição e a pasta subagents/ gravadas no passo 0 (anonimizadas). */
function projeto(arquivos: Record<string, unknown>): { transcricao: string; pasta: string } {
  const raiz = mkdtempSync(join(tmpdir(), 'orq-subagentes-'))
  pastas.push(raiz)
  const transcricao = join(raiz, `${SESSAO}.jsonl`)
  writeFileSync(transcricao, '')
  const pasta = join(raiz, SESSAO, 'subagents')
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    const arquivo = join(pasta, nome)
    mkdirSync(dirname(arquivo), { recursive: true })
    writeFileSync(arquivo, Array.isArray(conteudo) ? conteudo.map((l) => JSON.stringify(l)).join('\n') : typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
  }
  return { transcricao, pasta }
}

describe('pastaDosSubagentes', () => {
  it('<pasta>/<sessão>.jsonl → <pasta>/<sessão>/subagents; id que não é UUID ou transcrição ausente: nulo', () => {
    expect(pastaDosSubagentes(join('C:', 'p', `${SESSAO}.jsonl`), SESSAO)).toBe(join('C:', 'p', SESSAO, 'subagents'))
    expect(pastaDosSubagentes(join('C:', 'p', 'x.jsonl'), '../../fora')).toBeNull()
    expect(pastaDosSubagentes(null, SESSAO)).toBeNull()
    expect(pastaDosSubagentes(join('C:', 'p', 'x.jsonl'), null)).toBeNull()
  })
})

describe('lerMeta e lerTodosOsMetas com os arquivos reais do passo 0', () => {
  it('rodada 1: cinco subagentes terminados, com descrição e o pai do neto (AT-S04, AT-S12)', () => {
    const { transcricao, pasta } = projeto(amostras.rodada1.subagents)
    expect(pastaDosSubagentes(transcricao, SESSAO)).toBe(pasta)
    const lidos = lerTodosOsMetas(pasta)
    expect(lidos).toHaveLength(5)
    expect(lidos.every((x) => x.terminou && x.workflow === null)).toBe(true)
    const lista = daTranscricao(lidos, false)
    expect(lista.map((x) => x.descricao).sort()).toEqual(['lento bg A', 'lento bg B', 'listar arquivos fg', 'neto fg', 'rapido bg'])
    expect(lista.find((x) => x.descricao === 'neto fg')?.pai).toBe('a3f440b19301453fd')
    expect(lista.every((x) => x.estado === 'terminou')).toBe(true)
    expect(lerMeta(pasta, 'a46ef75faff824686')).toMatchObject({ meta: { description: 'neto fg', parentAgentId: 'a3f440b19301453fd' }, workflow: null, terminou: true })
  })

  it('rodada 2: workflow em workflows/wf_*/, terminado pelo journal; o interrompido sem "finished" (AT-S05, Q4)', () => {
    const { pasta } = projeto(amostras.rodada2.subagents)
    const lidos = lerTodosOsMetas(pasta)
    expect(lidos.map((x) => [x.meta.description, x.workflow, x.terminou]).sort()).toEqual([
      ['agente-1', 'wf_5ddbc129-ab8', true],
      ['agente-2', 'wf_5ddbc129-ab8', true],
      ['texto grande', null, false]
    ])
    const lista = daTranscricao(lidos, false)
    expect(lista.find((x) => x.descricao === 'texto grande')?.estado).toBe('interrompido')
    expect(lista.filter((x) => x.workflow?.id === 'wf_5ddbc129-ab8')).toHaveLength(2)
    expect(lerMeta(pasta, 'af797a4fdd9c7d8f9')).toMatchObject({ workflow: 'wf_5ddbc129-ab8', terminou: true })
  })

  it('workflow sem journal: os agentes ficam sem fim (interrompidos ao reabrir)', () => {
    const arquivos = { ...amostras.rodada2.subagents } as Record<string, unknown>
    delete arquivos['workflows/wf_5ddbc129-ab8/journal.jsonl']
    const { pasta } = projeto(arquivos)
    expect(lerTodosOsMetas(pasta).filter((x) => x.workflow).every((x) => !x.terminou)).toBe(true)
  })

  it('arquivo quebrado, grande demais ou fora do padrão é ignorado; pasta inexistente dá lista vazia', () => {
    const { pasta } = projeto({
      'agent-a7d65047e7e5fc017.meta.json': amostras.rodada1.subagents['agent-a7d65047e7e5fc017.meta.json'],
      'agent-quebrado1.meta.json': '{ não é json',
      'agent-grande1.meta.json': JSON.stringify({ agentType: 'x', description: 'y'.repeat(70 * 1024) }),
      'agent-lista1.meta.json': '[1,2]',
      'outro.meta.json': '{}',
      'agent-a7d65047e7e5fc017.jsonl': '{}'
    })
    expect(lerTodosOsMetas(pasta).map((x) => x.agentId)).toEqual(['a7d65047e7e5fc017'])
    expect(lerTodosOsMetas(join(pasta, 'nao-existe'))).toEqual([])
    expect(lerTodosOsMetas(null)).toEqual([])
    expect(lerMeta(pasta, 'quebrado1')).toBeNull()
  })

  it('agentId com caractere fora de [a-z0-9] não vira caminho', () => {
    const { pasta } = projeto({ 'agent-a1.meta.json': { agentType: 'Explore' } })
    expect(lerMeta(pasta, '../a1')).toBeNull()
    expect(lerMeta(pasta, 'a1')).toMatchObject({ meta: { agentType: 'Explore' } })
    expect(lerMeta(null, 'a1')).toBeNull()
  })

  it('início e fim pelo agent-<id>.jsonl, não pelo .meta.json, que o Claude Code regrava no fim; sem .jsonl, os do .meta.json', () => {
    const { pasta } = projeto({ 'agent-a1.jsonl': '{}', 'agent-a1.meta.json': { agentType: 'Explore', finished: true }, 'agent-a2.meta.json': { agentType: 'Explore', finished: true } })
    // Transcrição do subagente escrita até as 10:00:30; o .meta.json regravado depois, às 10:00:31.
    const fimDaTranscricao = new Date('2026-11-24T10:00:30Z')
    utimesSync(join(pasta, 'agent-a1.jsonl'), fimDaTranscricao, fimDaTranscricao)
    utimesSync(join(pasta, 'agent-a1.meta.json'), new Date('2026-11-24T10:00:31Z'), new Date('2026-11-24T10:00:31Z'))
    const a2 = new Date('2026-11-24T11:00:00Z')
    utimesSync(join(pasta, 'agent-a2.meta.json'), a2, a2)
    const lidos = lerTodosOsMetas(pasta)
    const a1Lido = lidos.find((x) => x.agentId === 'a1')
    expect(a1Lido?.mudadoEm).toBe(fimDaTranscricao.getTime())
    expect(a1Lido?.criadoEm).toBe(statSync(join(pasta, 'agent-a1.jsonl')).birthtimeMs)
    expect(lidos.find((x) => x.agentId === 'a2')?.mudadoEm).toBe(a2.getTime())
  })

  it('no máximo 200 arquivos por pasta', () => {
    const arquivos: Record<string, unknown> = {}
    for (let i = 0; i < 210; i += 1) arquivos[`agent-a${i}.meta.json`] = { agentType: 'general-purpose', finished: true }
    const { pasta } = projeto(arquivos)
    expect(lerTodosOsMetas(pasta)).toHaveLength(200)
  })
})
