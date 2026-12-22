import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PAINEL_PADRAO, SECOES_DO_PAINEL } from '@shared/protocolo'
import { ESCRITORIO_PADRAO } from '@shared/escritorio'
import { LIMITE_DE_FIXADAS, LIMITE_DE_RECOLHIDOS, LIMITE_DE_VISTAS, criarGuarda, validarEscritorio, validarKanbanProjeto, validarPreferencias, validarSemprePermitidos, validarTerminal } from './preferencias'
import { AVISO_DESFEITO } from './computer/estadoEmDisco'
import { criarMotor } from './estado'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const pasta = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-guarda-'))
  pastas.push(p)
  return p
}

describe('lista lateral nas preferências', () => {
  it('começa com as inativas recolhidas e nenhum projeto recolhido; recusa valor estranho', () => {
    const recolhida = { inativasAbertas: false, projetosRecolhidos: [], orquestradoresRecolhidos: [], fixadas: [] }
    expect(validarPreferencias(undefined).lista).toEqual(recolhida)
    expect(validarPreferencias({ tela: 'quadro' }).lista).toEqual(recolhida)
    expect(validarPreferencias({ lista: { inativasAbertas: 'sim', projetosRecolhidos: 'orquestrador' } }).lista).toEqual(recolhida)
    expect(validarPreferencias({ lista: { inativasAbertas: true, projetosRecolhidos: ['a', 7, '', 'a', 'x'.repeat(201), 'b'] } }).lista).toEqual({
      ...recolhida,
      inativasAbertas: true,
      projetosRecolhidos: ['a', 'b']
    })
  })

  it('migra o filtro antigo: "todas" abre a seção das inativas, "ativas" e valor estranho deixam recolhida', () => {
    expect(validarPreferencias({ filtroDaLista: 'todas' }).lista.inativasAbertas).toBe(true)
    expect(validarPreferencias({ filtroDaLista: 'ativas' }).lista.inativasAbertas).toBe(false)
    expect(validarPreferencias({ filtroDaLista: 'qualquer' }).lista.inativasAbertas).toBe(false)
    // O valor novo, quando existe, vale mais que o antigo.
    expect(validarPreferencias({ filtroDaLista: 'todas', lista: { inativasAbertas: false } }).lista.inativasAbertas).toBe(false)
    expect(validarPreferencias({ filtroDaLista: 'todas' })).not.toHaveProperty('filtroDaLista')
  })

  it('guarda os orquestradores recolhidos e as fixadas, sem repetir nem aceitar lixo', () => {
    const lista = validarPreferencias({ lista: { orquestradoresRecolhidos: ['T-1', 'T-1', 3, '', 'T-2'], fixadas: ['T-9', null, 'T-3', 'T-9'] } }).lista
    expect(lista.orquestradoresRecolhidos).toEqual(['T-1', 'T-2'])
    // A ordem é a de quando foram fixadas: o grupo "Fixadas" não pula de lugar.
    expect(lista.fixadas).toEqual(['T-9', 'T-3'])
    expect(validarPreferencias({ lista: { fixadas: 'T-1', orquestradoresRecolhidos: {} } }).lista).toMatchObject({ fixadas: [], orquestradoresRecolhidos: [] })
  })

  it('limita as fixadas: saem as fixadas há mais tempo', () => {
    const muitas = Array.from({ length: LIMITE_DE_FIXADAS + 5 }, (_, i) => `T-${i}`)
    const lista = validarPreferencias({ lista: { fixadas: muitas } }).lista
    expect(lista.fixadas).toHaveLength(LIMITE_DE_FIXADAS)
    expect(lista.fixadas[0]).toBe('T-5')
  })

  it('limita a lista de projetos recolhidos', () => {
    const muitos = Array.from({ length: LIMITE_DE_RECOLHIDOS + 20 }, (_, i) => `p${i}`)
    const lista = validarPreferencias({ lista: { inativasAbertas: false, projetosRecolhidos: muitos } }).lista
    expect(lista.projetosRecolhidos).toHaveLength(LIMITE_DE_RECOLHIDOS)
    expect(lista.projetosRecolhidos.at(-1)).toBe(`p${LIMITE_DE_RECOLHIDOS + 19}`)
  })

  it('a escolha sobrevive a reabrir o app', () => {
    const dados = pasta()
    criarGuarda(dados).salvarPreferencias({ tela: 'conversas', sessao: null, task: null, lista: { inativasAbertas: true, projetosRecolhidos: ['orquestrador'], orquestradoresRecolhidos: ['T-1'], fixadas: ['T-2'] } })
    expect(criarGuarda(dados).preferencias().lista).toEqual({ inativasAbertas: true, projetosRecolhidos: ['orquestrador'], orquestradoresRecolhidos: ['T-1'], fixadas: ['T-2'] })
  })

  it('arquivo gravado pela versão anterior (só com filtroDaLista) abre com a seção das inativas no estado de antes', () => {
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, preferencias: { tela: 'quadro', sessao: null, task: null, filtroDaLista: 'todas' } }))
    expect(criarGuarda(dados).preferencias()).toEqual({
      tela: 'quadro',
      sessao: null,
      task: null,
      lista: { inativasAbertas: true, projetosRecolhidos: [], orquestradoresRecolhidos: [], fixadas: [] },
      painel: PAINEL_PADRAO,
      // Sem vista guardada nem vista padrão: as sessões do app abrem no terminal, e o painel lateral vem aberto.
      vistas: {},
      vistaPadrao: 'terminal',
      painelAberto: true,
      // Nenhum projeto escolhido ainda na aba Kanban.
      kanbanProjeto: null
    })
  })
})

