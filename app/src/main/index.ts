// Janela, ciclo de vida e ligação entre motor, ponte e notificações.
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { BrowserWindow, Notification, app, dialog, shell } from 'electron'
import * as pty from 'node-pty'
import type { Navegacao } from '@shared/protocolo'
import type { Aviso } from './avisos'
import { criarBandeja } from './bandeja'
import { type Motor, criarMotor } from './estado'
import { type Catalogo, criarCatalogo } from './terminais/catalogo'
import { gravarSettings, gravarSettingsDoWorker, localizarNode } from './terminais/ganchos'
import { type Spawn, localizarAgente } from './terminais/gerente'
import { criarCatalogoDeModelos } from './terminais/modelosDosAgentes'
import { criarDaemon } from './terminais/segundoPlano'
import { type SessoesDoApp, criarSessoesDoApp } from './terminais/sessoesDoApp'
import { executarProcesso } from './terminais/titulos'
import { comandoCurto } from './comandoCurto'
import { registrarPonte } from './ipc'
import { criarCli } from './orca/cli'
import { criarCompletador } from './orca/transcricao'
import { criarGuarda } from './preferencias'
import { type ServicoDeUso, criarServicoDeUso } from './uso/servico'
import { criarThreadDeLeitura } from './uso/thread'

// Instalado, a skill orq vai em resources/plugin/skill/orq (extraResources do electron-builder.yml).
const raizDoRepo = process.env.ORQ_REPO || (app.isPackaged ? process.resourcesPath : resolve(app.getAppPath(), '..'))
/** Os scripts de gancho rodam no node do sistema, que não lê o asar: instalado, eles ficam em app.asar.unpacked. */
const pastaDosScripts = join(app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'), 'scripts')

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

async function criarTerminais(guarda: ReturnType<typeof criarGuarda>, motor: () => Motor, catalogo: Catalogo, node: string | null, uso: ServicoDeUso) {
  const dados = app.getPath('userData')
  const gancho = join(pastaDosScripts, 'gancho.cjs')
  const statusline = join(pastaDosScripts, 'statusline.cjs')
  const settings = node ? gravarSettings(join(dados, 'ganchos.json'), node, gancho, statusline) : null
  if (!node) console.log('[orquestrador] node não encontrado no PATH: o estado das sessões do app virá da tela')
  // Workers do Claude: os mesmos ganchos e a leitura de segredos negada (U1 de AJUSTES_ORQUESTRACAO). Sem o arquivo, o
  // worker abre com o comum: a trava de comandos continua (vem do gancho), a dos segredos não. Nunca impede a abertura.
  let settingsDoWorker: string | null = null
  try {
    settingsDoWorker = gravarSettingsDoWorker(join(dados, 'ganchos-worker.json'), node, gancho, statusline)
  } catch (erro) {
    console.log(`[orquestrador] não gravei o ganchos-worker.json (${(erro as Error).message}): os workers abrem sem a leitura de segredos negada`)
  }
  return criarSessoesDoApp({
    spawn: pty.spawn as unknown as Spawn,
    catalogo,
    settings,
    settingsDoWorker,
    aoStatusline: (terminal, _claudeSessionId, conta, dadosDaStatusline) => uso.lerStatusline(conta, dadosDaStatusline, terminal),
    aoParar: (claudeSessionId) => uso.marcar(claudeSessionId),
    // O mesmo retrato que o painel da task lê (estado.ts): o `task concluir` grava o consumo que o painel mostra (U2).
    retratoDoUso: () => uso.retrato(),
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
    log: (mensagem) => console.log(`[orquestrador] ${mensagem}`)
  })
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
    log: (mensagem) => console.log(`[orquestrador] ${mensagem}`)
  })
  motorCriado = motor
  try {
    terminais = await criarTerminais(guarda, () => motorCriado as Motor, catalogo, node, uso)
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
    encerrar: () => terminais?.encerrarTodos(),
    abrir: () => navegar({ tela: 'conversas', sessao: null, task: null })
  })
  // Fechar a janela esconde o app; os terminais seguem (M4). Só "Sair" (ou o fim do processo) encerra.
  janela.on('close', (evento) => janela && bandeja.aoFecharJanela(evento, janela))
  // Windows desligando ou reiniciando: marca quem está vivo para voltar na próxima abertura, como o "Sair" (D-003).
  janela.on('session-end', () => terminais?.encerrarTodos())
  motor.iniciar()
  // D-003: o que estava aberto quando o app saiu volta sozinho, um por vez, orquestradores primeiro.
  if (terminais && !process.env.ORQ_CAPTURA) {
    void terminais.retomarOQueEstavaAberto().catch((erro) => console.error(`[orquestrador] retomada ao abrir: ${(erro as Error).message}`))
  }
  if (process.env.ORQ_CAPTURA) capturarESair(janela, process.env.ORQ_CAPTURA, Number(process.env.ORQ_CAPTURA_ESPERA ?? 8000), motor)

  app.on('second-instance', () => navegar({ tela: 'conversas', sessao: null, task: null }))
  app.on('before-quit', () => {
    bandeja.marcarSaida()
    motor.parar()
    terminais?.encerrarTodos()
    terminais?.fechar()
    uso.fechar()
    thread.fechar()
  })
})

// A janela escondida não conta como fechada; este evento só vem quando o app está de fato saindo.
app.on('window-all-closed', () => app.quit())
