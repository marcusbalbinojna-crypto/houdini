import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  confirmarTask,
  criarAviso,
  criarDecisao,
  criarTask,
  lerAviso,
  marcarAviso,
  marcarAvisoEntregue,
  proporTask,
  responderDecisao
} from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { andamentoDe } from '@shared/andamento'
import { OPCAO_CONFIRMAR_TAREFA, OPCAO_RECUSAR_TAREFA, OPCOES_DA_PROPOSTA, RESPOSTA_DA_RECUSA, respostaDaConfirmacao } from '@shared/propostaDeTarefa'
import type { Projeto, Sessao, TaskCartao } from '@shared/protocolo'
import type { SalvamentoDaTarefa } from '@shared/tarefas'
import { avisoDeWorkerInterrompido } from '../canal/workers'
import { ESPERA_PARA_ALERTAR_MS, INTERVALO_DE_REAVISO_MS, avisoDeDecisao, avisoDeEstrategia, avisoDeFila, avisoEmLote, criarDecisoes } from './decisoes'
import { lerProjeto, montarTasks } from './projetos'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function montar(estadoDoOrquestrador: Sessao['estado'] | null) {
  const caminho = mkdtempSync(join(tmpdir(), 'orq-app-decisoes-'))
  pastas.push(caminho)
  const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
  const { task } = proporTask(caminho, { titulo: 'Importar', pedido: 'notas' })
  responderDecisao(caminho, task.id, 'D-001', 'Confirmar')
  marcarAviso(caminho, task.id, 'D-001')
  confirmarTask(caminho, task.id)
  criarDecisao(caminho, task.id, { categoria: 'escopo', pergunta: 'Incluir canceladas?', opcoes: ['Sim', 'Não'] })
  const sessao = estadoDoOrquestrador ? ({ id: 'orq', estado: estadoDoOrquestrador, terminal: 'term_orq' } as Sessao) : null
  const avisos: string[] = []
  let tempo = 1_000_000
  const decisoes = criarDecisoes({
    projeto: (id) => (id === 'r1' ? projeto : undefined),
    orquestrador: async () => sessao,
    avisar: async (s, texto) => {
      if (s.estado !== 'done') throw new Error('o orquestrador não está parado')
      avisos.push(texto)
    },
    agora: () => tempo
  })
  const arquivo = (id: string) => JSON.parse(readFileSync(join(caminho, '.claude', 'orq', 'tasks', task.id, 'decisoes', `${id}.json`), 'utf8'))
  const tasks = (): TaskCartao[] =>
    montarTasks([lerProjeto(projeto)], [], () => null).tasks.map((t) => ({ ...t, orquestrador: sessao?.id ?? null, orquestradorEstado: sessao?.estado ?? null }))
  return { projeto, task: task.id, decisoes, avisos, arquivo, tasks, sessao, avancar: (ms: number) => (tempo += ms) }
}

