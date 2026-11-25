// Cliente do serviço de terminais (Decisão 93): a conexão com o pipe de controle e o processo remoto que o gerente
// usa no lugar do node-pty. `write`, `resize` e `kill` viram mensagens; `onData`, `onExit` e `onResize` são
// alimentados pelos eventos `saida`, `saiu` e `redimensionado`. Reanexar é pedir o retrato com `acompanhar`: a saída
// continua exatamente de onde ele parou. Se a conexão cai e o mesmo serviço responde de novo, refaz o retrato de cada
// terminal; se o serviço se foi, cada processo sai com -1. Não importa nada do Electron.
import { type Socket, connect } from 'node:net'
import {
  type OlaAceito,
  PROTOCOLO,
  type Retrato,
  type TerminalNoServico,
  criarSeparadorDeLinhas,
  lerLinha,
  linha,
  validarOla,
  validarTerminais
} from '../../../servico/protocolo'
import type { RetratoComPosicao } from '../espelho'
import type { ProcessoDeTerminal, Reanexo, Spawn } from '../gerente'

/**
 * - recusada: o pipe não existe (ENOENT), parte da prova de que o serviço está ausente;
 * - token: o serviço recusou o aperto de mão;
 * - muda: o pipe existe e não respondeu a tempo, ou respondeu outra coisa;
 * - caiu: a conexão fechou no meio de um pedido.
 */
export type TipoDeFalha = 'recusada' | 'token' | 'muda' | 'caiu'

export class FalhaDeConexao extends Error {
  constructor(
    readonly tipo: TipoDeFalha,
    mensagem: string
  ) {
    super(mensagem)
  }
}

export type Conexao = {
  ola: OlaAceito
  /** O serviço é de outro protocolo: só o núcleo (`listar`, `encerrar`, `encerrarTodos`). */
  soNucleo: boolean
  /** Pedido numerado. `aoChegar` roda na hora em que a resposta é lida, antes dos eventos que vêm depois dela. */
  pedir<T = Record<string, unknown>>(t: string, campos?: Record<string, unknown>, opcoes?: { tempoMs?: number; aoChegar?: (resposta: T) => void }): Promise<T>
  /** Mensagem sem número e sem resposta (`escrever`, `redimensionar`). */
  enviar(t: string, campos: Record<string, unknown>): void
  aoEvento(ouvinte: (evento: Record<string, unknown>) => void): void
  aoFechar(ouvinte: () => void): void
  fechar(): void
  aberta(): boolean
}

