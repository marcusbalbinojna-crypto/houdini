import { describe, expect, it } from 'vitest'
import { CATALOGO_FIXO } from '@shared/modelos'
import type { ComandoCurto } from '../comandoCurto'
import { criarCatalogoDeModelos } from './modelosDosAgentes'

function montar(opcoes: { arquivo?: string | null; saidas?: Record<string, { codigo: number | null; saida: string }>; achados?: Record<string, string | null> } = {}) {
  const chamadas: string[][] = []
  const ambientes: (Record<string, string> | undefined)[] = []
  let tempo = 0
  const comando: ComandoCurto = async (exe, args, opcoesDoComando) => {
    chamadas.push([exe, ...args])
    ambientes.push(opcoesDoComando?.env)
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
  return { catalogo, chamadas, ambientes, passar: (ms: number) => (tempo += ms) }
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

  it('OpenCode: opencode models --standalone com o ambiente do worker, sem gratuitos nem Contributor; guardado pela validade', async () => {
    const saida = 'opencode-go/beam-free\r\nopencode-go/glm-5.3\r\nopencode-go/muse-spark-1.3-contributor\r\nopencode/claude-sonnet-5-5\r\n'
    const m = montar({ saidas: { 'models --standalone': { codigo: 0, saida } } })
    expect(await m.catalogo.de('opencode')).toEqual({
      agente: 'opencode',
      fonte: 'lido',
      modelos: [
        { id: 'opencode-go/glm-5.3', rotulo: 'opencode-go/glm-5.3', efforts: [] },
        { id: 'opencode/claude-sonnet-5-5', rotulo: 'opencode/claude-sonnet-5-5', efforts: [] }
      ]
    })
    expect(m.chamadas).toEqual([['opencode.exe', 'models', '--standalone']])
    expect(m.ambientes[0]).toMatchObject({ OPENCODE_DISABLE_FREE_MODELS: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1' })
    await m.catalogo.de('opencode')
    expect(m.chamadas).toHaveLength(1)
    m.passar(1_000)
    await m.catalogo.de('opencode')
    expect(m.chamadas).toHaveLength(2)
  })

  it('OpenCode ausente, com erro ou só com bloqueados: a lista fixa', async () => {
    expect(await montar({ achados: { opencode: null } }).catalogo.de('opencode')).toBe(CATALOGO_FIXO.opencode)
    expect(await montar().catalogo.de('opencode')).toBe(CATALOGO_FIXO.opencode)
    const soBloqueados = montar({ saidas: { 'models --standalone': { codigo: 0, saida: 'opencode-go/beam-free\nopencode-go/muse-spark-1.3-contributor\n' } } })
    expect(await soBloqueados.catalogo.de('opencode')).toBe(CATALOGO_FIXO.opencode)
  })
})
