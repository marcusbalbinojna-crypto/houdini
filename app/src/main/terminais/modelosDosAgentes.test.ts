import { describe, expect, it } from 'vitest'
import { CATALOGO_FIXO } from '@shared/modelos'
import type { ComandoCurto } from '../comandoCurto'
import { criarCatalogoDeModelos } from './modelosDosAgentes'

function montar(opcoes: { arquivo?: string | null; saidas?: Record<string, { codigo: number | null; saida: string }>; achados?: Record<string, string | null> } = {}) {
  const chamadas: string[][] = []
  let tempo = 0
  const comando: ComandoCurto = async (exe, args) => {
    chamadas.push([exe, ...args])
    const r = opcoes.saidas?.[args.join(' ')] ?? { codigo: 1, saida: '' }
    return { ...r, erro: '', estourou: false }
  }
  const catalogo = criarCatalogoDeModelos({
    comando,
    localizar: (a) => (opcoes.achados ? (opcoes.achados[a] ?? null) : `${a}.exe`),
    casaDoCodex: 'C:/casa/.codex',
    lerArquivo: () => {
      if (opcoes.arquivo == null) throw new Error('ENOENT')
      return opcoes.arquivo
    },
    agora: () => tempo,
    validadeMs: 1_000
  })
  return { catalogo, chamadas, passar: (ms: number) => (tempo += ms) }
}

describe('catálogo de modelos lido dos agentes', () => {
  it('Codex: lê o models_cache.json sem rodar nada', async () => {
    const m = montar({ arquivo: JSON.stringify({ models: [{ slug: 'gpt-7', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }] }] }) })
    expect(await m.catalogo.de('codex')).toEqual({ agente: 'codex', fonte: 'lido', modelos: [{ id: 'gpt-7', rotulo: 'gpt-7', efforts: ['low'] }] })
    expect(m.chamadas).toEqual([])
  })

  it('Codex sem cache: codex debug models; falhou: a lista fixa', async () => {
    const m = montar({ saidas: { 'debug models': { codigo: 0, saida: JSON.stringify([{ slug: 'gpt-8', visibility: 'list' }]) } } })
    expect((await m.catalogo.de('codex')).modelos.map((x) => x.id)).toEqual(['gpt-8'])
    expect(m.chamadas).toEqual([['codex.exe', 'debug', 'models']])
    const n = montar({ achados: { codex: null } })
    expect(await n.catalogo.de('codex')).toBe(CATALOGO_FIXO.codex)
  })

  it('agy: agy models, guardado pela validade; falha cai na lista fixa', async () => {
    const m = montar({ saidas: { models: { codigo: 0, saida: 'gemini-9-low\tGemini 9 (Low)\n' } } })
    expect((await m.catalogo.de('agy')).modelos.map((x) => x.id)).toEqual(['gemini-9-low'])
    await m.catalogo.de('agy')
    expect(m.chamadas).toHaveLength(1)
    m.passar(1_000)
    await m.catalogo.de('agy')
    expect(m.chamadas).toHaveLength(2)
    expect(await montar().catalogo.de('agy')).toBe(CATALOGO_FIXO.agy)
  })
})
