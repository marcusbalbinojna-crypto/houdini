// Serviço de uso (frente 6): dono do estado de cada arquivo lido, das ligações e das cotas. A leitura pesada vai à
// thread (Decisão 52); aqui ficam a duplicata (Decisão 53), as somas por sessão → worker → task (Decisões 51 e 54),
// as cotas por conta (Decisões 55 a 58), o ritmo (Decisão 59) e o `uso.json`. Sem rede e sem credencial (M14), com
// uma exceção autorizada pelo Marcus na D-003: a semana do Fable, lida de /api/oauth/usage pelo `oauth.ts` com o token
// do Claude Code, que nunca sai daquele módulo.
// Segunda exceção ao M14 (task codex-e-antigravity-modelos-uso-e-reset, D-002 "veja como o Orca faz"): a cota do
// Antigravity vem de rodar o próprio CLI, como o Orca: `agy --version` e `agy -p /usage --output-format json
// --print-timeout 20s`, a cada 15 min, pelo `agy.ts`. A rede e o login são do agy; o app não lê nem envia credencial.
// Limitada a esses dois comandos fixos: nenhum outro processo, nenhum prompt (a versão que trata /usage como prompt
// é bloqueada).
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { lerEventos, listarConversas, listarTasks, pastaTask } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { faltasNaStatusline, faltasNoContextoDaStatusline, textoDoAviso } from '@shared/formatos'
import type { Projeto } from '@shared/protocolo'
import {
  type ConsumoDaTask,
  type ConsumoDoWorker,
  type EstadoDoAgy,
  type Foco,
  type LeituraDeCota,
  type LeituraDoFable,
  type PorModelo,
  type RespostaLida,
  type Tokens,
  type ResultadoDoRecarregar,
  type TotaisDoCodex,
  type UsoNoRetrato,
  contaDoClaude,
  contaDoCodex,
  diferencaPositiva,
  ehZero,
  juntarModelos,
  lerStatusline as lerJanelasDaStatusline,
  maior,
  paraTela,
  somar,
  somarNoModelo,
  taskEmFoco,
  totalDosModelos,
  zero
} from '@shared/uso'
import type { RegistroDeSessao } from '../terminais/catalogo'
import type { Desempenho } from '../desempenho'
import { type Citacao, type MetaDoRollout, arquivosDaSessao, pastasDoProjeto, rolloutsDoDia, rolloutsMaisRecentes, transcricoesDasPastas } from './arquivos'
import { anotarFormato, aoMudarFormato, formatosNaoReconhecidos, versaoDosFormatos } from './formatos'
import { LINHA_MAXIMA, type LeituraFeita } from './leitor'
import type { ComandoCurto } from '../comandoCurto'
import { type LeitorDoAgy, criarLeitorDoAgy } from './agy'
import { type Buscar, type LeitorDoFable, criarLeitorDoFable } from './oauth'
import { type Ligacao, type ProjetoDoTracker, type TaskDoTracker, type TranscricaoConhecida, fimDaTask, montarLigacoes } from './ligacoes'
import type { PedidoDaThread, ResultadoDaThread } from './varredura'
import { emCurso as marcarEmCurso } from '../paradas/marcador'

export const VERSAO_DO_USO = 1
/** Ritmo da Decisão 59, em ms: [janela visível, segundo plano]. */
export const RITMO_DO_USO = [5_000, 30_000] as const
const DEPOIS_DO_STOP_MS = 1_000
const RELER_REGISTRO_MS = 10_000
const GRAVAR_A_CADA_MS = 10_000
const RECENTES_POR_ARQUIVO = 64
const ARQUIVOS_POR_LOTE = 24
/** Bytes por arquivo em cada ida à thread: um arquivo grande vem em várias voltas da mesma passada (M16, AT-U22). */
const BYTES_POR_LEITURA = 4 * 1024 * 1024
const QUEDAS_PARA_PARAR = 3
/** Sessão cuja transcrição mudou há menos que isto tem a pasta de subagentes revista a cada passo. */
const SUBAGENTES_ATIVOS_MS = 10 * 60_000
/** Começo de arquivo sem o primeiro pedido: só é guardado como "não cita nada" depois deste tempo. */
const CITACAO_DEFINITIVA_MS = 5 * 60_000
const UM_DIA_MS = 24 * 60 * 60_000
/** Primeira leitura da cota do Codex: quantos arquivos recentes olhar. */
const ROLLOUTS_SEM_LEITURA = 10

export type EstadoDoArquivo = {
  tipo: 'claude' | 'codex'
  deslocamento: number
  tamanho: number
  mtimeMs: number
  existe: boolean
  /** Já foi lido pelo menos uma vez (do começo até onde havia linha inteira). */
  lido: boolean
  /** Sessão dona (a principal, para os subagentes). */
  sessao: string
  subagente: boolean
  porModelo: PorModelo
  /** Hashes das respostas contadas por este arquivo (Decisão 53). */
  chaves: string[]
  recentes: [string, Tokens][]
  /** Só de orquestrador: cada resposta, para dividir pela task em foco (Decisão 54). [ts, modelo, tokens, hash]. */
  respostas?: [number, string, Tokens, string][]
  baseCodex?: TotaisDoCodex | null
  modeloCodex?: string | null
  /** Linhas com uso maiores que `LINHA_MAXIMA`, atravessadas sem leitura: a task fica parcial (R5). */
  longas?: number
}

type Gravado = {
  versao: number
  arquivos: Record<string, EstadoDoArquivo>
  citacoes: Record<string, Citacao>
  metas: Record<string, MetaDoRollout>
  ligacoes: Ligacao[]
  cotas: LeituraDeCota[]
  /** Semana do Fable (D-003). Opcional: `uso.json` gravado antes dela continua valendo. Nunca guarda o token. */
  fable?: LeituraDoFable | null
  /** Leitor do agy (a leitura boa fica em `cotas`). Opcional: `uso.json` gravado antes dele continua valendo. */
  agy?: EstadoDoAgy | null
}