describe('seções do painel da task nas preferências', () => {
  it('começa com Agora, Pedido e Ações no computador abertas e o resto (Estratégia e Consumo inclusive) recolhido', () => {
    expect(validarPreferencias(undefined).painel).toEqual({
      agora: true,
      estrategia: false,
      pedido: true,
      consumo: false,
      workers: false,
      respondidas: false,
      eventos: false,
      computer: true
    })
  })

  it('"Esperando você" não é seção recolhível: não há como guardá-la fechada', () => {
    expect(SECOES_DO_PAINEL).not.toContain('esperando')
    expect(validarPreferencias({ painel: { esperando: false } }).painel).toEqual(PAINEL_PADRAO)
  })

  it('guarda o que o Marcus escolheu e devolve ao padrão a seção que falta ou vem estranha', () => {
    const painel = validarPreferencias({ painel: { pedido: false, eventos: true, workers: 'sim', consumo: 1, outra: true } }).painel
    expect(painel).toEqual({ ...PAINEL_PADRAO, pedido: false, eventos: true })
    expect(painel).not.toHaveProperty('outra')
    expect(validarPreferencias({ painel: 'aberto' }).painel).toEqual(PAINEL_PADRAO)
  })

  it('a escolha sobrevive a reabrir o app', () => {
    const dados = pasta()
    const painel = { ...PAINEL_PADRAO, agora: false, workers: true, eventos: true }
    criarGuarda(dados).salvarPreferencias({ tela: 'conversas', sessao: null, task: 'T-1', lista: {}, painel })
    expect(criarGuarda(dados).preferencias().painel).toEqual(painel)
  })

  it('arquivo de antes desta versão (sem painel) abre com o padrão', () => {
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, preferencias: { tela: 'conversas', sessao: null, task: null, lista: {} } }))
    expect(criarGuarda(dados).preferencias().painel).toEqual(PAINEL_PADRAO)
  })
})

