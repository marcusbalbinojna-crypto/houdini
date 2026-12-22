import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RESUMO_DA_TASK_CRIADA, criarAviso, criarDecisao, criarTask, lerAviso, proporTask, registrarConversa } from '../../../skill/orq/scripts/registro.mjs'
import type { Conversa, Estado, EstadoDaAtualizacao, EstadoDoServico, Projeto, Sessao } from '@shared/protocolo'
import type { Aviso } from './avisos'
import type { EntradaDoDiarioDosAvisos } from './terminais/diarioDosAvisos'
import { type DepsDoMotor, criarMotor } from './estado'
import { type EstadoNaTela, type MudancaDoEstado, juntarMudanca } from '@shared/partesDoEstado'
import { INTERVALO_DE_REAVISO_MS } from './registro/decisoes'
import { avisoDeGasto } from './registro/gasto'
import type { SessoesDoApp } from './terminais/sessoesDoApp'
import type { ServicoDeUso } from './uso/servico'
import type { UsoNoRetrato } from '@shared/uso'
import { Recusa } from './recusa'
import { ESCRITORIO_PADRAO, type Escritorio } from '@shared/escritorio'
import { estadoDaPessoa } from './escritorio/pasta'
import { validarEscritorio } from './preferencias'
import { AVISO_SEM_GIT } from './projetos/lista'

const raizDoRepo = resolve(__dirname, '..', '..', '..')
const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

/** O histórico de uma task como o painel o pede (`task.eventos`, S2 d): os eventos não vêm mais no cartão. */
type ComHistorico = { eventosDaTask(projetoId: string, task: string): { versao: string; eventos: { texto: string }[] } | null }
type CartaoComHistorico = { projetoId: string; id: string; historico: { quantos: number; versao: string } }
/**
 * Os eventos que o painel mostraria para este cartão: os do `eventosDaTask`, só quando a versão e a contagem do
 * `historico` do cartão batem com eles (o retrato foi refeito com a leitura nova). Cartão velho com leitura nova não
 * passa por novo: volta vazio.
 */
const historicoDe = (motor: ComHistorico, t: CartaoComHistorico) => {
  const lido = motor.eventosDaTask(t.projetoId, t.id)
  if (!lido || lido.versao !== t.historico.versao || lido.eventos.length !== t.historico.quantos) return []
  return lido.eventos
}
/** O `historico` do cartão é o da leitura do motor: mesma versão e mesma contagem. */
const conferirCartao = (motor: ComHistorico, t: CartaoComHistorico) => {
  const lido = motor.eventosDaTask(t.projetoId, t.id)
  expect(lido).not.toBeNull()
  expect(t.historico).toEqual({ quantos: lido?.eventos.length, versao: lido?.versao })
}

/** Sessão de um terminal do app, parada e com o papel de conversa. */
function sessaoDoApp(id: string, projetoId: string, pasta: string): Sessao {
  return { id, origem: 'app', papelNoApp: 'conversa', encerrada: false, claudeSessionId: null, estadoAproximado: false, agente: 'claude', tipo: 'terminal', estado: 'done', projetoId, projeto: 'projeto', workspace: 'p', worktreeId: `${projetoId}::${pasta}`, painel: null, titulo: 'app', ultimaMensagem: '', atualizadaEm: 1, desde: 1, terminal: null, aceitaEscrita: false, adormecida: false, fechada: false, vinculo: null, marca: null, pedido: null }
}

/** Terminais do app falsos: o teste troca as sessões entre um ciclo e outro e marca o motor, como os terminais fazem. */
function cenario(opcoes: { uso?: ServicoDeUso; desempenho?: DepsDoMotor['desempenho']; emissao?: DepsDoMotor['emissao'] } = {}) {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-motor-'))
  pastas.push(caminho)
  const projeto: Projeto = { id: 'r1', nome: 'projeto', caminho }
  let doApp: Sessao[] = []
  const digitados: [string, string][] = []
  const app = {
    sessoes: () => doApp.map((s) => ({ ...s })),
    atualizarAproximados: async () => false,
    atualizarSubagentes: () => false,
    entregarAvisosPendentes: async () => undefined,
    trabalhando: () => 0,
    digitarAviso: async (id: string, texto: string) => void digitados.push([id, texto])
  }
  let tempo = 1_000_000
  const emitidos: Estado[] = []
  /** O que de fato vai à tela: só o que mudou em cada envio (S2 b). */
  const mudancas: MudancaDoEstado[] = []
  const avisos: Aviso[] = []
  let emFoco = false
  let visivel = true
  let guardados: Projeto[] = [projeto]
  const motor = criarMotor({
    raizDoRepo,
    app: () => app as unknown as SessoesDoApp,
    janelaVisivel: () => visivel,
    janelaEmFoco: () => emFoco,
    emitirEstado: (e, m) => {
      emitidos.push(e)
      mudancas.push(structuredClone(m))
    },
    emitirConversa: () => undefined,
    notificar: (a) => avisos.push(a),
    projetosGuardados: { ler: () => guardados, gravar: (p) => (guardados = p) },
    uso: opcoes.uso,
    desempenho: opcoes.desempenho,
    emissao: opcoes.emissao,
    agora: () => tempo
  })
  const ciclo = async (ms = 2_100) => {
    tempo += ms
    await motor.ciclo()
  }
  return {
    projeto,
    motor,
    ciclo,
    emitidos,
    mudancas,
    avisos,
    digitados,
    /** Sessão do app neste projeto, no estado pedido. */
    sessao: (id: string, estado: Sessao['estado'], mudanca: Partial<Sessao> = {}): Sessao => ({ ...sessaoDoApp(id, 'r1', caminho), estado, ...mudanca }),
    /** Troca as sessões dos terminais do app e marca o motor, como os terminais fazem quando algo muda. */
    definir: (...lista: Sessao[]) => {
      doApp = lista
      motor.marcarApp()
    },
    focar: (v: boolean) => (emFoco = v),
    mostrar: (v: boolean) => (visivel = v),
    guardados: () => guardados
  }
}

