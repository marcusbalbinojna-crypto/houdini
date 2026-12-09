// A central do computer use no processo principal (DESIGN_COMPUTER_USE_NO_APP, item 9): junta a cópia do servidor, o
// `estado.json`, o selo e as ações; atende o canal (`comando: "computer"` e a linha `HoudiniComputer`) e as telas
// (Parar, atalhos, "Sempre permitir"). Na U1 o `aprovar` responde com a lista fixa; a U2 (cartão) e a U4 (Tarefas)
// estendem este ponto.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import type { AppAberto, AppPermitido, ComputerDaSessao, EstadoDoComputer, LinhaDeAcao, PedidoDeAprovacao, ResultadoDoSemprePermitir } from '@shared/computer'
import { chaveDoApp, conferirExecutavel, nomeDoExecutavel } from '../../../scripts/houdini-computer/travas.mjs'
import { LIMITE_DE_SEMPRE_PERMITIDOS, conferirSemprePermitido, validarSemprePermitidos } from '../preferencias'
import { type CaminhoProtegido, regrasDoComputer } from '../terminais/ganchos'
import type { Acoes } from './acoes'
import type { EstadoEmDisco } from './estadoEmDisco'
import type { PastaDoServidor } from './pasta'
import type { SeloDoApp } from './selo'

export const AVISO_PENDENTE = (nome: string): string => `Sempre permitir: ${nome} entrou fora do Houdini e espera sua confirmação`

export type DepsDaCentral = {
  pasta: PastaDoServidor
  estado: EstadoEmDisco
  selo: SeloDoApp
  acoes: Acoes
  /** O "Sempre permitir" das preferências (a fonte da lista, C6). */
  guarda: { semprePermitidos(): AppPermitido[]; salvarSemprePermitidos(lista: AppPermitido[]): boolean }
  /** Tabela "Caminhos protegidos" (Decisão 147), montada pelo `caminhosProtegidos` do `travas.mjs`. */
  protegidos: CaminhoProtegido[]
  /** O executável do app (R8: nunca entra no "Sempre permitir"). */
  appExe: string
  /** Os apps com janela aberta agora, para os Ajustes. Trocável nos testes. */
  listarAppsAbertos?: () => Promise<AppAberto[]>
  log(mensagem: string): void
  notificar(titulo: string, corpo: string): void
  /** Algo do retrato mudou (Parar, lista, pendentes): o motor recalcula. */
  aoMudar?(): void
  agora?: () => number
}

/** O que a sessão sabe do próprio computer use (vem do catálogo e do processo vivo). */
export type ComputerDoProcesso = { ligado: boolean; emVigor: boolean; naoSubiu: string | null }

/** Erro que volta ao servidor pelo canal como `{ ok: false, motivo }`. */
export class PedidoRecusado extends Error {}