describe('guarda do orquestrador.json', () => {
  it('projeto adicionado sobrevive a reabrir o app (AT-S02)', () => {
    const dados = pasta()
    const guarda = criarGuarda(dados)
    // As skills liberadas no projeto (P-4) vão junto: o que o Marcus editou na tela Projetos vale depois de reabrir.
    const projeto = { id: 'P-0000000a', nome: 'teste-orq', caminho: 'D:\\teste-orq', adicionadoEm: '2026-11-23T12:00:00.000Z', skillsLiberadas: ['hyperframes', 'logo-design'] }
    expect(guarda.salvarProjetos([projeto])).toBe(true)
    expect(criarGuarda(dados).projetos()).toEqual([projeto])
  })

  it('lista no formato mais antigo, sem origem, vira projetos do app com o mesmo id (AT-R12)', () => {
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, projetos: [{ id: 'r1', nome: 'orquestrador', caminho: 'C:\\orquestrador' }, { lixo: true }] }))
    expect(criarGuarda(dados).projetos()).toEqual([{ id: 'r1', nome: 'orquestrador', caminho: 'C:\\orquestrador', adicionadoEm: '', skillsLiberadas: [] }])
  })

  it('gravação comum depois da atualização: somem os campos antigos, os ids e o resto ficam iguais (AT-R11)', () => {
    const dados = pasta()
    const arquivo = join(dados, 'orquestrador.json')
    // O formato de 21/12, com ids fictícios: projeto com a origem antiga, projeto do app, e as duas listas antigas.
    const antigo = {
      v: 1,
      janela: { width: 1280, height: 800, maximizada: false },
      projetos: [
        { id: '0f0e0d0c-0b0a-4908-8706-050403020101', nome: 'loja', caminho: 'C:\\Projetos\\loja', origem: 'orca', orcaId: '0f0e0d0c-0b0a-4908-8706-050403020101', adicionadoEm: '', skillsLiberadas: ['logo-design'], logo: 'C:\\Projetos\\loja\\marca.png' },
        { id: 'P-0000000b', nome: 'pasta', caminho: 'D:\\pasta', origem: 'app', orcaId: null, adicionadoEm: '2026-12-01T10:00:00.000Z', skillsLiberadas: [] }
      ],
      projetosRemovidos: [],
      trazidasDoOrca: []
    }
    writeFileSync(arquivo, JSON.stringify(antigo))
    const guarda = criarGuarda(dados)
    // Qualquer preferência que o Marcus mude grava o arquivo inteiro.
    guarda.salvarPreferencias({ ...guarda.preferencias(), tela: 'quadro' })
    const gravado = JSON.parse(readFileSync(arquivo, 'utf8'))
    for (const campo of ['projetosRemovidos', 'trazidasDoOrca']) expect(gravado).not.toHaveProperty(campo)
    for (const p of gravado.projetos) {
      expect(p).not.toHaveProperty('origem')
      expect(p).not.toHaveProperty('orcaId')
    }
    expect(gravado.projetos).toEqual(antigo.projetos.map(({ origem: _o, orcaId: _i, ...resto }) => resto))
    expect(gravado.janela).toEqual(antigo.janela)
    expect(gravado.preferencias.tela).toBe('quadro')
  })

  it('sem mudança pedida pelo Marcus, o motor não grava a lista: alguns ciclos de 60 s e zero gravações (AT-R11)', async () => {
    const dados = pasta()
    const arquivo = join(dados, 'orquestrador.json')
    const projetos = [
      { id: '0f0e0d0c-0b0a-4908-8706-050403020101', nome: 'loja', caminho: pasta(), origem: 'orca', orcaId: '0f0e0d0c-0b0a-4908-8706-050403020101', adicionadoEm: '', skillsLiberadas: [] },
      { id: 'P-0000000b', nome: 'pasta', caminho: pasta(), origem: 'app', orcaId: null, adicionadoEm: '2026-12-01T10:00:00.000Z', skillsLiberadas: [] }
    ]
    writeFileSync(arquivo, JSON.stringify({ v: 1, projetos, projetosRemovidos: [], trazidasDoOrca: [] }))
    const antes = readFileSync(arquivo)
    const guarda = criarGuarda(dados)
    let gravacoes = 0
    let tempo = 1_000_000
    const motor = criarMotor({
      raizDoRepo: resolve(__dirname, '..', '..', '..'),
      janelaVisivel: () => true,
      janelaEmFoco: () => false,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: {
        ler: guarda.projetos,
        gravar: (p) => {
          gravacoes += 1
          return guarda.salvarProjetos(p)
        }
      },
      agora: () => tempo
    })
    try {
      for (let i = 0; i < 4; i++) {
        tempo += 61_000
        await motor.ciclo()
      }
      expect(motor.estado().projetos.map((p) => p.id)).toEqual(projetos.map((p) => p.id))
    } finally {
      motor.parar()
    }
    expect(gravacoes).toBe(0)
    expect(readFileSync(arquivo).equals(antes)).toBe(true)
  })
  it('projeto gravado antes das skills por projeto ganha o valor inicial; gravado de novo, o campo fica no arquivo (P-4, D-002)', () => {
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, projetos: [{ id: 'r-hub', nome: 'axion-hub', caminho: 'C:/axion-hub', adicionadoEm: '' }] }))
    const guarda = criarGuarda(dados)
    const DO_AXION = ['dominio-db', 'dominio-instrutor', 'dominio-sistema', 'escala-trabalho', 'reforma-tributaria', 'orcamento']
    expect(guarda.projetos()[0].skillsLiberadas).toEqual(DO_AXION)
    // O Marcus esconde uma: a lista é gravada e a leitura seguinte não volta ao valor inicial.
    guarda.salvarProjetos([{ ...guarda.projetos()[0], skillsLiberadas: DO_AXION.filter((s) => s !== 'orcamento') }])
    const noDisco = JSON.parse(readFileSync(join(dados, 'orquestrador.json'), 'utf8')) as { projetos: { skillsLiberadas: string[] }[] }
    expect(noDisco.projetos[0].skillsLiberadas).toEqual(DO_AXION.filter((s) => s !== 'orcamento'))
    expect(criarGuarda(dados).projetos()[0].skillsLiberadas).toEqual(DO_AXION.filter((s) => s !== 'orcamento'))
  })

})

