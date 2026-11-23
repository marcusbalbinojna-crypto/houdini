// Testes de aceite contra o Orca real, numa pasta de rascunho registrada no Orca (padrão: o projeto "orq-probe").
// Abre UMA sessão do Claude Code com a skill orq (gasta cota) e a fecha ao final.
// Rodar: npm run aceite   (ORQ_ACEITE_PROJETO=<nome do projeto no Orca> troca o projeto)
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Projeto, Sessao } from '@shared/protocolo'
import type { Aviso } from '../../src/main/avisos'
import { criarMotor } from '../../src/main/estado'
import { criarCli } from '../../src/main/orca/cli'

const NOME_DO_PROJETO = process.env.ORQ_ACEITE_PROJETO || 'orq-probe'
const orca = criarCli()
const avisos: Aviso[] = []
let guardados: Projeto[] = []
const motor = criarMotor({
  orca,
  raizDoRepo: resolve(__dirname, '..', '..', '..'),
  janelaVisivel: () => true,
  janelaEmFoco: () => false,
  emitirEstado: () => undefined,
  emitirConversa: () => undefined,
  notificar: (a) => avisos.push(a),
  projetosGuardados: { ler: () => guardados, gravar: (p) => (guardados = p) },
  log: (m) => console.log(`[motor] ${m}`)
})

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Roda ciclos do motor até a condição valer. Devolve o tempo que levou. */
async function ate<T>(
  descricao: string,
  condicao: () => T | null | undefined | false | Promise<T | null | undefined | false>,
  limiteMs: number
): Promise<{ valor: T; ms: number }> {
  const inicio = Date.now()
  while (Date.now() - inicio < limiteMs) {
    await motor.ciclo()
    const valor = await condicao()
    if (valor) return { valor, ms: Date.now() - inicio }
    await pausa(250)
  }
  throw new Error(`não aconteceu em ${limiteMs / 1000} s: ${descricao}`)
}

let projeto: Projeto
let conversa = ''
let sessao: Sessao | null = null
const sessaoAtual = () => (sessao ? motor.sessao(sessao.id) : null)
const medicoes: Record<string, number> = {}

beforeAll(async () => {
  await motor.ciclo()
  const achado = motor.projetos().find((p) => p.nome === NOME_DO_PROJETO)
  if (!achado) throw new Error(`projeto "${NOME_DO_PROJETO}" não está registrado no Orca`)
  projeto = achado
}, 60_000)

afterAll(async () => {
  const s = sessaoAtual()
  if (s?.terminal) await orca(['terminal', 'close', '--terminal', s.terminal]).catch(() => undefined)
  console.log('medições (ms):', JSON.stringify(medicoes))
  console.log('avisos:', JSON.stringify(avisos.map((a) => [a.tipo, a.titulo])))
})

