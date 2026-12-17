// Janela, ciclo de vida e ligação entre motor, ponte e notificações. Sobe ou adota o serviço de terminais (Decisões
// 87 a 102): os agentes rodam nele e sobrevivem ao app; a saída passa por `saida.ts`. A atualização do app (U3,
// Decisões 103 a 115) mora em `atualizacao/`; aqui ela só é ligada à saída, à bandeja, ao motor e à ponte.
import { writeFileSync } from 'node:fs'
import { homedir, uptime, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { BrowserWindow, Notification, app, dialog, ipcMain, powerMonitor, protocol, safeStorage, shell } from 'electron'
import * as pty from 'node-pty'
import type { EstadoDoServico, Navegacao } from '@shared/protocolo'
import type { EstadoDoEscritorio } from '@shared/escritorio'
import { INSTALACAO_ALTERADA } from '@shared/computer'
import { caminhosProtegidos } from '../../scripts/houdini-computer/travas.mjs'
import { pastaBaseDoServico, pastaDaGeracao } from '../servico/endereco'
import type { TerminalNoServico, VivoJson } from '../servico/protocolo'
import { adiar } from './adiar'
import { oQueFecha, perguntaAntesDeAtualizar } from './atualizacao/antes'
import { ARQUIVO_LOCAL, lerLocal, resolverFeed } from './atualizacao/config'
import { DONO, REPOSITORIO } from './atualizacao/feed'
import { ARQUIVO_PENDENTE, criarPendente } from './atualizacao/pendente'
import { criarAtualizacao } from './atualizacao/servico'
import { ARQUIVO_DO_DIARIO, criarDiario, criarUpdater } from './atualizacao/updater'
import type { Aviso } from './avisos'
import { criarBandeja } from './bandeja'
import { criarAcoes } from './computer/acoes'
import { type CentralDoComputer, criarCentral, listarAppsAbertosPeloWindows } from './computer/central'
import { criarEstadoEmDisco } from './computer/estadoEmDisco'
import { criarPastaDoServidor } from './computer/pasta'
import { criarSelo } from './computer/selo'
import { type Motor, criarMotor } from './estado'
import { type ModoDoUltimoRecurso, type VigiaDeQuadros, criarUltimoRecurso, criarVigiaDeQuadros } from './vigiaDeQuadros'
import { ARQUIVO_DO_DIARIO_DO_APP, type DiarioDoApp, criarDiarioDoApp } from './diarioDoApp'
import { ARQUIVO_DO_DESEMPENHO, type Desempenho, criarDesempenho, relatoValido } from './desempenho'
import { marcador } from './paradas/marcador'
import { ARQUIVO_DAS_PARADAS, iniciarVigiaDoMain } from './paradas/iniciar'
import { discoReal as discoDoEscritorio, estadoDaPessoa } from './escritorio/pasta'
import { ESQUEMA_DO_LOGO, TIPOS_DO_LOGO, respostaDoLogo } from './projetos/logo'
import { type Catalogo, criarCatalogo } from './terminais/catalogo'
import {
  gravarSettings,
  gravarSettingsComSkills,
  gravarSettingsDaGeracao,
  gravarSettingsDoWorker,
  gravarSettingsDoWorkerDaGeracao,
  localizarNode,
  settingsComunsComSkills,
  settingsDaGeracao,
  settingsDoWorkerComEsteGancho,
  settingsDoWorkerDaGeracao
} from './terminais/ganchos'
import { type Spawn, localizarAgente } from './terminais/gerente'
import { criarCatalogoDeModelos } from './terminais/modelosDosAgentes'
import { criarDaemon } from './terminais/segundoPlano'
import { ARQUIVO_DO_DIARIO_DOS_AVISOS, criarDiarioDosAvisos } from './terminais/diarioDosAvisos'
import { type ConferenciaDoServico, type ServicoDasSessoes, type SessoesDoApp, criarSessoesDoApp } from './terminais/sessoesDoApp'
import { type ClienteDoServico, type Conexao, type Reconexao, criarClienteDoServico } from './terminais/servico/cliente'
import { type Fontes, type Garantido, type Procura, apagarVivo, encerrarAForca, garantir, geracaoDe, lerVivo, podarBasesOrfas, situacaoDoServico } from './terminais/servico/lancador'
import { criarTroca, esperarATroca, retomarAoAbrir } from './terminais/servico/troca'
import { executarProcesso } from './terminais/titulos'
import { comandoCurto } from './comandoCurto'
import { powershellDoWindows } from './ferramentas/comandos'
import { detectarFerramentas, localizarNoPath } from './ferramentas/deteccao'
import { atualizarPathDoRegistro } from './ferramentas/pathDoWindows'
import { criarFerramentas } from './ferramentas/servico'
import { regDoWindows } from './escritorio/conferencias'
import { rodarPowershell } from './escritorio/elevacao'
import { type Trava, criarTrava, lerSeExistir } from './escritorio/servicoDaTrava'
import { filtrarExtras } from './escritorio/linha'
import { criarExportadorDoOpencode } from './terminais/opencode'
import { registrarComTratamento, registrarPonte } from './ipc'
import { ARGUMENTO_DA_BANDEJA } from './tarefas/loginItem'
import { registrarPonteDasTarefas } from './tarefas/ponte'
import { type Tarefas, criarTarefas } from './tarefas/servico'
import { criarCli } from './orca/cli'
import { criarCompletador } from './orca/transcricao'
import { type Guarda, type OndeRodam, criarGuarda } from './preferencias'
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

// Os logos dos projetos vão à tela por este protocolo, não dentro do estado (S2 c do mapa dos travamentos). Esquema
// padrão e seguro: o `<img>` o aceita como qualquer endereço; a CSP da tela o libera só em `img-src`. Só antes do ready.
protocol.registerSchemesAsPrivileged([{ scheme: ESQUEMA_DO_LOGO, privileges: { standard: true, secure: true } }])

let janela: BrowserWindow | null = null
let primeiroRetrato = false
/** Contadores de desempenho (`desempenho.jsonl` em userData): criados na abertura, antes do motor e dos terminais. */
let desempenho: Desempenho | null = null
/** Diário do main em disco (`diario-do-app.jsonl` em userData): criado na abertura, antes de tudo que loga. */
let diarioDoApp: DiarioDoApp | null = null
const notificacoes = new Set<Notification>()
/**
 * O degrau 3 do vigia de quadros (mapa do congelamento, seção 5 B). Decisão D-001 do Marcus (17/12/2026): `automatico`,
 * que reinicia sozinho quando nenhum agente trabalha em terminal de dentro do app e, havendo algum, mostra o aviso
 * (o clique reinicia pela bandeja, com a pergunta). `aviso` só avisaria, sempre.
 */
const MODO_DO_ULTIMO_RECURSO: ModoDoUltimoRecurso = 'automatico'

/** O log() do main: o console (o `npm run dev`) e o diário em disco (o app instalado, que não tem console). */
function logar(mensagem: string): void {
  console.log(`[orquestrador] ${mensagem}`)
  diarioDoApp?.log(mensagem)
}

/**
 * Os eventos da janela que o mapa do congelamento não tinha como ver (seção 4): a tela que caiu e a que parou de
 * responder. Só gravam: a recuperação da tela que não pinta é do vigia de quadros.
 */
function ligarDiarioNaJanela(alvo: BrowserWindow): void {
  const id = alvo.id
  alvo.webContents.on('render-process-gone', (_evento, detalhes) => diarioDoApp?.registrar('render-process-gone', { janela: id, reason: detalhes.reason, exitCode: detalhes.exitCode }))
  alvo.on('unresponsive', () => diarioDoApp?.registrar('unresponsive', { janela: id }))
  alvo.on('responsive', () => diarioDoApp?.registrar('responsive', { janela: id }))
}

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
  // Aberto pelo login do Windows (T7, Decisão 140): fica na bandeja, sem janela; o ícone a abre.
  if (!process.argv.includes(ARGUMENTO_DA_BANDEJA)) nova.once('ready-to-show', () => nova.show())

  const guardarJanela = () => {
    if (nova.isDestroyed() || nova.isMinimized()) return
    const { x, y, width, height } = nova.getNormalBounds()
    guarda.salvarJanela({ x, y, width, height, maximizada: nova.isMaximized() })
  }
  // P5 do mapa dos travamentos: o arrasto grava uma vez, 500 ms depois do último evento; o close grava sempre, na hora.
  const guardar = adiar(guardarJanela, 500)
  nova.on('resize', guardar.chamar)
  nova.on('move', guardar.chamar)
  nova.on('close', guardar.agora)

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

/** Notificação de uma Tarefa (T12): o clique abre a tela Tarefas na Tarefa e no disparo. */
function notificarTarefa(aviso: { titulo: string; corpo: string; programada: string; disparo: string }): void {
  if (!Notification.isSupported()) return
  const notificacao = new Notification({ title: aviso.titulo, body: aviso.corpo, silent: true })
  notificacoes.add(notificacao)
  notificacao.on('click', () => {
    notificacoes.delete(notificacao)
    navegar({ tela: 'tarefas', sessao: null, task: null, programada: aviso.programada, disparo: aviso.disparo })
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

/**
 * "Adicionar pasta" (Decisão 24): o seletor nativo do Windows, preso à janela. Nulo quando cancelado. Com o modo
 * escritório ligado, abre na pasta da pessoa (M3).
 */
async function escolherPasta(pastaInicial?: string): Promise<string | null> {
  const opcoes: Electron.OpenDialogOptions = { title: 'Adicionar pasta ao Houdini', properties: ['openDirectory'], ...(pastaInicial ? { defaultPath: pastaInicial } : {}) }
  const { canceled, filePaths } = janela && !janela.isDestroyed() ? await dialog.showOpenDialog(janela, opcoes) : await dialog.showOpenDialog(opcoes)
  return canceled ? null : (filePaths[0] ?? null)
}

/** "Escolher imagem" do logo de um projeto: o seletor nativo, aberto na pasta dele e só com os formatos aceitos. */
async function escolherImagem(pastaInicial: string): Promise<string | null> {
  const opcoes: Electron.OpenDialogOptions = {
    title: 'Escolher o logo do projeto',
    defaultPath: pastaInicial,
    properties: ['openFile'],
    filters: [{ name: 'Imagens', extensions: Object.keys(TIPOS_DO_LOGO).map((e) => e.slice(1)) }]
  }
  const { canceled, filePaths } = janela && !janela.isDestroyed() ? await dialog.showOpenDialog(janela, opcoes) : await dialog.showOpenDialog(opcoes)
  return canceled ? null : (filePaths[0] ?? null)
}

/**
 * Terminais do app: canal, ganchos, statusline, catálogo. Sem node para rodar o gancho, o estado vem da tela e as
 * sessões ficam sem statusline (a cota do Claude diz "o app não achou o node").
 */
/** Modelos do Codex e do agy instalados, lidos ao abrir um worker deles e guardados por 10 min. */
const modelosDosAgentes = criarCatalogoDeModelos({ comando: comandoCurto, localizar: localizarAgente })

/**
 * O `opencode` está no PATH? Só a janela Nova conversa usa (mostra ou some com o Modo OpenCode). O `where` é síncrono
 * e o retrato sai a cada ciclo: a resposta vale 5 minutos.
 */
let opencodeVisto: { instalado: boolean; em: number } | null = null
function opencodeInstalado(): boolean {
  if (!opencodeVisto || Date.now() - opencodeVisto.em > 5 * 60_000) opencodeVisto = { instalado: localizarAgente('opencode') !== null, em: Date.now() }
  return opencodeVisto.instalado
}

/** O serviço de terminais como as sessões o recebem: o cliente, onde rodam os terminais novos e a conferência. */
type ServicoParaAsSessoes = { servico: ServicoDasSessoes; ondeRodam: () => OndeRodam; conferencia: ConferenciaDoServico }

/**
 * U3 (Decisões 142 e 143): a pessoa e a pasta base quando a linha do `claude` muda, isto é, modo escritório ligado,
 * pessoa e pasta base gravadas e o PC preparado (`pcPreparado`). Nulo em qualquer outro caso: a linha é a de sempre.
 */
function escritorioNaLinha(guarda: ReturnType<typeof criarGuarda>): { pessoa: string; pastaBase: string } | null {
  const e = guarda.escritorio()
  return e.ligado && e.pessoa && e.pastaBase && e.pcPreparado ? { pessoa: e.pessoa, pastaBase: e.pastaBase } : null
}

/** Notificação do Windows sem sessão nem task (computer use): o clique abre a janela nas Conversas. */
function notificarSimples(titulo: string, corpo: string): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title: titulo, body: corpo, silent: true })
  notificacoes.add(n)
  n.on('click', () => {
    notificacoes.delete(n)
    navegar({ tela: 'conversas', sessao: null, task: null })
  })
  n.on('close', () => notificacoes.delete(n))
  n.show()
}

/** O cartão "Permitir *X* nesta conversa?" (C5): o clique da notificação abre a conversa dona do cartão. */
function notificarCartao(titulo: string, corpo: string, sessao: string): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title: titulo, body: corpo, silent: true })
  notificacoes.add(n)
  n.on('click', () => {
    notificacoes.delete(n)
    navegar({ tela: 'conversas', sessao, task: null })
  })
  n.on('close', () => notificacoes.delete(n))
  n.show()
}

