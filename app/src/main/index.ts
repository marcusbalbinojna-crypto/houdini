// Janela, ciclo de vida e ligação entre motor, ponte e notificações. Sobe ou adota o serviço de terminais (Decisões
// 87 a 102): os agentes rodam nele e sobrevivem ao app; a saída passa por `saida.ts`.
import { writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { BrowserWindow, Notification, app, dialog, shell } from 'electron'
import * as pty from 'node-pty'
import type { EstadoDoServico, Navegacao } from '@shared/protocolo'
import { pastaBaseDoServico, pastaDaGeracao } from '../servico/endereco'
import type { TerminalNoServico, VivoJson } from '../servico/protocolo'
import type { Aviso } from './avisos'
import { criarBandeja } from './bandeja'
import { type Motor, criarMotor } from './estado'
import { type Catalogo, criarCatalogo } from './terminais/catalogo'
import { gravarSettings, gravarSettingsDaGeracao, localizarNode, settingsDaGeracao } from './terminais/ganchos'
import { type Spawn, localizarAgente } from './terminais/gerente'
import { criarCatalogoDeModelos } from './terminais/modelosDosAgentes'
import { criarDaemon } from './terminais/segundoPlano'
import { type ConferenciaDoServico, type ServicoDasSessoes, type SessoesDoApp, criarSessoesDoApp } from './terminais/sessoesDoApp'
import { type ClienteDoServico, type Conexao, criarClienteDoServico } from './terminais/servico/cliente'
import { type Fontes, apagarVivo, encerrarAForca, geracaoDe, podarBasesOrfas, situacaoDoServico, subir } from './terminais/servico/lancador'
import { executarProcesso } from './terminais/titulos'
import { comandoCurto } from './comandoCurto'
import { registrarPonte } from './ipc'
import { criarCli } from './orca/cli'
import { criarCompletador } from './orca/transcricao'
import { type OndeRodam, criarGuarda } from './preferencias'
import { criarSaida } from './saida'
import { type ServicoDeUso, criarServicoDeUso } from './uso/servico'
import { criarThreadDeLeitura } from './uso/thread'

// Instalado, a skill orq vai em resources/plugin/skill/orq (extraResources do electron-builder.yml).
const raizDoRepo = process.env.ORQ_REPO || (app.isPackaged ? process.resourcesPath : resolve(app.getAppPath(), '..'))
/** Instalado, o que roda fora do Electron fica em app.asar.unpacked; em desenvolvimento, é a pasta `app/`. */
const pastaDesempacotada = app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked')
/** Os scripts de gancho rodam no node do sistema, que não lê o asar: instalado, eles ficam em app.asar.unpacked. */
const pastaDosScripts = join(pastaDesempacotada, 'scripts')

/** De onde a pasta da geração é montada (Decisão 88): o executável do app e o que vai fora do asar. */
const fontesDoServico = (): Fontes => ({
  executavel: process.execPath,
  servico: join(pastaDesempacotada, 'out', 'servico', 'servico.cjs'),
  nodePty: join(pastaDesempacotada, 'node_modules', 'node-pty'),
  scripts: pastaDosScripts,
  versaoDoElectron: process.versions.electron
})

/**
 * Segunda instância (outro clique no atalho, ou o Houdini com o `npm run dev` aberto: os dois usam a mesma pasta de
 * dados): sai sem fazer nada. O `app.quit()` antes do ready não impede o `whenReady` de rodar (visto em teste), e ela
 * leria o mesmo catálogo e retomaria as sessões vivas da primeira.
 */
const primeiraInstancia = app.requestSingleInstanceLock()
if (!primeiraInstancia) app.quit()

let janela: BrowserWindow | null = null
let primeiroRetrato = false
const notificacoes = new Set<Notification>()

function criarJanela(guarda: ReturnType<typeof criarGuarda>): BrowserWindow {
  const salva = guarda.janela()
  const nova = new BrowserWindow({
    x: salva.x,
    y: salva.y,
    width: salva.width,
    height: salva.height,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Houdini',
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })
  // Sem o menu padrão do Electron: o Alt > File > Exit dele sairia sem a pergunta do "Sair" da bandeja.
  nova.setMenu(null)
  if (salva.maximizada) nova.maximize()
  nova.once('ready-to-show', () => nova.show())

  const guardarJanela = () => {
    if (nova.isDestroyed() || nova.isMinimized()) return
    const { x, y, width, height } = nova.getNormalBounds()
    guarda.salvarJanela({ x, y, width, height, maximizada: nova.isMaximized() })
  }
  nova.on('resize', guardarJanela)
  nova.on('move', guardarJanela)
  nova.on('close', guardarJanela)

  // Nada navega dentro da janela: links de texto de agente abrem fora, e só http/https.
  nova.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  nova.webContents.on('will-navigate', (evento, url) => {
    if (url !== nova.webContents.getURL()) evento.preventDefault()
  })

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void nova.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void nova.loadFile(join(__dirname, '../renderer/index.html'))
  return nova
}

function navegar(navegacao: Navegacao): void {
  if (!janela || janela.isDestroyed()) return
  if (janela.isMinimized()) janela.restore()
  janela.show()
  janela.focus()
  janela.webContents.send('navegar', navegacao)
}

function notificar(aviso: Aviso): void {
  if (!Notification.isSupported()) return
  const notificacao = new Notification({ title: aviso.titulo, body: aviso.corpo, silent: true })
  notificacoes.add(notificacao)
  notificacao.on('click', () => {
    notificacoes.delete(notificacao)
    // Sem a sessão do orquestrador ligada, a decisão é respondida pelo Fluxo da task.
    navegar(aviso.sessao ? { tela: 'conversas', sessao: aviso.sessao, task: aviso.task } : { tela: 'fluxo', sessao: null, task: aviso.task })
  })
  notificacao.on('close', () => notificacoes.delete(notificacao))
  notificacao.show()
}

/** Teste visual (só com ORQ_CAPTURA): grava a imagem da janela depois da espera e fecha o app. */
function capturarESair(alvo: BrowserWindow, arquivo: string, esperaMs: number, motor: Motor): void {
  // ORQ_CAPTURA_NOVA="<nome do projeto>|<pedido>": abre uma conversa no app e mostra o terminal dela na captura.
  if (process.env.ORQ_CAPTURA_NOVA) {
    const [nome, pedido] = process.env.ORQ_CAPTURA_NOVA.split('|')
    setTimeout(async () => {
      try {
        const projeto = motor.projetos().find((p) => p.nome === nome)
        if (!projeto) throw new Error(`projeto ${nome} não encontrado`)
        const { sessao } = await motor.novaConversa(projeto.id, pedido)
        alvo.webContents.send('navegar', { tela: 'conversas', sessao: sessao ?? null, task: null })
      } catch (erro) {
        console.error(`[orquestrador] captura: ${(erro as Error).message}`)
      }
    }, 2500)
  }
  if (process.env.ORQ_CAPTURA_NAV) {
    const navegacao = JSON.parse(process.env.ORQ_CAPTURA_NAV) as Navegacao
    setTimeout(() => alvo.webContents.send('navegar', navegacao), Math.max(1500, esperaMs / 3))
  }
  setTimeout(async () => {
    try {
      const imagem = await alvo.webContents.capturePage()
      writeFileSync(arquivo, imagem.toPNG())
      console.log(`[orquestrador] captura gravada em ${arquivo}`)
    } catch (erro) {
      console.error(`[orquestrador] captura falhou: ${(erro as Error).message}`)
    } finally {
      app.quit()
    }
  }, esperaMs)
}

/** "Adicionar pasta" (Decisão 24): o seletor nativo do Windows, preso à janela. Nulo quando cancelado. */
async function escolherPasta(): Promise<string | null> {
  const opcoes: Electron.OpenDialogOptions = { title: 'Adicionar pasta ao Houdini', properties: ['openDirectory'] }
  const { canceled, filePaths } = janela && !janela.isDestroyed() ? await dialog.showOpenDialog(janela, opcoes) : await dialog.showOpenDialog(opcoes)
  return canceled ? null : (filePaths[0] ?? null)
}

/**
 * Terminais do app: canal, ganchos, statusline, catálogo. Sem node para rodar o gancho, o estado vem da tela e as
 * sessões ficam sem statusline (a cota do Claude diz "o app não achou o node").
 */
/** Modelos do Codex e do agy instalados, lidos ao abrir um worker deles e guardados por 10 min. */
const modelosDosAgentes = criarCatalogoDeModelos({ comando: comandoCurto, localizar: localizarAgente })

/** O serviço de terminais como as sessões o recebem: o cliente, onde rodam os terminais novos e a conferência. */
type ServicoParaAsSessoes = { servico: ServicoDasSessoes; ondeRodam: () => OndeRodam; conferencia: ConferenciaDoServico }

async function criarTerminais(guarda: ReturnType<typeof criarGuarda>, motor: () => Motor, catalogo: Catalogo, node: string | null, uso: ServicoDeUso, servico: ServicoParaAsSessoes) {
  const dados = app.getPath('userData')
  const gancho = join(pastaDosScripts, 'gancho.cjs')
  const statusline = join(pastaDosScripts, 'statusline.cjs')
  // Só para os terminais dentro do app (modo "app"); os do serviço usam o --settings da geração (Decisão 97).
  const settings = node ? gravarSettings(join(dados, 'ganchos.json'), node, gancho, statusline) : null
  if (!node) console.log('[orquestrador] node não encontrado no PATH: o estado das sessões do app virá da tela')
  return criarSessoesDoApp({
    spawn: pty.spawn as unknown as Spawn,
    catalogo,
    settings,
    servico: servico.servico,
    ondeRodam: servico.ondeRodam,
    conferencia: servico.conferencia,
    aoStatusline: (terminal, _claudeSessionId, conta, dadosDaStatusline) => uso.lerStatusline(conta, dadosDaStatusline, terminal),
    aoParar: (claudeSessionId) => uso.marcar(claudeSessionId),
    emitirDados: (sessao, dados) => janela?.webContents.send('terminal.dados', { sessao, dados }),
    aoMudar: () => motor().marcarApp(),
    projeto: (id) => motor().projetos().find((p) => p.id === id),
    vinculoDoTerminal: (terminal, task) => motor().vinculoDoTerminal(terminal, task),
    registrarEvento: (caminho, task, evento) => motor().registrarEvento(caminho, task, evento),
    guardarAviso: (caminho, task, aviso) => motor().guardarAviso(caminho, task, aviso),
    aoGravarRegistro: () => motor().marcarRegistro(),
    // Segundo plano do Claude Code (D-002): o job em ~/.claude/jobs, o `claude agents --json` e o `claude stop`.
    daemon: criarDaemon({ claude: () => localizarAgente('claude') }),
    // O /bg avisa na hora, com a janela em foco ou não (D-005): o painel da task também mostra.
    notificar: ({ titulo, corpo, sessao }) => notificar({ chave: `segundo-plano/${sessao}/${Date.now()}`, tipo: 'segundo-plano', titulo, corpo, sessao, task: null }),
    argumentosExtras: () => guarda.terminal().argumentosDoAgente,
    limiteDeWorkers: () => guarda.terminal().limiteDeWorkers,
    executarTitulo: executarProcesso,
    catalogoDeModelos: (agente) => modelosDosAgentes.de(agente),
    // Log de cada agy aberto pelo app: dele sai o id da conversa para retomar depois de reiniciar.
    logsDoAgy: join(dados, 'agy'),
    log: (mensagem) => console.log(`[orquestrador] ${mensagem}`)
  })
}

/** Caixa nativa presa à janela (Decisão 102): as situações que param o app e pedem escolha. Devolve o botão. */
async function perguntar(opcoes: { tipo: 'warning' | 'error' | 'question'; mensagem: string; detalhe: string; botoes: string[] }): Promise<number> {
  const o: Electron.MessageBoxOptions = { type: opcoes.tipo, title: 'Houdini', message: opcoes.mensagem, detail: opcoes.detalhe.slice(0, 2_000), buttons: opcoes.botoes, defaultId: 0, cancelId: 0, noLink: true }
  const { response } = janela && !janela.isDestroyed() ? await dialog.showMessageBox(janela, o) : await dialog.showMessageBox(o)
  return response
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** O processo existe? (sinal 0: só confere). */
function pidVivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (erro) {
    return (erro as NodeJS.ErrnoException).code === 'EPERM'
  }
}

app.whenReady().then(async () => {
  if (!primeiraInstancia) return
  app.setAppUserModelId(app.isPackaged ? 'com.marcus.houdini' : process.execPath)
  const guarda = criarGuarda(app.getPath('userData'))
  let terminais: SessoesDoApp | null = null
  let motorCriado: Motor | null = null
  const catalogo = criarCatalogo(join(app.getPath('userData'), 'sessoes.json'))
  const node = localizarNode()
  const log = (mensagem: string) => console.log(`[orquestrador] ${mensagem}`)

  // ---- serviço de terminais (Decisões 87 a 102) ----
  const dados = app.getPath('userData')
  const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  const base = pastaBaseDoServico(localAppData, dados)
  const fontes = fontesDoServico()
  let geracaoDoApp: string | null = null
  try {
    geracaoDoApp = geracaoDe(fontes)
  } catch (erro) {
    log(`serviço de terminais: sem a geração deste build (${(erro as Error).message}); o serviço não foi construído?`)
  }
  /** "Usar os terminais dentro do app nesta execução" (caixa da Decisão 102): vale até o app fechar, sem mudar a preferência. */
  let nestaExecucao: OndeRodam | null = null
  const ondeRodam = (): OndeRodam => nestaExecucao ?? guarda.terminal().ondeRodam
  const servico: Omit<EstadoDoServico, 'modo' | 'vivos' | 'orfaos'> = { situacao: 'ausente', motivo: null, geracao: null, geracaoDoApp, anterior: false }
  /** A pasta da geração do serviço vivo (onde ficam os scripts e o --settings dos terminais dele). */
  let pastaDoServico: string | null = null
  let identidade: { pid: number; iniciadoEm: number } | null = null
  let conexaoAtual: Promise<Conexao> | null = null
  let vivoInalcancavel: VivoJson | null = null
  let avisandoIndisponivel = false

  function mudarServico(mudanca: Partial<typeof servico>): void {
    Object.assign(servico, mudanca)
    motorCriado?.marcarApp()
  }

  /** O app passa a falar com este serviço (de qualquer geração, Decisão 90). */
  function adotar(c: Conexao): void {
    identidade = { pid: c.ola.servico.pid, iniciadoEm: c.ola.servico.iniciadoEm }
    pastaDoServico = c.ola.servico.pasta || (geracaoDoApp ? pastaDaGeracao(base, geracaoDoApp) : null)
    // O --settings dos terminais novos existe antes de o primeiro `abrir` sair (Decisão 97).
    if (!c.soNucleo && node && pastaDoServico) {
      try {
        gravarSettingsDaGeracao(pastaDoServico, node)
      } catch (erro) {
        log(`serviço de terminais: não gravei o --settings da geração (${(erro as Error).message})`)
      }
    }
    mudarServico({
      situacao: c.soNucleo ? 'outra-versao' : 'ligado',
      motivo: c.soNucleo ? `o serviço vivo é do protocolo ${c.ola.protocolo}: o app só consegue listar e encerrar os terminais dele` : null,
      geracao: c.ola.servico.geracao,
      anterior: Boolean(geracaoDoApp) && c.ola.servico.geracao !== geracaoDoApp
    })
  }

  /** Guarda a conexão de agora; se ela falhar, a próxima operação tenta de novo. */
  function usarConexao(p: Promise<Conexao>): Promise<Conexao> {
    conexaoAtual = p
    p.catch(() => {
      if (conexaoAtual === p) conexaoAtual = null
    })
    return p
  }

  /** Sobe um serviço da geração do app: só com o serviço comprovadamente ausente (Decisão 94). */
  async function subirServico(): Promise<Conexao> {
    if (!geracaoDoApp) throw new Error('o serviço de terminais não foi construído com o app (out/servico/servico.cjs); rode "npm run build"')
    mudarServico({ situacao: 'subindo', motivo: null })
    void podarBasesOrfas(join(localAppData, 'Houdini', 'servico'), base)
    try {
      const r = await subir({ dados, base, fontes, pastaInstalada: dirname(process.execPath), log })
      adotar(r.conexao)
      log(`serviço de terminais: no ar (pid ${r.conexao.ola.servico.pid}, geração ${r.geracao})`)
      return r.conexao
    } catch (erro) {
      mudarServico({ situacao: 'indisponivel', motivo: (erro as Error).message })
      if (!avisandoIndisponivel && !process.env.ORQ_CAPTURA) void caixaDeIndisponivel()
      throw erro
    }
  }

  /**
   * A conexão que o cliente usa: a de agora; sem nenhuma, sobe um serviço. Nunca sobe por cima de um serviço vivo com
   * o qual o app não fala: aí a abertura do terminal falha com o motivo (Decisão 102).
   */
  function conexao(): Promise<Conexao> {
    if (conexaoAtual) return conexaoAtual
    if (servico.situacao === 'inalcancavel') return Promise.reject(new Error(servico.motivo ?? 'há um serviço de terminais vivo com o qual o app não consegue falar'))
    return usarConexao(subirServico())
  }

  /** A conexão caiu: o mesmo serviço (mesmo PID e mesma subida) responde de novo? */
  async function reconectarAoMesmo(motivo: 'caiu' | 'substituido'): Promise<Conexao | null> {
    if (motivo === 'substituido') await pausa(1_000)
    for (let i = 0; i < 10; i += 1) {
      const p = await situacaoDoServico(dados)
      if (p.situacao === 'ligado' || p.situacao === 'nucleo') {
        const s = p.conexao.ola.servico
        if (p.situacao === 'ligado' && identidade && s.pid === identidade.pid && s.iniciadoEm === identidade.iniciadoEm) return p.conexao
        // Outro serviço: os processos deste app se foram com o antigo.
        p.conexao.fechar()
        return null
      }
      if (p.situacao === 'ausente') return null
      await pausa(300)
    }
    return null
  }

  const cliente: ClienteDoServico = criarClienteDoServico({
    conexao,
    reconectar: (motivo) => {
      const tentativa = reconectarAoMesmo(motivo)
      usarConexao(
        tentativa.then((c) => {
          if (!c) throw new Error('o serviço de terminais caiu')
          return c
        })
      )
      return tentativa
    },
    // O serviço caiu com o app aberto: as sessões dele ficam encerradas com o motivo; o Retomar sobe um novo.
    aoCair: (ids) => {
      identidade = null
      pastaDoServico = null
      mudarServico({ situacao: 'ausente', motivo: 'o serviço de terminais caiu', geracao: null, anterior: false })
      terminais?.aoCairOServico(ids)
    },
    log
  })

  async function caixaDeIndisponivel(): Promise<void> {
    avisandoIndisponivel = true
    const r = await perguntar({
      tipo: 'error',
      mensagem: 'O serviço de terminais não subiu.',
      detalhe: `${servico.motivo ?? ''}\n\nEnquanto isso, os terminais novos não abrem. Nada passa a rodar dentro do app sem você escolher.`,
      botoes: ['Tentar de novo', 'Usar os terminais dentro do app nesta execução']
    })
    avisandoIndisponivel = false
    if (r === 1) {
      nestaExecucao = 'app'
      mudarServico({})
    } else void conexao().catch(() => undefined)
  }

  /** Volta a procurar o serviço e refaz a conferência ("Tentar de novo", depois de encerrar um serviço). */
  async function procurarDeNovo(): Promise<void> {
    const p = await situacaoDoServico(dados)
    if (p.situacao === 'ligado' || p.situacao === 'nucleo') {
      adotar(p.conexao)
      usarConexao(Promise.resolve(p.conexao))
      await terminais?.conferirServico({ situacao: p.situacao, lista: await cliente.listar() })
    } else if (p.situacao === 'ausente') {
      mudarServico({ situacao: 'ausente', motivo: null, geracao: null, anterior: false })
      await terminais?.conferirServico({ situacao: 'ausente', lista: [] })
      if (ondeRodam() === 'servico') void conexao().catch(() => undefined)
    } else {
      vivoInalcancavel = p.vivo
      mudarServico({ situacao: 'inalcancavel', motivo: p.motivo })
      await terminais?.conferirServico({ situacao: 'inalcancavel', lista: [] })
    }
    void terminais?.retomarOQueEstavaAberto().catch((erro) => log(`retomada: ${(erro as Error).message}`))
    await caixasDoServico()
  }

  async function caixaDeInalcancavel(recusou: string | null = null): Promise<void> {
    const r = await perguntar({
      tipo: 'warning',
      mensagem: 'Há um serviço de terminais vivo com o qual o app não consegue falar; as sessões dele não foram retomadas.',
      detalhe: [servico.motivo, recusou].filter(Boolean).join('\n\n'),
      botoes: ['Tentar de novo', 'Encerrar o serviço à força e retomar']
    })
    if (r === 0 || !vivoInalcancavel) return procurarDeNovo()
    const vivo = vivoInalcancavel
    if (!(await encerrarAForca(dados, vivo))) {
      if (pidVivo(vivo.pid)) return caixaDeInalcancavel(`O PID ${vivo.pid} do vivo.json não é o serviço de terminais desta pasta de dados; nada foi encerrado.`)
    }
    // Os terminais dele fecham junto (A-S11); sem o processo, o serviço está ausente.
    for (let i = 0; i < 50 && pidVivo(vivo.pid); i += 1) await pausa(200)
    await apagarVivo(dados)
    return procurarDeNovo()
  }

  async function caixaDeOutraVersao(): Promise<void> {
    const r = await perguntar({
      tipo: 'warning',
      mensagem: 'O serviço de terminais vivo é de outra versão do Houdini.',
      detalhe:
        'O app só consegue listar e encerrar os terminais dele. As sessões que rodam lá seguem vivas, não foram reanexadas nem retomadas, e os terminais novos não abrem no serviço enquanto ele estiver vivo. Encerrar fecha os terminais dele; depois as sessões voltam por --resume.',
      botoes: ['Encerrar os terminais do serviço antigo', 'Deixar']
    })
    if (r !== 0) return
    const antigo = identidade
    try {
      await cliente.encerrarTodos()
    } catch (erro) {
      log(`serviço antigo: encerrarTodos falhou (${(erro as Error).message})`)
    }
    // Sem cliente, o serviço antigo sai sozinho em até 60 s; só então este sobe o dele (um vivo por vez).
    cliente.soltar()
    conexaoAtual = null
    mudarServico({ motivo: 'terminais do serviço antigo encerrados; esperando ele sair (até 60 s)' })
    for (let i = 0; i < 90 && antigo && pidVivo(antigo.pid); i += 1) await pausa(1_000)
    return procurarDeNovo()
  }

  async function caixaDeOrfaos(ids: string[]): Promise<void> {
    const r = await perguntar({
      tipo: 'question',
      mensagem: `${ids.length} ${ids.length === 1 ? 'terminal vivo' : 'terminais vivos'} no serviço sem sessão no catálogo.`,
      detalhe: 'Eles seguem rodando (e gastando cota), mas o app não tem como mostrá-los: o catálogo de sessões não os conhece. Encerrar fecha esses processos.',
      botoes: ['Encerrar', 'Deixar']
    })
    if (r !== 0) return
    for (const id of ids) {
      try {
        await cliente.encerrar(id)
        for (let i = 0; i < 15; i += 1) {
          const t = (await cliente.listar()).find((x) => x.id === id)
          if (!t) break
          if (!t.vivo) {
            await cliente.esquecer(id)
            break
          }
          await pausa(200)
        }
      } catch (erro) {
        log(`órfão ${id}: ${(erro as Error).message}`)
      }
    }
    await terminais?.conferirServico({ situacao: 'ligado', lista: await cliente.listar().catch((): TerminalNoServico[] => []) })
  }

  /** As caixas da Decisão 102 que dependem do que a conferência achou. */
  async function caixasDoServico(): Promise<void> {
    if (process.env.ORQ_CAPTURA) return
    if (servico.situacao === 'inalcancavel') return caixaDeInalcancavel()
    if (servico.situacao === 'outra-versao') return caixaDeOutraVersao()
    const orfaos = terminais?.plano()?.orfaos ?? []
    if (orfaos.length && servico.situacao === 'ligado') return caixaDeOrfaos(orfaos)
  }

  // Ao abrir: procura o serviço desta pasta de dados (mesmo com a preferência "app"), antes das sessões e de qualquer
  // retomada. Vivo, é adotado; ausente (provado), sobe em segundo plano se a preferência é o serviço.
  let conferencia: ConferenciaDoServico = { situacao: 'ausente', lista: [] }
  try {
    const p = await situacaoDoServico(dados)
    if (p.situacao === 'ligado' || p.situacao === 'nucleo') {
      adotar(p.conexao)
      usarConexao(Promise.resolve(p.conexao))
      conferencia = { situacao: p.situacao, lista: await cliente.listar() }
      log(`serviço de terminais: adotado (pid ${p.conexao.ola.servico.pid}, geração ${p.conexao.ola.servico.geracao}${servico.anterior ? ', anterior a este build' : ''}), ${conferencia.lista.length} terminal(is)`)
    } else if (p.situacao === 'inalcancavel') {
      vivoInalcancavel = p.vivo
      mudarServico({ situacao: 'inalcancavel', motivo: p.motivo })
      conferencia = { situacao: 'inalcancavel', lista: [] }
    } else if (ondeRodam() === 'servico') void conexao().catch(() => undefined)
  } catch (erro) {
    // Na dúvida, nada é retomado.
    mudarServico({ situacao: 'inalcancavel', motivo: `não consegui conferir o serviço de terminais: ${(erro as Error).message}` })
    conferencia = { situacao: 'inalcancavel', lista: [] }
  }
  const servicoDasSessoes: ServicoDasSessoes = {
    spawn: cliente.spawn,
    // O --settings da geração do serviço vivo; subindo, o da geração deste build (gravado antes do primeiro `abrir`).
    settings: () => {
      const pasta = pastaDoServico ?? (geracaoDoApp ? pastaDaGeracao(base, geracaoDoApp) : null)
      return node && pasta ? settingsDaGeracao(pasta, node).arquivo : null
    },
    reanexar: (id) => cliente.reanexar(id),
    esquecer: (id) => cliente.esquecer(id)
  }
  const saida = criarSaida({
    terminais: () => terminais,
    // Só com um serviço conectado: sair nunca sobe um serviço para encerrá-lo.
    servico: () => (conexaoAtual && (servico.situacao === 'ligado' || servico.situacao === 'outra-versao') ? cliente : null),
    sairDoApp: () => app.quit(),
    relancar: () => app.relaunch(),
    log
  })
  // Tracker de uso (frente 6): lê transcrições e arquivos de sessão do Codex numa thread; nada de rede (M14), salvo a
  // semana do Fable em /api/oauth/usage a cada 15 min (D-003) e a cota do agy pelo próprio CLI.
  const thread = criarThreadDeLeitura(log)
  const uso = criarServicoDeUso({
    arquivo: join(app.getPath('userData'), 'uso.json'),
    projetos: () => motorCriado?.projetos() ?? [],
    catalogo: () => catalogo.lista(),
    ler: (pedidos) => thread.ler(pedidos),
    semNode: !node,
    fable: { buscar: (url, init) => fetch(url, init) },
    // Cota do Antigravity: `agy --version` e `agy -p /usage` a cada 15 min, como o Orca (exceção ao M14, ver servico.ts).
    agy: { comando: comandoCurto, localizar: () => localizarAgente('agy') },
    log
  })
  const motor = criarMotor({
    app: () => terminais,
    uso,
    orca: criarCli(),
    raizDoRepo,
    janelaVisivel: () => Boolean(janela && !janela.isDestroyed() && janela.isVisible() && !janela.isMinimized()),
    janelaEmFoco: () => Boolean(janela && !janela.isDestroyed() && janela.isFocused()),
    emitirEstado: (estado) => {
      if (!primeiroRetrato && estado.orca.aberto) {
        primeiroRetrato = true
        console.log(`[orquestrador] primeiro retrato com o Orca em ${Math.round(performance.now())} ms (${estado.sessoes.length} sessões)`)
      }
      janela?.webContents.send('estado', estado)
    },
    emitirConversa: (conversa) => janela?.webContents.send('conversa', conversa),
    notificar,
    completarConversa: criarCompletador(),
    projetosGuardados: { ler: guarda.projetos, gravar: guarda.salvarProjetos },
    removidosGuardados: { ler: guarda.removidos, gravar: guarda.salvarRemovidos },
    trazidasGuardadas: { ler: guarda.trazidas, gravar: guarda.salvarTrazidas },
    escolherPasta,
    // Para a tela (S1): onde os terminais rodam, a situação e a geração do serviço; a U4 monta o aviso em cima disso.
    servico: () => ({ modo: ondeRodam(), ...servico, vivos: terminais?.vivosNoServico() ?? 0, orfaos: terminais?.plano()?.orfaos.length ?? 0 }),
    log: (mensagem) => console.log(`[orquestrador] ${mensagem}`)
  })
  motorCriado = motor
  try {
    // A conferência com o serviço roda aqui dentro: reanexa o que está vivo antes do primeiro retrato (Decisão 94).
    terminais = await criarTerminais(guarda, () => motorCriado as Motor, catalogo, node, uso, { servico: servicoDasSessoes, ondeRodam, conferencia })
  } catch (erro) {
    console.error(`[orquestrador] terminais do app indisponíveis: ${(erro as Error).message}`)
  }
  registrarPonte(motor, guarda)
  janela = criarJanela(guarda)
  for (const evento of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur'] as const) {
    janela.on(evento as 'show', () => motor.aoMudarVisibilidade())
  }
  const bandeja = criarBandeja({
    janela: () => janela,
    trabalhando: () => motor.trabalhandoNoApp(),
    sair: (modo, depois) => saida.sair(modo, depois),
    abrir: () => navegar({ tela: 'conversas', sessao: null, task: null }),
    ondeRodam: () => guarda.terminal().ondeRodam,
    trocarOndeRodam: (valor) => {
      guarda.salvarOndeRodam(valor)
      nestaExecucao = null
      // Ligado de volta com o serviço ausente: sobe agora, sem esperar o primeiro terminal.
      if (valor === 'servico' && !conexaoAtual && servico.situacao !== 'inalcancavel' && servico.situacao !== 'outra-versao') void conexao().catch(() => undefined)
      motor.marcarApp()
    }
  })
  // Fechar a janela esconde o app; os terminais seguem (M4). Só "Sair" encerra; "Reiniciar o Houdini" mantém.
  janela.on('close', (evento) => janela && bandeja.aoFecharJanela(evento, janela))
  // Windows desligando ou reiniciando: marca quem está vivo para voltar na próxima abertura (D-003). O Windows leva o
  // serviço junto; na volta, as sessões retomam por --resume.
  janela.on('session-end', () => saida.prepararSaida('manter'))
  motor.iniciar()
  // D-003: o que estava aberto quando o app saiu volta sozinho, um por vez, orquestradores primeiro. Só o que não está
  // vivo no serviço, e só com o serviço ligado ou comprovadamente ausente (Decisão 94).
  if (terminais && !process.env.ORQ_CAPTURA) {
    void terminais.retomarOQueEstavaAberto().catch((erro) => console.error(`[orquestrador] retomada ao abrir: ${(erro as Error).message}`))
  }
  void caixasDoServico().catch((erro) => log(`serviço de terminais: ${(erro as Error).message}`))
  if (process.env.ORQ_CAPTURA) capturarESair(janela, process.env.ORQ_CAPTURA, Number(process.env.ORQ_CAPTURA_ESPERA ?? 8000), motor)

  app.on('second-instance', () => navegar({ tela: 'conversas', sessao: null, task: null }))
  app.on('before-quit', () => {
    bandeja.marcarSaida()
    // Quem não pediu para encerrar não encerra (instalador, captura de teste, o app fechando por outro caminho).
    saida.prepararSaida('manter')
    motor.parar()
    terminais?.encerrarOsDoApp()
    terminais?.fechar()
    cliente.fechar()
    uso.fechar()
    thread.fechar()
  })
})

// A janela escondida não conta como fechada; este evento só vem quando o app está de fato saindo.
app.on('window-all-closed', () => app.quit())