export type DadosDaStatusline = { session_id?: unknown; version?: unknown; model?: unknown; rate_limits?: unknown; context_window?: unknown }

export type DepsDoUso = {
  /** `<userData>/uso.json`. */
  arquivo: string
  projetos(): Projeto[]
  catalogo(): RegistroDeSessao[]
  /** A thread de leitura (ou, nos testes, o mesmo trabalho chamado direto). */
  ler(pedidos: PedidoDaThread[]): Promise<ResultadoDaThread[]>
  casa?: string
  casaDoCodex?: string
  /** Sem node no PATH: as sessões do app não têm statusline e a cota do Claude diz por quê. */
  semNode?: boolean
  agora?: () => number
  log?: (mensagem: string) => void
  /** Leitura do registro de um projeto (trocável nos testes). */
  lerRegistro?: (projeto: Projeto) => ProjetoDoTracker
  /**
   * Semana do Fable pelo endpoint OAuth (D-003). Sem isto, nada de rede (os testes do serviço). `pasta`: a pasta de
   * configuração do Claude Code; padrão `CLAUDE_CONFIG_DIR` ou `~/.claude`.
   */
  fable?: { buscar: Buscar; pasta?: string }
  /** Cota do agy pelo próprio CLI (`agy.ts`). Sem isto, nenhum processo é rodado (os testes do serviço). */
  agy?: { comando: ComandoCurto; localizar: () => string | null }
  /** Contadores de desempenho: o tempo das ligações no main, sem a espera da thread. */
  desempenho?: Pick<Desempenho, 'somar'>
}

type Bruto = Record<string, unknown>

const vazio = (): Gravado => ({ versao: VERSAO_DO_USO, arquivos: {}, citacoes: {}, metas: {}, ligacoes: [], cotas: [] })

function carregar(arquivo: string, log: (m: string) => void): Gravado {
  if (!existsSync(arquivo)) return vazio()
  try {
    const g = JSON.parse(readFileSync(arquivo, 'utf8')) as Gravado
    if (!g || g.versao !== VERSAO_DO_USO || typeof g.arquivos !== 'object') {
      log('uso: uso.json de outra versão; tudo será relido')
      return vazio()
    }
    return { ...vazio(), ...g }
  } catch (erro) {
    // Corrompido: guarda de lado e relê tudo (mais lento, mesmo resultado).
    try {
      renameSync(arquivo, `${arquivo}.bak`)
    } catch {
      // sem renomear, o próximo gravar sobrescreve
    }
    log(`uso: uso.json ilegível (${(erro as Error).message}); virou uso.json.bak e tudo será relido`)
    return vazio()
  }
}

/** Leitura padrão do registro: tasks, eventos (sem o limite de 200 do retrato) e conversas (Decisão 51). */
export function criarLeitorDeRegistro() {
  const cache = new Map<string, { tamanho: number; eventos: Bruto[] }>()
  return (projeto: Projeto): ProjetoDoTracker => {
    const tasks: TaskDoTracker[] = []
    try {
      for (const t of listarTasks(projeto.caminho) as Bruto[]) {
        if (t.erro || typeof t.id !== 'string') continue
        const pasta = pastaTask(projeto.caminho, t.id)
        let tamanho = -1
        try {
          tamanho = statSync(join(pasta, 'eventos.jsonl')).size
        } catch {
          tamanho = 0
        }
        let lidos = cache.get(pasta)
        if (!lidos || lidos.tamanho !== tamanho) {
          lidos = { tamanho, eventos: tamanho ? (lerEventos(pasta, 100_000) as Bruto[]) : [] }
          cache.set(pasta, lidos)
        }
        tasks.push({
          id: t.id,
          conversa: typeof t.conversa === 'string' && t.conversa ? t.conversa : null,
          criadaEm: Date.parse(String(t.criadaEm ?? '')) || 0,
          fimEm: fimDaTask(String(t.estado ?? ''), lidos.eventos),
          eventos: lidos.eventos
        })
      }
    } catch {
      // registro ilegível: o projeto fica sem tasks nesta passada
    }
    let conversas: ProjetoDoTracker['conversas'] = []
    try {
      conversas = (listarConversas(projeto.caminho) as Bruto[]).map((c) => ({
        id: String(c.id),
        claudeSessionId: typeof c.claudeSessionId === 'string' && c.claudeSessionId ? c.claudeSessionId : null,
        sessionId: typeof c.sessionId === 'string' && c.sessionId ? c.sessionId : null
      }))
    } catch {
      conversas = []
    }
    return { id: projeto.id, caminho: projeto.caminho, tasks, conversas }
  }
}

const novoEstado = (tipo: 'claude' | 'codex', sessao: string, subagente: boolean, comRespostas: boolean): EstadoDoArquivo => ({
  tipo,
  deslocamento: 0,
  tamanho: 0,
  mtimeMs: 0,
  existe: true,
  lido: false,
  sessao,
  subagente,
  porModelo: {},
  chaves: [],
  recentes: [],
  ...(comRespostas ? { respostas: [] } : {}),
  ...(tipo === 'codex' ? { baseCodex: null, modeloCodex: null } : {})
})