/** Conecta no pipe e faz o aperto de mão com o token. */
export function conectar(pipe: string, token: string, opcoes: { tempoMs?: number; protocolo?: number } = {}): Promise<Conexao> {
  return new Promise((resolver, rejeitar) => {
    const socket: Socket = connect(pipe)
    const separar = criarSeparadorDeLinhas()
    const pendentes = new Map<number, { resolver(v: unknown): void; rejeitar(e: Error): void; aoChegar?: (v: unknown) => void; relogio?: ReturnType<typeof setTimeout> }>()
    const ouvintes: ((e: Record<string, unknown>) => void)[] = []
    const aoFechar: (() => void)[] = []
    let n = 0
    let conexao: Conexao | null = null
    let terminado = false
    const relogio = setTimeout(() => falhar(new FalhaDeConexao('muda', 'o serviço de terminais não respondeu ao aperto de mão')), opcoes.tempoMs ?? 3_000)

    function falhar(erro: FalhaDeConexao): void {
      if (terminado) return
      terminado = true
      clearTimeout(relogio)
      socket.destroy()
      rejeitar(erro)
    }

    socket.setEncoding('utf8')
    socket.on('connect', () => socket.write(linha({ t: 'ola', protocolo: opcoes.protocolo ?? PROTOCOLO, token })))
    socket.on('error', (erro: NodeJS.ErrnoException) => {
      if (!conexao) falhar(new FalhaDeConexao(erro.code === 'ENOENT' ? 'recusada' : 'muda', `pipe do serviço: ${erro.code ?? erro.message}`))
    })
    socket.on('close', () => {
      if (!conexao) return falhar(new FalhaDeConexao('muda', 'o serviço fechou a conexão no aperto de mão'))
      for (const p of pendentes.values()) {
        if (p.relogio) clearTimeout(p.relogio)
        p.rejeitar(new FalhaDeConexao('caiu', 'a conexão com o serviço de terminais caiu'))
      }
      pendentes.clear()
      for (const o of aoFechar) o()
    })
    socket.on('data', (pedaco: string) => {
      const linhas = separar(pedaco)
      if (!linhas) return void socket.destroy()
      for (const l of linhas) {
        const m = lerLinha(l)
        if (!m) continue
        if (!conexao) {
          const ola = m.t === 'ola' ? validarOla(m) : null
          if (!ola) return falhar(new FalhaDeConexao('muda', 'resposta inesperada do serviço no aperto de mão'))
          if (!ola.ok) return falhar(new FalhaDeConexao('token', `o serviço recusou o aperto de mão: ${ola.motivo}`))
          clearTimeout(relogio)
          terminado = true
          conexao = criar(ola)
          resolver(conexao)
          continue
        }
        if (typeof m.re === 'number') {
          const p = pendentes.get(m.re)
          if (!p) continue
          pendentes.delete(m.re)
          if (p.relogio) clearTimeout(p.relogio)
          if (m.ok === true) {
            p.aoChegar?.(m)
            p.resolver(m)
          } else p.rejeitar(new Error(typeof m.motivo === 'string' ? m.motivo : 'o serviço recusou o pedido'))
          continue
        }
        if (typeof m.t === 'string') for (const o of ouvintes) o(m)
      }
    })

    function criar(ola: OlaAceito): Conexao {
      return {
        ola,
        soNucleo: ola.protocolo !== (opcoes.protocolo ?? PROTOCOLO),
        pedir<T>(t: string, campos: Record<string, unknown> = {}, o: { tempoMs?: number; aoChegar?: (r: T) => void } = {}): Promise<T> {
          if (socket.destroyed) return Promise.reject(new FalhaDeConexao('caiu', 'a conexão com o serviço de terminais caiu'))
          n += 1
          const numero = n
          return new Promise<T>((ok, erro) => {
            const relogio = o.tempoMs
              ? setTimeout(() => {
                  pendentes.delete(numero)
                  erro(new FalhaDeConexao('muda', `o serviço não respondeu a "${t}" em ${Math.round(o.tempoMs as number / 1000)} s`))
                }, o.tempoMs)
              : undefined
            pendentes.set(numero, { resolver: ok as (v: unknown) => void, rejeitar: erro, aoChegar: o.aoChegar as ((v: unknown) => void) | undefined, relogio })
            socket.write(linha({ ...campos, t, n: numero }))
          })
        },
        enviar(t, campos) {
          if (!socket.destroyed) socket.write(linha({ ...campos, t }))
        },
        aoEvento: (o) => void ouvintes.push(o),
        aoFechar: (o) => void aoFechar.push(o),
        fechar: () => socket.destroy(),
        aberta: () => !socket.destroyed
      }
    }
  })
}

/** O processo remoto, com o que o cliente precisa por dentro. */
type ProcessoRemoto = ProcessoDeTerminal & {
  receber(evento: Record<string, unknown>): void
  ligar(conexao: Conexao): void
  definirPid(pid: number): void
  /** Retrato novo (reconexão): a posição recomeça em `ate` e o gerente troca a tela. */
  retratoNovo(r: RetratoComPosicao): void
  /** A posição da saída a partir da qual os eventos valem. */
  partirDe(ate: number): void
  sair(codigo: number): void
  falhar(motivo: string): void
  saiu(): boolean
}

