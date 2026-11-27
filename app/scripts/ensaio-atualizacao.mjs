// `npm run ensaio:atualizacao [-- a | b | limpar] [--relatorio <arquivo.json>]` (Decisão 115, M15): ensaia a
// atualização sem publicar nada e sem tocar no Houdini instalado. Gera um build de ensaio só com opções de linha de
// comando do electron-builder ("Ensaio Houdini", appId com.marcus.houdini.ensaio, nome houdini-ensaio: outra pasta
// instalada, outra pasta de dados, outro cache do updater, outro serviço de terminais) e um feed em 127.0.0.1.
//
// - Ensaio A: o win-unpacked do build 0.0.1, sem instalar nada, com um "instalador" inofensivo (cópia do whoami.exe)
//   anunciado como 9.9.9. AT-A01, A02, A03, A05, A06, A11, A12, A13, A15, A16, A19, A20.
// - Ensaio B: instala o 0.0.1 de ensaio, serve o instalador 0.0.2 de verdade e atualiza pelo clique, com um terminal
//   no serviço e um de dentro do app (conversas reais do Claude Code, no modo ultra-econômico). AT-A07, A09, A14.
// - Ensaio C (U4, slice ATUALIZAR_SEM_FECHAR 4): instala o 0.0.1, abre um orquestrador de ensaio que abre um worker
//   pelo orq.mjs (os dois no serviço, conversas reais do Claude Code) e, com os dois no meio de um turno, atualiza
//   para a 0.0.2 pelo clique: mesmos PIDs, telas inteiras, o turno segue. Antes, a pergunta única do que fecha (um
//   terminal de dentro do app). Depois, a 0.0.3 traz um serviço de terminais novo (outra geração): a pergunta quando o
//   latest.yml diz outro protocolo, o aviso "serviço anterior" depois de atualizar e o "Trocar para o serviço novo".
// - limpar: só a limpeza (desinstala o ensaio, encerra o serviço dele e apaga as pastas dele).
//
// O app de ensaio é pilotado pelo inspetor do processo principal (--inspect em 127.0.0.1): ler o estado, clicar nos
// botões da faixa de cima, sair. Guardas: para antes de abrir qualquer coisa se o build não for o de ensaio (A-A7) ou
// se alguma pasta calculada for do Houdini real; o app nunca abre com as variáveis de um terminal do Houdini.
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { abrirFeed, publicarNoFeed, sha512Base64 } from './feed-local.mjs'
import { argumentoDoBuilder, servicoDoBuild, servicoNoLatest } from './servico-do-build.mjs'

// ---------------------------------------------------------------- nomes e guardas

const app = fileURLToPath(new URL('..', import.meta.url))
const raizDoRepo = resolve(app, '..')
const NOME = 'houdini-ensaio'
const PRODUTO = 'Ensaio Houdini'
const APP_ID = 'com.marcus.houdini.ensaio'
const APPDATA = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
const LOCALAPPDATA = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
const DADOS = join(APPDATA, NOME)
const CACHE = join(LOCALAPPDATA, `${NOME}-updater`)
const PROGRAMAS = join(LOCALAPPDATA, 'Programs', PRODUTO)
const EXE_INSTALADO = join(PROGRAMAS, `${PRODUTO}.exe`)
const ATALHO = join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${PRODUTO}.lnk`)
const chaveDosDados = (dados) => createHash('sha256').update(resolve(dados).toLowerCase()).digest('hex').slice(0, 12)
const BASE_DO_SERVICO = join(LOCALAPPDATA, 'Houdini', 'servico', chaveDosDados(DADOS))
/** O Houdini de trabalho do Marcus: nada aqui é tocado (SC9, AT-A20). */
const REAIS = {
  dados: join(APPDATA, 'orquestrador-app'),
  instalado: join(LOCALAPPDATA, 'Programs', 'Houdini'),
  cache: join(LOCALAPPDATA, 'orquestrador-app-updater')
}
/** Pasta do projeto das conversas do ensaio B: dentro do repositório (pasta já confiável no Claude Code). */
const PROJETO = join(raizDoRepo, '.ensaio-u3-projeto')
const VARIAVEIS_PROIBIDAS = ['ORQ_APP_CANAL', 'ORQ_APP_TERMINAL', 'ORQ_APP_FICHA', 'CLAUDECODE', 'NO_COLOR', 'ELECTRON_RUN_AS_NODE']

function guardasDosNomes() {
  const mesmo = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase()
  if (mesmo(DADOS, REAIS.dados) || mesmo(CACHE, REAIS.cache) || mesmo(PROGRAMAS, REAIS.instalado)) throw new Error('guarda: uma pasta do ensaio é a do Houdini real')
  // O filtro do instalador real é por prefixo, sem barra final (P4): o nome do ensaio não pode começar por "Houdini".
  if (/^houdini/i.test(basename(PROGRAMAS))) throw new Error('guarda: a pasta instalada do ensaio começa por "Houdini"')
}

/** O ambiente do app de ensaio: sem as variáveis de um terminal do Houdini (README), sem tokens, sem Orca real. */
function ambienteDoApp(extra = {}) {
  const env = { ...process.env }
  for (const nome of [...VARIAVEIS_PROIBIDAS, 'GH_TOKEN', 'GITHUB_TOKEN', 'GITHUB_RELEASE_TOKEN', 'MAIN_VITE_ATUALIZACAO_TOKEN', 'ORQ_REPO', 'ORQ_DADOS', 'ORQ_SKILL_DIR', 'NODE_OPTIONS']) delete env[nome]
  for (const nome of Object.keys(env)) if (nome.startsWith('ORQ_CAPTURA')) delete env[nome]
  // O ensaio não fala com o Orca do Marcus: o app vê o Orca fechado.
  env.ORCA_EXE = join(tmpdir(), 'houdini-ensaio-sem-orca.exe')
  Object.assign(env, extra)
  for (const nome of VARIAVEIS_PROIBIDAS) if (nome in env) throw new Error(`guarda: ${nome} no ambiente do app de ensaio`)
  return env
}

// ---------------------------------------------------------------- relatório

const args = process.argv.slice(2)
const relatorioArg = args.indexOf('--relatorio')
const arquivoDoRelatorio = relatorioArg >= 0 ? resolve(args[relatorioArg + 1]) : null
const etapas = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--relatorio')
const fazer = new Set(etapas.length ? etapas : ['a', 'b', 'c'])
const resultados = []
const inicio = Date.now()
const t = () => `${((Date.now() - inicio) / 1000).toFixed(1).padStart(6)} s`
const log = (m) => process.stdout.write(`[ensaio ${t()}] ${m}\n`)
function registrar(at, ok, detalhe) {
  resultados.push({ at, ok, detalhe })
  log(`${ok ? 'PASSOU' : 'FALHOU'} ${at}: ${detalhe}`)
  gravarRelatorio()
}
function exigir(at, condicao, detalhe) {
  registrar(at, Boolean(condicao), detalhe)
  if (!condicao) throw new Error(`${at} falhou: ${detalhe}`)
}
function gravarRelatorio(extra = {}) {
  if (arquivoDoRelatorio) writeFileSync(arquivoDoRelatorio, `${JSON.stringify({ resultados, ...extra }, null, 2)}\n`)
}

// ---------------------------------------------------------------- utilidades

const pausa = (ms) => new Promise((r) => setTimeout(r, ms))
function pidVivo(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (erro) {
    return erro.code === 'EPERM'
  }
}
async function esperar(descricao, fn, prazo = 60_000, passo = 250) {
  const fim = Date.now() + prazo
  let ultimo
  while (Date.now() < fim) {
    try {
      ultimo = await fn()
      if (ultimo) return ultimo
    } catch (erro) {
      ultimo = erro
    }
    await pausa(passo)
  }
  throw new Error(`prazo esgotado esperando ${descricao}${ultimo instanceof Error ? ` (${ultimo.message})` : ''}`)
}
function portaLivre() {
  return new Promise((ok, falha) => {
    const s = createServer()
    s.once('error', falha)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })
}
function rodar(cmd, argv, opcoes = {}) {
  const r = spawnSync(cmd, argv, { cwd: opcoes.cwd ?? app, env: opcoes.env ?? process.env, encoding: 'utf8', stdio: opcoes.mostrar ? 'inherit' : 'pipe', windowsHide: true, maxBuffer: 256 * 1024 * 1024 })
  if (r.error) throw r.error
  if (r.status !== 0 && !opcoes.tolerar) throw new Error(`${basename(cmd)} ${argv.slice(0, 3).join(' ')} saiu com ${r.status}: ${(r.stderr || r.stdout || '').trim().slice(-400)}`)
  return r.stdout ?? ''
}
const powershell = (script) => rodar('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])

/** Os processos do Windows, com caminho, linha de comando e hora de criação. */
function processos() {
  const saida = powershell(
    "Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; pai = $_.ParentProcessId; nome = $_.Name; caminho = $_.ExecutablePath; linha = $_.CommandLine; criado = if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') } else { $null } } } | ConvertTo-Json -Compress"
  )
  return JSON.parse(saida || '[]')
}
const comecaCom = (caminho, pasta) => Boolean(caminho) && resolve(caminho).toLowerCase().startsWith(`${resolve(pasta).toLowerCase()}\\`)

/** Lista recursiva com tamanho e data, para comparar antes e depois (AT-A20). */
function retrato(pasta) {
  const r = {}
  const andar = (p) => {
    let itens = []
    try {
      itens = readdirSync(p, { withFileTypes: true })
    } catch {
      return
    }
    for (const i of itens) {
      const c = join(p, i.name)
      if (i.isDirectory()) andar(c)
      else {
        try {
          const s = statSync(c)
          r[c.slice(pasta.length)] = `${s.size}:${s.mtimeMs}`
        } catch {
          // sumiu no meio da listagem
        }
      }
    }
  }
  andar(pasta)
  return r
}
function diferenca(a, b) {
  const nomes = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...nomes].filter((n) => a[n] !== b[n])
}

function registroDoWindows(chave) {
  return rodar('reg', ['query', chave, '/s'], { tolerar: true })
}
function chavesDeDesinstalacaoDoEnsaio() {
  const saida = rodar('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', '/s', '/f', PRODUTO, '/d'], { tolerar: true })
  return saida
    .split(/\r?\n/)
    .filter((l) => /^HKEY_CURRENT_USER\\/i.test(l.trim()))
    .map((l) => l.trim())
}

// ---------------------------------------------------------------- build de ensaio

/**
 * Build de ensaio na pasta `saida` (alvo NSIS: o `win-unpacked` traz o app-update.yml, A-A7). `token`: o de leitura
 * gravado no build; vazio para um build sem token (a variável do processo vale mais que o app/.env.local).
 */
function construir(versao, token, saida, opcoes = {}) {
  log(`build de ensaio ${versao} (${token ? 'com token de teste' : 'sem token'}${opcoes.marcaNoServico ? `, serviço de terminais com a marca "${opcoes.marcaNoServico}"` : ''}) em ${saida}`)
  const env = { ...process.env, MAIN_VITE_ATUALIZACAO_TOKEN: token }
  for (const n of ['GH_TOKEN', 'GITHUB_TOKEN', 'GITHUB_RELEASE_TOKEN']) delete env[n]
  rodar(process.execPath, [join(app, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js'), 'build'], { env })
  rodar(process.execPath, [join(app, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '-c', 'vite.servico.config.mts'], { env })
  // U4: uma versão de ensaio que muda o serviço de terminais (outra geração, o mesmo protocolo) sem mudar arquivo
  // versionado: uma linha de comentário no servico.cjs construído (out/ é refeito a cada build).
  if (opcoes.marcaNoServico) appendFileSync(join(app, 'out', 'servico', 'servico.cjs'), `\n// ensaio U4: ${opcoes.marcaNoServico}\n`)
  // U4: o serviço de terminais que o build leva, como a release grava no latest.yml (releaseInfo.vendor).
  const servico = servicoDoBuild(app)
  // Guarda: o build tem exatamente o token pedido. Um build "sem token" com o do app/.env.local iria ao GitHub.
  const principal = readFileSync(join(app, 'out', 'main', 'index.js'), 'utf8')
  // (Um valor de token, não o padrão do semToken, que também está no out/main.)
  if (token ? !principal.includes(token) : /github_pat_[A-Za-z0-9]{10}|gh[pousr]_[A-Za-z0-9]{20}/.test(principal)) throw new Error(`guarda: o out/main do build ${versao} não tem o token esperado`)
  const argumentos = [
    '--win',
    '--publish',
    'never',
    `-c.appId=${APP_ID}`,
    `-c.productName=${PRODUTO}`,
    `-c.extraMetadata.name=${NOME}`,
    `-c.extraMetadata.version=${versao}`,
    `-c.directories.output=${saida}`,
    '-c.nsis.artifactName=Ensaio-Houdini-Setup-${version}.${ext}',
    `-c.nsis.shortcutName=${PRODUTO}`,
    `-c.nsis.uninstallDisplayName=${PRODUTO}`,
    '-c.nsis.createDesktopShortcut=false',
    argumentoDoBuilder(servico.valor)
  ]
  // O electron-builder só grava o builder-effective-config.yaml (a configuração que ele de fato usou, que a guarda do
  // appId lê antes de qualquer instalador) quando a saída é um terminal (packager.js: `!isCI && process.stdout.isTTY`).
  // Aqui a saída é um pipe: o CLI dele roda com o isTTY ligado e os métodos de cursor como no-ops (a barra de
  // progresso do download do Electron os chama), com os mesmos argumentos.
  const cli = join(app, 'node_modules', 'electron-builder', 'cli.js')
  const comoTerminal =
    'const o = process.stdout; o.isTTY = true; o.columns = o.columns || 120; for (const f of ["moveCursor", "cursorTo", "clearLine", "clearScreenDown"]) if (typeof o[f] !== "function") o[f] = () => true; ' +
    'process.argv = [process.execPath, process.env.ENSAIO_CLI].concat(JSON.parse(process.env.ENSAIO_ARGUMENTOS)); require(process.env.ENSAIO_CLI)'
  rodar(
    process.execPath,
    ['-e', comoTerminal],
    { env: { ...env, ENSAIO_CLI: cli, ENSAIO_ARGUMENTOS: JSON.stringify(argumentos), CI: 'false' } }
  )
  const unpacked = join(saida, 'win-unpacked')
  const instalador = join(saida, `Ensaio-Houdini-Setup-${versao}.exe`)
  guardasDoBuild(unpacked, versao)
  // O mesmo argumento que a release usa grava o serviço no latest.yml de verdade (o electron-builder o gera aqui).
  const noLatest = servicoNoLatest(readFileSync(join(saida, 'latest.yml'), 'utf8'))
  exigir(`serviço no latest.yml (${versao})`, noLatest === servico.valor, `o latest.yml do build ${versao} leva vendor.servicoDeTerminais ${noLatest}; esperado ${servico.valor}`)
  return { unpacked, exe: join(unpacked, `${PRODUTO}.exe`), instalador, servico }
}

