// As Tarefas programadas em disco (T5): `tarefas.json` na pasta de dados do app, ao lado do `sessoes.json`, uma lista
// por usuário do Windows. Cada programada leva os seus disparos, os 50 mais recentes. Gravação atômica (tmp + rename),
// como o catálogo. Um arquivo que não dá para ler é guardado à parte e o app abre com a lista vazia, avisando.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { ehGasto } from '@shared/gasto'
import { type DadosDaProgramada, type Disparo, ESTADOS_DO_DISPARO, LIMITE_DE_DISPAROS, type OrigemDaProgramada, type Programada } from '@shared/tarefas'

export class RecusaDaTarefa extends Error {}

export type Estragado = { copia: string; em: string }

export type DepsDoArmazem = {
  arquivo: string
  agora?: () => number
  /** Toda mudança gravada (ou só na memória, quando o disco recusou): a tela relê. */
  aoMudar?: () => void
  log?: (mensagem: string) => void
}

const novoIdDaProgramada = (): string => `P-${randomBytes(3).toString('hex')}`
export const novoIdDoDisparo = (): string => `E-${randomBytes(4).toString('hex')}`

const ehTexto = (v: unknown): v is string => typeof v === 'string'
const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' ? v : null)

function lerDisparo(valor: unknown): Disparo | null {
  const d = (valor ?? {}) as Record<string, unknown>
  if (!ehTexto(d.id) || !ehTexto(d.previstoPara) || !(ESTADOS_DO_DISPARO as readonly string[]).includes(d.estado as string)) return null
  return {
    id: d.id,
    previstoPara: d.previstoPara,
    inicio: textoOuNulo(d.inicio),
    fim: textoOuNulo(d.fim),
    estado: d.estado as Disparo['estado'],
    atrasoMin: typeof d.atrasoMin === 'number' && d.atrasoMin >= 0 ? Math.floor(d.atrasoMin) : 0,
    motivo: textoOuNulo(d.motivo),
    resumo: textoOuNulo(d.resumo),
    sessao: textoOuNulo(d.sessao)
  }
}

/** Uma programada lida do disco; nula quando falta o que identifica e o que roda. */
function lerProgramada(valor: unknown): Programada | null {
  const p = (valor ?? {}) as Record<string, unknown>
  if (!ehTexto(p.id) || !/^P-[0-9a-f]{6}$/.test(p.id) || !ehTexto(p.nome) || !ehTexto(p.pedido) || !ehTexto(p.projetoId) || !ehTexto(p.horario) || !ehTexto(p.criadaEm)) return null
  const origem = ehTexto(p.origem) && (p.origem === 'marcus' || p.origem.startsWith('conversa:')) ? (p.origem as OrigemDaProgramada) : 'marcus'
  return {
    id: p.id,
    nome: p.nome,
    pedido: p.pedido,
    projetoId: p.projetoId,
    horario: p.horario,
    gasto: ehGasto(p.gasto) ? p.gasto : 'padrao',
    ativa: p.ativa === true,
    computerUse: p.computerUse === true,
    apps: Array.isArray(p.apps) ? p.apps.filter((a): a is { executavel: string; nome: string } => Boolean(a) && ehTexto(a.executavel) && ehTexto(a.nome)).map((a) => ({ executavel: a.executavel, nome: a.nome })) : [],
    atalhosDeSistema: p.atalhosDeSistema === true,
    tempoMaximoMin: typeof p.tempoMaximoMin === 'number' && p.tempoMaximoMin >= 5 && p.tempoMaximoMin <= 120 ? Math.floor(p.tempoMaximoMin) : 30,
    criadaEm: p.criadaEm,
    origem,
    conferidoAte: ehTexto(p.conferidoAte) ? p.conferidoAte : p.criadaEm,
    disparos: Array.isArray(p.disparos) ? p.disparos.map(lerDisparo).filter((d): d is Disparo => d !== null).slice(0, LIMITE_DE_DISPAROS) : []
  }
}

const carimbo = (t: number): string => new Date(t).toISOString().replace(/[:.]/g, '-')

