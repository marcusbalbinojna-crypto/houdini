import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { confirmarTask, criarAviso, criarDecisao, lerAviso, marcarAviso, proporTask, responderDecisao } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { andamentoDe } from '@shared/andamento'
import type { Projeto, Sessao, TaskCartao } from '@shared/protocolo'
import { INTERVALO_DE_REAVISO_MS, avisoDeDecisao, avisoDeEstrategia, avisoDeFila, criarDecisoes } from './decisoes'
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
    expect(m.avisos[0]).toContain('worker só, sem rodadas de revisão')
    expect(m.avisos[0]).not.toContain('você mesmo')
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
})