describe('criarDecisoes', () => {
  it('grava a resposta, avisa com a linha fixa e marca como avisada (AT-007)', async () => {
    const m = montar('done')
    const entrega = await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Não')
    expect(entrega).toEqual({ gravada: true, aviso: 'entregue', motivo: null })
    expect(m.avisos).toEqual([avisoDeDecisao(m.task, 'D-002')])
    expect(m.avisos[0]).not.toContain('Não')
    expect(m.arquivo('D-002')).toMatchObject({ resposta: 'Não' })
    expect(m.arquivo('D-002').avisadaEm).toBeTruthy()
  })

  it('com o orquestrador trabalhando, a resposta fica gravada e o aviso pendente', async () => {
    const m = montar('working')
    const entrega = await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    expect(entrega.gravada).toBe(true)
    expect(entrega.aviso).toBe('pendente')
    expect(m.arquivo('D-002').resposta).toBe('Sim')
    expect(m.arquivo('D-002').avisadaEm).toBeUndefined()
  })

  it('sem sessão do orquestrador aberta: pendente com o motivo', async () => {
    const m = montar(null)
    const entrega = await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    expect(entrega).toMatchObject({ gravada: true, aviso: 'pendente' })
    expect(entrega.motivo).toContain('não está aberta')
  })

  it('não sobrescreve decisão já respondida', async () => {
    const m = montar('done')
    await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    const segunda = await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Não')
    expect(segunda.gravada).toBe(false)
    expect(m.arquivo('D-002').resposta).toBe('Sim')
  })

  it('entregarPendentes avisa quando o orquestrador parou, uma vez, respeitando o intervalo', async () => {
    const m = montar('done')
    responderDecisao(m.projeto.caminho, m.task, 'D-002', 'Sim')
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(1)
    expect(m.avisos).toHaveLength(1)
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(0)
    expect(m.avisos).toHaveLength(1)
  })

  it('entregarPendentes não tenta com o orquestrador trabalhando', async () => {
    const m = montar('working')
    responderDecisao(m.projeto.caminho, m.task, 'D-002', 'Sim')
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(0)
    expect(m.avisos).toHaveLength(0)
  })

  it('reavisar exige resposta e reenvia mesmo já avisada', async () => {
    const m = montar('done')
    expect((await m.decisoes.reavisar({ projetoId: 'r1', task: m.task, id: 'D-002' })).gravada).toBe(false)
    await m.decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    await m.decisoes.reavisar({ projetoId: 'r1', task: m.task, id: 'D-002' })
    expect(m.avisos).toHaveLength(2)
  })

  it('aviso digitado com a marca falhando: entregue, não reenvia e grava a marca depois', async () => {
    const m = montar('done')
    responderDecisao(m.projeto.caminho, m.task, 'D-002', 'Sim')
    // O temporário do gravarJson ocupado por uma pasta: a gravação de avisadaEm falha depois do texto digitado,
    // como um arquivo preso no Windows.
    const decisao = join(m.projeto.caminho, '.claude', 'orq', 'tasks', m.task, 'decisoes', 'D-002.json')
    const temporario = `${decisao}.${process.pid}.tmp`
    mkdirSync(temporario)
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(1)
    expect(m.avisos).toEqual([avisoDeDecisao(m.task, 'D-002')])
    expect(m.arquivo('D-002').avisadaEm).toBeUndefined()
    // Passado o intervalo, com a marca ainda falhando: o texto não sai de novo.
    m.avancar(INTERVALO_DE_REAVISO_MS)
    await m.decisoes.entregarPendentes(m.tasks())
    expect(m.avisos).toHaveLength(1)
    // O arquivo voltou a aceitar gravação: só a marca é gravada.
    rmSync(temporario, { recursive: true })
    m.avancar(INTERVALO_DE_REAVISO_MS)
    await m.decisoes.entregarPendentes(m.tasks())
    expect(m.avisos).toHaveLength(1)
    expect(m.arquivo('D-002').avisadaEm).toBeTruthy()
    expect(andamentoDe(m.tasks()[0])).toBe('parada')
  })

  it('orquestrador com o terminal fechado: a task fica esperando e o aviso sai, uma vez, quando ele reabre', async () => {
    // O caso da conversa C-b09190: a sessão do orquestrador seguiu fora do app e o terminal dele não está vivo.
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-decisoes-'))
    pastas.push(caminho)
    const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
    const { task } = proporTask(caminho, { titulo: 'Aviso', pedido: 'corrigir' })
    responderDecisao(caminho, task.id, 'D-001', 'Confirmar')
    confirmarTask(caminho, task.id)
    const sessao = { id: 'T-eacb614a', origem: 'app', estado: 'done', encerrada: true } as Sessao
    const avisos: string[] = []
    let tempo = 1_000_000
    const decisoes = criarDecisoes({
      projeto: () => projeto,
      orquestrador: async () => sessao,
      avisar: async (s, texto) => {
        if (s.encerrada) throw new Error('o terminal do orquestrador não está aberto no app')
        avisos.push(texto)
      },
      agora: () => tempo
    })
    const tasks = (): TaskCartao[] =>
      montarTasks([lerProjeto(projeto)], [], () => null).tasks.map((t) => ({ ...t, orquestrador: sessao.id, orquestradorEstado: sessao.estado }))
    const avisada = () => JSON.parse(readFileSync(join(caminho, '.claude', 'orq', 'tasks', task.id, 'decisoes', 'D-001.json'), 'utf8')).avisadaEm

    expect(await decisoes.entregarPendentes(tasks())).toBe(0)
    expect(avisada()).toBeUndefined()
    expect(andamentoDe(tasks()[0])).toBe('esperando')

    sessao.encerrada = false
    tempo += INTERVALO_DE_REAVISO_MS
    expect(await decisoes.entregarPendentes(tasks())).toBe(1)
    expect(avisos).toEqual([avisoDeDecisao(task.id, 'D-001')])
    expect(avisada()).toBeTruthy()
    expect(andamentoDe(tasks()[0])).toBe('parada')
    tempo += INTERVALO_DE_REAVISO_MS
    expect(await decisoes.entregarPendentes(tasks())).toBe(0)
    expect(avisos).toHaveLength(1)
  })

  it('trocar estratégia grava e avisa o orquestrador', async () => {
    const m = montar('done')
    const entrega = await m.decisoes.trocarEstrategia('r1', m.task, 'direto')
    expect(entrega.aviso).toBe('entregue')
    expect(m.avisos[0]).toContain('trocou a estratégia')
    expect(m.avisos[0]).toContain('Execute você mesmo, sem worker nem rodadas de revisão')
    await expect(m.decisoes.trocarEstrategia('r1', m.task, 'inventada')).rejects.toThrow()
  })

  it('seguir a fila digita a linha fixa, sem gravar nada; com o orquestrador trabalhando ou fechado, não digita (Decisão 71)', async () => {
    const m = montar('done')
    const decisaoAntes = m.arquivo('D-002')
    expect(await m.decisoes.seguirFila('r1', 'C-abc123', m.task)).toEqual({ gravada: false, aviso: 'entregue', motivo: null })
    expect(m.avisos).toEqual([avisoDeFila('C-abc123')])
    expect(m.avisos[0]).toBe('A fila da conversa C-abc123 tem tasks pendentes e nenhuma em andamento. Rode orq.mjs fila --conversa C-abc123 e inicie a primeira.')
    expect(m.arquivo('D-002')).toEqual(decisaoAntes)
    const trabalhando = montar('working')
    expect(await trabalhando.decisoes.seguirFila('r1', 'C-abc123', trabalhando.task)).toMatchObject({ aviso: 'nao-entregue', motivo: 'o orquestrador não está parado' })
    expect(trabalhando.avisos).toEqual([])
    const fechado = montar(null)
    expect((await fechado.decisoes.seguirFila('r1', 'C-abc123', fechado.task)).motivo).toContain('não está aberta')
    await expect(m.decisoes.seguirFila('r9', 'C-abc123', m.task)).rejects.toThrow(/projeto desconhecido/)
  })

  it('trocar estratégia sem o orquestrador parado: o aviso fica guardado; a troca repetida vale a última e sai uma vez', async () => {
    const m = montar('working')
    expect(await m.decisoes.trocarEstrategia('r1', m.task, 'direto')).toMatchObject({ gravada: true, aviso: 'pendente' })
    expect(await m.decisoes.trocarEstrategia('r1', m.task, 'conselheiro')).toMatchObject({ gravada: true, aviso: 'pendente' })
    expect(m.tasks()[0].avisosPendentes).toEqual([expect.objectContaining({ tipo: 'estrategia', texto: avisoDeEstrategia(m.task, 'conselheiro') })])
    expect(andamentoDe(m.tasks()[0])).toBe('esperando')
    ;(m.sessao as Sessao).estado = 'done'
    m.avancar(INTERVALO_DE_REAVISO_MS)
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(1)
    expect(m.avisos).toEqual([avisoDeEstrategia(m.task, 'conselheiro')])
    m.avancar(INTERVALO_DE_REAVISO_MS)
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(0)
    expect(m.tasks()[0].avisosPendentes).toEqual([])
  })

  it('avisos guardados (worker parou, interrompido): com o orquestrador fora ficam no disco; ao voltar saem na ordem, uma vez, mesmo depois de reiniciar o app', async () => {
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-decisoes-'))
    pastas.push(caminho)
    const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
    const { task } = proporTask(caminho, { titulo: 'Importar', pedido: 'notas' })
    responderDecisao(caminho, task.id, 'D-001', 'Confirmar')
    marcarAviso(caminho, task.id, 'D-001')
    confirmarTask(caminho, task.id)
    criarAviso(caminho, task.id, { tipo: 'worker-parou', chave: 'worker-parou:T-0000000a', texto: 'Worker T-0000000a da task importar parou.' })
    criarAviso(caminho, task.id, { tipo: 'worker-interrompido', chave: 'worker-interrompido:T-0000000b', texto: 'Worker T-0000000b da task importar foi interrompido.' })
    let sessao: Sessao | null = null
    const avisos: string[] = []
    let tempo = 1_000_000
    // Cada criarDecisoes é um app aberto: nada do anterior fica em memória.
    const abrirApp = () =>
      criarDecisoes({
        projeto: () => projeto,
        orquestrador: async () => sessao,
        avisar: async (s, texto) => {
          if (s.estado !== 'done') throw new Error('o orquestrador não está parado')
          avisos.push(texto)
          s.estado = 'working'
        },
        agora: () => tempo
      })
    const tasks = (): TaskCartao[] =>
      montarTasks([lerProjeto(projeto)], [], () => null).tasks.map((t) => ({ ...t, orquestrador: sessao?.id ?? null, orquestradorEstado: sessao?.estado ?? null }))

    // Orquestrador ausente (em segundo plano, encerrado): fora do laço, mas nada se perde e a task espera.
    expect(await abrirApp().entregarPendentes(tasks())).toBe(0)
    expect(tasks()[0].avisosPendentes?.map((a) => a.id)).toEqual(['A-001', 'A-002'])
    expect(andamentoDe(tasks()[0])).toBe('esperando')

    // O app reinicia e o orquestrador volta parado: o primeiro sai; o segundo espera ele parar de novo.
    const decisoes = abrirApp()
    sessao = { id: 'T-eacb614a', origem: 'app', estado: 'done' } as Sessao
    tempo += INTERVALO_DE_REAVISO_MS
    expect(await decisoes.entregarPendentes(tasks())).toBe(1)
    expect(avisos).toEqual(['Worker T-0000000a da task importar parou.'])
    expect(lerAviso(caminho, task.id, 'A-001').avisadoEm).toBeTruthy()
    sessao.estado = 'done'
    tempo += INTERVALO_DE_REAVISO_MS
    expect(await decisoes.entregarPendentes(tasks())).toBe(1)
    expect(avisos).toEqual(['Worker T-0000000a da task importar parou.', 'Worker T-0000000b da task importar foi interrompido.'])
    sessao.estado = 'done'
    tempo += INTERVALO_DE_REAVISO_MS
    expect(await decisoes.entregarPendentes(tasks())).toBe(0)
    expect(await abrirApp().entregarPendentes(tasks())).toBe(0)
    expect(avisos).toHaveLength(2)
    expect(andamentoDe(tasks()[0])).toBe('parada')
  })

  it('aviso que não sai fica com o motivo: pelo estado do orquestrador quando nem tenta, sem alerta; preso com ele parado, um alerta só', async () => {
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-decisoes-'))
    pastas.push(caminho)
    const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
    const { task } = proporTask(caminho, { titulo: 'Importar', pedido: 'notas' })
    responderDecisao(caminho, task.id, 'D-001', 'Confirmar')
    marcarAviso(caminho, task.id, 'D-001')
    confirmarTask(caminho, task.id)
    criarAviso(caminho, task.id, { tipo: 'worker-parou', chave: 'worker-parou:T-0000000a', texto: 'Worker T-0000000a da task importar parou.' })
    let sessao: Sessao | null = null
    let recusa: string | null = null
    const avisos: string[] = []
    const logs: string[] = []
    const alertas: { id: string; motivo: string; sessao: string }[] = []
    const diario: Record<string, unknown>[] = []
    let tempo = 1_000_000
    const decisoes = criarDecisoes({
      projeto: () => projeto,
      orquestrador: async () => sessao,
      avisar: async (_s, texto) => {
        if (recusa) throw new Error(recusa)
        avisos.push(texto)
      },
      log: (linha) => logs.push(linha),
      alertar: (a) => alertas.push(a),
      diario: (r) => diario.push(r),
      agora: () => tempo
    })
    const tasks = (): TaskCartao[] =>
      montarTasks([lerProjeto(projeto)], [], () => null).tasks.map((t) => ({ ...t, orquestrador: sessao?.id ?? null, orquestradorEstado: sessao?.estado ?? null }))
    const ciclo = (ms = INTERVALO_DE_REAVISO_MS) => {
      tempo += ms
      return decisoes.entregarPendentes(tasks())
    }
    const espera = () => decisoes.esperaDe('r1', task.id, 'A-001')

    // Sem a sessão do orquestrador: o motivo diz isso; o painel é avisado uma vez da mudança.
    expect(await ciclo()).toBe(0)
    expect(espera()?.motivo).toMatch(/não está aberta/)
    expect(decisoes.esperasMudaram()).toBe(true)
    expect(decisoes.esperasMudaram()).toBe(false)
    // Trabalhando por dez minutos: espera normal, sem alerta e sem repetir o log.
    sessao = { id: 'T-eacb614a', origem: 'app', estado: 'working' } as Sessao
    for (let i = 0; i < 40; i += 1) await ciclo()
    expect(espera()?.motivo).toMatch(/está trabalhando/)
    expect(alertas).toEqual([])
    expect(logs).toHaveLength(2)
    // Esperando o Marcus num pedido: também sem alerta (o pedido já notifica).
    sessao.estado = 'waiting'
    for (let i = 0; i < 10; i += 1) await ciclo()
    expect(espera()?.motivo).toMatch(/esperando você/)
    expect(alertas).toEqual([])

    // Parado e a tela recusando: o motivo da recusa; o alerta só depois de ESPERA_PARA_ALERTAR_MS com o mesmo motivo.
    sessao.estado = 'done'
    recusa = 'a tela mostra um pedido aberto; o aviso sai quando ele parar'
    expect(await ciclo()).toBe(0)
    const desde = tempo
    expect(espera()).toEqual({ motivo: recusa, desde })
    await ciclo(ESPERA_PARA_ALERTAR_MS - INTERVALO_DE_REAVISO_MS)
    expect(alertas).toEqual([])
    await ciclo()
    expect(alertas).toEqual([{ projetoId: 'r1', task: task.id, id: 'A-001', motivo: recusa, sessao: 'T-eacb614a' }])
    await ciclo(ESPERA_PARA_ALERTAR_MS)
    expect(alertas).toHaveLength(1)
    expect(espera()?.desde).toBe(desde)

    // A tela libera: sai uma vez, a espera some e o log fecha a história.
    recusa = null
    expect(await ciclo()).toBe(1)
    expect(avisos).toEqual(['Worker T-0000000a da task importar parou.'])
    expect(espera()).toBeNull()
    expect(decisoes.esperasMudaram()).toBe(true)
    expect(logs.at(-1)).toMatch(/aviso A-001 da task .* entregue depois de \d+ s esperando \(a tela mostra um pedido aberto/)
    // Diário em disco (envio-pelo-chat-nao-chega-ao-agente): uma linha por motivo novo, com o terminal do
    // orquestrador, mesmo quando o laço nem tenta (trabalhando, pedido); dezenas de ciclos, cinco linhas.
    const base = { projetoId: 'r1', task: task.id, id: 'A-001' }
    expect(diario).toEqual([
      { ...base, tipo: 'espera', motivo: expect.stringMatching(/não está aberta/), terminal: null },
      { ...base, tipo: 'espera', motivo: expect.stringMatching(/está trabalhando/), terminal: 'T-eacb614a' },
      { ...base, tipo: 'espera', motivo: expect.stringMatching(/esperando você/), terminal: 'T-eacb614a' },
      { ...base, tipo: 'espera', motivo: recusa ?? 'a tela mostra um pedido aberto; o aviso sai quando ele parar', terminal: 'T-eacb614a' },
      { ...base, tipo: 'entregue', motivo: expect.stringMatching(/^entregue depois de \d+ s esperando \(a tela mostra um pedido aberto/), terminal: 'T-eacb614a' }
    ])
  })

  it('decisão respondida com o aviso recusado pela tela também guarda o motivo (o cartão da decisão mostra)', async () => {
    const m = montar('done')
    const decisoes = criarDecisoes({
      projeto: () => m.projeto,
      orquestrador: async () => m.sessao,
      avisar: async () => {
        throw new Error('há texto sendo digitado no terminal e o rascunho tem anexo colado, que não dá para digitar de volta; o aviso sai quando o campo esvaziar')
      }
    })
    const entrega = await decisoes.responder({ projetoId: 'r1', task: m.task, id: 'D-002' }, 'Sim')
    expect(entrega).toMatchObject({ gravada: true, aviso: 'pendente' })
    expect(decisoes.esperaDe('r1', m.task, 'D-002')?.motivo).toMatch(/anexo colado/)
  })
})

describe('avisos em lote (P-5 da revisão de tokens)', () => {
  const W1 = 'T-0000000a'
  const W2 = 'T-0000000b'
  const W3 = 'T-0000000c'

  /** Task confirmada com D-002 e D-003 abertas, e o orquestrador do app, que volta a trabalhar a cada linha digitada. */
  function comTask() {
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-decisoes-'))
    pastas.push(caminho)
    const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
    const { task } = proporTask(caminho, { titulo: 'Importar', pedido: 'notas' })
    responderDecisao(caminho, task.id, 'D-001', 'Confirmar')
    marcarAviso(caminho, task.id, 'D-001')
    confirmarTask(caminho, task.id)
    criarDecisao(caminho, task.id, { categoria: 'escopo', pergunta: 'Incluir canceladas?', opcoes: ['Sim', 'Não'] })
    criarDecisao(caminho, task.id, { categoria: 'escopo', pergunta: 'E as devolvidas?', opcoes: ['Sim', 'Não'] })
    const sessao = { id: 'T-eacb614a', origem: 'app', estado: 'done' } as Sessao
    const avisos: string[] = []
    const alertas: unknown[] = []
    let recusa: string | null = null
    let tempo = 1_000_000
    const decisoes = criarDecisoes({
      projeto: () => projeto,
      orquestrador: async () => sessao,
      avisar: async (s, texto) => {
        if (recusa) throw new Error(recusa)
        if (s.estado !== 'done') throw new Error('o orquestrador não está parado')
        avisos.push(texto)
        s.estado = 'working'
      },
      alertar: (a) => alertas.push(a),
      agora: () => tempo
    })
    const tasks = (): TaskCartao[] =>
      montarTasks([lerProjeto(projeto)], [], () => null).tasks.map((t) => ({ ...t, orquestrador: sessao.id, orquestradorEstado: sessao.estado }))
    const parou = (w: string) =>
      criarAviso(caminho, task.id, { tipo: 'worker-parou', chave: `worker-parou:${w}`, texto: `Worker ${w} da task ${task.id} parou. Rode "orq.mjs worker ler --id ${w}" e continue.` })
    const interrompido = (w: string, texto = avisoDeWorkerInterrompido(w, task.id)) => criarAviso(caminho, task.id, { tipo: 'worker-interrompido', chave: `worker-interrompido:${w}`, texto })
    const avisada = (id: string) => JSON.parse(readFileSync(join(caminho, '.claude', 'orq', 'tasks', task.id, 'decisoes', `${id}.json`), 'utf8')).avisadaEm
    /** Um ciclo do motor depois de `ms`, com o orquestrador parado de novo. */
    const ciclo = async (ms = INTERVALO_DE_REAVISO_MS) => {
      tempo += ms
      sessao.estado = 'done'
      return decisoes.entregarPendentes(tasks())
    }
    return {
      caminho,
      task: task.id,
      sessao,
      avisos,
      alertas,
      decisoes,
      tasks,
      parou,
      interrompido,
      responder: (id: string) => responderDecisao(caminho, task.id, id, 'Sim'),
      avisada,
      ciclo,
      recusar: (motivo: string | null) => (recusa = motivo),
      avancar: (ms: number) => (tempo += ms)
    }
  }

  it('o texto do lote: exatamente o formato combinado com a skill, sem partes vazias e com singular e plural certos', () => {
    expect(avisoEmLote('importar', { parados: [W1, W2], interrompidos: [W3], decisoes: ['D-001', 'D-002'] })).toBe(
      `Avisos da task importar: workers ${W1}, ${W2} pararam; worker ${W3} foi interrompido pelo reinício do app; decisões D-001, D-002 respondidas. ` +
        'Rode "orq.mjs worker listar --task importar" e leia cada worker com "orq.mjs worker ler --id <W>"; ' +
        'as respostas estão em .claude/orq/tasks/importar/decisoes/<D>.json. Continue.'
    )
    expect(avisoEmLote('importar', { parados: [W1, W2], interrompidos: [], decisoes: [] })).toBe(
      `Avisos da task importar: workers ${W1}, ${W2} pararam. Rode "orq.mjs worker listar --task importar" e leia cada worker com "orq.mjs worker ler --id <W>". Continue.`
    )
    expect(avisoEmLote('importar', { parados: [], interrompidos: [W1, W2], decisoes: [] })).toContain(`workers ${W1}, ${W2} foram interrompidos pelo reinício do app.`)
    expect(avisoEmLote('importar', { parados: [], interrompidos: [], decisoes: ['D-002', 'D-003'] })).toBe(
      'Avisos da task importar: decisões D-002, D-003 respondidas. As respostas estão em .claude/orq/tasks/importar/decisoes/<D>.json. Continue.'
    )
    expect(avisoEmLote('importar', { parados: [W1], interrompidos: [], decisoes: ['D-002'] })).toBe(
      `Avisos da task importar: worker ${W1} parou; decisão D-002 respondida. ` +
        `Rode "orq.mjs worker listar --task importar" e leia o worker com "orq.mjs worker ler --id ${W1}"; ` +
        'a resposta está em .claude/orq/tasks/importar/decisoes/D-002.json. Continue.'
    )
  })

  it('com o orquestrador parado, decisões e avisos de worker pendentes saem numa linha só e todos ficam entregues', async () => {
    const m = comTask()
    m.sessao.estado = 'working'
    m.parou(W1)
    m.parou(W2)
    m.interrompido(W3)
    m.responder('D-002')
    m.responder('D-003')
    // Trabalhando: nada sai, tudo fica no disco.
    expect(await m.decisoes.entregarPendentes(m.tasks())).toBe(0)
    expect(m.avisos).toEqual([])
    expect(await m.ciclo()).toBe(5)
    expect(m.avisos).toEqual([avisoEmLote(m.task, { parados: [W1, W2], interrompidos: [W3], decisoes: ['D-002', 'D-003'] })])
    expect(m.tasks()[0].avisosPendentes).toEqual([])
    expect(m.avisada('D-002')).toBeTruthy()
    expect(m.avisada('D-003')).toBeTruthy()
    for (const id of ['A-001', 'A-002', 'A-003']) expect(lerAviso(m.caminho, m.task, id).avisadoEm).toBeTruthy()
    expect(await m.ciclo()).toBe(0)
    expect(m.avisos).toHaveLength(1)
    expect(andamentoDe(m.tasks()[0])).toBe('parada')
  })

  it('um item sozinho sai com o texto de sempre; o aviso de estratégia e o de worker não retomado nunca vão no lote', async () => {
    const m = comTask()
    m.parou(W1)
    expect(await m.ciclo()).toBe(1)
    expect(m.avisos).toEqual([`Worker ${W1} da task ${m.task} parou. Rode "orq.mjs worker ler --id ${W1}" e continue.`])

    // Não retomado (mesmo tipo, outro texto, com o motivo) e troca de estratégia: cada um sai sozinho, com o texto dele.
    const naoRetomado = `Worker ${W2} da task ${m.task} estava aberto quando o app reiniciou e não foi retomado: pasta removida. Leia com "orq.mjs worker ler --id ${W2}" e decida: abrir outro ou seguir sem ele.`
    m.interrompido(W2, naoRetomado)
    criarAviso(m.caminho, m.task, { tipo: 'estrategia', chave: 'estrategia', texto: avisoDeEstrategia(m.task, 'direto') })
    m.responder('D-002')
    expect(await m.ciclo()).toBe(1)
    expect(m.avisos.at(-1)).toBe(avisoDeDecisao(m.task, 'D-002'))
    expect(await m.ciclo()).toBe(1)
    expect(m.avisos.at(-1)).toBe(naoRetomado)
    expect(await m.ciclo()).toBe(1)
    expect(m.avisos.at(-1)).toBe(avisoDeEstrategia(m.task, 'direto'))
    expect(m.avisos).toHaveLength(4)
  })

  it('o lote sai antes da troca de estratégia, que espera o orquestrador parar de novo', async () => {
    const m = comTask()
    m.parou(W1)
    criarAviso(m.caminho, m.task, { tipo: 'estrategia', chave: 'estrategia', texto: avisoDeEstrategia(m.task, 'direto') })
    m.parou(W2)
    expect(await m.ciclo()).toBe(2)
    expect(m.avisos).toEqual([avisoEmLote(m.task, { parados: [W1, W2], interrompidos: [], decisoes: [] })])
    expect(m.tasks()[0].avisosPendentes?.map((a) => a.tipo)).toEqual(['estrategia'])
    expect(await m.ciclo()).toBe(1)
    expect(m.avisos.at(-1)).toBe(avisoDeEstrategia(m.task, 'direto'))
  })

  it('recusa da tela: todos ficam pendentes com o motivo e um alerta só; liberada, a linha sai uma vez', async () => {
    const m = comTask()
    m.parou(W1)
    m.parou(W2)
    m.responder('D-002')
    m.recusar('a tela mostra um pedido aberto')
    expect(await m.ciclo()).toBe(0)
    for (const id of ['A-001', 'A-002', 'D-002']) expect(m.decisoes.esperaDe('r1', m.task, id)?.motivo).toBe('a tela mostra um pedido aberto')
    for (let i = 0; i < 6; i += 1) await m.ciclo()
    expect(m.alertas).toEqual([expect.objectContaining({ id: 'D-002', motivo: 'a tela mostra um pedido aberto' })])
    m.recusar(null)
    expect(await m.ciclo()).toBe(3)
    expect(m.avisos).toEqual([avisoEmLote(m.task, { parados: [W1, W2], interrompidos: [], decisoes: ['D-002'] })])
    for (const id of ['A-001', 'A-002', 'D-002']) expect(m.decisoes.esperaDe('r1', m.task, id)).toBeNull()
  })

  it('o intervalo de cada item vale: um aviso novo não espera o que acabou de ser tentado, e sai sozinho', async () => {
    const m = comTask()
    m.parou(W1)
    m.recusar('a tela mostra um pedido aberto')
    expect(await m.ciclo()).toBe(0)
    m.recusar(null)
    m.parou(W2)
    // Logo depois da recusa: A-001 ainda está no intervalo; A-002 sai já, com o texto dele.
    expect(await m.ciclo(1_000)).toBe(1)
    expect(m.avisos).toEqual([`Worker ${W2} da task ${m.task} parou. Rode "orq.mjs worker ler --id ${W2}" e continue.`])
    expect(await m.ciclo()).toBe(1)
    expect(m.avisos).toHaveLength(2)
    expect(m.tasks()[0].avisosPendentes).toEqual([])
  })

  it('item já entregue por outro caminho (worker lido) conta como entregue e sai da linha', async () => {
    const m = comTask()
    m.parou(W1)
    m.parou(W2)
    m.responder('D-002')
    const retrato = m.tasks()
    // Entre o retrato e a entrega, o orquestrador leu o W1 e o app marcou o aviso dele.
    marcarAvisoEntregue(m.caminho, m.task, 'A-001')
    m.avancar(INTERVALO_DE_REAVISO_MS)
    expect(await m.decisoes.entregarPendentes(retrato)).toBe(3)
    expect(m.avisos).toEqual([avisoEmLote(m.task, { parados: [W2], interrompidos: [], decisoes: ['D-002'] })])
  })
})

describe('cartão "Confirmar a Tarefa" (T14, AT-T16)', () => {
  const PROPOSTA = { nome: 'Conferir X', pedido: 'Abra a planilha e confira X.', projetoId: 'r1', horario: '0 9 * * *', computerUse: false, apps: [] }

  function montarProposta(opcoes: { salvamento?: SalvamentoDaTarefa; semTarefas?: boolean } = {}) {
    const caminho = mkdtempSync(join(tmpdir(), 'orq-app-proposta-'))
    pastas.push(caminho)
    const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
    const { task } = criarTask(caminho, { titulo: 'Conferir o Excel', pedido: 'todo dia às 9h confira X', criterios: ['proposta'], conversa: 'C-000007' })
    const decisao = criarDecisao(caminho, task.id, { tipo: 'confirmar-tarefa', categoria: 'escopo', pergunta: 'Criar a Tarefa "Conferir X"?', opcoes: [...OPCOES_DA_PROPOSTA], origem: 'orquestrador', tarefa: PROPOSTA })
    const criadas: [Record<string, unknown>, string][] = []
    const avisos: string[] = []
    const decisoes = criarDecisoes({
      projeto: (id) => (id === 'r1' ? projeto : undefined),
      orquestrador: async () => ({ id: 'orq', estado: 'done', terminal: 'term_orq' }) as Sessao,
      avisar: async (_, texto) => {
        avisos.push(texto)
      },
      ...(opcoes.semTarefas
        ? {}
        : {
            criarTarefa: (dados: Record<string, unknown>, origem: string) => {
              criadas.push([dados, origem])
              return opcoes.salvamento ?? { ok: true, motivo: null, programada: `P-00000${criadas.length}` }
            }
          })
    })
    const alvo = { projetoId: 'r1', task: task.id, id: decisao.id as string }
    const arquivo = () => JSON.parse(readFileSync(join(caminho, '.claude', 'orq', 'tasks', task.id, 'decisoes', `${decisao.id}.json`), 'utf8'))
    return { caminho, projeto, task: task.id, alvo, decisoes, criadas, avisos, arquivo }
  }

  it('o retrato lê o tipo e a proposta para o cartão', () => {
    const m = montarProposta()
    const [t] = montarTasks([lerProjeto(m.projeto)], [], () => null).tasks
    const d = t.decisoes.find((x) => x.id === m.alvo.id)
    expect(d).toMatchObject({ tipo: 'confirmar-tarefa', tarefa: PROPOSTA, opcoes: ['Confirmar a Tarefa', 'Recusar'] })
  })

  it('Confirmar cria a Tarefa ativa com o que o cartão mandou (editado), na conversa da task, e grava a resposta com o id', async () => {
    const m = montarProposta()
    const editada = { ...PROPOSTA, nome: 'Conferir X às 10h', horario: '0 10 * * *', atalhosDeSistema: true, ativa: false }
    const entrega = await m.decisoes.responder(m.alvo, OPCAO_CONFIRMAR_TAREFA, editada)
    expect(entrega).toEqual({ gravada: true, aviso: 'entregue', motivo: null })
    expect(m.criadas).toHaveLength(1)
    const [dados, origem] = m.criadas[0]
    expect(origem).toBe('conversa:C-000007')
    // Sempre ativa; atalhos de sistema não vêm do cartão (ficam no padrão do armazém).
    expect(dados).toMatchObject({ nome: 'Conferir X às 10h', horario: '0 10 * * *', ativa: true })
    expect(dados).not.toHaveProperty('atalhosDeSistema')
    expect(m.arquivo().resposta).toBe(respostaDaConfirmacao('Conferir X às 10h', 'P-000001'))
    expect(m.avisos).toEqual([avisoDeDecisao(m.task, m.alvo.id)])
  })

  it('Recusar não cria nada e grava a recusa', async () => {
    const m = montarProposta()
    const entrega = await m.decisoes.responder(m.alvo, OPCAO_RECUSAR_TAREFA, PROPOSTA)
    expect(entrega.gravada).toBe(true)
    expect(m.criadas).toHaveLength(0)
    expect(m.arquivo().resposta).toBe(RESPOSTA_DA_RECUSA)
  })

  it('texto livre volta ao orquestrador como ajuste, sem criar', async () => {
    const m = montarProposta()
    await m.decisoes.responder(m.alvo, 'Melhor às 10h', PROPOSTA)
    expect(m.criadas).toHaveLength(0)
    expect(m.arquivo().resposta).toBe('Ajuste pedido, nenhuma Tarefa foi criada: Melhor às 10h')
  })

  it('validação recusada: nada é gravado e o cartão fica aberto com o motivo', async () => {
    const m = montarProposta({ salvamento: { ok: false, motivo: 'dê um nome à Tarefa' } })
    const entrega = await m.decisoes.responder(m.alvo, OPCAO_CONFIRMAR_TAREFA, { ...PROPOSTA, nome: '' })
    expect(entrega).toEqual({ gravada: false, aviso: 'nao-entregue', motivo: 'a Tarefa não foi criada: dê um nome à Tarefa' })
    expect(m.arquivo().resposta).toBeUndefined()
    expect(m.avisos).toHaveLength(0)
  })

  it('sem a Tarefa do cartão, ou sem as Tarefas ligadas, o Confirmar é recusado sem gravar', async () => {
    const m = montarProposta()
    expect((await m.decisoes.responder(m.alvo, OPCAO_CONFIRMAR_TAREFA)).motivo).toMatch(/não mandou a Tarefa/)
    const s = montarProposta({ semTarefas: true })
    expect((await s.decisoes.responder(s.alvo, OPCAO_CONFIRMAR_TAREFA, PROPOSTA)).motivo).toMatch(/não estão ligadas/)
    expect(m.arquivo().resposta).toBeUndefined()
    expect(s.arquivo().resposta).toBeUndefined()
  })

  it('cartão já respondido não cria outra Tarefa; dois cliques juntos criam uma só', async () => {
    const m = montarProposta()
    const [a, b] = await Promise.all([m.decisoes.responder(m.alvo, OPCAO_CONFIRMAR_TAREFA, PROPOSTA), m.decisoes.responder(m.alvo, OPCAO_CONFIRMAR_TAREFA, PROPOSTA)])
    expect([a.gravada, b.gravada].filter(Boolean)).toHaveLength(1)
    const depois = await m.decisoes.responder(m.alvo, OPCAO_CONFIRMAR_TAREFA, PROPOSTA)
    expect(depois).toMatchObject({ gravada: false, motivo: 'esta decisão já tinha resposta' })
    expect(m.criadas).toHaveLength(1)
  })
})