describe('motor', () => {
  it('primeiro ciclo: lista as sessões dos terminais do app e os projetos da lista, e não notifica', async () => {
    const c = cenario()
    c.definir(c.sessao('T-00000001', 'done'), c.sessao('T-00000002', 'waiting'))
    await c.ciclo()
    const e = c.motor.estado()
    expect(e.terminaisDoApp).toBe(true)
    expect(e.projetos).toEqual([{ id: 'r1', nome: 'projeto', caminho: c.projeto.caminho, pastaExiste: true, git: false, skillsLiberadas: [], logo: null, origemDoLogo: null, logoEscolhido: false }])
    expect(e.sessoes.map((s) => [s.id, s.marca])).toEqual([
      ['T-00000002', 'pedido'],
      ['T-00000001', null]
    ])
    expect(c.avisos).toEqual([])
    expect(c.guardados().map((p) => p.id)).toEqual(['r1'])
  })

  it('tracker de uso: o tick chama o passo, o retrato leva o uso e o catálogo mudado refaz as ligações (Decisão 59)', async () => {
    const passos: boolean[] = []
    let catalogoMudou = 0
    let mudou = false
    let retrato: UsoNoRetrato = { cotas: [], semNode: false, tasks: {}, parado: false }
    const uso = {
      passo: (visivel: boolean) => passos.push(visivel),
      mudou: () => {
        const m = mudou
        mudou = false
        return m
      },
      retrato: () => retrato,
      catalogoMudou: () => (catalogoMudou += 1)
    } as unknown as ServicoDeUso
    const c = cenario({ uso })
    await c.ciclo()
    expect(passos).toEqual([true])
    expect(c.motor.estado().uso).toEqual(retrato)
    const enviados = c.emitidos.length
    retrato = { ...retrato, cotas: [{ provedor: 'codex', conta: 'codex:~/.codex', plano: 'team', lidaEm: 1, fonte: 'codex', origem: null, cincoHoras: { tipo: 'naoInformada', lidaEm: 1 }, semana: { tipo: 'naoInformada', lidaEm: 1 } }] }
    mudou = true
    await c.ciclo()
    expect(c.motor.estado().uso?.cotas).toHaveLength(1)
    expect(c.emitidos.length).toBe(enviados + 1)
    c.motor.marcarApp()
    expect(catalogoMudou).toBe(1)
  })

  it('a troca de estratégia lista executar-por-unidade com o rótulo', () => {
    const c = cenario()
    expect(c.motor.estado().estrategias).toContainEqual({ nome: 'executar-por-unidade', rotulo: 'Executar por unidade' })
  })

  it('notifica pedido novo só com a janela fora de foco; fim de turno nunca (SC7)', async () => {
    const c = cenario()
    c.definir(c.sessao('T-00000001', 'working'), c.sessao('T-00000002', 'working'))
    await c.ciclo()
    c.definir(c.sessao('T-00000001', 'done'), c.sessao('T-00000002', 'blocked'))
    await c.ciclo()
    expect(c.avisos.map((a) => [a.tipo, a.sessao])).toEqual([['pedido', 'T-00000002']])

    c.focar(true)
    c.definir(c.sessao('T-00000001', 'waiting'), c.sessao('T-00000002', 'blocked'))
    await c.ciclo()
    expect(c.avisos).toHaveLength(1)
  })

  it('decisão nova no registro notifica e marca o orquestrador; conversa sem task aparece antes', async () => {
    const c = cenario()
    registrarConversa(c.projeto.caminho, 'C-abc123', { agente: 'claude', origem: 'app', claudeSessionId: 'sess-orq' })
    c.definir(c.sessao('T-0000000a', 'working', { papelNoApp: 'orquestrador', claudeSessionId: 'sess-orq' }))
    await c.ciclo()
    expect(c.motor.estado().conversas.map((x) => [x.id, x.sessao])).toEqual([['C-abc123', 'T-0000000a']])

    proporTask(c.projeto.caminho, { titulo: 'Importar', pedido: 'notas', conversa: 'C-abc123' })
    await c.ciclo(10_100)
    const { tasks, sessoes, conversas } = c.motor.estado()
    expect(conversas).toEqual([])
    expect(tasks[0]).toMatchObject({ andamento: 'a-confirmar', orquestrador: 'T-0000000a' })
    expect(sessoes[0]).toMatchObject({ id: 'T-0000000a', marca: 'decisao', vinculo: { papel: 'orquestrador' } })
    expect(c.avisos.map((a) => a.tipo)).toEqual(['proposta'])

    criarDecisao(c.projeto.caminho, tasks[0].id, { categoria: 'escopo', pergunta: 'Incluir canceladas?', opcoes: ['Sim', 'Não'] })
    await c.ciclo(10_100)
    expect(c.avisos.map((a) => a.tipo)).toEqual(['proposta', 'decisao'])
  })

  it('as tasks aparecem pelos projetos da lista do app, sem nenhuma sessão aberta', async () => {
    const c = cenario()
    proporTask(c.projeto.caminho, { titulo: 'Guardada', pedido: 'x' })
    await c.ciclo()
    expect(c.motor.estado().tasks.map((t) => t.titulo)).toEqual(['Guardada'])
  })

  it('uma mudança no registro aparece pelo vigia, sem esperar a revarredura de 10 s (SC2 da fila)', async () => {
    const c = cenario()
    proporTask(c.projeto.caminho, { titulo: 'Primeira', pedido: 'x' })
    c.motor.iniciar()
    try {
      // O primeiro ciclo (disparado pelo iniciar) faz a revarredura inicial; ele termina antes da segunda task existir.
      await new Promise((r) => setTimeout(r, 300))
      await c.ciclo(10)
      expect(c.motor.estado().tasks.map((t) => t.titulo)).toEqual(['Primeira'])
      proporTask(c.projeto.caminho, { titulo: 'Segunda', pedido: 'y' })
      // O relógio do motor anda 10 ms por ciclo: a revarredura (10 s) não chega; só o vigia da pasta traz a task.
      const inicio = Date.now()
      while (c.motor.estado().tasks.length < 2 && Date.now() - inicio < 3_000) {
        await new Promise((r) => setTimeout(r, 50))
        await c.ciclo(10)
      }
      expect(c.motor.estado().tasks.map((t) => t.titulo).sort()).toEqual(['Primeira', 'Segunda'])
    } finally {
      c.motor.parar()
    }
  })

  it('o vigia não relê o registro pelos artefatos dos workers dentro da task, só pelo que o motor lê (S1 do mapa dos travamentos)', async () => {
    const releituras: string[] = []
    const desempenho: DepsDoMotor['desempenho'] = {
      medir: (parte, fn) => {
        if (parte === 'lerProjeto') releituras.push(parte)
        return fn()
      },
      estadoEmitido: () => undefined
    }
    const c = cenario({ desempenho })
    const { task } = proporTask(c.projeto.caminho, { titulo: 'Primeira', pedido: 'x' })
    const pasta = join(c.projeto.caminho, '.claude', 'orq', 'tasks', task.id)
    c.motor.iniciar()
    const esperarEventos = async () => {
      // O relógio do motor anda 10 ms por ciclo: a varredura de segurança não chega; só o vigia faz reler.
      for (let i = 0; i < 8; i += 1) {
        await new Promise((r) => setTimeout(r, 50))
        await c.ciclo(10)
      }
    }
    try {
      await new Promise((r) => setTimeout(r, 300))
      await c.ciclo(10)
      const antes = releituras.length
      writeFileSync(join(pasta, 'check.log'), 'saída do worker')
      writeFileSync(join(pasta, 'depois.png'), 'png')
      mkdirSync(join(pasta, 'bench'), { recursive: true })
      writeFileSync(join(pasta, 'bench', '01.mjs'), '// bench')
      mkdirSync(join(pasta, 'historico', '.git'), { recursive: true })
      writeFileSync(join(pasta, 'historico', '.git', 'HEAD'), 'ref: refs/heads/main')
      await esperarEventos()
      expect(releituras.length).toBe(antes)
      expect(historicoDe(c.motor, c.motor.estado().tasks[0]).some((e) => e.texto === 'nota do worker')).toBe(false)

      appendFileSync(join(pasta, 'eventos.jsonl'), `${JSON.stringify({ v: 1, em: new Date().toISOString(), tipo: 'nota', ator: 'orquestrador', resumo: 'nota do worker' })}\n`)
      const inicio = Date.now()
      while (!historicoDe(c.motor, c.motor.estado().tasks[0]).some((e) => e.texto === 'nota do worker') && Date.now() - inicio < 3_000) await esperarEventos()
      expect(historicoDe(c.motor, c.motor.estado().tasks[0]).some((e) => e.texto === 'nota do worker')).toBe(true)
      conferirCartao(c.motor, c.motor.estado().tasks[0])
      expect(releituras.length).toBeGreaterThan(antes)
    } finally {
      c.motor.parar()
    }
  })

  it('a varredura de segurança relê o registro em fatias: as mudanças que o vigia perdeu aparecem aos poucos, todas em até 10 s (S1)', async () => {
    const c = cenario()
    const ids = ['Alfa', 'Beta', 'Gama', 'Delta'].map((titulo) => proporTask(c.projeto.caminho, { titulo, pedido: 'x' }).task.id)
    // Sem `iniciar`, não há vigia: só a varredura traz o que muda no disco.
    await c.ciclo()
    for (const id of ids) {
      appendFileSync(join(c.projeto.caminho, '.claude', 'orq', 'tasks', id, 'eventos.jsonl'), `${JSON.stringify({ v: 1, em: new Date().toISOString(), tipo: 'nota', ator: 'orquestrador', resumo: `nota ${id}` })}\n`)
    }
    const vistaEm = new Map<string, number>()
    for (let segundo = 1; segundo <= 10; segundo += 1) {
      await c.ciclo(1_000)
      for (const t of c.motor.estado().tasks) {
        if (!vistaEm.has(t.id) && historicoDe(c.motor, t).some((e) => e.texto === `nota ${t.id}`)) vistaEm.set(t.id, segundo)
      }
    }
    expect([...vistaEm.keys()].sort()).toEqual([...ids].sort())
    for (const t of c.motor.estado().tasks) conferirCartao(c.motor, t)
    // Nenhum ciclo releu tudo: cada task entrou num segundo diferente.
    expect(new Set(vistaEm.values()).size).toBe(ids.length)
  })

  it('um salto do relógio do tamanho da varredura relê tudo de uma vez (o PC voltou da suspensão)', async () => {
    const c = cenario()
    const ids = ['Alfa', 'Beta', 'Gama'].map((titulo) => proporTask(c.projeto.caminho, { titulo, pedido: 'x' }).task.id)
    await c.ciclo()
    for (const id of ids) {
      appendFileSync(join(c.projeto.caminho, '.claude', 'orq', 'tasks', id, 'eventos.jsonl'), `${JSON.stringify({ v: 1, em: new Date().toISOString(), tipo: 'nota', ator: 'orquestrador', resumo: `nota ${id}` })}\n`)
    }
    await c.ciclo(10_100)
    expect(c.motor.estado().tasks.every((t) => historicoDe(c.motor, t).some((e) => e.texto === `nota ${t.id}`))).toBe(true)
    for (const t of c.motor.estado().tasks) conferirCartao(c.motor, t)
  })

  it('o que muda no ciclo sai no máximo uma vez a cada 500 ms; a ação do Marcus sai na hora (S2 do mapa dos travamentos)', async () => {
    const c = cenario({ emissao: { intervaloMs: 500 } })
    const { task } = proporTask(c.projeto.caminho, { titulo: 'Primeira', pedido: 'x' })
    await c.ciclo()
    const antes = c.emitidos.length
    expect(antes).toBeGreaterThan(0)
    // Um evento novo a cada 100 ms: cada ciclo refaz o retrato, mas só sai o de 500 ms. A versão do histórico no
    // cartão identifica cada retrato (os eventos vêm pelo `eventosDaTask`, S2 d).
    const versoes: string[] = []
    for (let i = 1; i <= 9; i += 1) {
      c.motor.registrarEvento(c.projeto.caminho, task.id, { tipo: 'nota', ator: 'orquestrador', resumo: `nota ${i}` })
      await c.ciclo(100)
      const cartao = c.motor.estado().tasks[0]
      expect(historicoDe(c.motor, cartao).at(-1)?.texto).toBe(`nota ${i}`)
      conferirCartao(c.motor, cartao)
      expect(versoes).not.toContain(cartao.historico.versao)
      versoes[i] = cartao.historico.versao
    }
    expect(c.emitidos.length - antes).toBe(1)
    expect(c.emitidos.at(-1)?.tasks[0].historico.versao).toBe(versoes[5])
    // Parou de mudar: o que ficou segurado sai no ciclo em que o intervalo passa, e é o último.
    await c.ciclo(100)
    expect(c.emitidos.length - antes).toBe(2)
    expect(c.emitidos.at(-1)?.tasks[0].historico.versao).toBe(versoes[9])
    // Nada mudou: nada sai.
    await c.ciclo(500)
    expect(c.emitidos.length - antes).toBe(2)

    c.motor.registrarEvento(c.projeto.caminho, task.id, { tipo: 'nota', ator: 'orquestrador', resumo: 'nota 11' })
    await c.ciclo(100)
    const depoisDoCiclo = c.emitidos.length
    // A ação do Marcus logo depois de um envio não espera o intervalo.
    expect(c.motor.renomearProjeto('r1', 'Projeto renomeado').ok).toBe(true)
    expect(c.emitidos.length).toBe(depoisDoCiclo + 1)
    expect(c.emitidos.at(-1)?.projetos[0].nome).toBe('Projeto renomeado')
  })

  it('o estado vai por partes: a tela que junta os envios chega ao estado do motor, e o estado.obter vira a base (S2 b)', async () => {
    const bytes: number[] = []
    const c = cenario({ desempenho: { medir: (_parte, fn) => fn(), estadoEmitido: (n) => bytes.push(n) } })
    const { task } = proporTask(c.projeto.caminho, { titulo: 'Primeira', pedido: 'x' })
    proporTask(c.projeto.caminho, { titulo: 'Segunda', pedido: 'y' })
    c.definir(c.sessao('T-00000001', 'working'), c.sessao('T-00000002', 'waiting'))
    await c.ciclo()
    // A tela abre: pede o estado inteiro, com a versão.
    let tela: EstadoNaTela = structuredClone(c.motor.estadoParaATela())
    expect(tela.estado).toEqual(c.motor.estado())
    const inteiro = bytes.at(-1) ?? 0
    expect(inteiro).toBeGreaterThan(0)
    const juntar = () => {
      for (const m of c.mudancas.splice(0)) {
        // Como a tela: a mudança de antes do estado inteiro é ignorada; buraco na sequência seria erro aqui.
        const junta = juntarMudanca(tela, m)
        if (junta === 'ignorar') continue
        if (junta === 'pedir-inteiro') throw new Error(`a mudança ${m.versao} não fecha com a versão ${tela.versao}`)
        tela = junta
      }
    }
    // Um ciclo sem nada novo: a tela que junta os envios continua igual ao motor.
    await c.ciclo(1_000)
    juntar()
    expect(tela.estado).toEqual(c.motor.estado())
    // Uma sessão muda de estado: vai só ela (e o que a mudança dela mexe), não o estado inteiro.
    c.definir(c.sessao('T-00000001', 'done'), c.sessao('T-00000002', 'waiting'))
    await c.ciclo(1_000)
    const ultima = c.mudancas.at(-1)
    expect(ultima?.listas.sessoes?.itens.map((s) => (s as { id: string }).id)).toEqual(['T-00000001'])
    expect(ultima?.listas.projetos).toBeUndefined()
    expect(bytes.at(-1)).toBeLessThan(inteiro)
    juntar()
    expect(tela.estado).toEqual(c.motor.estado())
    // Um evento na task: vai o cartão dela, com o histórico novo.
    c.motor.registrarEvento(c.projeto.caminho, task.id, { tipo: 'nota', ator: 'orquestrador', resumo: 'nota' })
    await c.ciclo(1_000)
    expect(c.mudancas.at(-1)?.listas.tasks?.itens.map((t) => (t as { id: string }).id)).toEqual([task.id])
    juntar()
    expect(tela.estado).toEqual(c.motor.estado())
    // Uma ação do Marcus muda um projeto: vai o projeto.
    expect(c.motor.renomearProjeto('r1', 'Renomeado').ok).toBe(true)
    expect(c.mudancas.at(-1)?.listas.projetos?.itens).toEqual([expect.objectContaining({ id: 'r1', nome: 'Renomeado' })])
    juntar()
    expect(tela.estado).toEqual(c.motor.estado())
    // A tela que recarrega pede de novo: nada estava pendente, o inteiro vem na versão em que a tela já estava, e as
    // mudanças seguintes partem dela.
    const recarregou: EstadoNaTela = structuredClone(c.motor.estadoParaATela())
    expect(recarregou.versao).toBe(tela.versao)
    expect(recarregou.estado).toEqual(tela.estado)
    tela = recarregou
    c.definir(c.sessao('T-00000001', 'done'))
    await c.ciclo(1_000)
    expect(c.mudancas.at(-1)?.desde).toBe(recarregou.versao)
    juntar()
    expect(tela.estado).toEqual(c.motor.estado())
  })

  it('o estado.obter manda antes o que estava segurado: outro chamador não deixa a tela sem a mudança nem fora de sequência (S2 b)', async () => {
    const c = cenario({ emissao: { intervaloMs: 500 } })
    const { task } = proporTask(c.projeto.caminho, { titulo: 'Primeira', pedido: 'x' })
    await c.ciclo()
    await c.ciclo(1_000)
    // A tela em dia.
    let tela: EstadoNaTela = structuredClone(c.motor.estadoParaATela())
    c.mudancas.splice(0)
    const juntar = () => {
      for (const m of c.mudancas.splice(0)) {
        const junta = juntarMudanca(tela, m)
        if (junta === 'ignorar') continue
        if (junta === 'pedir-inteiro') throw new Error(`a mudança ${m.versao} não fecha com a versão ${tela.versao}`)
        tela = junta
      }
    }
    // Com a janela escondida, um evento novo fica segurado.
    c.mostrar(false)
    c.motor.registrarEvento(c.projeto.caminho, task.id, { tipo: 'nota', ator: 'orquestrador', resumo: 'segurada' })
    await c.ciclo(1_000)
    expect(c.mudancas).toHaveLength(0)
    // Outro chamador (um script, a tela que recarrega) pede o inteiro: o segurado sai antes, para a tela que estava em dia.
    const outro: EstadoNaTela = structuredClone(c.motor.estadoParaATela())
    expect(c.mudancas).toHaveLength(1)
    expect(c.mudancas[0].listas.tasks?.itens.map((t) => (t as { id: string }).id)).toEqual([task.id])
    juntar()
    expect(tela.versao).toBe(outro.versao)
    expect(tela.estado).toEqual(c.motor.estado())
    expect(outro.estado).toEqual(c.motor.estado())
    expect(historicoDe(c.motor, tela.estado.tasks[0]).at(-1)?.texto).toBe('segurada')
    // O que vem depois fecha com a tela, sem pedir o inteiro.
    c.mostrar(true)
    c.motor.registrarEvento(c.projeto.caminho, task.id, { tipo: 'nota', ator: 'orquestrador', resumo: 'depois' })
    await c.ciclo(1_000)
    expect(c.mudancas.at(-1)?.desde).toBe(outro.versao)
    juntar()
    expect(tela.estado).toEqual(c.motor.estado())
  })

  it('com a janela escondida, o estado não sai; o último sai quando ela volta (S2 do mapa dos travamentos)', async () => {
    const c = cenario({ emissao: { intervaloMs: 500 } })
    const { task } = proporTask(c.projeto.caminho, { titulo: 'Primeira', pedido: 'x' })
    await c.ciclo()
    const antes = c.emitidos.length
    c.mostrar(false)
    for (let i = 1; i <= 3; i += 1) {
      c.motor.registrarEvento(c.projeto.caminho, task.id, { tipo: 'nota', ator: 'orquestrador', resumo: `nota ${i}` })
      await c.ciclo(1_000)
    }
    expect(c.motor.renomearProjeto('r1', 'Escondido').ok).toBe(true)
    expect(c.emitidos.length).toBe(antes)
    // O retrato continua em dia para quem pergunta (a tela que recarrega pede com `estado.obter`).
    expect(historicoDe(c.motor, c.motor.estado().tasks[0]).at(-1)?.texto).toBe('nota 3')
    conferirCartao(c.motor, c.motor.estado().tasks[0])
    const versao = c.motor.estado().tasks[0].historico.versao

    c.mostrar(true)
    c.motor.aoMudarVisibilidade()
    expect(c.emitidos.length).toBe(antes + 1)
    expect(c.emitidos.at(-1)?.tasks[0].historico.versao).toBe(versao)
    expect(c.emitidos.at(-1)?.projetos[0].nome).toBe('Escondido')
    c.motor.aoMudarVisibilidade()
    expect(c.emitidos.length).toBe(antes + 1)
  })

  it('depois de um /clear no terminal do orquestrador, o aviso de decisão não vai para a sessão nova (C1)', async () => {
    const c = cenario()
    registrarConversa(c.projeto.caminho, 'C-abc123', { agente: 'claude', origem: 'app', claudeSessionId: 'sess-orq' })
    const { task } = proporTask(c.projeto.caminho, { titulo: 'Importar', pedido: 'notas', conversa: 'C-abc123' })
    c.definir(c.sessao('T-0000000a', 'working', { papelNoApp: 'orquestrador', claudeSessionId: 'sess-orq' }))
    await c.ciclo()
    expect(c.motor.estado().tasks[0].orquestrador).toBe('T-0000000a')

    // /clear: o mesmo terminal passa a ter outra sessão do Claude Code.
    c.definir(c.sessao('T-0000000a', 'done', { papelNoApp: 'orquestrador', claudeSessionId: 'depois-do-clear' }))
    await c.ciclo(10_100)
    expect(c.motor.estado().tasks[0].orquestrador).toBeNull()
    expect(c.motor.estado().sessoes.find((s) => s.id === 'T-0000000a')?.vinculo).toBeNull()

    const entrega = await c.motor.responderDecisao({ projetoId: 'r1', task: task.id, id: 'D-001' }, 'Confirmar')
    expect(entrega).toMatchObject({ gravada: true, aviso: 'pendente' })
    await c.ciclo(20_000)
    expect(c.digitados).toEqual([])
  })

  it('sessão do app notifica pedido novo; fim de turno não', async () => {
    const c = cenario()
    let estadoDoApp: Sessao['estado'] = 'working'
    const doApp = (): Sessao =>
      ({ id: 'T-0000000a', origem: 'app', papelNoApp: 'orquestrador', encerrada: false, claudeSessionId: 's', estadoAproximado: false, agente: 'claude', tipo: 'terminal', estado: estadoDoApp, projetoId: 'r1', projeto: 'projeto', workspace: 'p', worktreeId: `r1::${c.projeto.caminho}`, painel: null, titulo: 'app', ultimaMensagem: '', atualizadaEm: 1, desde: 1, terminal: null, aceitaEscrita: false, adormecida: false, fechada: false, vinculo: null, marca: null, pedido: null }) as Sessao
    const app = { sessoes: () => [doApp()], atualizarAproximados: async () => false, atualizarSubagentes: () => false, entregarAvisosPendentes: async () => undefined, trabalhando: () => 0 }
    const motor = criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => false,
      janelaEmFoco: () => false,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: (a) => c.avisos.push(a),
      projetosGuardados: { ler: () => [c.projeto], gravar: () => undefined }
    })
    await motor.ciclo()
    expect(motor.estado().terminaisDoApp).toBe(true)
    estadoDoApp = 'waiting'
    motor.marcarApp()
    await motor.ciclo()
    expect(c.avisos.map((a) => [a.tipo, a.sessao])).toEqual([['pedido', 'T-0000000a']])
    estadoDoApp = 'done'
    motor.marcarApp()
    await motor.ciclo()
    expect(c.avisos).toHaveLength(1)
  })

  it('task criada já confirmada (task criar): sem aviso de confirmação, fora de "A confirmar" e com workers liberados', async () => {
    const c = cenario()
    const doApp = { id: 'T-0000000a', origem: 'app', papelNoApp: 'orquestrador', encerrada: false, claudeSessionId: 'sess-orq', estadoAproximado: false, agente: 'claude', tipo: 'terminal', estado: 'working', projetoId: 'r1', projeto: 'projeto', workspace: 'p', worktreeId: `r1::${c.projeto.caminho}`, painel: null, titulo: 'app', ultimaMensagem: '', atualizadaEm: 1, desde: 1, terminal: null, aceitaEscrita: false, adormecida: false, fechada: false, vinculo: null, marca: null, pedido: null } as Sessao
    const app = { sessoes: () => [doApp], atualizarAproximados: async () => false, atualizarSubagentes: () => false, entregarAvisosPendentes: async () => undefined, trabalhando: () => 0 }
    let tempo = 1_000_000
    const motor = criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => true,
      janelaEmFoco: () => false,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: (a) => c.avisos.push(a),
      projetosGuardados: { ler: () => [c.projeto], gravar: () => undefined },
      agora: () => tempo
    })
    registrarConversa(c.projeto.caminho, 'C-abc123', { claudeSessionId: 'sess-orq' })
    await motor.ciclo()

    const { task: direta } = criarTask(c.projeto.caminho, { titulo: 'Exportar CSV', pedido: 'Botão de exportar', criterios: ['abre no Excel'], conversa: 'C-abc123' })
    const { task: proposta } = proporTask(c.projeto.caminho, { titulo: 'Talvez relatório', pedido: 'ambíguo', conversa: 'C-abc123' })
    tempo += 10_100
    motor.marcarApp()
    await motor.ciclo()

    const cartao = motor.estado().tasks.find((t) => t.id === direta.id)
    expect(cartao).toMatchObject({ estado: 'confirmada', andamento: 'em-andamento', orquestrador: 'T-0000000a', decisoes: [] })
    expect(cartao && motor.eventosDaTask(cartao.projetoId, cartao.id)?.eventos.map((e) => [e.tipo, e.texto])).toEqual([['task-confirmada', RESUMO_DA_TASK_CRIADA]])
    if (cartao) conferirCartao(motor, cartao)
    // Só a proposta gera "Task para confirmar"; a criada já confirmada não gera aviso nenhum.
    expect(c.avisos.map((a) => [a.tipo, a.corpo])).toEqual([['proposta', 'Talvez relatório']])
    expect(motor.vinculoDoTerminal('T-0000000a', direta.id)).toMatchObject({ confirmada: true, concluida: false })
    expect(motor.vinculoDoTerminal('T-0000000a', proposta.id)).toMatchObject({ confirmada: false })
  })

  it('orquestrador no OpenCode (ensaio): o terminal gravado na conversa abre worker; o worker do OpenCode, não', async () => {
    const c = cenario()
    const base = { origem: 'app', encerrada: false, claudeSessionId: null, estadoAproximado: true, agente: 'opencode', tipo: 'terminal', estado: 'done', projetoId: 'r1', projeto: 'projeto', workspace: 'p', worktreeId: `r1::${c.projeto.caminho}`, painel: null, titulo: 'app', ultimaMensagem: '', atualizadaEm: 1, desde: 1, terminal: null, aceitaEscrita: false, adormecida: false, fechada: false, vinculo: null, marca: null, pedido: null }
    const orq = { ...base, id: 'T-0000000a', papelNoApp: 'orquestrador', conversa: 'C-abc123' } as Sessao
    const worker = { ...base, id: 'T-0000000b', papelNoApp: 'worker', conversa: null } as Sessao
    const app = { sessoes: () => [orq, worker], atualizarAproximados: async () => false, atualizarSubagentes: () => false, entregarAvisosPendentes: async () => undefined, trabalhando: () => 0 }
    let tempo = 1_000_000
    const motor = criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => true,
      janelaEmFoco: () => false,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: (a) => c.avisos.push(a),
      projetosGuardados: { ler: () => [c.projeto], gravar: () => undefined },
      agora: () => tempo
    })
    registrarConversa(c.projeto.caminho, 'C-abc123', { agente: 'opencode', origem: 'app', claudeSessionId: null, terminalApp: 'T-0000000a', orquestradorOpencode: true })
    const { task } = criarTask(c.projeto.caminho, { titulo: 'Exportar CSV', pedido: 'Botão de exportar', criterios: ['abre no Excel'], conversa: 'C-abc123' })
    tempo += 10_100
    motor.marcarApp()
    await motor.ciclo()
    expect(motor.estado().tasks.find((t) => t.id === task.id)).toMatchObject({ orquestrador: 'T-0000000a', orquestradorEstado: 'done' })
    expect(motor.vinculoDoTerminal('T-0000000a', task.id)).toMatchObject({ projetoId: 'r1', task: task.id, confirmada: true })
    expect(motor.vinculoDoTerminal('T-0000000b', task.id)).toBeNull()
  })

  it('aviso guardado na pasta da task sai pelo ciclo para o orquestrador do app parado, uma vez; com ele fora, a task espera', async () => {
    const c = cenario()
    let encerrada = true
    const doApp = (): Sessao =>
      ({ id: 'T-0000000a', origem: 'app', papelNoApp: 'orquestrador', encerrada, claudeSessionId: 'sess-orq', estadoAproximado: false, agente: 'claude', tipo: 'terminal', estado: 'done', projetoId: 'r1', projeto: 'projeto', workspace: 'p', worktreeId: `r1::${c.projeto.caminho}`, painel: null, titulo: 'app', ultimaMensagem: '', atualizadaEm: 1, desde: 1, terminal: null, aceitaEscrita: false, adormecida: false, fechada: false, vinculo: null, marca: null, pedido: null }) as Sessao
    const digitados: [string, string][] = []
    const app = {
      sessoes: () => [doApp()],
      atualizarAproximados: async () => false,
      atualizarSubagentes: () => false,
      trabalhando: () => 0,
      digitarAviso: async (id: string, texto: string) => void digitados.push([id, texto])
    }
    let tempo = 1_000_000
    const motor = criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => true,
      janelaEmFoco: () => true,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: { ler: () => [c.projeto], gravar: () => undefined },
      agora: () => tempo
    })
    registrarConversa(c.projeto.caminho, 'C-abc123', { claudeSessionId: 'sess-orq' })
    const { task } = criarTask(c.projeto.caminho, { titulo: 'Exportar CSV', pedido: 'Botão', criterios: ['abre no Excel'], conversa: 'C-abc123' })
    // Guardado pelos terminais do app (worker parou) com o orquestrador fora do terminal.
    motor.guardarAviso(c.projeto.caminho, task.id, { tipo: 'worker-parou', chave: 'worker-parou:T-0000000b', texto: 'Worker T-0000000b da task exportar-csv parou.' })
    await motor.ciclo()
    expect(digitados).toEqual([])
    expect(motor.estado().tasks[0]).toMatchObject({ orquestrador: null, andamento: 'esperando', avisosPendentes: [expect.objectContaining({ id: 'A-001', tipo: 'worker-parou' })] })
    // O orquestrador leu outro worker já parado (P-5): o aviso dele fica entregue sem ser digitado e some do cartão.
    motor.guardarAviso(c.projeto.caminho, task.id, { tipo: 'worker-parou', chave: 'worker-parou:T-0000000c', texto: 'Worker T-0000000c da task exportar-csv parou.' })
    motor.descartarAviso(c.projeto.caminho, task.id, 'worker-parou:T-0000000c')
    await motor.ciclo()
    expect(lerAviso(c.projeto.caminho, task.id, 'A-002').avisadoEm).toBeTruthy()
    expect(motor.estado().tasks[0].avisosPendentes?.map((a) => a.id)).toEqual(['A-001'])
    // O orquestrador volta (retomado) e está parado: o aviso sai uma vez e some do cartão.
    encerrada = false
    tempo += 20_000
    motor.marcarApp()
    await motor.ciclo()
    expect(digitados).toEqual([['T-0000000a', 'Worker T-0000000b da task exportar-csv parou.']])
    expect(lerAviso(c.projeto.caminho, task.id, 'A-001').avisadoEm).toBeTruthy()
    tempo += 20_000
    motor.marcarRegistro()
    await motor.ciclo()
    expect(digitados).toHaveLength(1)
    expect(motor.estado().tasks[0].avisosPendentes).toEqual([])
    // A troca de estratégia também fica guardada e sai pelo mesmo caminho.
    criarAviso(c.projeto.caminho, task.id, { tipo: 'estrategia', chave: 'estrategia', texto: 'O Marcus trocou a estratégia.' })
    tempo += 20_000
    motor.marcarRegistro()
    await motor.ciclo()
    expect(digitados.map(([, t]) => t)).toEqual(['Worker T-0000000b da task exportar-csv parou.', 'O Marcus trocou a estratégia.'])
  })

  it('aviso preso na tela do orquestrador parado: o cartão mostra o motivo, o Marcus é notificado uma vez e o aviso sai quando a tela libera', async () => {
    const c = cenario()
    const doApp = (): Sessao =>
      ({ id: 'T-0000000a', origem: 'app', papelNoApp: 'orquestrador', encerrada: false, claudeSessionId: 'sess-orq', estadoAproximado: false, agente: 'claude', tipo: 'terminal', estado: 'done', projetoId: 'r1', projeto: 'projeto', workspace: 'p', worktreeId: `r1::${c.projeto.caminho}`, painel: null, titulo: 'app', ultimaMensagem: '', atualizadaEm: 1, desde: 1, terminal: null, aceitaEscrita: false, adormecida: false, fechada: false, vinculo: null, marca: null, pedido: null }) as Sessao
    const digitados: string[] = []
    let recusa: string | null = 'a tela mostra um pedido aberto; o aviso sai quando ele parar'
    const app = {
      sessoes: () => [doApp()],
      atualizarAproximados: async () => false,
      atualizarSubagentes: () => false,
      trabalhando: () => 0,
      digitarAviso: async (_id: string, texto: string) => {
        if (recusa) throw new Error(recusa)
        digitados.push(texto)
      },
      retratoParaODiario: async (id: string) => ({ estado: id === 'T-0000000a' ? 'done' : null, tela: ['Do you want to proceed?', '❯ 1. Yes', 'Esc to cancel'] })
    }
    const notificados: Aviso[] = []
    const logs: string[] = []
    const diario: EntradaDoDiarioDosAvisos[] = []
    let tempo = 1_000_000
    const motor = criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => true,
      // Com a janela em foco também: o aviso preso é anomalia, não uma notificação de rotina.
      janelaEmFoco: () => true,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: (a) => notificados.push(a),
      projetosGuardados: { ler: () => [c.projeto], gravar: () => undefined },
      agora: () => tempo,
      log: (l) => logs.push(l),
      diarioDosAvisos: (e) => diario.push(e)
    })
    registrarConversa(c.projeto.caminho, 'C-abc123', { claudeSessionId: 'sess-orq' })
    const { task } = criarTask(c.projeto.caminho, { titulo: 'Exportar CSV', pedido: 'Botão', criterios: ['abre no Excel'], conversa: 'C-abc123' })
    motor.guardarAviso(c.projeto.caminho, task.id, { tipo: 'worker-parou', chave: 'worker-parou:T-0000000b', texto: 'Worker T-0000000b da task exportar-csv parou.' })
    await motor.ciclo()
    expect(digitados).toEqual([])
    expect(motor.estado().tasks[0].avisosPendentes).toEqual([
      expect.objectContaining({ id: 'A-001', espera: { motivo: 'a tela mostra um pedido aberto; o aviso sai quando ele parar', desde: tempo } })
    ])
    expect(logs).toContain(`aviso A-001 da task ${task.id} esperando: a tela mostra um pedido aberto; o aviso sai quando ele parar`)
    expect(notificados).toEqual([])

    // Um minuto e pouco com o orquestrador parado e o mesmo motivo: uma notificação que abre o terminal dele.
    for (let i = 0; i < 6; i += 1) {
      tempo += INTERVALO_DE_REAVISO_MS
      await motor.ciclo()
    }
    expect(notificados).toEqual([
      expect.objectContaining({ tipo: 'aviso-preso', sessao: 'T-0000000a', task: `r1/${task.id}`, corpo: expect.stringMatching(/^A-001 da task exportar-csv não sai: a tela mostra um pedido aberto/) })
    ])

    // A tela libera: o aviso sai, a espera some do cartão e não há nova notificação.
    recusa = null
    tempo += INTERVALO_DE_REAVISO_MS
    await motor.ciclo()
    expect(digitados).toEqual(['Worker T-0000000b da task exportar-csv parou.'])
    tempo += INTERVALO_DE_REAVISO_MS
    motor.marcarRegistro()
    await motor.ciclo()
    expect(motor.estado().tasks[0].avisosPendentes).toEqual([])
    expect(notificados).toHaveLength(1)
    // Diário em disco (envio-pelo-chat-nao-chega-ao-agente): a recusa uma vez só, com o estado e a tela do
    // orquestrador, apesar dos oito ciclos com o mesmo motivo; e a entrega depois da espera, sem tela.
    await new Promise((r) => setImmediate(r))
    const base = { projetoId: 'r1', task: task.id, aviso: 'A-001', terminal: 'T-0000000a' }
    expect(diario).toEqual([
      { ...base, tipo: 'espera', motivo: 'a tela mostra um pedido aberto; o aviso sai quando ele parar', estado: 'done', tela: ['Do you want to proceed?', '❯ 1. Yes', 'Esc to cancel'] },
      { ...base, tipo: 'entregue', motivo: expect.stringMatching(/^entregue depois de \d+ s esperando/), estado: 'done', tela: null }
    ])
  })

  it('só empurra o estado às telas quando algo muda', async () => {
    const c = cenario()
    c.definir(c.sessao('T-00000001', 'done'))
    await c.ciclo()
    const depoisDoPrimeiro = c.emitidos.length
    await c.ciclo()
    await c.ciclo()
    expect(c.emitidos.length).toBe(depoisDoPrimeiro)
    c.definir(c.sessao('T-00000001', 'working'))
    await c.ciclo()
    expect(c.emitidos.length).toBe(depoisDoPrimeiro + 1)
  })
})

