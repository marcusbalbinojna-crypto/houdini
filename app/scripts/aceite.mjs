// Roteiro dos testes de aceite contra o Orca real (AT-001 a AT-019, os automatizáveis).
// Abre uma sessão do Claude Code no projeto de rascunho e a fecha ao final: gasta cota.
// Uso: npm run aceite   ou   ORQ_ACEITE_PROJETO=<nome no Orca> npm run aceite
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('..', import.meta.url))
const r = spawnSync('npx', ['vitest', 'run', '--config', 'vitest.aceite.mts', '--reporter', 'verbose'], {
  cwd: app,
  stdio: 'inherit',
  shell: process.platform === 'win32'
})
process.exit(r.status ?? 1)