const diaLocal = (ms: number): Date => {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/**
 * Os campos do catálogo que `montarLigacoes` lê (ligacoes.ts): o tracker só refaz as ligações quando um deles muda.
 */
export function assinaturaDoCatalogo(catalogo: RegistroDeSessao[]): string {
  return JSON.stringify(
    catalogo.map((r) => [r.id, r.agente, r.papel, r.projetoId, r.pasta, r.claudeSessionId, r.sessoesAnteriores, r.transcricao ?? null, r.task ?? null, r.conversa ?? null, r.criadaEm])
  )
}

export function criarServicoDeUso(deps: DepsDoUso) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const casa = deps.casa ?? homedir()
  const casaDoCodex = deps.casaDoCodex ?? process.env.CODEX_HOME ?? join(casa, '.codex')
  const contaCodex = contaDoCodex(deps.casaDoCodex ?? process.env.CODEX_HOME, casa)
  const lerRegistro = deps.lerRegistro ?? criarLeitorDeRegistro()

  const g = marcarEmCurso('uso: carregar uso.json', () => carregar(deps.arquivo, log))
  /** Hashes contados por algum arquivo: a mesma resposta em outro arquivo não conta de novo (AT-U02). */
  const contadas = new Set<string>()
  for (const a of Object.values(g.arquivos)) for (const h of a.chaves) contadas.add(h)
  const cotas = new Map(g.cotas.map((c) => [c.conta, c]))
  let fable: LeituraDoFable | null = g.fable ?? null
  let agy: EstadoDoAgy | null = g.agy ?? null

  let registro: ProjetoDoTracker[] = []
  let proximo = 0
  let proximoRegistro = 0
  let catalogoSujo = true
  /** O catálogo das ligações de agora, pelos campos que `montarLigacoes` usa. */
  let catalogoDasLigacoes: string | null = null
  let emCurso: Promise<void> | null = null
  let mudou = true
  let sujoParaGravar = false
  let gravadoEm = 0
  let quedas = 0
  let parado = false
  let primeiraPassada = true
  let cache: UsoNoRetrato | null = null
  /** Arquivos que a cota do Codex acompanha (hoje e ontem), fora das ligações. */
  let daCotaDoCodex = new Set<string>()
  /** Sessão → subagentes achados; a última vez que a transcrição principal mudou. */
  const subagentesDe = new Map<string, string[]>()
  const mudouEm = new Map<string, number>()
  /** Maior tempo de uma aplicação na linha principal (AT-U22). */
  let tempoNaLinhaPrincipal = 0
  /** Versão dos formatos não reconhecidos que está no retrato (U4): mudou, o retrato é refeito. */
  let versaoDosFormatosNoRetrato = versaoDosFormatos()
  aoMudarFormato((aviso) => log(`uso: formato não reconhecido: ${textoDoAviso(aviso)} (${aviso.origem ?? 'origem desconhecida'})`))

  function marcarMudanca(): void {
    mudou = true
    sujoParaGravar = true
    cache = null
  }

  // ---- registro e ligações ----

  function precisaDoOrca(p: ProjetoDoTracker): boolean {
    return p.conversas.some((c) => !c.claudeSessionId) || p.tasks.some((t) => t.eventos.some((e) => e.tipo === 'worker-iniciado' && !/^T-[0-9a-f]{8}$/.test(String(e.workerApp ?? ''))))
  }

  async function atualizarLigacoes(tempo: number, catalogo: RegistroDeSessao[]): Promise<void> {
    // Só o tempo na linha principal conta para os contadores: a espera da thread não segura o main.
    let inicio = performance.now()
    let noMain = 0
    const projetos = deps.projetos()
    registro = projetos.map((p) => lerRegistro(p))
    catalogoDasLigacoes = assinaturaDoCatalogo(catalogo)
    // Começo das transcrições das pastas do projeto (só onde há conversa ou worker do Orca para ligar).
    const transcricoes = new Map<string, TranscricaoConhecida[]>()
    const pedirCitacao: string[] = []
    for (const p of registro) {
      const lista = transcricoesDasPastas(pastasDoProjeto(p.caminho, casa))
      const comOrca = precisaDoOrca(p)
      transcricoes.set(
        p.id,
        lista.map((t) => {
          const c = g.citacoes[t.caminho] ?? null
          if (comOrca && !c) pedirCitacao.push(t.caminho)
          return { ...t, citacao: c }
        })
      )
    }
    // Arquivos de sessão do Codex dos dias em que os workers Codex do app abriram.
    const pedirMeta: string[] = []
    const rollouts: { caminho: string; meta: MetaDoRollout | null }[] = []
    const dias = new Set<number>()
    for (const r of catalogo) {
      if (r.agente !== 'codex' || r.papel !== 'worker') continue
      const criado = Date.parse(r.criadaEm) || 0
      for (const d of [-UM_DIA_MS, 0, UM_DIA_MS]) dias.add(diaLocal(criado + d).getTime())
    }
    for (const dia of dias) {
      for (const caminho of rolloutsDoDia(casaDoCodex, new Date(dia))) {
        const meta = g.metas[caminho] ?? null
        if (!meta) pedirMeta.push(caminho)
        rollouts.push({ caminho, meta })
      }
    }
    if (pedirCitacao.length || pedirMeta.length) {
      noMain += performance.now() - inicio
      const resultados = await lerNaThread([...pedirCitacao.map((caminho) => ({ tipo: 'citacao' as const, caminho })), ...pedirMeta.map((caminho) => ({ tipo: 'meta' as const, caminho }))])
      for (const r of resultados ?? []) {
        // Recém-aberto, ainda sem o primeiro pedido: tenta de novo na próxima vez.
        const definitivo = (c: { achou?: boolean; pedido?: string } | null) => Boolean(c && (c.achou || c.pedido)) || tempo - mtimeDe(r.caminho) > CITACAO_DEFINITIVA_MS
        if (r.tipo === 'citacao' && r.citacao && definitivo(r.citacao)) g.citacoes[r.caminho] = r.citacao
        if (r.tipo === 'meta' && r.meta && definitivo(r.meta)) g.metas[r.caminho] = r.meta
        sujoParaGravar = true
      }
      inicio = performance.now()
      for (const lista of transcricoes.values()) for (const t of lista) t.citacao ??= g.citacoes[t.caminho] ?? null
      for (const r of rollouts) r.meta ??= g.metas[r.caminho] ?? null
    }
    const novas = montarLigacoes({ projetos: registro, catalogo, transcricoes, rollouts, casa })
    const ligacoes = juntarComGravadas(novas, g.ligacoes)
    if (JSON.stringify(ligacoes) !== JSON.stringify(g.ligacoes)) {
      g.ligacoes = ligacoes
      marcarMudanca()
    }
    // O registro foi relido (tasks, eventos em foco): o retrato é refeito; o motor só manda se os números mudaram.
    cache = null
    mudou = true
    catalogoSujo = false
    deps.desempenho?.somar('atualizarLigacoes', noMain + performance.now() - inicio)
  }

  /** Ligações de antes continuam enquanto a task (ou a conversa) existir: o catálogo esquece, o tracker não (Decisão 51). */
  function juntarComGravadas(novas: Ligacao[], antigas: Ligacao[]): Ligacao[] {
    const sessoes = new Set(novas.map((l) => l.sessao))
    const chaveDoWorker = (l: Ligacao) => `${l.projetoId}/${l.worker}`
    const antigasPorWorker = new Set(antigas.filter((l) => l.worker && !l.sessao.startsWith('registro:')).map(chaveDoWorker))
    const existe = (l: Ligacao) => {
      const p = registro.find((x) => x.id === l.projetoId)
      if (!p) return false
      return l.task ? p.tasks.some((t) => t.id === l.task) : p.conversas.some((c) => c.id === l.conversa)
    }
    const fica = novas.filter((l) => !(l.sessao.startsWith('registro:') && antigasPorWorker.has(chaveDoWorker(l))))
    const cobertas = new Set(fica.filter((l) => !l.sessao.startsWith('registro:') && l.worker).map(chaveDoWorker))
    for (const a of antigas) {
      if (sessoes.has(a.sessao) || !existe(a)) continue
      if (a.sessao.startsWith('registro:') && cobertas.has(chaveDoWorker(a))) continue
      fica.push(a)
    }
    return fica
  }

  /** Arquivo que não é mais de nenhuma ligação nem da cota do Codex sai do estado (e as chaves dele também). */
  function podar(): void {
    const ligadas = new Set(g.ligacoes.map((l) => l.sessao))
    const principais = new Set(g.ligacoes.map((l) => l.arquivo).filter((a): a is string => Boolean(a)))
    for (const [caminho, a] of Object.entries(g.arquivos)) {
      const fica = principais.has(caminho) || (a.subagente && ligadas.has(a.sessao)) || daCotaDoCodex.has(caminho)
      if (fica) continue
      for (const h of a.chaves) contadas.delete(h)
      delete g.arquivos[caminho]
      sujoParaGravar = true
      cache = null
    }
  }

  function mtimeDe(caminho: string): number {
    try {
      return statSync(caminho).mtimeMs
    } catch {
      return 0
    }
  }

  // ---- leitura ----

  async function lerNaThread(pedidos: PedidoDaThread[]): Promise<ResultadoDaThread[] | null> {
    try {
      const r = await deps.ler(pedidos)
      quedas = 0
      if (parado) {
        parado = false
        marcarMudanca()
      }
      return r
    } catch (erro) {
      quedas += 1
      log(`uso: thread caiu (${(erro as Error).message})`)
      if (quedas >= QUEDAS_PARA_PARAR && !parado) {
        parado = true
        marcarMudanca()
      }
      return null
    }
  }

  type Alvo = { caminho: string; tipo: 'claude' | 'codex'; sessao: string; subagente: boolean; orquestrador: boolean; aberta: boolean }

  /** Arquivos a acompanhar: as transcrições ligadas, os subagentes delas e os arquivos da cota do Codex. */
  function alvos(tempo: number, marcadas: Set<string>): Alvo[] {
    const lista: Alvo[] = []
    const vistos = new Set<string>()
    const abertas = new Set(registro.flatMap((p) => p.tasks.filter((t) => t.fimEm === null).map((t) => `${p.id}/${t.id}`)))
    const conversasAbertas = new Set(registro.flatMap((p) => p.tasks.filter((t) => t.fimEm === null && t.conversa).map((t) => `${p.id}/${t.conversa}`)))
    for (const l of g.ligacoes) {
      if (!l.arquivo || vistos.has(l.arquivo)) continue
      vistos.add(l.arquivo)
      const orquestrador = l.papel === 'orquestrador'
      const aberta = l.task ? abertas.has(`${l.projetoId}/${l.task}`) : conversasAbertas.has(`${l.projetoId}/${l.conversa}`)
      lista.push({ caminho: l.arquivo, tipo: l.agente, sessao: l.sessao, subagente: false, orquestrador, aberta })
      if (l.agente !== 'claude') continue
      const ultima = mudouEm.get(l.sessao) ?? 0
      if (!subagentesDe.has(l.sessao) || marcadas.has(l.sessao) || tempo - ultima < SUBAGENTES_ATIVOS_MS) subagentesDe.set(l.sessao, arquivosDaSessao(l.arquivo, l.sessao))
      for (const s of subagentesDe.get(l.sessao) ?? []) {
        if (vistos.has(s)) continue
        vistos.add(s)
        lista.push({ caminho: s, tipo: 'claude', sessao: l.sessao, subagente: true, orquestrador, aberta })
      }
    }
    // Cota do Codex (Decisão 56): os arquivos de hoje e de ontem; sem leitura ainda, os 10 mais recentes de todos
    // (o mais recente pode não ter nenhum token_count). Vale o token_count com cota de maior horário.
    const daCota = new Set([...rolloutsDoDia(casaDoCodex, diaLocal(tempo)), ...rolloutsDoDia(casaDoCodex, diaLocal(tempo - UM_DIA_MS))])
    if (![...cotas.values()].some((c) => c.provedor === 'codex')) for (const r of rolloutsMaisRecentes(casaDoCodex, ROLLOUTS_SEM_LEITURA)) daCota.add(r)
    daCotaDoCodex = daCota
    for (const caminho of daCota) {
      if (vistos.has(caminho)) continue
      vistos.add(caminho)
      lista.push({ caminho, tipo: 'codex', sessao: '', subagente: false, orquestrador: false, aberta: true })
    }
    // Primeira leitura: tasks abertas antes das concluídas (Decisão 52, riscos).
    return lista.sort((a, b) => Number(b.aberta) - Number(a.aberta))
  }

  function precisaLer(a: Alvo): boolean {
    const e = g.arquivos[a.caminho]
    let info: { size: number; mtimeMs: number }
    try {
      info = statSync(a.caminho)
    } catch {
      if (e && e.existe) {
        e.existe = false
        marcarMudanca()
      } else if (!e) {
        g.arquivos[a.caminho] = { ...novoEstado(a.tipo, a.sessao, a.subagente, a.orquestrador), existe: false, lido: true }
        marcarMudanca()
      }
      return false
    }
    if (!e) return true
    if (a.orquestrador && !e.respostas) {
      // Passou a ser de orquestrador: precisa das respostas uma a uma, relê do zero.
      zerarArquivo(a.caminho, e)
      e.respostas = []
      return true
    }
    if (!e.lido || !e.existe) return true
    if (info.mtimeMs !== e.mtimeMs) mudouEm.set(a.sessao, agora())
    return info.size !== e.deslocamento
  }

  function zerarArquivo(caminho: string, e: EstadoDoArquivo): void {
    for (const h of e.chaves) contadas.delete(h)
    Object.assign(e, { deslocamento: 0, porModelo: {}, chaves: [], recentes: [], lido: false, longas: 0 }, e.respostas ? { respostas: [] } : {}, e.tipo === 'codex' ? { baseCodex: null, modeloCodex: null } : {})
    log(`uso: ${caminho} encolheu ou mudou de dono; relido do começo`)
  }

  /** Decisão 53: dentro do arquivo fica o maior valor de cada campo; em outro arquivo, a resposta não conta de novo. */
  function aplicarResposta(e: EstadoDoArquivo, r: RespostaLida): void {
    // Caminho rápido: resposta nunca vista não pode estar nas recentes (recentes ⊂ chaves ⊂ contadas).
    const recente = contadas.has(r.hash) ? e.recentes.find(([h]) => h === r.hash) : undefined
    if (recente) {
      const extra = diferencaPositiva(r.tokens, recente[1])
      recente[1] = maior(recente[1], r.tokens)
      if (ehZero(extra)) return
      somarNoModelo(e.porModelo, r.modelo, extra)
      const resposta = e.respostas?.findLast((x) => x[3] === r.hash)
      if (resposta) resposta[2] = somar(resposta[2], extra)
      return
    }
    if (contadas.has(r.hash)) return
    contadas.add(r.hash)
    e.chaves.push(r.hash)
    e.recentes.push([r.hash, r.tokens])
    if (e.recentes.length > RECENTES_POR_ARQUIVO) e.recentes.shift()
    somarNoModelo(e.porModelo, r.modelo, r.tokens)
    e.respostas?.push([r.ts, r.modelo, r.tokens, r.hash])
  }

  function aplicarLeitura(a: Alvo, r: LeituraFeita): number {
    let e = g.arquivos[a.caminho]
    if (!e) {
      e = novoEstado(a.tipo, a.sessao, a.subagente, a.orquestrador)
      g.arquivos[a.caminho] = e
    }
    if (!r.existe) {
      e.existe = false
      return 0
    }
    if (r.trocado) zerarArquivo(a.caminho, e)
    for (const resposta of r.respostas) aplicarResposta(e, resposta)
    Object.assign(e, { deslocamento: r.deslocamento, tamanho: r.tamanho, mtimeMs: r.mtimeMs, existe: true, lido: true, sessao: a.sessao || e.sessao })
    if (e.tipo === 'codex') Object.assign(e, { baseCodex: r.baseCodex, modeloCodex: r.modeloCodex })
    if (r.cota) {
      const conta = { ...r.cota, conta: contaCodex }
      const anterior = cotas.get(conta.conta)
      if (!anterior || conta.lidaEm > anterior.lidaEm) cotas.set(conta.conta, conta)
    }
    if (r.ruins) log(`uso: ${a.caminho}: ${r.ruins} linha(s) que não são JSON ignorada(s)`)
    for (const f of r.formatos ?? []) anotarFormato(f.formato, f.campos, a.caminho, f.vezes, agora())
    if (r.longas) {
      e.longas = (e.longas ?? 0) + r.longas
      log(`uso: ${a.caminho}: ${r.longas} linha(s) com uso maiores que ${LINHA_MAXIMA / 1024 / 1024} MiB não lida(s); o total fica parcial`)
      marcarMudanca()
    }
    return r.bytes
  }

  async function executar(tempo: number, marcadas: Set<string>): Promise<void> {
    // S4 do mapa dos travamentos: o motor avisa a cada mudança das sessões do app (estado, mensagem, subagente); as
    // ligações só mudam quando muda um campo do catálogo que elas usam (sessão nova, /clear, transcrição).
    const catalogo = catalogoSujo || tempo >= proximoRegistro ? deps.catalogo() : null
    const catalogoNovo = catalogoSujo && catalogo !== null && assinaturaDoCatalogo(catalogo) !== catalogoDasLigacoes
    catalogoSujo = false
    if (catalogo && (catalogoNovo || tempo >= proximoRegistro)) {
      await atualizarLigacoes(tempo, catalogo)
      proximoRegistro = tempo + RELER_REGISTRO_MS
    }
    const acompanhados = alvos(tempo, marcadas)
    // Só depois de saber os arquivos da cota do Codex desta passada: senão, ao reabrir, eles seriam podados e relidos.
    podar()
    let pendentes = acompanhados.filter(precisaLer)
    const total = pendentes.length
    const desde = new Map(pendentes.map((a) => [a.caminho, g.arquivos[a.caminho]?.deslocamento ?? 0]))
    const lidosPorArquivo = new Map<string, number>()
    let bytes = 0
    while (pendentes.length) {
      const lote = pendentes.slice(0, ARQUIVOS_POR_LOTE)
      const resultados = await lerNaThread(
        lote.map((a) => {
          const e = g.arquivos[a.caminho]
          return { tipo: a.tipo, caminho: a.caminho, deslocamento: e?.deslocamento ?? 0, baseCodex: e?.baseCodex ?? null, modeloCodex: e?.modeloCodex ?? null, conta: contaCodex, limite: BYTES_POR_LEITURA }
        })
      )
      if (!resultados) return
      const inicio = performance.now()
      const faltam: Alvo[] = []
      resultados.forEach((r, j) => {
        if (r.tipo !== 'claude' && r.tipo !== 'codex') return
        const a = lote[j]
        const lidos = aplicarLeitura(a, r)
        bytes += lidos
        lidosPorArquivo.set(a.caminho, (lidosPorArquivo.get(a.caminho) ?? 0) + lidos)
        // Parou no limite com mais arquivo pela frente: volta à fila nesta mesma passada.
        if (r.existe && lidos > 0 && r.tamanho > r.deslocamento) faltam.push(a)
      })
      tempoNaLinhaPrincipal = Math.max(tempoNaLinhaPrincipal, performance.now() - inicio)
      pendentes = [...pendentes.slice(lote.length), ...faltam]
      marcarMudanca()
    }
    for (const [caminho, lidos] of lidosPorArquivo) {
      const de = desde.get(caminho) ?? 0
      if (primeiraPassada || (de === 0 && lidos > 0)) log(`uso: ${caminho} de ${de} +${lidos} bytes`)
    }
    if (bytes) log(`uso: ${total} arquivo(s) lido(s), ${Math.round(bytes / 1024)} KiB novos`)
    primeiraPassada = false
    if (sujoParaGravar && agora() - gravadoEm >= GRAVAR_A_CADA_MS) gravar()
  }

  // ---- retrato ----

  function calcular(): UsoNoRetrato {
    // App reaberto, antes da primeira passada: o registro já é lido aqui, para o retrato do uso.json sair certo (SC6).
    if (!registro.length) registro = deps.projetos().map((p) => lerRegistro(p))
    const porSessao = new Map<string, EstadoDoArquivo[]>()
    for (const e of Object.values(g.arquivos)) {
      if (!e.subagente) continue
      const lista = porSessao.get(e.sessao) ?? []
      lista.push(e)
      porSessao.set(e.sessao, lista)
    }
    type Acumulado = {
      porModelo: PorModelo
      orquestrador: PorModelo | null
      orquestradorOrigem: 'app' | 'orca' | null
      workers: Tokens
      subagentes: Tokens
      porWorker: Map<string, { porModelo: PorModelo; subagentes: Tokens; origem: 'app' | 'orca'; agente: 'claude' | 'codex'; semTranscricao: boolean; parcial: boolean }>
      parcial: boolean
      lendo: boolean
    }
    const tasks = new Map<string, Acumulado>()
    const semTask = new Map<string, PorModelo>()
    const acumulado = (chave: string): Acumulado => {
      let a = tasks.get(chave)
      if (!a) {
        a = { porModelo: {}, orquestrador: null, orquestradorOrigem: null, workers: zero(), subagentes: zero(), porWorker: new Map(), parcial: false, lendo: false }
        tasks.set(chave, a)
      }
      return a
    }
    const pendente = (e: EstadoDoArquivo | undefined) => Boolean(e && e.existe && !e.lido)
    /** Arquivo com linha de uso que não deu para ler inteira: o total é menor que o real, e diz isso (R5). */
    const perdeu = (e: EstadoDoArquivo | undefined) => Boolean(e && e.existe && e.longas)
    const semArquivo = (l: Ligacao): boolean => {
      const p = l.arquivo ? g.arquivos[l.arquivo] : undefined
      return !l.arquivo || (p !== undefined && p.lido && !p.existe)
    }
    // O Claude Code só cria a transcrição na primeira mensagem: uma sessão aberta e largada (um /clear seguido de
    // outro, um --resume sem mensagem) não tem arquivo e não consumiu nada. Falta de verdade é o worker, ou o
    // orquestrador da conversa, sem NENHUMA sessão achada (passo de verificação do build, desvio registrado), ou um
    // arquivo dele com linha de uso que não deu para ler (R5).
    const grupoDe = (l: Ligacao): string => (l.papel === 'worker' ? `w:${l.projetoId}/${l.task}/${l.worker ?? l.sessao}` : `o:${l.projetoId}/${l.conversa}`)
    const gruposAchados = new Set(g.ligacoes.filter((l) => !semArquivo(l)).map(grupoDe))

    for (const l of g.ligacoes) {
      const principal = l.arquivo ? g.arquivos[l.arquivo] : undefined
      const semTranscricao = semArquivo(l)
      const subs = porSessao.get(l.sessao) ?? []
      const falta = (semTranscricao && !gruposAchados.has(grupoDe(l))) || perdeu(principal) || subs.some(perdeu)
      const lendo = pendente(principal) || (!principal && Boolean(l.arquivo)) || subs.some(pendente)
      const doPrincipal = principal?.existe ? principal.porModelo : {}
      const dosSubs = subs.reduce<PorModelo>((acc, e) => juntarModelos(acc, e.porModelo), {})
      const projeto = registro.find((p) => p.id === l.projetoId)

      if (l.papel === 'worker') {
        if (!l.task) continue
        const a = acumulado(`${l.projetoId}/${l.task}`)
        const chave = l.worker ?? `orca:${l.sessao}`
        const w = a.porWorker.get(chave) ?? { porModelo: {}, subagentes: zero(), origem: l.origem, agente: l.agente, semTranscricao: true, parcial: false }
        w.porModelo = juntarModelos(juntarModelos(w.porModelo, doPrincipal), dosSubs)
        w.subagentes = somar(w.subagentes, totalDosModelos(dosSubs))
        // Um worker com várias sessões (/clear) só fica "sem transcrição" se nenhuma foi achada.
        if (!semTranscricao) w.semTranscricao = false
        if (falta) w.parcial = true
        a.porWorker.set(chave, w)
        a.porModelo = juntarModelos(juntarModelos(a.porModelo, doPrincipal), dosSubs)
        a.workers = somar(a.workers, totalDosModelos(doPrincipal))
        a.subagentes = somar(a.subagentes, totalDosModelos(dosSubs))
        if (falta) a.parcial = true
        if (lendo) a.lendo = true
        continue
      }

      // Orquestrador: a conversa pode cuidar de várias tasks (Decisão 54).
      const daConversa = projeto?.tasks.filter((t) => t.conversa === l.conversa) ?? []
      const destino = (task: string | null) => (task ? acumulado(`${l.projetoId}/${task}`) : null)
      const somarNoDestino = (task: string | null, modelo: string, t: Tokens, subagente: boolean) => {
        const a = destino(task)
        if (!a) {
          const chave = `${l.projetoId}/${l.conversa}`
          const s = semTask.get(chave) ?? {}
          somarNoModelo(s, modelo, t)
          semTask.set(chave, s)
          return
        }
        somarNoModelo(a.porModelo, modelo, t)
        if (subagente) a.subagentes = somar(a.subagentes, t)
        else {
          a.orquestrador ??= {}
          somarNoModelo(a.orquestrador, modelo, t)
        }
      }
      for (const t of daConversa) {
        const a = acumulado(`${l.projetoId}/${t.id}`)
        if (!semTranscricao) {
          a.orquestrador ??= {}
          a.orquestradorOrigem = l.origem
        }
        if (falta) a.parcial = true
        if (lendo) a.lendo = true
      }
      const arquivos: [EstadoDoArquivo, boolean][] = [...(principal?.existe ? [[principal, false] as [EstadoDoArquivo, boolean]] : []), ...subs.map((e): [EstadoDoArquivo, boolean] => [e, true])]
      if (daConversa.length <= 1) {
        const task = daConversa[0]?.id ?? null
        for (const [e, sub] of arquivos) for (const [modelo, t] of Object.entries(e.porModelo)) somarNoDestino(task, modelo, t, sub)
        continue
      }
      const focos: Foco[] = daConversa
        .flatMap((t) => t.eventos.filter((e) => e.ator === 'orquestrador').map((e) => ({ em: Date.parse(String(e.em)) || 0, task: t.id })))
        .sort((x, y) => x.em - y.em)
      for (const [e, sub] of arquivos) {
        if (!e.respostas) {
          // Sem as respostas uma a uma (não deve acontecer: o arquivo é relido): fica tudo sem task, e a task é parcial.
          for (const [modelo, t] of Object.entries(e.porModelo)) somarNoDestino(null, modelo, t, sub)
          for (const t of daConversa) acumulado(`${l.projetoId}/${t.id}`).parcial = true
          continue
        }
        for (const [ts, modelo, t] of e.respostas) somarNoDestino(taskEmFoco(focos, ts), modelo, t, sub)
      }
    }

    // Task com worker do Orca registrado e sem transcrição achada, ou com conversa sem orquestrador ligado: parcial.
    for (const p of registro) {
      for (const t of p.tasks) {
        const a = tasks.get(`${p.id}/${t.id}`)
        const doOrca = t.eventos.filter((e) => e.tipo === 'worker-iniciado' && !/^T-[0-9a-f]{8}$/.test(String(e.workerApp ?? ''))).length
        if (!a && !doOrca) continue
        const acc = a ?? acumulado(`${p.id}/${t.id}`)
        const achados = [...acc.porWorker.values()].filter((w) => w.origem === 'orca').length
        if (doOrca > achados) acc.parcial = true
        if (t.conversa && acc.orquestrador === null) acc.parcial = true
      }
    }

    const resultado: Record<string, ConsumoDaTask> = {}
    for (const [chave, a] of tasks) {
      const [projetoId] = chave.split('/')
      const task = registro.find((p) => p.id === projetoId)?.tasks.find((t) => `${projetoId}/${t.id}` === chave)
      const sem = task?.conversa ? semTask.get(`${projetoId}/${task.conversa}`) : undefined
      const porWorker: Record<string, ConsumoDoWorker> = {}
      for (const [w, d] of a.porWorker) {
        porWorker[w] = {
          ...paraTela(d.porModelo, d.parcial),
          subagentes: d.subagentes,
          origem: d.origem,
          agente: d.agente,
          semTranscricao: d.semTranscricao,
          rotulo: w.startsWith('orca:') ? `worker do Orca ${w.slice(5, 13)}` : w
        }
      }
      resultado[chave] = {
        total: paraTela(a.porModelo, a.parcial),
        orquestrador: a.orquestrador ? paraTela(a.orquestrador) : null,
        orquestradorOrigem: a.orquestradorOrigem,
        workers: a.workers,
        subagentes: a.subagentes,
        semTask: sem && !ehZero(totalDosModelos(sem)) ? paraTela(sem) : null,
        porWorker,
        lendo: a.lendo
      }
    }
    versaoDosFormatosNoRetrato = versaoDosFormatos()
    return {
      cotas: [...cotas.values()].sort((x, y) => x.conta.localeCompare(y.conta)),
      fable,
      agy,
      semNode: Boolean(deps.semNode),
      tasks: resultado,
      parado,
      formatos: formatosNaoReconhecidos()
    }
  }

  // ---- gravação ----

  function gravar(): void {
    marcarEmCurso('uso: gravar uso.json', gravarUso)
  }

  function gravarUso(): void {
    try {
      mkdirSync(dirname(deps.arquivo), { recursive: true })
      const temporario = `${deps.arquivo}.${process.pid}.tmp`
      g.cotas = [...cotas.values()]
      g.fable = fable
      g.agy = agy
      writeFileSync(temporario, JSON.stringify(g), 'utf8')
      renameSync(temporario, deps.arquivo)
      sujoParaGravar = false
      gravadoEm = agora()
    } catch (erro) {
      log(`uso: não gravou uso.json (${(erro as Error).message})`)
    }
  }

  const marcadas = new Set<string>()

  const pastaDoClaude = deps.fable?.pasta ?? process.env.CLAUDE_CONFIG_DIR ?? ''
  const leitorDoFable: LeitorDoFable | null = deps.fable
    ? criarLeitorDoFable({
        pasta: pastaDoClaude || join(casa, '.claude'),
        conta: contaDoClaude(pastaDoClaude, casa),
        buscar: deps.fable.buscar,
        agora,
        anterior: fable,
        aoLer: (leitura) => {
          fable = leitura
          marcarMudanca()
        },
        log
      })
    : null

  const leitorDoAgy: LeitorDoAgy | null = deps.agy
    ? criarLeitorDoAgy({
        comando: deps.agy.comando,
        localizar: deps.agy.localizar,
        agora,
        anterior: agy,
        aoLer: (estado, cota) => {
          agy = estado
          if (cota) cotas.set(cota.conta, cota)
          marcarMudanca()
        },
        log
      })
    : null

  return {
    /** Chamado a cada tick do motor; só trabalha no ritmo (5 s visível, 30 s em segundo plano) ou depois de um Stop. */
    passo(janelaVisivel: boolean): void {
      leitorDoFable?.passo()
      leitorDoAgy?.passo()
      const tempo = agora()
      if (emCurso || tempo < proximo) return
      proximo = tempo + RITMO_DO_USO[janelaVisivel ? 0 : 1]
      const estas = new Set(marcadas)
      marcadas.clear()
      emCurso = executar(tempo, estas)
        .catch((erro) => log(`uso: ${(erro as Error).stack ?? erro}`))
        .finally(() => {
          emCurso = null
        })
    },
    /** Stop/SubagentStop de uma sessão do app: a próxima passada vem em até 1 s (S3). */
    marcar(claudeSessionId: string | null): void {
      if (claudeSessionId) marcadas.add(claudeSessionId)
      proximo = Math.min(proximo, agora() + DEPOIS_DO_STOP_MS)
    },
    /**
     * Botão de recarregar a cota: a próxima passada local vem no tick seguinte e relê o registro (statusline, rollouts
     * do Codex e transcrições), e o leitor do Fable consulta na hora, dentro dos limites dele.
     */
    recarregar(): Promise<ResultadoDoRecarregar> {
      proximo = 0
      proximoRegistro = 0
      // O agy consulta junto (no máximo uma vez por minuto); o resultado do botão continua sendo o do Fable.
      const doAgy = leitorDoAgy?.recarregar() ?? Promise.resolve()
      const doFable = leitorDoFable ? leitorDoFable.recarregar() : Promise.resolve<ResultadoDoRecarregar>({ fable: 'desligado' })
      return Promise.all([doFable, doAgy]).then(([r]) => r)
    },
    /**
     * As sessões do app mudaram: a próxima passada confere o catálogo e, se mudou algum campo que as ligações usam
     * (sessão nova, /clear, transcrição), refaz as ligações.
     */
    catalogoMudou(): void {
      catalogoSujo = true
    },
    /** Statusline de uma sessão do app (Decisão 55). `conta`: o CLAUDE_CONFIG_DIR da sessão ('' = o padrão). */
    lerStatusline(conta: string, dados: DadosDaStatusline, terminal: string | null): void {
      const chave = contaDoClaude(conta, casa)
      const anterior = cotas.get(chave) ?? null
      // Sem `rate_limits` é normal (começo da sessão, conta de API); com ele, as janelas precisam ser reconhecidas.
      if (dados?.rate_limits != null) anotarFormato('statusline', faltasNaStatusline(dados.rate_limits), terminal, 1, agora())
      // O contexto usado (Fluxo e painel) é das sessões; aqui só a conferência: o bloco vem em toda statusline.
      if (dados) anotarFormato('statusline-contexto', faltasNoContextoDaStatusline(dados.context_window), terminal, 1, agora())
      const nova = lerJanelasDaStatusline(anterior, chave, dados?.rate_limits, agora(), terminal)
      if (!nova || nova === anterior) return
      cotas.set(chave, nova)
      marcarMudanca()
    },
    retrato(): UsoNoRetrato {
      if (versaoDosFormatos() !== versaoDosFormatosNoRetrato) cache = null
      cache ??= calcular()
      return cache
    },
    /** Houve mudança desde a última pergunta (o motor refaz o retrato). */
    mudou(): boolean {
      const m = mudou || versaoDosFormatos() !== versaoDosFormatosNoRetrato
      mudou = false
      return m
    },
    gravar,
    /** Espera a passada em curso (testes e saída do app). */
    async esperar(): Promise<void> {
      await Promise.all([emCurso, leitorDoFable?.esperar(), leitorDoAgy?.esperar()])
    },
    tempoNaLinhaPrincipal: () => tempoNaLinhaPrincipal,
    fechar(): void {
      gravar()
    }
  }
}

export type ServicoDeUso = ReturnType<typeof criarServicoDeUso>