/** Terminais do app falsos, sem sessão no começo, com a lista de projetos guardada em memória e o seletor falso. */
function cenarioDaLista(opcoes: { projetos?: Projeto[] } = {}) {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-lista-'))
  pastas.push(caminho)
  const projeto: Projeto = { id: 'r1', nome: 'projeto', caminho }
  const doApp: Sessao[] = []
  const app = {
    sessoes: () => doApp,
    atualizarAproximados: async () => false,
    atualizarSubagentes: () => false,
    entregarAvisosPendentes: async () => undefined,
    trabalhando: () => 0
  }
  let tempo = 1_000_000
  let guardados: Projeto[] = opcoes.projetos ?? [projeto]
  let escolhida: string | null = null
  let imagem: string | null = null
  let pastasQueExistem: ((c: string) => boolean) | null = null
  const montarMotor = () =>
    criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => true,
      janelaEmFoco: () => true,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: { ler: () => guardados, gravar: (p) => (guardados = p) },
      escolherPasta: async () => escolhida,
      escolherImagem: async () => imagem,
      sistema: {
        ehPasta: (c) => (pastasQueExistem ? pastasQueExistem(c) : existsSync(c)),
        temGit: (c) => existsSync(join(c, '.git')),
        novoId: () => 'P-0000000a'
      },
      agora: () => tempo
    })
  let motor = montarMotor()
  return {
    caminho,
    doApp,
    motor: () => motor,
    reabrir: () => (motor = montarMotor()),
    ciclo: async (ms = 2_100) => {
      tempo += ms
      await motor.ciclo()
    },
    escolher: (c: string | null) => (escolhida = c),
    escolherImagem: (c: string | null) => (imagem = c),
    pastas: (f: (c: string) => boolean) => (pastasQueExistem = f),
    guardados: () => guardados
  }
}

