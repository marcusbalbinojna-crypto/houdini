// Roteiro dos testes de aceite contra o Orca e o Claude Code reais.
// `npm run aceite` roda todos os arquivos de test/aceite; `npm run aceite:terminal` só o do terminal do app;
// `npm run aceite -- sair-do-orca` só o do "Trazer para o app" (cria e fecha as próprias sessões no Orca).
// `npm run aceite -- uso` só o do tracker de uso (test/aceite/uso.test.ts): contagem independente de 5 transcrições
// reais contra a do app (SC1), busca de credencial e rede nos módulos novos (AT-U20) e o hash do
// ~/.claude/settings.json antes e depois (AT-U10). Só lê arquivos: não abre sessão nem gasta cota.
// `npm run aceite -- fila` só o da fila de tasks (test/aceite/fila.test.ts): lê as tasks reais do repositório pelo
// caminho do motor, confere situação e coluna de cada uma e o hash de cada task.json antes e depois (AT-F11, SC5).
// Numa worktree, lê o registro da pasta principal; ORQ_ACEITE_RAIZ=<pasta> troca. Também só lê.
// `npm run aceite -- formatos` só o dos formatos internos (test/aceite/formatos.test.ts, U4): lê as transcrições,
// subagentes, journals e jobs do Claude Code, os rollouts do Codex e o `claude agents --json`, e falha dizendo qual
// formato e qual campo sumiu. ORQ_ACEITE_CASA_CLAUDE e ORQ_ACEITE_CASA_CODEX apontam para uma cópia. Também só lê.
// Os outros abrem sessões do Claude Code no projeto de rascunho e as fecham ao final: gastam cota.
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
