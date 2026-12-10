// O relógio das Tarefas (T6, Decisão 138), no processo principal: confere ao abrir, a cada virada de minuto e quando o
// computador volta da suspensão ou a tela é desbloqueada. Fechar a janela não para (é o mesmo processo); "Sair" para.
// Anota os intervalos de suspensão, de tela bloqueada e de execução, que dão o motivo real de cada horário perdido, e
// avisa as puladas, que não têm sessão nem execução que avise.
import { type ContextoDoRelogio, type Disparo, type Intervalo, type Programada, type TipoDeIntervalo, decidirDisparos, textoDasPuladas } from '@shared/tarefas'
import { type Armazem, RECUSA_A_RECONFIRMAR, RecusaDaTarefa, novoIdDoDisparo } from './armazem'

/** O `powerMonitor` do Electron, só no que o relógio usa (injetado nos testes). */
export type MonitorDeEnergia = {
  on(evento: 'suspend' | 'resume' | 'lock-screen' | 'unlock-screen', ouvinte: () => void): unknown
  getSystemIdleState?(limiteSegundos: number): string
}

export type Temporizador = {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(alca: unknown): void
}

export type AvisoDaTarefa = { titulo: string; corpo: string; programada: string; disparo: string }

export type DepsDoRelogio = {
  armazem: Armazem
  agora?: () => number
  /** Quando o processo do Houdini subiu. */
  iniciadoEm: number
  /** Quando o Windows ligou (`Date.now() - os.uptime() * 1000`). */
  ligadoEm: number
  powerMonitor?: MonitorDeEnergia
  temporizador?: Temporizador
  /** A Tarefa tem uma execução aberta agora (execucao.ts). */
  emCurso(programada: string): boolean
  /** Abre a sessão do disparo (execucao.ts). O disparo já está gravado, `rodando`. */
  disparar(programada: Programada, disparo: Disparo): void
  notificar(aviso: AvisoDaTarefa): void
  log?: (mensagem: string) => void
}

/** Intervalos guardados na memória; os mais antigos saem (antes do `iniciadoEm` o motivo já é outro). */
const LIMITE_DE_INTERVALOS = 500

const temporizadorReal: Temporizador = {
  setTimeout: (fn, ms) => {
    const t = setTimeout(fn, ms)
    t.unref?.()
    return t
  },
  clearTimeout: (alca) => clearTimeout(alca as ReturnType<typeof setTimeout>)
}

