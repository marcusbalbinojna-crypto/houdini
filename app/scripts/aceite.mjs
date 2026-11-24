// Roteiro dos testes de aceite contra o Orca e o Claude Code reais.
// `npm run aceite` roda todos os arquivos de test/aceite; `npm run aceite:terminal` só o do terminal do app;
// `npm run aceite -- sair-do-orca` só o do "Trazer para o app" (cria e fecha as próprias sessões no Orca).
// Abrem sessões do Claude Code no projeto de rascunho e as fecham ao final: gastam cota.
// ORQ_ACEITE_PROJETO=<nome no Orca> troca o projeto.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('..', import.meta.url))
const filtros = process.argv.slice(2)
const r = spawnSync('npx', ['vitest', 'run', '--config', 'vitest.aceite.mts', '--reporter', 'verbose', ...filtros], {
  cwd: app,
  stdio: 'inherit',
  shell: process.platform === 'win32'
})
process.exit(r.status ?? 1)
