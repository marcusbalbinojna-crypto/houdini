// A execução de cada disparo (Decisões 137 e 139): abre a sessão `tarefa`, acompanha o estado dela pelas mudanças do
// motor, lê a linha RESULTADO quando ela para, encerra a sessão, segura o tempo máximo (R5) e avisa o fim (T12). Na
// Tarefa com computer use (U4), ouve as linhas de ação da central: a trava R6 (tela bloqueada no meio) vira "precisa
// de você".
import type { EstadoSessao } from '@shared/protocolo'
import { type Disparo, MOTIVO_SEM_RESULTADO, MOTIVO_TELA_BLOQUEADA, type Programada, lerResultado, textoDaNotificacao } from '@shared/tarefas'
import type { Armazem } from './armazem'
import type { AvisoDaTarefa, Temporizador } from './relogio'

/** O que a execução vê de uma sessão de Tarefa (sessoesDoApp.ts). Nulo: a sessão não está no catálogo. */
export type SituacaoDaSessaoDaTarefa = {
  /** O processo está vivo. */
  viva: boolean
  estado: EstadoSessao
  ultimaMensagem: string
  /** O Marcus escreveu na sessão depois do pedido de abertura. */
  digitou: boolean
}

export type SessoesDaTarefa = {
  /** Abre a sessão `tarefa` do disparo e devolve o terminal. Lança com o motivo (sem `claude`, projeto sumido). */
  abrir(programada: Programada, disparo: Disparo): string
  situacao(sessao: string): SituacaoDaSessaoDaTarefa | null
  encerrar(sessao: string): void
}

export type DepsDaExecucao = {
  armazem: Armazem
  /** Os terminais do app; nulo enquanto não subiram (ou não sobem). */
  sessoes(): SessoesDaTarefa | null
  agora?: () => number
  temporizador?: Temporizador
  notificar(aviso: AvisoDaTarefa): void
  /** Começo e fim de cada execução, para os intervalos do relógio (motivo "em curso", Decisão 138). */
  aoComecar?(programada: string): void
  aoTerminar?(programada: string): void
  log?: (mensagem: string) => void
}

export const MOTIVO_DO_SAIR = 'o Houdini saiu'
export const MOTIVO_SESSAO_ENCERRADA = 'a sessão foi encerrada antes do resultado'
export const MOTIVO_SEM_TERMINAIS = 'os terminais do app não estão disponíveis'

type EmCurso = {
  programada: string
  disparo: string
  nome: string
  sessao: string
  /** Estado da sessão na última olhada; a passagem para `done` é um Stop. */
  ultimoEstado: EstadoSessao
  /** Resultado final gravado (FEITO ou FALHOU com o Marcus na sessão): só falta a sessão fechar. */
  fechado: boolean
  /** A sessão respondeu PRECISA DE VOCÊ: fica aberta para o Marcus até o tempo máximo (T10). */
  pediuVoce: boolean
  /** Uma ação real voltou com a trava R6 e o Marcus já foi avisado: o PRECISA DE VOCÊ que vier depois não avisa de novo. */
  avisouBloqueio: boolean
  tempo: unknown
}

const temporizadorReal: Temporizador = {
  setTimeout: (fn, ms) => {
    const t = setTimeout(fn, ms)
    t.unref?.()
    return t
  },
  clearTimeout: (alca) => clearTimeout(alca as ReturnType<typeof setTimeout>)
}