export function criarRelogio(deps: DepsDoRelogio) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const temporizador = deps.temporizador ?? temporizadorReal
  const { armazem } = deps
  let intervalos: Intervalo[] = []
  // Tela bloqueada (R6, Decisão 141): pelos eventos do powerMonitor e pela consulta `getSystemIdleState(1)`, feita ao
  // ligar e a cada conferência (antes de cada disparo). Vale bloqueada se qualquer um dos dois diz que está.
  let bloqueada = false
  let bloqueadaPorEvento = false
  let bloqueadaPelaConsulta = false
  let proxima: unknown = null
  let ligado = false
  let conferindo = false
  let deNovo = false

  function abrir(tipo: TipoDeIntervalo, programada?: string): void {
    intervalos = [...intervalos, { de: agora(), ate: null, tipo, ...(programada ? { programada } : {}) }].slice(-LIMITE_DE_INTERVALOS)
  }
  function fechar(tipo: TipoDeIntervalo, programada?: string): void {
    const t = agora()
    intervalos = intervalos.map((i) => (i.ate === null && i.tipo === tipo && i.programada === programada ? { ...i, ate: t } : i))
  }

  function atualizarBloqueio(): void {
    const antes = bloqueada
    bloqueada = bloqueadaPorEvento || bloqueadaPelaConsulta
    if (bloqueada && !antes) abrir('bloqueada')
    if (!bloqueada && antes) fechar('bloqueada')
  }
  function consultarBloqueio(): void {
    const consulta = deps.powerMonitor?.getSystemIdleState
    if (!consulta) return
    try {
      bloqueadaPelaConsulta = consulta.call(deps.powerMonitor, 1) === 'locked'
    } catch {
      bloqueadaPelaConsulta = false
    }
    atualizarBloqueio()
  }

  const contexto = (p: Programada): ContextoDoRelogio => ({ emCurso: deps.emCurso(p.id), bloqueada, iniciadoEm: deps.iniciadoEm, ligadoEm: deps.ligadoEm, intervalos })

  const disparoNovo = (previstoPara: string, extra: Partial<Disparo>): Disparo => ({
    id: novoIdDoDisparo(),
    previstoPara,
    inicio: new Date(agora()).toISOString(),
    fim: null,
    estado: 'rodando',
    atrasoMin: 0,
    motivo: null,
    resumo: null,
    sessao: null,
    ...extra
  })

  function conferirUma(p: Programada): void {
    const decisao = decidirDisparos(p, new Date(agora()), contexto(p))
    const pulados = decisao.pulados.map((x) => disparoNovo(x.previstoPara, { inicio: null, estado: 'pulado', motivo: x.motivo }))
    for (const d of pulados) armazem.acrescentarDisparo(p.id, d)
    // O conferidoAte vai antes do disparo: uma conferência que entre no meio (fim de execução) não repete o horário.
    armazem.conferido(p.id, decisao.conferidoAte)
    // Vários dias com o mesmo motivo, um aviso só, com o clique no mais recente (T12).
    const porMotivo = new Map<string, Disparo[]>()
    for (const d of pulados) porMotivo.set(d.motivo as string, [...(porMotivo.get(d.motivo as string) ?? []), d])
    for (const [motivo, lista] of porMotivo) {
      deps.notificar({ titulo: p.nome, corpo: textoDasPuladas(lista.length, motivo), programada: p.id, disparo: lista[lista.length - 1].id })
      log(`tarefa ${p.id}: ${lista.length} horário(s) pulado(s) (${motivo})`)
    }
    if (decisao.disparo) {
      const d = disparoNovo(decisao.disparo.previstoPara, { atrasoMin: decisao.disparo.atrasoMin, motivo: decisao.disparo.motivo })
      armazem.acrescentarDisparo(p.id, d)
      log(`tarefa ${p.id}: disparo ${d.id} para ${d.previstoPara}${d.atrasoMin ? ` (${d.atrasoMin} min de atraso: ${d.motivo})` : ''}`)
      deps.disparar(armazem.obter(p.id) ?? p, d)
    }
  }

  /** Uma passada por todas as Tarefas ativas. Reentrante: chamada no meio de outra, roda de novo no fim. */
  function conferir(): void {
    if (conferindo) {
      deNovo = true
      return
    }
    // tarefas.json estragado: o relógio espera o Marcus ver o aviso na tela Tarefas.
    if (armazem.estragado()) return
    consultarBloqueio()
    conferindo = true
    try {
      do {
        deNovo = false
        for (const p of armazem.lista()) {
          // A2: a que espera reconfirmação (Decisão 151) não dispara, nem marcada como ativa.
          if (!p.ativa || p.aReconfirmar) continue
          try {
            conferirUma(p)
          } catch (erro) {
            log(`tarefa ${p.id}: a conferência falhou (${(erro as Error).message})`)
          }
        }
      } while (deNovo)
    } finally {
      conferindo = false
    }
  }

  /** Até a próxima virada de minuto (mais uma folga), realinhado a cada volta. */
  function agendar(): void {
    if (!ligado) return
    const espera = 60_000 - (agora() % 60_000) + 200
    proxima = temporizador.setTimeout(() => {
      proxima = null
      conferir()
      agendar()
    }, espera)
  }

  return {
    iniciar(): void {
      if (ligado) return
      ligado = true
      const pm = deps.powerMonitor
      if (pm) {
        consultarBloqueio()
        pm.on('suspend', () => abrir('suspenso'))
        pm.on('resume', () => {
          fechar('suspenso')
          conferir()
        })
        pm.on('lock-screen', () => {
          bloqueadaPorEvento = true
          atualizarBloqueio()
        })
        pm.on('unlock-screen', () => {
          bloqueadaPorEvento = false
          bloqueadaPelaConsulta = false
          atualizarBloqueio()
          conferir()
        })
      }
      conferir()
      agendar()
    },
    parar(): void {
      ligado = false
      if (proxima !== null) temporizador.clearTimeout(proxima)
      proxima = null
    },
    conferir,
    /**
     * "Rodar agora" (T1): um disparo na hora, sem mexer no `conferidoAte`; também numa Tarefa pausada. Nunca na que
     * mudou fora do Houdini e espera reconfirmação (Decisão 151).
     */
    rodarAgora(id: string): Disparo {
      const p = armazem.obter(id)
      if (!p) throw new RecusaDaTarefa('esta Tarefa não existe mais')
      if (p.aReconfirmar) throw new RecusaDaTarefa(RECUSA_A_RECONFIRMAR)
      if (deps.emCurso(id)) throw new RecusaDaTarefa('esta Tarefa já está rodando')
      const t = new Date(agora()).toISOString()
      const d = disparoNovo(t, { motivo: 'rodar agora' })
      armazem.acrescentarDisparo(id, d)
      deps.disparar(armazem.obter(id) ?? p, d)
      return d
    },
    /** A execução de uma Tarefa começou ou terminou: anotada para o motivo; o fim confere de novo (T8). */
    inicioDaExecucao(programada: string): void {
      abrir('em-curso', programada)
    },
    fimDaExecucao(programada: string): void {
      fechar('em-curso', programada)
      if (ligado) conferir()
    },
    /** A tela está bloqueada agora (R6: Tarefa com computer use não começa bloqueada; fica atrasada até desbloquear). */
    bloqueada: (): boolean => bloqueada,
    intervalos: (): Intervalo[] => intervalos
  }
}

export type Relogio = ReturnType<typeof criarRelogio>
