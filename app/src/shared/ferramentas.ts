// Painel Ferramentas: o que o Houdini precisa no PC (Claude Code, Codex, Node e Git), o instalador oficial de cada um
// e o texto da recusa quando um agente falta. Sem Electron nem Node: o motor e a tela usam o mesmo arquivo.
import type { Agente } from './modelos'

export const FERRAMENTAS = ['claude', 'codex', 'node', 'git'] as const
export type IdDaFerramenta = (typeof FERRAMENTAS)[number]

/** Só os agentes têm login: o app abre o próprio CLI num terminal, e a pessoa loga nele. */
export const COM_LOGIN = ['claude', 'codex'] as const
export type FerramentaComLogin = (typeof COM_LOGIN)[number]

export const ehFerramenta = (valor: unknown): valor is IdDaFerramenta => typeof valor === 'string' && (FERRAMENTAS as readonly string[]).includes(valor)
export const temLogin = (valor: unknown): valor is FerramentaComLogin => typeof valor === 'string' && (COM_LOGIN as readonly string[]).includes(valor)

/**
 * Nome, papel no app e o instalador oficial de cada uma, conferido na documentação de cada projeto em 01/12/2026:
 * - Claude Code: instalador nativo do Windows (code.claude.com/docs/en/setup). Cria `~/.local/bin/claude.exe`.
 * - Codex: instalador nativo do Windows do README do openai/codex. Não precisa do Node; põe a pasta dele no PATH do
 *   usuário. O `npm install -g @openai/codex` segue como alternativa no README, e esse sim exigiria o Node.
 * - Node: pacote LTS do winget, listado em nodejs.org/en/download/package-manager/all.
 * - Git: o comando do winget da página oficial (git-scm.com/install/windows).
 * Tudo roda no PowerShell, sem administrador: o winget pede elevação sozinho quando o pacote precisa.
 */
export const DADOS_DAS_FERRAMENTAS: Record<IdDaFerramenta, { nome: string; papel: string; obrigatoria: boolean; instalador: string; fonte: string }> = {
  claude: {
    nome: 'Claude Code',
    papel: 'Abre as conversas e os orquestradores. Sem ele, nenhuma conversa abre.',
    obrigatoria: true,
    instalador: 'irm https://claude.ai/install.ps1 | iex',
    fonte: 'https://code.claude.com/docs/en/setup'
  },
  codex: {
    nome: 'Codex',
    papel: 'Workers do Codex. Opcional: só para quem usa.',
    obrigatoria: false,
    instalador: 'irm https://chatgpt.com/codex/install.ps1 | iex',
    fonte: 'https://github.com/openai/codex#readme'
  },
  node: {
    nome: 'Node.js',
    papel: 'Roda os ganchos e a statusline das sessões. Sem ele o app abre, mas sem estado pelos ganchos nem cota do Claude.',
    obrigatoria: true,
    instalador: 'winget install --id OpenJS.NodeJS.LTS -e',
    fonte: 'https://nodejs.org/en/download/package-manager/all'
  },
  git: {
    nome: 'Git',
    papel: 'Cada conversa abre numa branch e worktree próprias do projeto.',
    obrigatoria: true,
    instalador: 'winget install --id Git.Git -e --source winget',
    fonte: 'https://git-scm.com/install/windows'
  }
}

/** Uma ferramenta como o painel mostra. `caminho`: onde o app a achou (nulo quando ausente). */
export type SituacaoDaFerramenta = {
  id: IdDaFerramenta
  instalada: boolean
  versao: string | null
  caminho: string | null
}

/**
 * `atualizar`: o mesmo instalador oficial com a ferramenta já instalada (só o Claude Code, para o "Preparar este PC",
 * Decisão 139). `conferir`: o `claude` sem argumentos na pasta da pessoa, para ler o `/status` (Decisão 138).
 */
export type AcaoDaFerramenta = 'instalar' | 'login' | 'atualizar' | 'conferir'

/** O terminal do painel: um por vez. `codigo` só depois que o processo saiu. */
export type TerminalDaFerramenta = {
  id: string
  ferramenta: IdDaFerramenta
  acao: AcaoDaFerramenta
  vivo: boolean
  codigo: number | null
}

