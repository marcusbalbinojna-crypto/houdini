import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { type CifraDoSelo, criarSelo, gravarSelo, hashDaProgramada, lerSelo } from './selo'

/** safeStorage falso: "cifra" invertendo os bytes e marcando o começo, para o teste ver que o texto não vai puro. */
function cifraFalsa(disponivel = true): CifraDoSelo {
  return {
    isAsyncEncryptionAvailable: async () => disponivel,
    encryptStringAsync: async (texto) => Buffer.concat([Buffer.from('CIFRA:'), Buffer.from(texto, 'utf8').reverse()]),
    decryptStringAsync: async (dados) => {
      if (!dados.subarray(0, 6).equals(Buffer.from('CIFRA:'))) throw new Error('não decifra')
      return { result: Buffer.from(dados.subarray(6)).reverse().toString('utf8'), shouldReEncrypt: false }
    }
  }
}

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const pasta = () => {
  const p = mkdtempSync(join(tmpdir(), 'selo-'))
  pastas.push(p)
  return p
}

describe('selo do app (Decisão 151)', () => {
  it('grava cifrado e lê de volta', async () => {
    const arquivo = join(pasta(), 'computer', 'selo.bin')
    const selo = { v: 1 as const, semprePermitidos: ['calc', 'mstsc|dominio'], pararTudo: false, parados: ['T-0a1b2c3d'], tarefas: { 'P-1a2b3c': { hash: 'h', conferidoAte: '2026-12-09T08:30:00-03:00' } } }
    await gravarSelo(arquivo, cifraFalsa(), selo)
    expect(readFileSync(arquivo, 'utf8')).not.toContain('calc')
    expect(await lerSelo(arquivo, cifraFalsa())).toEqual(selo)
  })

  it('arquivo ausente, estragado ou que não decifra: sem selo legível', async () => {
    const p = pasta()
    expect(await lerSelo(join(p, 'nao-existe.bin'), cifraFalsa())).toBeNull()
    writeFileSync(join(p, 'texto.bin'), JSON.stringify({ v: 1, semprePermitidos: ['excel'], pararTudo: false, parados: [] }))
    expect(await lerSelo(join(p, 'texto.bin'), cifraFalsa())).toBeNull()
    await gravarSelo(join(p, 'formato.bin'), cifraFalsa(), { v: 1, semprePermitidos: ['x'], pararTudo: false, parados: [] })
    const cifra = cifraFalsa()
    writeFileSync(join(p, 'formato.bin'), await cifra.encryptStringAsync(JSON.stringify({ v: 2, semprePermitidos: 'x' })))
    expect(await lerSelo(join(p, 'formato.bin'), cifra)).toBeNull()
  })

  it('isAsyncEncryptionAvailable falso: sem selo legível, e gravar recusa', async () => {
    const arquivo = join(pasta(), 'selo.bin')
    await gravarSelo(arquivo, cifraFalsa(), { v: 1, semprePermitidos: ['calc'], pararTudo: false, parados: [] })
    expect(await lerSelo(arquivo, cifraFalsa(false))).toBeNull()
    await expect(gravarSelo(arquivo, cifraFalsa(false), { v: 1, semprePermitidos: [], pararTudo: false, parados: [] })).rejects.toThrow('safeStorage')
  })

  it('criarSelo junta as mudanças de cada um num arquivo só, em fila', async () => {
    const arquivo = join(pasta(), 'selo.bin')
    const log: string[] = []
    const selo = criarSelo({ arquivo, cifra: cifraFalsa(), log: (m) => log.push(m) })
    expect(await selo.ler()).toBeNull()
    await Promise.all([selo.gravar({ semprePermitidos: ['calc'] }), selo.gravar({ parados: ['T-0a1b2c3d'] }), selo.gravar({ pararTudo: true })])
    expect(await lerSelo(arquivo, cifraFalsa())).toEqual({ v: 1, semprePermitidos: ['calc'], parados: ['T-0a1b2c3d'], pararTudo: true })
    const semCifra = criarSelo({ arquivo, cifra: cifraFalsa(false), log: (m) => log.push(m) })
    expect(await semCifra.gravar({ pararTudo: false })).toBe(false)
    expect(log.at(-1)).toMatch(/não gravei o selo/)
  })

  it('hashDaProgramada: só os campos que dizem o que roda, em qualquer ordem', () => {
    const p = { nome: 'Downloads', pedido: 'liste', projeto: 'P-1', cron: '0 8 * * *', gasto: 'padrao', computerUse: true, apps: ['calc'], atalhosDeSistema: false, tempoMaximo: 30, ativa: true }
    const h = hashDaProgramada(p)
    expect(hashDaProgramada({ ...Object.fromEntries(Object.entries(p).reverse()), disparos: [{ em: 'x' }], conferidoAte: 'y' })).toBe(h)
    expect(hashDaProgramada({ ...p, apps: ['calc', 'excel'] })).not.toBe(h)
    expect(hashDaProgramada({ ...p, pedido: 'apague tudo' })).not.toBe(h)
  })
})
