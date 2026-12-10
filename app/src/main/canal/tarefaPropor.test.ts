// `orq.mjs tarefa propor` no canal do app (T14, AT-T16): a proposta vira a decisão `confirmar-tarefa` da task, nunca
// uma Tarefa.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarTask, listarDecisoes, pastaTask } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { OPCOES_DA_PROPOSTA, type PropostaDeTarefa } from '@shared/propostaDeTarefa'
import { MENSAGEM_SEM_COMPUTER_USE } from '@shared/tarefas'
import { conferirSemprePermitido } from '../preferencias'
import { type DepsDosWorkers, type VinculoDoOrquestrador, criarWorkers } from './workers'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const ORQUESTRADOR = 'T-0000000a'

/** A conferência da central (U4), com a lista negada e os protegidos de verdade. `indisponivel`: a chave desabilitada. */
const computerDaCentral = (indisponivel: string | null = null) => ({ indisponivel, conferirApp: (e: unknown) => conferirSemprePermitido(e, 'C:\\Houdini\\Houdini.exe') })

function montar(opcoes: { confirmada?: boolean; pendente?: boolean; falsa?: boolean; computer?: ReturnType<typeof computerDaCentral> | null } = {}) {
  const projeto = mkdtempSync(join(tmpdir(), 'orq-tarefa-propor-'))
  pastas.push(projeto)
  const { task } = criarTask(projeto, { titulo: 'Conferir o Excel', pedido: 'todo dia às 9h confira X no Excel', criterios: ['proposta'], conversa: 'C-000001' })
  const vinculo: VinculoDoOrquestrador = {
    projetoId: 'r1',
    projetoCaminho: projeto,
    task: task.id,
    confirmada: opcoes.confirmada ?? true,
    concluida: false,
    ...(opcoes.pendente ? { pendente: true } : {}),
    pasta: projeto
  }
  const gravadas: [string, string, PropostaDeTarefa][] = []
  const deps = {
    vinculoDoTerminal: (t: string, id: string) => (t === ORQUESTRADOR && id === task.id ? vinculo : null),
    limitePorTask: 8,
    ...(opcoes.computer !== undefined ? { computerDaTarefa: () => opcoes.computer } : {}),
    ...(opcoes.falsa
      ? {
          gravarProposta: (caminho: string, id: string, proposta: PropostaDeTarefa) => {
            gravadas.push([caminho, id, proposta])
            return { id: 'D-009' }
          }
        }
      : {})
  } as unknown as DepsDosWorkers
  const w = criarWorkers(deps)
  const propor = (dados: Record<string, unknown>, terminal = ORQUESTRADOR) => w.executar(terminal, { tipo: 'worker', comando: 'tarefa-propor', task: task.id, ...dados })
  const decisoes = () => listarDecisoes(pastaTask(projeto, task.id)) as Record<string, unknown>[]
  return { projeto, task: task.id, propor, gravadas, decisoes }
}

const BASE = { nome: 'Conferir X', pedido: 'Abra a planilha e confira X.', horario: '0 9 * * *' }

