// As ações do computer use de cada sessão (Decisão 135): o servidor grava o JSONL e manda a linha pelo canal; o app
// guarda as últimas 200 por sessão na memória, lê o JSONL do fim quando o painel pede uma sessão sem linhas e apaga os
// arquivos com mais de 60 dias na abertura.
import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { LinhaDeAcao } from '@shared/computer'

export const LIMITE_NA_MEMORIA = 200
export const DIAS_DE_RETENCAO = 60
/** Bytes lidos do fim do JSONL: 200 linhas de ~300 bytes, com folga. */
const FIM_DO_ARQUIVO = 256 * 1024

const RESULTADOS = new Set(['ok', 'erro', 'recusado'])
const ehTerminal = (t: string): boolean => /^T-[0-9a-f]{8}$/.test(t)
const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' ? v.slice(0, 500) : null)

/** A linha que chegou (do canal ou do disco) no formato do app; nula se não serve. */
export function lerLinha(valor: unknown): LinhaDeAcao | null {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null
  const l = valor as Record<string, unknown>
  if (!Number.isInteger(l.n) || typeof l.ferramenta !== 'string' || !RESULTADOS.has(l.resultado as string)) return null
  return {
    n: l.n as number,
    ts: typeof l.ts === 'string' ? l.ts : '',
    sessao: typeof l.sessao === 'string' ? l.sessao : '',
    ferramenta: l.ferramenta.slice(0, 80),
    app: textoOuNulo(l.app),
    janela: textoOuNulo(l.janela),
    args: l.args && typeof l.args === 'object' && !Array.isArray(l.args) ? (l.args as Record<string, unknown>) : {},
    resultado: l.resultado as LinhaDeAcao['resultado'],
    trava: textoOuNulo(l.trava),
    delivery: textoOuNulo(l.delivery),
    ms: typeof l.ms === 'number' && Number.isFinite(l.ms) ? l.ms : 0,
    ...(typeof l.motivo === 'string' ? { motivo: l.motivo.slice(0, 500) } : {})
  }
}

/** As últimas linhas do JSONL, lidas do fim do arquivo (até `limite`). */
export function lerDoFim(arquivo: string, limite = LIMITE_NA_MEMORIA): LinhaDeAcao[] {
  if (!existsSync(arquivo)) return []
  let fd: number | undefined
  try {
    fd = openSync(arquivo, 'r')
    const tamanho = fstatSync(fd).size
    const quanto = Math.min(tamanho, FIM_DO_ARQUIVO)
    const buffer = Buffer.alloc(quanto)
    readSync(fd, buffer, 0, quanto, tamanho - quanto)
    const linhas = buffer.toString('utf8').split('\n')
    // A primeira pode ter vindo cortada no meio, se o arquivo é maior que o pedaço lido.
    if (quanto < tamanho) linhas.shift()
    const lidas: LinhaDeAcao[] = []
    for (const texto of linhas) {
      if (!texto.trim()) continue
      try {
        const l = lerLinha(JSON.parse(texto))
        if (l) lidas.push(l)
      } catch {
        // linha estragada: fica de fora
      }
    }
    return lidas.slice(-limite)
  } catch {
    return []
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

export type DepsDasAcoes = {
  /** `<userData>\computer\acoes`. */
  pasta: string
  agora?: () => number
  /** Uma linha nova de uma sessão (o evento `computer.acao` para a tela). */
  aoLinha?(terminal: string, linha: LinhaDeAcao): void
  log?(mensagem: string): void
}

export function criarAcoes(deps: DepsDasAcoes) {
  const agora = deps.agora ?? Date.now
  /** Por terminal, as linhas em ordem de `n` (a mais nova no fim). */
  const memoria = new Map<string, LinhaDeAcao[]>()
  const arquivoDe = (terminal: string): string => join(deps.pasta, `${terminal}.jsonl`)

  /** As linhas da sessão: da memória, ou do fim do JSONL na primeira vez (e daí em diante da memória). */
  function linhasDe(terminal: string): LinhaDeAcao[] {
    if (!ehTerminal(terminal)) return []
    let linhas = memoria.get(terminal)
    if (!linhas) {
      linhas = lerDoFim(arquivoDe(terminal))
      memoria.set(terminal, linhas)
    }
    return linhas
  }

  return {
    /** Linha vinda do canal (`HoudiniComputer`). Sem repetir `n`: o serviço pode entregar de novo o que guardou. */
    receber(terminal: string, valor: unknown): LinhaDeAcao | null {
      if (!ehTerminal(terminal)) return null
      const linha = lerLinha(valor)
      if (!linha) return null
      const linhas = linhasDe(terminal)
      if (linhas.some((l) => l.n === linha.n)) return null
      linhas.push(linha)
      linhas.sort((a, b) => a.n - b.n)
      if (linhas.length > LIMITE_NA_MEMORIA) linhas.splice(0, linhas.length - LIMITE_NA_MEMORIA)
      deps.aoLinha?.(terminal, linha)
      return linha
    },
    /** As ações da sessão, as mais novas em cima (a lista do painel, C9). */
    lista: (terminal: string): LinhaDeAcao[] => [...linhasDe(terminal)].reverse(),
    /** O que o retrato leva: a contagem (o maior `n`) e a última linha. Só da memória, para não ler disco a cada ciclo. */
    resumo(terminal: string): { contagem: number; ultima: LinhaDeAcao | null } {
      const linhas = memoria.get(terminal) ?? []
      const ultima = linhas.at(-1) ?? null
      return { contagem: ultima?.n ?? 0, ultima }
    },
    /** Lê o fim do JSONL das sessões ainda sem linhas na memória (o retrato da abertura do app). */
    carregar(terminais: string[]): void {
      for (const t of terminais) linhasDe(t)
    },
    /** Apaga os JSONL com mais de 60 dias, salvo os das sessões em `manter` (as citadas nos disparos das Tarefas). */
    limpar(manter: ReadonlySet<string> = new Set()): number {
      if (!existsSync(deps.pasta)) return 0
      const limite = agora() - DIAS_DE_RETENCAO * 24 * 60 * 60 * 1000
      let apagados = 0
      for (const nome of readdirSync(deps.pasta)) {
        const terminal = nome.replace(/\.jsonl$/, '')
        if (!nome.endsWith('.jsonl') || !ehTerminal(terminal) || manter.has(terminal)) continue
        try {
          if (statSync(join(deps.pasta, nome)).mtimeMs < limite) {
            rmSync(join(deps.pasta, nome), { force: true })
            memoria.delete(terminal)
            apagados += 1
          }
        } catch (erro) {
          deps.log?.(`computer use: não apaguei ${nome} (${(erro as Error).message})`)
        }
      }
      return apagados
    }
  }
}

export type Acoes = ReturnType<typeof criarAcoes>