describe('onde os terminais rodam (M10)', () => {
  it('o padrão é o serviço; arquivo de antes desta versão e valor estranho também', () => {
    expect(validarTerminal(undefined).ondeRodam).toBe('servico')
    expect(validarTerminal({ limiteDeWorkers: 4 }).ondeRodam).toBe('servico')
    expect(validarTerminal({ ondeRodam: 'nuvem' }).ondeRodam).toBe('servico')
    expect(validarTerminal({ ondeRodam: 'app' }).ondeRodam).toBe('app')
  })

  it('a troca pela bandeja grava e sobrevive a reabrir, sem mexer no resto do terminal', () => {
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, terminal: { limiteDeWorkers: 3, argumentosDoAgente: ['--verbose'] } }))
    const guarda = criarGuarda(dados)
    expect(guarda.terminal().ondeRodam).toBe('servico')
    expect(guarda.salvarOndeRodam('app')).toBe(true)
    expect(criarGuarda(dados).terminal()).toMatchObject({ ondeRodam: 'app', limiteDeWorkers: 3, argumentosDoAgente: ['--verbose'] })
  })
})

describe('painel lateral e vista padrão (Ajustes)', () => {
  it('arquivo antigo, sem os campos, abre com o painel aberto e as sessões no terminal; valor estranho volta ao padrão', () => {
    expect(validarPreferencias({})).toMatchObject({ painelAberto: true, vistaPadrao: 'terminal' })
    expect(validarPreferencias({ painelAberto: 'não', vistaPadrao: 'tela' })).toMatchObject({ painelAberto: true, vistaPadrao: 'terminal' })
  })

  it('o painel recolhido e a vista padrão no chat sobrevivem a reabrir o app', () => {
    const dados = pasta()
    criarGuarda(dados).salvarPreferencias({ tela: 'conversas', sessao: null, task: null, lista: {}, painel: PAINEL_PADRAO, painelAberto: false, vistaPadrao: 'chat' })
    expect(criarGuarda(dados).preferencias()).toMatchObject({ painelAberto: false, vistaPadrao: 'chat' })
  })
})

