// Protocolo entre o app e o serviço de terminais (Decisão 91, versão 1). Mensagens JSON de uma linha numa conexão
// que fica aberta; pedidos numerados, respostas com o mesmo número, eventos sem número. Só acrescentar não troca a
// versão: campos desconhecidos são ignorados dos dois lados e operação desconhecida recebe `ok: false`.
//
// NÚCLEO CONGELADO: o aperto de mão (`ola`), `listar`, `encerrar`, `encerrarTodos`, o formato do `vivo.json` e a regra
// de sair sozinho não mudam em versão nenhuma. É o que um app de qualquer versão consegue fazer com um serviço de
// qualquer versão. Este arquivo não importa nada do Electron (Decisão 101).

/** Versão do protocolo: vai no nome do pipe e no aperto de mão. */
export const PROTOCOLO = 1

/** Operações que um serviço de qualquer versão atende (núcleo congelado). */
export const NUCLEO = ['ola', 'listar', 'encerrar', 'encerrarTodos'] as const

/** Capacidades que este serviço declara no aperto de mão. A onda 2 acrescenta `canal` e `digitar-linha`. */
export const CAPACIDADES = ['terminais'] as const

/** Uma linha pode levar o retrato inteiro de um terminal (5.000 linhas com cores). */
export const LIMITE_DA_LINHA = 64 * 1024 * 1024
/** Conexão sem `ola` válido neste tempo é fechada. */
export const ESPERA_DO_OLA_MS = 5_000
/** O serviço sai com este código quando o pipe já tem dono: outro serviço vivo na mesma pasta de dados. */
export const CODIGO_PIPE_OCUPADO = 20
/** Sem terminal vivo, sem nada por entregar e sem cliente por este tempo: o serviço sai sozinho (núcleo). */
export const OCIOSIDADE_MS = 60_000
/** Sem terminal vivo, mas com saída de processo por entregar: espera o app por até isto antes de sair. */
export const ESPERA_COM_PENDENCIA_MS = 12 * 60 * 60_000
/** `encerrarTodos` responde quando todos saíram ou depois disto. */
export const ENCERRAR_TODOS_MS = 3_000

/**
 * Regra de sair sozinho (núcleo): sem terminal vivo e sem cliente; sem nada por entregar, depois de `ociosoMs`; com
 * saída de processo por entregar, depois de 12 h esperando o app.
 */
export function deveSairSozinho(s: { vivos: number; pendentes: number; temCliente: boolean; semClienteHaMs: number; ociosoMs?: number }): boolean {
  if (s.vivos > 0 || s.temCliente) return false
  return s.semClienteHaMs >= (s.pendentes > 0 ? ESPERA_COM_PENDENCIA_MS : (s.ociosoMs ?? OCIOSIDADE_MS))
}

/** Limites de tamanho do terminal, os mesmos do gerente do app (`gerente.ts`). */
export const COLUNAS = { min: 20, max: 500 }
export const LINHAS = { min: 5, max: 300 }

export function limitarTamanho(cols: number, rows: number): { cols: number; rows: number } {
  const c = Number.isFinite(cols) ? Math.floor(cols) : COLUNAS.min
  const r = Number.isFinite(rows) ? Math.floor(rows) : LINHAS.min
  return { cols: Math.max(COLUNAS.min, Math.min(COLUNAS.max, c)), rows: Math.max(LINHAS.min, Math.min(LINHAS.max, r)) }
}

/** `vivo.json` (congelado): onde achar o serviço vivo de uma pasta de dados. `token` é o caminho do arquivo do token. */
export type VivoJson = { pid: number; protocolo: number; pipe: string; token: string; iniciadoEm: number; geracao: string }

/** Quem é o serviço, no aperto de mão. `pasta` é a pasta da geração (onde estão `servico.cjs` e os scripts). */
export type IdentidadeDoServico = { pid: number; iniciadoEm: number; geracao: string; pasta: string }

/** Um terminal na resposta de `listar` (núcleo). `saiuEm` e `codigo` só depois que o processo saiu. */
export type TerminalNoServico = {
  id: string
  pid: number
  vivo: boolean
  cols: number
  rows: number
  abertoEm: number
  saiuEm: number | null
  codigo: number | null
}

export type OlaDoCliente = { t: 'ola'; protocolo: number; token: string }
export type OlaAceito = { t: 'ola'; ok: true; protocolo: number; servico: IdentidadeDoServico; capacidades: string[] }
export type OlaRecusado = { t: 'ola'; ok: false; motivo: string }

/** Pedido de abrir um terminal: o ambiente vai inteiro, o serviço não soma o dele (Decisão 93). */
export type PedidoDeAbrir = { id: string; arquivo: string; argumentos: string[]; pasta: string; env: Record<string, string>; cols: number; rows: number }

/** Resposta de `retrato`: a tela, até onde ela vai na saída (unidades UTF-16 desde a abertura) e o tamanho do espelho. */
export type Retrato = { texto: string; ate: number; cols: number; rows: number; vivo: boolean; codigo: number | null; saiuEm: number | null }

export type EventoDeSaida = { t: 'saida'; id: string; de: number; dados: string }
export type EventoRedimensionado = { t: 'redimensionado'; id: string; em: number; cols: number; rows: number }
export type EventoSaiu = { t: 'saiu'; id: string; codigo: number; em: number }
export type EventoSubstituido = { t: 'substituido' }
export type EventoDoTerminal = EventoDeSaida | EventoRedimensionado | EventoSaiu