function criarProcessoRemoto(id: string, log: (m: string) => void): ProcessoRemoto {
  const aoDado: ((d: string) => void)[] = []
  const aoSair: ((s: { exitCode: number }) => void)[] = []
  const aoTamanho: ((c: number, r: number) => void)[] = []
  const aoRetrato: ((r: RetratoComPosicao) => void)[] = []
  const aoAbrir: ((pid: number) => void)[] = []
  // Eventos que chegam antes de o gerente ligar os ouvintes saem na ordem, logo que ele termina de ligar.
  const guardados: (() => void)[] = []
  let entregando = false
  let posicao: number | null = null
  let conexao: Conexao | null = null
  const antesDeAbrir: ((c: Conexao) => void)[] = []
  let encerrarAoAbrir = false
  let terminou = false

  const emitir = (acao: () => void) => (entregando ? acao() : guardados.push(acao))
  const passarAEntregar = () => {
    if (entregando) return
    queueMicrotask(() => {
      entregando = true
      for (const acao of guardados.splice(0)) acao()
    })
  }

  const p: ProcessoRemoto = {
    remoto: true,
    pid: undefined,
    onData: (o) => {
      aoDado.push(o)
      passarAEntregar()
    },
    onExit: (o) => {
      aoSair.push(o)
      passarAEntregar()
    },
    onResize: (o) => void aoTamanho.push(o),
    onRetrato: (o) => void aoRetrato.push(o),
    onSpawn: (o) => void aoAbrir.push(o),
    write(dados) {
      if (terminou) return
      if (conexao) conexao.enviar('escrever', { id, dados })
      else antesDeAbrir.push((c) => c.enviar('escrever', { id, dados }))
    },
    resize(cols, rows) {
      if (terminou) return
      if (conexao) conexao.enviar('redimensionar', { id, cols, rows })
      else antesDeAbrir.push((c) => c.enviar('redimensionar', { id, cols, rows }))
    },
    kill() {
      if (terminou) return
      if (conexao) void conexao.pedir('encerrar', { id }).catch(() => undefined)
      else encerrarAoAbrir = true
    },
    receber(e) {
      if (terminou) return
      if (e.t === 'saida' && typeof e.dados === 'string' && typeof e.de === 'number') {
        let dados = e.dados
        // Sem buraco nem repetição: o serviço corta certo, mas a conta é conferida aqui também.
        if (posicao !== null && e.de < posicao) dados = dados.slice(posicao - e.de)
        else if (posicao !== null && e.de > posicao) log(`terminal ${id}: faltou saída do serviço entre ${posicao} e ${e.de}`)
        // Um pedaço inteiro de antes do corte não faz a posição voltar.
        posicao = Math.max(posicao ?? 0, e.de + e.dados.length)
        if (dados) emitir(() => aoDado.forEach((o) => o(dados)))
      } else if (e.t === 'redimensionado' && typeof e.cols === 'number' && typeof e.rows === 'number') {
        const { cols, rows } = e
        emitir(() => aoTamanho.forEach((o) => o(cols, rows)))
      } else if (e.t === 'saiu') {
        p.sair(typeof e.codigo === 'number' ? e.codigo : -1)
      }
    },
    ligar(c) {
      conexao = c
      for (const acao of antesDeAbrir.splice(0)) acao(c)
    },
    definirPid(pid) {
      p.pid = pid
      emitir(() => aoAbrir.forEach((o) => o(pid)))
      if (encerrarAoAbrir && conexao) void conexao.pedir('encerrar', { id }).catch(() => undefined)
    },
    retratoNovo(r) {
      posicao = r.ate
      emitir(() => aoRetrato.forEach((o) => o(r)))
    },
    partirDe(ate) {
      posicao = ate
    },
    sair(codigo) {
      if (terminou) return
      terminou = true
      emitir(() => aoSair.forEach((o) => o({ exitCode: codigo })))
    },
    falhar(motivo) {
      if (terminou) return
      emitir(() => aoDado.forEach((o) => o(`\r\n${motivo}\r\n`)))
      p.sair(-1)
    },
    saiu: () => terminou
  }
  return p
}

/**
 * O resultado de tentar falar de novo com o serviço depois de a conexão cair: a conexão com o mesmo serviço (mesma
 * identidade), a prova de que ele se foi (`caiu`: pipe recusado e PID que não é mais o serviço, ou outro serviço no
 * lugar), ou a dúvida (`inalcancavel`: vivo e mudo). Só a prova encerra os processos (Decisão 94).
 */
export type Reconexao = Conexao | 'caiu' | { inalcancavel: string }

const ehConexao = (r: Reconexao): r is Conexao => typeof r === 'object' && 'ola' in r

export type DepsDoCliente = {
  /**
   * A conexão de agora: pendente enquanto o serviço sobe, rejeitada quando ele está indisponível (o motivo vai à tela
   * do terminal que tentou abrir). Pode ser outra depois de o serviço cair e subir de novo.
   */
  conexao(): Promise<Conexao>
  /** A conexão caiu: tenta falar de novo com o mesmo serviço. Sem esta função, a queda fica sem prova (dúvida). */
  reconectar?(motivo: 'caiu' | 'substituido'): Promise<Reconexao>
  /** O serviço se foi (provado) com o app aberto: estes terminais saíram com -1. */
  aoCair?(ids: string[]): void
  /**
   * A reconexão não provou nada (serviço vivo e mudo): estes terminais podem seguir vivos lá. Não saem nem são dados
   * como encerrados; ficam sem contato até `religar` (o mesmo serviço respondeu) ou `cair` (provou-se que ele se foi).
   */
  aoPerderContato?(ids: string[], motivo: string): void
  log?(mensagem: string): void
}

