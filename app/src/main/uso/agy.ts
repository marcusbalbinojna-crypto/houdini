// Cota do Antigravity (agy), como o Orca lê: roda o próprio CLI, que usa o login e a rede dele. O app não lê nem envia
// credencial nenhuma. Exceção ao M14 limitada a dois comandos fixos, documentada no `servico.ts`:
//   1. `agy --version` (5 s): abaixo de 1.1.11 o `/usage` não existe no `-p` e viraria um prompt (gasta cota);
//   2. `agy -p /usage --output-format json --print-timeout 20s` (30 s, saída até 512 KB).
// Uma consulta por vez, a primeira alguns segundos depois de o serviço subir e depois a cada 15 min. Se uma versão
// responder o /usage como prompt (`num_turns`, `conversation_id`), o app para de perguntar até o agy mudar de versão.
import { type EstadoDoAgy, type LeituraDeCota, type MotivoDoAgy, VERSAO_MINIMA_DO_AGY, cotaDoAgy, versaoAtende, versaoDoAgy } from '@shared/uso'
import type { ComandoCurto } from '../comandoCurto'

export const AGY_A_CADA_MS = 15 * 60_000
export const AGY_PRIMEIRA_MS = 10_000
/** O botão de recarregar não consulta de novo antes disto (o /usage vai a um servidor). */
export const AGY_RECARREGAR_MIN_MS = 60_000
export const AGY_VERSAO_TEMPO_MS = 5_000
export const AGY_USAGE_TEMPO_MS = 30_000
export const AGY_USAGE_LIMITE_BYTES = 512 * 1024
export const ARGUMENTOS_DO_USAGE = ['-p', '/usage', '--output-format', 'json', '--print-timeout', '20s'] as const
/** O mesmo que o Orca põe: a consulta não dispara a atualização automática do agy. */
const AMBIENTE_DO_AGY = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }

export type DepsDoLeitorDoAgy = {
  comando: ComandoCurto
  /** O executável do agy (PATH); nulo: não instalado. */
  localizar: () => string | null
  agora: () => number
  /** Estado gravado antes (uso.json): guarda o bloqueio por versão e o ritmo entre aberturas do app. */
  anterior: EstadoDoAgy | null
  /** Uma consulta terminou: o estado novo e, se deu certo, a leitura de cota. */
  aoLer: (estado: EstadoDoAgy, cota: LeituraDeCota | null) => void
  log?: (mensagem: string) => void
}

export function criarLeitorDoAgy(deps: DepsDoLeitorDoAgy) {
  const log = deps.log ?? (() => undefined)
  let estado: EstadoDoAgy | null = deps.anterior
  let proxima = Math.max(deps.agora() + AGY_PRIMEIRA_MS, estado ? estado.tentadaEm + AGY_A_CADA_MS : 0)
  // Sem agy ou versão velha da última vez: pode ter sido instalado ou atualizado com o app fechado.
  if (estado?.motivo === 'sem-agy' || estado?.motivo === 'agy-antigo') proxima = deps.agora() + AGY_PRIMEIRA_MS
  let emVoo: Promise<void> | null = null

  function terminar(motivo: MotivoDoAgy | null, versao: string | null, cota: LeituraDeCota | null, bloqueada: string | null): void {
    estado = { tentadaEm: deps.agora(), motivo, versao, bloqueadaNaVersao: bloqueada }
    deps.aoLer(estado, cota)
  }

  async function consultar(): Promise<void> {
    const agy = deps.localizar()
    if (!agy) return terminar('sem-agy', null, null, estado?.bloqueadaNaVersao ?? null)
    const v = await deps.comando(agy, ['--version'], { tempoMs: AGY_VERSAO_TEMPO_MS, limiteBytes: 16_384, env: AMBIENTE_DO_AGY })
    const versao = versaoDoAgy(`${v.saida}\n${v.erro}`)
    if (!versao || !versaoAtende(versao)) {
      log(`uso: agy ${versao ?? 'sem versão legível'}; a cota precisa do ${VERSAO_MINIMA_DO_AGY} ou mais novo`)
      return terminar(versao ? 'agy-antigo' : 'agy-falhou', versao, null, estado?.bloqueadaNaVersao ?? null)
    }
    // Esta versão já respondeu /usage como prompt: não pergunta de novo (cada pergunta gastaria cota).
    if (estado?.bloqueadaNaVersao === versao) return terminar('agy-virou-prompt', versao, null, versao)
    const r = await deps.comando(agy, [...ARGUMENTOS_DO_USAGE], { tempoMs: AGY_USAGE_TEMPO_MS, limiteBytes: AGY_USAGE_LIMITE_BYTES, env: AMBIENTE_DO_AGY })
    if (r.estourou) return terminar('agy-falhou', versao, null, null)
    const resposta = cotaDoAgy(r.saida, r.erro, deps.agora(), versao)
    if (resposta.tipo === 'cota') return terminar(null, versao, resposta.cota, null)
    log(`uso: agy /usage sem cota (${resposta.motivo}): ${resposta.detalhe}`)
    terminar(resposta.motivo, versao, null, resposta.motivo === 'agy-virou-prompt' ? versao : null)
  }

  function disparar(): Promise<void> {
    proxima = deps.agora() + AGY_A_CADA_MS
    emVoo = consultar()
      .catch((erro) => {
        log(`uso: agy: ${(erro as Error).message}`)
        terminar('agy-falhou', estado?.versao ?? null, null, estado?.bloqueadaNaVersao ?? null)
      })
      .finally(() => {
        emVoo = null
      })
    return emVoo
  }

  return {
    /** Chamado a cada passo do serviço; só consulta no ritmo, uma de cada vez. */
    passo(): void {
      if (!emVoo && deps.agora() >= proxima) void disparar()
    },
    /** Botão de recarregar: consulta já, se a última tentativa tem mais de 1 min. */
    recarregar(): Promise<void> {
      if (emVoo) return emVoo
      if (estado && deps.agora() - estado.tentadaEm < AGY_RECARREGAR_MIN_MS) return Promise.resolve()
      return disparar()
    },
    esperar: (): Promise<void> => emVoo ?? Promise.resolve(),
    estado: (): EstadoDoAgy | null => estado
  }
}

export type LeitorDoAgy = ReturnType<typeof criarLeitorDoAgy>