/**
 * A configuração que o electron-builder de fato usou (`builder-effective-config.yaml`, na pasta de saída). O `appId`
 * define a chave de registro e, com ela, a pasta que o instalador troca: se um `-c.appId` deixasse de valer, o `/S`
 * instalaria por cima do Houdini real (revisão da U3, achado 4). Devolve os problemas; vazio, pode seguir.
 */
export function conferirConfigDoBuild(yaml) {
  const valorEm = (texto, re) => re.exec(texto)?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2') ?? null
  const blocoNsis = /^nsis:\r?\n((?:[ \t]+.*(?:\r?\n|$))+)/m.exec(yaml)?.[1] ?? ''
  const doNsis = (nome) => valorEm(blocoNsis, new RegExp(`^[ \\t]+${nome}:[ \\t]*(.+)$`, 'm'))
  const p = []
  const appId = valorEm(yaml, /^appId:[ \t]*(.+)$/m)
  const produto = valorEm(yaml, /^productName:[ \t]*(.+)$/m)
  if (appId !== APP_ID) p.push(`appId é ${appId ?? '(nenhum)'}, não ${APP_ID}`)
  if (!produto || /^houdini/i.test(produto) || produto !== PRODUTO) p.push(`productName é ${produto ?? '(nenhum)'}, não ${PRODUTO} (e não pode começar por "Houdini")`)
  for (const campo of ['shortcutName', 'uninstallDisplayName']) {
    const v = doNsis(campo)
    if (v !== PRODUTO) p.push(`nsis.${campo} é ${v ?? '(nenhum)'}, não ${PRODUTO}: o atalho do Houdini real seria trocado`)
  }
  return p
}

/** A-A7 e o appId (achado 4), antes de abrir ou instalar: o build é o de ensaio. */
function guardasDoBuild(unpacked, versao) {
  const efetiva = join(dirname(unpacked), 'builder-effective-config.yaml')
  const textoDaEfetiva = existsSync(efetiva) ? readFileSync(efetiva, 'utf8') : ''
  const problemas = conferirConfigDoBuild(textoDaEfetiva)
  if (problemas.length) throw new Error(`guarda: o build não é o de ensaio (${existsSync(efetiva) ? problemas.join('; ') : 'o electron-builder não gravou o builder-effective-config.yaml'})`)
  registrar('appId do build', true, `builder-effective-config.yaml: ${textoDaEfetiva.split(/\r?\n/).filter((l) => /^(appId|productName):|^\s+(shortcutName|uninstallDisplayName):/.test(l)).map((l) => l.trim()).join('; ')}`)
  const pacote = lerPackageDoAsar(unpacked)
  const yml = readFileSync(join(unpacked, 'resources', 'app-update.yml'), 'utf8')
  const cache = /^updaterCacheDirName:\s*(\S+)/m.exec(yml)?.[1]
  if (pacote.name !== NOME || pacote.version !== versao) throw new Error(`guarda A-A7: o package.json do build é ${pacote.name}@${pacote.version}`)
  if (cache !== `${NOME}-updater`) throw new Error(`guarda A-A7: o app-update.yml do build usa o cache ${cache}`)
  if (/publisherName/.test(yml)) throw new Error('guarda: o app-update.yml do ensaio tem publisherName')
  if (!existsSync(join(unpacked, `${PRODUTO}.exe`))) throw new Error(`guarda: o build não tem ${PRODUTO}.exe`)
  registrar('A-A7', true, `build ${versao}: package.json ${pacote.name}@${pacote.version}, app-update.yml com ${cache}, ${PRODUTO}.exe`)
}
function lerPackageDoAsar(unpacked) {
  // Leitura direta do asar: [4][tamanho do pickle do cabeçalho][4][tamanho do JSON][JSON]; os arquivos vêm depois.
  const buf = readFileSync(join(unpacked, 'resources', 'app.asar'))
  const tamanho = buf.readUInt32LE(12)
  const cabecalho = JSON.parse(buf.subarray(16, 16 + tamanho).toString('utf8'))
  const info = cabecalho.files['package.json']
  const base = 8 + buf.readUInt32LE(4)
  return JSON.parse(buf.subarray(base + Number(info.offset), base + Number(info.offset) + info.size).toString('utf8'))
}

// ---------------------------------------------------------------- o app de ensaio, pelo inspetor

/** Abre o app com o inspetor do processo principal em 127.0.0.1 e devolve o PID e a conexão. */
async function abrirApp(exe, rotulo, pasta) {
  const porta = await portaLivre()
  const saida = openSync(join(pasta, `app-${rotulo}.log`), 'a')
  const p = spawn(exe, [`--inspect=127.0.0.1:${porta}`], { env: ambienteDoApp(), stdio: ['ignore', saida, saida], detached: true, windowsHide: false })
  p.unref()
  log(`app de ensaio aberto (${rotulo}): pid ${p.pid}, inspetor na porta ${porta}`)
  const c = await conectar(porta)
  return { pid: p.pid, porta, ...c }
}

async function conectar(porta, prazo = 60_000) {
  const alvo = await esperar('o inspetor do app', async () => (await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json())[0], prazo, 300)
  const ws = new WebSocket(alvo.webSocketDebuggerUrl)
  await new Promise((ok, falha) => {
    ws.onopen = ok
    ws.onerror = () => falha(new Error('o inspetor recusou a conexão'))
  })
  let id = 0
  const pendentes = new Map()
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pendentes.has(d.id)) {
      pendentes.get(d.id)(d)
      pendentes.delete(d.id)
    }
  }
  ws.onclose = () => {
    for (const r of pendentes.values()) r({ error: { message: 'o app fechou o inspetor' } })
    pendentes.clear()
  }
  const enviar = (method, params) =>
    new Promise((r) => {
      id += 1
      pendentes.set(id, r)
      ws.send(JSON.stringify({ id, method, params }))
    })
  async function avaliar(expressao) {
    const r = await enviar('Runtime.evaluate', { expression: expressao, awaitPromise: true, returnByValue: true })
    if (r.error) throw new Error(r.error.message)
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text)
    return r.result?.result?.value
  }
  /** Roda na janela do app (o mesmo que a tela faz: a ponte window.orq e o DOM). */
  const naJanela = (js) =>
    avaliar(`(async () => { const { BrowserWindow } = process.mainModule.require('electron'); const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed()); if (!w || w.webContents.isLoading()) return undefined; return await w.webContents.executeJavaScript(${JSON.stringify(js)}, true) })()`)
  const estado = () =>
    naJanela(
      '(async () => { const e = await window.orq.estado(); return { atualizacao: e.atualizacao ?? null, servico: e.servico ?? null, sessoes: e.sessoes.map((s) => ({ id: s.id, estado: s.estado, encerrada: s.encerrada, claudeSessionId: s.claudeSessionId ?? null, retomada: s.retomada ?? null })), json: JSON.stringify(e) } })()'
    )
  const item = () => naJanela("(() => { const i = document.querySelector('.item-atualizacao'); return i ? { texto: i.innerText.replace(/\\s+/g, ' ').trim(), dica: i.title, botoes: [...i.querySelectorAll('button')].map((b) => b.innerText.trim()) } : null })()")
  /**
   * Clica no botão do item da faixa de cima com este rótulo (nulo: a versão, que procura agora), esperando a tela
   * desenhá-lo: o retrato chega à janela um instante depois do estado.
   */
  const botao = (rotulo, prazo = 15_000) =>
    esperar(
      `o botão "${rotulo ?? 'versão'}"`,
      () =>
        naJanela(
          `(() => { const lista = [...document.querySelectorAll('.item-atualizacao button')]; const b = ${rotulo === null ? "lista.find((x) => x.classList.contains('versao'))" : `lista.find((x) => x.innerText.trim() === ${JSON.stringify(rotulo)})`}; if (!b || b.disabled) return false; b.click(); return true })()`
        ),
      prazo,
      100
    )
  return { avaliar, naJanela, estado, item, botao, fechar: () => ws.close() }
}

/** "Sair" (o fim dele é `app.quit()`; no ensaio A não há terminal nem serviço a encerrar). Espera o processo sair. */
async function sairDoApp(a, relancarNaPorta = null) {
  // "Reiniciar o Houdini" relança com os mesmos argumentos; aqui só o inspetor muda de porta.
  const relancar = relancarNaPorta
    ? `app.relaunch({ args: process.argv.slice(1).filter((x) => !x.startsWith('--inspect')).concat('--inspect=127.0.0.1:${relancarNaPorta}') }); `
    : ''
  await a
    .avaliar(`(() => { const { app } = process.mainModule.require('electron'); ${relancar}setTimeout(() => app.quit(), 50); return true })()`)
    .catch(() => undefined)
  a.fechar()
  await esperar(`o app (pid ${a.pid}) sair`, () => !pidVivo(a.pid), 30_000)
}

/**
 * "Procurar agora" pela ponte da janela (o mesmo do clique na versão). O retrato do motor chega um ciclo depois do
 * serviço: se a consulta é recusada porque o serviço ainda está ocupado, tenta de novo.
 */
async function procurar(a) {
  await esperar('a consulta ser aceita', async () => (await a.naJanela('window.orq.procurarAtualizacao()'))?.ok === true, 30_000, 250)
}

async function estadoQue(a, descricao, cond, prazo = 60_000) {
  return esperar(descricao, async () => {
    const e = await a.estado()
    return e?.atualizacao && cond(e.atualizacao, e) ? e : null
  }, prazo, 200)
}

const diario = () => (existsSync(join(DADOS, 'atualizacao.log')) ? readFileSync(join(DADOS, 'atualizacao.log'), 'utf8') : '')
const instaladorNoCache = () => {
  const p = join(CACHE, 'pending')
  return existsSync(p) ? readdirSync(p).filter((n) => /\.exe$/i.test(n)).map((n) => join(p, n)) : []
}
function gravarJson(arquivo, valor) {
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(arquivo, `${JSON.stringify(valor, null, 2)}\n`)
}
function lerJson(arquivo) {
  return JSON.parse(readFileSync(arquivo, 'utf8'))
}

// ---------------------------------------------------------------- limpeza

/**
 * Os descendentes dos processos que `raiz` escolhe, pela árvore (`pai`). Um filho só conta se nasceu depois do pai: um
 * PID reaproveitado no lugar de um pai que morreu não faz de um processo alheio um descendente. Devolve pid e hora de
 * criação, para conferir que é o mesmo processo na hora de encerrar.
 */
