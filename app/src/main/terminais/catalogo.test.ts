import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LIMITE_DO_CATALOGO, criarCatalogo } from './catalogo'

const pastas: string[] = []
const arquivoTemporario = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-catalogo-'))
  pastas.push(p)
  return join(p, 'sessoes.json')
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const dados = (id: string) => ({
  id,
  agente: 'claude' as const,
  papel: 'orquestrador' as const,
  projetoId: 'r1',
  projeto: 'p',
  pasta: 'C:/p',
  claudeSessionId: 'sessao-1',
  titulo: 'Conversa C-abc123',
  task: null,
  conversa: 'C-abc123',
  orquestrador: null,
  worktree: null
})

describe('catálogo de sessões do app', () => {
  it('grava, relê e guarda a sessão anterior do Claude Code depois de /clear', () => {
    const arquivo = arquivoTemporario()
    const c = criarCatalogo(arquivo)
    c.criar(dados('T-0000000a'))
    c.mudar('T-0000000a', { claudeSessionId: 'sessao-2' }, true)
    const relido = criarCatalogo(arquivo).obter('T-0000000a')
    expect(relido).toMatchObject({ claudeSessionId: 'sessao-2', sessoesAnteriores: ['sessao-1'], conversa: 'C-abc123' })
  })

  it('ignora arquivo corrompido e ids fora do formato', () => {
    const arquivo = arquivoTemporario()
    writeFileSync(arquivo, '{ isto não')
    expect(criarCatalogo(arquivo).lista()).toEqual([])
    writeFileSync(arquivo, JSON.stringify({ sessoes: [{ id: '../fora' }, { ...dados('T-0000000b'), atualizadaEm: '2026-01-01' }] }))
    expect(criarCatalogo(arquivo).lista().map((r) => r.id)).toEqual(['T-0000000b'])
  })

  it(`guarda só as ${LIMITE_DO_CATALOGO} mais recentes`, () => {
    const arquivo = arquivoTemporario()
    let t = 0
    const c = criarCatalogo(arquivo, () => new Date(1_800_000_000_000 + t++ * 1000))
    for (let i = 0; i < LIMITE_DO_CATALOGO + 5; i += 1) c.criar(dados(`T-${i.toString(16).padStart(8, '0')}`))
    const gravados = JSON.parse(readFileSync(arquivo, 'utf8')).sessoes
    expect(gravados).toHaveLength(LIMITE_DO_CATALOGO)
    expect(gravados.some((r: { id: string }) => r.id === 'T-00000000')).toBe(false)
  })
})