/** O ícone do executável para o cartão (S2), como data URL; nulo quando o Windows não deu. */
async function iconeDoApp(caminho: string): Promise<string | null> {
  const imagem = await app.getFileIcon(caminho, { size: 'normal' })
  return imagem.isEmpty() ? null : imagem.toDataURL()
}

/**
 * Computer use (DESIGN_COMPUTER_USE_NO_APP, U1 e U2): a central com a cópia do servidor (conferida contra os hashes do
 * build, Decisão 152), o `estado.json` com o vigia (Decisão 147), o selo pelo `safeStorage` (Decisão 151), as ações, o
 * cartão da conversa e a vez do mouse.
 */
function criarComputerUse(o: {
  dados: string
  base: string
  node: string | null
  guarda: Guarda
  log: (mensagem: string) => void
  aoMudar: () => void
  /** As Tarefas (U4): a lista de apps da programada e a linha de ação para a execução. Nulas até subirem. */
  tarefas: () => Tarefas | null
}): CentralDoComputer {
  const pastaDoComputer = join(o.dados, 'computer')
  const selo = criarSelo({ arquivo: join(pastaDoComputer, 'selo.bin'), cifra: safeStorage, log: o.log })
  const estado = criarEstadoEmDisco({ pasta: pastaDoComputer, selo, log: o.log, notificar: notificarSimples })
  const acoes = criarAcoes({ pasta: join(pastaDoComputer, 'acoes'), log: o.log, aoLinha: (sessao, linha) => janela?.webContents.send('computer.acao', { sessao, linha }) })
  const pasta = criarPastaDoServidor({
    fonte: join(pastaDosScripts, 'houdini-computer'),
    gancho: join(pastaDosScripts, 'gancho.cjs'),
    doBuild: typeof __COMPUTER_HASHES__ === 'undefined' ? null : { computer: __COMPUTER_HASHES__, gancho: __GANCHO_HASH__ },
    empacotado: app.isPackaged,
    base: join(o.base, 'computer'),
    dados: pastaDoComputer,
    node: o.node,
    appExe: process.execPath,
    log: o.log
  })
  return criarCentral({
    pasta,
    estado,
    selo,
    acoes,
    guarda: o.guarda,
    // A pasta instalada (com `resources`) só no app empacotado; no dev é a pasta do repositório.
    protegidos: caminhosProtegidos({ dados: o.dados, baseDoServico: o.base, pastaInstalada: app.isPackaged ? dirname(process.execPath) : null }),
    appExe: process.execPath,
    listarAppsAbertos: listarAppsAbertosPeloWindows,
    log: o.log,
    notificar: notificarSimples,
    notificarCartao,
    iconeDoApp,
    appsDaProgramada: (programada) => o.tarefas()?.appsDaProgramada(programada) ?? [],
    aoLinha: (sessao, linha) => o.tarefas()?.aoLinhaDeAcao(sessao, linha),
    aoMudar: o.aoMudar
  })
}

