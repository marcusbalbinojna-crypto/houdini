// Vigia de quadros (mapa do congelamento, seção 5 B). Nos dois congelamentos de 17/12 a tela seguia viva, recebia o
// estado e relatava a cada 10 s, mas não pintava nenhum quadro por 17 e 61 min: o compositor ou a GPU do Chromium
// parou, e só o "Reiniciar o Houdini" trazia a janela de volta. O vigia junta o relato da tela (`desempenho.tela`) com
// o estado da janela no main e, quando a tela não pinta por ~30 s seguidos, sobe um degrau de cada vez, esperando
// outros ~30 s entre um e outro para ver se os quadros voltaram:
//   1. `webContents.invalidate()`: pede um quadro novo, o mais barato;
//   2. recriar a janela (GPU e renderer novos para ela, o main e os terminais seguem);
//   3. o último recurso, `criarUltimoRecurso`: avisa (ou reinicia o app, no modo automático).
// Puro, sem Electron: o relógio, a janela e as ações vêm de fora (como `adiar.ts`), e os testes usam relatos falsos.
import type { RelatoDaTela } from './desempenho'

/** Tempo seguido sem quadro, com a tela visível e estados chegando, que sobe um degrau. */
export const LIMIAR_DO_VIGIA_MS = 30_000
/**
 * Relato que chega mais que isto depois do anterior quebra a sequência: a tela relata a cada 10 s, e escondida há mais
 * de 5 min o Chromium espaça para 1 por minuto. A cadência de 10 s é a segunda prova de que a página não está escondida.
 */
export const FOLGA_DO_RELATO_MS = 15_000

export type AcaoDoDegrau = 'invalidar' | 'recriar-janela' | 'ultimo-recurso'
const DEGRAUS: readonly AcaoDoDegrau[] = ['invalidar', 'recriar-janela', 'ultimo-recurso']

export type DepsDoVigia = {
  /** A janela existe, está visível e não minimizada, pelo main (`isVisible() && !isMinimized()`). */
  janelaVisivel(): boolean
  /** Degrau 1. */
  invalidar(): void
  /** Degrau 2. */
  recriarJanela(): void
  /** Degrau 3 (`criarUltimoRecurso`). */
  ultimoRecurso(): void
  /** O diário em disco: cada degrau e a volta dos quadros. */
  registrar(tipo: string, dados: Record<string, unknown>): void
  agora?: () => number
  limiarMs?: number
  folgaMs?: number
}

export function criarVigiaDeQuadros(deps: DepsDoVigia) {
  const agora = deps.agora ?? Date.now
  const limiar = deps.limiarMs ?? LIMIAR_DO_VIGIA_MS
  const folga = deps.folgaMs ?? FOLGA_DO_RELATO_MS
  /** Hora do relato anterior: a janela de cada relato vai dela até a dele. */
  let relatoAnterior: number | null = null
  /** Tempo somado das janelas sem quadro desde o último degrau (ou desde a última quebra da sequência). */
  let semQuadroMs = 0
  /** Estados que chegaram nessas janelas, para o diário. */
  let estadosSemQuadro = 0
  /** Degraus já dados neste congelamento: 0 com a tela pintando. */
  let degrau = 0

  function quebrar(): void {
    semQuadroMs = 0
    estadosSemQuadro = 0
  }

  function subir(): void {
    const acao = DEGRAUS[degrau]
    degrau += 1
    deps.registrar('vigia', { degrau, acao, semQuadroMs: Math.round(semQuadroMs), estados: estadosSemQuadro })
    quebrar()
    try {
      if (acao === 'invalidar') deps.invalidar()
      else if (acao === 'recriar-janela') deps.recriarJanela()
      else deps.ultimoRecurso()
    } catch (erro) {
      deps.registrar('vigia', { degrau, acao, erro: (erro as Error)?.message ?? String(erro) })
    }
  }

  return {
    /** Um relato da tela, já conferido por `relatoValido`, da janela atual. */
    aoRelato(relato: RelatoDaTela): void {
      const t = agora()
      const passo = relatoAnterior === null ? null : t - relatoAnterior
      relatoAnterior = t
      // Quadro saiu: a tela pinta. O relato antigo, sem `quadros`, só tem o tempo até o quadro.
      const pintou = relato.quadros !== undefined ? relato.quadros > 0 : relato.msAteOQuadro > 0
      if (pintou) {
        if (degrau > 0) deps.registrar('vigia', { acao: 'quadros-voltaram', depoisDoDegrau: degrau, quadros: relato.quadros ?? null })
        degrau = 0
        quebrar()
        return
      }
      // Página escondida, janela minimizada ou fora da tela, ou relato fora da cadência de 10 s: sem quadro é normal.
      // A sequência recomeça; o degrau já dado fica (só os quadros de volta o zeram).
      const visivel = relato.visibilidade === 'visible' && deps.janelaVisivel()
      if (!visivel || passo === null || passo > folga) {
        quebrar()
        return
      }
      // Nenhum estado chegou: nenhum quadro foi pedido, e o relato não diz nada. Não soma nem quebra.
      if (relato.estados === 0 || relato.quadros === undefined) return
      semQuadroMs += passo
      estadosSemQuadro += relato.estados
      if (semQuadroMs >= limiar && degrau < DEGRAUS.length) subir()
    },
    /** Degraus já dados no congelamento atual (0: a tela pinta). */
    degrau: (): number => degrau
  }
}

