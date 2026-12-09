import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AVISO_DESFEITO, AVISO_SEM_SELO, type EstadoJson, criarEstadoEmDisco } from './estadoEmDisco'
import { type CifraDoSelo, criarSelo, gravarSelo, lerSelo } from './selo'

const cifra: CifraDoSelo = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (texto) => Buffer.from(`S:${Buffer.from(texto).toString('base64')}`),
  decryptStringAsync: async (dados) => ({ result: Buffer.from(dados.toString().slice(2), 'base64').toString() })
}

const limpar: (() => void)[] = []
afterEach(() => {
  for (const f of limpar.splice(0)) f()
})

function montar(opcoes: { vigiar?: boolean } = {}) {
  const dados = mkdtempSync(join(tmpdir(), 'estado-computer-'))
  const pasta = join(dados, 'computer')
  const log: string[] = []
  const avisos: string[] = []
  const selo = criarSelo({ arquivo: join(pasta, 'selo.bin'), cifra, log: (m) => log.push(m) })
  const estado = criarEstadoEmDisco({
    pasta,
    selo,
    log: (m) => log.push(m),
    notificar: (_t, corpo) => avisos.push(corpo),
    ...(opcoes.vigiar ? {} : { vigiar: () => () => undefined })
  })
  limpar.push(() => {
    estado.fechar()
    rmSync(dados, { recursive: true, force: true })
  })
  const lerArquivo = (): EstadoJson => JSON.parse(readFileSync(estado.arquivo, 'utf8'))
  const escreverDeFora = (e: Partial<EstadoJson>) => writeFileSync(estado.arquivo, JSON.stringify({ ...lerArquivo(), ...e }))
  return { dados, pasta, log, avisos, estado, lerArquivo, escreverDeFora }
}

const esperar = async (condicao: () => boolean, ms = 3000) => {
  const fim = Date.now() + ms
  while (!condicao() && Date.now() < fim) await new Promise((r) => setTimeout(r, 25))
  return condicao()
}