async function criarTerminais(
  guarda: ReturnType<typeof criarGuarda>,
  motor: () => Motor,
  catalogo: Catalogo,
  node: string | null,
  uso: ServicoDeUso,
  servico: ServicoParaAsSessoes,
  aoMudarSessoes: () => void = () => undefined,
  computer: CentralDoComputer | null = null
) {
  const dados = app.getPath('userData')
  const gancho = join(pastaDosScripts, 'gancho.cjs')
  const statusline = join(pastaDosScripts, 'statusline.cjs')
  // Só para os terminais dentro do app (modo "app"); os do serviço usam o --settings da geração (Decisão 97).
  const settings = node ? gravarSettings(join(dados, 'ganchos.json'), node, gancho, statusline) : null
  if (!node) console.log('[orquestrador] node não encontrado no PATH: o estado das sessões do app virá da tela')
  // Workers do Claude dentro do app: os mesmos ganchos e a leitura de segredos negada (U1 de AJUSTES_ORQUESTRACAO); no
  // serviço, o da geração (`settingsDoWorker` do serviço). Sem o arquivo, o worker abre com o comum: a trava de
  // comandos continua (vem do gancho), a dos segredos não. Nunca impede a abertura.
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
    // As skills desligadas no projeto da sessão (P-4): um arquivo por conteúdo, ao lado dos dois de cima. Sem conseguir
    // gravar, a sessão abre com o de sempre, sem a chave. Nunca impede a abertura. No PC preparado, o mesmo arquivo
    // leva a leitura das pastas das outras pessoas negada (U3, M15).
    settingsComSkills: (worker, desligadas, negar, comComputer) => {
      // Computer use (Decisão 152): em `<userData>\computer\`, com o gancho conferido contra o build e o arquivo
      // regravado se diferir. Lança com o motivo: a sessão abre sem o computer use.
      if (comComputer) {
        const esperado = computer?.esperadoDoGancho() ?? null
        if (!esperado) throw new Error(INSTALACAO_ALTERADA)
        return gravarSettingsComSkills(dados, worker, node, gancho, statusline, desligadas, negar, { esperado, log: (m) => console.log(`[orquestrador] ${m}`) })
      }
      try {
        return gravarSettingsComSkills(dados, worker, node, gancho, statusline, desligadas, negar)
      } catch (erro) {
        const semRegras = negar.length ? ' e sem negar a leitura das pastas das outras pessoas' : ''
        console.log(`[orquestrador] não gravei o --settings com as skills do projeto (${(erro as Error).message}): a sessão abre sem as skills desligadas${semRegras}`)
        return null
      }
    },
    // Modo escritório no PC preparado (U3): a linha do claude muda só com isto não nulo.
    escritorioNaLinha: () => escritorioNaLinha(guarda),
    // Computer use (U1): a central; sem ela, nenhuma sessão abre com computer use.
    ...(computer ? { computer } : {}),
    servico: servico.servico,
    ondeRodam: servico.ondeRodam,
    conferencia: servico.conferencia,
    aoStatusline: (terminal, _claudeSessionId, conta, dadosDaStatusline) => uso.lerStatusline(conta, dadosDaStatusline, terminal),
    aoParar: (claudeSessionId) => uso.marcar(claudeSessionId),
    // O mesmo retrato que o painel da task lê (estado.ts): o `task concluir` grava o consumo que o painel mostra (U2).
    retratoDoUso: () => uso.retrato(),
    aoReceberGancho: () => desempenho?.gancho(),
    emitirDados: (sessao, dados) => janela?.webContents.send('terminal.dados', { sessao, dados }),
    aoMudar: () => {
      motor().marcarApp()
      aoMudarSessoes()
    },
    projeto: (id) => motor().projetos().find((p) => p.id === id),
    vinculoDoTerminal: (terminal, task) => motor().vinculoDoTerminal(terminal, task),
    registrarEvento: (caminho, task, evento) => motor().registrarEvento(caminho, task, evento),
    guardarAviso: (caminho, task, aviso) => motor().guardarAviso(caminho, task, aviso),
    descartarAviso: (caminho, task, chave) => motor().descartarAviso(caminho, task, chave),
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
    // A última resposta de um worker OpenCode, que não tem ganchos: lida do export da sessão quando ele para.
    exportarDoOpencode: criarExportadorDoOpencode(comandoCurto, () => localizarAgente('opencode')),
    log: logar
  })
}

/**
 * Caixa nativa presa à janela (Decisão 102): as situações que pedem escolha. Devolve o botão. Esc e fechar a caixa
 * valem o último botão, que nunca repete a pergunta: nenhuma caixa fica em laço sem saída.
 */