describe('lista de projetos do app (Decisões 23 a 25)', () => {
  it('adicionar pasta: aparece na hora, com id do app; a mesma pasta de novo é recusada (AT-S01, AT-S03)', async () => {
    const c = cenarioDaLista()
    await c.ciclo()
    const outra = mkdtempSync(join(tmpdir(), 'teste-orq-'))
    pastas.push(outra)
    c.escolher(outra)
    const r = await c.motor().adicionarProjeto()
    expect(r).toMatchObject({ ok: true, projeto: { id: 'P-0000000a', caminho: outra, pastaExiste: true, git: false } })
    expect(r.aviso).toContain('não é um repositório git')
    expect(c.motor().estado().projetos.map((p) => p.id)).toContain('P-0000000a')
    c.escolher(`${outra.toUpperCase()}\\`)
    expect(await c.motor().adicionarProjeto()).toEqual({ ok: false, motivo: 'esta pasta já está na lista' })
    c.escolher(null)
    expect(await c.motor().adicionarProjeto()).toEqual({ ok: false, motivo: null })
  })

  it('projeto adicionado continua depois de reabrir o app (AT-S02)', async () => {
    const c = cenarioDaLista({ projetos: [] })
    const outra = mkdtempSync(join(tmpdir(), 'teste-orq-'))
    pastas.push(outra)
    c.escolher(outra)
    await c.motor().adicionarProjeto()
    c.reabrir()
    await c.ciclo()
    expect(c.motor().estado().projetos.map((p) => p.caminho)).toEqual([outra])
  })

  it('projeto removido não volta nas leituras seguintes nem depois de reabrir; nada é apagado (AT-R06)', async () => {
    const c = cenarioDaLista()
    await c.ciclo()
    expect(c.motor().estado().projetos.map((p) => p.id)).toEqual(['r1'])
    expect(c.motor().removerProjeto('r1', false)).toMatchObject({ ok: true })
    await c.ciclo(61_000)
    await c.ciclo(61_000)
    expect(c.motor().estado().projetos).toEqual([])
    c.reabrir()
    await c.ciclo()
    expect(c.motor().estado().projetos).toEqual([])
    expect(c.guardados()).toEqual([])
    expect(existsSync(c.caminho)).toBe(true)
  })

  it('remover com terminal do app vivo no projeto é recusado (AT-S09)', async () => {
    const c = cenarioDaLista()
    await c.ciclo()
    c.doApp.push(sessaoDoApp('T-0000000f', 'r1', c.caminho))
    expect(c.motor().removerProjeto('r1', true)).toEqual({ ok: false, motivo: 'feche os terminais deste projeto antes de removê-lo' })
    expect(c.motor().estado().projetos.map((p) => p.id)).toEqual(['r1'])
    c.doApp[0].encerrada = true
    expect(c.motor().removerProjeto('r1', true).ok).toBe(true)
  })

  it('remover com duas tasks abertas pede confirmação; cancelado nada muda; confirmado some do Quadro e os arquivos ficam (AT-S25)', async () => {
    const c = cenarioDaLista()
    proporTask(c.caminho, { titulo: 'Uma', pedido: 'x' })
    proporTask(c.caminho, { titulo: 'Outra', pedido: 'y' })
    await c.ciclo()
    expect(c.motor().estado().tasks).toHaveLength(2)
    expect(c.motor().removerProjeto('r1', false)).toEqual({ ok: false, motivo: null, confirmar: { tasks: 2 } })
    expect(c.motor().estado().projetos.map((p) => p.id)).toEqual(['r1'])
    expect(c.motor().estado().tasks).toHaveLength(2)
    expect(c.motor().removerProjeto('r1', true)).toMatchObject({ ok: true })
    expect(c.motor().estado().projetos).toEqual([])
    expect(c.motor().estado().tasks).toEqual([])
    expect(existsSync(join(c.caminho, '.claude', 'orq', 'tasks'))).toBe(true)
  })

  it('pasta que sumiu: marcada, Nova conversa recusa com o motivo, tasks já lidas continuam (AT-S07)', async () => {
    const c = cenarioDaLista()
    proporTask(c.caminho, { titulo: 'Importar', pedido: 'x' })
    await c.ciclo()
    c.pastas((p) => p !== c.caminho)
    await c.ciclo(61_000)
    expect(c.motor().estado().projetos[0]).toMatchObject({ id: 'r1', pastaExiste: false })
    expect(c.motor().estado().tasks.map((t) => t.titulo)).toEqual(['Importar'])
    await expect(c.motor().novaConversa('r1', 'x')).rejects.toThrow('a pasta deste projeto não foi encontrada')
  })

  it('renomear: o nome fica nas leituras seguintes; vazio é recusado (C1)', async () => {
    const c = cenarioDaLista()
    await c.ciclo()
    expect(c.motor().renomearProjeto('r1', 'Meu projeto')).toMatchObject({ ok: true, projeto: { nome: 'Meu projeto' } })
    await c.ciclo(61_000)
    expect(c.motor().estado().projetos[0].nome).toBe('Meu projeto')
    expect(c.motor().renomearProjeto('r1', '')).toMatchObject({ ok: false })
  })

  it('skills por projeto: liberar e esconder gravam na hora, aparecem na tela e nas sessões, e valem depois de reabrir (P-4, D-002)', async () => {
    const c = cenarioDaLista()
    await c.ciclo()
    expect(c.motor().estado().projetos[0].skillsLiberadas).toEqual([])
    expect(c.motor().liberarSkill('r1', 'logo-design', true)).toMatchObject({ ok: true, projeto: { id: 'r1', skillsLiberadas: ['logo-design'] }, aviso: null })
    expect(c.motor().liberarSkill('r1', 'hyperframes', true)).toMatchObject({ ok: true, projeto: { skillsLiberadas: ['hyperframes', 'logo-design'] } })
    // Gravado no orquestrador.json, visto pela tela e pelo que as sessões leem ao abrir (`projetos()`).
    expect(c.guardados()[0]).toMatchObject({ id: 'r1', skillsLiberadas: ['hyperframes', 'logo-design'] })
    expect(c.motor().estado().projetos[0].skillsLiberadas).toEqual(['hyperframes', 'logo-design'])
    expect(c.motor().projetos()[0].skillsLiberadas).toEqual(['hyperframes', 'logo-design'])
    // O campo fica nas leituras seguintes e volta depois de reabrir o app.
    await c.ciclo(61_000)
    c.reabrir()
    await c.ciclo()
    expect(c.motor().estado().projetos[0].skillsLiberadas).toEqual(['hyperframes', 'logo-design'])
    expect(c.motor().liberarSkill('r1', 'logo-design', false)).toMatchObject({ ok: true, projeto: { skillsLiberadas: ['hyperframes'] } })
    expect(c.motor().liberarSkill('r1', 'frota-ia', true)).toEqual({ ok: false, motivo: 'esta skill não está na lista das que o app desliga' })
    expect(c.motor().liberarSkill('r-nao', 'logo-design', true)).toEqual({ ok: false, motivo: 'este projeto não está na lista' })
    expect(c.guardados()[0]).toMatchObject({ skillsLiberadas: ['hyperframes'] })
  })

  it('logo do projeto: o do repositório sozinho, a imagem escolhida por cima, gravada; sumiu, volta ao automático', async () => {
    const c = cenarioDaLista()
    await c.ciclo()
    // Sem imagem no repositório: nenhum logo, e a tela mostra as iniciais.
    expect(c.motor().estado().projetos[0]).toMatchObject({ logo: null, origemDoLogo: null, logoEscolhido: false })
    // Um favicon no repositório entra no ciclo de 60 s, sem escolher nada.
    mkdirSync(join(c.caminho, 'public'), { recursive: true })
    writeFileSync(join(c.caminho, 'public', 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    await c.ciclo(61_000)
    // S2 c: o retrato leva só o endereço do protocolo (id e versão); a imagem vem pelo protocolo, servida pelo id.
    const doRepositorio = c.motor().estado().projetos[0].logo
    expect(doRepositorio).toMatch(/^houdini-logo:\/\/logo\/r1\?v=[0-9a-f]{12}$/)
    expect(c.motor().estado().projetos[0]).toMatchObject({ origemDoLogo: 'repositorio' })
    expect(c.motor().logoDoProjeto('r1')).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(c.motor().logoDoProjeto('r-nao')).toBeNull()
    expect(JSON.stringify(c.motor().estado())).not.toContain('data:image')
    // Escolhida: precisa ser um formato aceito; grava no orquestrador.json e vale na hora.
    const fora = mkdtempSync(join(tmpdir(), 'teste-orq-logo-'))
    pastas.push(fora)
    writeFileSync(join(fora, 'notas.txt'), 'x')
    c.escolherImagem(join(fora, 'notas.txt'))
    expect(await c.motor().escolherLogo('r1')).toEqual({ ok: false, motivo: 'a imagem precisa ser png, jpg, svg, ico ou webp' })
    const escolhida = join(fora, 'marca.png')
    writeFileSync(escolhida, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    c.escolherImagem(escolhida)
    const comEscolhida = await c.motor().escolherLogo('r1')
    expect(comEscolhida).toMatchObject({ ok: true, projeto: { origemDoLogo: 'escolhido', logoEscolhido: true, logo: expect.stringMatching(/^houdini-logo:\/\/logo\/r1\?v=/) } })
    // A imagem nova muda o endereço (o `<img>` busca de novo) e é a que o protocolo serve.
    expect(comEscolhida.projeto?.logo).not.toBe(doRepositorio)
    expect(c.motor().logoDoProjeto('r1')).toBe('data:image/png;base64,iVBORw==')
    expect(c.guardados()[0]).toMatchObject({ id: 'r1', logo: escolhida })
    c.reabrir()
    await c.ciclo()
    expect(c.motor().estado().projetos[0]).toMatchObject({ origemDoLogo: 'escolhido', logoEscolhido: true })
    // Cancelar o seletor não muda nada.
    c.escolherImagem(null)
    expect(await c.motor().escolherLogo('r1')).toEqual({ ok: false, motivo: null })
    // A imagem escolhida sumiu do disco: cai para o automático, sem erro; a escolha continua gravada.
    rmSync(escolhida)
    await c.ciclo(61_000)
    expect(c.motor().estado().projetos[0]).toMatchObject({ origemDoLogo: 'repositorio', logoEscolhido: true, logo: doRepositorio })
    // "Voltar ao automático" esquece a escolha.
    expect(c.motor().logoAutomatico('r1')).toMatchObject({ ok: true, projeto: { origemDoLogo: 'repositorio', logoEscolhido: false } })
    expect(c.guardados()[0]).not.toHaveProperty('logo')
    expect(c.motor().logoAutomatico('r-nao')).toEqual({ ok: false, motivo: 'este projeto não está na lista' })
    expect(await c.motor().escolherLogo('r-nao')).toEqual({ ok: false, motivo: 'este projeto não está na lista' })
  })
})

describe('modo de gasto na nova conversa (U1 de MODOS_DE_GASTO)', () => {
  const skillAntes = process.env.ORQ_SKILL_DIR
  afterEach(() => {
    if (skillAntes === undefined) delete process.env.ORQ_SKILL_DIR
    else process.env.ORQ_SKILL_DIR = skillAntes
  })

  /** Motor com ou sem os terminais do app; a skill "instalada" é a do próprio repositório (estado ok). */
  function motorDaConversa(comApp: boolean) {
    process.env.ORQ_SKILL_DIR = join(raizDoRepo, 'skill', 'orq')
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-gasto-'))
    pastas.push(caminho)
    const projeto: Projeto = { id: 'r1', nome: 'projeto', caminho }
    const pedidosAoApp: unknown[][] = []
    const app = {
      sessoes: () => [],
      atualizarAproximados: async () => false,
      atualizarSubagentes: () => false,
      entregarAvisosPendentes: async () => undefined,
      trabalhando: () => 0,
      novaConversa: (...args: unknown[]) => {
        pedidosAoApp.push(args)
        return { conversa: 'C-a0a0a0', sessao: 'T-0000000a' }
      }
    }
    const motor = criarMotor({
      raizDoRepo,
      ...(comApp ? { app: () => app as unknown as SessoesDoApp } : {}),
      janelaVisivel: () => false,
      janelaEmFoco: () => false,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: { ler: () => [projeto], gravar: () => undefined }
    })
    return { motor, projeto, pedidosAoApp }
  }

  it('com os terminais do app: repassa o modo; sem modo na chamada, Padrão (AT-G03, AT-G07)', async () => {
    const c = motorDaConversa(true)
    await c.motor.ciclo()
    await c.motor.novaConversa('r1', 'x', [], 'economico')
    await c.motor.novaConversa('r1', 'y')
    expect(c.pedidosAoApp.map((a) => [a[1], a[3]])).toEqual([
      ['x', 'economico'],
      ['y', 'padrao']
    ])
  })

  it('modo fora da lista direto no motor: recusa antes de chegar ao app (AT-G06)', async () => {
    const c = motorDaConversa(true)
    await c.motor.ciclo()
    for (const gasto of ['economico ', 'ECONOMICO', 'modo', '', 42]) {
      await expect(c.motor.novaConversa('r1', 'x', [], gasto)).rejects.toThrow('o modo de gasto aceita ultra-economico, economico, padrao, maximo, all-in')
    }
    expect(c.pedidosAoApp).toEqual([])
  })

  it('sem os terminais do app: recusa com o motivo depois das outras checagens e nenhuma conversa nasce (AT-R04, Decisão 156)', async () => {
    const c = motorDaConversa(false)
    await c.motor.ciclo()
    expect(c.motor.estado().terminaisDoApp).toBe(false)
    const recusa = await c.motor.novaConversa('r1', 'x', [], 'economico').catch((e: unknown) => e)
    expect(recusa).toBeInstanceOf(Recusa)
    expect((recusa as Error).message).toBe('Os terminais do app não estão no ar.')
    // O modo de gasto continua conferido antes.
    await expect(c.motor.novaConversa('r1', 'x', [], 'turbo')).rejects.toThrow('o modo de gasto aceita')
    expect(existsSync(join(c.projeto.caminho, '.claude', 'orq', 'conversas'))).toBe(false)
  })
})

describe('troca do modo de gasto no meio da conversa (U4 de MODOS_DE_GASTO)', () => {
  const CONVERSA = 'C-a1a1a1'
  const SID = '11111111-2222-4333-8444-555555555555'

  /** Conversa Padrão aberta no app, com o orquestrador vivo num terminal do app no estado pedido. */
  function motorDaTroca(estado: Sessao['estado']) {
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-troca-'))
    pastas.push(caminho)
    const projeto: Projeto = { id: 'r1', nome: 'projeto', caminho }
    registrarConversa(caminho, CONVERSA, { agente: 'claude', origem: 'app', sessionId: null, claudeSessionId: SID, terminalApp: 'T-0000000a', gasto: 'padrao', gastoAvisado: 'padrao' })
    const orquestrador: Sessao = { ...sessaoDoApp('T-0000000a', 'r1', caminho), papelNoApp: 'orquestrador', claudeSessionId: SID, estado }
    const digitados: [string, string][] = []
    const app = {
      sessoes: () => [{ ...orquestrador }],
      atualizarAproximados: async () => false,
      atualizarSubagentes: () => false,
      entregarAvisosPendentes: async () => undefined,
      trabalhando: () => 0,
      digitarAviso: async (id: string, texto: string) => {
        if (orquestrador.estado !== 'done') throw new Error('o orquestrador não está parado; o aviso sai quando ele parar')
        digitados.push([id, texto])
      }
    }
    let tempo = 1_000_000
    const motor = criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => false,
      janelaEmFoco: () => false,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: { ler: () => [projeto], gravar: () => undefined },
      agora: () => tempo
    })
    const json = () => JSON.parse(readFileSync(join(caminho, '.claude', 'orq', 'conversas', `${CONVERSA}.json`), 'utf8'))
    const vinculo = () => motor.estado().sessoes.find((s) => s.id === 'T-0000000a')?.vinculo
    return { motor, orquestrador, digitados, json, vinculo, avancar: (ms: number) => (tempo += ms) }
  }

  it('orquestrador parado: grava, avisa uma vez e a tela já mostra o modo novo sem aviso na fila (AT-G17)', async () => {
    const c = motorDaTroca('done')
    await c.motor.ciclo()
    expect(c.vinculo()).toMatchObject({ papel: 'orquestrador', conversa: CONVERSA, gasto: 'padrao', avisoDeGastoPendente: false })
    const entrega = await c.motor.trocarGasto('r1', CONVERSA, 'economico')
    expect(entrega).toEqual({ gravada: true, aviso: 'entregue', motivo: null })
    expect(c.digitados).toEqual([['T-0000000a', avisoDeGasto(CONVERSA, 'economico')]])
    expect(c.json()).toMatchObject({ gasto: 'economico', gastoAvisado: 'economico' })
    expect(c.vinculo()).toMatchObject({ gasto: 'economico', avisoDeGastoPendente: false })
    expect(c.motor.estado().tasks).toEqual([])
    expect(c.motor.estado().conversas.find((x) => x.id === CONVERSA)?.gasto).toBe('economico')
  })

  it('orquestrador trabalhando: "aviso na fila" até ele parar; o ciclo entrega uma vez, depois de 15 s (AT-G18, M20)', async () => {
    const c = motorDaTroca('working')
    await c.motor.ciclo()
    const entrega = await c.motor.trocarGasto('r1', CONVERSA, 'maximo')
    expect(entrega.aviso).toBe('pendente')
    expect(c.digitados).toEqual([])
    expect(c.vinculo()).toMatchObject({ gasto: 'maximo', avisoDeGastoPendente: true })
    c.orquestrador.estado = 'done'
    c.avancar(5_000)
    await c.motor.ciclo()
    expect(c.digitados).toEqual([])
    c.avancar(INTERVALO_DE_REAVISO_MS)
    await c.motor.ciclo()
    expect(c.digitados).toEqual([['T-0000000a', avisoDeGasto(CONVERSA, 'maximo')]])
    expect(c.vinculo()).toMatchObject({ gasto: 'maximo', avisoDeGastoPendente: false })
    c.avancar(INTERVALO_DE_REAVISO_MS)
    await c.motor.ciclo()
    expect(c.digitados).toHaveLength(1)
  })

  it('voltar ao Padrão antes de ele parar: nenhum aviso (AT-G19)', async () => {
    const c = motorDaTroca('working')
    await c.motor.ciclo()
    await c.motor.trocarGasto('r1', CONVERSA, 'economico')
    await c.motor.trocarGasto('r1', CONVERSA, 'padrao')
    expect(c.vinculo()).toMatchObject({ gasto: 'padrao', avisoDeGastoPendente: false })
    c.orquestrador.estado = 'done'
    c.avancar(INTERVALO_DE_REAVISO_MS)
    await c.motor.ciclo()
    expect(c.digitados).toEqual([])
    expect(c.json().gastoAvisado).toBe('padrao')
  })

  it('recusas chegam à tela com a mensagem e nada é gravado (AT-G21)', async () => {
    const c = motorDaTroca('done')
    await c.motor.ciclo()
    const antes = JSON.stringify(c.json())
    await expect(c.motor.trocarGasto('r1', CONVERSA, 'padrao')).rejects.toThrow('a conversa já está neste modo')
    await expect(c.motor.trocarGasto('r1', CONVERSA, 'turbo')).rejects.toThrow('o modo de gasto aceita ultra-economico, economico, padrao, maximo, all-in')
    await expect(c.motor.trocarGasto('outro', CONVERSA, 'economico')).rejects.toThrow('Este projeto não está na lista do app')
    expect(JSON.stringify(c.json())).toBe(antes)
    expect(c.digitados).toEqual([])
  })
})

describe('atualização no retrato (Decisão 109, M10, AT-A01)', () => {
  it('o retrato leva a versão e o estado da atualização, e reenvia quando ele muda; sem a dependência, o campo não vem', async () => {
    let atualizacao: EstadoDaAtualizacao = {
      versao: '0.2.0',
      situacao: 'sem-novidade',
      nova: null,
      progresso: null,
      motivo: null,
      etapa: null,
      consultadaEm: 1,
      proximaConsultaEm: 2,
      origem: 'github',
      atualizadaDe: null
    }
    const emitidos: Estado[] = []
    const base = {
      raizDoRepo,
      janelaVisivel: () => false,
      janelaEmFoco: () => false,
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: { ler: () => [], gravar: () => undefined }
    }
    const motor = criarMotor({ ...base, atualizacao: () => atualizacao, emitirEstado: (e) => emitidos.push(e) })
    await motor.ciclo()
    expect(motor.estado().atualizacao).toEqual(atualizacao)
    expect(emitidos.at(-1)?.atualizacao?.versao).toBe('0.2.0')
    const antes = emitidos.length
    atualizacao = { ...atualizacao, situacao: 'baixando', nova: '0.3.0', progresso: 42 }
    motor.marcarApp()
    await motor.ciclo()
    expect(emitidos.length).toBe(antes + 1)
    expect(emitidos.at(-1)?.atualizacao).toMatchObject({ situacao: 'baixando', progresso: 42 })
    const sem = criarMotor({ ...base, emitirEstado: () => undefined })
    await sem.ciclo()
    expect(sem.estado()).not.toHaveProperty('atualizacao')
  })
})

describe('serviço de terminais no retrato (Decisão 102, S1)', () => {
  it('o retrato leva o estado do serviço, com a geração anterior marcada (AT-S10); sem o serviço, o campo não vem', async () => {
    let servico: EstadoDoServico = { modo: 'servico', situacao: 'ligado', motivo: null, geracao: 'a1', geracaoDoApp: 'b2', anterior: true, vivos: 2, orfaos: 0 }
    const emitidos: Estado[] = []
    const motor = criarMotor({
      raizDoRepo,
      servico: () => servico,
      janelaVisivel: () => false,
      janelaEmFoco: () => false,
      emitirEstado: (e) => emitidos.push(e),
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: { ler: () => [], gravar: () => undefined }
    })
    await motor.ciclo()
    expect(motor.estado().servico).toEqual(servico)
    servico = { ...servico, situacao: 'inalcancavel', motivo: 'token recusado', anterior: false }
    motor.marcarApp()
    await motor.ciclo()
    expect(emitidos.at(-1)?.servico).toMatchObject({ situacao: 'inalcancavel', motivo: 'token recusado' })
    const semServico = criarMotor({
      raizDoRepo, janelaVisivel: () => false, janelaEmFoco: () => false, emitirEstado: () => undefined, emitirConversa: () => undefined, notificar: () => undefined, projetosGuardados: { ler: () => [], gravar: () => undefined } })
    await semServico.ciclo()
    expect(semServico.estado()).not.toHaveProperty('servico')
  })
})

describe('chat da sessão do app', () => {
  it('abre pela transcrição do Claude Code, atualiza sozinho no ciclo lendo só o novo, e o envio vai ao terminal da sessão', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'orq-app-chat-'))
    pastas.push(pasta)
    const transcricao = join(pasta, 'sess.jsonl')
    const linha = (type: 'user' | 'assistant', content: unknown) => `${JSON.stringify({ type, message: { role: type, content } })}\n`
    writeFileSync(transcricao, linha('user', 'oi') + linha('assistant', [{ type: 'text', text: 'Olá!' }]))
    const doApp = { id: 'T-0000000a', origem: 'app', papelNoApp: 'conversa', encerrada: false, claudeSessionId: 'sess', estadoAproximado: false, agente: 'claude', tipo: 'terminal', estado: 'done', projetoId: 'r1', projeto: 'projeto', workspace: 'p', worktreeId: `r1::${pasta}`, painel: null, titulo: 'app', ultimaMensagem: '', atualizadaEm: 1, desde: 1, terminal: null, aceitaEscrita: false, adormecida: false, fechada: false, vinculo: null, marca: null, pedido: null } as Sessao
    const enviadas: [string, string, string[]][] = []
    const app = {
      sessoes: () => [doApp],
      atualizarAproximados: async () => false,
      atualizarSubagentes: () => false,
      trabalhando: () => 0,
      transcricaoDe: (id: string) => (id === doApp.id ? transcricao : null),
      enviarMensagem: async (id: string, texto: string, anexos: string[]) => {
        enviadas.push([id, texto, anexos])
        return { situacao: 'entregue', motivo: null }
      }
    }
    const emitidas: Conversa[] = []
    let tempo = 1_000_000
    const motor = criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => true,
      janelaEmFoco: () => true,
      emitirEstado: () => undefined,
      emitirConversa: (c) => emitidas.push(c),
      notificar: () => undefined,
      projetosGuardados: { ler: () => [], gravar: () => undefined },
      agora: () => tempo
    })
    await motor.ciclo()
    const aberta = await motor.abrirConversa(doApp.id)
    expect(aberta.erro).toBeNull()
    expect(aberta.entradas).toEqual([
      { papel: 'user', texto: 'oi', ferramentas: [] },
      { papel: 'assistant', texto: 'Olá!', ferramentas: [] }
    ])

    appendFileSync(transcricao, linha('user', 'e agora?') + linha('assistant', [{ type: 'tool_use', name: 'Bash', input: {} }]))
    emitidas.length = 0
    tempo += 2_000
    await motor.ciclo()
    expect(emitidas.at(-1)?.entradas.map((e) => [e.papel, e.texto, e.ferramentas])).toEqual([
      ['user', 'oi', []],
      ['assistant', 'Olá!', []],
      ['user', 'e agora?', []],
      ['assistant', '', ['Bash']]
    ])
    // Sem nada novo, nada é empurrado de novo à tela.
    emitidas.length = 0
    tempo += 2_000
    await motor.ciclo()
    expect(emitidas).toHaveLength(0)

    expect(await motor.enviar(doApp.id, 'segue', [])).toEqual({ situacao: 'entregue', motivo: null })
    expect(enviadas).toEqual([[doApp.id, 'segue', []]])
    // Sessão que não é um terminal do app: recusa, e nada é digitado.
    await expect(motor.enviar('T-0000000f', 'oi', [])).rejects.toThrow('esta sessão não é um terminal do app')
    expect(enviadas).toHaveLength(1)
  })
})

