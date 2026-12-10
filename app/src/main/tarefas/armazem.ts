// As Tarefas programadas em disco (T5): `tarefas.json` na pasta de dados do app, ao lado do `sessoes.json`, uma lista
// por usuário do Windows. Cada programada leva os seus disparos, os 50 mais recentes. Gravação atômica (tmp + rename),
// como o catálogo. Um arquivo que não dá para ler é guardado à parte e o app abre com a lista vazia, avisando.
//
// Proteção (U4, Decisões 147 e 151): o `tarefas.json` fica numa pasta que o agente alcança e diz o que cada Tarefa
// roda (o pedido, os apps). Com o app aberto, o vigia desfaz na hora a escrita de fora, regravando da memória. Com o
// app fechado, vale o selo cifrado: na abertura, a Tarefa cujo hash não bate com o do selo (ou que não está nele) fica
// pausada com `aReconfirmar` até o Marcus reconfirmar, e o `conferidoAte` é o do selo. O selo é regravado depois de
// cada gravação do arquivo. Aqui o arquivo vai sempre antes do selo: uma queda no meio deixa a Tarefa diferente do
// selo, e ela abre pausada (o lado fechado), seja a mudança um aperto ou um afrouxamento.
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { ehGasto } from '@shared/gasto'
import {
  type AReconfirmar,
  type DadosDaProgramada,
  type Disparo,
  ESTADOS_DO_DISPARO,
  LIMITE_DE_DISPAROS,
  MOTIVO_MUDOU_FORA,
  MOTIVO_SEM_SELO,
  type OrigemDaProgramada,
  type Programada
} from '@shared/tarefas'
import { type Vigiar, vigiarPelaPasta } from '../computer/estadoEmDisco'
import { type TarefaNoSelo, hashDaProgramada } from '../computer/selo'

export class RecusaDaTarefa extends Error {}

export type Estragado = { copia: string; em: string }

/** O selo das Tarefas (Decisão 151), visto pelo armazém. A central do computer use o monta (`seloDasTarefas`). */
export type SeloDasTarefas = {
  /**
   * As Tarefas seladas que o selo tinha ao abrir o app. `undefined`: selo legível gravado antes da U4, sem o campo
   * (adota as do arquivo uma vez). Nulo: sem selo legível (todas a reconfirmar).
   */
  tarefas(): Record<string, TarefaNoSelo> | null | undefined
  /** Regrava o campo `tarefas` do selo. Falso quando não gravou (a central já registra). */
  gravar(tarefas: Record<string, TarefaNoSelo>): Promise<boolean>
}

export type DepsDoArmazem = {
  arquivo: string
  agora?: () => number
  /** Toda mudança gravada (ou só na memória, quando o disco recusou): a tela relê. */
  aoMudar?: () => void
  log?: (mensagem: string) => void
  /** U4: o selo. Ausente: sem conferência na abertura (como na U3). */
  selo?: SeloDasTarefas
  /** U4: avisos da proteção (Tarefa pausada por mudar fora, mudança desfeita). `programada` vazio: a tela Tarefas. */
  notificar?(titulo: string, corpo: string, programada: string): void
}

export const AVISO_TAREFAS_DESFEITO = 'Uma mudança nas Tarefas feita fora do Houdini foi desfeita'
export const AVISO_MUDOU_FORA = (nome: string): string => `Tarefa ${nome} mudou fora do Houdini e está pausada`
export const AVISO_SEM_SELO = (nome: string): string => `Tarefa ${nome} está pausada: ${MOTIVO_SEM_SELO}; reconfirme na tela Tarefas`
export const RECUSA_A_RECONFIRMAR = 'esta Tarefa mudou fora do Houdini: reconfirme antes de rodar'

/** Os campos que dizem o que a Tarefa roda, com os nomes do selo (Decisão 151). */
export const camposDoSelo = (p: Programada): Record<string, unknown> => ({
  nome: p.nome,
  pedido: p.pedido,
  projeto: p.projetoId,
  cron: p.horario,
  gasto: p.gasto,
  computerUse: p.computerUse,
  apps: p.apps,
  atalhosDeSistema: p.atalhosDeSistema,
  tempoMaximo: p.tempoMaximoMin,
  ativa: p.ativa
})

export const hashDaTarefa = (p: Programada): string => hashDaProgramada(camposDoSelo(p))