async function perguntar(opcoes: { tipo: 'warning' | 'error' | 'question'; mensagem: string; detalhe: string; botoes: string[]; padrao?: number }): Promise<number> {
  const o: Electron.MessageBoxOptions = { type: opcoes.tipo, title: 'Houdini', message: opcoes.mensagem, detail: opcoes.detalhe.slice(0, 2_000), buttons: opcoes.botoes, defaultId: opcoes.padrao ?? 0, cancelId: opcoes.botoes.length - 1, noLink: true }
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
  /** Tarefas programadas (U3): criadas depois dos terminais; o relógio sobe depois do motor. */
  let tarefas: Tarefas | null = null
  /** U2: o "Preparar este PC", criado depois do painel Ferramentas; quem lê antes (o retrato do escritório) recebe nulo. */
  let trava: Trava | null = null
  const catalogo = criarCatalogo(join(app.getPath('userData'), 'sessoes.json'))
  diarioDoApp = criarDiarioDoApp(join(app.getPath('userData'), ARQUIVO_DO_DIARIO_DO_APP))
  const diarioCriado = diarioDoApp
  diarioCriado.registrar('abriu', { versao: app.getVersion(), gpu: app.getGPUFeatureStatus() })
  // O processo de GPU (ou outro filho do Chromium) que caiu: a causa provável do congelamento (mapa, seção 2). Com a
  // GPU, o estado dela depois da queda diz se a composição caiu para software.
  app.on('child-process-gone', (_evento, detalhes) => {
    diarioCriado.registrar('child-process-gone', {
      type: detalhes.type,
      reason: detalhes.reason,
      exitCode: detalhes.exitCode,
      ...(detalhes.serviceName ? { serviceName: detalhes.serviceName } : {}),
      ...(detalhes.name ? { name: detalhes.name } : {}),
      ...(detalhes.type === 'GPU' ? { gpu: app.getGPUFeatureStatus() } : {})
    })
  })
  // Antes de tudo que eles medem. O log() vai só ao console, que o app instalado não tem: o desempenho vai ao disco.
  desempenho = criarDesempenho({
    arquivo: join(app.getPath('userData'), ARQUIVO_DO_DESEMPENHO),
    terminais: () => ({ vivos: terminais?.quantosVivos() ?? 0, trabalhando: terminais?.trabalhando() ?? 0 }),
    // As operações marcadas (paradas/marcador.ts) que passaram de 1 s na janela.
    lentas: () => marcador.tomarLentas()
  })
  desempenho.iniciar()
  // O vigia do main (paradas/): uma thread que grava em `paradas.jsonl` a operação em curso quando o main some por
  // mais de 2 s, com a CPU do processo e as pausas dela mesma. Grava da thread: sobra rastro com o main parado.
  const vigiaDoMain = iniciarVigiaDoMain(join(app.getPath('userData'), ARQUIVO_DAS_PARADAS), logar)
  const medidas = desempenho
  /** Vigia de quadros: criado com a janela e a bandeja, mais abaixo. */
  let vigia: VigiaDeQuadros | null = null
  // A tela manda a soma dela a cada 10 s; vai na próxima linha do arquivo. Forma estranha é descartada. O vigia só
  // olha o relato da janela atual (uma janela que acabou de ser trocada ainda pode mandar o último).
  ipcMain.on('desempenho.tela', (evento, relato: unknown) => {
    const valido = relatoValido(relato)
    if (!valido) return
    medidas.daTela(valido)
    if (janela && !janela.isDestroyed() && evento.sender === janela.webContents) vigia?.aoRelato(valido)
  })
  // "Recarregar a tela" da tela de erro (`FalhaDaTela`): recarrega quem pediu; o main e os terminais seguem.
  ipcMain.on('tela.recarregar', (evento, motivo: unknown) => {
    diarioCriado.registrar('tela-recarregada', { motivo: typeof motivo === 'string' ? motivo.slice(0, 500) : null })
    if (!evento.sender.isDestroyed()) evento.sender.reload()
  })
  const node = localizarNode()
  const log = logar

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
  /** O protocolo do serviço adotado (U4: o aviso antes de atualizar compara com o da versão nova). */
  let protocoloDoServico: number | null = null
  let conexaoAtual: Promise<Conexao> | null = null
  /**
   * U4 (revisão final, A4): a troca soltou a conexão com o serviço anterior e ele ainda está saindo. Até o fim dela,
   * quem pede conexão espera o portão: subir agora readotaria o serviço que sai.
   */
  let trocaSemConexao = false
  let vivoInalcancavel: VivoJson | null = null
  /** Uma caixa do serviço de cada vez. */
  let emCaixa = false

  function mudarServico(mudanca: Partial<typeof servico>): void {
    Object.assign(servico, mudanca)
    motorCriado?.marcarApp()
  }

  /** O app passa a falar com este serviço (de qualquer geração, Decisão 90). */
  function adotar(c: Conexao): void {
    identidade = { pid: c.ola.servico.pid, iniciadoEm: c.ola.servico.iniciadoEm }
    protocoloDoServico = c.ola.protocolo
    pastaDoServico = c.ola.servico.pasta || (geracaoDoApp ? pastaDaGeracao(base, geracaoDoApp) : null)
    // O --settings dos terminais novos existe antes de o primeiro `abrir` sair (Decisão 97).
    if (!c.soNucleo && node && pastaDoServico) {
      try {
        gravarSettingsDaGeracao(pastaDoServico, node)
      } catch (erro) {
        log(`serviço de terminais: não gravei o --settings da geração (${(erro as Error).message})`)
      }
    }
    // O dos workers do Claude também, mesmo sem node: os segredos negados não dependem do gancho (U1 de
    // AJUSTES_ORQUESTRACAO).
    if (!c.soNucleo && pastaDoServico) {
      try {
        gravarSettingsDoWorkerDaGeracao(pastaDoServico, node)
      } catch (erro) {
        log(`serviço de terminais: não gravei o --settings dos workers na geração (${(erro as Error).message}): os workers abrem sem a leitura de segredos negada`)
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

  /**
   * O serviço deixou de responder sem prova de queda: os terminais dele podem seguir vivos. Nada sai nem fica encerrado;
   * a retomada fica bloqueada até "Tentar de novo" (Decisão 94, "na dúvida vale inalcancavel").
   */
  function perderContato(ids: string[], motivo: string): void {
    vivoInalcancavel = lerVivo(dados)
    mudarServico({ situacao: 'inalcancavel', motivo: `o app perdeu o contato com o serviço de terminais: ${motivo}` })
    terminais?.aoPerderContatoComOServico(ids)
    void caixasDoServico()
  }

  /**
   * Adota o serviço vivo ou sobe um (Decisão 90), sempre por `garantir`, que refaz a prova de ausência na hora: nunca
   * um segundo serviço nem a poda das pastas de um vivo. Vivo e mudo, ou de outra versão, a abertura do terminal falha
   * com o motivo, e a caixa do serviço aparece (Decisão 102).
   */
  async function garantirServico(): Promise<Conexao> {
    mudarServico({ situacao: 'subindo', motivo: null })
    void podarBasesOrfas(join(localAppData, 'Houdini', 'servico'), base)
    let r: Garantido
    try {
      r = await garantir({ dados, base, fontes, pastaInstalada: dirname(process.execPath), podeSubir: true, log })
    } catch (erro) {
      mudarServico({ situacao: 'indisponivel', motivo: (erro as Error).message })
      void caixaDeIndisponivel()
      throw erro
    }
    if (r.situacao === 'subiu' || r.situacao === 'ligado' || r.situacao === 'nucleo') {
      adotar(r.conexao)
      log(`serviço de terminais: ${r.situacao === 'subiu' ? 'no ar' : 'adotado'} (pid ${r.conexao.ola.servico.pid}, geração ${r.conexao.ola.servico.geracao})`)
      avaliarTroca()
      if (r.situacao === 'nucleo') void caixasDoServico()
      // Onda 2: sem conferência por esta via, o canal do serviço já passa a entregar ao app (Decisão 99).
      else void cliente.entregarCanal(r.conexao).catch((erro) => log(`canal do serviço: ${(erro as Error).message}`))
      // De outra versão, o cliente recusa abrir terminal nele dizendo por quê; o núcleo segue usável (encerrar).
      return r.conexao
    }
    if (r.situacao === 'inalcancavel') {
      vivoInalcancavel = r.vivo
      mudarServico({ situacao: 'inalcancavel', motivo: r.motivo })
      void caixasDoServico()
      throw new Error(r.motivo)
    }
    throw new Error('o serviço de terminais não subiu')
  }

  /**
   * A conexão que o cliente usa: a de agora; sem nenhuma, adota ou sobe um serviço. Com um serviço vivo com o qual o
   * app não fala (inalcançável, ou de outra versão esperando sair), recusa na hora, com o motivo: "Tentar de novo" e
   * "Conferir o serviço de terminais" (ícone) refazem a procura.
   */
  function conexao(): Promise<Conexao> {
    if (conexaoAtual) return conexaoAtual
    if (trocaSemConexao) {
      const saindo = troca.aposentando()
      if (saindo) return saindo.then(() => conexao())
    }
    if (servico.situacao === 'inalcancavel' || servico.situacao === 'outra-versao') {
      return Promise.reject(new Error(servico.motivo ?? 'há um serviço de terminais vivo com o qual o app não consegue falar'))
    }
    return usarConexao(garantirServico())
  }

  /**
   * A conexão caiu: o mesmo serviço (mesmo PID e mesma subida) responde de novo? `caiu` só com prova (ausente, ou outro
   * serviço no lugar); serviço vivo e mudo depois de 10 tentativas é dúvida, não queda.
   */
  async function reconectarAoMesmo(motivo: 'caiu' | 'substituido'): Promise<Reconexao> {
    if (motivo === 'substituido') await pausa(1_000)
    let duvida = 'o serviço de terminais não respondeu'
    for (let i = 0; i < 10; i += 1) {
      let p: Procura
      try {
        p = await situacaoDoServico(dados)
      } catch (erro) {
        duvida = (erro as Error).message
        await pausa(300)
        continue
      }
      if (p.situacao === 'ligado' || p.situacao === 'nucleo') {
        const s = p.conexao.ola.servico
        if (p.situacao === 'ligado' && identidade && s.pid === identidade.pid && s.iniciadoEm === identidade.iniciadoEm) return p.conexao
        // Outro serviço no pipe: o antigo saiu, e os processos deste app foram com ele.
        p.conexao.fechar()
        return 'caiu'
      }
      if (p.situacao === 'ausente') return 'caiu'
      duvida = p.motivo
      await pausa(300)
    }
    return { inalcancavel: duvida }
  }

  const cliente: ClienteDoServico = criarClienteDoServico({
    conexao,
    reconectar: (motivo) => {
      const tentativa = reconectarAoMesmo(motivo)
      usarConexao(
        tentativa.then((r) => {
          if (r === 'caiu' || !('ola' in r)) throw new Error('sem conexão com o serviço de terminais')
          return r
        })
      )
      return tentativa
    },
    // O serviço caiu (provado) com o app aberto: as sessões dele ficam encerradas com o motivo; o Retomar sobe um novo.
    aoCair: (ids) => {
      identidade = null
      pastaDoServico = null
      mudarServico({ situacao: 'ausente', motivo: 'o serviço de terminais caiu', geracao: null, anterior: false })
      terminais?.aoCairOServico(ids)
    },
    aoPerderContato: perderContato,
    // U4: terminal novo espera a troca de serviço (do "Trocar agora" ao fim dela) e abre no serviço desta versão. Só o
    // spawn passa por aqui: o que a troca faz vai direto à conexão de agora e nunca espera a si mesma.
    antesDeAbrir: () => esperarATroca(troca),
    log
  })

  // ---- troca para o serviço desta versão (U4, D-009 a, D-020): um serviço por vez ----
  const troca = criarTroca({
    servico: () => ({ situacao: servico.situacao, anterior: servico.anterior, pid: identidade?.pid ?? null, iniciadoEm: identidade?.iniciadoEm ?? null }),
    listar: () => cliente.listar(),
    encerrarTodos: () => cliente.encerrarTodos(),
    soltar: () => {
      cliente.soltar()
      conexaoAtual = null
      trocaSemConexao = true
    },
    // Só com a linha de comando do serviço desta pasta de dados (um PID reaproveitado nunca é morto).
    encerrarProcesso: (pid) => encerrarAForca(dados, { ...(lerVivo(dados) ?? { protocolo: 0, pipe: '', token: '', iniciadoEm: 0, geracao: '' }), pid }),
    pidVivo,
    apagarVivo: async (pid) => {
      if (lerVivo(dados)?.pid === pid) await apagarVivo(dados)
    },
    // O pipe do serviço que acabou de sair some um instante depois do processo; procurado antes disso, ele fecha no
    // aperto de mão e a procura dá "sem resposta" em vez de "ausente" (visto no ensaio do retrabalho). Espera ele
    // sumir; se ainda assim ficar sem resposta, a caixa do serviço aparece, com "Tentar de novo".
    procurarDeNovo: async () => {
      // A trava do conexao() sai só com o pipe do anterior já sumido (sondado antes, ele daria "sem resposta").
      try {
        await esperarPipeDoAnteriorSumir()
      } finally {
        trocaSemConexao = false
      }
      await procurarDeNovo(false)
      if (servico.situacao === 'inalcancavel') void caixasDoServico().catch((erro) => log(`serviço de terminais: ${(erro as Error).message}`))
    },
    sessoes: () => terminais,
    descrever: (vivos) => {
      const sessoes = terminais?.sessoes() ?? []
      return vivos.map((t) => {
        const s = sessoes.find((x) => x.id === t.id)
        return { id: t.id, titulo: s?.titulo || 'terminal sem sessão no catálogo', trabalhando: s?.estado === 'working' }
      })
    },
    destino: () => ondeRodam(),
    confirmar: async (p) => (await perguntar({ tipo: 'warning', mensagem: p.mensagem, detalhe: p.detalhe, botoes: p.botoes, padrao: 1 })) === 0,
    // Fim da troca: nunca fica em "trocando" (o procurarDeNovo, logo depois, diz a situação de verdade).
    aoMudar: (trocando, motivo) => {
      // Começo de uma troca: nenhuma trava de uma troca anterior sobra (a troca nunca espera o próprio portão).
      if (trocando) trocaSemConexao = false
      mudarServico(trocando ? { situacao: 'trocando', motivo } : servico.situacao === 'trocando' ? { situacao: conexaoAtual ? 'ligado' : 'ausente', motivo } : { motivo })
    },
    log
  })
  /** A troca automática cabe agora? (serviço anterior, ou de outra versão, sem terminal deste app nele). */
  const avaliarTroca = () => troca.avaliar(() => (terminais?.terminaisVivos('servico').length ?? 0) === 0)

  async function caixaDeIndisponivel(): Promise<void> {
    if (emCaixa || process.env.ORQ_CAPTURA) return
    emCaixa = true
    let r: number
    try {
      r = await perguntar({
        tipo: 'error',
        mensagem: 'O serviço de terminais não subiu.',
        detalhe: `${servico.motivo ?? ''}\n\nEnquanto isso, os terminais novos não abrem. Nada passa a rodar dentro do app sem você escolher. "Agora não" deixa como está: a próxima conversa que você abrir tenta subir o serviço de novo.`,
        botoes: ['Tentar de novo', 'Usar os terminais dentro do app nesta execução', 'Agora não']
      })
    } finally {
      emCaixa = false
    }
    if (r === 1) {
      nestaExecucao = 'app'
      mudarServico({})
    } else if (r === 0) void conexao().catch(() => undefined)
  }

  /**
   * Volta a procurar o serviço e refaz a conferência ("Tentar de novo", "Conferir o serviço de terminais", depois de
   * encerrar um serviço). O mesmo serviço respondendo: os terminais sem contato voltam (religar). Ausente, ou outro no
   * lugar: provado que o antigo se foi, os terminais dele saem.
   */
  async function procurarDeNovo(comCaixas = true): Promise<void> {
    let p: Procura
    try {
      p = await situacaoDoServico(dados)
    } catch (erro) {
      p = { situacao: 'inalcancavel', motivo: `não consegui conferir o serviço de terminais: ${(erro as Error).message}`, vivo: lerVivo(dados) }
    }
    if (p.situacao === 'ligado' || p.situacao === 'nucleo') {
      const s = p.conexao.ola.servico
      const mesmo = identidade !== null && s.pid === identidade.pid && s.iniciadoEm === identidade.iniciadoEm
      if (!mesmo) cliente.cair()
      adotar(p.conexao)
      usarConexao(Promise.resolve(p.conexao))
      if (mesmo && !p.conexao.soNucleo) await cliente.religar(p.conexao)
      let lista: TerminalNoServico[] = []
      try {
        lista = await cliente.listar()
      } catch (erro) {
        log(`serviço de terminais: listar falhou (${(erro as Error).message})`)
      }
      await terminais?.conferirServico({ situacao: p.situacao, lista })
    } else if (p.situacao === 'ausente') {
      cliente.cair()
      identidade = null
      pastaDoServico = null
      mudarServico({ situacao: 'ausente', motivo: null, geracao: null, anterior: false })
      await terminais?.conferirServico({ situacao: 'ausente', lista: [] })
      if (ondeRodam() === 'servico') void conexao().catch(() => undefined)
    } else {
      vivoInalcancavel = p.vivo
      mudarServico({ situacao: 'inalcancavel', motivo: p.motivo })
      await terminais?.conferirServico({ situacao: 'inalcancavel', lista: [] })
    }
    void terminais?.retomarOQueEstavaAberto().catch((erro) => log(`retomada: ${(erro as Error).message}`))
    avaliarTroca()
    if (comCaixas) await caixasDoServico()
  }

  /**
   * U4 (troca): o processo do serviço anterior saiu, mas o pipe dele some um instante depois; enquanto existe, ele fecha
   * no aperto de mão ("sem resposta"). Espera até 5 s ele sumir. Só com o processo morto: vivo, uma sonda tomaria o
   * lugar da conexão do app (um cliente por vez).
   */
  async function esperarPipeDoAnteriorSumir(): Promise<void> {
    for (let i = 0; i < 25; i += 1) {
      // A cada volta (revisão final, A5): com o processo anterior vivo, ou com uma conexão do app viva (alguém subiu ou
      // adotou um serviço nesse meio-tempo), não sonda.
      if ((identidade && pidVivo(identidade.pid)) || conexaoAtual) return
      const p = await situacaoDoServico(dados).catch(() => null)
      if (p && (p.situacao === 'ligado' || p.situacao === 'nucleo')) {
        p.conexao.fechar()
        return
      }
      if (p?.situacao === 'ausente') return
      await pausa(200)
    }
    log('troca de serviço: o pipe do serviço anterior não sumiu em 5 s')
  }

  async function caixaDeInalcancavel(recusou: string | null = null): Promise<void> {
    const r = await perguntar({
      tipo: 'warning',
      mensagem: 'Há um serviço de terminais vivo com o qual o app não consegue falar; as sessões dele não foram retomadas.',
      detalhe: [
        servico.motivo,
        recusou,
        '"Deixar" mantém tudo como está, sem retomar nada; "Conferir o serviço de terminais", no ícone perto do relógio, procura de novo.'
      ]
        .filter(Boolean)
        .join('\n\n'),
      botoes: ['Tentar de novo', 'Encerrar o serviço à força e retomar', 'Deixar']
    })
    if (r === 2) return
    const vivo = vivoInalcancavel
    if (r === 1 && vivo) {
      if (!(await encerrarAForca(dados, vivo)) && pidVivo(vivo.pid)) {
        return caixaDeInalcancavel(`Não confirmei que o PID ${vivo.pid} do vivo.json é o serviço de terminais desta pasta de dados; nada foi encerrado.`)
      }
      // Os terminais dele fecham junto (A-S11); sem o processo, o serviço está ausente.
      for (let i = 0; i < 50 && pidVivo(vivo.pid); i += 1) await pausa(200)
      await apagarVivo(dados)
    }
    await procurarDeNovo(false)
    return despachar()
  }

  /**
   * Serviço de outro protocolo (D-009 a, D-020): seguem vivos lá, e o app só lista e encerra. A troca pergunta ("Encerrar
   * os terminais do serviço antigo" ou "Deixar"), encerra os terminais e o processo dele, e o desta versão sobe; as
   * sessões voltam por --resume, paradas.
   */
  async function caixaDeOutraVersao(): Promise<void> {
    const r = await troca.trocar()
    if (r.ok) return despachar()
    if (r.motivo) log(`serviço de outra versão: ${r.motivo}`)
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

  /** A caixa que a situação de agora pede, se alguma. As caixas que agem procuram de novo e voltam aqui. */
  async function despachar(recusou: string | null = null): Promise<void> {
    if (servico.situacao === 'inalcancavel') return caixaDeInalcancavel(recusou)
    if (servico.situacao === 'outra-versao' && conexaoAtual) return caixaDeOutraVersao()
    const orfaos = terminais?.plano()?.orfaos ?? []
    if (orfaos.length && servico.situacao === 'ligado') return caixaDeOrfaos(orfaos)
  }

  /** As caixas da Decisão 102 que dependem do que a conferência achou. Uma de cada vez; todas têm saída. */
  async function caixasDoServico(): Promise<void> {
    if (process.env.ORQ_CAPTURA || emCaixa) return
    emCaixa = true
    try {
      await despachar()
    } finally {
      emCaixa = false
    }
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
  // ---- computer use (DESIGN_COMPUTER_USE_NO_APP, U1): a central, antes dos terminais e do motor, que a recebem ----
  let bandejaDoComputer: { atualizarMenu(): void; emUso(quem: string | null): void } | null = null
  const computer: CentralDoComputer = criarComputerUse({
    dados,
    base,
    node,
    guarda,
    log,
    tarefas: () => tarefas,
    aoMudar: () => {
      motorCriado?.marcarApp()
      bandejaDoComputer?.atualizarMenu()
      // C12: o ícone da bandeja mostra quem usa o mouse e o teclado reais.
      bandejaDoComputer?.emUso(computer.retrato().mouse?.quem ?? null)
    }
  })
  const servicoDasSessoes: ServicoDasSessoes = {
    spawn: cliente.spawn,
    // O --settings da geração do serviço vivo; subindo, o da geração deste build (gravado antes do primeiro `abrir`).
    // Num serviço adotado, com as skills desligadas no projeto da sessão (P-4), num arquivo gravado na hora ao lado;
    // erro: log, e o da geração. Subindo, a pasta da geração ainda pode não existir: a sessão abre sem a chave. As
    // regras do modo escritório (U3, M15) seguem o mesmo caminho das skills; quando ficam de fora, o log diz.
    settings: (desligadas = [], negar = [], comComputer = false) => {
      // Computer use (Decisão 152): só num serviço adotado desta família, com o gancho deste build conferido; subindo
      // ou de outra versão, nulo, e a sessão abre sem o computer use.
      if (comComputer) {
        if (!pastaDoServico || servico.situacao === 'outra-versao') return null
        const esperado = computer.esperadoDoGancho()
        if (!esperado) throw new Error(INSTALACAO_ALTERADA)
        return settingsComunsComSkills(pastaDoServico, node, desligadas, log, negar, { gancho: join(pastaDosScripts, 'gancho.cjs'), esperado })
      }
      if (pastaDoServico && servico.situacao !== 'outra-versao') return settingsComunsComSkills(pastaDoServico, node, desligadas, log, negar)
      if (negar.length) log('serviço de terminais: o serviço está subindo ou é de outra versão; a sessão abre sem negar a leitura das pastas das outras pessoas')
      const pasta = pastaDoServico ?? (geracaoDoApp ? pastaDaGeracao(base, geracaoDoApp) : null)
      return node && pasta ? settingsDaGeracao(pasta, node).arquivo : null
    },
    // O dos workers do Claude, ao lado (U1 de AJUSTES_ORQUESTRACAO); sem node, só com os segredos negados. Chamado a
    // cada worker que abre ou é retomado: num serviço adotado de geração anterior, grava ali o gancho deste build e um
    // settings do worker apontando para ele, para a trava valer na hora (D-007). Erro: log, e o da geração; se nem
    // esse existe, nulo, e o worker abre com o comum. Subindo, o caminho sai antes do arquivo (a adoção o grava). As
    // skills desligadas no projeto (P-4) entram no mesmo arquivo, só no serviço adotado.
    settingsDoWorker: (desligadas = [], negar = [], comComputer = false) => {
      if (comComputer) {
        if (!pastaDoServico || servico.situacao === 'outra-versao') return null
        const esperado = computer.esperadoDoGancho()
        if (!esperado) throw new Error(INSTALACAO_ALTERADA)
        return settingsDoWorkerComEsteGancho(pastaDoServico, node, join(pastaDosScripts, 'gancho.cjs'), log, desligadas, negar, { esperado })
      }
      if (pastaDoServico && servico.situacao !== 'outra-versao') return settingsDoWorkerComEsteGancho(pastaDoServico, node, join(pastaDosScripts, 'gancho.cjs'), log, desligadas, negar)
      if (negar.length) log('serviço de terminais: o serviço está subindo ou é de outra versão; o worker abre sem negar a leitura das pastas das outras pessoas')
      const pasta = pastaDoServico ?? (geracaoDoApp ? pastaDaGeracao(base, geracaoDoApp) : null)
      return pasta ? settingsDoWorkerDaGeracao(pasta, node).arquivo : null
    },
    reanexar: (id) => cliente.reanexar(id),
    esquecer: (id) => cliente.esquecer(id),
    // Onda 2 (Decisões 98 e 99): a ponte das sessões recebe o canal do serviço pelo cliente.
    canal: {
      ouvir: (ouvinte) => cliente.ouvirCanal(ouvinte),
      entregar: () => cliente.entregarCanal(),
      // Só ao serviço de onde veio: a numeração é de cada serviço, e um serviço novo (o anterior caiu, Retomar subiu
      // outro) recomeça do 1. A ponte também recomeça quando a chave do serviço muda (revisão da U2, achado 1).
      confirmar: (ate, servico) => cliente.canalRecebido(ate, servico),
      responder: (seq, resposta, servico) => cliente.comandoResposta(seq, resposta, servico),
      ambiente: (id) => cliente.ambiente(id)
    }
  }
  // ---- atualização do app (U3, Decisões 103 a 115) ----
  // As releases são públicas: o feed do GitHub não leva token, e o build não grava nenhum (a guarda do release confere).
  // O arquivo local da pasta de dados só aponta o feed para um servidor de ensaio em 127.0.0.1 (Decisão 113).
  const feed = resolverFeed({
    empacotado: app.isPackaged,
    captura: Boolean(process.env.ORQ_CAPTURA),
    dono: DONO,
    repo: REPOSITORIO,
    local: app.isPackaged ? lerLocal(join(dados, ARQUIVO_LOCAL)) : null
  })
  const diario = criarDiario(join(dados, ARQUIVO_DO_DIARIO))
  if (feed.tipo !== 'desligada') diario(`app ${app.getVersion()}: ${feed.tipo === 'erro' ? `atualização sem consulta: ${feed.motivo}` : `feed ${feed.tipo}`}`)
  // Só com um feed consultável o electron-updater é configurado: desligada e erro não fazem nenhuma chamada (M16).
  const atualizador = feed.tipo === 'github' || feed.tipo === 'local' ? criarUpdater(feed, diario) : null
  let bandejaCriada: ReturnType<typeof criarBandeja> | null = null
  const atualizacao = criarAtualizacao({
    versao: app.getVersion(),
    feed,
    atualizador,
    pendente: criarPendente(join(dados, ARQUIVO_PENDENTE)),
    contexto: { origem: feed.tipo === 'local' ? 'local' : 'github', dono: DONO, repo: REPOSITORIO },
    aoMudar: () => motorCriado?.marcarApp(),
    // U4 (D-016, D-020): a pergunta única do que fecha mesmo assim, só quando algo fecha: os terminais de dentro do app
    // e, se a versão nova traz o serviço de outro protocolo, os do serviço (ficam vivos, mas fora do app). Cancelar é o
    // padrão e o Esc.
    antesDeInstalar: async (versao) => {
      if (!bandejaCriada) return false
      const noServico = servico.situacao === 'ligado' && protocoloDoServico !== null ? { protocolo: protocoloDoServico, geracao: servico.geracao, terminais: terminais?.terminaisVivos('servico') ?? [] } : null
      const p = perguntaAntesDeAtualizar(oQueFecha({ dentroDoApp: terminais?.terminaisVivos('app') ?? [], servico: noServico, daNova: atualizacao.servicoDaNova() }), versao)
      if (!p) return true
      log(`atualização: perguntando antes de instalar a ${versao}: ${p.mensagem}`)
      return (await perguntar({ tipo: 'warning', mensagem: p.mensagem, detalhe: p.detalhe, botoes: p.botoes, padrao: 1 })) === 0
    },
    sairParaInstalar: () => (bandejaCriada ? bandejaCriada.reiniciar('instalar', true) : Promise.resolve(false)),
    // "Sair" ou "Reiniciar o Houdini" já em curso: o clique não grava o registro nem fica em instalando.
    saidaEmCurso: () => saida.emCurso(),
    notificar: (titulo, corpo) => {
      if (!Notification.isSupported()) return
      const n = new Notification({ title: titulo, body: corpo, silent: true })
      notificacoes.add(n)
      n.on('click', () => {
        notificacoes.delete(n)
        navegar({ tela: 'conversas', sessao: null, task: null })
      })
      n.on('close', () => notificacoes.delete(n))
      n.show()
    },
    janelaVisivel: () => Boolean(janela && !janela.isDestroyed() && janela.isVisible() && !janela.isMinimized()),
    log: (mensagem) => {
      log(mensagem)
      diario(mensagem)
    }
  })
  /** Só na captura de teste: `ORQ_CAPTURA_ATUALIZACAO` sobrepõe campos do estado, para fotografar o item do topo. */
  const capturaDaAtualizacao = process.env.ORQ_CAPTURA && process.env.ORQ_CAPTURA_ATUALIZACAO ? (JSON.parse(process.env.ORQ_CAPTURA_ATUALIZACAO) as object) : null

  const saida = criarSaida({
    terminais: () => terminais,
    // Só com um serviço conectado: sair nunca sobe um serviço para encerrá-lo.
    servico: () => (conexaoAtual && (servico.situacao === 'ligado' || servico.situacao === 'outra-versao') ? cliente : null),
    // Serviço vivo com o qual o app não fala: o "Sair" não consegue encerrar os agentes de lá, e avisa antes (item 5).
    semContato: () =>
      servico.situacao === 'inalcancavel' || (servico.situacao === 'outra-versao' && !conexaoAtual) ? (servico.motivo ?? 'o app não consegue falar com o serviço de terminais') : null,
    confirmar: async (mensagem, detalhe) => (await perguntar({ tipo: 'warning', mensagem, detalhe, botoes: ['Sair mesmo assim', 'Cancelar'] })) === 0,
    avisar: async (mensagem, detalhe) => void (await perguntar({ tipo: 'warning', mensagem, detalhe, botoes: ['OK'] })),
    sairDoApp: () => app.quit(),
    relancar: () => app.relaunch(),
    // "Sair" durante a troca de serviço espera ela terminar e encerra o que ficou (revisão final, A4).
    esperarTroca: () => troca.fim(),
    // U3: o desfecho "instalar" (Decisão 110). Sem atualizador, o instalador não dispara e a saída é desfeita.
    instalar: () => atualizador?.instalar() ?? false,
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
    desempenho: medidas,
    log
  })
  // Modo escritório (Decisão 131): nulo com o modo desligado, e então nada dele aparece nem roda.
  let usuarioDoWindows: string
  try {
    usuarioDoWindows = userInfo().username
  } catch {
    usuarioDoWindows = process.env.USERNAME ?? ''
  }
  const estadoDoEscritorio = (): EstadoDoEscritorio | null => {
    const e = guarda.escritorio()
    if (!e.ligado) return null
    return {
      pessoa: estadoDaPessoa(e, usuarioDoWindows),
      trava: trava?.estado() ?? null,
      // U3 (Decisão 143): o que as sessões deste PC preparado abrem sem; vazio fora dele.
      argumentosIgnorados: escritorioNaLinha(guarda) ? filtrarExtras(guarda.terminal().argumentosDoAgente).ignorados : []
    }
  }
  const motor = criarMotor({
    app: () => terminais,
    uso,
    orca: criarCli(),
    raizDoRepo,
    janelaVisivel: () => Boolean(janela && !janela.isDestroyed() && janela.isVisible() && !janela.isMinimized()),
    janelaEmFoco: () => Boolean(janela && !janela.isDestroyed() && janela.isFocused()),
    // S2 do mapa dos travamentos: o estado (5,7 MB) sai no máximo 2 vezes por segundo, e nada com a janela escondida.
    emissao: { intervaloMs: 500 },
    emitirEstado: (estado, mudanca) => {
      if (!primeiroRetrato && estado.orca.aberto) {
        primeiroRetrato = true
        console.log(`[orquestrador] primeiro retrato com o Orca em ${Math.round(performance.now())} ms (${estado.sessoes.length} sessões)`)
      }
      // Só o que mudou (S2 b): a tela junta no estado que tem.
      janela?.webContents.send('estado', mudanca)
    },
    emitirConversa: (conversa) => janela?.webContents.send('conversa', conversa),
    notificar,
    completarConversa: criarCompletador(),
    projetosGuardados: { ler: guarda.projetos, gravar: guarda.salvarProjetos },
    removidosGuardados: { ler: guarda.removidos, gravar: guarda.salvarRemovidos },
    trazidasGuardadas: { ler: guarda.trazidas, gravar: guarda.salvarTrazidas },
    escolherPasta,
    escolherImagem,
    // Para a tela (S1): onde os terminais rodam, a situação e a geração do serviço; a U4 monta o aviso em cima disso.
    servico: () => ({ modo: ondeRodam(), ...servico, vivos: terminais?.vivosNoServico() ?? 0, orfaos: terminais?.plano()?.orfaos.length ?? 0 }),
    atualizacao: () => (capturaDaAtualizacao ? { ...atualizacao.estado(), ...capturaDaAtualizacao } : atualizacao.estado()),
    opencodeInstalado,
    escritorio: estadoDoEscritorio,
    tarefas: () => tarefas?.retrato() ?? null,
    // O "Confirmar a Tarefa" do cartão (T14) cria pela mesma validação do formulário, com a origem na conversa.
    criarTarefa: (dados, origem) => (tarefas ? tarefas.salvar(null, dados, origem) : { ok: false, motivo: 'as Tarefas ainda não subiram' }),
    guardaDoEscritorio: guarda,
    computer: () => computer.retrato(),
    discoDoEscritorio,
    // Os erros do ciclo (`ciclo:`) e o resto do motor vão também ao diário em disco.
    log: logar,
    // O log() vai só ao console, que o app instalado não tem: as esperas dos avisos vão também ao disco.
    diarioDosAvisos: criarDiarioDosAvisos(join(dados, ARQUIVO_DO_DIARIO_DOS_AVISOS)),
    desempenho: medidas
  })
  motorCriado = motor
  // Serve só o logo resolvido de um projeto da lista, pelo id: a tela nunca manda um caminho.
  protocol.handle(ESQUEMA_DO_LOGO, (pedido) => respostaDoLogo(pedido.url, (id) => motor.logoDoProjeto(id)))
  try {
    // A conferência com o serviço roda aqui dentro: reanexa o que está vivo antes do primeiro retrato (Decisão 94).
    terminais = await criarTerminais(guarda, () => motorCriado as Motor, catalogo, node, uso, { servico: servicoDasSessoes, ondeRodam, conferencia }, () => {
      avaliarTroca()
      tarefas?.aoMudarSessoes()
    }, computer)
  } catch (erro) {
    logar(`terminais do app indisponíveis: ${(erro as Error).message}`)
  }
  // Computer use (Decisão 151): o estado da abertura vem do selo, com os terminais vivos já reanexados; antes dos
  // comandos guardados e da retomada. O vigia do "Sempre permitir" liga em seguida (Decisão 147, barreira 4).
  try {
    await computer.abrir(terminais?.vivosAgora() ?? [])
  } catch (erro) {
    log(`computer use: a abertura falhou (${(erro as Error).message})`)
  }
  const pararVigiaDoSemprePermitir = guarda.vigiarSemprePermitidos({ log, notificar: notificarSimples })
  // Tarefas programadas (U3, Decisões 137 a 140): tarefas.json ao lado do sessoes.json; o relógio sobe depois do motor.
  tarefas = criarTarefas({
    arquivo: join(dados, 'tarefas.json'),
    iniciadoEm: Date.now(),
    ligadoEm: Date.now() - uptime() * 1000,
    powerMonitor,
    sessoes: () => {
      const t = terminais
      return t ? { abrir: (p, d) => t.abrirTarefa(p, d), situacao: (id) => t.situacaoDaTarefa(id), encerrar: (id) => t.encerrarTarefa(id) } : null
    },
    projetos: () => motor.projetos().map((p) => p.id),
    login: { api: app, empacotado: app.isPackaged, caminho: process.execPath, preferencia: () => guarda.abrirComOWindows() },
    notificar: notificarTarefa,
    aoMudar: () => motor.marcarApp(),
    log,
    // U4: a Tarefa com computer use (a lista de apps conferida pela central) e a proteção do tarefas.json pelo selo.
    computer: { indisponivel: () => computer.indisponivel(), conferirApp: (e) => computer.conferirAppDaTarefa(e), selo: computer.seloDasTarefas() }
  })
  const tarefasCriadas = tarefas
  registrarPonteDasTarefas(registrarComTratamento, tarefasCriadas)
  // Painel Ferramentas: o que falta no PC, o instalador oficial num terminal do app e o login de cada agente.
  const powershell = powershellDoWindows()
  const ferramentas = criarFerramentas({
    spawn: pty.spawn as unknown as Spawn,
    detectar: () => detectarFerramentas({ localizarAgente, localizarNoPath, comando: comandoCurto }),
    atualizarPath: () => atualizarPathDoRegistro(comandoCurto, powershell),
    localizarAgente,
    powershell,
    pasta: homedir(),
    nodeAoAbrir: node !== null,
    escritorioLigado: () => guarda.escritorio().ligado,
    emitir: (retrato) => janela?.webContents.send('ferramentas', retrato),
    emitirDados: (dados) => janela?.webContents.send('ferramentas.dados', dados),
    log
  })
  // U2 (modo escritório): o "Preparar este PC". Cada ação recusa com o modo desligado (Decisão 131).
  trava = criarTrava({
    escritorio: () => guarda.escritorio(),
    salvar: (m) => guarda.salvarEscritorio(m),
    ferramentas,
    ler: lerSeExistir,
    lerConfiguracaoDaPessoa: () => lerSeExistir(join(homedir(), '.claude', 'settings.json')),
    comando: comandoCurto,
    reg: regDoWindows(),
    rodarPowershell: rodarPowershell(powershell),
    aoMudar: () => motor.marcarApp(),
    log,
    teste: { jsonInvalido: process.env.ORQ_ESCRITORIO_TESTE === 'json-invalido', statusManual: process.env.ORQ_ESCRITORIO_STATUS_MANUAL === '1' }
  })
  // U4 (Decisão 145): compara o modelo com as preferências e o disco 1,5 s depois de ligar (ao abrir, SC5: até 10 s) e
  // a cada 60 s. Só lê; com o PC sem preparo, não faz nada. Os relógios existem só com o modo ligado: a troca no menu
  // da bandeja os cria ou desfaz (`acompanharATrava`).
  const travaCriada = trava
  const conferirATrava = (): void => {
    try {
      travaCriada.conferirAgora()
    } catch (erro) {
      log(`trava: a conferência do modelo falhou (${(erro as Error).message})`)
    }
  }
  let relogiosDaTrava: { primeira: ReturnType<typeof setTimeout>; minuto: ReturnType<typeof setInterval> } | null = null
  const acompanharATrava = (): void => {
    const ligado = guarda.escritorio().ligado
    if (ligado && !relogiosDaTrava) {
      relogiosDaTrava = { primeira: setTimeout(conferirATrava, 1_500).unref(), minuto: setInterval(conferirATrava, 60_000).unref() }
    } else if (!ligado && relogiosDaTrava) {
      clearTimeout(relogiosDaTrava.primeira)
      clearInterval(relogiosDaTrava.minuto)
      relogiosDaTrava = null
    }
  }
  acompanharATrava()
  registrarPonte(motor, guarda, atualizacao, () => troca.trocar(), ferramentas, trava, computer)
  /** O que toda janela recebe ao nascer: o diário e a visibilidade para o motor (a saída vem depois da bandeja). */
  const ligarJanela = (alvo: BrowserWindow): void => {
    ligarDiarioNaJanela(alvo)
    for (const evento of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur'] as const) {
      alvo.on(evento as 'show', () => motor.aoMudarVisibilidade())
    }
  }
  janela = criarJanela(guarda)
  ligarJanela(janela)
  const bandeja = criarBandeja({
    janela: () => janela,
    trabalhando: () => motor.trabalhandoNoApp(),
    trabalhandoDentroDoApp: () => terminais?.trabalhandoDentroDoApp() ?? 0,
    sair: (modo, depois) => saida.sair(modo, depois),
    conferirServico: () => void procurarDeNovo().catch((erro) => log(`serviço de terminais: ${(erro as Error).message}`)),
    abrir: () => navegar({ tela: 'conversas', sessao: null, task: null }),
    ondeRodam: () => guarda.terminal().ondeRodam,
    trocarOndeRodam: (valor) => {
      guarda.salvarOndeRodam(valor)
      nestaExecucao = null
      // Ligado de volta com o serviço ausente: sobe agora, sem esperar o primeiro terminal.
      if (valor === 'servico' && !conexaoAtual && servico.situacao !== 'inalcancavel' && servico.situacao !== 'outra-versao') void conexao().catch(() => undefined)
      motor.marcarApp()
    },
    escritorioLigado: () => guarda.escritorio().ligado,
    abrirComOWindows: () => tarefasCriadas.situacaoDoLogin(),
    trocarAbrirComOWindows: (marcado) => {
      if (!guarda.salvarAbrirComOWindows(marcado)) log('abrir com o Windows: a troca não foi gravada no disco')
      tarefasCriadas.atualizarLogin()
    },
    // Computer use (C10): o "Parar o computer use" de todas as sessões.
    computerParado: () => computer.retrato().pararTudo,
    mudarPararTudo: (parado) => void computer.mudarPararTudo(parado).catch((erro: Error) => log(`computer use: ${erro.message}`)),
    // C5: os cartões abertos na lista de pendências; o clique abre a conversa dona.
    cartoesDoComputer: () =>
      computer
        .retrato()
        .pendentes.filter((p) => p.tipo === 'conversa')
        .map((p) => ({ id: p.id, nome: p.app.nome, quem: p.quem ?? p.sessao ?? '', dona: p.dona ?? p.sessao })),
    abrirCartao: (dona) => navegar({ tela: 'conversas', sessao: dona, task: null }),
    trocarEscritorio: (ligado) => {
      // Desligar não apaga pessoa, pasta base nem pcPreparado, nem desfaz nada no disco (Decisão 131).
      if (!guarda.salvarEscritorio({ ligado })) log('modo escritório: a troca não foi gravada no disco')
      acompanharATrava()
      motor.marcarApp()
      // Ligado sem pessoa: a janela aparece, na tela em que estava, com a pergunta do primeiro uso.
      if (ligado && !estadoDoEscritorio()?.pessoa.pastaDaPessoa && janela && !janela.isDestroyed()) {
        if (janela.isMinimized()) janela.restore()
        janela.show()
        janela.focus()
      }
    }
  })
  bandejaCriada = bandeja
  bandejaDoComputer = bandeja
  const ligarSaidaNaJanela = (alvo: BrowserWindow): void => {
    // Fechar a janela esconde o app; os terminais seguem (M4). Só "Sair" encerra; "Reiniciar o Houdini" mantém.
    alvo.on('close', (evento) => bandeja.aoFecharJanela(evento, alvo))
    // Windows desligando ou reiniciando: marca quem está vivo para voltar na próxima abertura (D-003). O Windows leva o
    // serviço junto; na volta, as sessões retomam por --resume.
    alvo.on('session-end', () => saida.prepararSaida('manter'))
  }
  ligarSaidaNaJanela(janela)
  /**
   * Degrau 2 do vigia: uma janela nova no lugar da que não pinta (renderer e superfície da GPU novos; o main, o motor e
   * os terminais seguem). A velha é destruída sem o `close`, que só a esconderia. A tela nova pede o estado inteiro ao
   * abrir, como depois de um reinício.
   */
  const recriarJanela = (): void => {
    const velha = janela
    const nova = criarJanela(guarda)
    ligarJanela(nova)
    ligarSaidaNaJanela(nova)
    // O vigia só sobe com a janela visível: a nova aparece mesmo com o app aberto pelo login (que nasce na bandeja).
    nova.once('ready-to-show', () => {
      if (!nova.isDestroyed()) nova.show()
    })
    janela = nova
    if (velha && !velha.isDestroyed()) velha.destroy()
    motor.aoMudarVisibilidade()
  }
  const ultimoRecurso = criarUltimoRecurso({
    modo: () => MODO_DO_ULTIMO_RECURSO,
    trabalhandoDentroDoApp: () => terminais?.trabalhandoDentroDoApp() ?? 0,
    avisar: (aviso, aoClicar) => {
      if (!Notification.isSupported()) return false
      const n = new Notification({ title: aviso.titulo, body: aviso.corpo })
      notificacoes.add(n)
      n.on('click', () => {
        notificacoes.delete(n)
        aoClicar()
      })
      n.on('close', () => notificacoes.delete(n))
      n.show()
      return true
    },
    // O mesmo "Reiniciar o Houdini" do menu da bandeja (D-006 opção a).
    reiniciar: (jaConfirmado) => bandeja.reiniciar('reabrir', jaConfirmado),
    registrar: diarioCriado.registrar
  })
  vigia = criarVigiaDeQuadros({
    janelaVisivel: () => Boolean(janela && !janela.isDestroyed() && janela.isVisible() && !janela.isMinimized()),
    invalidar: () => {
      if (janela && !janela.isDestroyed()) janela.webContents.invalidate()
    },
    recriarJanela,
    ultimoRecurso: () => void ultimoRecurso(),
    registrar: diarioCriado.registrar
  })
  motor.iniciar()
  // T6: o relógio das Tarefas confere já e a cada minuto, com a janela aberta ou na bandeja.
  tarefasCriadas.iniciar()
  // A primeira consulta às releases sai 10 s depois, e a cada 6 h de relógio de parede (Decisão 108).
  atualizacao.iniciar()
  // Onda 2: os comandos de worker que esperavam o app voltar são atendidos agora, depois da fila e das saídas (já
  // aplicadas na conferência) e com o retrato do motor, que diz quem é orquestrador de qual task; antes da retomada.
  terminais?.liberarComandos()
  // D-003: o que estava aberto quando o app saiu volta sozinho, um por vez, orquestradores primeiro. Só o que não está
  // vivo no serviço, e só com o serviço ligado ou comprovadamente ausente (Decisão 94).
  if (terminais && !process.env.ORQ_CAPTURA) {
    const sessoes = terminais
    // U4 (revisão, achado 5): serviço anterior sem terminal deste app e sessões marcadas: a troca vem antes da retomada,
    // e as sessões voltam uma vez, no serviço desta versão. De outro protocolo, a caixa dele cuida, e a retomada fica
    // suspensa até ele sair.
    void retomarAoAbrir({
      troca,
      servicoLigado: servico.situacao === 'ligado',
      semTerminaisNoApp: () => sessoes.terminaisVivos('servico').length === 0,
      retomar: () => sessoes.retomarOQueEstavaAberto()
    }).catch((erro) => logar(`retomada ao abrir: ${(erro as Error).message}`))
  }
  void caixasDoServico().catch((erro) => log(`serviço de terminais: ${(erro as Error).message}`))
  // U4: serviço anterior (ou de outra versão) sem nenhum terminal: troca sozinho para o desta versão, sem perder nada.
  avaliarTroca()
  // A primeira detecção sai logo depois de abrir, com o PATH de agora: a faixa de cima avisa se falta uma obrigatória.
  setTimeout(() => void ferramentas.detectar(false), 1500)
  if (process.env.ORQ_CAPTURA) capturarESair(janela, process.env.ORQ_CAPTURA, Number(process.env.ORQ_CAPTURA_ESPERA ?? 8000), motor)

  // Outra abertura pelo login do Windows (`--na-bandeja`) com o app já aberto: ignorada (Decisão 140).
  app.on('second-instance', (_evento, argv) => {
    if (argv.includes(ARGUMENTO_DA_BANDEJA)) return
    navegar({ tela: 'conversas', sessao: null, task: null })
  })
  app.on('before-quit', () => {
    bandeja.marcarSaida()
    // T6: "Sair" para o relógio; as execuções abertas terminam como "o Houdini saiu".
    tarefasCriadas.parar()
    // Quem não pediu para encerrar não encerra (instalador, captura de teste, o app fechando por outro caminho).
    saida.prepararSaida('manter')
    atualizacao.fechar()
    troca.fechar()
    motor.parar()
    terminais?.encerrarOsDoApp()
    terminais?.fechar()
    computer.fechar()
    pararVigiaDoSemprePermitir()
    ferramentas.fechar()
    cliente.fechar()
    uso.fechar()
    thread.fechar()
    vigiaDoMain.parar()
  })
})

// A janela escondida não conta como fechada; este evento só vem quando o app está de fato saindo.
app.on('window-all-closed', () => app.quit())