describe('aba Kanban nas preferências (Decisões 117 e 121)', () => {
  it("tela 'kanban' volta 'kanban'; tela desconhecida volta a Conversas", () => {
    expect(validarPreferencias({ tela: 'kanban' }).tela).toBe('kanban')
    expect(validarPreferencias({ tela: 'tabuleiro' }).tela).toBe('conversas')
  })

  it('kanbanProjeto válido é mantido; com quebra de linha, tabulação, 1001 caracteres, vazio ou número vira nulo', () => {
    expect(validarPreferencias({ kanbanProjeto: 'C:\\Projetos\\orquestrador' }).kanbanProjeto).toBe('C:\\Projetos\\orquestrador')
    expect(validarKanbanProjeto(`C:\\${'x'.repeat(997)}`)).toHaveLength(1000)
    for (const valor of ['C:\\a\nb', 'C:\\a\tb', 'C:\\a\rb', 'x'.repeat(1001), '', 42, null, ['C:\\x']]) {
      expect(validarPreferencias({ kanbanProjeto: valor }).kanbanProjeto).toBeNull()
    }
  })

  it('arquivo antigo, sem o campo, dá nulo; a escolha e a aba sobrevivem a reabrir o app (AT-K05)', () => {
    expect(validarPreferencias({}).kanbanProjeto).toBeNull()
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, preferencias: { tela: 'quadro' } }))
    expect(criarGuarda(dados).preferencias()).toMatchObject({ tela: 'quadro', kanbanProjeto: null })
    criarGuarda(dados).salvarPreferencias({ tela: 'kanban', sessao: null, task: null, lista: {}, painel: PAINEL_PADRAO, kanbanProjeto: 'C:\\Projetos\\houdini' })
    expect(criarGuarda(dados).preferencias()).toMatchObject({ tela: 'kanban', kanbanProjeto: 'C:\\Projetos\\houdini' })
  })
})

describe('vista do centro por sessão do app', () => {
  it('arquivo antigo, sem o campo, não tem vista por sessão; só ids de terminal e os dois valores ficam', () => {
    expect(validarPreferencias({}).vistas).toEqual({})
    expect(validarPreferencias({ vistas: ['T-1'] }).vistas).toEqual({})
    expect(validarPreferencias({ vistas: { 'T-0000000a': 'terminal', 'T-0000000b': 'chat', 'T-0000000c': 'tela', '../x': 'terminal' } }).vistas).toEqual({
      'T-0000000a': 'terminal',
      'T-0000000b': 'chat'
    })
  })

  it('passou do limite, ficam as escolhidas por último', () => {
    const muitas = Object.fromEntries(Array.from({ length: LIMITE_DE_VISTAS + 5 }, (_, i) => [`T-${i}`, 'terminal']))
    const vistas = validarPreferencias({ vistas: muitas }).vistas ?? {}
    expect(Object.keys(vistas)).toHaveLength(LIMITE_DE_VISTAS)
    expect(vistas[`T-${LIMITE_DE_VISTAS + 4}`]).toBe('terminal')
    expect(vistas['T-0']).toBeUndefined()
  })
})

