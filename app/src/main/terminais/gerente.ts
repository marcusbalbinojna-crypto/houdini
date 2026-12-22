// Único ponto que usa o node-pty (Decisões 13 e 22): abre o agente num terminal próprio, escreve, redimensiona e
// encerra. O ambiente sai limpo: herdar as marcas de outra sessão do Claude Code desliga a transcrição (visto em teste).
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Agente } from '@shared/modelos'
import { type Espelho, type RetratoComPosicao, criarEspelho } from './espelho'
import { argumentosDoOpencode } from './opencode'
import { emCurso } from '../paradas/marcador'

/**
 * O processo de um terminal: o do `node-pty` (modo "app") ou o processo remoto do serviço de terminais (Decisão 93),
 * cujas mensagens viram pedidos ao serviço. O remoto avisa quando o tamanho mudou no serviço (`onResize`): o espelho
 * local muda nesse ponto da saída, não na hora do pedido; e manda um retrato novo depois de uma reconexão.
 */
export type ProcessoDeTerminal = {
  onData(ouvinte: (dados: string) => void): unknown
  onExit(ouvinte: (saida: { exitCode: number }) => void): unknown
  write(dados: string): void
  resize(cols: number, rows: number): void
  kill(): void
  pid?: number
  /** Processo do serviço de terminais: sobrevive ao app. */
  remoto?: boolean
  onResize?(ouvinte: (cols: number, rows: number) => void): unknown
  onRetrato?(ouvinte: (retrato: RetratoComPosicao) => void): unknown
  /** O processo remoto abriu de fato no serviço (o pedido de abrir pode esperar o serviço subir). */
  onSpawn?(ouvinte: (pid: number) => void): unknown
}

/** `id` é o id do terminal no app: o node-pty ignora, o serviço usa para reanexar. */
export type Spawn = (
  arquivo: string,
  argumentos: string[],
  opcoes: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string>; id?: string }
) => ProcessoDeTerminal

export type PedidoDeTerminal = {
  id: string
  comando: string
  argumentos: string[]
  pasta: string
  cols: number
  rows: number
  /** Variáveis do canal (ORQ_APP_*) e outras que o app quer no terminal. */
  variaveis: Record<string, string>
  /** O Spawn do modo em vigor para este terminal (serviço ou app). Ausente: o do gerente. */
  spawn?: Spawn
}

/** Um terminal que já existe no serviço: o processo remoto, o tamanho e o retrato de onde a tela local continua. */
export type Reanexo = { id: string; processo: ProcessoDeTerminal; cols: number; rows: number; retrato: { texto: string; ate: number } }

export type DepsDoGerente = {
  spawn: Spawn
  aoProduzir(id: string, dados: string): void
  aoEncerrar(id: string, codigo: number): void
  /** O processo remoto abriu de fato no serviço; o local abre na hora do spawn e não avisa. */
  aoAbrir?(id: string): void
  ambiente?: NodeJS.ProcessEnv
}

/**
 * Marcas de outras sessões que não podem passar para o agente: do Claude Code, do Electron e de outro orquestrador de
 * terminais (`ORCA_*`), porque o Houdini pode ser aberto de um terminal com essas variáveis (Decisão 163).
 */
export const FORA_DO_AMBIENTE = /^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_PID|CLAUDE_EFFORT|ORCA_.*|ELECTRON_.*)$/i

export function ambienteLimpo(base: NodeJS.ProcessEnv, extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [chave, valor] of Object.entries(base)) {
    if (typeof valor === 'string' && !FORA_DO_AMBIENTE.test(chave)) env[chave] = valor
  }
  return { ...env, ...extra }
}

/** O executável do agente: ~/.local/bin (instalação nativa do Claude Code) ou o PATH. */
export function localizarAgente(agente: Agente): string | null {
  if (agente === 'claude') {
    const nativo = join(homedir(), '.local', 'bin', 'claude.exe')
    if (existsSync(nativo)) return nativo
  }
  try {
    const achados = emCurso(`where ${agente}`, () => execFileSync('where', [agente], { encoding: 'utf8', windowsHide: true })).split(/\r?\n/).filter(Boolean)
    return achados.find((a) => /\.exe$/i.test(a)) ?? achados.find((a) => /\.(cmd|bat)$/i.test(a)) ?? achados[0] ?? null
  } catch {
    return null
  }
}

