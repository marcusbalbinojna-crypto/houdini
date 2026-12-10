// As Tarefas montadas para o app: o armazém, o relógio, a execução e o "Abrir com o Windows" ligados entre si, o
// retrato para a tela e as ações que a ponte (ponte.ts) atende. Sem Electron aqui: o `index.ts` injeta o
// `powerMonitor`, o `app` do login item, as sessões e a notificação.
import { type OrigemDaProgramada, type RetratoDasTarefas, type SalvamentoDaTarefa, proximos, validarProgramada } from '@shared/tarefas'
import { type Armazem, RecusaDaTarefa, criarArmazem } from './armazem'
import { type Execucao, type SessoesDaTarefa, criarExecucao } from './execucao'
import { type ApiDoLogin, type LoginItem, type PreferenciaDoLogin, criarLoginItem } from './loginItem'
import { type AvisoDaTarefa, type MonitorDeEnergia, type Relogio, criarRelogio } from './relogio'

export type DepsDasTarefas = {
  /** `tarefas.json` na pasta de dados (T5). */
  arquivo: string
  agora?: () => number
  iniciadoEm: number
  ligadoEm: number
  powerMonitor?: MonitorDeEnergia
  sessoes(): SessoesDaTarefa | null
  /** Os ids da lista de projetos do app, para validar a Tarefa. */
  projetos(): string[]
  login: { api: ApiDoLogin; empacotado: boolean; caminho: string; preferencia(): PreferenciaDoLogin }
  notificar(aviso: AvisoDaTarefa): void
  /** Uma Tarefa ou um disparo mudou: o motor refaz o retrato. */
  aoMudar(): void
  log?: (mensagem: string) => void
}

export function criarTarefas(deps: DepsDasTarefas) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const armazem: Armazem = criarArmazem({ arquivo: deps.arquivo, agora, aoMudar: () => deps.aoMudar(), log })
  let relogio: Relogio | null = null
  const execucao: Execucao = criarExecucao({
    armazem,
    sessoes: deps.sessoes,
    agora,
    notificar: deps.notificar,
    aoComecar: (p) => relogio?.inicioDaExecucao(p),
    aoTerminar: (p) => relogio?.fimDaExecucao(p),
    log
  })
  relogio = criarRelogio({
    armazem,
    agora,
    iniciadoEm: deps.iniciadoEm,
    ligadoEm: deps.ligadoEm,
    powerMonitor: deps.powerMonitor,
    emCurso: (p) => execucao.emCurso(p),
    disparar: (p, d) => execucao.disparar(p, d),
    notificar: deps.notificar,
    log
  })
  const relogioCriado = relogio
  const login: LoginItem = criarLoginItem({ ...deps.login, existeTarefaAtiva: () => armazem.lista().some((p) => p.ativa), log })

  /** Ações da tela: a recusa volta como motivo, nunca como erro solto. */
  function tentar(fn: () => void): { ok: boolean; motivo: string | null } {
    try {
      fn()
      return { ok: true, motivo: null }
    } catch (erro) {
      if (erro instanceof RecusaDaTarefa) return { ok: false, motivo: erro.message }
      throw erro
    }
  }

  return {
    /** Fecha os disparos de uma execução anterior que ficaram abertos, confere já e passa a conferir a cada minuto. */
    iniciar(): void {
      execucao.recuperar()
      login.atualizar()
      relogioCriado.iniciar()
    },
    /** "Sair" (T6): o relógio para; as execuções abertas terminam como "o Houdini saiu". */
    parar(): void {
      relogioCriado.parar()
      execucao.aoSair()
    },
    aoMudarSessoes: (): void => execucao.aoMudarSessoes(),
    /** Confere os horários agora (o relógio já faz a cada minuto; o aceite chama com o relógio injetado). */
    conferir: (): void => relogioCriado.conferir(),
    retrato(): RetratoDasTarefas {
      const de = new Date(agora())
      const estragado = armazem.estragado()
      return {
        programadas: armazem.lista().map((p) => ({ ...p, proximo: p.ativa ? (proximos(p.horario, de, 1)[0]?.toISOString() ?? null) : null, sessaoEmCurso: execucao.sessaoEmCurso(p.id) })),
        estragado: estragado ? { copia: estragado.copia } : null,
        abrirComOWindows: login.situacao()
      }
    },
    /** `origem`: quem pediu a Tarefa nova; o cartão "Confirmar a Tarefa" (T14) passa a conversa da task. */
    salvar(id: string | null, dados: unknown, origem: OrigemDaProgramada = 'marcus'): SalvamentoDaTarefa {
      const v = validarProgramada(dados, deps.projetos())
      if (!v.ok) return { ok: false, motivo: Object.values(v.erros)[0] ?? 'Tarefa inválida', erros: v.erros }
      try {
        const p = id ? armazem.editar(id, v.valor) : armazem.criar(v.valor, origem)
        login.atualizar()
        relogioCriado.conferir()
        return { ok: true, motivo: null, programada: p.id }
      } catch (erro) {
        if (erro instanceof RecusaDaTarefa) return { ok: false, motivo: erro.message }
        throw erro
      }
    },
    pausar: (id: string, ativa: boolean) =>
      tentar(() => {
        armazem.pausar(id, ativa)
        login.atualizar()
      }),
    rodarAgora: (id: string) => tentar(() => void relogioCriado.rodarAgora(id)),
    apagar: (id: string) =>
      tentar(() => {
        armazem.apagar(id)
        login.atualizar()
      }),
    verAviso(): void {
      armazem.verEstragado()
      relogioCriado.conferir()
    },
    /** A preferência do "Abrir com o Windows" mudou (bandeja). */
    atualizarLogin(): void {
      login.atualizar()
      deps.aoMudar()
    },
    situacaoDoLogin: () => login.situacao()
  }
}

export type Tarefas = ReturnType<typeof criarTarefas>
