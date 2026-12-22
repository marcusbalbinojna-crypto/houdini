// Semana do Fable pelo endpoint OAuth (D-003): a única rede e a única credencial do tracker de uso, autorizadas pelo
// Marcus como exceção ao M14. Lê o `accessToken` do `.credentials.json` do Claude Code a cada consulta, sem renovar e
// sem escrever nesse arquivo; o token fica nesta função e nunca vai para log, estado, `uso.json`, retrato ou tela.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type LeituraDoFable, type MotivoDoFable, type ResultadoDoRecarregar, fableDoUso } from '@shared/uso'

export const URL_DO_USO = 'https://api.anthropic.com/api/oauth/usage'
/** Ritmo da consulta: longe do limite de consultas do endpoint (429). */
export const FABLE_A_CADA_MS = 15 * 60_000
/** Primeira consulta depois de o serviço subir. */
export const FABLE_PRIMEIRA_MS = 5_000
export const FABLE_TEMPO_LIMITE_MS = 10_000

export type Buscar = (url: string, init: { method: string; headers: Record<string, string>; signal?: AbortSignal }) => Promise<{
  status: number
  headers: { get(nome: string): string | null }
  json(): Promise<unknown>
}>

export type DepsDoFable = {
  /** Pasta de configuração do Claude Code (onde fica o `.credentials.json`). */
  pasta: string
  /** `claude:<pasta>` (Decisão 58). */
  conta: string
  buscar: Buscar
  agora: () => number
  /** Leitura gravada antes (uso.json): guarda o último valor e o limite de consultas entre aberturas do app. */
  anterior: LeituraDoFable | null
  aoLer: (leitura: LeituraDoFable) => void
  log?: (mensagem: string) => void
}

type Credencial = { token: string } | { motivo: Extract<MotivoDoFable, 'sem-login' | 'token-vencido'> }

/** `expiresAt` em ms ou em segundos. */
const emMs = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? (v < 1e12 ? v * 1000 : v) : null)

/** Token do `.credentials.json` (`claudeAiOauth.accessToken`, ou na raiz). Ausente, ilegível ou vencido: o motivo. */
export function lerCredencial(pasta: string, agora: number): Credencial {
  let bruto: unknown
  try {
    bruto = JSON.parse(readFileSync(join(pasta, '.credentials.json'), 'utf8'))
  } catch {
    return { motivo: 'sem-login' }
  }
  const raiz = bruto && typeof bruto === 'object' ? (bruto as Record<string, unknown>) : {}
  const oauth = raiz.claudeAiOauth && typeof raiz.claudeAiOauth === 'object' ? (raiz.claudeAiOauth as Record<string, unknown>) : raiz
  const token = oauth.accessToken
  if (typeof token !== 'string' || !token.trim()) return { motivo: 'sem-login' }
  const vence = emMs(oauth.expiresAt)
  if (vence !== null && vence <= agora) return { motivo: 'token-vencido' }
  return { token: token.trim() }
}

/** `Retry-After` em segundos ou data HTTP; nulo sem cabeçalho legível. */
export function esperaDoLimite(valor: string | null, agora: number): number | null {
  if (!valor || !valor.trim()) return null
  const s = Number(valor.trim())
  if (Number.isFinite(s)) return s >= 0 ? s * 1000 : null
  const data = Date.parse(valor)
  return Number.isFinite(data) ? Math.max(0, data - agora) : null
}

/**
 * Leitor da semana do Fable. Movido pelo `passo` do serviço: uma consulta por vez, a primeira alguns segundos depois
 * de subir (ou no fim do ciclo da última tentativa gravada), depois a cada 15 min. 429 espera o `Retry-After` (nunca menos que o ciclo); 401/403 marcam token vencido;
 * 5xx, rede e tempo esgotado falham calados até o próximo ciclo.
 */