/**
 * Linha do Codex ou do agy num terminal interativo, com o pedido inicial. Modelo e effort já conferidos contra o
 * catálogo do agente (`@shared/modelos`), só letras, dígitos, ponto e hífen; nulos ficam fora (o padrão do agente).
 * Codex: `codex -m <modelo> -c model_reasoning_effort=<nível> <pedido>` (o `-c` é TOML do `config.toml`).
 * agy: `agy --model <modelo> --effort <nível> -i <pedido>` (`-i` abre interativo já com o pedido; sem ele, o
 * `-p` seria uma rodada só, sem terminal). `log`: o `--log-file` do agy, de onde o app lê o id da conversa para retomar.
 * OpenCode: `opencode --standalone --session <id>` (`opencode.ts`), sem o pedido: o app o digita quando a tela mostra o
 * modelo da config (o `--prompt` sairia antes, com o padrão do servidor). O modelo não vai na linha (a TUI da V2 não
 * tem `--model`): vai na config injetada no ambiente. `sessao`: o id que o app escolheu para ele.
 */
export function argumentosDoAgenteExterno(
  agente: Exclude<Agente, 'claude'>,
  pedido: string,
  escolha: { modelo: string | null; effort: string | null },
  log: string | null = null,
  sessao: string | null = null
): string[] {
  if (agente === 'opencode') {
    if (!sessao) throw new Error('o OpenCode abre com o id de sessão escolhido pelo app')
    return argumentosDoOpencode(sessao)
  }
  const args: string[] = []
  if (agente === 'codex') {
    if (escolha.modelo) args.push('-m', escolha.modelo)
    if (escolha.effort) args.push('-c', `model_reasoning_effort=${escolha.effort}`)
    args.push(pedido)
  } else {
    if (escolha.modelo) args.push('--model', escolha.modelo)
    if (escolha.effort) args.push('--effort', escolha.effort)
    if (log) args.push('--log-file', log)
    args.push('-i', pedido)
  }
  return args
}

/** .cmd e .bat não rodam direto no ConPTY: passam pelo cmd.exe, com os argumentos em lista. */
export function comandoDeAbertura(executavel: string, argumentos: string[]): { arquivo: string; argumentos: string[] } {
  if (/\.(cmd|bat)$/i.test(executavel)) return { arquivo: process.env.ComSpec || 'cmd.exe', argumentos: ['/d', '/s', '/c', executavel, ...argumentos] }
  return { arquivo: executavel, argumentos }
}

type Vivo = { processo: ProcessoDeTerminal; cols: number; rows: number }