/**
 * Modo escritório, U1 (DESIGN_HOUDINI_NO_ESCRITORIO). A pasta base fica dentro de uma pasta temporária do C: e o disco
 * do escritório é falso (um conjunto em memória): nenhum teste toca uma unidade de rede.
 */
describe('modo escritório: pessoa e pasta da pessoa (U1)', () => {
  function cenarioDoEscritorio(opcoes: { ligado?: boolean; pessoa?: string; semUnidade?: boolean; existentes?: (base: string) => string[] } = {}) {
    const raiz = mkdtempSync(join(tmpdir(), 'orq-escritorio-'))
    pastas.push(raiz)
    const unidade = (/^[A-Za-z]:\\/.exec(raiz) as RegExpExecArray)[0]
    const base = join(raiz, 'projetos')
    const existentes = new Set<string>([...(opcoes.semUnidade ? [] : [unidade]), ...(opcoes.existentes?.(base) ?? [])])
    const criadas: string[] = []
    const salvas: Partial<Escritorio>[] = []
    const escolhas: unknown[][] = []
    let preferencia: Escritorio = { ...ESCRITORIO_PADRAO, ligado: opcoes.ligado ?? true, ...(opcoes.pessoa ? { pessoa: opcoes.pessoa, pastaBase: base } : {}) }
    let guardados: Projeto[] = []
    let ids = 0
    const motor = criarMotor({
      raizDoRepo,
      janelaVisivel: () => false,
      janelaEmFoco: () => false,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: { ler: () => guardados, gravar: (lista) => (guardados = lista) },
      escolherPasta: async (...args: unknown[]) => {
        escolhas.push(args)
        return null
      },
      sistema: { ehPasta: (c) => existentes.has(c), temGit: () => false, novoId: () => `P-escr${++ids}` },
      discoDoLogo: { info: () => null, ler: () => Buffer.alloc(0) },
      // Como o index.ts: nulo com o modo desligado.
      escritorio: () => (preferencia.ligado ? { pessoa: estadoDaPessoa(preferencia, 'jose'), trava: null, argumentosIgnorados: [] } : null),
      guardaDoEscritorio: {
        escritorio: () => preferencia,
        salvarEscritorio: (m) => {
          salvas.push(m)
          preferencia = validarEscritorio({ ...preferencia, ...m })
          return true
        }
      },
      discoDoEscritorio: {
        existe: (c) => existentes.has(c),
        criarPasta: (c) => {
          criadas.push(c)
          existentes.add(c)
        }
      }
    })
    return { motor, base, existentes, criadas, salvas, escolhas, guardados: () => guardados, preferencia: () => preferencia }
  }

  it('modo desligado não muda nada: sem escritorio no retrato, sem pessoa, seletor sem pasta inicial, nenhuma pasta criada (AT-ESC-01, parte 3)', async () => {
    const c = cenarioDoEscritorio({ ligado: false, pessoa: 'Ana', existentes: (base) => [base, join(base, 'Ana')] })
    await c.motor.ciclo()
    expect(c.motor.estado().escritorio ?? null).toBeNull()
    expect(c.motor.definirPessoa('José Teste', c.base, false)).toEqual({ ok: false, motivo: 'o modo escritório está desligado' })
    expect(c.motor.definirPessoa('José Teste', c.base, true)).toEqual({ ok: false, motivo: 'o modo escritório está desligado' })
    expect(c.motor.novoProjeto('Cliente Ácido')).toEqual({ ok: false, motivo: 'o modo escritório está desligado' })
    await c.motor.adicionarProjeto()
    expect(c.escolhas).toEqual([[]])
    expect(c.criadas).toEqual([])
    expect(c.salvas).toEqual([])
    expect(c.guardados()).toEqual([])
    // Motor sem nada do escritório (como antes da feature): o retrato não leva o campo e nada é criado.
    const sem = criarMotor({
      raizDoRepo, janelaVisivel: () => false, janelaEmFoco: () => false, emitirEstado: () => undefined, emitirConversa: () => undefined, notificar: () => undefined, projetosGuardados: { ler: () => [], gravar: () => undefined }
    })
    await sem.ciclo()
    expect(sem.estado()).not.toHaveProperty('escritorio')
    expect(sem.definirPessoa('Ana', 'Z:\\projetos', true)).toEqual({ ok: false, motivo: 'o modo escritório está desligado' })
  })

  it('primeiro uso: cria a pasta base e a da pessoa, grava pessoa e pasta base e põe a pasta na lista (AT-U1-1, AT-U1-2)', async () => {
    const c = cenarioDoEscritorio()
    await c.motor.ciclo()
    expect(c.motor.estado().escritorio?.pessoa).toMatchObject({ primeiroUso: true, nomeSugerido: 'jose', pessoa: null })
    const pasta = join(c.base, 'José Teste')
    const r = c.motor.definirPessoa('José Teste', c.base, false)
    expect(r).toMatchObject({ ok: true, motivo: null })
    expect(r.aviso).toBe(AVISO_SEM_GIT)
    expect(c.criadas).toEqual([c.base, pasta])
    expect(c.salvas).toEqual([{ pessoa: 'José Teste', pastaBase: c.base }])
    expect(c.guardados().map((p) => p.caminho)).toEqual([pasta])
    expect(c.motor.estado().escritorio?.pessoa).toMatchObject({ primeiroUso: false, pessoa: 'José Teste', pastaDaPessoa: pasta })
    expect(c.motor.estado().projetos.map((p) => p.caminho)).toEqual([pasta])
  })

  it('nome recusado: o motivo volta e nada é criado nem gravado (AT-U1-3)', () => {
    const c = cenarioDoEscritorio()
    for (const nome of ['a/b', 'CON', 'teste.', '']) {
      const r = c.motor.definirPessoa(nome, c.base, false)
      expect(r.ok, nome).toBe(false)
      expect(r.motivo, nome).toEqual(expect.any(String))
    }
    expect(c.motor.definirPessoa('Ana', 'projetos', false)).toMatchObject({ ok: false, motivo: expect.stringContaining('letra de uma unidade') })
    expect(c.criadas).toEqual([])
    expect(c.salvas).toEqual([])
    expect(c.guardados()).toEqual([])
  })

  it('pasta da pessoa que já existe: pergunta antes, sem criar nada; confirmada, é usada como está (AT-U1-4, S1)', () => {
    const c = cenarioDoEscritorio({ existentes: (base) => [base, join(base, 'Ana')] })
    expect(c.motor.definirPessoa('Ana', c.base, false)).toEqual({ ok: false, motivo: null, confirmar: 'pasta-existe' })
    expect(c.criadas).toEqual([])
    expect(c.salvas).toEqual([])
    expect(c.motor.definirPessoa('Ana', c.base, true)).toMatchObject({ ok: true })
    expect(c.criadas).toEqual([])
    expect(c.preferencia()).toMatchObject({ pessoa: 'Ana', pastaBase: c.base })
    // Já na lista: segue sem erro e sem repetir o projeto.
    expect(c.motor.definirPessoa('Ana', c.base, true)).toMatchObject({ ok: true, aviso: null })
    expect(c.guardados()).toHaveLength(1)
  })

  it('unidade desconectada: diz que não está acessível e não grava a pessoa (AT-U1-5)', () => {
    const c = cenarioDoEscritorio({ semUnidade: true })
    const r = c.motor.definirPessoa('Ana', c.base, false)
    expect(r.ok).toBe(false)
    expect(r.motivo).toContain('não está acessível')
    expect(c.salvas).toEqual([])
    expect(c.criadas).toEqual([])
  })

  it('"Adicionar pasta…" abre na pasta da pessoa quando ela existe (AT-U1-6, M3)', async () => {
    const c = cenarioDoEscritorio()
    await c.motor.adicionarProjeto()
    expect(c.escolhas).toEqual([[]])
    c.motor.definirPessoa('Ana', c.base, false)
    await c.motor.adicionarProjeto()
    expect(c.escolhas.at(-1)).toEqual([join(c.base, 'Ana')])
    c.existentes.delete(join(c.base, 'Ana'))
    await c.motor.adicionarProjeto()
    expect(c.escolhas.at(-1)).toEqual([])
  })

  it('"Novo projeto": cria a pasta dentro da da pessoa, sem git, adiciona com o aviso; o mesmo nome de novo é recusado (AT-U1-7, M4, M5)', () => {
    const c = cenarioDoEscritorio()
    expect(c.motor.novoProjeto('Cliente Ácido')).toEqual({ ok: false, motivo: 'responda primeiro o nome da pessoa deste PC' })
    c.motor.definirPessoa('Ana', c.base, false)
    const projeto = join(c.base, 'Ana', 'Cliente Ácido')
    const r = c.motor.novoProjeto('Cliente Ácido')
    expect(r).toMatchObject({ ok: true, motivo: null, aviso: AVISO_SEM_GIT, projeto: { caminho: projeto, nome: 'Cliente Ácido', git: false } })
    expect(c.criadas.at(-1)).toBe(projeto)
    expect(c.guardados().map((p) => p.caminho)).toContain(projeto)
    const deNovo = c.motor.novoProjeto('Cliente Ácido')
    expect(deNovo.ok).toBe(false)
    expect(deNovo.motivo).toContain('já existe uma pasta com este nome')
    expect(c.motor.novoProjeto('a(b)')).toMatchObject({ ok: false, motivo: expect.stringContaining('parênteses') })
    expect(c.criadas.filter((x) => x === projeto)).toHaveLength(1)
  })
})