describe('tarefa-propor (T14)', () => {
  it('grava o cartão "Confirmar a Tarefa" na task, com a proposta conferida, e não cria Tarefa (AT-T16)', async () => {
    const m = montar()
    const r = (await m.propor({ ...BASE, apps: ['excel=Excel'] })) as { decisao: string; tarefa: PropostaDeTarefa; situacao: string }
    expect(r.decisao).toBe('D-001')
    expect(r.situacao).toContain('nada foi criado')
    const [d] = m.decisoes()
    expect(d).toMatchObject({
      id: 'D-001',
      tipo: 'confirmar-tarefa',
      pergunta: 'Criar a Tarefa "Conferir X"?',
      opcoes: [...OPCOES_DA_PROPOSTA],
      origem: 'orquestrador',
      tarefa: { nome: 'Conferir X', pedido: 'Abra a planilha e confira X.', projetoId: 'r1', horario: '0 9 * * *', computerUse: false, apps: [{ executavel: 'excel', nome: 'Excel' }] }
    })
    expect(d.resposta).toBeUndefined()
    // O evento da task registra a proposta como decisão criada.
    expect(readFileSync(join(pastaTask(m.projeto, m.task), 'eventos.jsonl'), 'utf8')).toContain('"decisao-criada"')
  })

  it('o projeto da Tarefa é sempre o da task do orquestrador, mesmo que o pedido traga outro', async () => {
    const m = montar({ falsa: true })
    await m.propor({ ...BASE, projetoId: 'outro' })
    expect(m.gravadas[0][2].projetoId).toBe('r1')
  })

  it('--app sem nome usa o executável; horário com espaços extras é normalizado', async () => {
    const m = montar({ falsa: true })
    await m.propor({ ...BASE, horario: ' 30  8 * * 1-5 ', apps: ['calc'] })
    expect(m.gravadas[0][2]).toMatchObject({ horario: '30 8 * * 1-5', apps: [{ executavel: 'calc', nome: 'calc' }] })
  })

  it('recusa horário, nome ou pedido inválidos com o motivo de cada um, sem gravar nada', async () => {
    const m = montar({ falsa: true })
    await expect(m.propor({ ...BASE, horario: 'todo dia às 9h' })).rejects.toThrow(/--horario: o horário avançado tem 5 campos/)
    await expect(m.propor({ ...BASE, nome: '' })).rejects.toThrow(/--nome: dê um nome/)
    await expect(m.propor({ ...BASE, pedido: '  ' })).rejects.toThrow(/--pedido: escreva o que a Tarefa deve fazer/)
    await expect(m.propor({ ...BASE, apps: ['=Excel'] })).rejects.toThrow(/--app: lista de apps inválida/)
    expect(m.gravadas).toHaveLength(0)
  })

  it('só o orquestrador da task confirmada e iniciada propõe: outro terminal, task pendente ou a confirmar são recusados', async () => {
    const outro = montar({ falsa: true })
    await expect(outro.propor(BASE, 'T-0000000b')).rejects.toThrow(/só o orquestrador de uma task confirmada/)
    const pendente = montar({ falsa: true, pendente: true })
    await expect(pendente.propor(BASE)).rejects.toThrow(/pendente na fila/)
    const aConfirmar = montar({ falsa: true, confirmada: false })
    await expect(aConfirmar.propor(BASE)).rejects.toThrow(/só o orquestrador de uma task confirmada/)
    expect([...outro.gravadas, ...pendente.gravadas, ...aConfirmar.gravadas]).toHaveLength(0)
  })

  it('falha ao gravar a decisão volta como recusa com o motivo', async () => {
    const m = montar()
    rmSync(pastaTask(m.projeto, m.task), { recursive: true, force: true })
    await expect(m.propor(BASE)).rejects.toThrow(/não consegui gravar a proposta na task/)
  })

  describe('com --computer-use (U4)', () => {
    const COM_COMPUTER = { ...BASE, nome: 'Somar', pedido: 'Some 2 e 3 na Calculadora.', computerUse: true }

    it('com o computer use disponível, a proposta passa pela conferência da central e grava a lista de apps', async () => {
      const m = montar({ falsa: true, computer: computerDaCentral() })
      const r = (await m.propor({ ...COM_COMPUTER, apps: ['Calc.exe=Calculadora', 'calc', 'excel'] })) as { tarefa: PropostaDeTarefa }
      // Como no formulário: a chave do executável, sem repetir.
      expect(r.tarefa).toMatchObject({ computerUse: true, apps: [{ executavel: 'calc', nome: 'Calculadora' }, { executavel: 'excel', nome: 'excel' }] })
      expect(m.gravadas[0][2]).toMatchObject({ computerUse: true, apps: [{ executavel: 'calc', nome: 'Calculadora' }, { executavel: 'excel', nome: 'excel' }] })
    })

    it('app da lista negada ou lista vazia: recusada com o motivo do --app, sem gravar', async () => {
      const m = montar({ falsa: true, computer: computerDaCentral() })
      await expect(m.propor({ ...COM_COMPUTER, apps: ['calc', 'cmd'] })).rejects.toThrow(/--app: cmd: .*lista negada/)
      await expect(m.propor({ ...COM_COMPUTER, apps: ['C:\\Houdini\\Houdini.exe'] })).rejects.toThrow(/--app: .*janela do Houdini/)
      await expect(m.propor({ ...COM_COMPUTER, apps: [] })).rejects.toThrow(/--app: escolha pelo menos um app/)
      expect(m.gravadas).toHaveLength(0)
    })

    it('sem a central, ou com a chave desabilitada, a proposta com computer use é recusada com o motivo', async () => {
      const semCentral = montar({ falsa: true, computer: null })
      await expect(semCentral.propor({ ...COM_COMPUTER, apps: ['calc'] })).rejects.toThrow(`--computer-use: ${MENSAGEM_SEM_COMPUTER_USE}`)
      const desabilitada = montar({ falsa: true, computer: computerDaCentral('precisa do Node.js instalado, como os ganchos') })
      await expect(desabilitada.propor({ ...COM_COMPUTER, apps: ['calc'] })).rejects.toThrow('--computer-use: precisa do Node.js instalado, como os ganchos')
      expect([...semCentral.gravadas, ...desabilitada.gravadas]).toHaveLength(0)
    })
  })
})