export function criarCentral(deps: DepsDaCentral) {
  const agora = deps.agora ?? Date.now
  let pendentes: PedidoDeAprovacao[] = []
  let aberta = false
  const mudou = (): void => deps.aoMudar?.()

  const pedidoPendente = (app: AppPermitido): PedidoDeAprovacao => ({
    id: `A-${randomBytes(4).toString('hex')}`,
    tipo: 'fora-do-houdini',
    app: { ...app, caminho: null },
    chave: null,
    sessao: null,
    janela: null,
    ferramenta: null,
    desde: agora()
  })

  /**
   * Muda a lista com a ordem do selo (Decisão 151): tirar aperta, o selo vai antes; acrescentar afrouxa, vai depois.
   * A lista vai às preferências e ao espelho do `estado.json`.
   */
  async function gravarLista(nova: AppPermitido[]): Promise<boolean> {
    const antes = new Set(deps.guarda.semprePermitidos().map((a) => a.executavel))
    const afrouxa = nova.some((a) => !antes.has(a.executavel))
    const chaves = nova.map((a) => a.executavel)
    if (!afrouxa) await deps.selo.gravar({ semprePermitidos: chaves })
    const gravou = deps.guarda.salvarSemprePermitidos(nova)
    deps.estado.espelharSemprePermitidos(deps.guarda.semprePermitidos())
    if (afrouxa) await deps.selo.gravar({ semprePermitidos: chaves })
    mudou()
    return gravou
  }

  return {
    /**
     * Abertura do app (Decisão 151): o `estado.json` sai da memória e do selo; os apps do `orquestrador.json` fora do
     * selo viram pendências (notificadas uma a uma) e saem do arquivo, que fica com a lista adotada. Apaga as ações
     * com mais de 60 dias e as cópias velhas do servidor. `vivos`: os terminais vivos com computer use.
     */
    async abrir(vivos: string[], manterAcoes: ReadonlySet<string> = new Set()): Promise<void> {
      const doArquivo = deps.guarda.semprePermitidos()
      const r = await deps.estado.abrir({ vivos, semprePermitidosDoArquivo: doArquivo })
      if (r.pendentes.length || r.semprePermitidos.length !== doArquivo.length) deps.guarda.salvarSemprePermitidos(r.semprePermitidos)
      pendentes = r.pendentes.map(pedidoPendente)
      for (const p of r.pendentes) {
        deps.log(`computer use: ${p.executavel} estava no "Sempre permitir" sem estar no selo; espera a confirmação`)
        deps.notificar('Houdini', AVISO_PENDENTE(p.nome))
      }
      try {
        deps.acoes.limpar(manterAcoes)
        deps.pasta.limpar()
      } catch (erro) {
        deps.log(`computer use: a limpeza da abertura falhou (${(erro as Error).message})`)
      }
      deps.acoes.carregar(vivos)
      aberta = true
      mudou()
    },

    /** Por que a chave fica desabilitada agora (sem `node`, instalação alterada); nulo, pode ligar. */
    indisponivel: (): string | null => deps.pasta.indisponivel(),
    protegidos: (): CaminhoProtegido[] => deps.protegidos,
    /** A barreira 1 da Decisão 147, para o `negar` do `--settings` da sessão com computer use. */
    regras: (): string[] => regrasDoComputer(deps.protegidos),
    /** O `ORQ_APP_PROTEGIDOS` (separados por `;`), para a barreira 2 no gancho. */
    protegidosNoAmbiente: (): string => deps.protegidos.map((c) => c.caminho).join(';'),
    /** A cópia conferida e o `--mcp-config` conferido, a cada abertura e retomada (Decisão 152). */
    preparar: () => deps.pasta.preparar(),
    /** O SHA-256 que o build espera do gancho (o recalculado no dev); nulo com a instalação alterada. */
    esperadoDoGancho(): string | null {
      const c = deps.pasta.conferir()
      return 'esperado' in c ? c.esperado.gancho : null
    },
    /** A chave estava ligada e o computer use não subiu nesta abertura: log e notificação (Decisão 152). */
    naoSubiu(terminal: string, motivo: string): void {
      deps.log(`computer use: a sessão ${terminal} abriu sem o computer use (${motivo})`)
      deps.notificar('Houdini', `O computer use não subiu nesta sessão: ${motivo}`)
    },

    /**
     * `comando: "computer"` vindo do servidor pelo canal (Decisão 128). `estado`: o hash do último `estado.json`
     * gravado pelo app (nulo antes da abertura: o servidor não afrouxa). `aprovar`: na U1, só a lista fixa.
     */
    async atender(terminal: string, mensagem: Record<string, unknown>): Promise<unknown> {
      const pedido = mensagem.pedido
      if (pedido === 'estado') return { hash: aberta ? deps.estado.hash() : null }
      if (pedido === 'aprovar') {
        const aprovados = deps.guarda.semprePermitidos().map((a) => a.executavel)
        if (deps.estado.parado(terminal)) return { decisao: 'parado', aprovados }
        const app = (mensagem.app ?? {}) as Record<string, unknown>
        const executavel = nomeDoExecutavel(app.executavel)
        if (conferirExecutavel({ executavel }, { appExe: deps.appExe })) return { decisao: 'negado-fixo', aprovados }
        const chave = chaveDoApp(executavel, typeof mensagem.janela === 'string' ? mensagem.janela : '')
        return { decisao: aprovados.includes(chave) ? 'permitido' : 'fora-da-lista', aprovados }
      }
      throw new PedidoRecusado(`pedido do computer use que este Houdini não conhece: ${String(pedido)}`)
    },

    /** A linha `HoudiniComputer` (Decisão 135): entra uma vez por `n` e vai à tela pelo evento `computer.acao`. */
    linha: (terminal: string, linha: unknown): LinhaDeAcao | null => deps.acoes.receber(terminal, linha),

    /** O `Sessao.computer` do retrato. */
    daSessao(terminal: string, p: ComputerDoProcesso): ComputerDaSessao {
      const r = deps.acoes.resumo(terminal)
      return { ligado: p.ligado, emVigor: p.emVigor, naoSubiu: p.naoSubiu, parado: deps.estado.parado(terminal), atalhos: deps.estado.atalhos(terminal), contagem: r.contagem, ultima: r.ultima }
    },

    /** O `Estado.computer` do retrato. */
    retrato: (): EstadoDoComputer => ({
      indisponivel: deps.pasta.indisponivel(),
      pararTudo: deps.estado.pararTudo(),
      semprePermitidos: deps.guarda.semprePermitidos(),
      pendentes
    }),

    acoes: (terminal: string): LinhaDeAcao[] => deps.acoes.lista(terminal),

    async parar(terminal: string): Promise<void> {
      await deps.estado.parar(terminal)
      deps.log(`computer use: ${terminal} parado`)
      mudou()
    },
    async retomar(terminal: string): Promise<void> {
      await deps.estado.retomar(terminal)
      deps.log(`computer use: ${terminal} retomado`)
      mudou()
    },
    /** "Parar o computer use" da bandeja: todas as sessões, inclusive as que abrirem depois, até retomar. */
    async mudarPararTudo(ligado: boolean): Promise<void> {
      await deps.estado.mudarPararTudo(ligado)
      deps.log(`computer use: ${ligado ? 'parado em todas as sessões' : 'retomado em todas as sessões'}`)
      mudou()
    },
    mudarAtalhos(terminal: string, ligado: boolean): void {
      deps.estado.mudarAtalhos(terminal, ligado)
      mudou()
    },
    /** Sessão encerrada: sai de `parados` e de `atalhos` (R4). */
    async encerrou(terminal: string): Promise<void> {
      await deps.estado.encerrou(terminal)
    },

    /** Troca a lista "Sempre permitir" pela dos Ajustes. Recusa a lista inteira se um app não pode entrar. */
    async salvarSemprePermitidos(lista: unknown): Promise<ResultadoDoSemprePermitir> {
      const atual = deps.guarda.semprePermitidos()
      if (!Array.isArray(lista)) return { ok: false, motivo: 'lista estranha', lista: atual }
      const pedidas = new Set<string>()
      for (const item of lista) {
        const r = conferirSemprePermitido((item as Record<string, unknown> | null)?.executavel, deps.appExe)
        if (r.motivo !== null) return { ok: false, motivo: r.motivo, lista: atual }
        pedidas.add(r.chave)
      }
      if (pedidas.size > LIMITE_DE_SEMPRE_PERMITIDOS) return { ok: false, motivo: `a lista passa de ${LIMITE_DE_SEMPRE_PERMITIDOS} apps`, lista: atual }
      const nova = validarSemprePermitidos(lista, deps.appExe)
      // Um app que estava pendente e entrou pela lista deixa de ser pendência.
      const chaves = new Set(nova.map((a) => a.executavel))
      pendentes = pendentes.filter((p) => !chaves.has(p.app.executavel))
      const gravou = await gravarLista(nova)
      return gravou ? { ok: true, motivo: null, lista: deps.guarda.semprePermitidos() } : { ok: false, motivo: 'não consegui gravar o orquestrador.json', lista: deps.guarda.semprePermitidos() }
    },

    /** "Permitir sempre" ou "Descartar" de um app que entrou fora do Houdini (Decisão 151). */
    async responderPendente(id: string, permitir: boolean): Promise<ResultadoDoSemprePermitir> {
      const pedido = pendentes.find((p) => p.id === id)
      if (!pedido) return { ok: false, motivo: 'essa pendência não existe mais', lista: deps.guarda.semprePermitidos() }
      pendentes = pendentes.filter((p) => p.id !== id)
      if (!permitir) {
        deps.log(`computer use: ${pedido.app.executavel} descartado do "Sempre permitir"`)
        mudou()
        return { ok: true, motivo: null, lista: deps.guarda.semprePermitidos() }
      }
      const { executavel, nome } = pedido.app
      const atual = deps.guarda.semprePermitidos()
      const nova = atual.some((a) => a.executavel === executavel) ? atual : [...atual, { executavel, nome }]
      const recusa = conferirSemprePermitido(executavel, deps.appExe).motivo
      if (recusa) {
        mudou()
        return { ok: false, motivo: recusa, lista: atual }
      }
      const gravou = await gravarLista(nova)
      deps.log(`computer use: ${executavel} confirmado no "Sempre permitir"`)
      return { ok: gravou, motivo: gravou ? null : 'não consegui gravar o orquestrador.json', lista: deps.guarda.semprePermitidos() }
    },

    /** Os apps com janela aberta, sem os que nunca podem entrar (lista negada e protegidos), para os Ajustes. */
    async appsAbertos(): Promise<AppAberto[]> {
      const lista = await (deps.listarAppsAbertos ?? listarAppsAbertosPeloWindows)()
      const vistos = new Set<string>()
      const saida: AppAberto[] = []
      for (const a of lista) {
        const nome = nomeDoExecutavel(a.executavel)
        if (!nome || conferirExecutavel({ executavel: nome }, { appExe: deps.appExe })) continue
        // O cliente remoto entra com o título da janela (`mstsc|título`); os outros, pelo executável.
        const chave = chaveDoApp(nome, a.titulo)
        if (vistos.has(chave)) continue
        vistos.add(chave)
        saida.push({ ...a, executavel: chave })
      }
      return saida
    },

    fechar(): void {
      deps.estado.fechar()
    }
  }
}