const sha256 = (dados: Buffer | string): string => createHash('sha256').update(dados).digest('hex')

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
  const aReconfirmar = lerAReconfirmar(p.aReconfirmar)
  return {
    id: p.id,
    nome: p.nome,
    pedido: p.pedido,
    projetoId: p.projetoId,
    horario: p.horario,
    gasto: ehGasto(p.gasto) ? p.gasto : 'padrao',
    // A2: a Tarefa a reconfirmar nunca é ativa, nem se o arquivo disser que é (escrito por fora).
    ativa: p.ativa === true && !aReconfirmar.aReconfirmar,
    computerUse: p.computerUse === true,
    apps: Array.isArray(p.apps) ? p.apps.filter((a): a is { executavel: string; nome: string } => Boolean(a) && ehTexto(a.executavel) && ehTexto(a.nome)).map((a) => ({ executavel: a.executavel, nome: a.nome })) : [],
    atalhosDeSistema: p.atalhosDeSistema === true,
    tempoMaximoMin: typeof p.tempoMaximoMin === 'number' && p.tempoMaximoMin >= 5 && p.tempoMaximoMin <= 120 ? Math.floor(p.tempoMaximoMin) : 30,
    criadaEm: p.criadaEm,
    origem,
    conferidoAte: ehTexto(p.conferidoAte) ? p.conferidoAte : p.criadaEm,
    disparos: Array.isArray(p.disparos) ? p.disparos.map(lerDisparo).filter((d): d is Disparo => d !== null).slice(0, LIMITE_DE_DISPAROS) : [],
    ...aReconfirmar
  }
}

