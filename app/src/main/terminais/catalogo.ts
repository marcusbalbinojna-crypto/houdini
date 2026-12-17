// Sessões abertas pelo app, em disco (Decisão 17): o que foi aberto, onde, com que sessão do Claude Code, para
// listar e retomar depois que o processo terminou (o app saiu, travou ou o computador reiniciou).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { emCurso } from '../paradas/marcador'
import type { Gasto } from '@shared/gasto'
import type { Agente } from '@shared/modelos'
import type { EstadoSessao } from '@shared/protocolo'

export type PapelNoApp = 'conversa' | 'orquestrador' | 'worker' | 'tarefa'

export type WorktreeDoWorker = { caminho: string; branch: string; repo: string }

export type RegistroDeSessao = {
  id: string
  agente: Agente
  papel: PapelNoApp
  projetoId: string
  projeto: string
  /** Pasta onde o agente roda: a do projeto ou a worktree do worker. */
  pasta: string
  /** Sessão do Claude Code em curso. Muda com `/clear`; as anteriores ficam em `sessoesAnteriores`. */
  claudeSessionId: string | null
  sessoesAnteriores: string[]
  /**
   * Codex, agy e OpenCode: o id da sessão do próprio CLI (`codex resume <id>`, `agy --conversation <id>`,
   * `opencode --session <id>`; o do OpenCode é escolhido pelo app na abertura), os outros descobertos depois de
   * abrir (`sessaoExterna.ts`) e gravado na primeira retomada. Ausente ou nulo: ainda não descoberto.
   */
  sessaoDoAgente?: string | null
  transcricao: string | null
  titulo: string
  task: string | null
  conversa: string | null
  /** Worker: o terminal do orquestrador que o abriu. */
  orquestrador: string | null
  worktree: WorktreeDoWorker | null
  /**
   * O modelo com que o processo atual abriu (um id do catálogo do agente, `@shared/modelos`). Worker: o pedido na abertura, repassado como
   * `--model` ao retomar. Orquestrador: o do perfil do modo de gasto (Decisão 75), só para mostrar no node; a retomada
   * recalcula pelo modo atual da conversa. Ausente ou nulo: o padrão do Claude Code (sessões gravadas antes não têm).
   */
  modelo?: string | null
  /**
   * O effort com que o processo atual abriu (um nível de `@shared/modelos`). Worker: repassado como `--effort` ao
   * retomar, porque o `--effort` não persiste no `--resume` (A-M9). Orquestrador: como em `modelo`. Ausente ou nulo:
   * o padrão do Claude Code.
   */
  effort?: string | null
  /**
   * Orquestrador: o modo de gasto com que o processo atual abriu (Decisão 75). O modo atual da conversa é o do
   * `C-xxxxxx.json`; este só vale para a retomada quando o arquivo sumiu. Ausente ou nulo: abriu sem modo.
   */
  gasto?: Gasto | null
  /**
   * Computer use (DESIGN_COMPUTER_USE_NO_APP, C1): o processo atual abriu com o `--mcp-config` do houdini-computer
   * (`emVigor`). Na sessão `conversa` (sem `C-xxxxxx.json`), também é a chave: o que vale na próxima retomada. No
   * orquestrador, a chave é o `computerUse` do `C-xxxxxx.json`, e este só vale para a retomada quando o arquivo sumiu.
   * Ausente: sem computer use (sessões de antes desta entrega, workers na U1, agentes que não são o Claude Code).
   */
  computerUse?: boolean
  /**
   * Atalhos de sistema (R4) pedidos na abertura, como o `atalhosDeSistema` de uma Tarefa (U4). Na U1 nada grava este
   * campo: a chave da sessão mora no `atalhos` do `estado.json`, que a abertura do app zera (Decisão 151) e que sai
   * quando a sessão encerra.
   */
  atalhosDeSistema?: boolean
  estado: EstadoSessao
  /**
   * D-003: a sessão está (ou estava, quando o app saiu) viva. Gravada ao abrir o processo e apagada quando ele encerra
   * com o app aberto, para valer também quando o app morre sem o "Sair" (kill do instalador, Gerenciador de Tarefas);
   * ao abrir, o app retoma sozinho as marcadas. Ausente nas sessões gravadas antes desta frente: não voltam sozinhas.
   */
  viviaAoSair?: boolean
  /**
   * O estado em que ela estava quando o app saiu pelo "Sair": worker fora de "parado" foi interrompido no meio (D-004).
   * Nulo quando o app morreu sem o "Sair": vale o `estado` gravado.
   */
  estadoAoSair?: EstadoSessao | null
  ultimaMensagem: string
  criadaEm: string
  atualizadaEm: string
  encerradaEm: string | null
  codigoSaida: number | null
  /** Papel `tarefa` (Decisão 137): a Tarefa programada (`P-xxxxxx`) que abriu esta sessão. Ausente nos outros papéis. */
  programada?: string | null
}