export type CentralDoComputer = ReturnType<typeof criarCentral>

/**
 * Os processos com janela principal (`Get-Process` com `MainWindowHandle`), só leitura. O runtime do servidor tem o
 * `list_apps`, mas ele roda dentro de uma sessão; os Ajustes precisam da lista sem sessão nenhuma.
 */
export function listarAppsAbertosPeloWindows(): Promise<AppAberto[]> {
  const script =
    "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [pscustomobject]@{ e = $_.ProcessName; n = $_.Description; t = $_.MainWindowTitle } } | ConvertTo-Json -Compress"
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15_000, maxBuffer: 4 * 1024 * 1024 }, (erro, saida) => {
      if (erro) return resolve([])
      try {
        const valor = JSON.parse(String(saida).trim() || '[]')
        const itens = (Array.isArray(valor) ? valor : [valor]) as { e?: unknown; n?: unknown; t?: unknown }[]
        resolve(
          itens
            .filter((i) => typeof i?.e === 'string')
            .map((i) => ({
              executavel: nomeDoExecutavel(i.e),
              nome: typeof i.n === 'string' && i.n.trim() ? i.n.trim().slice(0, 80) : String(i.e),
              titulo: typeof i.t === 'string' ? i.t.slice(0, 200) : ''
            }))
            .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
        )
      } catch {
        resolve([])
      }
    })
  })
}