export function descendentesDe(lista, raiz) {
  const porPid = new Map(lista.map((p) => [p.pid, p]))
  const dentro = new Set(lista.filter(raiz).map((p) => p.pid))
  const achados = new Set()
  for (let mudou = true; mudou; ) {
    mudou = false
    for (const p of lista) {
      if (achados.has(p.pid) || dentro.has(p.pid) || !(dentro.has(p.pai) || achados.has(p.pai))) continue
      const pai = porPid.get(p.pai)
      if (pai?.criado && p.criado && Date.parse(p.criado) < Date.parse(pai.criado)) continue
      achados.add(p.pid)
      mudou = true
    }
  }
  return lista.filter((p) => achados.has(p.pid)).map((p) => ({ pid: p.pid, criado: p.criado, nome: p.nome }))
}

/** Desinstala o ensaio, encerra o serviço dele, para o que ele abriu e apaga as pastas dele. Só nomes do ensaio. */
async function limpar(temporarias = []) {
  log('limpeza do ensaio')
  // Os diários vão junto do relatório antes de as pastas sumirem (diagnóstico de uma falha).
  if (arquivoDoRelatorio) {
    const destino = join(dirname(arquivoDoRelatorio), 'diarios')
    mkdirSync(destino, { recursive: true })
    const guardar = (arquivo, nome) => existsSync(arquivo) && copyFileSync(arquivo, join(destino, nome))
    guardar(join(DADOS, 'atualizacao.log'), 'atualizacao.log')
    for (const pasta of temporarias) for (const n of existsSync(pasta) ? readdirSync(pasta) : []) if (/^app-.*\.log$/.test(n)) guardar(join(pasta, n), n)
  }
  // As conversas que o app de ensaio abriu (o id de cada uma está no catálogo dele).
  const ids = existsSync(join(DADOS, 'sessoes.json')) ? (lerJson(join(DADOS, 'sessoes.json')).sessoes ?? []).map((r) => r.claudeSessionId).filter(Boolean) : []
  // U4 (revisão, achado 8): o que os agentes do ensaio abriram (bash, o ping do worker, o script do orquestrador),
  // pela árvore de processos, guardada agora, antes de encerrar qualquer coisa (depois os pais somem).
  const arvore = descendentesDe(processos(), (p) => /^claude\.exe$/i.test(p.nome ?? '') && ids.some((id) => (p.linha ?? '').includes(id)))
  const meus = (lista) =>
    lista.filter(
      (p) =>
        comecaCom(p.caminho, PROGRAMAS) ||
        comecaCom(p.caminho, BASE_DO_SERVICO) ||
        temporarias.some((pasta) => comecaCom(p.caminho, pasta) || (p.linha ?? '').toLowerCase().includes(pasta.toLowerCase())) ||
        (/^claude\.exe$/i.test(p.nome ?? '') && ids.some((id) => (p.linha ?? '').includes(id))) ||
        // U4: o script do orquestrador de ensaio (e o orq.mjs que ele roda), pela pasta do projeto de ensaio.
        (/^node\.exe$/i.test(p.nome ?? '') && (p.linha ?? '').toLowerCase().includes(PROJETO.toLowerCase())) ||
        arvore.some((d) => d.pid === p.pid && d.criado === p.criado) ||
        /^Ensaio-Houdini-Setup-/i.test(p.nome ?? '')
    )
  // 1. O serviço de terminais do ensaio: encerra os terminais pelo núcleo do protocolo.
  if (existsSync(join(DADOS, 'servico'))) {
    try {
      rodar(process.execPath, [join(app, 'scripts', 'servico.mjs'), 'encerrar', '--dados', DADOS], { tolerar: true })
    } catch (erro) {
      log(`servico encerrar: ${erro.message}`)
    }
  }
  // 2. Os apps de ensaio (instalado ou do build), sem /T: cada processo pelo PID.
  for (const p of meus(processos()).filter((x) => /Ensaio Houdini\.exe$/i.test(x.caminho ?? '') && !/--type=/.test(x.linha ?? ''))) {
    try {
      process.kill(p.pid)
    } catch {
      // já saiu
    }
  }
  await pausa(2_000)
  // 3. Desinstala em silêncio, se instalado.
  const desinstalador = join(PROGRAMAS, `Uninstall ${PRODUTO}.exe`)
  if (existsSync(desinstalador)) {
    log('desinstalando o Ensaio Houdini')
    rodar(desinstalador, ['/S'], { tolerar: true })
    await esperar('a desinstalação terminar', () => !existsSync(EXE_INSTALADO), 120_000, 500).catch((e) => log(e.message))
  }
  // 4. O serviço sai sozinho sem cliente e sem terminais; se não sair, é encerrado pelo PID.
  await esperar('o serviço do ensaio sair', () => !processos().some((p) => comecaCom(p.caminho, BASE_DO_SERVICO)), 90_000, 2_000).catch(() => undefined)
  for (const p of meus(processos())) {
    log(`encerrando o processo do ensaio que sobrou: ${p.nome} (pid ${p.pid})`)
    try {
      process.kill(p.pid)
    } catch {
      // já saiu
    }
  }
  await pausa(1_500)
  // 5. As pastas do ensaio.
  const transcricoes = join(homedir(), '.claude', 'projects', PROJETO.replace(/[^A-Za-z0-9]/g, '-'))
  for (const pasta of [PROGRAMAS, DADOS, CACHE, BASE_DO_SERVICO, PROJETO, transcricoes, ...temporarias]) {
    if (!existsSync(pasta)) continue
    try {
      rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
    } catch (erro) {
      log(`não consegui apagar ${pasta}: ${erro.message}`)
    }
  }
  if (existsSync(ATALHO)) rmSync(ATALHO, { force: true })
  const sobrou = [PROGRAMAS, DADOS, CACHE, BASE_DO_SERVICO, PROJETO, transcricoes, ATALHO, ...temporarias].filter((p) => existsSync(p))
  const chaves = chavesDeDesinstalacaoDoEnsaio()
  const inicioAuto = registroDoWindows('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')
  const processosQueSobraram = meus(processos())
  return { sobrou, chaves, iniciarComOWindows: /Ensaio Houdini/i.test(inicioAuto), processos: processosQueSobraram.map((p) => `${p.nome}:${p.pid}`) }
}

// ---------------------------------------------------------------- ensaio A