describe('modo escritório (Decisões 131 e 132)', () => {
  const hash = 'a'.repeat(64)

  it('orquestrador.json sem a chave, e sem arquivo, dá o padrão: modo desligado', () => {
    expect(ESCRITORIO_PADRAO).toEqual({ ligado: false, pessoa: null, pastaBase: null, pcPreparado: null })
    expect(criarGuarda(pasta()).escritorio()).toEqual(ESCRITORIO_PADRAO)
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, terminal: { limiteDeWorkers: 3 } }))
    expect(criarGuarda(dados).escritorio()).toEqual(ESCRITORIO_PADRAO)
    expect(validarEscritorio(undefined)).toEqual(ESCRITORIO_PADRAO)
    expect(validarEscritorio('ligado')).toEqual(ESCRITORIO_PADRAO)
  })

  it('valor estranho em cada campo vira o padrão daquele campo; ligado só com true literal', () => {
    expect(validarEscritorio({ ligado: 'true', pessoa: 'Ana', pastaBase: 'Z:\\projetos' })).toEqual({ ligado: false, pessoa: 'Ana', pastaBase: 'Z:\\projetos', pcPreparado: null })
    expect(validarEscritorio({ ligado: 1 }).ligado).toBe(false)
    expect(validarEscritorio({ ligado: true }).ligado).toBe(true)
    for (const pessoa of ['', 'a\nb', 'tab\taqui', 'x'.repeat(81), 7, null]) expect(validarEscritorio({ pessoa }).pessoa).toBeNull()
    expect(validarEscritorio({ pessoa: 'x'.repeat(80) }).pessoa).toBe('x'.repeat(80))
    // U1: a mesma regra da pergunta do primeiro uso (Decisão 144).
    for (const pessoa of ['a/b', 'CON', 'teste.', ' Ana', 'a(b)']) expect(validarEscritorio({ pessoa }).pessoa).toBeNull()
    expect(validarEscritorio({ pessoa: 'José Teste' }).pessoa).toBe('José Teste')
    for (const pastaBase of ['projetos', '\\\\servidor\\projetos', 'Z:/projetos', `Z:\\${'p'.repeat(198)}`, 'Z:\\a\nb', 3]) expect(validarEscritorio({ pastaBase }).pastaBase).toBeNull()
    expect(validarEscritorio({ pastaBase: 'Z:\\' }).pastaBase).toBe('Z:\\')
    expect(validarEscritorio({ pastaBase: `Z:\\${'p'.repeat(197)}` }).pastaBase).toHaveLength(200)
  })

  it('pcPreparado só com versão inteira ≥ 1, hash de 64 hex minúsculos e "em" texto', () => {
    const certo = { versao: 1, hash, em: '2026-12-02T10:00:00.000Z' }
    expect(validarEscritorio({ pcPreparado: certo }).pcPreparado).toEqual(certo)
    expect(validarEscritorio({ pcPreparado: { ...certo, extra: 1 } }).pcPreparado).toEqual(certo)
    for (const estranho of [{ ...certo, versao: 0 }, { ...certo, versao: 1.5 }, { ...certo, versao: '1' }, { ...certo, hash: 'A'.repeat(64) }, { ...certo, hash: 'a'.repeat(63) }, { ...certo, em: 5 }, 'sim', 42])
      expect(validarEscritorio({ pcPreparado: estranho }).pcPreparado).toBeNull()
  })

  it('salvarEscritorio grava só o que mudou, revalida e sobrevive a reabrir sem mexer no resto', () => {
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, terminal: { ondeRodam: 'app' } }))
    const guarda = criarGuarda(dados)
    expect(guarda.salvarEscritorio({ ligado: true })).toBe(true)
    expect(guarda.salvarEscritorio({ pessoa: 'Ana', pastaBase: 'Z:\\projetos' })).toBe(true)
    expect(guarda.escritorio()).toEqual({ ligado: true, pessoa: 'Ana', pastaBase: 'Z:\\projetos', pcPreparado: null })
    // Valor estranho na mudança vira o padrão do campo; o resto fica.
    expect(guarda.salvarEscritorio({ pastaBase: 'projetos' })).toBe(true)
    const reaberta = criarGuarda(dados)
    expect(reaberta.escritorio()).toEqual({ ligado: true, pessoa: 'Ana', pastaBase: null, pcPreparado: null })
    expect(reaberta.terminal().ondeRodam).toBe('app')
    // Desligar mantém pessoa e pasta (Decisão 131).
    expect(reaberta.salvarEscritorio({ ligado: false })).toBe(true)
    expect(criarGuarda(dados).escritorio()).toMatchObject({ ligado: false, pessoa: 'Ana' })
    expect(JSON.parse(readFileSync(join(dados, 'orquestrador.json'), 'utf8')).escritorio.ligado).toBe(false)
  })
})

describe('abrir com o Windows nas preferências (T7, Decisão 140)', () => {
  it('nulo (automático) por padrão e em arquivo antigo; desmarcar grava false e sobrevive a reabrir; marcar volta a nulo', () => {
    const dados = pasta()
    writeFileSync(join(dados, 'orquestrador.json'), JSON.stringify({ v: 1, projetos: [] }))
    const guarda = criarGuarda(dados)
    expect(guarda.abrirComOWindows()).toBeNull()
    expect(guarda.salvarAbrirComOWindows(false)).toBe(true)
    expect(criarGuarda(dados).abrirComOWindows()).toBe(false)
    expect(criarGuarda(dados).salvarAbrirComOWindows(true)).toBe(true)
    expect(criarGuarda(dados).abrirComOWindows()).toBeNull()
  })

  it('a tela Tarefas é uma tela válida para lembrar', () => {
    expect(validarPreferencias({ tela: 'tarefas' }).tela).toBe('tarefas')
  })
})