/** Id de terminal aceito pelo serviço: o do app (`T-xxxxxxxx`) ou outro nome curto, sem espaço nem barra. */
export const ID_DE_TERMINAL = /^[\w.-]{1,64}$/

const texto = (v: unknown): v is string => typeof v === 'string'
const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Uma linha do pipe como objeto, ou nulo (JSON inválido ou que não é objeto: a conexão fecha). */
export function lerLinha(linha: string): Record<string, unknown> | null {
  try {
    const valor = JSON.parse(linha) as unknown
    return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export const linha = (mensagem: unknown): string => `${JSON.stringify(mensagem)}\n`

/** Confere um pedido de `abrir`; devolve o motivo da recusa, ou o pedido limpo. */
export function validarAbrir(m: Record<string, unknown>): PedidoDeAbrir | { motivo: string } {
  if (!texto(m.id) || !ID_DE_TERMINAL.test(m.id)) return { motivo: 'id de terminal inválido' }
  if (!texto(m.arquivo) || !m.arquivo) return { motivo: 'executável ausente' }
  if (!Array.isArray(m.argumentos) || !m.argumentos.every(texto)) return { motivo: 'argumentos inválidos' }
  if (!texto(m.pasta) || !m.pasta) return { motivo: 'pasta ausente' }
  if (!m.env || typeof m.env !== 'object' || Array.isArray(m.env)) return { motivo: 'ambiente inválido' }
  const env: Record<string, string> = {}
  for (const [chave, valor] of Object.entries(m.env as Record<string, unknown>)) if (texto(valor)) env[chave] = valor
  const { cols, rows } = limitarTamanho(numero(m.cols) ? m.cols : 120, numero(m.rows) ? m.rows : 32)
  return { id: m.id, arquivo: m.arquivo, argumentos: m.argumentos as string[], pasta: m.pasta, env, cols, rows }
}

/** Confere o conteúdo de um `vivo.json`; nulo quando falta algo (arquivo de outra coisa, gravação pela metade). */
export function validarVivo(valor: unknown): VivoJson | null {
  const v = (valor ?? {}) as Record<string, unknown>
  if (!numero(v.pid) || !numero(v.protocolo) || !texto(v.pipe) || !texto(v.token) || !numero(v.iniciadoEm) || !texto(v.geracao)) return null
  return { pid: v.pid, protocolo: v.protocolo, pipe: v.pipe, token: v.token, iniciadoEm: v.iniciadoEm, geracao: v.geracao }
}

/** Confere a resposta do serviço ao `ola`. */
export function validarOla(valor: Record<string, unknown>): OlaAceito | OlaRecusado | null {
  if (valor.t !== 'ola') return null
  if (valor.ok !== true) return { t: 'ola', ok: false, motivo: texto(valor.motivo) ? valor.motivo : 'aperto de mão recusado' }
  const s = (valor.servico ?? {}) as Record<string, unknown>
  if (!numero(valor.protocolo) || !numero(s.pid) || !numero(s.iniciadoEm) || !texto(s.geracao)) return null
  const capacidades = Array.isArray(valor.capacidades) ? valor.capacidades.filter(texto) : []
  return { t: 'ola', ok: true, protocolo: valor.protocolo, servico: { pid: s.pid, iniciadoEm: s.iniciadoEm, geracao: s.geracao, pasta: texto(s.pasta) ? s.pasta : '' }, capacidades }
}

/** Confere um terminal da resposta de `listar`; ignora os que vêm sem os campos do núcleo. */
export function validarTerminais(valor: unknown): TerminalNoServico[] {
  if (!Array.isArray(valor)) return []
  return valor
    .filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === 'object')
    .filter((t) => texto(t.id) && numero(t.pid) && typeof t.vivo === 'boolean')
    .map((t) => ({
      id: t.id as string,
      pid: t.pid as number,
      vivo: t.vivo as boolean,
      cols: numero(t.cols) ? t.cols : 0,
      rows: numero(t.rows) ? t.rows : 0,
      abertoEm: numero(t.abertoEm) ? t.abertoEm : 0,
      saiuEm: numero(t.saiuEm) ? t.saiuEm : null,
      codigo: numero(t.codigo) ? t.codigo : null
    }))
}

/**
 * Separa o fluxo de uma conexão em linhas. O texto chega já decodificado (`setEncoding('utf8')`), então um caractere
 * cortado entre dois pedaços não se perde. Linha maior que o limite: `null` (quem chama fecha a conexão).
 */
export function criarSeparadorDeLinhas(limite = LIMITE_DA_LINHA) {
  let resto = ''
  return (pedaco: string): string[] | null => {
    resto += pedaco
    const linhas: string[] = []
    let inicio = 0
    let fim = resto.indexOf('\n')
    while (fim >= 0) {
      const l = resto.slice(inicio, fim).replace(/\r$/, '')
      if (l) linhas.push(l)
      inicio = fim + 1
      fim = resto.indexOf('\n', inicio)
    }
    resto = resto.slice(inicio)
    if (resto.length > limite) return null
    return linhas
  }
}