export function criarArmazem(deps: DepsDoArmazem) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const { arquivo } = deps
  let programadas: Programada[] = []
  let estragado: Estragado | null = null

  try {
    if (existsSync(arquivo)) {
      const lido = JSON.parse(readFileSync(arquivo, 'utf8')) as { v?: unknown; programadas?: unknown }
      if (lido?.v !== 1 || !Array.isArray(lido.programadas)) throw new Error('formato desconhecido')
      programadas = lido.programadas.map(lerProgramada).filter((p): p is Programada => p !== null)
      const fora = lido.programadas.length - programadas.length
      if (fora) log(`tarefas: ${fora} programada(s) ilegível(is) no tarefas.json ficaram de fora`)
    }
  } catch (erro) {
    // O arquivo estragado sai do caminho (a próxima abertura não repete o aviso) e fica guardado para o Marcus ver.
    const copia = `${arquivo}.estragado-${carimbo(agora())}`
    try {
      renameSync(arquivo, copia)
    } catch {
      // sem conseguir mover, a lista segue vazia; a próxima gravação substitui o arquivo
    }
    estragado = { copia, em: new Date(agora()).toISOString() }
    programadas = []
    log(`tarefas: o tarefas.json não pôde ser lido (${(erro as Error).message}); guardado em ${copia}, a lista começa vazia`)
  }

  /** Falso quando o disco recusou: a mudança vale na memória até a próxima gravação. */
  function gravar(): boolean {
    let ok = true
    try {
      mkdirSync(dirname(arquivo), { recursive: true })
      const temporario = `${arquivo}.${process.pid}.tmp`
      writeFileSync(temporario, `${JSON.stringify({ v: 1, programadas }, null, 2)}\n`, 'utf8')
      renameSync(temporario, arquivo)
    } catch (erro) {
      ok = false
      log(`tarefas: não gravei o tarefas.json (${(erro as Error).message})`)
    }
    deps.aoMudar?.()
    return ok
  }

  function exigir(id: string): Programada {
    const p = programadas.find((x) => x.id === id)
    if (!p) throw new RecusaDaTarefa('esta Tarefa não existe mais')
    return p
  }

  function trocar(id: string, mudar: (p: Programada) => Programada): Programada {
    const antes = exigir(id)
    const depois = mudar(antes)
    programadas = programadas.map((p) => (p.id === id ? depois : p))
    gravar()
    return depois
  }

  const agoraIso = (): string => new Date(agora()).toISOString()

  return {
    lista: (): Programada[] => programadas,
    obter: (id: string): Programada | null => programadas.find((p) => p.id === id) ?? null,
    /** O tarefas.json não pôde ser lido nesta abertura; nulo depois de o Marcus ver o aviso. */
    estragado: (): Estragado | null => estragado,
    verEstragado(): void {
      estragado = null
      deps.aoMudar?.()
    },
    /** Tarefa nova: começa com `conferidoAte = criadaEm`, nada retroativo (Decisão 138). */
    criar(dados: DadosDaProgramada, origem: OrigemDaProgramada = 'marcus'): Programada {
      const quando = agoraIso()
      let id = novoIdDaProgramada()
      while (programadas.some((p) => p.id === id)) id = novoIdDaProgramada()
      const nova: Programada = { id, ...dados, criadaEm: quando, origem, conferidoAte: quando, disparos: [] }
      programadas = [...programadas, nova]
      gravar()
      return nova
    },
    /** Editar troca o que roda; horário novo ou Tarefa que volta a ativa recomeçam a conta de agora. */
    editar(id: string, dados: DadosDaProgramada): Programada {
      return trocar(id, (p) => {
        const recomeca = p.horario !== dados.horario || (!p.ativa && dados.ativa)
        return { ...p, ...dados, conferidoAte: recomeca ? agoraIso() : p.conferidoAte }
      })
    },
    /** Pausar e retomar. Retomar regrava `conferidoAte = agora`: os horários da pausa não voltam (Decisão 138). */
    pausar(id: string, ativa: boolean): Programada {
      return trocar(id, (p) => (p.ativa === ativa ? p : { ...p, ativa, conferidoAte: ativa ? agoraIso() : p.conferidoAte }))
    },
    apagar(id: string): void {
      exigir(id)
      programadas = programadas.filter((p) => p.id !== id)
      gravar()
    },
    conferido(id: string, conferidoAte: string): void {
      const p = programadas.find((x) => x.id === id)
      if (!p || p.conferidoAte === conferidoAte) return
      trocar(id, (x) => ({ ...x, conferidoAte }))
    },
    /** Um disparo novo vai para o topo; passou de 50, saem os mais antigos (T5). */
    acrescentarDisparo(id: string, disparo: Disparo): void {
      trocar(id, (p) => ({ ...p, disparos: [disparo, ...p.disparos].slice(0, LIMITE_DE_DISPAROS) }))
    },
    /** Muda um disparo; nulo quando a Tarefa ou o disparo sumiram (apagados no meio da execução). */
    mudarDisparo(id: string, disparo: string, mudanca: Partial<Omit<Disparo, 'id'>>): Disparo | null {
      const p = programadas.find((x) => x.id === id)
      const atual = p?.disparos.find((d) => d.id === disparo)
      if (!p || !atual) return null
      const novo = { ...atual, ...mudanca }
      trocar(id, (x) => ({ ...x, disparos: x.disparos.map((d) => (d.id === disparo ? novo : d)) }))
      return novo
    }
  }
}

export type Armazem = ReturnType<typeof criarArmazem>