describe('estado.json do computer use', () => {
  it('Parar, Retomar, Parar tudo e atalhos vão ao arquivo; o hash é o do último gravado', async () => {
    const m = montar()
    await m.estado.abrir({ vivos: [], semprePermitidosDoArquivo: [] })
    await m.estado.parar('T-0a1b2c3d')
    m.estado.mudarAtalhos('T-0a1b2c3d', true)
    expect(m.lerArquivo()).toEqual({ v: 1, pararTudo: false, parados: ['T-0a1b2c3d'], atalhos: ['T-0a1b2c3d'], semprePermitidos: [] })
    expect(m.estado.hash()).toBe(createHash('sha256').update(readFileSync(m.estado.arquivo)).digest('hex'))
    await m.estado.retomar('T-0a1b2c3d')
    await m.estado.mudarPararTudo(true)
    expect(m.estado.parado('T-99999999')).toBe(true)
    expect((await lerSelo(join(m.pasta, 'selo.bin'), cifra))?.pararTudo).toBe(true)
    await m.estado.encerrou('T-0a1b2c3d')
    expect(m.lerArquivo().atalhos).toEqual([])
  })

  it('C10: mudança alheia em qualquer campo faz regravar todos os da memória, registrar e avisar; a própria gravação não dispara', async () => {
    const m = montar({ vigiar: true })
    await m.estado.abrir({ vivos: [], semprePermitidosDoArquivo: [] })
    await m.estado.parar('T-0a1b2c3d')
    m.estado.espelharSemprePermitidos([{ executavel: 'calc', nome: 'Calculadora' }])
    // As gravações do próprio app não chamam o aviso.
    await new Promise((r) => setTimeout(r, 200))
    expect(m.avisos).toEqual([])
    const certo = m.lerArquivo()
    for (const mudanca of [{ pararTudo: true }, { parados: [] }, { atalhos: ['T-0a1b2c3d'] }, { semprePermitidos: [{ executavel: 'excel', nome: 'Excel' }] }] as Partial<EstadoJson>[]) {
      const antes = m.avisos.length
      m.escreverDeFora(mudanca)
      expect(await esperar(() => m.avisos.length > antes)).toBe(true)
      expect(m.lerArquivo()).toEqual(certo)
    }
    expect(m.avisos.every((a) => a === AVISO_DESFEITO)).toBe(true)
    expect(m.log.some((l) => /mudou fora do Houdini/.test(l))).toBe(true)
    // Apagado também volta.
    rmSync(m.estado.arquivo)
    m.estado.conferirAgora()
    expect(m.lerArquivo()).toEqual(certo)
  })

  it('C10: na abertura, o Parar vem do selo e não do estado.json', async () => {
    const m = montar()
    mkdirSync(m.pasta, { recursive: true })
    await gravarSelo(join(m.pasta, 'selo.bin'), cifra, { v: 1, semprePermitidos: [], pararTudo: false, parados: ['T-0a1b2c3d', 'T-encerrad'] })
    writeFileSync(join(m.pasta, 'estado.json'), JSON.stringify({ v: 1, pararTudo: false, parados: [], atalhos: [], semprePermitidos: [] }))
    await m.estado.abrir({ vivos: ['T-0a1b2c3d'], semprePermitidosDoArquivo: [] })
    expect(m.estado.parado('T-0a1b2c3d')).toBe(true)
    // Só os vivos continuam em `parados`.
    expect(m.lerArquivo().parados).toEqual(['T-0a1b2c3d'])
  })

  it('C10: sem selo legível, inclusive com a pasta computer apagada inteira, todos os vivos ficam parados, com aviso', async () => {
    const m = montar()
    await m.estado.abrir({ vivos: ['T-0a1b2c3d'], semprePermitidosDoArquivo: [] })
    m.estado.fechar()
    rmSync(m.pasta, { recursive: true, force: true })
    const r = await m.estado.abrir({ vivos: ['T-0a1b2c3d', 'T-11112222'], semprePermitidosDoArquivo: [{ executavel: 'calc', nome: 'Calculadora' }] })
    expect(r.semSelo).toBe(true)
    expect(m.lerArquivo().parados).toEqual(['T-0a1b2c3d', 'T-11112222'])
    expect(m.avisos).toContain(AVISO_SEM_SELO)
    // Todos os apps do arquivo viram pendência.
    expect(r.semprePermitidos).toEqual([])
    expect(r.pendentes).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
  })

  it('C6: app no orquestrador.json e no estado.json fora do selo vira pendência; o que saiu do arquivo sai da lista', async () => {
    const m = montar()
    mkdirSync(m.pasta, { recursive: true })
    await gravarSelo(join(m.pasta, 'selo.bin'), cifra, { v: 1, semprePermitidos: ['calc', 'notepad'], pararTudo: false, parados: [] })
    writeFileSync(join(m.pasta, 'estado.json'), JSON.stringify({ v: 1, pararTudo: false, parados: [], atalhos: [], semprePermitidos: [{ executavel: 'excel', nome: 'Excel' }] }))
    const r = await m.estado.abrir({ vivos: [], semprePermitidosDoArquivo: [{ executavel: 'calc', nome: 'Calculadora' }, { executavel: 'excel', nome: 'Excel' }] })
    expect(r.semprePermitidos).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
    expect(r.pendentes).toEqual([{ executavel: 'excel', nome: 'Excel' }])
    expect(m.lerArquivo().semprePermitidos).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
    // O notepad saiu do arquivo: sai do selo também.
    expect((await lerSelo(join(m.pasta, 'selo.bin'), cifra))?.semprePermitidos).toEqual(['calc'])
  })

  it('R4: estado.json com atalhos na abertura sai com atalhos vazio, na memória e no arquivo', async () => {
    const m = montar()
    mkdirSync(m.pasta, { recursive: true })
    writeFileSync(join(m.pasta, 'estado.json'), JSON.stringify({ v: 1, pararTudo: false, parados: [], atalhos: ['T-0a1b2c3d'], semprePermitidos: [] }))
    await m.estado.abrir({ vivos: ['T-0a1b2c3d'], semprePermitidosDoArquivo: [] })
    expect(m.estado.atalhos('T-0a1b2c3d')).toBe(false)
    expect(m.lerArquivo().atalhos).toEqual([])
    expect(existsSync(join(m.pasta, 'selo.bin'))).toBe(true)
  })
})