export function criarLeitorDoFable(deps: DepsDoFable) {
  const log = deps.log ?? (() => undefined)
  let atual = deps.anterior && deps.anterior.conta === deps.conta ? deps.anterior : null
  // Reabrir o app não gera consulta extra (o endpoint limita as consultas da conta): espera o ciclo da última tentativa
  // e o limite de consultas. Sem login ou token vencido: 5 s, porque o login pode ter mudado com o app fechado.
  const credencialMudou = atual?.motivo === 'sem-login' || atual?.motivo === 'token-vencido'
  let proxima =
    atual && !credencialMudou
      ? Math.max(deps.agora() + FABLE_PRIMEIRA_MS, atual.tentadaEm + FABLE_A_CADA_MS, atual.proximaEm ?? 0)
      : deps.agora() + FABLE_PRIMEIRA_MS
  let emVoo: Promise<ResultadoDoRecarregar> | null = null

  /** O que a última leitura diz para a tela do botão de recarregar. */
  function resultado(): ResultadoDoRecarregar {
    if (!atual || atual.motivo === 'falha') return { fable: 'falha' }
    if (atual.motivo === 'limite') return { fable: 'limite', ...(atual.proximaEm ? { ate: atual.proximaEm } : {}) }
    return { fable: atual.motivo ?? 'consultado' }
  }

  /** Começa uma consulta agora; o ciclo seguinte conta a partir dela. */
  function iniciar(tempo: number): Promise<ResultadoDoRecarregar> {
    proxima = tempo + FABLE_A_CADA_MS
    const voo = consultar(tempo)
      .then(resultado)
      .catch((erro): ResultadoDoRecarregar => {
        log(`uso: leitor do Fable (${(erro as Error)?.name ?? 'erro'})`)
        return { fable: 'falha' }
      })
      .finally(() => {
        if (emVoo === voo) emVoo = null
      })
    emVoo = voo
    return voo
  }

  function registrar(motivo: MotivoDoFable | null, tentadaEm: number, extra: Partial<LeituraDoFable> = {}): void {
    atual = { conta: deps.conta, semana: atual?.semana ?? null, tentadaEm, motivo, proximaEm: null, ...extra }
    deps.aoLer(atual)
  }

  async function consultar(tempo: number): Promise<void> {
    const credencial = lerCredencial(deps.pasta, tempo)
    if ('motivo' in credencial) {
      registrar(credencial.motivo, tempo)
      return
    }
    let resposta: Awaited<ReturnType<Buscar>>
    try {
      resposta = await deps.buscar(URL_DO_USO, {
        method: 'GET',
        headers: { Authorization: `Bearer ${credencial.token}`, 'anthropic-beta': 'oauth-2025-04-20', Accept: 'application/json' },
        signal: AbortSignal.timeout(FABLE_TEMPO_LIMITE_MS)
      })
    } catch (erro) {
      // Só o nome do erro: a mensagem de rede nunca é logada, para nada da chamada vazar.
      log(`uso: consulta da cota do Fable falhou (${(erro as Error)?.name ?? 'erro'})`)
      registrar('falha', tempo)
      return
    }
    if (resposta.status === 429) {
      const espera = Math.max(esperaDoLimite(resposta.headers.get('retry-after'), tempo) ?? FABLE_A_CADA_MS, FABLE_A_CADA_MS)
      proxima = tempo + espera
      log(`uso: limite de consultas da cota do Fable; próxima em ${Math.round(espera / 60_000)} min`)
      registrar('limite', tempo, { proximaEm: proxima })
      return
    }
    if (resposta.status === 401 || resposta.status === 403) {
      registrar('token-vencido', tempo)
      return
    }
    if (resposta.status < 200 || resposta.status >= 300) {
      log(`uso: consulta da cota do Fable respondeu ${resposta.status}`)
      registrar('falha', tempo)
      return
    }
    let corpo: unknown
    try {
      corpo = await resposta.json()
    } catch {
      registrar('falha', tempo)
      return
    }
    registrar(null, tempo, { semana: fableDoUso(corpo, deps.agora()) })
  }

  return {
    /** Chamado a cada passo do serviço; só consulta quando chega a hora e nada está em voo. */
    passo(): void {
      const tempo = deps.agora()
      if (emVoo || tempo < proxima) return
      void iniciar(tempo)
    },
    /**
     * Botão de recarregar: consulta na hora, fora do ciclo, e o ciclo seguinte conta dela. Não fura os limites: com
     * uma consulta em voo devolve a mesma; durante a espera de um 429 não chama o endpoint. Sem login ou com token
     * vencido, o `.credentials.json` é relido (o login pode ter acabado de mudar) e o endpoint só é chamado com token válido.
     */
    recarregar(): Promise<ResultadoDoRecarregar> {
      if (emVoo) return emVoo
      const tempo = deps.agora()
      if (atual?.motivo === 'limite' && atual.proximaEm && atual.proximaEm > tempo) return Promise.resolve({ fable: 'limite', ate: atual.proximaEm })
      return iniciar(tempo)
    },
    /** Espera a consulta em voo (testes). */
    async esperar(): Promise<void> {
      await emVoo
    },
    leitura: (): LeituraDoFable | null => atual
  }
}

export type LeitorDoFable = ReturnType<typeof criarLeitorDoFable>
