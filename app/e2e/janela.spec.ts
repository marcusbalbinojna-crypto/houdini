// A janela do Houdini de verdade, pelo Playwright para Electron (relatório de ferramentas de 28/11, item 4.4).
// Abre o app compilado (`out/`, do `npm run build`) numa pasta de dados nova a cada rodada, confere que a janela abre e
// que Ctrl+1, Ctrl+2 e Ctrl+3 levam a Conversas, Quadro e Fluxo, que o painel Ferramentas abre do topo, e fecha tudo: o app, o serviço de terminais daquela
// pasta e qualquer processo que ainda cite a pasta.
//
// Não abre conversa, terminal, orquestrador nem worker, e não chama rede:
// - atualização: fora do app empacotado já vem desligada ("atualização desligada em desenvolvimento");
// - Orca: ORCA_EXE aponta para um executável que não existe, como no `ensaio-atualizacao.mjs` (o app vê o Orca fechado);
// - semana do Fable (/api/oauth/usage): CLAUDE_CONFIG_DIR vazio, sem `.credentials.json`, então não há consulta;
// - cota do Antigravity (`agy -p /usage`): as pastas com o `agy` saem do PATH do app, então o `where agy` não acha.
import { type ElectronApplication, _electron as electron, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

const app = resolve(__dirname, '..')
const executavel = join(app, 'node_modules', 'electron', 'dist', 'electron.exe')
const reais = resolve(join(process.env.APPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Roaming'), 'orquestrador-app'))
const VARIAVEIS_PROIBIDAS = ['ORQ_APP_CANAL', 'ORQ_APP_TERMINAL', 'ORQ_APP_FICHA', 'CLAUDECODE', 'NO_COLOR', 'ELECTRON_RUN_AS_NODE']

/** O ambiente do app: sem as variáveis de um terminal do Houdini, sem tokens, sem Orca, sem conta do Claude, sem agy. */
function ambienteDoApp(raiz: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [nome, valor] of Object.entries(process.env)) if (valor !== undefined) env[nome] = valor
  const fora = [...VARIAVEIS_PROIBIDAS, 'GH_TOKEN', 'GITHUB_TOKEN', 'GITHUB_RELEASE_TOKEN', 'MAIN_VITE_ATUALIZACAO_TOKEN', 'ORQ_REPO', 'ORQ_DADOS', 'ORQ_SKILL_DIR', 'NODE_OPTIONS', 'ELECTRON_RENDERER_URL']
  for (const nome of Object.keys(env)) if (fora.includes(nome) || nome.startsWith('ORQ_CAPTURA')) delete env[nome]
  env.ORCA_EXE = join(raiz, 'sem-orca.exe')
  const claude = join(raiz, 'claude-vazio')
  mkdirSync(claude, { recursive: true })
  env.CLAUDE_CONFIG_DIR = claude
  const chavePath = Object.keys(env).find((n) => n.toLowerCase() === 'path') ?? 'Path'
  env[chavePath] = (env[chavePath] ?? '')
    .split(delimiter)
    .filter((p) => p && !['agy.exe', 'agy.cmd', 'agy.bat', 'agy'].some((a) => existsSync(join(p, a))))
    .join(delimiter)
  return env
}

/** Processos vivos cuja linha de comando cita a pasta (app, filhos do Chromium e o serviço de terminais copiado nela). */
function processosDaPasta(pasta: string): string[] {
  const script =
    "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains($env:E2E_PASTA.ToLower()) -and $_.ProcessId -ne $PID } | ForEach-Object { \"$($_.ProcessId) $($_.Name)\" }"
  const saida = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', env: { ...process.env, E2E_PASTA: pasta }, windowsHide: true })
  return saida.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
}

async function semProcessosDaPasta(pasta: string, tempoMs = 20_000): Promise<string[]> {
  const limite = Date.now() + tempoMs
  let vivos = processosDaPasta(pasta)
  while (vivos.length && Date.now() < limite) {
    await new Promise((r) => setTimeout(r, 1_000))
    vivos = processosDaPasta(pasta)
  }
  return vivos
}

test('a janela abre, Ctrl+1 a Ctrl+4 levam a Conversas, Quadro, Fluxo e Kanban, e o painel Ferramentas abre do topo', async () => {
  expect(existsSync(join(app, 'out', 'main', 'index.js')), 'out/ do build (rode pelo "npm run e2e", que compila antes)').toBe(true)
  expect(existsSync(executavel), 'electron.exe (node node_modules/electron/install.js)').toBe(true)

  const raiz = mkdtempSync(join(tmpdir(), 'houdini-e2e-'))
  const dados = join(raiz, 'dados')
  expect(dados.toLowerCase(), 'a pasta de dados do Houdini instalado').not.toBe(reais.toLowerCase())
  mkdirSync(dados, { recursive: true })

  let electronApp: ElectronApplication | null = null
  const log: string[] = []
  try {
    electronApp = await electron.launch({
      executablePath: executavel,
      args: [app, `--user-data-dir=${dados}`],
      cwd: app,
      env: ambienteDoApp(raiz),
      timeout: 60_000
    })
    electronApp.process().stdout?.on('data', (d) => log.push(String(d)))
    electronApp.process().stderr?.on('data', (d) => log.push(String(d)))

    const janela = await electronApp.firstWindow()
    await expect(janela).toHaveTitle(/Houdini/i)
    const abas = janela.getByRole('tablist', { name: 'Telas' })
    await expect(abas).toBeVisible()
    expect(await electronApp.evaluate(({ app: a }) => a.getPath('userData')), 'o app usa a pasta de dados do teste').toBe(dados)

    const aba = (nome: string) => abas.getByRole('tab', { name: new RegExp(`^${nome}`) })
    // A tela só monta quando o primeiro estado chega do processo principal.
    await expect(janela.locator('.conversas, .quadro, .fluxo')).toBeVisible({ timeout: 60_000 })

    await janela.keyboard.press('Control+2')
    await expect(aba('Quadro')).toHaveAttribute('aria-selected', 'true')
    await expect(janela.getByRole('region', { name: 'A confirmar' })).toBeVisible()
    await expect(janela.getByRole('region', { name: 'Em andamento' })).toBeVisible()

    await janela.keyboard.press('Control+3')
    await expect(aba('Fluxo')).toHaveAttribute('aria-selected', 'true')
    await expect(janela.getByRole('region', { name: 'Mapa da task' })).toBeVisible()
    await expect(janela.getByRole('complementary', { name: 'Tasks' })).toBeVisible()

    // Kanban (DESIGN_KANBAN_DE_PROJETOS, M1): a quarta aba, com o seletor de projeto. Sem projeto na pasta de dados do
    // teste, as colunas não aparecem; o seletor, sim.
    await janela.keyboard.press('Control+4')
    await expect(aba('Kanban')).toHaveAttribute('aria-selected', 'true')
    await expect(janela.getByLabel('Projeto do kanban')).toBeVisible()
    await expect(janela.getByRole('region', { name: 'Mapa da task' })).toHaveCount(0)

    await janela.keyboard.press('Control+1')
    await expect(aba('Conversas')).toHaveAttribute('aria-selected', 'true')
    await expect(janela.getByRole('complementary', { name: 'Sessões' })).toBeVisible()
    await expect(janela.getByRole('region', { name: 'Mapa da task' })).toHaveCount(0)

    // Painel Ferramentas: o botão fixo do topo abre o diálogo com as quatro, já detectadas. Não clica em Instalar nem
    // em Fazer login (rodariam o instalador e o agente de verdade). A captura fica na pasta de saída do teste.
    await janela.getByRole('button', { name: /^Ferramentas/ }).click()
    const painel = janela.getByRole('dialog', { name: 'Ferramentas' })
    await expect(painel).toBeVisible()
    await expect(painel.locator('.ferramenta-linha')).toHaveCount(4)
    for (const nome of ['Claude Code', 'Codex', 'Node.js', 'Git']) await expect(painel.getByText(nome, { exact: true })).toBeVisible()
    await expect(painel.getByText(/^Conferido/)).toBeVisible({ timeout: 30_000 })
    // O véu e o diálogo entram com fade (animações "aparece" e "entra"): a captura e as cores só depois que acabam.
    await janela.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
    const cores = await janela.evaluate(() => {
      const fundo = (seletor: string) => getComputedStyle(document.querySelector(seletor) as Element).backgroundColor
      const opacidade = (seletor: string) => getComputedStyle(document.querySelector(seletor) as Element).opacity
      return { veu: fundo('.veu'), dialogo: fundo('.painel-ferramentas'), linha: fundo('.ferramenta-linha'), opacidade: opacidade('.painel-ferramentas') }
    })
    // O véu escurece a tela de trás; o diálogo e as linhas são opacos (var(--painel)), sem nada vazando por trás.
    expect(cores.veu).toBe('rgba(5, 6, 8, 0.66)')
    expect(cores.dialogo).toBe('rgb(18, 20, 25)')
    expect(cores.linha).toBe('rgb(18, 20, 25)')
    expect(cores.opacidade).toBe('1')
    await janela.screenshot({ path: test.info().outputPath('ferramentas.png') })
    await janela.keyboard.press('Escape')
    await expect(painel).toHaveCount(0)
  } finally {
    if (electronApp) await electronApp.close().catch((erro) => log.push(`close: ${erro}`))
    try {
      execFileSync(process.execPath, [join(app, 'scripts', 'servico.mjs'), 'encerrar', '--dados', dados], { cwd: app, encoding: 'utf8', stdio: 'pipe', windowsHide: true })
    } catch (erro) {
      log.push(`servico encerrar: ${(erro as { stderr?: string }).stderr ?? erro}`)
    }
    writeFileSync(join(raiz, 'app.log'), log.join(''))
  }

  // Sem terminal e sem cliente, o serviço sai sozinho em até 60 s (OCIOSIDADE_MS em src/servico/protocolo.ts).
  const vivos = await semProcessosDaPasta(raiz, 90_000)
  expect(vivos, `processos que sobraram da pasta ${raiz} (log em app.log)`).toEqual([])
  // E2E_MANTER=1 guarda a pasta (dados, app.log) para olhar depois.
  if (!process.env.E2E_MANTER) rmSync(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
})