async function ensaioA(tmp, build1) {
  const feedDir = join(tmp, 'feed-a')
  mkdirSync(feedDir, { recursive: true })
  // O "instalador" inofensivo: cópia do whoami.exe, aumentada para o percentual aparecer subindo.
  const inofensivo = join(tmp, 'inofensivo.exe')
  copyFileSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe'), inofensivo)
  appendFileSync(inofensivo, Buffer.alloc(24 * 1024 * 1024))
  const NOME_9 = 'Ensaio-Houdini-Setup-9.9.9.exe'
  publicarNoFeed(feedDir, inofensivo, '0.0.1', { nome: 'Ensaio-Houdini-Setup-0.0.1.exe' })
  const feed = await abrirFeed(feedDir)
  try {
    rmSync(DADOS, { recursive: true, force: true })
    rmSync(CACHE, { recursive: true, force: true })
    gravarJson(join(DADOS, 'orquestrador.json'), { v: 1, janela: { width: 1280, height: 720, maximizada: false }, terminal: { ondeRodam: 'app' } })
    gravarJson(join(DADOS, 'atualizacao.local.json'), { feed: feed.url })

    // AT-A01, AT-A03: a versão na faixa; feed com a mesma versão: só a versão, com a hora da consulta e da próxima.
    let a = await abrirApp(build1.exe, 'a1', tmp)
    const e0 = await estadoQue(a, 'o estado da atualização', () => true, 60_000)
    const i0 = await esperar('o item da versão', () => a.item(), 30_000)
    exigir('AT-A01', e0.atualizacao.versao === '0.0.1' && /v0\.0\.1/.test(i0.texto) && /feed local/.test(i0.texto), `estado ${e0.atualizacao.versao}; item "${i0.texto}"`)
    const e1 = await estadoQue(a, 'a primeira consulta (10 s depois de abrir)', (x) => x.consultadaEm !== null, 60_000)
    const i1 = await a.item()
    exigir(
      'AT-A03',
      e1.atualizacao.situacao === 'sem-novidade' && /Última consulta às .*próxima às/.test(i1.dica) && feed.chamadas().join() === 'GET /latest.yml',
      `situação ${e1.atualizacao.situacao}; item "${i1.texto}"; dica "${i1.dica.replace(/\n/g, ' | ')}"; chamadas ${feed.chamadas().join(', ')}`
    )

    // S1 e AT-A02 (parte 1): a versão 9.9.9 no feed; clicar na versão procura agora; nada é baixado.
    publicarNoFeed(feedDir, inofensivo, '9.9.9', { nome: NOME_9 })
    await a.botao(null)
    const e2 = await estadoQue(a, 'disponível', (x) => x.situacao === 'disponivel', 30_000)
    const i2 = await a.item()
    exigir('S1', e2.atualizacao.nova === '9.9.9', `clique na versão consultou: "${i2.texto}" com ${i2.botoes.join(', ')}`)
    exigir('AT-A02 (cache vazio)', instaladorNoCache().length === 0 && !feed.chamadas().some((c) => c.endsWith('.exe')), `cache do updater sem instalador; chamadas ${feed.chamadas().join(', ')}`)

    // AT-A16 (parte): o token de teste não aparece no Estado nem no ambiente do processo principal.
    const ambiente = await a.avaliar('JSON.stringify(process.env)')
    exigir('AT-A16 (Estado e ambiente)', !e2.json.includes(TOKEN_DE_TESTE) && !ambiente.includes(TOKEN_DE_TESTE) && !ambiente.includes('github_pat_'), 'o token não está no retrato da tela nem no ambiente que os terminais herdam')

    // AT-A05: baixar com o percentual subindo; ao fim, pronta; o arquivo no cache tem o sha512 do latest.yml.
    feed.ritmo = 8 * 1024 * 1024
    const percentuais = []
    await a.botao('Baixar')
    await esperar('o download terminar', async () => {
      const e = await a.estado()
      const x = e?.atualizacao
      if (x?.situacao === 'baixando' && x.progresso !== null && percentuais.at(-1) !== x.progresso) percentuais.push(x.progresso)
      return x?.situacao === 'pronta' || x?.situacao === 'erro' ? x : null
    }, 120_000, 60)
    feed.ritmo = 0
    const e3 = await a.estado()
    const i3 = await a.item()
    const [noCache] = instaladorNoCache()
    const shaDoYml = /^sha512:\s*(\S+)/m.exec(readFileSync(join(feedDir, 'latest.yml'), 'utf8'))[1]
    exigir(
      'AT-A05',
      e3.atualizacao.situacao === 'pronta' && percentuais.length >= 3 && percentuais.every((p, i) => i === 0 || p > percentuais[i - 1]) && noCache && sha512Base64(noCache) === shaDoYml && i3.botoes.includes('Reiniciar para atualizar'),
      `percentuais vistos ${percentuais.join(', ')}; ${basename(noCache ?? '(nada)')} no cache com o sha512 do latest.yml; item com "${i3.botoes.join(', ')}"`
    )

    // AT-A06: "Sair" em pronta não instala; o app abre na mesma versão. Depois, "Reiniciar o Houdini".
    const antesDoDiario = diario().length
    await sairDoApp(a)
    await pausa(3_000)
    const semInstalador1 = !diario().slice(antesDoDiario).includes('Executing') && !processos().some((p) => p.nome === NOME_9) && !existsSync(join(DADOS, 'atualizacao.json'))
    a = await abrirApp(build1.exe, 'a2', tmp)
    // AT-A02: abrir com a versão maior no feed e esperar até 60 s.
    const e4 = await estadoQue(a, 'disponível ao abrir', (x) => x.situacao === 'disponivel', 60_000)
    exigir('AT-A02', e4.atualizacao.nova === '9.9.9', `aberto de novo: "v9.9.9 disponível" em menos de 60 s (consultada ${new Date(e4.atualizacao.consultadaEm).toISOString()})`)
    const exesAntes = feed.chamadas().filter((c) => c.endsWith('.exe')).length
    await a.botao('Baixar')
    await estadoQue(a, 'pronta (do cache)', (x) => x.situacao === 'pronta', 60_000)
    const naoBaixouDeNovo = feed.chamadas().filter((c) => c.endsWith('.exe')).length === exesAntes
    const d2 = diario().length
    const portaNova = await portaLivre()
    await sairDoApp(a, portaNova)
    a = await esperarRelancado(build1.exe, portaNova)
    const e5 = await estadoQue(a, 'o app relançado', () => true, 60_000)
    await pausa(2_000)
    const semInstalador2 = !diario().slice(d2).includes('Executing') && !processos().some((p) => p.nome === NOME_9)
    exigir(
      'AT-A06',
      semInstalador1 && semInstalador2 && e5.atualizacao.versao === '0.0.1',
      `"Sair" e "Reiniciar o Houdini" (app.quit e app.relaunch + app.quit) em pronta: nenhum instalador rodou, nenhum registro pendente, o app segue na ${e5.atualizacao.versao}; o download refeito veio do cache (${naoBaixouDeNovo ? 'sem baixar de novo' : 'baixou de novo'})`
    )

    // AT-A11: falha de rede numa consulta automática fica quieta; os casos de erro com "Tentar de novo".
    feed.modo = 'fora'
    const d3 = diario().length
    await sairDoApp(a)
    a = await abrirApp(build1.exe, 'a3', tmp)
    await esperar('a consulta automática com o feed fora do ar', () => diario().slice(d3).includes('consulta automática falhou'), 60_000, 500)
    const quieta = await a.estado()
    registrar('AT-A11 (rede, quieta)', quieta.atualizacao.situacao !== 'erro', `feed fora do ar na consulta automática: segue "${quieta.atualizacao.situacao}", próxima tentativa às ${new Date(quieta.atualizacao.proximaConsultaEm).toISOString()}`)
    await procurar(a)
    const casos = []
    let e = await estadoQue(a, 'erro sem conexão', (x) => x.situacao === 'erro', 30_000)
    casos.push(['feed fora do ar', e.atualizacao.motivo, /Sem conexão com o feed local/.test(e.atualizacao.motivo)])
    feed.modo = 'normal'
    await a.botao('Tentar de novo')
    e = await estadoQue(a, 'disponível depois do Tentar de novo', (x) => x.situacao === 'disponivel', 30_000)
    casos.push(['Tentar de novo (consulta)', e.atualizacao.situacao, true])
    feed.modo = '401'
    await procurar(a)
    e = await estadoQue(a, 'erro 401', (x) => x.situacao === 'erro' && /recusou/.test(x.motivo), 30_000)
    casos.push(['token recusado (401)', e.atualizacao.motivo, /recusou o token de leitura/.test(e.atualizacao.motivo)])
    feed.modo = 'normal'
    renameSync(join(feedDir, 'latest.yml'), join(feedDir, 'latest.yml.fora'))
    await a.botao('Tentar de novo')
    e = await estadoQue(a, 'erro sem latest.yml', (x) => x.situacao === 'erro' && /incompleta/.test(x.motivo), 30_000)
    casos.push(['release sem latest.yml', e.atualizacao.motivo, /incompleta/.test(e.atualizacao.motivo)])
    renameSync(join(feedDir, 'latest.yml.fora'), join(feedDir, 'latest.yml'))
    publicarNoFeed(feedDir, join(feedDir, NOME_9), '9.9.9', { nome: NOME_9, sha512: Buffer.alloc(64, 1).toString('base64') })
    await a.botao('Tentar de novo')
    await estadoQue(a, 'disponível com o sha512 trocado', (x) => x.situacao === 'disponivel', 30_000)
    await a.botao('Baixar')
    e = await estadoQue(a, 'erro no download', (x) => x.situacao === 'erro' && /não confere/.test(x.motivo), 60_000)
    casos.push(['arquivo com sha512 diferente', e.atualizacao.motivo, /não confere/.test(e.atualizacao.motivo) && e.atualizacao.etapa === 'download'])
    // O retrato do motor chega um ciclo depois do serviço: a volta ao mesmo erro é conferida pelo diário, escrito na hora.
    const d6 = diario().length
    await a.botao('Tentar de novo')
    await esperar('o download refeito falhar de novo', () => /baixando a 9\.9\.9[\s\S]*download falhou: O arquivo baixado não confere/.test(diario().slice(d6)), 60_000, 100)
    e = await estadoQue(a, 'erro no download de novo', (x) => x.situacao === 'erro' && /não confere/.test(x.motivo), 60_000)
    casos.push(['Tentar de novo (download) refaz o download', e.atualizacao.etapa, e.atualizacao.etapa === 'download'])
    publicarNoFeed(feedDir, join(feedDir, NOME_9), '9.9.9', { nome: NOME_9 })
    await procurar(a)
    await estadoQue(a, 'disponível', (x) => x.situacao === 'disponivel', 30_000)
    await a.botao('Baixar')
    await estadoQue(a, 'pronta', (x) => x.situacao === 'pronta', 60_000)
    exigir('AT-A11', casos.every((c) => c[2]), casos.map((c) => `${c[0]}: "${c[1]}"`).join('; '))

    // AT-A12: o arquivo baixado some do cache antes do clique: o app segue aberto, erro, nada disparado.
    for (const f of instaladorNoCache()) rmSync(f)
    const d4 = diario().length
    await a.botao('Reiniciar para atualizar')
    e = await estadoQue(a, 'erro do instalador ausente', (x) => x.situacao === 'erro' && /não está mais no disco/.test(x.motivo), 15_000)
    await pausa(2_000)
    exigir(
      'AT-A12',
      pidVivo(a.pid) && /não está mais no disco/.test(e.atualizacao.motivo) && !diario().slice(d4).includes('Executing') && !existsSync(join(DADOS, 'atualizacao.json')),
      `app aberto (pid ${a.pid}); "${e.atualizacao.motivo}" (etapa ${e.atualizacao.etapa}); nenhum disparo; sem registro pendente`
    )

    // AT-A13 (e a ordem do clique no app de verdade): o "instalador" inofensivo roda e não instala; ao abrir, o aviso.
    await a.botao('Tentar de novo')
    await estadoQue(a, 'pronta de novo', (x) => x.situacao === 'pronta', 60_000)
    const d5 = diario().length
    await a.botao('Reiniciar para atualizar')
    // Com o inspetor conectado, o Node segura o fim do processo ("Waiting for the debugger to disconnect"): solta já.
    a.fechar()
    await esperar('o app sair para o instalador', () => !pidVivo(a.pid), 30_000)
    const pendente = existsSync(join(DADOS, 'atualizacao.json')) ? lerJson(join(DADOS, 'atualizacao.json')) : null
    const disparo = diario().slice(d5)
    const ordem = ['saindo para instalar a 9.9.9', 'Install on explicit quitAndInstall', 'Executing:'].map((m) => disparo.indexOf(m))
    registrar(
      'AT-A08 (no app)',
      pendente?.instalando?.de === '0.0.1' && pendente.instalando.para === '9.9.9' && ordem.every((i, k) => i >= 0 && (k === 0 || i > ordem[k - 1])) && /--updated,\/S,--force-run/.test(disparo),
      `registro pendente ${JSON.stringify(pendente)}; no diário, nesta ordem: saída para instalar, quitAndInstall, disparo com --updated /S --force-run`
    )
    a = await abrirApp(build1.exe, 'a4', tmp)
    e = await estadoQue(a, 'o aviso de instalação que não terminou', (x) => x.situacao === 'erro' && x.etapa === 'instalacao', 30_000)
    const i13 = await a.item()
    await pausa(15_000)
    const depois = await a.estado()
    exigir(
      'AT-A13',
      e.atualizacao.motivo === 'A instalação da versão 9.9.9 não terminou; o Houdini segue na 0.0.1' && e.atualizacao.etapa === 'instalacao' && i13.botoes.includes('Tentar de novo') && !existsSync(join(DADOS, 'atualizacao.json')) && depois.atualizacao.situacao === 'erro',
      `"${e.atualizacao.motivo}" com ${i13.botoes.join(', ')}; o registro foi apagado; 25 s depois segue em erro`
    )
    await sairDoApp(a)

    // AT-A19: feed fora de 127.0.0.1 no arquivo local: recusado, sem consulta.
    gravarJson(join(DADOS, 'atualizacao.local.json'), { feed: 'http://192.168.0.10:8080/' })
    const chamadas19 = feed.chamadas().length
    a = await abrirApp(build1.exe, 'a5', tmp)
    e = await estadoQue(a, 'o erro do feed recusado', (x) => x.situacao === 'erro', 30_000)
    await pausa(15_000)
    exigir(
      'AT-A19',
      /só pode apontar para http:\/\/127\.0\.0\.1/.test(e.atualizacao.motivo) && e.atualizacao.etapa === null && feed.chamadas().length === chamadas19 && /atualização sem consulta/.test(diario()),
      `"${e.atualizacao.motivo}"; nenhuma consulta em 25 s`
    )
    await sairDoApp(a)
    gravarJson(join(DADOS, 'atualizacao.local.json'), { feed: feed.url })

    // AT-A16 (diário): o token de teste nunca chegou ao atualizacao.log.
    exigir('AT-A16 (diário)', !diario().includes(TOKEN_DE_TESTE), 'o atualizacao.log do ensaio não tem o token')
  } finally {
    await feed.fechar()
  }
}

/** Depois de `app.relaunch()`: acha o processo novo do mesmo executável e conecta no mesmo inspetor. */
async function esperarRelancado(exe, porta) {
  const p = await esperar('o app relançado', () => processos().find((x) => x.caminho && resolve(x.caminho).toLowerCase() === resolve(exe).toLowerCase() && !/--type=/.test(x.linha ?? '')), 60_000, 1_000)
  const c = await conectar(porta)
  log(`app relançado: pid ${p.pid}`)
  return { pid: p.pid, porta, ...c }
}

// ---------------------------------------------------------------- dev (AT-A15)

async function ensaioDev(tmp) {
  const dados = join(tmp, 'dev-dados')
  gravarJson(join(dados, 'orquestrador.json'), { v: 1, terminal: { ondeRodam: 'app' } })
  const porta = await portaLivre()
  const electron = join(app, 'node_modules', 'electron', 'dist', 'electron.exe')
  const saida = openSync(join(tmp, 'app-dev.log'), 'a')
  const p = spawn(electron, ['.', `--user-data-dir=${dados}`, `--inspect=127.0.0.1:${porta}`], { cwd: app, env: ambienteDoApp(), stdio: ['ignore', saida, saida], detached: true })
  p.unref()
  const a = { pid: p.pid, porta, ...(await conectar(porta)) }
  const e = await estadoQue(a, 'o estado em desenvolvimento', () => true, 60_000)
  const i = await esperar('o item da versão', () => a.item(), 30_000)
  await pausa(12_000)
  exigir(
    'AT-A15',
    e.atualizacao.situacao === 'desligada' && e.atualizacao.motivo === 'atualização desligada em desenvolvimento' && /^v\d+\.\d+\.\d+$/.test(i.texto) && !existsSync(join(dados, 'atualizacao.log')),
    `fora do app empacotado: "${i.texto}", dica "${i.dica.replace(/\n/g, ' | ')}"; nenhum diário, nenhuma consulta`
  )
  await sairDoApp(a)
}

// ---------------------------------------------------------------- ensaio B

const PEDIDO =
  'ENSAIO AUTOMÁTICO DA ATUALIZAÇÃO DO HOUDINI (U3). Não é trabalho de verdade: não proponha task, não abra worker, não crie nem altere arquivo e não rode comandos. Responda só "ok, ensaio" e pare.'

/** Abre uma conversa no app de ensaio e espera o agente parar de trabalhar (aceita a confiança da pasta, se pedir). */
async function abrirConversa(a, projetoId, rotulo) {
  const { sessao } = await a.naJanela(`window.orq.novaConversa(${JSON.stringify(projetoId)}, ${JSON.stringify(PEDIDO)}, [], 'ultra-economico')`)
  log(`conversa ${rotulo} aberta no terminal ${sessao}`)
  let tela = ''
  const s = await esperar(
    `o agente da conversa ${rotulo} parar de trabalhar`,
    async () => {
      const e = await a.estado()
      const x = e?.sessoes.find((y) => y.id === sessao)
      if (x && x.estado !== 'working' && x.claudeSessionId) return x
      tela = (await a.naJanela(`window.orq.anexarTerminal(${JSON.stringify(sessao)}, 120, 32).then(async (t) => { await window.orq.desanexarTerminal(${JSON.stringify(sessao)}); return t })`)) ?? ''
      if (/trust (the files in )?this folder|Do you trust/i.test(tela)) await a.naJanela(`window.orq.escreverNoTerminal(${JSON.stringify(sessao)}, '\\r')`)
      return null
    },
    6 * 60_000,
    3_000
  )
  return s
}

const processosDaConversa = (uuid) => processos().filter((p) => /^claude\.exe$/i.test(p.nome ?? '') && (p.linha ?? '').includes(uuid))