export function criarExecucao(deps: DepsDaExecucao) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const temporizador = deps.temporizador ?? temporizadorReal
  const { armazem } = deps
  const emCurso = new Map<string, EmCurso>()
  const agoraIso = (): string => new Date(agora()).toISOString()

  function mudar(e: Pick<EmCurso, 'programada' | 'disparo'>, mudanca: Partial<Omit<Disparo, 'id'>>): Disparo | null {
    return armazem.mudarDisparo(e.programada, e.disparo, mudanca)
  }

  function avisar(nome: string, programada: string, d: Disparo | null): void {
    if (!d) return
    deps.notificar({ titulo: nome, corpo: textoDaNotificacao(d), programada, disparo: d.id })
  }

  /** A execução sai da lista; a sessão é encerrada quando pedido. O relógio confere de novo (fim de "em curso"). */
  function terminar(e: EmCurso, encerrarSessao: boolean): void {
    if (emCurso.get(e.disparo) !== e) return
    emCurso.delete(e.disparo)
    temporizador.clearTimeout(e.tempo)
    const atual = armazem.obter(e.programada)?.disparos.find((d) => d.id === e.disparo)
    if (atual && !atual.fim) mudar(e, { fim: agoraIso() })
    if (encerrarSessao) {
      try {
        deps.sessoes()?.encerrar(e.sessao)
      } catch (erro) {
        log(`tarefa ${e.programada}: não consegui encerrar a sessão ${e.sessao} (${(erro as Error).message})`)
      }
    }
    deps.aoTerminar?.(e.programada)
  }

  /** O tempo máximo passou (R5): encerra a sessão, `parado-pelo-tempo`, avisa. Já com resultado final, só encerra. */
  function estourou(e: EmCurso): void {
    if (emCurso.get(e.disparo) !== e) return
    if (!e.fechado) {
      const d = mudar(e, { estado: 'parado-pelo-tempo', fim: agoraIso() })
      avisar(e.nome, e.programada, d)
      log(`tarefa ${e.programada}: disparo ${e.disparo} parado pelo tempo máximo`)
    }
    terminar(e, true)
  }

  function olhar(e: EmCurso, s: SessoesDaTarefa): void {
    const sit = s.situacao(e.sessao)
    // A sessão saiu (o Marcus encerrou, o processo caiu): sem resultado, a não ser que um já tenha sido gravado.
    if (!sit || !sit.viva) {
      if (!e.fechado && !e.pediuVoce) avisar(e.nome, e.programada, mudar(e, { estado: 'sem-resultado', motivo: MOTIVO_SESSAO_ENCERRADA, fim: agoraIso() }))
      terminar(e, false)
      return
    }
    const antes = e.ultimoEstado
    e.ultimoEstado = sit.estado
    if (e.fechado) return
    const atual = armazem.obter(e.programada)?.disparos.find((d) => d.id === e.disparo)
    if (!atual) {
      // A Tarefa (ou o disparo) foi apagada no meio: a sessão fica, a execução sai.
      terminar(e, false)
      return
    }
    // Pedido de permissão ou pergunta sem ninguém olhando (T10, A-C7).
    if (sit.estado === 'waiting' && atual.estado === 'rodando') {
      avisar(e.nome, e.programada, mudar(e, { estado: 'precisa-de-voce' }))
      return
    }
    // O Marcus respondeu: volta a rodar (o resultado PRECISA DE VOCÊ gravado continua até um novo Stop).
    if (sit.estado === 'working' && atual.estado === 'precisa-de-voce' && !e.pediuVoce) {
      mudar(e, { estado: 'rodando' })
      return
    }
    if (sit.estado !== 'done' || antes === 'done') return
    // Parou (gancho Stop): a última mensagem decide (T9).
    const r = lerResultado(sit.ultimaMensagem)
    if (!r) {
      // Com o Marcus na sessão, quem decide é o próximo Stop com a linha.
      if (sit.digitou) return
      avisar(e.nome, e.programada, mudar(e, { estado: 'sem-resultado', motivo: MOTIVO_SEM_RESULTADO, fim: agoraIso() }))
      terminar(e, true)
      return
    }
    if (r.estado === 'precisa-de-voce') {
      e.pediuVoce = true
      const d = mudar(e, { estado: 'precisa-de-voce', resumo: r.resumo })
      if (e.avisouBloqueio) e.avisouBloqueio = false
      else avisar(e.nome, e.programada, d)
      return
    }
    const d = mudar(e, { estado: r.estado, resumo: r.resumo, fim: agoraIso(), ...(r.estado === 'falhou' ? { motivo: null } : {}) })
    avisar(e.nome, e.programada, d)
    // O Marcus escreveu nela: a sessão fica aberta para ele (até o tempo máximo).
    if (sit.digitou) {
      e.fechado = true
      return
    }
    terminar(e, true)
  }

  return {
    /** Abre a sessão do disparo (o relógio já gravou o disparo como `rodando`). Falha ao abrir: `falhou`, com aviso. */
    disparar(programada: Programada, disparo: Disparo): void {
      const alvo = { programada: programada.id, disparo: disparo.id }
      const s = deps.sessoes()
      let sessao: string
      try {
        if (!s) throw new Error(MOTIVO_SEM_TERMINAIS)
        sessao = s.abrir(programada, disparo)
      } catch (erro) {
        const motivo = (erro as Error).message || 'a sessão não abriu'
        log(`tarefa ${programada.id}: disparo ${disparo.id} não abriu (${motivo})`)
        avisar(programada.nome, programada.id, mudar(alvo, { estado: 'falhou', motivo, fim: agoraIso() }))
        return
      }
      mudar(alvo, { sessao, inicio: agoraIso() })
      const e: EmCurso = { ...alvo, nome: programada.nome, sessao, ultimoEstado: 'working', fechado: false, pediuVoce: false, avisouBloqueio: false, tempo: null }
      e.tempo = temporizador.setTimeout(() => estourou(e), programada.tempoMaximoMin * 60_000)
      emCurso.set(disparo.id, e)
      deps.aoComecar?.(programada.id)
      log(`tarefa ${programada.id}: disparo ${disparo.id} abriu a sessão ${sessao}`)
    },
    /** As sessões mudaram (gancho, saída do processo): cada execução olha a sua. */
    aoMudarSessoes(): void {
      const s = deps.sessoes()
      if (!s) return
      for (const e of [...emCurso.values()]) {
        try {
          olhar(e, s)
        } catch (erro) {
          log(`tarefa ${e.programada}: ${(erro as Error).message}`)
        }
      }
    },
    /**
     * Uma linha de ação do computer use chegou pela central (Decisão 135). Com a trava R6 (a tela bloqueou no meio e o
     * servidor recusou a ação real), a execução vira "precisa de você" com o motivo "tela bloqueada", avisa uma vez e a
     * sessão fica aberta para o Marcus até o tempo máximo, como no PRECISA DE VOCÊ (R6, AT-T12).
     */
    aoLinhaDeAcao(sessao: string, linha: unknown): void {
      const trava = (linha as { trava?: unknown } | null)?.trava
      if (trava !== 'R6') return
      const e = [...emCurso.values()].find((x) => x.sessao === sessao)
      if (!e || e.fechado) return
      const atual = armazem.obter(e.programada)?.disparos.find((d) => d.id === e.disparo)
      if (!atual || atual.estado !== 'rodando') return
      e.pediuVoce = true
      e.avisouBloqueio = true
      log(`tarefa ${e.programada}: a tela bloqueou no meio do disparo ${e.disparo}; precisa de você`)
      avisar(e.nome, e.programada, mudar(e, { estado: 'precisa-de-voce', motivo: MOTIVO_TELA_BLOQUEADA }))
    },
    emCurso: (programada: string): boolean => [...emCurso.values()].some((e) => e.programada === programada),
    /** O terminal da execução em curso de uma Tarefa, para a tela ligar o histórico à sessão. */
    sessaoEmCurso: (programada: string): string | null => [...emCurso.values()].find((e) => e.programada === programada)?.sessao ?? null,
    /**
     * Disparos que ficaram abertos de uma execução anterior do app (saiu sem passar por `aoSair`, ou caiu): `rodando`
     * vira `falhou` com "o Houdini saiu"; o resto ganha o fim. Chamado uma vez, antes do relógio e depois da reanexação
     * dos terminais. M4: a sessão de um desses disparos que seguiu viva no serviço volta reanexada sem a execução, e
     * portanto sem o tempo máximo (R5): é encerrada, como na saída (Decisão 137).
     */
    recuperar(): void {
      const sessoes = deps.sessoes()
      for (const p of armazem.lista()) {
        for (const d of p.disparos) {
          if (d.fim || d.estado === 'pulado' || emCurso.has(d.id)) continue
          const sit = d.sessao && sessoes ? sessoes.situacao(d.sessao) : null
          if (d.sessao && sessoes && sit?.viva && !sit.digitou) {
            log(`tarefa ${p.id}: a sessão ${d.sessao} do disparo ${d.id} seguiu viva depois da saída do app e foi encerrada`)
            try {
              sessoes.encerrar(d.sessao)
            } catch (erro) {
              log(`tarefa ${p.id}: não consegui encerrar ${d.sessao} (${(erro as Error).message})`)
            }
          }
          if (d.estado === 'rodando') armazem.mudarDisparo(p.id, d.id, { estado: 'falhou', motivo: MOTIVO_DO_SAIR, fim: agoraIso() })
          else armazem.mudarDisparo(p.id, d.id, { fim: agoraIso() })
        }
      }
    },
    /** O app está saindo: as execuções abertas terminam como `falhou` (a sessão de Tarefa não volta sozinha). */
    aoSair(): void {
      const sessoes = deps.sessoes()
      for (const e of [...emCurso.values()]) {
        // A sessão não é retomada (Decisão 137): sem o Marcus nela, não fica viva no serviço de terminais depois do app.
        const sit = sessoes?.situacao(e.sessao)
        if (sessoes && sit?.viva && !sit.digitou) {
          try {
            sessoes.encerrar(e.sessao)
          } catch (erro) {
            log(`tarefa: não consegui encerrar ${e.sessao} na saída (${(erro as Error).message})`)
          }
        }
        if (!e.fechado && !e.pediuVoce) mudar(e, { estado: 'falhou', motivo: MOTIVO_DO_SAIR, fim: agoraIso() })
        else mudar(e, { fim: agoraIso() })
        temporizador.clearTimeout(e.tempo)
        emCurso.delete(e.disparo)
      }
    }
  }
}

export type Execucao = ReturnType<typeof criarExecucao>
