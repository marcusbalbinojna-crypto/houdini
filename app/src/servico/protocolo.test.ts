import { describe, expect, it } from 'vitest'
import { CAPACIDADES, NUCLEO, PROTOCOLO, criarSeparadorDeLinhas, deveSairSozinho, lerLinha, limitarTamanho, linha, validarAbrir, validarOla, validarTerminais, validarVivo } from './protocolo'

describe('protocolo do serviço de terminais (Decisão 91)', () => {
  it('versão 1, núcleo congelado e a capacidade da onda 1', () => {
    expect(PROTOCOLO).toBe(1)
    // O núcleo nunca muda: se este teste quebrar, um app antigo deixa de conseguir encerrar um serviço novo.
    expect([...NUCLEO]).toEqual(['ola', 'listar', 'encerrar', 'encerrarTodos'])
    expect([...CAPACIDADES]).toContain('terminais')
  })

  it('uma mensagem por linha; JSON inválido ou que não é objeto vira nulo', () => {
    expect(linha({ t: 'listar', n: 1 })).toBe('{"t":"listar","n":1}\n')
    expect(lerLinha('{"t":"listar","n":1}')).toEqual({ t: 'listar', n: 1 })
    expect(lerLinha('{quebrado')).toBeNull()
    expect(lerLinha('[1,2]')).toBeNull()
    expect(lerLinha('"texto"')).toBeNull()
  })

  it('o separador junta pedaços, ignora \\r e linhas vazias, e recusa linha maior que o limite', () => {
    const separar = criarSeparadorDeLinhas(20)
    expect(separar('{"a":1}\n{"b"')).toEqual(['{"a":1}'])
    expect(separar(':2}\r\n\n')).toEqual(['{"b":2}'])
    expect(separar('x'.repeat(21))).toBeNull()
  })

  it('o separador não perde linha com muitas mensagens num pedaço só', () => {
    const separar = criarSeparadorDeLinhas()
    const muitas = Array.from({ length: 1000 }, (_, i) => linha({ i })).join('')
    const lidas = separar(muitas)
    expect(lidas).toHaveLength(1000)
    expect(lerLinha(lidas?.[999] ?? '')).toEqual({ i: 999 })
  })

  it('sai sozinho só sem terminal vivo e sem cliente: 60 s sem nada por entregar, 12 h com saída guardada', () => {
    const base = { vivos: 0, pendentes: 0, temCliente: false, semClienteHaMs: 60_000 }
    expect(deveSairSozinho(base)).toBe(true)
    expect(deveSairSozinho({ ...base, semClienteHaMs: 59_999 })).toBe(false)
    expect(deveSairSozinho({ ...base, vivos: 1, semClienteHaMs: Number.MAX_SAFE_INTEGER })).toBe(false)
    expect(deveSairSozinho({ ...base, temCliente: true })).toBe(false)
    expect(deveSairSozinho({ ...base, pendentes: 1 })).toBe(false)
    expect(deveSairSozinho({ ...base, pendentes: 1, semClienteHaMs: 12 * 60 * 60_000 })).toBe(true)
    expect(deveSairSozinho({ ...base, semClienteHaMs: 500, ociosoMs: 500 })).toBe(true)
  })

  it('tamanho limitado como no gerente do app', () => {
    expect(limitarTamanho(10, 1)).toEqual({ cols: 20, rows: 5 })
    expect(limitarTamanho(900, 900)).toEqual({ cols: 500, rows: 300 })
    expect(limitarTamanho(120.7, 32.2)).toEqual({ cols: 120, rows: 32 })
    expect(limitarTamanho(Number.NaN, Number.NaN)).toEqual({ cols: 20, rows: 5 })
  })

  it('abrir: recusa id, executável, argumentos e ambiente inválidos; descarta variável que não é texto', () => {
    const bom = { id: 'T-0000abcd', arquivo: 'C:/x.exe', argumentos: ['a'], pasta: 'C:/p', env: { A: '1', B: 2 }, cols: 10, rows: 400 }
    expect(validarAbrir(bom)).toEqual({ id: 'T-0000abcd', arquivo: 'C:/x.exe', argumentos: ['a'], pasta: 'C:/p', env: { A: '1' }, cols: 20, rows: 300 })
    expect(validarAbrir({ ...bom, id: '../x' })).toEqual({ motivo: 'id de terminal inválido' })
    expect(validarAbrir({ ...bom, arquivo: '' })).toEqual({ motivo: 'executável ausente' })
    expect(validarAbrir({ ...bom, argumentos: ['a', 1] })).toEqual({ motivo: 'argumentos inválidos' })
    expect(validarAbrir({ ...bom, env: [] })).toEqual({ motivo: 'ambiente inválido' })
  })

  it('vivo.json: só com todos os campos do núcleo', () => {
    const vivo = { pid: 10, protocolo: 1, pipe: '\\\\.\\pipe\\x', token: 'C:/t', iniciadoEm: 5, geracao: 'abc' }
    expect(validarVivo(vivo)).toEqual(vivo)
    expect(validarVivo({ ...vivo, pid: '10' })).toBeNull()
    expect(validarVivo(null)).toBeNull()
  })

  it('ola: aceito com identidade, recusado com motivo, malformado nulo', () => {
    const aceito = validarOla({ t: 'ola', ok: true, protocolo: 2, servico: { pid: 1, iniciadoEm: 2, geracao: 'g', pasta: 'C:/g' }, capacidades: ['terminais', 3] })
    expect(aceito).toEqual({ t: 'ola', ok: true, protocolo: 2, servico: { pid: 1, iniciadoEm: 2, geracao: 'g', pasta: 'C:/g' }, capacidades: ['terminais'] })
    expect(validarOla({ t: 'ola', ok: false, motivo: 'token recusado' })).toEqual({ t: 'ola', ok: false, motivo: 'token recusado' })
    expect(validarOla({ t: 'ola', ok: true, protocolo: 1 })).toBeNull()
    expect(validarOla({ t: 'outra' })).toBeNull()
  })

  it('listar: terminais sem os campos do núcleo ficam de fora; campos novos são ignorados', () => {
    const lista = validarTerminais([{ id: 'T-1', pid: 3, vivo: true, cols: 80, rows: 24, abertoEm: 1, saiuEm: null, codigo: null, novo: 'x' }, { id: 'T-2' }, null])
    expect(lista).toEqual([{ id: 'T-1', pid: 3, vivo: true, cols: 80, rows: 24, abertoEm: 1, saiuEm: null, codigo: null }])
    expect(validarTerminais('x')).toEqual([])
  })
})