export const LIMITE_DO_CATALOGO = 200

/**
 * Sessões de Tarefa encerradas guardadas por programada (Decisão 137): uma Tarefa a cada 5 min não empurra as
 * conversas para fora do teto de 200. As vivas ficam sempre.
 */
export const ENCERRADAS_POR_PROGRAMADA = 5

/** Tira as sessões de Tarefa encerradas além das 5 mais recentes de cada programada. `lista` já vem da mais recente. */
export function podarTarefas(lista: RegistroDeSessao[]): RegistroDeSessao[] {
  const contagem = new Map<string, number>()
  return lista.filter((r) => {
    if (r.papel !== 'tarefa' || !r.programada || !r.encerradaEm) return true
    const n = (contagem.get(r.programada) ?? 0) + 1
    contagem.set(r.programada, n)
    return n <= ENCERRADAS_POR_PROGRAMADA
  })
}

export function criarCatalogo(arquivo: string, agora: () => Date = () => new Date()) {
  let registros = new Map<string, RegistroDeSessao>()
  try {
    if (existsSync(arquivo)) {
      const lidos = JSON.parse(readFileSync(arquivo, 'utf8'))
      if (Array.isArray(lidos?.sessoes)) {
        for (const r of lidos.sessoes as RegistroDeSessao[]) if (r && typeof r.id === 'string' && /^T-[0-9a-f]{8}$/.test(r.id)) registros.set(r.id, r)
      }
    }
  } catch {
    registros = new Map()
  }
  let gravacao: ReturnType<typeof setTimeout> | null = null

  function gravarAgora(): void {
    emCurso('catálogo: gravar sessoes.json', gravarSessoes)
  }

  function gravarSessoes(): void {
    if (gravacao) clearTimeout(gravacao)
    gravacao = null
    const lista = podarTarefas([...registros.values()].sort((a, b) => (b.atualizadaEm > a.atualizadaEm ? 1 : -1))).slice(0, LIMITE_DO_CATALOGO)
    registros = new Map(lista.map((r) => [r.id, r]))
    try {
      mkdirSync(dirname(arquivo), { recursive: true })
      const temporario = `${arquivo}.${process.pid}.tmp`
      writeFileSync(temporario, `${JSON.stringify({ v: 1, sessoes: lista }, null, 2)}\n`, 'utf8')
      renameSync(temporario, arquivo)
    } catch {
      // sem gravar, a lista segue na memória; a próxima mudança tenta de novo
    }
  }
  const agendar = () => {
    gravacao ??= setTimeout(gravarAgora, 500)
  }

  return {
    lista: (): RegistroDeSessao[] => [...registros.values()],
    obter: (id: string): RegistroDeSessao | null => registros.get(id) ?? null,
    criar(dados: Omit<RegistroDeSessao, 'criadaEm' | 'atualizadaEm' | 'encerradaEm' | 'codigoSaida' | 'sessoesAnteriores' | 'transcricao' | 'ultimaMensagem' | 'estado'>): RegistroDeSessao {
      const quando = agora().toISOString()
      const registro: RegistroDeSessao = {
        ...dados,
        sessoesAnteriores: [],
        transcricao: null,
        ultimaMensagem: '',
        estado: 'working',
        criadaEm: quando,
        atualizadaEm: quando,
        encerradaEm: null,
        codigoSaida: null
      }
      registros.set(registro.id, registro)
      gravarAgora()
      return registro
    },
    /** Mudança parcial. Uma sessão nova do Claude Code guarda a anterior em `sessoesAnteriores`. */
    mudar(id: string, mudanca: Partial<RegistroDeSessao>, imediato = false): RegistroDeSessao | null {
      const atual = registros.get(id)
      if (!atual) return null
      const anteriores =
        mudanca.claudeSessionId && atual.claudeSessionId && mudanca.claudeSessionId !== atual.claudeSessionId && !atual.sessoesAnteriores.includes(atual.claudeSessionId)
          ? [...atual.sessoesAnteriores, atual.claudeSessionId]
          : atual.sessoesAnteriores
      const novo = { ...atual, ...mudanca, sessoesAnteriores: anteriores, atualizadaEm: agora().toISOString() }
      registros.set(id, novo)
      if (imediato) gravarAgora()
      else agendar()
      return novo
    },
    /** Troca só o título, sem mexer em `atualizadaEm`: a sessão não sobe na lista nem parece ter mudado. */
    renomear(id: string, titulo: string): RegistroDeSessao | null {
      const atual = registros.get(id)
      if (!atual) return null
      const novo = { ...atual, titulo }
      registros.set(id, novo)
      gravarAgora()
      return novo
    },
    gravarAgora
  }
}

export type Catalogo = ReturnType<typeof criarCatalogo>