describe('kanban do projeto (DESIGN_KANBAN_DE_PROJETOS, U1)', () => {
  /** Motor com os terminais do app falsos, contando cada chamada: o kanban não pode chamar nenhuma. */
  function motorDoKanban() {
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-kanban-'))
    pastas.push(caminho)
    const sumiu = join(caminho, 'pasta-que-sumiu')
    const projetos: Projeto[] = [
      { id: 'r1', nome: 'projeto', caminho },
      { id: 'r2', nome: 'sumiu', caminho: sumiu }
    ]
    const chamadasAoApp: string[] = []
    const app = new Proxy(
      {
        sessoes: () => [],
        atualizarAproximados: async () => false,
        atualizarFazendoAgora: () => false,
        atualizarSubagentes: () => false,
        entregarAvisosPendentes: async () => undefined,
        trabalhando: () => 0
      } as Record<string, unknown>,
      {
        // Qualquer outro método do app (novaConversa, retomar, encerrar…) conta como chamada proibida.
        get: (alvo, nome: string) =>
          nome in alvo
            ? alvo[nome]
            : (...args: unknown[]) => {
                chamadasAoApp.push(nome)
                return args.length ? { conversa: 'C-a0a0a0', sessao: 'T-0000000a' } : undefined
              }
      }
    )
    const motor = criarMotor({
      raizDoRepo,
      app: () => app as unknown as SessoesDoApp,
      janelaVisivel: () => true,
      janelaEmFoco: () => true,
      emitirEstado: () => undefined,
      emitirConversa: () => undefined,
      notificar: () => undefined,
      projetosGuardados: { ler: () => projetos, gravar: () => undefined }
    })
    return { motor, caminho, sumiu, chamadasAoApp }
  }

  it('criar, editar, mover e excluir gravam na pasta do projeto sem chamar o app e sem abrir conversa ou task (M6, SC2)', async () => {
    const c = motorDoKanban()
    await c.motor.ciclo()
    const sessoesAntes = c.motor.estado().sessoes.length
    expect(c.motor.lerKanban('r1')).toMatchObject({ kanban: { v: 1, cartoes: [] }, erro: null })
    for (let i = 0; i < 10; i++) {
      const id = `K-0000000${i}`
      c.motor.mudarKanban('r1', { tipo: 'criar', id, coluna: 'ideias', titulo: `Cartão ${i}` })
      c.motor.mudarKanban('r1', { tipo: 'editar', id, campos: { descricao: `**${i}**` } })
      c.motor.mudarKanban('r1', { tipo: 'mover', id, coluna: i % 2 ? 'fazendo' : 'a-fazer', posicao: 0 })
    }
    const lido = c.motor.lerKanban('r1')
    expect(lido.arquivo).toBe(join(c.caminho, '.claude', 'orq', 'kanban', 'kanban.json'))
    expect(lido.kanban?.cartoes).toHaveLength(10)
    for (let i = 0; i < 10; i++) c.motor.mudarKanban('r1', { tipo: 'excluir', id: `K-0000000${i}` })
    expect(c.motor.lerKanban('r1').kanban?.cartoes).toEqual([])
    expect(c.chamadasAoApp).toEqual([])
    expect(c.motor.estado().sessoes).toHaveLength(sessoesAntes)
    expect(existsSync(join(c.caminho, '.claude', 'orq', 'conversas'))).toBe(false)
    expect(existsSync(join(c.caminho, '.claude', 'orq', 'tasks'))).toBe(false)
  })

  it('projeto desconhecido recusa; pasta inexistente recusa com o caminho e nada é criado no disco (AT-K07)', async () => {
    const c = motorDoKanban()
    await c.motor.ciclo()
    expect(() => c.motor.lerKanban('r9')).toThrow('Este projeto não está na lista do app')
    expect(() => c.motor.mudarKanban('r9', { tipo: 'excluir', id: 'K-00000000' })).toThrow('Este projeto não está na lista do app')
    expect(() => c.motor.lerKanban('r2')).toThrow(`a pasta deste projeto não foi encontrada (${c.sumiu})`)
    expect(() => c.motor.mudarKanban('r2', { tipo: 'criar', id: 'K-00000000', coluna: 'ideias', titulo: 'x' })).toThrow('a pasta deste projeto não foi encontrada')
    expect(existsSync(c.sumiu)).toBe(false)
    expect(c.chamadasAoApp).toEqual([])
  })
})