async function ensaioB(tmp, build1, build2) {
  // AT-A14: build sem token, sem arquivo local: nenhuma chamada e o motivo.
  rmSync(DADOS, { recursive: true, force: true })
  rmSync(CACHE, { recursive: true, force: true })
  gravarJson(join(DADOS, 'orquestrador.json'), { v: 1, terminal: { ondeRodam: 'app' } })
  let a = await abrirApp(build2.exe, 'b0', tmp)
  let e = await estadoQue(a, 'o erro sem token', (x) => x.situacao === 'erro', 30_000)
  await pausa(12_000)
  exigir(
    'AT-A14',
    e.atualizacao.motivo === 'este build não tem o token de leitura das releases' && e.atualizacao.etapa === null && /atualização sem consulta: este build não tem o token/.test(diario()) && !/updater: feed/.test(diario()),
    `"${e.atualizacao.motivo}"; o updater nem foi configurado: nenhuma chamada`
  )
  await sairDoApp(a)
  rmSync(DADOS, { recursive: true, force: true })

  // Instala o 0.0.1 de ensaio, em silêncio. Guardas antes e depois.
  const antes = { atalhoReal: existsSync(join(dirname(ATALHO), 'Houdini.lnk')) ? statSync(join(dirname(ATALHO), 'Houdini.lnk')).mtimeMs : null, instalado: retrato(REAIS.instalado) }
  if (existsSync(PROGRAMAS)) throw new Error(`guarda: ${PROGRAMAS} já existe antes de instalar`)
  log('instalando o Ensaio Houdini 0.0.1 (silencioso)')
  rodar(build1.instalador, ['/S'])
  await esperar('a instalação do 0.0.1', () => existsSync(EXE_INSTALADO), 120_000, 500)
  const chaves = chavesDeDesinstalacaoDoEnsaio()
  const atalhoReal = existsSync(join(dirname(ATALHO), 'Houdini.lnk')) ? statSync(join(dirname(ATALHO), 'Houdini.lnk')).mtimeMs : null
  exigir(
    'instalação do ensaio',
    existsSync(EXE_INSTALADO) && existsSync(ATALHO) && chaves.length === 1 && atalhoReal === antes.atalhoReal && diferenca(antes.instalado, retrato(REAIS.instalado)).length === 0,
    `${EXE_INSTALADO}; atalho "${PRODUTO}" no menu Iniciar; chave ${chaves.join(', ')}; o atalho e a pasta do Houdini real não mudaram`
  )

  // O feed serve o instalador 0.0.2 de verdade.
  const feedDir = join(tmp, 'feed-b')
  mkdirSync(feedDir, { recursive: true })
  publicarNoFeed(feedDir, build2.instalador, '0.0.2', { servico: build2.servico.valor })
  const feed = await abrirFeed(feedDir)
  try {
    mkdirSync(PROJETO, { recursive: true })
    const projetoId = 'ensaio-u3'
    gravarJson(join(DADOS, 'atualizacao.local.json'), { feed: feed.url })
    gravarJson(join(DADOS, 'orquestrador.json'), {
      v: 1,
      janela: { width: 1280, height: 760, maximizada: false },
      terminal: { ondeRodam: 'servico' },
      projetos: [{ id: projetoId, nome: 'ensaio-u3', caminho: PROJETO, origem: 'app', orcaId: null, adicionadoEm: new Date().toISOString() }]
    })

    // Terminal S, no serviço.
    a = await abrirApp(EXE_INSTALADO, 'b1', tmp)
    await estadoQue(a, 'o app instalado', (x) => x.versao === '0.0.1', 60_000)
    await esperar('o serviço de terminais ligado', async () => (await a.estado())?.servico?.situacao === 'ligado', 180_000, 1_000)
    const s = await abrirConversa(a, projetoId, 'S (serviço)')
    await sairDoApp(a)
    const orq = lerJson(join(DADOS, 'orquestrador.json'))
    orq.terminal = { ...orq.terminal, ondeRodam: 'app' }
    gravarJson(join(DADOS, 'orquestrador.json'), orq)

    // Terminal A, dentro do app; S volta reanexado.
    a = await abrirApp(EXE_INSTALADO, 'b2', tmp)
    e = await estadoQue(a, 'S reanexado', (_x, est) => est.sessoes.some((y) => y.id === s.id && !y.encerrada), 60_000)
    const conversaA = await abrirConversa(a, projetoId, 'A (dentro do app)')
    await procurar(a)
    await estadoQue(a, 'v0.0.2 disponível', (x) => x.situacao === 'disponivel' && x.nova === '0.0.2', 60_000)
    await a.botao('Baixar')
    await estadoQue(a, 'v0.0.2 baixada', (x) => x.situacao === 'pronta', 180_000)

    // Antes do clique: quem está vivo, e onde.
    const servicoAntes = processos().filter((p) => comecaCom(p.caminho, BASE_DO_SERVICO) && !/--type=/.test(p.linha ?? ''))
    const sAntes = processosDaConversa(s.claudeSessionId)
    const aAntes = processosDaConversa(conversaA.claudeSessionId)
    log(`antes: app ${a.pid}; serviço ${servicoAntes.map((p) => p.pid).join(',')}; S ${sAntes.map((p) => p.pid).join(',')}; A ${aAntes.map((p) => p.pid).join(',')}`)
    // U4 (D-020): com um terminal de dentro do app, mesmo parado, o clique pergunta antes; "Atualizar mesmo assim".
    const arquivoDeCaixas = join(tmp, 'caixas-b.jsonl')
    await interceptarCaixas(a, arquivoDeCaixas, [0])

    // O clique.
    const t0 = Date.now()
    const pidAntigo = a.pid
    await a.botao('Reiniciar para atualizar')
    const caixaB = await esperar('a pergunta antes de atualizar', () => caixas(arquivoDeCaixas)[0], 20_000, 200)
    exigir('U4 aviso antes (B)', /^A atualização fecha 1 terminal de dentro do app/.test(caixaB.mensagem) && caixaB.resposta === 0, `"${caixaB.mensagem}": Atualizar mesmo assim`)
    // Solta o inspetor já: com ele conectado o app não termina sozinho, e o instalador o fecharia à força.
    a.fechar()
    const janelasDoInstalador = []
    const novo = await esperar(
      'o app reaberto pelo instalador',
      () => {
        const lista = processos()
        for (const p of lista.filter((x) => /^Ensaio-Houdini-Setup-/i.test(x.nome ?? ''))) {
          const janela = powershell(`(Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue).MainWindowHandle`).trim()
          janelasDoInstalador.push(janela)
        }
        return !pidVivo(pidAntigo) && lista.find((x) => resolve(x.caminho ?? 'x').toLowerCase() === resolve(EXE_INSTALADO).toLowerCase() && !/--type=/.test(x.linha ?? '') && Date.parse(x.criado) > t0)
      },
      120_000,
      500
    )
    a.fechar()
    await esperar('o diário do app novo', () => diario().includes('atualização: aberto na 0.0.2, atualizado da 0.0.1'), 60_000, 500)
    const t1 = Date.now()
    const versaoDoExe = powershell(`(Get-Item '${EXE_INSTALADO}').VersionInfo.ProductVersion`).trim()
    exigir(
      'AT-A07',
      t1 - t0 <= 90_000 && /0\.0\.2/.test(versaoDoExe) && /--updated/.test(novo.linha ?? '') && janelasDoInstalador.every((j) => j === '0' || j === ''),
      `do clique ao app reaberto na 0.0.2: ${((t1 - t0) / 1000).toFixed(1)} s; executável ${versaoDoExe}; reaberto com "${(novo.linha ?? '').replace(/^.*?\.exe"?\s*/, '')}"; o instalador não abriu janela (${janelasDoInstalador.length} amostras)`
    )
    registrar('A-A10', true, 'o instalador baixado pelo app rodou sem caixa do SmartScreen (a instalação terminou sozinha)')

    // AT-A09: depois de reabrir, S no mesmo processo (ou retomado, se o serviço caiu); A de volta por --resume, parado.
    await pausa(25_000)
    const servicoDepois = processos().filter((p) => comecaCom(p.caminho, BASE_DO_SERVICO) && !/--type=/.test(p.linha ?? ''))
    const sDepois = processosDaConversa(s.claudeSessionId)
    const aDepois = await esperar('A retomada', () => {
      const l = processosDaConversa(conversaA.claudeSessionId)
      return l.length && l.every((p) => Date.parse(p.criado) > t0) ? l : null
    }, 90_000, 2_000).catch(() => processosDaConversa(conversaA.claudeSessionId))
    const catalogo = lerJson(join(DADOS, 'sessoes.json')).sessoes
    const regS = catalogo.find((r) => r.id === s.id)
    const mesmoServico = servicoAntes.length === 1 && servicoDepois.some((p) => p.pid === servicoAntes[0].pid)
    const sMesmo = sAntes.length === 1 && sDepois.length === 1 && sDepois[0].pid === sAntes[0].pid
    const aRetomada = aDepois.length === 1 && /--resume/.test(aDepois[0].linha ?? '') && !aAntes.some((p) => pidVivo(p.pid) && p.pid !== aDepois[0].pid)
    exigir(
      'AT-A09',
      sMesmo && aRetomada && !regS?.encerradaEm,
      `serviço ${mesmoServico ? `o mesmo (pid ${servicoAntes[0]?.pid})` : 'trocado'}; S no mesmo processo (pid ${sAntes[0]?.pid} → ${sDepois.map((p) => p.pid).join(',')}), sem segunda cópia; A: o processo de dentro do app (pid ${aAntes.map((p) => p.pid).join(',')}) saiu e voltou um só, por --resume (pid ${aDepois.map((p) => p.pid).join(',')}); nenhuma conversa em dois processos`
    )
    registrar('A-A1', true, 'quitAndInstall(true, true) com o instalador assistido: instalou em silêncio, na mesma pasta, e reabriu o app')
    registrar('A-A5', mesmoServico && sMesmo, `o instalador ${mesmoServico && sMesmo ? 'não alcançou' : 'alcançou'} o serviço de terminais vivo`)
    capturarJanela(novo.pid, join(tmp, 'reaberto-0.0.2.png'))
  } finally {
    await feed.fechar()
  }
}

// ---------------------------------------------------------------- ensaio C (U4)

const ORQ_MJS = join(raizDoRepo, 'plugin', 'skill', 'orq', 'scripts', 'orq.mjs')
const PEDIDO_DENTRO =
  'ENSAIO AUTOMÁTICO DA ATUALIZAÇÃO DO HOUDINI (U4). Não é trabalho de verdade: não proponha task, não abra worker, não crie nem altere arquivo e não rode comandos. Responda só "ok, ensaio" e pare.'
const pedidoDoOrquestrador = (script) =>
  `ENSAIO AUTOMÁTICO DA ATUALIZAÇÃO DO HOUDINI (U4). Não é trabalho de verdade e não siga o fluxo da skill: não crie nem proponha task, não registre nada, não escreva arquivo e não rode nenhum outro comando. Rode uma vez, na ferramenta Bash, com timeout de 600000 ms, exatamente este comando: node "${script}" e espere ele terminar (leva alguns minutos: abre um worker de ensaio e espera por ele). Quando terminar, responda só "ok, orquestrador" e pare.`
const BRIEF_DO_WORKER =
  'ENSAIO AUTOMÁTICO DA ATUALIZAÇÃO DO HOUDINI (U4). Não é trabalho de verdade: não crie nem altere arquivo e não rode nenhum outro comando. Rode uma vez, na ferramenta Bash, com timeout de 600000 ms, exatamente este comando: ping -n 200 127.0.0.1 e espere terminar (leva uns 3 minutos). Depois responda só "ok, worker" e pare.\n'

/**
 * O script que o orquestrador de ensaio roda (um comando só, que segura o turno dele): abre o worker pelo orq.mjs,
 * pelo canal do serviço (as variáveis ORQ_APP_* do terminal dele), e espera o worker parar. Grava o que aconteceu.
 */