export type RetratoDasFerramentas = {
  /** Nulo antes da primeira detecção. */
  ferramentas: SituacaoDaFerramenta[] | null
  detectando: boolean
  detectadoEm: number | null
  terminal: TerminalDaFerramenta | null
  /** O app abriu sem o Node e ele apareceu depois: os ganchos só usam o Node depois de reiniciar o Houdini. */
  reiniciarParaONode: boolean
}

/** As obrigatórias que a última detecção não achou, na ordem do painel. Antes da primeira detecção, nenhuma. */
export function obrigatoriasAusentes(retrato: Pick<RetratoDasFerramentas, 'ferramentas'> | null | undefined): IdDaFerramenta[] {
  return (retrato?.ferramentas ?? []).filter((f) => !f.instalada && DADOS_DAS_FERRAMENTAS[f.id].obrigatoria).map((f) => f.id)
}

/** O aviso da faixa de cima quando falta uma obrigatória; nulo quando nada falta. */
export function avisoDeAusentes(ausentes: readonly IdDaFerramenta[]): string | null {
  if (!ausentes.length) return null
  const nomes = ausentes.map((id) => DADOS_DAS_FERRAMENTAS[id].nome)
  const lista = nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`
  const sem = ausentes.includes('claude') ? ' Sem o Claude Code, nenhuma conversa abre.' : ''
  return nomes.length === 1 ? `Não achei o ${lista} neste PC.${sem}` : `Não achei neste PC: ${lista}.${sem}`
}

/** Título do terminal do painel. */
export function tituloDoTerminal(t: Pick<TerminalDaFerramenta, 'ferramenta' | 'acao'>): string {
  const nome = DADOS_DAS_FERRAMENTAS[t.ferramenta].nome
  if (t.acao === 'instalar') return `Instalando o ${nome}`
  if (t.acao === 'atualizar') return `Atualizando o ${nome}`
  if (t.acao === 'conferir') return `Conferindo a trava no ${nome} (/status)`
  return `Login no ${nome}`
}

/** As ações que rodam o instalador num PowerShell: o código de saída é o do PowerShell (`comandoDeInstalar`). */
const PELO_INSTALADOR: readonly AcaoDaFerramenta[] = ['instalar', 'atualizar']

/**
 * Situação do terminal em palavras: rodando, ou como terminou. No instalar e no atualizar, o código é o do PowerShell
 * (0 ou 1, ver `comandoDeInstalar`), não o do instalador; no login e na conferência, é o do próprio agente.
 */
export function situacaoDoTerminal(t: TerminalDaFerramenta): string {
  if (t.vivo) return 'rodando'
  if (t.codigo === 0) return 'terminou'
  return PELO_INSTALADOR.includes(t.acao) ? `terminou com erro (código ${t.codigo ?? '?'} do PowerShell)` : `terminou com o código ${t.codigo ?? '?'}`
}

/**
 * Versão na saída do `--version` de cada uma: "2.1.334 (Claude Code)", "codex-cli 0.172.0", "v24.15.0",
 * "git version 2.54.0.windows.1". O primeiro número com ponto; nulo sem nenhum.
 */
export function versaoDaSaida(saida: string): string | null {
  const achado = /\bv?(\d+\.\d+(?:\.\d+)?(?:[.-][0-9A-Za-z]+)*)/.exec(saida)
  return achado ? achado[1] : null
}

/** O sinal que a tela procura numa recusa para oferecer o botão "Abrir Ferramentas". */
export const PEDE_FERRAMENTAS = 'Instale ou confira em Ferramentas.'

/** O texto da recusa quando o executável de um agente falta. `meio`: o que a ação deixou de fazer ("nada foi fechado"). */
export function mensagemDeAgenteAusente(agente: Agente, meio: string | null = null): string {
  const onde: Record<Agente, string> = {
    claude: 'não achei o Claude Code (procurei em ~/.local/bin e no PATH)',
    codex: 'não achei o Codex no PATH',
    agy: 'não achei o agy (Antigravity) no PATH',
    opencode: 'não achei o opencode no PATH'
  }
  const fim = agente === 'claude' || agente === 'codex' ? ` ${PEDE_FERRAMENTAS}` : ''
  return `${onde[agente]}${meio ? `; ${meio}` : ''}.${fim}`
}

/** A recusa aponta para o painel Ferramentas: a tela põe o botão no aviso. */
export const pedeFerramentas = (texto: string): boolean => texto.includes(PEDE_FERRAMENTAS)