/** Limites dos pedidos que a abertura e a reconexão esperam: um serviço que aceita o aperto de mão e emudece não trava o app. */
export const LIMITE_DO_LISTAR_MS = 10_000
export const LIMITE_DO_RETRATO_MS = 15_000
export const LIMITE_DE_PEDIDO_MS = 5_000

export function criarClienteDoServico(deps: DepsDoCliente) {
  const log = deps.log ?? (() => undefined)
  const processos = new Map<string, ProcessoRemoto>()
  let ligada: Conexao | null = null
  let fechando = false
  let substituida = false

  function acompanhar(c: Conexao): void {
    if (c === ligada) return
    ligada = c
    c.aoEvento((e) => {
      if (c !== ligada) return
      if (e.t === 'substituido') {
        substituida = true
        return
      }
      const p = typeof e.id === 'string' ? processos.get(e.id) : undefined
      if (!p) return
      p.receber(e)
      if (p.saiu()) terminar(c, e.id as string)
    })
    c.aoFechar(() => void aoPerder(c))
  }

  /** O processo saiu e o app já tem a tela dele: o serviço pode esquecer o registro. */
  function terminar(c: Conexao, id: string): void {
    processos.delete(id)
    void c.pedir('esquecer', { id }).catch(() => undefined)
  }

  async function ligadaAgora(): Promise<Conexao> {
    const c = await deps.conexao()
    acompanhar(c)
    return c
  }

  async function aoPerder(c: Conexao): Promise<void> {
    if (fechando || c !== ligada) return
    ligada = null
    const motivo = substituida ? 'substituido' : 'caiu'
    substituida = false
    let r: Reconexao
    try {
      r = deps.reconectar ? await deps.reconectar(motivo) : { inalcancavel: 'a conexão com o serviço de terminais caiu' }
    } catch (erro) {
      // Erro ao conferir não é prova de nada.
      r = { inalcancavel: `não consegui conferir o serviço de terminais (${(erro as Error).message})` }
    }
    if (fechando) return
    if (r === 'caiu') return cair()
    if (ehConexao(r)) return religar(r, motivo)
    const ids = [...processos.keys()]
    log(`serviço de terminais: sem contato (${r.inalcancavel}); ${ids.length} terminal(is) podem seguir vivos nele`)
    deps.aoPerderContato?.(ids, r.inalcancavel)
  }

  /**
   * O mesmo serviço voltou a responder: refaz o retrato de cada terminal (a tela local recomeça dele) e volta a
   * acompanhar. Terminal que o serviço não conhece mais saiu.
   */
  async function religar(nova: Conexao, motivo = 'caiu'): Promise<void> {
    log(`serviço de terminais: conexão refeita (${motivo}); retrato de ${processos.size} terminal(is)`)
    acompanhar(nova)
    for (const [id, p] of [...processos]) {
      try {
        const r = await nova.pedir<Retrato>('retrato', { id, acompanhar: true }, { tempoMs: LIMITE_DO_RETRATO_MS, aoChegar: (r) => p.retratoNovo(r) })
        p.ligar(nova)
        if (!r.vivo) {
          p.sair(r.codigo ?? -1)
          terminar(nova, id)
        }
      } catch (erro) {
        // A conexão caiu de novo (ou emudeceu): a próxima volta decide; o processo não sai sem prova.
        if (erro instanceof FalhaDeConexao) return
        p.sair(-1)
        processos.delete(id)
      }
    }
  }

  /** Provado que o serviço se foi: cada processo sai com -1 e o app é avisado de quais. */
  function cair(): void {
    const ids = [...processos.keys()]
    log(`serviço de terminais: o serviço caiu com ${ids.length} terminal(is) vivo(s)`)
    for (const p of processos.values()) p.sair(-1)
    processos.clear()
    if (ids.length) deps.aoCair?.(ids)
  }

  /** O Spawn do modo "servico": devolve o processo na hora; o pedido de abrir vai quando a conexão estiver pronta. */
  const spawn: Spawn = (arquivo, argumentos, opcoes) => {
    const id = opcoes.id
    if (!id) throw new Error('o serviço de terminais precisa do id do terminal')
    const p = criarProcessoRemoto(id, log)
    p.partirDe(0)
    processos.set(id, p)
    void (async () => {
      try {
        const c = await ligadaAgora()
        if (c.soNucleo) throw new Error(`o serviço de terminais vivo é de outra versão (protocolo ${c.ola.protocolo}); encerre os terminais dele para abrir novos`)
        const pedido = c.pedir<{ pid: number }>('abrir', { id, arquivo, argumentos, pasta: opcoes.cwd, env: opcoes.env, cols: opcoes.cols, rows: opcoes.rows })
        // Escritas e tamanhos pedidos antes vão depois do abrir, na mesma conexão: o serviço os recebe na ordem.
        p.ligar(c)
        p.definirPid((await pedido).pid)
      } catch (erro) {
        processos.delete(id)
        p.falhar(`[serviço de terminais] não consegui abrir: ${(erro as Error).message}`)
      }
    })()
    return p
  }

  return {
    spawn,
    /** O retrato de um terminal vivo no serviço e o processo remoto que segue a partir dele (Decisão 92). */
    async reanexar(id: string): Promise<Reanexo & { vivo: boolean; codigo: number | null }> {
      const c = await ligadaAgora()
      if (processos.has(id)) throw new Error('este terminal já está ligado ao app')
      const p = criarProcessoRemoto(id, log)
      processos.set(id, p)
      try {
        // A posição é marcada na leitura da resposta: os eventos que vêm logo atrás dela já contam a partir de `ate`.
        const r = await c.pedir<Retrato>('retrato', { id, acompanhar: true }, { tempoMs: LIMITE_DO_RETRATO_MS, aoChegar: (r) => p.partirDe(r.ate) })
        p.ligar(c)
        if (!r.vivo) {
          p.sair(r.codigo ?? -1)
          terminar(c, id)
        }
        return { id, processo: p, cols: r.cols, rows: r.rows, retrato: { texto: r.texto, ate: r.ate }, vivo: r.vivo, codigo: r.codigo }
      } catch (erro) {
        processos.delete(id)
        throw erro
      }
    },
    async listar(): Promise<TerminalNoServico[]> {
      const r = await (await ligadaAgora()).pedir<{ terminais: unknown }>('listar', {}, { tempoMs: LIMITE_DO_LISTAR_MS })
      return validarTerminais(r.terminais)
    },
    async esquecer(id: string): Promise<void> {
      await (await ligadaAgora()).pedir('esquecer', { id }, { tempoMs: LIMITE_DE_PEDIDO_MS })
    },
    async encerrar(id: string): Promise<void> {
      await (await ligadaAgora()).pedir('encerrar', { id }, { tempoMs: LIMITE_DE_PEDIDO_MS })
    },
    /** O mesmo serviço voltou a responder ("Tentar de novo" depois de perder o contato): refaz o retrato de cada terminal. */
    religar: (nova: Conexao): Promise<void> => religar(nova, 'tentar de novo'),
    /** Provou-se que o serviço se foi (ausente, ou outro serviço no lugar): os processos dele saem com -1. */
    cair,
    /** Encerra todos os terminais do serviço; responde quando saíram ou em 3 s (o pedido desiste em 5 s). */
    async encerrarTodos(): Promise<number> {
      const r = await (await ligadaAgora()).pedir<{ encerrados: number }>('encerrarTodos', {}, { tempoMs: 5_000 })
      return r.encerrados
    },
    /** Terminais deste app que rodam no serviço agora. */
    vivos: (): number => [...processos.values()].filter((p) => !p.saiu()).length,
    /**
     * Fecha a conexão de agora de propósito, sem reconectar e sem tocar nos processos (um serviço de outra versão cujos
     * terminais foram encerrados: sem cliente, ele sai sozinho). A próxima operação pede uma conexão nova.
     */
    soltar(): void {
      const c = ligada
      ligada = null
      c?.fechar()
    },
    /** O app está saindo: a conexão fecha sem os processos saírem. */
    fechar(): void {
      fechando = true
      ligada?.fechar()
      ligada = null
    }
  }
}

export type ClienteDoServico = ReturnType<typeof criarClienteDoServico>