export function scriptDoOrquestrador(pasta) {
  return `// Gerado pelo ensaio da U4 (npm run ensaio:atualizacao). Roda no terminal do orquestrador de ensaio.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const ORQ = ${JSON.stringify(ORQ_MJS)}
const PASTA = ${JSON.stringify(pasta)}
const em = (nome) => PASTA + '\\\\' + nome
const pausa = (ms) => new Promise((r) => setTimeout(r, ms))
const orq = (...args) => JSON.parse(execFileSync(process.execPath, [ORQ, ...args, '--projeto', PASTA], { encoding: 'utf8' }))
const fim = { inicio: Date.now() }
try {
  for (let i = 0; i < 240 && !existsSync(em('ensaio-task.txt')); i += 1) await pausa(500)
  const task = readFileSync(em('ensaio-task.txt'), 'utf8').trim()
  // O app só vê a task no próximo retrato do motor: uma recusa por "task confirmada" logo depois de criá-la é tentada de novo.
  for (let i = 0; ; i += 1) {
    try {
      fim.worker = orq('worker', 'abrir', '--task', task, '--papel', 'ensaio-u4', '--brief', em('brief-worker.md'), '--pasta', PASTA, '--modelo', 'claude-haiku-5-5', '--effort', 'low', '--motivo-modelo', 'ensaio da U4: worker no meio de um turno')
      break
    } catch (erro) {
      if (i >= 30 || !/task confirmada/.test(String(erro.stderr || erro.message))) throw erro
      await pausa(2000)
    }
  }
  writeFileSync(em('ensaio-worker.json'), JSON.stringify(fim.worker))
  console.log('worker aberto: ' + fim.worker.id)
  fim.esperarComecou = Date.now()
  fim.esperar = orq('worker', 'esperar', '--id', fim.worker.id, '--limite', '420')
  console.log('worker esperado: ' + JSON.stringify(fim.esperar).slice(0, 200))
} catch (erro) {
  fim.erro = String(erro.stderr || erro.message).slice(0, 2000)
  console.log('falhou: ' + fim.erro)
}
fim.fim = Date.now()
writeFileSync(em('ensaio-orq-fim.json'), JSON.stringify(fim, null, 2))
`
}

/**
 * As caixas nativas do app de ensaio passam por aqui (o app não muda): cada uma vai para `arquivo`, com a resposta da
 * fila; sem fila, o botão de cancelar (o mesmo do Esc). Instalado de novo em cada app aberto pelo inspetor.
 */
async function interceptarCaixas(a, arquivo, respostas = []) {
  await a.avaliar(
    `(() => { const { dialog } = process.mainModule.require('electron'); const fs = process.mainModule.require('fs'); globalThis.__respostasDoEnsaio = ${JSON.stringify(respostas)}; dialog.showMessageBox = async (...args) => { const o = args.find((x) => x && typeof x === 'object' && 'message' in x) || {}; const r = globalThis.__respostasDoEnsaio.length ? globalThis.__respostasDoEnsaio.shift() : (o.cancelId ?? (o.buttons || []).length - 1); fs.appendFileSync(${JSON.stringify(arquivo)}, JSON.stringify({ em: Date.now(), mensagem: o.message, detalhe: o.detail, botoes: o.buttons, resposta: r }) + '\\n'); return { response: r, checkboxChecked: false } }; return true })()`
  )
}
const responderCaixas = (a, respostas) => a.avaliar(`(() => { globalThis.__respostasDoEnsaio = ${JSON.stringify(respostas)}; return true })()`)
const caixas = (arquivo) => (existsSync(arquivo) ? readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

// O avanço do cursor (ESC[nC) é como o Claude Code às vezes desenha os espaços: vira espaços antes de tirar o resto.
export const semAnsi = (t) => String(t ?? '').replace(/\x1b\[(\d*)C/g, (_, n) => ' '.repeat(Number(n || 1))).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[()][0-9A-Za-z]|\x1b[=>78]/g, '')
const linhasDaTela = (t) => semAnsi(t).split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim())
/** A tela de um terminal, do jeito que a janela a recebe (anexar e desanexar no mesmo tamanho). */
const telaDe = (a, id) => a.naJanela(`window.orq.anexarTerminal(${JSON.stringify(id)}, 120, 40).then(async (t) => { await window.orq.desanexarTerminal(${JSON.stringify(id)}); return t })`)
/**
 * As últimas linhas da tela do Claude Code são a área viva: o contador do comando em andamento, o spinner, a caixa de
 * texto e o rodapé, que mudam sozinhos a cada segundo.
 */
const AREA_VIVA = 8
/**
 * A tela de antes está na de depois: toda linha acima da área viva tem de estar lá (o histórico e a rolagem); as da
 * área viva podem ter mudado com o tempo. Devolve as que faltam, para o relatório.
 */
export function telaInteira(antes, depois) {
  // O marcador do começo da linha de uma ferramenta em andamento ("●") pisca: compara o texto sem ele.
  const semMarcador = (l) => l.replace(/^[\s●○◯⏺•·✶✻✳✢✽*]+/u, '').trim()
  const a = linhasDaTela(antes).map(semMarcador).filter(Boolean)
  const d = new Set(linhasDaTela(depois).map(semMarcador))
  const faltam = a.map((l, i) => ({ l, i })).filter((x) => !d.has(x.l))
  const historico = faltam.filter((x) => x.i < a.length - AREA_VIVA)
  return { linhas: a.length, presentes: a.length - faltam.length, faltam: faltam.map((x) => x.l), ok: a.length > AREA_VIVA && historico.length === 0, historico: historico.map((x) => x.l) }
}
/** Guarda as duas telas no relatório (evidência de "telas inteiras"). */
function guardarTelas(tmp, nome, antes, depois) {
  for (const [sufixo, t] of [['antes', antes], ['depois', depois]]) {
    const arquivo = join(tmp, `tela-${nome}-${sufixo}.txt`)
    writeFileSync(arquivo, linhasDaTela(t).join('\n'))
    if (arquivoDoRelatorio) copyFileSync(arquivo, join(dirname(arquivoDoRelatorio), basename(arquivo)))
  }
}

/** O texto final do agente depois de um instante, lido da transcrição dele (o turno seguiu e terminou). */
function respostaDepoisDe(claudeSessionId, desde, padrao) {
  const arquivo = join(homedir(), '.claude', 'projects', PROJETO.replace(/[^A-Za-z0-9]/g, '-'), `${claudeSessionId}.jsonl`)
  if (!existsSync(arquivo)) return null
  for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
    if (!linha.includes('"assistant"')) continue
    try {
      const e = JSON.parse(linha)
      const textos = (e.message?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text)
      if (e.type === 'assistant' && Date.parse(e.timestamp) > desde && textos.some((x) => padrao.test(x))) return { em: e.timestamp, texto: textos.join(' ').slice(0, 120) }
    } catch {
      // linha pela metade
    }
  }
  return null
}

const processosDoServico = () => processos().filter((p) => comecaCom(p.caminho, BASE_DO_SERVICO) && /terminais\.exe$/i.test(p.caminho ?? ''))

/** O app reaberto pelo instalador (sem inspetor): espera, confere, e o troca por um com inspetor (Finalizar tarefa). */
async function reabertoPeloInstalador(pidAntigo, t0, versao, tmp, rotulo) {
  const novo = await esperar(
    `o app reaberto pelo instalador na ${versao}`,
    () => !pidVivo(pidAntigo) && processos().find((x) => resolve(x.caminho ?? 'x').toLowerCase() === resolve(EXE_INSTALADO).toLowerCase() && !/--type=/.test(x.linha ?? '') && Date.parse(x.criado) > t0),
    150_000,
    500
  )
  await esperar('o diário do app novo', () => diario().includes(`atualização: aberto na ${versao}`), 60_000, 500)
  const segundos = (Date.now() - t0) / 1000
  // Tempo para o app novo reanexar e entregar o que o serviço guardou (o mesmo que o Marcus veria).
  await pausa(12_000)
  capturarJanela(novo.pid, join(tmp, `${rotulo}-reaberto-${versao}.png`))
  // Sem inspetor no app que o instalador abriu: "Finalizar tarefa" só nele (sem /T), e um novo com inspetor. Os
  // terminais do serviço sobrevivem a isso (AT-S02 da U1).
  process.kill(novo.pid)
  await esperar('o app reaberto sair', () => !pidVivo(novo.pid), 30_000, 250)
  // Os processos filhos dele (tela, GPU) seguram a trava de instância única um instante depois: reaberto antes disso,
  // o app novo sai como segunda instância (visto no ensaio do retrabalho).
  const doExe = () => processos().filter((x) => resolve(x.caminho ?? 'x').toLowerCase() === resolve(EXE_INSTALADO).toLowerCase())
  await esperar('os processos do app reaberto saírem', () => doExe().length === 0, 30_000, 500)
  const a = await abrirApp(EXE_INSTALADO, `${rotulo}-${versao}`, tmp)
  await estadoQue(a, `o app na ${versao}`, (x) => x.versao === versao, 60_000)
  return { a, novo, segundos }
}

