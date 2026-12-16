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

/**
 * Capacidades que este serviço declara no aperto de mão: `terminais` (onda 1); `canal` e `digitar-linha` (onda 2,
 * Decisões 98 a 100). Um app que não conhece uma capacidade a ignora; um serviço sem ela é tratado como da onda 1.
 */
export const CAPACIDADES = ['terminais', 'canal', 'digitar-linha'] as const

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

/**
 * Um terminal na resposta de `listar` (núcleo). `saiuEm` e `codigo` só depois que o processo saiu. `canal` (onda 2):
 * o canal do agente é o do serviço, e sobrevive ao app; ausente, era o canal de um app (ligação perdida ao reanexar).
 */
export type TerminalNoServico = {
  id: string
  pid: number
  vivo: boolean
  cols: number
  rows: number
  abertoEm: number
  saiuEm: number | null
  codigo: number | null
  canal?: boolean
}

export type OlaDoCliente = { t: 'ola'; protocolo: number; token: string }
export type OlaAceito = { t: 'ola'; ok: true; protocolo: number; servico: IdentidadeDoServico; capacidades: string[] }
export type OlaRecusado = { t: 'ola'; ok: false; motivo: string }

/**
 * Pedido de abrir um terminal: o ambiente vai inteiro, o serviço não soma o dele (Decisão 93). Com `canal` (onda 2),
 * o serviço gera a ficha e põe ORQ_APP_CANAL, ORQ_APP_TERMINAL e ORQ_APP_FICHA no ambiente, por cima do que veio.
 */
export type PedidoDeAbrir = { id: string; arquivo: string; argumentos: string[]; pasta: string; env: Record<string, string>; cols: number; rows: number; canal?: boolean }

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
  return { id: m.id, arquivo: m.arquivo, argumentos: m.argumentos as string[], pasta: m.pasta, env, cols, rows, ...(m.canal === true ? { canal: true } : {}) }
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
      codigo: numero(t.codigo) ? t.codigo : null,
      ...(t.canal === true ? { canal: true } : {})
    }))
}

// ---- Canal e digitação (onda 2, capacidades `canal` e `digitar-linha`, Decisões 98 a 100) ----
//
// O pipe do canal é o que vai no ambiente do agente; o formato para o agente é o de hoje (`app/src/main/canal/
// servidor.ts`): uma mensagem JSON por conexão, resposta JSON e fim. Do corpo o serviço lê só `tipo`, `terminal`,
// `ficha` e, em `tipo: "worker"`, `comando` e `limite`. O resto passa sem ser interpretado: quem autoriza é o app.

/** Uma mensagem por conexão do agente, como no canal do app: até 256 KB, com a linha inteira em até 10 s. */
export const LIMITE_DA_MENSAGEM_DO_CANAL = 256 * 1024
export const PRAZO_DA_MENSAGEM_DO_CANAL_MS = 10_000

/**
 * Comandos de leitura (contrato da capacidade `canal`, Decisão 99): se o app sai no meio, são reentregues ao app que
 * volta. Qualquer outro comando, inclusive um que o serviço não conheça, tem efeito: entregue uma vez só.
 */
export const COMANDOS_DE_LEITURA = ['esperar', 'ler', 'listar'] as const
export const ehComandoDeLeitura = (comando: unknown): boolean => (COMANDOS_DE_LEITURA as readonly unknown[]).includes(comando)

/** Sem o app, um comando comum espera até isto, contado da chegada (M19). Fica abaixo dos 60 s do `canal.mjs`. */
export const ESPERA_SEM_APP_S = 50
/** O `esperar` espera o limite pedido (540 s sem ele, até 3.600) mais isto; o `canal.mjs` desiste no limite + 30 s. */
export const FOLGA_DO_ESPERAR_S = 20
export const ESPERA_PADRAO_DO_ESPERAR_S = 540
export const ESPERA_MAXIMA_DO_ESPERAR_S = 3_600

/** Quanto um comando espera o app, contado da chegada. `comumMs` troca os 50 s (só o teste de integração encurta). */
export function limiteSemAppMs(corpo: { comando?: unknown; limite?: unknown }, comumMs = ESPERA_SEM_APP_S * 1_000): number {
  if (corpo.comando !== 'esperar') return comumMs
  const pedido = Number(corpo.limite ?? ESPERA_PADRAO_DO_ESPERAR_S) || ESPERA_PADRAO_DO_ESPERAR_S
  return (Math.min(ESPERA_MAXIMA_DO_ESPERAR_S, Math.max(1, pedido)) + FOLGA_DO_ESPERAR_S) * 1_000
}

/** Teto da fila do que chegou sem o app: estourou, sai o mais antigo e o terminal dele fica marcado com `perdidos`. */
export const TETO_DA_FILA = { itens: 20_000, bytes: 64 * 1024 * 1024 }

/** `digitarLinha`: a pausa entre o texto e o Enter, e entre o Enter e o rascunho devolvido (`sessoesDoApp.digitar`). */
export const PAUSA_DO_ENTER_MS = 300

export const MOTIVO_APP_REINICIOU = 'o app reiniciou enquanto atendia este comando; confira com "orq.mjs worker listar" antes de repetir'
export const motivoSemApp = (ms: number): string => `o Houdini não voltou em ${Math.round(ms / 1_000)} s; o comando não foi executado`
/**
 * Computer use sem o app (DESIGN_COMPUTER_USE_NO_APP, C13): o serviço não segura o `comando: "computer"`; responde na
 * hora e o servidor do computer use segue só com os apps já aprovados em cache. O "app-fechado" é o que o
 * `canalDoApp.mjs` reconhece.
 */
export const MOTIVO_COMPUTER_SEM_APP = 'app-fechado: o Houdini está fechado; o pedido do computer use não foi atendido'

