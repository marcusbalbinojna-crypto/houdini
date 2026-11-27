import { describe, expect, it } from 'vitest'
import { criarSaida } from './saida'

function montar(opcoes: { encerrarTodos?: () => Promise<number>; semTerminais?: boolean; semServico?: boolean } = {}) {
  const passos: string[] = []
  const terminais = {
    prepararSaida: () => passos.push('preparar'),
    encerrarOsDoApp: () => passos.push('encerrar-os-do-app')
  }
  const servico = {
    encerrarTodos: async () => {
      passos.push('encerrar-servico')
      return opcoes.encerrarTodos ? opcoes.encerrarTodos() : 2
    }
  }
  const saida = criarSaida({
    terminais: () => (opcoes.semTerminais ? null : terminais),
    servico: () => (opcoes.semServico ? null : servico),
    sairDoApp: () => passos.push('sair'),
    relancar: () => passos.push('relancar')
  })
  return { saida, passos }
}

describe('saída do app (Decisão 96, M9)', () => {
  it('manter: marca e sai; os terminais do serviço seguem (nenhum encerrarTodos)', async () => {
    const { saida, passos } = montar()
    await saida.sair('manter')
    expect(passos).toEqual(['preparar', 'encerrar-os-do-app', 'sair'])
    expect(saida.preparada()).toBe('manter')
  })

  it('encerrar: marca, encerra no serviço, encerra os de dentro do app e sai', async () => {
    const { saida, passos } = montar()
    await saida.sair('encerrar')
    expect(passos).toEqual(['preparar', 'encerrar-servico', 'encerrar-os-do-app', 'sair'])
  })

  it('reiniciar: manter e relançar antes de sair (D-006 (a), "Reiniciar o Houdini")', async () => {
    const { saida, passos } = montar()
    await saida.sair('manter', 'reabrir')
    expect(passos).toEqual(['preparar', 'encerrar-os-do-app', 'relancar', 'sair'])
  })

  it('manter espera os comandos com efeito em curso antes de preparar e sair (Decisão 99, onda 2); encerrar não espera', async () => {
    const passos: string[] = []
    let terminar: (ok: boolean) => void = () => undefined
    const pedidos: number[] = []
    const terminais = {
      prepararSaida: () => passos.push('preparar'),
      encerrarOsDoApp: () => passos.push('encerrar-os-do-app'),
      esperarComandosComEfeito: (ms: number) => {
        pedidos.push(ms)
        passos.push('esperar-comandos')
        return new Promise<boolean>((r) => (terminar = r))
      }
    }
    const logs: string[] = []
    const saida = criarSaida({ terminais: () => terminais, servico: () => null, sairDoApp: () => passos.push('sair'), relancar: () => passos.push('relancar'), log: (m) => logs.push(m) })
    const saindo = saida.sair('manter', 'reabrir')
    await new Promise((r) => setTimeout(r, 0))
    expect(passos).toEqual(['esperar-comandos'])
    expect(pedidos).toEqual([10_000])
    terminar(false)
    await saindo
    expect(passos).toEqual(['esperar-comandos', 'preparar', 'encerrar-os-do-app', 'relancar', 'sair'])
    expect(logs.join('\n')).toMatch(/ainda em curso/)

    const outra = { ...terminais, esperarComandosComEfeito: async () => (passos.push('nao-devia'), true) }
    const encerrando = criarSaida({ terminais: () => outra, servico: () => null, sairDoApp: () => undefined, relancar: () => undefined })
    passos.length = 0
    await encerrando.sair('encerrar')
    expect(passos).toEqual(['preparar', 'encerrar-os-do-app'])
  })

  it('instalar (U3, Decisão 110): espera os comandos, prepara manter e dispara o instalador; nada encerra, nada relança (AT-A08)', async () => {
    const passos: string[] = []
    const terminais = {
      prepararSaida: () => passos.push('preparar'),
      encerrarOsDoApp: () => passos.push('encerrar-os-do-app'),
      esperarComandosComEfeito: async () => (passos.push('esperar-comandos'), true),
      desfazerSaida: () => passos.push('desfazer')
    }
    const saida = criarSaida({
      terminais: () => terminais,
      servico: () => ({ encerrarTodos: async () => (passos.push('encerrar-servico'), 0) }),
      sairDoApp: () => passos.push('sair'),
      relancar: () => passos.push('relancar'),
      instalar: () => (passos.push('instalar'), true)
    })
    expect(await saida.sair('manter', 'instalar')).toBe(true)
    expect(passos).toEqual(['esperar-comandos', 'preparar', 'instalar'])
    expect(saida.preparada()).toBe('manter')
    // O before-quit que vem depois (o updater chama app.quit()) acha a saída preparada e não refaz nada.
    saida.prepararSaida('manter')
    expect(passos).toEqual(['esperar-comandos', 'preparar', 'instalar'])
  })

  it('o instalador não dispara: a saída é desfeita, o app não sai, e um sair depois funciona (AT-A12)', async () => {
    const passos: string[] = []
    const logs: string[] = []
    const terminais = {
      prepararSaida: () => passos.push('preparar'),
      encerrarOsDoApp: () => passos.push('encerrar-os-do-app'),
      desfazerSaida: () => passos.push('desfazer')
    }
    const saida = criarSaida({ terminais: () => terminais, servico: () => null, sairDoApp: () => passos.push('sair'), relancar: () => passos.push('relancar'), instalar: () => false, log: (m) => logs.push(m) })
    expect(await saida.sair('manter', 'instalar')).toBe(false)
    expect(passos).toEqual(['preparar', 'desfazer'])
    expect(saida.preparada()).toBeNull()
    expect(logs.join(' | ')).toMatch(/instalador não iniciou/)
    passos.length = 0
    expect(await saida.sair('manter', 'reabrir')).toBe(true)
    expect(passos).toEqual(['preparar', 'encerrar-os-do-app', 'relancar', 'sair'])
    // Sem quem instale, o desfecho instalar também não sai.
    const semInstalar = criarSaida({ terminais: () => null, servico: () => null, sairDoApp: () => passos.push('nao-devia'), relancar: () => undefined })
    expect(await semInstalar.sair('manter', 'instalar')).toBe(false)
    expect(passos).not.toContain('nao-devia')
  })

  it('instalar com outra saída já em curso: não dispara o instalador e devolve falso; emCurso diz que há saída (revisão, achado 3)', async () => {
    const passos: string[] = []
    let terminar: (ok: boolean) => void = () => undefined
    const terminais = {
      prepararSaida: () => passos.push('preparar'),
      encerrarOsDoApp: () => passos.push('encerrar-os-do-app'),
      esperarComandosComEfeito: () => new Promise<boolean>((r) => (terminar = r)),
      desfazerSaida: () => passos.push('desfazer')
    }
    const saida = criarSaida({ terminais: () => terminais, servico: () => null, sairDoApp: () => passos.push('sair'), relancar: () => passos.push('relancar'), instalar: () => (passos.push('instalar'), true) })
    expect(saida.emCurso()).toBe(false)
    const reiniciando = saida.sair('manter', 'reabrir')
    expect(saida.emCurso()).toBe(true)
    expect(await saida.sair('manter', 'instalar')).toBe(false)
    expect(passos).not.toContain('instalar')
    terminar(true)
    await reiniciando
    expect(passos).toEqual(['preparar', 'encerrar-os-do-app', 'relancar', 'sair'])
    expect(saida.emCurso()).toBe(true)
  })

  it('o serviço não confirma o encerramento: sai assim mesmo, com as sessões marcadas', async () => {
    const { saida, passos } = montar({ encerrarTodos: () => Promise.reject(new Error('o serviço não respondeu')) })
    await saida.sair('encerrar')
    expect(passos).toEqual(['preparar', 'encerrar-servico', 'encerrar-os-do-app', 'sair'])
  })

  it('a primeira preparação vale: o before-quit depois de um "Sair" não muda o modo nem marca de novo', async () => {
    const { saida, passos } = montar()
    await saida.sair('encerrar')
    saida.prepararSaida('manter')
    expect(saida.preparada()).toBe('encerrar')
    expect(passos.filter((p) => p === 'preparar')).toHaveLength(1)
  })

  it('o contrato da U3: preparar sem sair não encerra nada', () => {
    const { saida, passos } = montar()
    saida.prepararSaida('manter')
    expect(passos).toEqual(['preparar'])
  })

  it('"Sair" com o serviço sem contato pergunta antes; desistir não sai nem marca nada (item 5)', async () => {
    const passos: string[] = []
    const perguntas: string[] = []
    let resposta = false
    const saida = criarSaida({
      terminais: () => ({ prepararSaida: () => passos.push('preparar'), encerrarOsDoApp: () => passos.push('encerrar-os-do-app') }),
      servico: () => null,
      semContato: () => 'o processo do serviço (pid 9) está vivo e o pipe dele não responde',
      confirmar: async (mensagem) => {
        perguntas.push(mensagem)
        return resposta
      },
      sairDoApp: () => passos.push('sair'),
      relancar: () => passos.push('relancar')
    })
    expect(await saida.sair('encerrar')).toBe(false)
    expect(perguntas).toEqual(['Os agentes que rodam no serviço de terminais não serão encerrados.'])
    expect(passos).toEqual([])
    expect(saida.preparada()).toBeNull()
    resposta = true
    expect(await saida.sair('encerrar')).toBe(true)
    expect(passos).toEqual(['preparar', 'encerrar-os-do-app', 'sair'])
    // Manter não precisa perguntar: ninguém seria encerrado de qualquer jeito.
  })

  it('o serviço não confirma o encerramento: avisa antes de sair', async () => {
    const avisos: string[] = []
    const passos: string[] = []
    const saida = criarSaida({
      terminais: () => null,
      servico: () => ({ encerrarTodos: () => Promise.reject(new Error('o serviço não respondeu a "encerrarTodos" em 5 s')) }),
      avisar: async (mensagem) => void avisos.push(mensagem),
      sairDoApp: () => passos.push('sair'),
      relancar: () => undefined
    })
    await saida.sair('encerrar')
    expect(avisos).toEqual(['O serviço de terminais não confirmou o encerramento dos agentes.'])
    expect(passos).toEqual(['sair'])
  })

  it('sair duas vezes não faz a saída duas vezes; sem sessões nem serviço, só sai', async () => {
    const { saida, passos } = montar({ semTerminais: true, semServico: true })
    await Promise.all([saida.sair('encerrar'), saida.sair('encerrar')])
    expect(passos).toEqual(['sair'])
  })
})