async function ensaioC(tmp, build1, build2, build3) {
  const g1 = build1.servico.geracao
  const g3 = build3.servico.geracao
  exigir('U4 (builds)', build2.servico.valor === build1.servico.valor && g3 !== g1 && build3.servico.protocolo === build1.servico.protocolo, `0.0.1 e 0.0.2 com o serviço ${build1.servico.valor}; 0.0.3 com ${build3.servico.valor} (outra geração, o mesmo protocolo)`)
  const arquivoDeCaixas = join(tmp, 'caixas-c.jsonl')
  // Instala o 0.0.1 de ensaio, em silêncio (as guardas do ensaio B).
  rmSync(DADOS, { recursive: true, force: true })
  rmSync(CACHE, { recursive: true, force: true })
  if (existsSync(PROGRAMAS)) throw new Error(`guarda: ${PROGRAMAS} já existe antes de instalar`)
  const instaladoAntes = retrato(REAIS.instalado)
  log('ensaio C: instalando o Ensaio Houdini 0.0.1 (silencioso)')
  rodar(build1.instalador, ['/S'])
  await esperar('a instalação do 0.0.1', () => existsSync(EXE_INSTALADO), 120_000, 500)
  if (diferenca(instaladoAntes, retrato(REAIS.instalado)).length) throw new Error('guarda: a pasta do Houdini real mudou na instalação do ensaio')

  const feedDir = join(tmp, 'feed-c')
  mkdirSync(feedDir, { recursive: true })
  publicarNoFeed(feedDir, build2.instalador, '0.0.2', { servico: build2.servico.valor })
  const feed = await abrirFeed(feedDir)
  try {
    mkdirSync(PROJETO, { recursive: true })
    const projetoId = 'ensaio-u4'
    const script = join(PROJETO, 'ensaio-orq.mjs')
    writeFileSync(script, scriptDoOrquestrador(PROJETO))
    writeFileSync(join(PROJETO, 'brief-worker.md'), BRIEF_DO_WORKER)
    gravarJson(join(DADOS, 'atualizacao.local.json'), { feed: feed.url })
    const preferencias = (ondeRodam) => ({
      v: 1,
      janela: { width: 1280, height: 760, maximizada: false },
      // O orquestrador e o worker de ensaio só rodam node (o script acima) e ping; sem caixa de permissão no meio.
      terminal: { ondeRodam, argumentosDoAgente: ['--allowedTools=Bash(node:*),Bash(ping:*)'] },
      projetos: [{ id: projetoId, nome: 'ensaio-u4', caminho: PROJETO, origem: 'app', orcaId: null, adicionadoEm: new Date().toISOString() }]
    })
    gravarJson(join(DADOS, 'orquestrador.json'), preferencias('servico'))

    // 1. O 0.0.1 no serviço; baixa a 0.0.2 antes (no clique, o download refeito vem do cache).
    let a = await abrirApp(EXE_INSTALADO, 'c1', tmp)
    await estadoQue(a, 'o app instalado', (x) => x.versao === '0.0.1', 60_000)
    await esperar('o serviço de terminais ligado', async () => (await a.estado())?.servico?.situacao === 'ligado', 180_000, 1_000)
    await procurar(a)
    await estadoQue(a, 'v0.0.2 disponível', (x) => x.situacao === 'disponivel' && x.nova === '0.0.2', 60_000)
    await a.botao('Baixar')
    await estadoQue(a, 'v0.0.2 baixada', (x) => x.situacao === 'pronta', 180_000)

    // 2. Orquestrador de ensaio (conversa nova) que abre o worker pelo orq.mjs e espera por ele.
    const { conversa, sessao: orqId } = await a.naJanela(`window.orq.novaConversa(${JSON.stringify(projetoId)}, ${JSON.stringify(pedidoDoOrquestrador(script))}, [], 'ultra-economico')`)
    log(`orquestrador de ensaio: conversa ${conversa}, terminal ${orqId}`)
    const criada = rodar(process.execPath, [ORQ_MJS, 'task', 'criar', '--titulo', 'Ensaio U4', '--pedido', 'Ensaio automático da atualização (U4)', '--criterio', 'o worker de ensaio responde', '--conversa', conversa, '--projeto', PROJETO])
    const taskId = JSON.parse(criada).id ?? JSON.parse(criada).task?.id
    writeFileSync(join(PROJETO, 'ensaio-task.txt'), String(taskId))
    log(`task de ensaio ${taskId}`)
    // A confiança da pasta, se o Claude Code pedir, no terminal do orquestrador.
    const worker = await esperar(
      'o orquestrador abrir o worker',
      async () => {
        if (existsSync(join(PROJETO, 'ensaio-worker.json'))) return lerJson(join(PROJETO, 'ensaio-worker.json'))
        if (existsSync(join(PROJETO, 'ensaio-orq-fim.json'))) throw new Error(`o script do orquestrador terminou sem abrir o worker: ${readFileSync(join(PROJETO, 'ensaio-orq-fim.json'), 'utf8')}`)
        const tela = semAnsi(await telaDe(a, orqId))
        if (/trust (the files in )?this folder|Do you trust/i.test(tela)) await a.naJanela(`window.orq.escreverNoTerminal(${JSON.stringify(orqId)}, '\\r')`)
        return null
      },
      6 * 60_000,
      3_000
    )
    const workerId = worker.id
    log(`worker de ensaio: terminal ${workerId}`)
    // No meio do turno: o worker rodando o ping e o orquestrador esperando por ele.
    const meio = await esperar(
      'o worker no meio do ping e o orquestrador esperando',
      async () => {
        const e = await a.estado()
        const o = e?.sessoes.find((x) => x.id === orqId)
        const w = e?.sessoes.find((x) => x.id === workerId)
        const tela = semAnsi(await telaDe(a, workerId))
        if (/trust (the files in )?this folder|Do you trust/i.test(tela)) await a.naJanela(`window.orq.escreverNoTerminal(${JSON.stringify(workerId)}, '\\r')`)
        // O Claude Code mostra o comando em andamento (a saída do ping só aparece no fim); o ping.exe vivo confirma.
        const pingVivo = processos().some((p) => /^ping\.exe$/i.test(p.nome ?? '') && /-n 200 127\.0\.0\.1/.test(p.linha ?? ''))
        if (o?.estado === 'working' && w?.estado === 'working' && /ping\s*-n\s*200/.test(tela) && pingVivo && o.claudeSessionId && w.claudeSessionId) return { o, w }
        throw new Error(`orquestrador ${o?.estado}, worker ${w?.estado}, ping ${pingVivo ? 'vivo' : 'não'}; fim da tela do worker: ${linhasDaTela(tela).slice(-6).join(' | ').slice(-400)}`)
      },
      5 * 60_000,
      2_000
    )
    const sid = { orq: meio.o.claudeSessionId, worker: meio.w.claudeSessionId }

    // 3. Um terminal de dentro do app (o modo antigo), aberto depois de reiniciar com a preferência "app": os dois do
    // serviço seguem no meio do turno.
    await sairDoApp(a)
    gravarJson(join(DADOS, 'orquestrador.json'), preferencias('app'))
    a = await abrirApp(EXE_INSTALADO, 'c2', tmp)
    await estadoQue(a, 'orquestrador e worker reanexados', (_x, e) => [orqId, workerId].every((id) => e.sessoes.some((s) => s.id === id && !s.encerrada)), 60_000)
    const { sessao: dentroId } = await a.naJanela(`window.orq.novaConversa(${JSON.stringify(projetoId)}, ${JSON.stringify(PEDIDO_DENTRO)}, [], 'ultra-economico')`)
    const dentro = await esperar('o terminal de dentro do app com a conversa', async () => (await a.estado())?.sessoes.find((s) => s.id === dentroId && s.claudeSessionId && !s.encerrada), 60_000, 1_000)
    await procurar(a)
    await estadoQue(a, 'v0.0.2 achada', (x) => x.situacao === 'disponivel' || x.situacao === 'pronta', 60_000)
    if ((await a.estado()).atualizacao.situacao === 'disponivel') await a.botao('Baixar')
    await estadoQue(a, 'v0.0.2 pronta (do cache)', (x) => x.situacao === 'pronta', 120_000)

    // 4. A pergunta única antes (D-016, D-020): "Cancelar" deixa tudo como estava.
    await interceptarCaixas(a, arquivoDeCaixas, [1])
    await a.botao('Reiniciar para atualizar')
    const c1 = await esperar('a pergunta antes de atualizar', () => caixas(arquivoDeCaixas)[0], 20_000, 200)
    await pausa(1_500)
    const eCancelado = await a.estado()
    exigir(
      'U4 aviso antes (cancelar)',
      /^A atualização fecha 1 terminal de dentro do app/.test(c1.mensagem) && c1.detalhe.includes('voltam por --resume, parados') && c1.botoes.join('|') === 'Atualizar mesmo assim|Cancelar' && eCancelado.atualizacao.situacao === 'pronta' && !existsSync(join(DADOS, 'atualizacao.json')) && pidVivo(a.pid),
      `"${c1.mensagem}" [${c1.botoes.join(' | ')}]; cancelado: segue em ${eCancelado.atualizacao.situacao}, sem registro pendente, app aberto`
    )

    // 5. Antes do clique: processos e telas.
    const servicoAntes = processosDoServico()
    const pid = { orq: processosDaConversa(sid.orq), worker: processosDaConversa(sid.worker), dentro: processosDaConversa(dentro.claudeSessionId) }
    const telaAntes = { orq: await telaDe(a, orqId), worker: await telaDe(a, workerId) }
    log(`antes: app ${a.pid}; serviço ${servicoAntes.map((p) => p.pid).join(',')}; orquestrador ${pid.orq.map((p) => p.pid)}; worker ${pid.worker.map((p) => p.pid)}; dentro ${pid.dentro.map((p) => p.pid)}`)
    if (pid.orq.length !== 1 || pid.worker.length !== 1 || servicoAntes.length !== 1) throw new Error('antes do clique: era para haver um processo de cada (orquestrador, worker, serviço)')

    // 6. O clique: "Atualizar mesmo assim".
    await responderCaixas(a, [0])
    const t0 = Date.now()
    const pidDoApp = a.pid
    await a.botao('Reiniciar para atualizar')
    a.fechar()
    const r1 = await reabertoPeloInstalador(pidDoApp, t0, '0.0.2', tmp, 'c')
    a = r1.a
    await interceptarCaixas(a, arquivoDeCaixas)
    const c2 = caixas(arquivoDeCaixas)[1]
    exigir('U4 aviso antes (seguir)', c2?.resposta === 0 && /^A atualização fecha 1 terminal de dentro do app/.test(c2.mensagem), `"${c2?.mensagem}": Atualizar mesmo assim`)

    // 7. Depois: os mesmos processos, as telas inteiras, e o turno seguiu.
    await estadoQue(a, 'orquestrador e worker reanexados na 0.0.2', (_x, e) => [orqId, workerId].every((id) => e.sessoes.some((s) => s.id === id && !s.encerrada)), 60_000)
    const servicoDepois = processosDoServico()
    const depois = { orq: processosDaConversa(sid.orq), worker: processosDaConversa(sid.worker) }
    const dentroDepois = await esperar('o terminal de dentro do app de volta por --resume', () => {
      const l = processosDaConversa(dentro.claudeSessionId)
      return l.length === 1 && /--resume/.test(l[0].linha ?? '') && Date.parse(l[0].criado) > t0 ? l : null
    }, 120_000, 2_000).catch(() => processosDaConversa(dentro.claudeSessionId))
    const telaDepois = { orq: await telaDe(a, orqId), worker: await telaDe(a, workerId) }
    const inteira = { orq: telaInteira(telaAntes.orq, telaDepois.orq), worker: telaInteira(telaAntes.worker, telaDepois.worker) }
    const mesmos = (x, y) => x.length === 1 && y.length === 1 && x[0].pid === y[0].pid
    exigir(
      'U4 terminais (PIDs)',
      mesmos(servicoAntes, servicoDepois) && mesmos(pid.orq, depois.orq) && mesmos(pid.worker, depois.worker) && dentroDepois.length === 1 && !pid.dentro.some((p) => pidVivo(p.pid) && p.pid !== dentroDepois[0].pid),
      `atualizado da 0.0.1 para a 0.0.2 em ${r1.segundos.toFixed(1)} s; serviço ${servicoAntes[0].pid} → ${servicoDepois.map((p) => p.pid)}; orquestrador ${pid.orq[0].pid} → ${depois.orq.map((p) => p.pid)}; worker ${pid.worker[0].pid} → ${depois.worker.map((p) => p.pid)}; o de dentro do app ${pid.dentro.map((p) => p.pid)} → ${dentroDepois.map((p) => p.pid)} (--resume)`
    )
    guardarTelas(tmp, 'orquestrador', telaAntes.orq, telaDepois.orq)
    guardarTelas(tmp, 'worker', telaAntes.worker, telaDepois.worker)
    const mudou = (x) => (x.faltam.length ? `; mudaram ${x.faltam.length}, todas na área viva: ${x.faltam.map((l) => `"${l.trim().slice(0, 50)}"`).join(', ')}` : '')
    exigir(
      'U4 telas inteiras',
      inteira.orq.ok && inteira.worker.ok && linhasDaTela(telaDepois.worker).some((l) => /ping\s*-n\s*200/.test(l)),
      `orquestrador: ${inteira.orq.presentes} de ${inteira.orq.linhas} linhas de antes${mudou(inteira.orq)}${inteira.orq.historico.length ? `; FALTAM do histórico: ${inteira.orq.historico.join(' | ')}` : ''}. Worker: ${inteira.worker.presentes} de ${inteira.worker.linhas}${mudou(inteira.worker)}${inteira.worker.historico.length ? `; FALTAM do histórico: ${inteira.worker.historico.join(' | ')}` : ''}; o comando do ping segue na tela`
    )
    const fimDoOrq = await esperar('o worker terminar e o orquestrador receber o fim pelo "worker esperar"', () => (existsSync(join(PROJETO, 'ensaio-orq-fim.json')) ? lerJson(join(PROJETO, 'ensaio-orq-fim.json')) : null), 8 * 60_000, 3_000)
    const respostas = await esperar(
      'as respostas finais do worker e do orquestrador',
      () => {
        const w = respostaDepoisDe(sid.worker, t0, /ok, worker/i)
        const o = respostaDepoisDe(sid.orq, t0, /ok, orquestrador/i)
        return w && o ? { w, o } : null
      },
      4 * 60_000,
      3_000
    )
    exigir(
      'U4 turno seguiu',
      !fimDoOrq.erro && fimDoOrq.esperar && fimDoOrq.fim > t0 && mesmos(pid.orq, processosDaConversa(sid.orq)) && mesmos(pid.worker, processosDaConversa(sid.worker)),
      `o "worker esperar" aberto antes do clique voltou depois dele (${new Date(fimDoOrq.fim).toISOString()}), sem erro; worker "${respostas.w.texto}" às ${respostas.w.em}; orquestrador "${respostas.o.texto}" às ${respostas.o.em}; os dois nos mesmos processos`
    )

    // 8. A 0.0.3 traz um serviço de terminais novo (outra geração). Primeiro, um latest.yml que diz outro protocolo:
    // a pergunta diz que os terminais do serviço ficariam fora do app; "Cancelar".
    publicarNoFeed(feedDir, build3.instalador, '0.0.3', { servico: `${build3.servico.protocolo + 1}/${g3}` })
    await procurar(a)
    await estadoQue(a, 'v0.0.3 disponível', (x) => x.situacao === 'disponivel' && x.nova === '0.0.3', 60_000)
    await a.botao('Baixar')
    await estadoQue(a, 'v0.0.3 baixada', (x) => x.situacao === 'pronta', 180_000)
    await responderCaixas(a, [1])
    await a.botao('Reiniciar para atualizar')
    const c3 = await esperar('a pergunta do protocolo diferente', () => caixas(arquivoDeCaixas)[2], 20_000, 200)
    await pausa(1_500)
    exigir(
      'U4 aviso antes (outro protocolo)',
      /terminais do serviço ficam fora do app/.test(c3.mensagem) && /A atualização fecha 1 terminal de dentro do app/.test(c3.mensagem) && c3.detalhe.includes(`outro protocolo (${build3.servico.protocolo + 1})`) && (await a.estado()).atualizacao.situacao === 'pronta',
      `"${c3.mensagem}"; cancelado, segue pronta`
    )

    // 9. O latest.yml certo (o mesmo protocolo): nada do serviço fica fora; a pergunta é só a do terminal de dentro do
    // app; "Atualizar mesmo assim". O app novo adota o serviço anterior e diz o que fazer.
    publicarNoFeed(feedDir, build3.instalador, '0.0.3', { servico: build3.servico.valor })
    await procurar(a)
    await estadoQue(a, 'v0.0.3 pronta de novo', (x) => x.situacao === 'pronta' && x.nova === '0.0.3', 60_000)
    await responderCaixas(a, [0])
    const servicoAntes3 = processosDoServico()
    const pid3 = { orq: processosDaConversa(sid.orq), worker: processosDaConversa(sid.worker) }
    const t3 = Date.now()
    const pidDoApp3 = a.pid
    await a.botao('Reiniciar para atualizar')
    a.fechar()
    const r3 = await reabertoPeloInstalador(pidDoApp3, t3, '0.0.3', tmp, 'c')
    a = r3.a
    const c4 = caixas(arquivoDeCaixas)[3]
    exigir('U4 aviso antes (serviço novo)', c4?.resposta === 0 && !/fora do app/.test(c4.mensagem) && c4.detalhe.includes('também traz um serviço de terminais novo'), `"${c4?.mensagem}" (+ "${(c4?.detalhe ?? '').split('\n\n').at(-1)}")`)
    await esperar('o serviço anterior adotado pela 0.0.3', async () => {
      const e = await a.estado()
      return e?.servico?.situacao === 'ligado' && e.servico.anterior && e.servico.geracao === g1 && e.servico.geracaoDoApp === g3 && e.servico.vivos >= 2 ? e : null
    }, 60_000, 1_000)
    const mesmosDepois3 = mesmos(servicoAntes3, processosDoServico()) && mesmos(pid3.orq, processosDaConversa(sid.orq)) && mesmos(pid3.worker, processosDaConversa(sid.worker))
    // A troca só sobe o serviço desta versão com a preferência "serviço" (com "app", as sessões voltariam dentro do
    // app): reinicia com ela. O terminal que era de dentro do app volta por --resume no serviço anterior (os novos
    // nascem nele até a troca, D-020).
    await sairDoApp(a)
    gravarJson(join(DADOS, 'orquestrador.json'), preferencias('servico'))
    a = await abrirApp(EXE_INSTALADO, 'c4', tmp)
    await interceptarCaixas(a, arquivoDeCaixas)
    const e3 = await esperar('o serviço anterior com os três terminais', async () => {
      const e = await a.estado()
      return e?.servico?.situacao === 'ligado' && e.servico.anterior && e.servico.geracao === g1 && e.servico.vivos >= 3 ? e : null
    }, 120_000, 1_000)
    const faixa = await esperar('o aviso do serviço anterior', () => a.naJanela("(() => { const f = [...document.querySelectorAll('.avisos-globais .faixa')].find((x) => /serviço de terminais de uma versão anterior/.test(x.innerText)); return f ? { texto: f.innerText.replace(/\\s+/g, ' ').trim(), botoes: [...f.querySelectorAll('button')].map((b) => b.innerText.trim()) } : null })()"), 30_000, 500)
    capturarJanela(a.pid, join(tmp, 'c-aviso-servico-anterior.png'))
    // O "Atualizado da v0.0.2 para a v0.0.3." do começo do aviso é da primeira abertura (a que o instalador fez, sem
    // inspetor: fica na foto c-reaberto-0.0.3.png); este app é o reaberto depois dela.
    exigir(
      'U4 depois (D-009 a)',
      mesmosDepois3 && mesmos(servicoAntes3, processosDoServico()) && /terminais abertos seguem vivos no serviço de terminais de uma versão anterior do Houdini, e os novos também abrem nele/.test(faixa.texto) && faixa.botoes.includes('Trocar para o serviço novo'),
      `a 0.0.3 (serviço ${g3}) adotou o anterior (${e3.servico.geracao}); serviço e agentes nos mesmos processos; aviso: "${faixa.texto}" [${faixa.botoes.join(' | ')}]`
    )

    // 10. "Trocar para o serviço novo": pergunta, encerra os do anterior, o desta versão sobe e as sessões voltam.
    await responderCaixas(a, [0])
    const t4 = Date.now()
    await esperar('o botão "Trocar para o serviço novo"', () => a.naJanela("(() => { const b = [...document.querySelectorAll('.avisos-globais .faixa button')].find((x) => x.innerText.trim() === 'Trocar para o serviço novo'); if (!b || b.disabled) return false; b.click(); return true })()"), 15_000, 200)
    const c5 = await esperar('a pergunta da troca', () => caixas(arquivoDeCaixas)[4], 20_000, 200)
    const e4 = await esperar('o serviço desta versão no ar', async () => {
      const e = await a.estado()
      return e?.servico?.situacao === 'ligado' && !e.servico.anterior && e.servico.geracao === g3 ? e : null
    }, 180_000, 1_000)
    const voltaram = await esperar('as três sessões de volta por --resume', () => {
      const o = processosDaConversa(sid.orq)
      const w = processosDaConversa(sid.worker)
      const d = processosDaConversa(dentro.claudeSessionId)
      return o.length === 1 && w.length === 1 && d.length === 1 && [o[0], w[0], d[0]].every((p) => /--resume/.test(p.linha ?? '') && Date.parse(p.criado) > t4) ? { o, w, d } : null
    }, 240_000, 2_000)
    const servicoNovo = processosDoServico()
    exigir(
      'U4 trocar para o serviço novo',
      /^Trocar para o serviço de terminais desta versão encerra 3 terminais do serviço anterior/.test(c5.mensagem) && !pidVivo(servicoAntes3[0].pid) && servicoNovo.length === 1 && servicoNovo[0].caminho.toLowerCase().includes(`\\${g3}\\`) && !(await a.estado()).sessoes.some((s) => s.retomada?.tipo === 'falhou'),
      `"${c5.mensagem}" → Trocar agora; o serviço anterior (pid ${servicoAntes3[0].pid}) saiu; o desta versão (${e4.servico.geracao}, pid ${servicoNovo.map((p) => p.pid)}) no ar; orquestrador ${pid3.orq[0].pid} → ${voltaram.o[0].pid}, worker ${pid3.worker[0].pid} → ${voltaram.w[0].pid} e o terceiro → ${voltaram.d[0].pid}, por --resume, um processo cada`
    )
  } finally {
    await feed.fechar()
  }
}