describe('computer use nas preferências (C6, Decisão 147)', () => {
  it('a seção "Ações no computador" do painel vem ligada em arquivo de antes desta versão', () => {
    expect(SECOES_DO_PAINEL).toContain('computer')
    expect(validarPreferencias({ painel: { agora: true } }).painel.computer).toBe(true)
  })

  it('Sempre permitir validado com o travas.mjs: sem lista negada, sem protegidos, remoto só com título, sem repetir', () => {
    expect(
      validarSemprePermitidos([
        { executavel: 'CalculatorApp.exe', nome: 'Calculadora' },
        { executavel: 'calculatorapp', nome: 'De novo' },
        { executavel: 'cmd', nome: 'Prompt' },
        { executavel: 'Houdini', nome: 'Houdini' },
        { executavel: 'mstsc', nome: 'Remota sem título' },
        { executavel: 'mstsc|Domínio - Conexão', nome: 'Domínio' },
        { executavel: 'notepad|x', nome: 'não é remoto' },
        { executavel: 'excel', nome: 'x'.repeat(81) },
        'lixo',
        { nome: 'sem executável' }
      ])
    ).toEqual([
      { executavel: 'calculatorapp', nome: 'Calculadora' },
      { executavel: 'mstsc|dominio', nome: 'Domínio' },
      { executavel: 'excel', nome: 'excel' }
    ])
    expect(validarSemprePermitidos('calc')).toEqual([])
  })

  it('a lista sobrevive a reabrir; arquivo de antes desta versão abre com a lista vazia', () => {
    const dados = pasta()
    expect(criarGuarda(dados).semprePermitidos()).toEqual([])
    expect(criarGuarda(dados).salvarSemprePermitidos([{ executavel: 'calc', nome: 'Calculadora' }])).toBe(true)
    expect(criarGuarda(dados).semprePermitidos()).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
  })

  it('o vigia desfaz a mudança de fora só no appsSemprePermitidos, com log e aviso; a gravação do app não dispara', () => {
    const dados = pasta()
    const guarda = criarGuarda(dados)
    guarda.salvarSemprePermitidos([{ executavel: 'calc', nome: 'Calculadora' }])
    let conferir: () => void = () => undefined
    const log: string[] = []
    const avisos: string[] = []
    const parar = guarda.vigiarSemprePermitidos({
      log: (m) => log.push(m),
      notificar: (_t, c) => avisos.push(c),
      vigiar: (_pasta, nome, aoMudar) => {
        expect(nome).toBe('orquestrador.json')
        conferir = aoMudar
        return () => undefined
      }
    })
    guarda.salvarEscritorio({ ligado: false })
    conferir()
    expect(avisos).toEqual([])
    const arquivo = join(dados, 'orquestrador.json')
    const lido = JSON.parse(readFileSync(arquivo, 'utf8'))
    writeFileSync(arquivo, JSON.stringify({ ...lido, appsSemprePermitidos: [...lido.appsSemprePermitidos, { executavel: 'excel', nome: 'Excel' }], janela: { width: 1000, height: 700, maximizada: true } }))
    conferir()
    const depois = JSON.parse(readFileSync(arquivo, 'utf8'))
    expect(depois.appsSemprePermitidos).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
    // O resto do arquivo fica como estava no disco.
    expect(depois.janela).toEqual({ width: 1000, height: 700, maximizada: true })
    expect(avisos).toEqual([AVISO_DESFEITO])
    expect(log.some((l) => /mudou fora do Houdini/.test(l))).toBe(true)
    // Arquivo estragado volta inteiro da memória.
    writeFileSync(arquivo, '{ estragado')
    conferir()
    expect(JSON.parse(readFileSync(arquivo, 'utf8')).appsSemprePermitidos).toEqual([{ executavel: 'calc', nome: 'Calculadora' }])
    parar()
  })
})