export type VigiaDeQuadros = ReturnType<typeof criarVigiaDeQuadros>

/**
 * O que o degrau 3 faz. Decisão aberta com o Marcus: `aviso` (padrão) mostra a notificação e só reinicia no clique,
 * pelo mesmo caminho do "Reiniciar o Houdini" da bandeja (com a pergunta dele); `automatico` reinicia sem perguntar
 * quando nenhum agente trabalha em terminal de dentro do app (esses morrem no reinício) e, havendo algum, avisa.
 */
export type ModoDoUltimoRecurso = 'aviso' | 'automatico'
export const MODO_PADRAO_DO_ULTIMO_RECURSO: ModoDoUltimoRecurso = 'aviso'
export const AVISO_DA_TELA_PARADA = { titulo: 'Houdini', corpo: 'A tela do Houdini parou de desenhar. Clique para reiniciar.' }

export type DepsDoUltimoRecurso = {
  modo(): ModoDoUltimoRecurso
  /** Agentes trabalhando em terminais de dentro do app (`bandeja.ts`). */
  trabalhandoDentroDoApp(): number
  /** Mostra a notificação; `aoClicar` roda no clique. Falso: a notificação não existe neste Windows. */
  avisar(aviso: { titulo: string; corpo: string }, aoClicar: () => void): boolean
  /** O `reiniciar` da bandeja. `jaConfirmado` pula a pergunta de `confirmarReinicio`. */
  reiniciar(jaConfirmado: boolean): Promise<boolean>
  registrar(tipo: string, dados: Record<string, unknown>): void
}

export function criarUltimoRecurso(deps: DepsDoUltimoRecurso): () => 'aviso' | 'reinicio' {
  const reiniciar = (jaConfirmado: boolean, origem: string): void => {
    deps.registrar('vigia', { acao: 'reiniciar', origem })
    void deps.reiniciar(jaConfirmado).then(
      (saiu) => {
        if (!saiu) deps.registrar('vigia', { acao: 'reinicio-desistido', origem })
      },
      (erro: Error) => deps.registrar('vigia', { acao: 'reinicio-falhou', origem, erro: erro?.message ?? String(erro) })
    )
  }
  return () => {
    const modo = deps.modo()
    const dentro = deps.trabalhandoDentroDoApp()
    if (modo === 'automatico' && dentro === 0) {
      reiniciar(true, 'automatico')
      return 'reinicio'
    }
    // O clique faz a mesma coisa que o "Reiniciar o Houdini" da bandeja, inclusive a pergunta com agente dentro do app.
    const mostrou = deps.avisar(AVISO_DA_TELA_PARADA, () => reiniciar(false, 'clique-no-aviso'))
    deps.registrar('vigia', { acao: 'aviso', modo, trabalhandoDentroDoApp: dentro, mostrou })
    return 'aviso'
  }
}