/** Foto só da janela do app reaberto (PrintWindow), para conferir a versão na faixa de cima. Sem tela inteira. */
function capturarJanela(pid, arquivo) {
  try {
    powershell(`
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Jan { [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; } }
'@
[void][Jan]::SetProcessDPIAware()
$h = (Get-Process -Id ${pid}).MainWindowHandle
$r = New-Object Jan+R; [void][Jan]::GetWindowRect($h, [ref]$r)
$b = New-Object System.Drawing.Bitmap ($r.Rt - $r.L), ($r.B - $r.T)
$g = [System.Drawing.Graphics]::FromImage($b); $dc = $g.GetHdc(); [void][Jan]::PrintWindow($h, $dc, 2); $g.ReleaseHdc($dc)
$b.Save('${arquivo}')`)
    if (arquivoDoRelatorio) copyFileSync(arquivo, join(dirname(arquivoDoRelatorio), basename(arquivo)))
    log(`janela do app reaberto: ${arquivo}`)
  } catch (erro) {
    log(`não consegui fotografar a janela: ${erro.message}`)
  }
}

// ---------------------------------------------------------------- roteiro

const TOKEN_DE_TESTE = `github_pat_ENSAIOU3${randomBytes(12).toString('hex')}`

async function principal() {
  guardasDosNomes()
  const houdiniReal = processos().filter((p) => comecaCom(p.caminho, REAIS.instalado) && !/--type=/.test(p.linha ?? '')).map((p) => p.pid)
  log(`Houdini instalado em uso: pid ${houdiniReal.join(', ') || '(nenhum)'}`)
  const base = { dados: retrato(REAIS.dados), instalado: retrato(REAIS.instalado), cache: retrato(REAIS.cache) }
  // A raiz das cópias do serviço (%LOCALAPPDATA%\Houdini\servico): se o ensaio a cria, ela sai vazia no fim.
  const raizDoServico = dirname(dirname(BASE_DO_SERVICO))
  const raizDoServicoExistia = existsSync(raizDoServico)
  const servicoExistia = existsSync(dirname(BASE_DO_SERVICO))
  const tmp = mkdtempSync(join(tmpdir(), 'houdini-ensaio-'))
  let final = null
  try {
    if (fazer.has('limpar') && fazer.size === 1) return
    // Sobras de um ensaio anterior que parou no meio: limpa antes (só nomes do ensaio).
    if ([PROGRAMAS, DADOS, CACHE, BASE_DO_SERVICO, PROJETO].some((p) => existsSync(p))) log(`sobras de um ensaio anterior: ${JSON.stringify(await limpar([]))}`)
    const build1 = construir('0.0.1', TOKEN_DE_TESTE, join(tmp, 'build-0.0.1'))
    // AT-A16 (build): o token de teste só em out/main; nem no preload, nem na tela, nem no git.
    const emOut = (pasta) => rodar('findstr', ['/s', '/m', '/c:' + TOKEN_DE_TESTE, join(app, 'out', pasta, '*')], { tolerar: true }).trim()
    const gitGrep = rodar('git', ['grep', '-l', '-e', 'ENSAIOU3[0-9a-f]', '--', '.'], { cwd: raizDoRepo, tolerar: true }).trim()
    exigir('AT-A16 (build)', emOut('main') && !emOut('preload') && !emOut('renderer') && !gitGrep, `token de teste em ${emOut('main').split(/\r?\n/).map((l) => basename(l)).join(', ')} de out/main; nada em out/preload, out/renderer nem no git`)
    if (fazer.has('a')) {
      await ensaioA(tmp, build1)
      await ensaioDev(tmp)
    }
    const build2 = fazer.has('b') || fazer.has('c') ? construir('0.0.2', '', join(tmp, 'build-0.0.2')) : null
    if (fazer.has('b')) await ensaioB(tmp, build1, build2)
    if (fazer.has('c')) {
      // O 0.0.3 muda o serviço de terminais (outra geração). Por último: o out/servico fica com a marca até o próximo build.
      const build3 = construir('0.0.3', '', join(tmp, 'build-0.0.3'), { marcaNoServico: 'versão 0.0.3 de ensaio, serviço novo' })
      // O C começa do zero: o que o B instalou e abriu sai antes (só nomes do ensaio).
      if (fazer.has('b')) log(`entre o B e o C: ${JSON.stringify(await limpar([]))}`)
      await ensaioC(tmp, build1, build2, build3)
    }
  } catch (erro) {
    registrar('roteiro', false, erro.stack ?? String(erro))
    process.exitCode = 1
  } finally {
    final = await limpar([tmp]).catch((erro) => ({ erro: erro.message }))
    // Só pastas vazias que o próprio ensaio criou (o Houdini real, quando usar o serviço, as cria de novo).
    for (const [pasta, existia] of [
      [dirname(BASE_DO_SERVICO), servicoExistia],
      [raizDoServico, raizDoServicoExistia]
    ]) {
      if (!existia && existsSync(pasta) && readdirSync(pasta).length === 0) rmdirSync(pasta)
    }
    const depois = { dados: retrato(REAIS.dados), instalado: retrato(REAIS.instalado), cache: retrato(REAIS.cache) }
    const mudaramNosDados = diferenca(base.dados, depois.dados)
    const daAtualizacao = mudaramNosDados.filter((n) => /atualizacao|updaterId/i.test(n))
    registrar(
      'AT-A20',
      diferenca(base.instalado, depois.instalado).length === 0 && diferenca(base.cache, depois.cache).length === 0 && daAtualizacao.length === 0,
      `...\\Programs\\Houdini e o cache orquestrador-app-updater idênticos; em %APPDATA%\\orquestrador-app nenhum arquivo da atualização (mudaram só os do Houdini em uso: ${mudaramNosDados.map((n) => n.replace(/^\\/, '')).join(', ') || 'nenhum'})`
    )
    const houdiniDepois = processos().filter((p) => comecaCom(p.caminho, REAIS.instalado) && !/--type=/.test(p.linha ?? '')).map((p) => p.pid)
    registrar('Houdini real', houdiniReal.join() === houdiniDepois.join(), `pid antes ${houdiniReal.join(', ')}, depois ${houdiniDepois.join(', ')}`)
    registrar('limpeza', final && !final.erro && final.sobrou.length === 0 && final.chaves.length === 0 && !final.iniciarComOWindows && final.processos.length === 0, JSON.stringify(final))
    gravarRelatorio({ limpeza: final })
    const falhas = resultados.filter((r) => !r.ok)
    log(`${resultados.length - falhas.length} de ${resultados.length} conferências passaram${falhas.length ? `; falharam: ${falhas.map((f) => f.at).join(', ')}` : ''}`)
    if (falhas.length) process.exitCode = 1
  }
}

// Só rodado diretamente (`npm run ensaio:atualizacao`): os testes importam as guardas sem disparar o ensaio.
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) await principal()
