import { describe, expect, it } from 'vitest'
import {
  CAPACIDADES,
  COMANDOS_DE_LEITURA,
  LIMITE_DA_LINHA,
  MOTIVO_APP_REINICIOU,
  NUCLEO,
  PROTOCOLO,
  TETO_DA_FILA,
  criarSeparadorDeLinhas,
  deveSairSozinho,
  ehComandoDeLeitura,
  lerLinha,
  limitarTamanho,
  limiteSemAppMs,
  linha,
  motivoSemApp,
  validarAbrir,
  validarAmbiente,
  validarCanalDoTerminal,
  validarEntrega,
  validarEventoDoCanal,
  validarOla,
  validarTerminais,
  validarVivo
} from './protocolo'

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

  it('o separador em pedaços dá as mesmas linhas que o de antes, em qualquer corte do fluxo (P2 do mapa dos travamentos)', () => {
    // O separador de antes, que juntava tudo num texto só e varria de novo a cada pedaço.
    const deAntes = (limite: number) => {
      let resto = ''
      return (pedaco: string): string[] | null => {
        resto += pedaco
        const linhas: string[] = []
        let inicio = 0
        let fim = resto.indexOf('\n')
        while (fim >= 0) {
          const l = resto.slice(inicio, fim).replace(/\r$/, '')
          if (l) linhas.push(l)
          inicio = fim + 1
          fim = resto.indexOf('\n', inicio)
        }
        resto = resto.slice(inicio)
        if (resto.length > limite) return null
        return linhas
      }
    }
    let semente = 11
    const sorteio = (n: number) => {
      semente = (semente * 1103515245 + 12345) % 2 ** 31
      return semente % n
    }
    const partes = ['{"a":1}', '\n', '\r\n', '\r', '', 'ação 🚀', 'x'.repeat(300), '\n\n', linha({ tipo: 'saida', dados: 'é\u001b[0m' })]
    for (let fluxo = 0; fluxo < 200; fluxo += 1) {
      const texto = Array.from({ length: sorteio(60) }, () => partes[sorteio(partes.length)]).join('')
      const limite = [20, 400, LIMITE_DA_LINHA][sorteio(3)]
      const novo = criarSeparadorDeLinhas(limite)
      const velho = deAntes(limite)
      for (let i = 0; i < texto.length; ) {
        const n = 1 + sorteio(40)
        const pedaco = texto.slice(i, i + n)
        i += n
        const esperado = velho(pedaco)
        expect(novo(pedaco), `fluxo ${fluxo}, pedaço ${JSON.stringify(pedaco)}`).toEqual(esperado)
        if (esperado === null) break
      }
    }
  })

  it('o separador junta uma linha de 8 MB que chega em pedaços de 64 KiB', () => {
    const separar = criarSeparadorDeLinhas()
    const grande = linha({ tipo: 'retrato', texto: 'x\u001b[38;5;1m'.repeat(700_000) })
    const lidas: string[] = []
    for (let i = 0; i < grande.length; i += 64 * 1024) lidas.push(...(separar(grande.slice(i, i + 64 * 1024)) ?? []))
    expect(lidas).toHaveLength(1)
    expect(lidas[0]).toBe(grande.slice(0, -1))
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

describe('canal e digitação (onda 2, Decisões 98 a 100)', () => {
  it('a onda 2 entra como capacidades, sem versão nova e sem tocar no núcleo', () => {
    expect(PROTOCOLO).toBe(1)
    expect([...CAPACIDADES]).toEqual(['terminais', 'canal', 'digitar-linha'])
    expect([...NUCLEO]).toEqual(['ola', 'listar', 'encerrar', 'encerrarTodos'])
  })

  it('comandos de leitura fazem parte do contrato; qualquer outro, inclusive desconhecido, tem efeito', () => {
    expect([...COMANDOS_DE_LEITURA]).toEqual(['esperar', 'ler', 'listar'])
    for (const c of ['esperar', 'ler', 'listar']) expect(ehComandoDeLeitura(c)).toBe(true)
    for (const c of ['abrir', 'enviar', 'encerrar', 'mover', 'novo', undefined]) expect(ehComandoDeLeitura(c)).toBe(false)
  })

  it('limites sem o app (M19): 50 s nos comuns; no esperar, o limite pedido (540 sem ele, até 3.600) mais 20 s', () => {
    expect(limiteSemAppMs({ comando: 'listar' })).toBe(50_000)
    expect(limiteSemAppMs({ comando: 'abrir', limite: 900 })).toBe(50_000)
    expect(limiteSemAppMs({ comando: 'esperar' })).toBe(560_000)
    expect(limiteSemAppMs({ comando: 'esperar', limite: '300' })).toBe(320_000)
    expect(limiteSemAppMs({ comando: 'esperar', limite: 99_999 })).toBe(3_620_000)
    expect(limiteSemAppMs({ comando: 'esperar', limite: 'x' })).toBe(560_000)
    expect(limiteSemAppMs({ comando: 'ler' }, 2_000)).toBe(2_000)
    // Abaixo de quando o canal.mjs desiste sozinho (60 s; limite + 30 s): a mensagem clara chega antes da genérica.
    expect(limiteSemAppMs({ comando: 'listar' })).toBeLessThan(60_000)
    expect(limiteSemAppMs({ comando: 'esperar', limite: 300 })).toBeLessThan(300_000 + 30_000)
    expect(TETO_DA_FILA).toEqual({ itens: 20_000, bytes: 64 * 1024 * 1024 })
  })

  it('as duas respostas que o serviço escreve ao agente por conta própria', () => {
    expect(MOTIVO_APP_REINICIOU).toBe('o app reiniciou enquanto atendia este comando; confira com "orq.mjs worker listar" antes de repetir')
    expect(motivoSemApp(50_000)).toBe('o Houdini não voltou em 50 s; o comando não foi executado')
  })

  it('abrir e listar levam o canal só quando ele existe; o formato da onda 1 não muda', () => {
    const bom = { id: 'T-0000abcd', arquivo: 'C:/x.exe', argumentos: [], pasta: 'C:/p', env: {}, cols: 80, rows: 24 }
    expect(validarAbrir({ ...bom, canal: true })).toMatchObject({ canal: true })
    expect(validarAbrir({ ...bom, canal: 'sim' })).not.toHaveProperty('canal')
    expect(validarTerminais([{ id: 'T-1', pid: 3, vivo: true, canal: true }])[0]).toMatchObject({ canal: true })
    expect(validarTerminais([{ id: 'T-1', pid: 3, vivo: true, canal: 1 }])[0]).not.toHaveProperty('canal')
  })

  it('eventos do canal para o app: gancho e statusline numerados, comando com a hora da chegada, abandono', () => {
    expect(validarEventoDoCanal({ t: 'canal', seq: 3, terminal: 'T-1', tipo: 'gancho', corpo: { tipo: 'gancho', evento: {} } })).toEqual({ t: 'canal', seq: 3, terminal: 'T-1', tipo: 'gancho', corpo: { tipo: 'gancho', evento: {} } })
    expect(validarEventoDoCanal({ t: 'canal', seq: 3, terminal: 'T-1', tipo: 'statusline', corpo: {}, perdidos: 2 })).toMatchObject({ perdidos: 2 })
    expect(validarEventoDoCanal({ t: 'canal', seq: 3, terminal: 'T-1', tipo: 'worker', corpo: {} })).toBeNull()
    expect(validarEventoDoCanal({ t: 'canal', terminal: 'T-1', tipo: 'gancho', corpo: {} })).toBeNull()
    expect(validarEventoDoCanal({ t: 'comando', seq: 4, terminal: 'T-1', corpo: { comando: 'listar' }, recebidoEm: 10 })).toEqual({ t: 'comando', seq: 4, terminal: 'T-1', corpo: { comando: 'listar' }, recebidoEm: 10 })
    expect(validarEventoDoCanal({ t: 'comandoAbandonado', seq: 4 })).toEqual({ t: 'comandoAbandonado', seq: 4 })
    expect(validarEventoDoCanal({ t: 'saida', id: 'T-1' })).toBeNull()
  })

  it('respostas de canalEntregar, ambiente e o canal do abrir', () => {
    expect(validarEntrega({ perdidos: { 'T-1': 3, 'T-2': 0, 'T-3': 'x' }, ate: 9 })).toEqual({ perdidos: { 'T-1': 3 }, ate: 9 })
    expect(validarEntrega({})).toEqual({ perdidos: {}, ate: 0 })
    expect(validarAmbiente({ ORQ_APP_CANAL: 'p', ORQ_APP_TERMINAL: 'T-1', ORQ_APP_FICHA: 'f' })).toEqual({ ORQ_APP_CANAL: 'p', ORQ_APP_TERMINAL: 'T-1', ORQ_APP_FICHA: 'f' })
    expect(validarAmbiente({ ORQ_APP_CANAL: 'p' })).toBeNull()
    expect(validarCanalDoTerminal({ caminho: 'p', ficha: 'f' })).toEqual({ caminho: 'p', ficha: 'f' })
    expect(validarCanalDoTerminal({ caminho: '', ficha: 'f' })).toBeNull()
    expect(validarCanalDoTerminal(undefined)).toBeNull()
  })
})