describe('aceite contra o Orca real', () => {
  it('AT-001 / SC1: toda sessão do agent list aparece, com projeto, título e estado', async () => {
    const inicio = Date.now()
    await motor.ciclo()
    medicoes.ciclo = Date.now() - inicio
    const { agents } = await orca<{ agents: { orcaSessionId: string; hostId?: string }[] }>(['agent', 'list'])
    const locais = agents.filter((a) => !a.hostId || a.hostId === 'local').map((a) => a.orcaSessionId)
    const vistas = motor.estado().sessoes.filter((s) => !s.fechada)
    expect(vistas.map((s) => s.id).sort()).toEqual([...locais].sort())
    for (const s of vistas) {
      expect(s.projeto).toBeTruthy()
      expect(['working', 'waiting', 'blocked', 'done']).toContain(s.estado)
    }
  }, 60_000)

  it('AT-009 / AT-008: conversa nova abre o orquestrador no projeto e aparece como "ainda sem task"', async () => {
    expect(motor.estado().skill.estado).toBe('ok')
    const pedido =
      'Teste de aceite do app Orquestrador. Proponha uma task com o título "Teste de aceite do app" e o critério "nada a mudar no projeto". ' +
      'Depois de confirmada, escolha a estratégia direto e conclua a task, sem iniciar workers e sem criar nem editar arquivos fora do registro.'
    ;({ conversa } = await motor.novaConversa(projeto.id, pedido))
    const { valor, ms } = await ate('conversa na lista', () => motor.estado().conversas.find((c) => c.id === conversa) ?? motor.estado().tasks.find((t) => t.conversa === conversa), 90_000)
    medicoes.conversaNaLista = ms
    const id = 'sessao' in valor ? valor.sessao : valor.orquestrador
    sessao = id ? motor.sessao(id) : null
    expect(sessao?.vinculo?.papel).toBe('orquestrador')
  }, 120_000)

  it('AT-008 / AT-015 / SC6: a proposta vira cartão de confirmar e notifica', async () => {
    const { valor: task, ms } = await ate('proposta de task', () => motor.estado().tasks.find((t) => t.conversa === conversa && t.decisoes.some((d) => d.tipo === 'confirmar-task')), 240_000)
    medicoes.proposta = ms
    expect(task.andamento).toBe('a-confirmar')
    await ate('aviso de proposta', () => avisos.find((a) => a.tipo === 'proposta' && a.task === task.chave), 15_000)
  }, 300_000)

  it('AT-007: confirmar pelo app grava a resposta, avisa o orquestrador e ele continua até concluir', async () => {
    const task = motor.estado().tasks.find((t) => t.conversa === conversa)!
    const confirmar = task.decisoes.find((d) => d.tipo === 'confirmar-task' && !d.resposta)!
    await ate('orquestrador parado', () => sessaoAtual()?.estado === 'done', 120_000)
    const entrega = await motor.responderDecisao({ projetoId: task.projetoId, task: task.id, id: confirmar.id }, 'Confirmar')
    expect(entrega.gravada).toBe(true)
    if (entrega.aviso !== 'entregue') console.log('aviso pendente:', entrega.motivo)
    const { ms } = await ate('task concluída', () => motor.estado().tasks.find((t) => t.chave === task.chave && t.estado === 'concluida'), 300_000)
    medicoes.confirmarAteConcluir = ms
    await ate('aviso de concluída', () => avisos.find((a) => a.tipo === 'concluida' && a.task === task.chave), 15_000)
  }, 420_000)

  it('AT-003 / AT-004 / SC3 / SC4: mensagem chega com outro workspace em foco e a resposta aparece na conversa', async () => {
    await ate('orquestrador parado', () => sessaoAtual()?.estado === 'done', 180_000)
    await motor.abrirConversa(sessao!.id)
    const inicio = Date.now()
    const recibo = await motor.enviar(sessao!.id, 'Teste do app: responda apenas com a palavra GIRASSOL.', [])
    medicoes.envio = Date.now() - inicio
    expect(recibo.situacao).not.toBe('nao-entregue')
    const { ms } = await ate(
      'resposta na conversa',
      async () => (await motor.abrirConversa(sessao!.id)).entradas.slice(-3).some((e) => e.papel === 'assistant' && /GIRASSOL/.test(e.texto)),
      120_000
    )
    medicoes.respostaNaConversa = ms
  }, 200_000)

  it('AT-006 / AT-005 / SC5: menu do agente aparece como cartão e a escolha feita no app chega à sessão', async () => {
    await motor.enviar(sessao!.id, 'Teste do app: use a ferramenta AskUserQuestion para perguntar qual cor eu prefiro, com as opções Azul e Verde. Depois responda só com a cor escolhida.', [])
    const { valor: comPedido, ms } = await ate('pedido lido', () => {
      const s = sessaoAtual()
      return s && (s.estado === 'waiting' || s.estado === 'blocked') && s.pedido?.menu ? s : null
    }, 120_000)
    medicoes.pedidoNaTela = ms
    const verde = comPedido.pedido!.menu!.opcoes.find((o) => /Verde/i.test(o.rotulo))!
    expect(avisos.some((a) => a.tipo === 'pedido' && a.sessao === sessao!.id)).toBe(true)
    const resposta = await motor.responderPedido(sessao!.id, verde.tecla, comPedido.pedido!.menu!.assinatura)
    expect(resposta.ok).toBe(true)
    await ate(
      'escolha na conversa',
      async () => (await motor.abrirConversa(sessao!.id)).entradas.slice(-3).some((e) => e.papel === 'assistant' && /Verde/i.test(e.texto)),
      120_000
    )
    await ate('sessão parada de novo', () => sessaoAtual()?.estado === 'done', 60_000)
  }, 300_000)

  it('AT-016 / SC7: fim de turno não notificou; só pedido, proposta e conclusão', () => {
    expect(new Set(avisos.filter((a) => a.sessao === sessao?.id).map((a) => a.tipo))).toEqual(new Set(['proposta', 'concluida', 'pedido']))
  })

  it('AT-019: sessão fechada no Orca fica na lista como fechada, legível e sem escrita', async () => {
    const terminal = sessaoAtual()!.terminal!
    await orca(['terminal', 'close', '--terminal', terminal])
    const { ms } = await ate('sessão fechada', () => sessaoAtual()?.fechada, 15_000)
    medicoes.fechadaNaLista = ms
    const recibo = await motor.enviar(sessao!.id, 'não deve chegar', [])
    expect(recibo.situacao).toBe('nao-entregue')
  }, 30_000)
})