export function criarGerente(deps: DepsDoGerente) {
  const vivos = new Map<string, Vivo>()
  const espelhos = new Map<string, Espelho>()

  function exigirVivo(id: string): Vivo {
    const vivo = vivos.get(id)
    if (!vivo) throw new Error('este terminal não está aberto')
    return vivo
  }

  /** Liga a saída do processo ao espelho e ao app, e o fim dele ao `aoEncerrar`. */
  function ligar(id: string, processo: ProcessoDeTerminal, espelho: Espelho): void {
    let atual = espelho
    const meu = () => vivos.get(id)?.processo === processo
    processo.onRetrato?.((r) => {
      if (!meu()) return
      // Reconexão ao serviço: a tela recomeça do retrato dele, no tamanho dele.
      atual.descartar()
      atual = criarEspelho(r.cols, r.rows, r)
      espelhos.set(id, atual)
      const vivo = vivos.get(id)
      if (vivo) Object.assign(vivo, { cols: r.cols, rows: r.rows })
    })
    processo.onResize?.((cols, rows) => {
      if (espelhos.get(id) === atual) atual.redimensionar(cols, rows)
    })
    processo.onSpawn?.(() => {
      if (meu()) deps.aoAbrir?.(id)
    })
    processo.onData((dados) => {
      atual.escrever(dados)
      deps.aoProduzir(id, dados)
    })
    processo.onExit(({ exitCode }) => {
      if (!meu()) return
      vivos.delete(id)
      deps.aoEncerrar(id, exitCode)
    })
  }

  return {
    abrir(pedido: PedidoDeTerminal): void {
      if (vivos.has(pedido.id)) throw new Error('este terminal já está aberto')
      const { arquivo, argumentos } = comandoDeAbertura(pedido.comando, pedido.argumentos)
      // O node-pty não põe o TERM no Windows. Sem ele (app aberto fora de um terminal), o Claude Code acha que a tela
      // não tem Unicode e desenha o campo de entrada com ">" no lugar de "❯". A tela é um xterm: o TERM diz isso.
      const env = ambienteLimpo(deps.ambiente ?? process.env, { TERM: 'xterm-256color', ...pedido.variaveis })
      const spawn = pedido.spawn ?? deps.spawn
      const processo = spawn(arquivo, argumentos, { name: 'xterm-256color', cols: pedido.cols, rows: pedido.rows, cwd: pedido.pasta, env, id: pedido.id })
      // Um terminal retomado começa com a tela limpa: o agente redesenha tudo.
      espelhos.get(pedido.id)?.descartar()
      const espelho = criarEspelho(pedido.cols, pedido.rows)
      espelhos.set(pedido.id, espelho)
      vivos.set(pedido.id, { processo, cols: pedido.cols, rows: pedido.rows })
      ligar(pedido.id, processo, espelho)
    },
    /**
     * Um terminal que seguiu vivo no serviço enquanto o app estava fora (Decisão 93): mesmo mapa de vivos, sem spawn.
     * O espelho local nasce no tamanho do retrato, com a tela dele, e continua exatamente de onde ele parou (P7).
     */
    reanexar(r: Reanexo): void {
      if (vivos.has(r.id)) throw new Error('este terminal já está aberto')
      espelhos.get(r.id)?.descartar()
      const espelho = criarEspelho(r.cols, r.rows, r.retrato)
      espelhos.set(r.id, espelho)
      vivos.set(r.id, { processo: r.processo, cols: r.cols, rows: r.rows })
      ligar(r.id, r.processo, espelho)
    },
    escrever(id: string, texto: string): void {
      exigirVivo(id).processo.write(texto)
    },
    redimensionar(id: string, cols: number, rows: number): void {
      const vivo = exigirVivo(id)
      const c = Math.max(20, Math.min(500, Math.floor(cols)))
      const r = Math.max(5, Math.min(300, Math.floor(rows)))
      if (c === vivo.cols && r === vivo.rows) return
      vivo.cols = c
      vivo.rows = r
      vivo.processo.resize(c, r)
      // O remoto muda o espelho quando o serviço diz em que ponto da saída o tamanho valeu (Decisão 92).
      if (!vivo.processo.onResize) espelhos.get(id)?.redimensionar(c, r)
    },
    encerrar(id: string): void {
      const vivo = vivos.get(id)
      if (!vivo) return
      try {
        vivo.processo.kill()
      } catch {
        // já saiu
      }
    },
    vivo: (id: string): boolean => vivos.has(id),
    vivos: (): string[] => [...vivos.keys()],
    /** O processo roda no serviço de terminais (sobrevive ao app). */
    remoto: (id: string): boolean => Boolean(vivos.get(id)?.processo.remoto),
    pid: (id: string): number | null => vivos.get(id)?.processo.pid ?? null,
    /** A tela de um terminal, viva ou do processo que já saiu nesta execução do app. */
    espelho: (id: string): Espelho | null => espelhos.get(id) ?? null,
    /** Descarta a tela de um terminal que já saiu (o painel Ferramentas guarda só a do último). Vivo fica como está. */
    esquecer(id: string): void {
      if (vivos.has(id)) return
      espelhos.get(id)?.descartar()
      espelhos.delete(id)
    },
    encerrarTodos(): void {
      for (const id of [...vivos.keys()]) this.encerrar(id)
    },
    /** Encerra só os terminais do modo "app": os do serviço seguem vivos. */
    encerrarLocais(): void {
      for (const [id, vivo] of [...vivos]) if (!vivo.processo.remoto) this.encerrar(id)
    }
  }
}

export type Gerente = ReturnType<typeof criarGerente>