/** O canal de um terminal: o pipe do serviço e a ficha dele (resposta de `abrir` com `canal: true`). */
export type CanalDoTerminal = { caminho: string; ficha: string }
/** As três variáveis que o agente recebe (resposta de `ambiente`). */
export type AmbienteDoCanal = { ORQ_APP_CANAL: string; ORQ_APP_TERMINAL: string; ORQ_APP_FICHA: string }
export const ambienteDoCanal = (caminho: string, terminal: string, ficha: string): AmbienteDoCanal => ({ ORQ_APP_CANAL: caminho, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha })

/** Gancho ou statusline guardado e entregue em ordem. `corpo` é a mensagem do agente sem a ficha. */
export type EventoDoCanal = { t: 'canal'; seq: number; terminal: string; tipo: 'gancho' | 'statusline'; corpo: Record<string, unknown>; perdidos?: number }
/** Um comando de worker esperando a resposta do app. `recebidoEm`: quando chegou ao serviço (o `esperar` desconta). */
export type EventoDeComando = { t: 'comando'; seq: number; terminal: string; corpo: Record<string, unknown>; recebidoEm: number }
/** Quem pediu desistiu (a conexão do agente fechou): o app aborta o que fazia. */
export type EventoComandoAbandonado = { t: 'comandoAbandonado'; seq: number }
export type EventoDoCanalParaOApp = EventoDoCanal | EventoDeComando | EventoComandoAbandonado

/** A resposta do app a um comando, escrita pelo serviço ao agente antes de fechar a conexão dele. */
export type RespostaDeComando = { ok: true; resultado?: unknown } | { ok: false; motivo: string }

/**
 * Resposta de `canalEntregar`: os terminais com eventos perdidos (a fila estourou) e o último número dado até ali.
 * O app confirma `ate` depois de aplicar o que veio antes da resposta.
 */
export type EntregaDoCanal = { perdidos: Record<string, number>; ate: number }

const objeto = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/** Confere um evento do canal que chega ao app; nulo quando não é um deles ou vem sem o que precisa. */
export function validarEventoDoCanal(m: Record<string, unknown>): EventoDoCanalParaOApp | null {
  if (m.t === 'comandoAbandonado') return numero(m.seq) ? { t: 'comandoAbandonado', seq: m.seq } : null
  if (!numero(m.seq) || !texto(m.terminal) || !m.terminal || !objeto(m.corpo)) return null
  if (m.t === 'canal') {
    if (m.tipo !== 'gancho' && m.tipo !== 'statusline') return null
    return { t: 'canal', seq: m.seq, terminal: m.terminal, tipo: m.tipo, corpo: m.corpo, ...(numero(m.perdidos) && m.perdidos > 0 ? { perdidos: m.perdidos } : {}) }
  }
  if (m.t === 'comando') return { t: 'comando', seq: m.seq, terminal: m.terminal, corpo: m.corpo, recebidoEm: numero(m.recebidoEm) ? m.recebidoEm : Date.now() }
  return null
}

/** Confere a resposta de `canalEntregar`. */
export function validarEntrega(m: Record<string, unknown>): EntregaDoCanal {
  const perdidos: Record<string, number> = {}
  if (objeto(m.perdidos)) for (const [t, n] of Object.entries(m.perdidos)) if (numero(n) && n > 0) perdidos[t] = n
  return { perdidos, ate: numero(m.ate) ? m.ate : 0 }
}

/** Confere a resposta de `ambiente`; nulo sem as três variáveis. */
export function validarAmbiente(m: Record<string, unknown>): AmbienteDoCanal | null {
  if (!texto(m.ORQ_APP_CANAL) || !texto(m.ORQ_APP_TERMINAL) || !texto(m.ORQ_APP_FICHA)) return null
  return ambienteDoCanal(m.ORQ_APP_CANAL, m.ORQ_APP_TERMINAL, m.ORQ_APP_FICHA)
}

/** Confere o `canal` da resposta de `abrir`; nulo quando o serviço não abriu o terminal com o canal dele. */
export function validarCanalDoTerminal(v: unknown): CanalDoTerminal | null {
  return objeto(v) && texto(v.caminho) && v.caminho && texto(v.ficha) && v.ficha ? { caminho: v.caminho, ficha: v.ficha } : null
}

/**
 * Separa o fluxo de uma conexão em linhas. O texto chega já decodificado (`setEncoding('utf8')`), então um caractere
 * cortado entre dois pedaços não se perde. Linha maior que o limite: `null` (quem chama fecha a conexão).
 *
 * O `\n` só é procurado no pedaço novo, e a linha que ainda não fechou fica em pedaços, juntada uma vez quando fecha
 * (P2 do mapa dos travamentos): antes, cada pedaço de 64 KiB copiava e varria de novo a linha inteira (uma resposta
 * de `retrato` de 8 MB custava 416 ms no main; assim, cerca de 5 ms).
 */
export function criarSeparadorDeLinhas(limite = LIMITE_DA_LINHA) {
  let pendentes: string[] = []
  let tamanho = 0
  return (pedaco: string): string[] | null => {
    const linhas: string[] = []
    let inicio = 0
    let fim = pedaco.indexOf('\n')
    while (fim >= 0) {
      const parte = pedaco.slice(inicio, fim)
      const l = (pendentes.length ? pendentes.join('') + parte : parte).replace(/\r$/, '')
      pendentes = []
      tamanho = 0
      if (l) linhas.push(l)
      inicio = fim + 1
      fim = pedaco.indexOf('\n', inicio)
    }
    if (inicio < pedaco.length) {
      pendentes.push(inicio ? pedaco.slice(inicio) : pedaco)
      tamanho += pedaco.length - inicio
    }
    if (tamanho > limite) return null
    return linhas
  }
}
