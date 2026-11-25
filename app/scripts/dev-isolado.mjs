// `npm run dev:isolado` (Decisão 89, M14): o app em desenvolvimento numa pasta de dados própria, com catálogo, trava
// de instância única e serviço de terminais próprios, ao lado do Houdini instalado. A pasta é %TEMP%\houdini-dev, ou
// a de ORQ_DADOS. Recusa a pasta de dados do Houdini instalado. Parar o dev deixa os terminais vivos no serviço desta
// pasta: `npm run servico -- encerrar --dados <pasta>` encerra o que sobrou.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('..', import.meta.url))
const dados = resolve(process.env.ORQ_DADOS || join(tmpdir(), 'houdini-dev'))
const real = resolve(join(process.env.APPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Roaming'), 'orquestrador-app'))
if (dados.toLowerCase() === real.toLowerCase()) {
  process.stderr.write(`dev:isolado recusa a pasta de dados do Houdini instalado (${real}). Use "npm run dev" ou outra ORQ_DADOS.\n`)
  process.exit(2)
}
mkdirSync(dados, { recursive: true })
process.stdout.write(`[dev:isolado] pasta de dados: ${dados}\n`)

const shell = process.platform === 'win32'
const servico = spawnSync('npx', ['vite', 'build', '-c', 'vite.servico.config.mts'], { cwd: app, stdio: 'inherit', shell })
if (servico.status !== 0) process.exit(servico.status ?? 1)
// O electron-vite repassa ao Electron o que vem depois de "--" (P10). Com shell, o argumento vai entre aspas.
const dev = spawn('npx', ['electron-vite', 'dev', '--', `"--user-data-dir=${dados}"`], { cwd: app, stdio: 'inherit', shell })
dev.on('exit', (codigo) => process.exit(codigo ?? 0))
