// Computer use nas sessões do app (DESIGN_COMPUTER_USE_NO_APP): o que o servidor houdini-computer, o processo principal
// e as telas trocam. O servidor (`app/scripts/houdini-computer/servidor.mjs`) escreve a `LinhaDeAcao`; o app a lê do
// canal e do JSONL. Os textos e as regras das travas moram no `travas.mjs`, que o processo principal importa.

/** Resultado de uma chamada de ferramenta no servidor. */
export type ResultadoDaAcao = 'ok' | 'erro' | 'recusado'

/**
 * Uma chamada de ferramenta do computer use, como o servidor grava em `computer\acoes\<T-xxxxxxxx>.jsonl` e manda pelo
 * canal (`HoudiniComputer`, Decisão 135). `trava`: R1..R9, C4, C10, C11, C13 quando recusado. Nunca leva captura.
 */
export type LinhaDeAcao = {
  /** Sequência da sessão (segue na retomada). */
  n: number
  ts: string
  sessao: string
  ferramenta: string
  app: string | null
  janela: string | null
  /** Cortados em 200; `text`/`value` como `[redacted]` quando o alvo é campo sensível. */
  args: Record<string, unknown>
  resultado: ResultadoDaAcao
  trava: string | null
  delivery: string | null
  ms: number
  motivo?: string
}

/** Um app da lista "Sempre permitir": a chave (executável, ou `executável|título` no cliente remoto) e o nome mostrado. */
export type AppPermitido = { executavel: string; nome: string }

/**
 * Pedido de aprovação de um app. A variante `fora-do-houdini` é um app que entrou no `appsSemprePermitidos` com o
 * Houdini fechado e espera a confirmação (Decisão 151). A `conversa` é o cartão "Permitir *X* nesta conversa?" (C5),
 * aberto quando o servidor pede um app que a chave de aprovação ainda não tem.
 */
export type PedidoDeAprovacao = {
  id: string
  tipo: 'fora-do-houdini' | 'conversa'
  app: AppPermitido & { caminho: string | null }
  /** Chave de aprovação (C-xxxxxx, T-xxxxxxxx ou a programada); nula na variante `fora-do-houdini`. */
  chave: string | null
  /** Terminal que pediu; nulo na variante `fora-do-houdini`. */
  sessao: string | null
  janela: string | null
  ferramenta: string | null
  desde: number
  /** Cartão da conversa: a sessão que pediu, como o cartão a mostra ("Worker *X* da conversa C-1a2b3c", C7). */
  quem?: string | null
  /** Cartão da conversa: a sessão dona da chave (o orquestrador da conversa), que a notificação abre. */
  dona?: string | null
  /** Cartão da conversa: o ícone do executável (data URL), quando o Windows o deu (S2). */
  icone?: string | null
}

/** As respostas do cartão da conversa (C5, C6). */
export type RespostaDoCartao = 'permitir' | 'sempre' | 'negar'

/** A sessão com a vez da entrada real (C11, C12): o terminal e como a faixa o mostra. */
export type DonoDoMouse = { sessao: string; quem: string }

/**
 * O computer use de uma sessão do app, no retrato (`Sessao.computer`). Ausente nas sessões que não podem ter computer
 * use (Orca, workers na U1, agentes que não são o Claude Code).
 * - `ligado`: a chave (o que vale na próxima abertura ou retomada);
 * - `emVigor`: o processo vivo abriu com o `--mcp-config` (o servidor está no ar);
 * - `naoSubiu`: a chave estava ligada e o computer use não subiu nesta abertura, com o motivo (Decisão 152);
 * - `parado`, `atalhos`: o Parar (C10) e a chave "Atalhos de sistema" (R4) desta sessão;
 * - `contagem`, `ultima`: quantas ações e a mais recente (a lista vem por IPC).
 */
export type ComputerDaSessao = {
  ligado: boolean
  emVigor: boolean
  naoSubiu: string | null
  parado: boolean
  atalhos: boolean
  contagem: number
  ultima: LinhaDeAcao | null
}

/**
 * O computer use do app, no retrato (`Estado.computer`).
 * - `indisponivel`: por que a chave fica desabilitada (sem `node`, instalação alterada); nulo, pode ligar;
 * - `pararTudo`: o "Parar o computer use" da bandeja;
 * - `semprePermitidos`: a lista dos Ajustes;
 * - `pendentes`: os apps que entraram na lista fora do Houdini e esperam "Permitir sempre" ou "Descartar", e os
 *   cartões "Permitir *X* nesta conversa?" abertos (C5);
 * - `mouse`: quem tem a vez da entrada real (C11, C12).
 */
export type EstadoDoComputer = {
  indisponivel: string | null
  pararTudo: boolean
  semprePermitidos: AppPermitido[]
  pendentes: PedidoDeAprovacao[]
  /** A sessão que tem a vez do mouse e do teclado agora (C12); nula com a vez livre. */
  mouse: DonoDoMouse | null
}

/** Um app com janela aberta agora, para escolher nos Ajustes. */
export type AppAberto = { executavel: string; nome: string; titulo: string }

/** Resposta das mudanças na lista "Sempre permitir": a lista gravada, ou o motivo da recusa. */
export type ResultadoDoSemprePermitir = { ok: boolean; motivo: string | null; lista: AppPermitido[] }

/** A frase da chave na janela Nova conversa (C1). */
export const FRASE_DA_CHAVE = 'o agente desta conversa e os workers dela podem controlar apps aprovados por você'

/** A chave mudou com a sessão viva: a mudança só vale na próxima retomada (Decisão 143). */
export const VALE_AO_RETOMAR = 'vale ao retomar'

/** Sem `node` no PATH o servidor não roda, como os ganchos. */
export const SEM_NODE_PARA_O_COMPUTER = 'precisa do Node.js instalado, como os ganchos'

/** A fonte do servidor ou o gancho instalado não batem com o build (Decisão 152). */
export const INSTALACAO_ALTERADA = 'a instalação do computer use foi alterada; reinstale o Houdini'

/** Agentes que não são o Claude Code nunca abrem com computer use (R10). */
export const SO_NO_CLAUDE = 'computer use só no Claude Code'