function lerAReconfirmar(valor: unknown): { aReconfirmar?: AReconfirmar } {
  const r = (valor ?? null) as Record<string, unknown> | null
  return r && ehTexto(r.desde) && ehTexto(r.motivo) ? { aReconfirmar: { desde: r.desde, motivo: r.motivo } } : {}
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


  // Proteção (U4): o hash do último tarefas.json que o app gravou (o vigia compara), o último selo pedido e o vigia.
  let ultimoHash: string | null = null
  let seloPedido: string | null = null
  let selagemMarcada = false
  let pararDeVigiar: (() => void) | null = null
  const notificar = (titulo: string, corpo: string, programada: string): void => deps.notificar?.(titulo, corpo, programada)

  /** Falso quando o disco recusou: a mudança vale na memória até a próxima gravação. */
  function gravar(): boolean {
    let ok = true
    try {
      mkdirSync(dirname(arquivo), { recursive: true })
      const temporario = `${arquivo}.${process.pid}.tmp`
      const bytes = `${JSON.stringify({ v: 1, programadas }, null, 2)}\n`
      writeFileSync(temporario, bytes, 'utf8')
      renameSync(temporario, arquivo)
      ultimoHash = sha256(bytes)
    } catch (erro) {
      ok = false
      log(`tarefas: não gravei o tarefas.json (${(erro as Error).message})`)
    }
    marcarSelagem()
    deps.aoMudar?.()
    return ok
  }

  /** O campo `tarefas` do selo: o hash e o `conferidoAte` de cada Tarefa que não espera reconfirmação. */
  const tarefasDoSelo = (): Record<string, TarefaNoSelo> =>
    Object.fromEntries(programadas.filter((p) => !p.aReconfirmar).map((p) => [p.id, { hash: hashDaTarefa(p), conferidoAte: p.conferidoAte }]))

  /**
   * O selo vai depois do arquivo, uma vez por volta do laço: as várias gravações de uma conferência do relógio (uma por
   * Tarefa) viram uma regravação do selo. Igual ao último pedido, não regrava.
   */
  function marcarSelagem(): void {
    const selo = deps.selo
    if (!selo || selagemMarcada) return
    selagemMarcada = true
    queueMicrotask(() => {
      selagemMarcada = false
      const tarefas = tarefasDoSelo()
      const texto = JSON.stringify(tarefas)
      if (texto === seloPedido) return
      seloPedido = texto
      void selo.gravar(tarefas).then((ok) => {
        if (!ok && seloPedido === texto) seloPedido = null
      })
    })
  }

  /**
   * Abertura pelo selo (Decisão 151). Tarefa com hash diferente do selo, ou fora dele, fica pausada com `aReconfirmar`;
   * as que sumiram do arquivo somem; o `conferidoAte` que vale é o do selo. Selo legível sem o campo `tarefas` (antes
   * da U4) adota as do arquivo uma vez. Sem selo legível, todas ficam a reconfirmar.
   */
  function abrirPeloSelo(selo: SeloDasTarefas): void {
    const doSelo = selo.tarefas()
    // O arquivo sai como a memória (o vigia passa a comparar com ele); o selo, sem as que esperam reconfirmação.
    const gravarOuSelar = (): void => (existsSync(arquivo) || programadas.length ? void gravar() : marcarSelagem())
    if (doSelo === undefined) {
      if (programadas.length) log(`tarefas: o selo ainda não tinha as Tarefas; as ${programadas.length} do tarefas.json foram adotadas uma vez`)
      gravarOuSelar()
      return
    }
    const quando = new Date(agora()).toISOString()
    programadas = programadas.map((p) => {
      const selada = doSelo?.[p.id]
      if (!selada || selada.hash !== hashDaTarefa(p)) {
        if (p.aReconfirmar) return p
        const motivo = doSelo === null ? MOTIVO_SEM_SELO : MOTIVO_MUDOU_FORA
        log(`tarefas: ${p.id} (${p.nome}) ${selada ? 'mudou' : 'não estava no selo'}${doSelo === null ? ' (sem selo legível)' : ''}; fica pausada até o Marcus reconfirmar`)
        notificar('Houdini', doSelo === null ? AVISO_SEM_SELO(p.nome) : AVISO_MUDOU_FORA(p.nome), p.id)
        return { ...p, ativa: false, aReconfirmar: { desde: quando, motivo } }
      }
      if (selada.conferidoAte && selada.conferidoAte !== p.conferidoAte) {
        log(`tarefas: ${p.id} tinha no arquivo o conferidoAte ${p.conferidoAte}, diferente do selo; vale o do selo (${selada.conferidoAte})`)
        return { ...p, conferidoAte: selada.conferidoAte }
      }
      return p
    })
    const sumiram = Object.keys(doSelo ?? {}).filter((id) => !programadas.some((p) => p.id === id))
    if (sumiram.length) log(`tarefas: ${sumiram.length} Tarefa(s) do selo não estão mais no tarefas.json e saem`)
    gravarOuSelar()
  }

  if (deps.selo) {
    try {
      abrirPeloSelo(deps.selo)
    } catch (erro) {
      log(`tarefas: a conferência pelo selo falhou (${(erro as Error).message})`)
    }
  }

  /** O vigia (Decisão 147, barreira 4): conteúdo que não é o último gravado pelo app volta ao da memória. */
  function conferir(): void {
    let atual: Buffer | null = null
    try {
      atual = existsSync(arquivo) ? readFileSync(arquivo) : null
    } catch {
      atual = null
    }
    if (atual && ultimoHash && sha256(atual) === ultimoHash) return
    log('tarefas: o tarefas.json mudou fora do Houdini e foi regravado com o que o app tem na memória')
    gravar()
    notificar('Houdini', AVISO_TAREFAS_DESFEITO, '')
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

  /** Sem o campo `aReconfirmar` (a Tarefa volta a valer pelo que está na memória do app). */
  const semReconfirmar = (p: Programada): Programada => {
    const { aReconfirmar: _fora, ...resto } = p
    return resto
  }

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
    /**
     * Editar troca o que roda; horário novo ou Tarefa que volta a ativa recomeçam a conta de agora. Uma Tarefa a
     * reconfirmar salva pelo formulário deixa de esperar: o conteúdo agora é o que o Marcus salvou no app.
     */
    editar(id: string, dados: DadosDaProgramada): Programada {
      return trocar(id, (p) => {
        const recomeca = p.horario !== dados.horario || (!p.ativa && dados.ativa)
        return semReconfirmar({ ...p, ...dados, conferidoAte: recomeca ? agoraIso() : p.conferidoAte })
      })
    },
    /**
     * Pausar e retomar. Retomar regrava `conferidoAte = agora`: os horários da pausa não voltam (Decisão 138). A Tarefa
     * a reconfirmar não retoma por aqui: só pelo Reconfirmar, que mostra o que mudou.
     */
    pausar(id: string, ativa: boolean): Programada {
      if (ativa && exigir(id).aReconfirmar) throw new RecusaDaTarefa(RECUSA_A_RECONFIRMAR)
      return trocar(id, (p) => (p.ativa === ativa ? p : { ...p, ativa, conferidoAte: ativa ? agoraIso() : p.conferidoAte }))
    },
    /**
     * Reconfirmar (Decisão 151): a Tarefa que mudou fora do Houdini volta a ativa, com a conta recomeçando de agora, e
     * entra no selo com o conteúdo que o Marcus viu na tela.
     */
    reconfirmar(id: string): Programada {
      const p = exigir(id)
      if (!p.aReconfirmar) return p
      log(`tarefas: ${id} (${p.nome}) reconfirmada pelo Marcus`)
      return trocar(id, (x) => semReconfirmar({ ...x, ativa: true, conferidoAte: agoraIso() }))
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
    },
    /**
     * Liga o vigia do tarefas.json (Decisão 147, barreira 4). Antes, regrava o arquivo da memória se o app ainda não
     * gravou nesta execução, para ter com que comparar. Sem arquivo, qualquer um que apareça é de fora.
     */
    vigiar(vigiar: Vigiar = vigiarPelaPasta): void {
      if (pararDeVigiar) return
      if (ultimoHash === null && existsSync(arquivo)) gravar()
      try {
        pararDeVigiar = vigiar(dirname(arquivo), basename(arquivo), conferir)
      } catch (erro) {
        log(`tarefas: o vigia do tarefas.json não ligou (${(erro as Error).message})`)
      }
    },
    pararDeVigiar(): void {
      pararDeVigiar?.()
      pararDeVigiar = null
    },
    /** Só para os testes: confere agora, sem esperar o `fs.watch`. */
    conferirAgora: conferir
  }
}

export type Armazem = ReturnType<typeof criarArmazem>