describe('"Sair" durante a troca de serviço (U4, revisão final A4)', () => {
  it('espera a troca terminar e só então decide o que encerrar: o serviço de depois dela, com a pergunta de sempre', async () => {
    const passos: string[] = []
    let terminarTroca: () => void = () => undefined
    let servicoDeAgora: 'nenhum' | 'novo' = 'nenhum'
    const saida = criarSaida({
      terminais: () => ({ prepararSaida: () => passos.push('preparar'), encerrarOsDoApp: () => passos.push('encerrar-os-do-app') }),
      servico: () => {
        passos.push(`servico:${servicoDeAgora}`)
        return servicoDeAgora === 'novo' ? { encerrarTodos: async () => (passos.push('encerrar-servico-novo'), 1) } : null
      },
      esperarTroca: () =>
        new Promise<void>((r) => {
          passos.push('esperar-troca')
          terminarTroca = r
        }),
      sairDoApp: () => passos.push('sair'),
      relancar: () => passos.push('relancar')
    })
    const saindo = saida.sair('encerrar')
    await new Promise((r) => setTimeout(r, 10))
    expect(passos).toEqual(['esperar-troca'])
    expect(saida.emCurso()).toBe(true)
    // Outra saída no meio não dispara nada.
    expect(await saida.sair('manter', 'instalar')).toBe(false)
    servicoDeAgora = 'novo'
    terminarTroca()
    expect(await saindo).toBe(true)
    expect(passos).toEqual(['esperar-troca', 'servico:novo', 'preparar', 'encerrar-servico-novo', 'encerrar-os-do-app', 'sair'])
  })

  it('manter (reiniciar, atualizar) não espera a troca', async () => {
    let esperou = false
    const saida = criarSaida({ terminais: () => null, servico: () => null, esperarTroca: async () => void (esperou = true), sairDoApp: () => undefined, relancar: () => undefined })
    await saida.sair('manter', 'reabrir')
    expect(esperou).toBe(false)
  })
})
