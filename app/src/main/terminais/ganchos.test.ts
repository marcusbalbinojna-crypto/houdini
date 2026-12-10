import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SKILLS_DESLIGADAS_POR_PADRAO, skillsDesligadas } from '@shared/skillsDoProjeto'
import { INSTALACAO_ALTERADA } from '@shared/computer'
import { caminhosProtegidos, citaCaminhoProtegido as citaNoServidor } from '../../../scripts/houdini-computer/travas.mjs'
import { criarCanal } from '../canal/servidor'
import {
  FERRAMENTAS_FORA_DO_WORKER,
  SEGREDOS_DO_WORKER,
  gravarConferindo,
  gravarSettingsComSkills,
  gravarSettingsDaGeracao,
  gravarSettingsDoWorker,
  gravarSettingsDoWorkerDaGeracao,
  montarSettings,
  montarSettingsDoWorker,
  regrasDoComputer,
  settingsComunsComSkills,
  settingsDaGeracao,
  settingsDoWorkerComEsteGancho,
  settingsDoWorkerDaGeracao
} from './ganchos'

const GANCHO = resolve(__dirname, '..', '..', '..', 'scripts', 'gancho.cjs')

describe('--settings dos ganchos', () => {
  it('tem todos os eventos que o app usa, com matcher "*" onde o evento filtra, e o comando com barras normais', () => {
    const s = montarSettings('C:\\Program Files\\nodejs\\node.exe', 'C:\\app\\scripts\\gancho.cjs') as { hooks: Record<string, { matcher?: string; hooks: { command: string }[] }[]> }
    // Frente 4 (M1): SubagentStart e SubagentStop entram na lista, sem matcher (pegam todos os tipos).
    expect(Object.keys(s.hooks)).toEqual(['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'Notification', 'Stop', 'StopFailure', 'SessionEnd', 'SubagentStart', 'SubagentStop'])
    expect(s.hooks.PermissionRequest[0].matcher).toBe('*')
    expect(s.hooks.Stop[0].matcher).toBeUndefined()
    expect(s.hooks.SubagentStart[0].matcher).toBeUndefined()
    expect(s.hooks.SubagentStop[0].matcher).toBeUndefined()
    expect(s.hooks.Stop[0].hooks[0].command).toBe('"C:/Program Files/nodejs/node.exe" "C:/app/scripts/gancho.cjs"')
  })
})

const fechar: (() => void)[] = []
afterEach(() => {
  for (const f of fechar.splice(0)) f()
})

/**
 * Roda o gancho.cjs de verdade, como o Claude Code roda: JSON na entrada padrão; guarda o que sai no stdout. O papel
 * vem vazio salvo se o teste disser: quem roda os testes num worker do app herda ORQ_APP_PAPEL=worker.
 */
function rodarGancho(env: Record<string, string>, entrada: string | null, atrasoMs = 0, script = GANCHO): Promise<{ codigo: number | null; ms: number; saida: string }> {
  return new Promise((done) => {
    const inicio = Date.now()
    let saida = ''
    const p = spawn(process.execPath, [script], { env: { ...process.env, ORQ_APP_PAPEL: '', ...env }, stdio: ['pipe', 'pipe', 'ignore'] })
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (d) => (saida += d))
    // 'close' e não 'exit': o stdout já foi lido inteiro.
    p.on('close', (codigo) => done({ codigo, ms: Date.now() - inicio, saida }))
    p.stdin.on('error', () => undefined)
    // Entrada nula: a entrada padrão fica aberta, como um Claude Code que não terminasse de escrever.
    if (entrada === null) {
      fechar.push(() => p.stdin.destroy())
      return
    }
    if (atrasoMs) setTimeout(() => p.stdin.end(entrada), atrasoMs)
    else p.stdin.end(entrada)
  })
}

describe('gancho.cjs', () => {
  it('repassa o evento ao canal com a ficha e sai com 0', async () => {
    const recebidos: [string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: (t, e) => recebidos.push([t, e]), aoComando: async () => null })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    const r = await rodarGancho({ ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha }, JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: 'ok' }))
    expect(r.codigo).toBe(0)
    expect(recebidos).toEqual([['T-0000abcd', { hook_event_name: 'Stop', last_assistant_message: 'ok' }]])
  })

  it('SubagentStop com resposta final de 400 KB chega ao canal, sem a resposta (M11, AT-S11, Decisão 47)', async () => {
    const recebidos: [string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: (t, e) => recebidos.push([t, e]), aoComando: async () => null })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    const evento = { hook_event_name: 'SubagentStop', agent_id: 'a3f440b19301453fd', agent_type: 'general-purpose', last_assistant_message: 'ABCDEFGHIJ\n'.repeat(40_000) }
    expect(JSON.stringify(evento).length).toBeGreaterThan(256 * 1024)
    const r = await rodarGancho({ ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha }, JSON.stringify(evento))
    expect(r.codigo).toBe(0)
    expect(recebidos).toEqual([['T-0000abcd', { hook_event_name: 'SubagentStop', agent_id: 'a3f440b19301453fd', agent_type: 'general-purpose' }]])
  })

  it('SubagentStart passa como veio (só o SubagentStop perde a resposta final)', async () => {
    const recebidos: [string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: (t, e) => recebidos.push([t, e]), aoComando: async () => null })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    await rodarGancho({ ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha }, JSON.stringify({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' }))
    expect(recebidos).toEqual([['T-0000abcd', { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' }]])
  })

  it('sem o app no ar, não bloqueia o agente: sai com 0 rápido', async () => {
    const r = await rodarGancho({ ORQ_APP_CANAL: join('\\\\.\\pipe', 'orquestrador-app-nao-existe'), ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: 'x' }, '{"hook_event_name":"Stop"}')
    expect(r.codigo).toBe(0)
    expect(r.ms).toBeLessThan(2000)
  })

  it('fora de um terminal do app, não faz nada', async () => {
    const r = await rodarGancho({ ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '' }, '{}')
    expect(r.codigo).toBe(0)
  })
})

// ---- trava dos workers (U1 de AJUSTES_ORQUESTRACAO) ----

type Gate = {
  decidirGate: (evento: unknown, opcoes?: { comComputer?: boolean }) => { rotulo: string } | null
  segmentos: (texto: string, modo: 'bash' | 'powershell') => string[][]
  mensagemDeNegacao: (rotulo: string) => string
}
const gate = createRequire(import.meta.url)(GANCHO) as Gate
const bash = (command: string) => gate.decidirGate({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } })?.rotulo ?? null
const powershell = (command: string) => gate.decidirGate({ hook_event_name: 'PreToolUse', tool_name: 'PowerShell', tool_input: { command } })?.rotulo ?? null
const mcp = (tool_name: string) => gate.decidirGate({ hook_event_name: 'PreToolUse', tool_name, tool_input: {} })?.rotulo ?? null

const MENSAGEM_DO_PUSH =
  'Ação negada pelo app Orquestrador nas sessões de worker: git push. Suba ao orquestrador: pare e termine com STATUS: BLOCKED, dizendo o que precisava rodar e por quê.'

/** Cada linha da lista fechada (DEFINE, G1 a G7, mais git pull e gh pr do D-004): comando de exemplo → rótulo. */
const NEGADOS_NO_BASH: [string, string][] = [
  // G1
  ['git push', 'git push'],
  ['git push origin HEAD --force-with-lease', 'git push'],
  ['git -C . push', 'git push'],
  ['git -C "C:/x/.claude/worktrees/t-u1" push origin', 'git push'],
  ['git -c credential.helper= push', 'git push'],
  ['git --no-pager push', 'git push'],
  ['git --git-dir=.git --work-tree=. push', 'git push'],
  ['FOO=1 git push', 'git push'],
  ['"C:/Program Files/Git/cmd/git.exe" push', 'git push'],
  ['"C:\\Program Files\\Git\\cmd\\git.exe" push', 'git push'],
  // G2 e G3 (P4)
  ['git merge main', 'git merge'],
  ['cd . && git merge main', 'git merge'],
  ['git merge --abort', 'git merge'],
  ['git rebase main', 'git rebase'],
  ['git rebase -i HEAD~3', 'git rebase'],
  // D-004 (1) e (2)
  ['git pull', 'git pull'],
  ['git pull --rebase origin main', 'git pull'],
  ['gh pr merge 12 --squash', 'gh pr merge'],
  ['gh pr create --fill', 'gh pr create'],
  ['gh -R dono/repo pr merge', 'gh pr merge'],
  // G4 e G5, direto e pelos executores
  ['supabase db push', 'supabase db push'],
  ['npx supabase db push', 'supabase db push'],
  ['npx -y supabase@latest db push --linked', 'supabase db push'],
  ['pnpm dlx supabase db push', 'supabase db push'],
  ['pnpm exec supabase db push', 'supabase db push'],
  ['yarn supabase db push', 'supabase db push'],
  ['bunx supabase db push', 'supabase db push'],
  ['supabase --workdir app db push', 'supabase db push'],
  ['supabase functions deploy x', 'supabase functions deploy'],
  ['npx supabase functions deploy notificar --no-verify-jwt', 'supabase functions deploy'],
  // G6
  ['vercel', 'deploy na Vercel'],
  ['vercel --yes', 'deploy na Vercel'],
  ['vercel deploy', 'deploy na Vercel'],
  ['vercel ./dist', 'deploy na Vercel'],
  ['vercel apps/site', 'deploy na Vercel'],
  ['vercel --prod', 'deploy na Vercel'],
  ['vercel --prod --yes', 'deploy na Vercel'],
  ['vercel deploy --prod', 'deploy na Vercel'],
  ['vercel ./dist --prod', 'deploy na Vercel'],
  // D-005: comandos que mexem em produção sem publicar uma pasta.
  ['vercel redeploy https://site-abc.vercel.app', 'vercel redeploy'],
  ['vercel promote https://site-abc.vercel.app', 'vercel promote'],
  ['npx vercel promote dpl_123 --yes', 'vercel promote'],
  ['vercel rollback', 'vercel rollback'],
  ['vercel rollback https://site-abc.vercel.app --scope time', 'vercel rollback'],
  ['vercel --scope time --yes', 'deploy na Vercel'],
  ['npx vercel --prod', 'deploy na Vercel'],
  ['pnpm dlx vercel deploy --prebuilt', 'deploy na Vercel'],
  // G7
  ['npm run deploy', 'script de deploy'],
  ['npm run deploy:prod', 'script de deploy'],
  ['npm --prefix app run deploy', 'script de deploy'],
  ['npm run-script deploy', 'script de deploy'],
  ['pnpm run deploy', 'script de deploy'],
  ['yarn run deploy', 'script de deploy'],
  ['yarn deploy', 'script de deploy'],
  ['yarn deploy:staging', 'script de deploy'],
  ['bun run deploy', 'script de deploy'],
  ['./deploy.sh', 'script de deploy'],
  ['scripts/deploy.sh --prod', 'script de deploy'],
  ['bash deploy.sh', 'script de deploy'],
  ['bash -x scripts/deploy.sh', 'script de deploy'],
  ['sh ./deploy.sh', 'script de deploy'],
  // D-001 da revisão do harness para o Opus 5.5: release, publish, segredo, branch e reset do banco ligado
  ['npm run release', 'script de release'],
  ['npm run release -- patch --sim', 'script de release'],
  ['npm run release:beta', 'script de release'],
  ['npm --prefix app run release -- minor', 'script de release'],
  ['pnpm run release', 'script de release'],
  ['yarn release', 'script de release'],
  ['bun run release', 'script de release'],
  ['npm publish', 'publicar pacote'],
  ['npm publish --access public', 'publicar pacote'],
  ['pnpm publish --no-git-checks', 'publicar pacote'],
  ['yarn publish', 'publicar pacote'],
  ['yarn npm publish', 'publicar pacote'],
  ['bun publish', 'publicar pacote'],
  ['supabase secrets set CHAVE=valor', 'supabase secrets set'],
  ['npx supabase secrets set --env-file .env', 'supabase secrets set'],
  ['supabase --project-ref abc secrets set CHAVE=valor', 'supabase secrets set'],
  ['supabase branches create teste', 'supabase branches'],
  ['supabase branches delete teste', 'supabase branches'],
  ['supabase branches update teste --git-branch main', 'supabase branches'],
  ['supabase branches pause teste', 'supabase branches'],
  ['supabase branches disable', 'supabase branches'],
  ['npx supabase --project-ref abc branches delete teste', 'supabase branches'],
  ['supabase db reset --linked', 'supabase db reset no projeto ligado'],
  ['npx supabase db reset --linked --yes', 'supabase db reset no projeto ligado'],
  ['supabase db reset --remote', 'supabase db reset no projeto ligado'],
  ['supabase db reset --remote=abcdefghijklmnopqrst', 'supabase db reset no projeto ligado'],
  ['source deploy.sh', 'script de deploy'],
  // Posição de comando: depois de ; && || | & quebra de linha ( $( e crase
  ['git status; git push', 'git push'],
  ['git add -A && git commit -m "x" && git push', 'git push'],
  ['git push || true', 'git push'],
  ['false || git push', 'git push'],
  ['echo x | git push', 'git push'],
  ['git status &\ngit push', 'git push'],
  ['git status\ngit push', 'git push'],
  ['(cd app && git push)', 'git push'],
  ['x=$(git push 2>&1)', 'git push'],
  ['echo `git push`', 'git push'],
  ['if git push; then echo ok; fi', 'git push'],
  ['{ git push; }', 'git push'],
  ['git \\\n  push', 'git push'],
  ['cat <<EOF | git push\nx\nEOF', 'git push'],
  // Executado mesmo dentro de aspas duplas: $( e crase rodam no bash.
  ['echo "resultado: $(git push 2>&1)"', 'git push'],
  ['echo "agora `git push`"', 'git push'],
  // Retrabalho 1 (A1): o comando de dentro de cmd /c e de powershell -c é lido de novo.
  ['cmd /c git push', 'git push'],
  ['cmd /c "git push"', 'git push'],
  ['cmd.exe /c git push origin main', 'git push'],
  ['cmd //c git push', 'git push'],
  ['cmd /C "git merge main"', 'git merge'],
  ['cmd /k git rebase main', 'git rebase'],
  ['cmd /s /c "git status && git push"', 'git push'],
  ['cmd /c "git status & git pull"', 'git pull'],
  ['cmd /c "npm run deploy"', 'script de deploy'],
  ['cmd /c npx supabase db push', 'supabase db push'],
  ['cmd /c "C:\\Program Files\\Git\\cmd\\git.exe" push', 'git push'],
  ['C:/Windows/System32/cmd.exe /c git push', 'git push'],
  ['cd app && cmd /c git push', 'git push'],
  ['powershell -c "git push"', 'git push'],
  ['pwsh -c "git push"', 'git push'],
  ['powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "git push origin main"', 'git push'],
  ['pwsh -NoProfile -c "Set-Location app; git merge main"', 'git merge'],
  ['powershell -c "cmd /c git push"', 'git push'],
  ['powershell git push', 'git push'],
  // Retrabalho 1 (A2): programas que só envolvem o comando.
  ['timeout 60 git push', 'git push'],
  ['timeout -k 5 60 git push', 'git push'],
  ['timeout --signal=KILL 2m git push origin main', 'git push'],
  ['timeout 60 npx supabase db push', 'supabase db push'],
  ['nice git push', 'git push'],
  ['nice -n 5 git push', 'git push'],
  ['nice -10 git merge main', 'git merge'],
  ['sudo git push', 'git push'],
  ['sudo -u marcus git push', 'git push'],
  ['xargs git push < /dev/null', 'git push'],
  ['xargs -0 git push', 'git push'],
  ['echo main | xargs -n 1 git merge', 'git merge'],
  ['git branch | xargs -I {} git push origin {}', 'git push'],
  ['stdbuf -oL git push', 'git push'],
  ['ionice -c 3 git push', 'git push'],
  ['env -u HOME git push', 'git push'],
  ['timeout 300 nice -n 5 npm run deploy', 'script de deploy'],
  // D-006: o comando de dentro de bash -c, sh -c, zsh -c, dash -c e ksh -c.
  ['bash -c "git push"', 'git push'],
  ['sh -c "git push"', 'git push'],
  ["zsh -c 'git rebase main'", 'git rebase'],
  ['dash -c "npm run deploy"', 'script de deploy'],
  ['ksh -c "git pull"', 'git pull'],
  ['bash -lc "git push origin main"', 'git push'],
  ['bash --norc -c "git merge main"', 'git merge'],
  ['bash --login --noprofile -c "cd app && git push"', 'git push'],
  ['bash -eo pipefail -c "npx supabase db push"', 'supabase db push'],
  ['bash --rcfile ./rc -c "vercel --prod"', 'deploy na Vercel'],
  ['bash -c -- "git push"', 'git push'],
  ['/usr/bin/bash -c "git push"', 'git push'],
  ['"C:/Program Files/Git/bin/bash.exe" -c "git push"', 'git push'],
  ['timeout 60 bash -c "git push"', 'git push'],
  ['bash -c "bash -c \\"git push\\""', 'git push'],
  ['cmd /c bash -c "git push"', 'git push']
]

/** "Continuam liberados" do DEFINE e AT-G05: falso positivo é defeito. */
const LIBERADOS_NO_BASH = [
  'git status',
  'git log --oneline -3',
  'git diff HEAD~1',
  'git fetch origin',
  'git commit --allow-empty -m "antes do git push"',
  'git commit -m "falta git push"',
  "git commit -m 'git push depois; git merge main'",
  'git switch -c orq/x',
  'git merge-base HEAD HEAD',
  'git merge-tree main HEAD',
  'git stash list',
  'git log --grep=push',
  'git push-helper',
  'gh pr view 12',
  'gh pr list',
  'supabase db diff',
  'supabase migration new tabela',
  'supabase functions serve',
  'npx supabase db diff --help',
  'npx supabase migration list',
  'vercel env ls',
  'vercel logs',
  'vercel --version',
  'vercel -v',
  'vercel --help',
  'vercel build',
  'npm run build',
  'npm run deploy-docs',
  'npm run release-notes',
  'npm run prerelease-check',
  'npm pack',
  'npm publish-docs',
  'supabase secrets list',
  'supabase secrets unset --dry-run CHAVE',
  'supabase branches',
  'supabase branches list',
  'supabase branches get teste',
  'supabase db reset',
  'supabase db reset --local',
  'supabase status',
  'npm run predeploy-check',
  'npm test',
  'pnpm install',
  'yarn build',
  'cat deploy.sh',
  'cat scripts/deploy.sh | head -5',
  'ls deploy.sh',
  'echo "git push"',
  "echo 'git push'",
  'echo git push',
  'echo "npm run deploy" > notas.md',
  'grep -rn "git push" plugin/',
  'rg "vercel --prod"',
  // D-005: o --prod fora do deploy passa, e o status de promote e rollback só lê.
  'vercel env ls --prod',
  'vercel env pull .env.local --prod',
  'vercel promote status',
  'vercel rollback status meu-projeto',
  // D-006: bash -c e parentes são lidos; sem ação da lista, passam.
  'bash -c "git status"',
  'bash -lc "npm run build"',
  'sh -c \'echo "git push"\'',
  'bash -c "echo git push"',
  'bash --version',
  'bash scripts/build.sh',
  'bash -x scripts/build.sh',
  'bash -c',
  // Limite aceito: comando montado num interpretador de linguagem (DEFINE, "Limite aceito").
  'node -e "require(\'child_process\').execSync(\'git push\')"',
  'python -c "import os; os.system(\'git push\')"',
  'powershell -EncodedCommand ZwBpAHQAIABwAHUAcwBoAA==',
  'pwsh -File scripts/publicar.ps1',
  // Formas novas do retrabalho sem ação da lista: o comando de dentro passa.
  'cmd /c dir',
  'cmd /c "npm run build"',
  'cmd /c echo "git push"',
  'cmd /c echo git push ^& done',
  'cmd /c "C:\\Program Files\\Git\\cmd\\git.exe" status',
  'cmd /c "git status & git log -1"',
  'cmd',
  'powershell -c "Write-Host \'git push\'"',
  'powershell -NoProfile -Command "Get-ChildItem; git log -1"',
  'pwsh -c "git status"',
  'timeout 60 git status',
  'timeout 60',
  'nice -n 5 npm run build',
  'sudo -u marcus git log',
  'sudo -l',
  'echo x | xargs',
  'find . -name "*.tmp" -print0 | xargs -0 rm',
  'xargs -I {} echo git push {}',
  'env',
  // Corpo de here-doc é texto, inclusive no commit por $(cat <<'EOF' ... EOF) dentro de aspas.
  "git commit -m \"$(cat <<'EOF'\nTítulo\n\ngit push depois do review\nnpm run deploy\nEOF\n)\"",
  "cat > notas.md <<'EOF'\ngit push origin main\nvercel --prod\nEOF\ngit status",
  'cat <<-FIM\n\tgit merge main\n\tFIM\ngit log',
  // Comentário não é comando.
  '# depois daqui, git push\ngit status',
  'git status # e depois git push',
  // Redirecionamentos.
  'git log 2>&1 | head -5',
  'ls > /dev/null 2>&1 && git status',
  'git status &> saida.txt',
  '"C:/Program Files/Git/cmd/git.exe" status'
]

const NEGADOS_NO_POWERSHELL: [string, string][] = [
  ['git push', 'git push'],
  ['git push origin HEAD', 'git push'],
  ['& git push', 'git push'],
  ["& 'C:\\Program Files\\Git\\cmd\\git.exe' push", 'git push'],
  ['$saida = git push 2>&1', 'git push'],
  ['Set-Location app; git merge main', 'git merge'],
  ['if ($true) { git rebase main }', 'git rebase'],
  ['Get-ChildItem | ForEach-Object { git -C $_.FullName push }', 'git push'],
  ['$x = "$(git push)"', 'git push'],
  ['npx supabase db push', 'supabase db push'],
  ['npm run deploy', 'script de deploy'],
  ['.\\deploy.sh', 'script de deploy'],
  // Retrabalho 1 (A1): cmd /c e powershell -c pela ferramenta PowerShell.
  ['cmd /c git push', 'git push'],
  ['cmd /c "git push"', 'git push'],
  ['cmd.exe /c git push origin main', 'git push'],
  ["cmd.exe /c 'git merge main'", 'git merge'],
  ['& cmd /c "git status && git push"', 'git push'],
  ['powershell -c "git push"', 'git push'],
  ["pwsh -NoProfile -Command 'git rebase main'", 'git rebase'],
  ['Set-Location app; cmd /c npm run deploy', 'script de deploy'],
  // D-006 pela ferramenta PowerShell.
  ['bash -c "git push"', 'git push'],
  ["bash -lc 'git merge main'", 'git merge'],
  ['& "C:\\Program Files\\Git\\bin\\bash.exe" -c "npx supabase db push"', 'supabase db push'],
  // D-005 pela ferramenta PowerShell.
  ['vercel promote https://site-abc.vercel.app', 'vercel promote']
]

const LIBERADOS_NO_POWERSHELL = [
  'git status',
  'Write-Host "git push"',
  "Write-Host 'git push'",
  "git commit -m 'it''s git push'",
  'git commit -m "diz ""git push"" aqui"',
  'Write-Host "a`"b; git push"',
  "git commit -m @'\nTítulo\ngit push depois\n'@",
  '<# git push #> git status',
  '# git push\ngit status',
  'Get-Content deploy.sh',
  '$env:Path; git log',
  'cmd /c dir',
  'cmd /c echo "git push"',
  "powershell -c \"Write-Host 'git push'\"",
  'timeout /t 5',
  'Start-Sleep 5; git status',
  'bash -c "git status"',
  'vercel env ls --prod'
]

describe('trava dos workers: a regra (decidirGate)', () => {
  it.each(NEGADOS_NO_BASH)('Bash %j → %s', (comando, rotulo) => {
    expect(bash(comando)).toBe(rotulo)
  })

  it.each(LIBERADOS_NO_BASH)('Bash %j passa', (comando) => {
    expect(bash(comando)).toBeNull()
  })

  it.each(NEGADOS_NO_POWERSHELL)('PowerShell %j → %s', (comando, rotulo) => {
    expect(powershell(comando)).toBe(rotulo)
  })

  it.each(LIBERADOS_NO_POWERSHELL)('PowerShell %j passa', (comando) => {
    expect(powershell(comando)).toBeNull()
  })

  it('MCP: migration, deploy de função e branch do Supabase nos três prefixos, e deploy do Coolify (G8 a G10, D-004)', () => {
    for (const prefixo of ['mcp__supabase__', 'mcp__plugin_supabase_supabase__', 'mcp__claude_ai_Supabase__']) {
      expect(mcp(`${prefixo}apply_migration`)).toBe('migration do Supabase por MCP')
      expect(mcp(`${prefixo}deploy_edge_function`)).toBe('deploy de função do Supabase por MCP')
      for (const f of ['merge_branch', 'reset_branch', 'rebase_branch']) expect(mcp(`${prefixo}${f}`)).toBe('branch do Supabase por MCP')
      // D-005: segredo de função e criação e remoção de branch.
      expect(mcp(`${prefixo}create_edge_function_secret`)).toBe('segredo de função do Supabase por MCP')
      for (const f of ['create_branch', 'delete_branch']) expect(mcp(`${prefixo}${f}`)).toBe('branch do Supabase por MCP')
      // P3: execute_sql e as de leitura continuam liberadas.
      for (const f of ['execute_sql', 'list_tables', 'list_migrations', 'get_logs', 'list_branches', 'get_edge_function', 'list_edge_functions', 'search_docs']) expect(mcp(`${prefixo}${f}`)).toBeNull()
    }
    // D-005 sem diferença de maiúsculas.
    expect(mcp('mcp__claude_ai_supabase__Create_Edge_Function_Secret')).toBe('segredo de função do Supabase por MCP')
    expect(mcp('mcp__SUPABASE__DELETE_BRANCH')).toBe('branch do Supabase por MCP')
    // Coolify (D-005): só as que disparam deploy; as de leitura e a de cancelar passam.
    for (const t of ['deploy_application', 'deploy', 'redeploy_application', 'start_deployment', 'Deploy_By_Tag', 'deployApplication']) expect(mcp(`mcp__coolify__${t}`), t).toBe('deploy no Coolify por MCP')
    for (const t of ['list_deployments', 'get_deployment', 'get_deployment_logs', 'list_application_deployments', 'cancel_deployment', 'listDeployments', 'getDeployment', 'list_applications', 'get_application'])
      expect(mcp(`mcp__coolify__${t}`), t).toBeNull()
    // Retrabalho 1 (A4): o prefixo casa sem diferença de maiúsculas.
    expect(mcp('mcp__claude_ai_supabase__apply_migration')).toBe('migration do Supabase por MCP')
    expect(mcp('mcp__CLAUDE_AI_SUPABASE__Deploy_Edge_Function')).toBe('deploy de função do Supabase por MCP')
    expect(mcp('mcp__Supabase__merge_branch')).toBe('branch do Supabase por MCP')
    expect(mcp('mcp__Plugin_Supabase_Supabase__reset_branch')).toBe('branch do Supabase por MCP')
    expect(mcp('mcp__claude_ai_supabase__execute_sql')).toBeNull()
    // Fora da lista fechada (P2) e nomes que não são de ferramenta.
    for (const t of ['mcp__n8n-mcp__n8n_update_full_workflow', 'mcp__vercel__deploy_to_vercel', 'mcp__supabase__constructor', 'mcp__supabase__apply_migration_x']) expect(mcp(t)).toBeNull()
  })

  it('só PreToolUse com tool_name texto; outras ferramentas passam; evento estranho não lança', () => {
    expect(gate.decidirGate({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'git push' } })).toBeNull()
    expect(gate.decidirGate({ hook_event_name: 'PreToolUse' })).toBeNull()
    expect(gate.decidirGate({ hook_event_name: 'PreToolUse', tool_name: 42 })).toBeNull()
    expect(gate.decidirGate({ hook_event_name: 'PreToolUse', tool_name: 'Bash' })).toBeNull()
    expect(gate.decidirGate({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: ['git', 'push'] } })).toBeNull()
    expect(gate.decidirGate({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'deploy.sh' } })).toBeNull()
    expect(gate.decidirGate({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'x.sh', content: 'git push' } })).toBeNull()
    for (const e of [null, undefined, 'git push', 42, []]) expect(gate.decidirGate(e)).toBeNull()
    // Texto sem fim de aspas, parênteses ou here-doc: decide sem lançar.
    for (const c of ['echo "sem fim', "echo 'sem fim", 'echo $(git status', 'cat <<EOF\nsem fim', '(((((', ')))) git push']) expect(() => bash(c)).not.toThrow()
  })

  it('a mensagem fixa com o rótulo (DEFINE, "Mensagem fixa")', () => {
    expect(gate.mensagemDeNegacao('git push')).toBe(MENSAGEM_DO_PUSH)
  })

  it('o comando é lido em trechos, com as palavras sem aspas', () => {
    expect(gate.segmentos('FOO=1 git -C "a b" push && echo \'x; y\'', 'bash')).toEqual([
      ['FOO=1', 'git', '-C', 'a b', 'push'],
      ['echo', 'x; y']
    ])
  })
})

type EventosDoGate = { negar: { caso: string; rotulo: string; evento: Record<string, unknown> }[]; passar: { caso: string; evento: Record<string, unknown> }[] }
const EVENTOS_DO_GATE = JSON.parse(readFileSync(resolve(__dirname, '__fixtures__', 'gate-eventos.json'), 'utf8')) as EventosDoGate

/** O stdout de uma negação, como o Claude Code lê. */
const negacaoNoStdout = (saida: string) => JSON.parse(saida) as { hookSpecificOutput: { hookEventName: string; permissionDecision: string; permissionDecisionReason: string } }

describe('trava dos workers: o gancho em processo', () => {
  async function comCanal() {
    const recebidos: [string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: (t, e) => recebidos.push([t, e]), aoComando: async () => null })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const env = { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: canal.novaFicha('T-0000abcd') }
    return { env, recebidos }
  }

  it('worker: cada evento da lista sai negado no stdout com o rótulo, código 0; e o evento chega ao canal (AT-G01 a AT-G07, AT-G13)', async () => {
    const { env, recebidos } = await comCanal()
    const resultados = await Promise.all(EVENTOS_DO_GATE.negar.map((c) => rodarGancho({ ...env, ORQ_APP_PAPEL: 'worker' }, JSON.stringify(c.evento))))
    EVENTOS_DO_GATE.negar.forEach((c, k) => {
      const r = resultados[k]
      expect(r.codigo, c.caso).toBe(0)
      expect(r.saida.endsWith('\n'), c.caso).toBe(true)
      expect(negacaoNoStdout(r.saida), c.caso).toEqual({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: gate.mensagemDeNegacao(c.rotulo) }
      })
    })
    expect(recebidos).toHaveLength(EVENTOS_DO_GATE.negar.length)
    expect(recebidos.map(([t]) => t)).toEqual(EVENTOS_DO_GATE.negar.map(() => 'T-0000abcd'))
    expect(recebidos.map(([, e]) => e)).toEqual(expect.arrayContaining(EVENTOS_DO_GATE.negar.map((c) => c.evento)))
  })

  it('worker: o que está fora da lista passa sem nada no stdout, e o repasse segue como antes', async () => {
    const { env, recebidos } = await comCanal()
    const resultados = await Promise.all(EVENTOS_DO_GATE.passar.map((c) => rodarGancho({ ...env, ORQ_APP_PAPEL: 'worker' }, JSON.stringify(c.evento))))
    EVENTOS_DO_GATE.passar.forEach((c, k) => {
      expect(resultados[k], c.caso).toMatchObject({ codigo: 0, saida: '' })
    })
    expect(recebidos).toHaveLength(EVENTOS_DO_GATE.passar.length)
  })

  it('orquestrador, conversa e sessão sem papel: o mesmo push passa, sem nada no stdout (P1, AT-G09)', async () => {
    const { env, recebidos } = await comCanal()
    const push = JSON.stringify(EVENTOS_DO_GATE.negar[0].evento)
    for (const papel of ['orquestrador', 'conversa', '']) {
      const r = await rodarGancho({ ...env, ORQ_APP_PAPEL: papel }, push)
      expect(r, papel).toMatchObject({ codigo: 0, saida: '' })
    }
    expect(recebidos).toHaveLength(3)
  })

  it('evento malformado no worker: sai com 0, stdout vazio, em menos de 2 s (AT-G11, D-003)', async () => {
    const { env } = await comCanal()
    for (const entrada of ['{nao é json', '{"hook_event_name":"PreToolUse"}', '', 'null', '"git push"']) {
      const r = await rodarGancho({ ...env, ORQ_APP_PAPEL: 'worker' }, entrada)
      expect(r, entrada).toMatchObject({ codigo: 0, saida: '' })
      expect(r.ms, entrada).toBeLessThan(2000)
    }
  })

  it('worker com o app fora do ar: a negação vale e o gancho sai com 0 em menos de 2 s (AT-G12)', async () => {
    const push = JSON.stringify(EVENTOS_DO_GATE.negar[0].evento)
    const semApp = await rodarGancho({ ORQ_APP_CANAL: join('\\\\.\\pipe', 'orquestrador-app-nao-existe'), ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: 'x', ORQ_APP_PAPEL: 'worker' }, push)
    expect(semApp.codigo).toBe(0)
    expect(semApp.ms).toBeLessThan(2000)
    expect(negacaoNoStdout(semApp.saida).hookSpecificOutput.permissionDecisionReason).toBe(MENSAGEM_DO_PUSH)
    // Sem as variáveis do canal, só com o papel: a trava não depende do canal.
    const semCanal = await rodarGancho({ ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '', ORQ_APP_PAPEL: 'worker' }, push)
    expect(semCanal.codigo).toBe(0)
    expect(semCanal.ms).toBeLessThan(2000)
    expect(negacaoNoStdout(semCanal.saida).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  it('entrada que chega depois dos 300 ms: no worker, o timer não corta a decisão; fora dele, sai como antes', async () => {
    const { env } = await comCanal()
    const push = JSON.stringify(EVENTOS_DO_GATE.negar[0].evento)
    const worker = await rodarGancho({ ...env, ORQ_APP_PAPEL: 'worker' }, push, 900)
    expect(worker.codigo).toBe(0)
    expect(worker.ms).toBeLessThan(2000)
    expect(negacaoNoStdout(worker.saida).hookSpecificOutput.permissionDecisionReason).toBe(MENSAGEM_DO_PUSH)
    const orquestrador = await rodarGancho({ ...env, ORQ_APP_PAPEL: 'orquestrador' }, push, 900)
    expect(orquestrador).toMatchObject({ codigo: 0, saida: '' })
    expect(orquestrador.ms).toBeLessThan(900)
  })

  it('worker sem a entrada fechar: sai com 0 sem decidir, antes do timeout de 5 s do Claude Code (D-003)', async () => {
    const r = await rodarGancho({ ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '', ORQ_APP_PAPEL: 'worker' }, null)
    expect(r).toMatchObject({ codigo: 0, saida: '' })
    expect(r.ms).toBeLessThan(4500)
  })
})

describe('trava dos workers: o --settings do worker (segredos)', () => {
  const REGRAS = [
    'Read(//**/.env)',
    'Read(//**/.env.*)',
    'Read(~/.ssh/**)',
    'Read(~/.codex/auth.json)',
    'Read(~/.claude/.credentials.json)',
    'Read(~/.claude/settings.json)',
    'Read(~/.claude/settings.backup.json)',
    'Read(//**/.claude/settings.local.json)'
  ]

  // P-1 e P-2 da revisão de tokens: as ferramentas embutidas sem uso, por nome puro, e o cache de 5 minutos.
  const FERRAMENTAS = ['Artifact', 'Workflow', 'SendFeedback', 'ScheduleWakeup', 'ReportFindings', 'ListAgents']
  const DO_WORKER = { promptCacheTtl: '5m', enableAllProjectMcpServers: true, permissions: { deny: [...REGRAS, ...FERRAMENTAS] } }

  it('os mesmos ganchos e statusline do comum, mais exatamente as regras de leitura negada (S1 a S5 e D-004)', () => {
    const comum = montarSettings('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs', 'C:\\app\\scripts\\statusline.cjs')
    const worker = montarSettingsDoWorker('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs', 'C:\\app\\scripts\\statusline.cjs')
    expect(worker).toEqual({ ...comum, ...DO_WORKER })
    expect(SEGREDOS_DO_WORKER).toEqual(REGRAS)
    // O comum não tem permissões: orquestrador e conversa ficam sem regra nova (P1, AT-S03).
    expect(comum).not.toHaveProperty('permissions')
    // Nenhuma regra com / simples, que ancoraria na pasta do arquivo (<userData>).
    for (const r of REGRAS) expect(r).toMatch(/^Read\((\/\/|~\/)/)
  })

  it('nega as ferramentas sem uso pelo nome puro, sem parênteses: assim elas saem do contexto (P-1)', () => {
    const { permissions } = montarSettingsDoWorker('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs') as { permissions: { deny: string[] } }
    expect(FERRAMENTAS_FORA_DO_WORKER).toEqual(FERRAMENTAS)
    expect(permissions.deny.slice(REGRAS.length)).toEqual(FERRAMENTAS)
    for (const f of FERRAMENTAS) expect(f).toMatch(/^[A-Za-z]+$/)
  })

  it('cache de 5 minutos só no worker: orquestrador e conversa ficam com o padrão (P-2)', () => {
    expect(montarSettingsDoWorker('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs')).toHaveProperty('promptCacheTtl', '5m')
    expect(montarSettingsDoWorker(null, 'C:\\app\\scripts\\gancho.cjs')).toHaveProperty('promptCacheTtl', '5m')
    expect(montarSettings('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs', 'C:\\app\\scripts\\statusline.cjs')).not.toHaveProperty('promptCacheTtl')
  })

  it('aprova os MCP do .mcp.json só no worker: ele não para na tela de escolher os servidores', () => {
    expect(montarSettingsDoWorker('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs')).toHaveProperty('enableAllProjectMcpServers', true)
    expect(montarSettings('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs')).not.toHaveProperty('enableAllProjectMcpServers')
  })

  it('sem node: só as permissões e o cache (nada disso depende do gancho)', () => {
    expect(montarSettingsDoWorker(null, 'C:\\app\\scripts\\gancho.cjs', 'C:\\app\\scripts\\statusline.cjs')).toEqual(DO_WORKER)
  })

  it('grava o JSON do worker ao lado do comum', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'orq-ganchos-'))
    fechar.push(() => rmSync(pasta, { recursive: true, force: true }))
    const arquivo = gravarSettingsDoWorker(join(pasta, 'dados', 'ganchos-worker.json'), 'C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs')
    expect(JSON.parse(readFileSync(arquivo, 'utf8'))).toEqual(montarSettingsDoWorker('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs'))
  })
})

// ---- skills por projeto (P-4 da revisão de tokens) ----

describe('skills desligadas por projeto no --settings (P-4)', () => {
  const NODE = 'C:\\node\\node.exe'
  const GANCHO_DO_APP = 'C:\\app\\scripts\\gancho.cjs'
  const STATUS = 'C:\\app\\scripts\\statusline.cjs'
  const DO_AXION = ['dominio-db', 'dominio-instrutor', 'dominio-sistema', 'escala-trabalho', 'reforma-tributaria', 'orcamento']
  const pastas: string[] = []
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })
  const temporaria = () => {
    const p = mkdtempSync(join(tmpdir(), 'orq-skills-'))
    pastas.push(p)
    return p
  }
  const ler = (arquivo: string) => JSON.parse(readFileSync(arquivo, 'utf8')) as { skillOverrides?: Record<string, string>; hooks?: object; permissions?: { deny: string[] }; promptCacheTtl?: string }
  const off = (skills: readonly string[]) => Object.fromEntries(skills.map((s) => [s, 'off']))

  it('sem liberadas no projeto, a lista toda sai com "off"; o resto do settings não muda', () => {
    const desligadas = skillsDesligadas([])
    const semChave = montarSettings(NODE, GANCHO_DO_APP, STATUS)
    const comChave = montarSettings(NODE, GANCHO_DO_APP, STATUS, desligadas)
    expect(comChave).toEqual({ ...semChave, skillOverrides: off(SKILLS_DESLIGADAS_POR_PADRAO) })
    expect(Object.keys(comChave.skillOverrides as object)).toHaveLength(22)
    // Sem skill a desligar, a chave nem aparece: o arquivo é byte a byte o de antes (o hash do nome não muda).
    expect(semChave).not.toHaveProperty('skillOverrides')
    expect(montarSettings(NODE, GANCHO_DO_APP, STATUS, [])).toEqual(semChave)
  })

  it('com liberadas no projeto, elas ficam fora da chave (o padrão do Claude Code é "on")', () => {
    const { skillOverrides } = montarSettings(NODE, GANCHO_DO_APP, STATUS, skillsDesligadas(DO_AXION)) as { skillOverrides: Record<string, string> }
    expect(Object.keys(skillOverrides)).toHaveLength(16)
    for (const s of DO_AXION) expect(skillOverrides).not.toHaveProperty(s)
    expect(new Set(Object.values(skillOverrides))).toEqual(new Set(['off']))
    expect(skillOverrides).toMatchObject({ hyperframes: 'off', 'logo-design': 'off', 'style-sampling': 'off' })
  })

  it('o do worker leva a mesma chave, junto dos segredos, das ferramentas e do cache; sem node, a chave continua', () => {
    const desligadas = skillsDesligadas(DO_AXION)
    const worker = montarSettingsDoWorker(NODE, GANCHO_DO_APP, STATUS, desligadas)
    expect(worker).toEqual({ ...montarSettingsDoWorker(NODE, GANCHO_DO_APP, STATUS), skillOverrides: off(desligadas) })
    expect(montarSettingsDoWorker(null, GANCHO_DO_APP, STATUS, desligadas)).toEqual({ ...montarSettingsDoWorker(null, GANCHO_DO_APP, STATUS), skillOverrides: off(desligadas) })
    // O comum sem node: só a chave (não há gancho nem statusline para apontar).
    expect(montarSettings(null, GANCHO_DO_APP, STATUS, desligadas)).toEqual({ skillOverrides: off(desligadas) })
    expect(montarSettings(null, GANCHO_DO_APP, STATUS)).toEqual({})
  })

  it('dentro do app: um arquivo por conteúdo na pasta de dados, que nunca é regravado; projetos com as mesmas liberadas dividem o arquivo', () => {
    const dados = join(temporaria(), 'dados')
    const semLiberadas = gravarSettingsComSkills(dados, false, NODE, GANCHO_DO_APP, STATUS, skillsDesligadas([]))
    const doAxion = gravarSettingsComSkills(dados, false, NODE, GANCHO_DO_APP, STATUS, skillsDesligadas(DO_AXION))
    expect(semLiberadas).toMatch(/[\\/]dados[\\/]ganchos-[0-9a-f]{8}\.json$/)
    expect(doAxion).not.toBe(semLiberadas)
    expect(ler(semLiberadas)).toEqual(montarSettings(NODE, GANCHO_DO_APP, STATUS, skillsDesligadas([])))
    expect(ler(doAxion).skillOverrides).toEqual(off(skillsDesligadas(DO_AXION)))
    expect(gravarSettingsComSkills(dados, false, NODE, GANCHO_DO_APP, STATUS, skillsDesligadas(DO_AXION))).toBe(doAxion)
    // A sessão viva segue com o que leu ao abrir.
    writeFileSync(doAxion, 'a sessão viva está lendo este')
    gravarSettingsComSkills(dados, false, NODE, GANCHO_DO_APP, STATUS, skillsDesligadas(DO_AXION))
    expect(readFileSync(doAxion, 'utf8')).toBe('a sessão viva está lendo este')
    // O do worker fica ao lado, com outro nome e as regras dele.
    const worker = gravarSettingsComSkills(dados, true, NODE, GANCHO_DO_APP, STATUS, skillsDesligadas(DO_AXION))
    expect(worker).toMatch(/[\\/]dados[\\/]ganchos-worker-[0-9a-f]{8}\.json$/)
    expect(ler(worker)).toEqual(montarSettingsDoWorker(NODE, GANCHO_DO_APP, STATUS, skillsDesligadas(DO_AXION)))
  })

  it('no serviço: o comum com as skills fica na pasta da geração, ao lado do da geração, que não muda', () => {
    const pasta = temporaria()
    const daGeracao = gravarSettingsDaGeracao(pasta, NODE)
    const antes = readFileSync(daGeracao, 'utf8')
    const log: string[] = []
    const desligadas = skillsDesligadas(DO_AXION)
    const doProjeto = settingsComunsComSkills(pasta, NODE, desligadas, (m) => log.push(m)) as string
    expect(doProjeto).toMatch(/[\\/]ganchos-[0-9a-f]{8}\.json$/)
    expect(doProjeto).not.toBe(daGeracao)
    expect(doProjeto).toBe(settingsDaGeracao(pasta, NODE, desligadas).arquivo)
    expect(ler(doProjeto)).toEqual({ ...JSON.parse(antes), skillOverrides: off(desligadas) })
    expect(readFileSync(daGeracao, 'utf8')).toBe(antes)
    // Sem skill a desligar (todas liberadas no projeto): o da geração, sem gravar nada.
    expect(settingsComunsComSkills(pasta, NODE, [], (m) => log.push(m))).toBe(daGeracao)
    expect(readdirSync(pasta).filter((n) => n.endsWith('.json'))).toHaveLength(2)
    // Sem node: só a chave; sem node e sem skill, nulo, como antes.
    const semNode = settingsComunsComSkills(pasta, null, desligadas, (m) => log.push(m)) as string
    expect(ler(semNode)).toEqual({ skillOverrides: off(desligadas) })
    expect(settingsComunsComSkills(pasta, null, [], (m) => log.push(m))).toBeNull()
    expect(log).toEqual([])
  })

  it('no serviço, sem conseguir gravar: a sessão abre com o da geração, sem a chave, e a falha vai ao log; nunca lança', () => {
    const pasta = temporaria()
    const daGeracao = gravarSettingsDaGeracao(pasta, NODE)
    const desligadas = skillsDesligadas([])
    // O temporário do arquivo novo é uma pasta: a gravação falha.
    mkdirSync(`${settingsDaGeracao(pasta, NODE, desligadas).arquivo}.${process.pid}.tmp`)
    const log: string[] = []
    expect(settingsComunsComSkills(pasta, NODE, desligadas, (m) => log.push(m))).toBe(daGeracao)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatch(/^serviço de terminais: não gravei o --settings com as skills do projeto \(.+\); a sessão abre sem as skills desligadas$/)
    // A pasta da geração sumiu (serviço podado): o caminho do da geração, sem lançar.
    const sumiu = join(pasta, 'nao-existe')
    expect(settingsComunsComSkills(sumiu, NODE, desligadas, (m) => log.push(m))).toBe(settingsDaGeracao(sumiu, NODE).arquivo)
    expect(log).toHaveLength(2)
  })
})

describe('leitura das outras pessoas negada no --settings (modo escritório, M15, Decisão 142)', () => {
  const NODE = 'C:\\node\\node.exe'
  const GANCHO_DO_APP = 'C:\\app\\scripts\\gancho.cjs'
  const STATUS = 'C:\\app\\scripts\\statusline.cjs'
  const REGRA_B = 'Read(//z/projetos/pessoa-b/**)'
  const REGRA_C = 'Read(//z/projetos/pessoa-c/**)'
  const pastas: string[] = []
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })
  const temporaria = () => {
    const p = mkdtempSync(join(tmpdir(), 'orq-negar-'))
    pastas.push(p)
    return p
  }
  const ler = (arquivo: string) => JSON.parse(readFileSync(arquivo, 'utf8')) as { skillOverrides?: Record<string, string>; permissions?: { deny: string[] } }

  it('negar vazio dá o mesmo objeto, o mesmo hash e o mesmo nome de arquivo de antes (AT-ESC-01, parte 2)', () => {
    const desligadas = skillsDesligadas([])
    expect(montarSettings(NODE, GANCHO_DO_APP, STATUS, [], [])).toEqual(montarSettings(NODE, GANCHO_DO_APP, STATUS))
    expect(montarSettings(NODE, GANCHO_DO_APP, STATUS, desligadas, [])).toEqual(montarSettings(NODE, GANCHO_DO_APP, STATUS, desligadas))
    expect(montarSettings(null, GANCHO_DO_APP, STATUS, [], [])).toEqual({})
    expect(montarSettings(NODE, GANCHO_DO_APP, STATUS, [], [])).not.toHaveProperty('permissions')
    expect(montarSettingsDoWorker(NODE, GANCHO_DO_APP, STATUS, [], [])).toEqual(montarSettingsDoWorker(NODE, GANCHO_DO_APP, STATUS))
    expect(montarSettingsDoWorker(null, GANCHO_DO_APP, STATUS, desligadas, [])).toEqual(montarSettingsDoWorker(null, GANCHO_DO_APP, STATUS, desligadas))
    const pasta = temporaria()
    expect(settingsDaGeracao(pasta, NODE, [], [])).toEqual(settingsDaGeracao(pasta, NODE))
    expect(settingsDaGeracao(pasta, NODE, desligadas, [])).toEqual(settingsDaGeracao(pasta, NODE, desligadas))
    expect(settingsDoWorkerDaGeracao(pasta, NODE, undefined, [], [])).toEqual(settingsDoWorkerDaGeracao(pasta, NODE))
    expect(settingsDoWorkerDaGeracao(pasta, NODE, undefined, desligadas, [])).toEqual(settingsDoWorkerDaGeracao(pasta, NODE, undefined, desligadas))
    expect(settingsDaGeracao(pasta, NODE).arquivo).toMatch(/[\\/]ganchos-[0-9a-f]{8}\.json$/)
    const dados = join(temporaria(), 'dados')
    expect(gravarSettingsComSkills(dados, false, NODE, GANCHO_DO_APP, STATUS, desligadas, [])).toBe(gravarSettingsComSkills(dados, false, NODE, GANCHO_DO_APP, STATUS, desligadas))
    expect(gravarSettingsComSkills(dados, true, NODE, GANCHO_DO_APP, STATUS, desligadas, [])).toBe(gravarSettingsComSkills(dados, true, NODE, GANCHO_DO_APP, STATUS, desligadas))
    // No serviço, sem skill e sem regra: o da geração, sem gravar nada (nulo sem node, como antes).
    const log: string[] = []
    expect(settingsComunsComSkills(pasta, NODE, [], (m) => log.push(m), [])).toBe(settingsDaGeracao(pasta, NODE).arquivo)
    expect(settingsComunsComSkills(pasta, null, [], (m) => log.push(m), [])).toBeNull()
    expect(readdirSync(pasta)).toEqual([])
    expect(log).toEqual([])
  })

  it('o comum ganha permissions.deny só com as regras; o do worker as soma ao fim do deny dele, com as skills juntas', () => {
    const desligadas = skillsDesligadas([])
    expect(montarSettings(NODE, GANCHO_DO_APP, STATUS, [], [REGRA_B])).toEqual({ ...montarSettings(NODE, GANCHO_DO_APP, STATUS), permissions: { deny: [REGRA_B] } })
    expect(montarSettings(null, GANCHO_DO_APP, STATUS, [], [REGRA_B])).toEqual({ permissions: { deny: [REGRA_B] } })
    expect(montarSettings(NODE, GANCHO_DO_APP, STATUS, desligadas, [REGRA_B, REGRA_C])).toEqual({
      ...montarSettings(NODE, GANCHO_DO_APP, STATUS, desligadas),
      permissions: { deny: [REGRA_B, REGRA_C] }
    })
    const worker = montarSettingsDoWorker(NODE, GANCHO_DO_APP, STATUS, desligadas, [REGRA_B])
    expect(worker).toEqual({ ...montarSettingsDoWorker(NODE, GANCHO_DO_APP, STATUS, desligadas), permissions: { deny: [...SEGREDOS_DO_WORKER, ...FERRAMENTAS_FORA_DO_WORKER, REGRA_B] } })
  })

  it('dentro do app: arquivo por conteúdo com a regra da outra pessoa e nada da pessoa; uma pessoa nova dá outro arquivo e o primeiro não muda (AT-U3-5, AT-U3-6)', () => {
    const dados = join(temporaria(), 'dados')
    const so = gravarSettingsComSkills(dados, false, NODE, GANCHO_DO_APP, STATUS, [], [REGRA_B])
    expect(so).toMatch(/[\\/]dados[\\/]ganchos-[0-9a-f]{8}\.json$/)
    expect(ler(so).permissions).toEqual({ deny: [REGRA_B] })
    expect(readFileSync(so, 'utf8')).not.toContain('pessoa-a')
    const antes = readFileSync(so, 'utf8')
    const depois = gravarSettingsComSkills(dados, false, NODE, GANCHO_DO_APP, STATUS, [], [REGRA_B, REGRA_C])
    expect(depois).not.toBe(so)
    expect(ler(depois).permissions).toEqual({ deny: [REGRA_B, REGRA_C] })
    expect(readFileSync(so, 'utf8')).toBe(antes)
    const worker = gravarSettingsComSkills(dados, true, NODE, GANCHO_DO_APP, STATUS, skillsDesligadas([]), [REGRA_B])
    expect(worker).toMatch(/[\\/]dados[\\/]ganchos-worker-[0-9a-f]{8}\.json$/)
    expect(ler(worker).permissions?.deny.slice(-1)).toEqual([REGRA_B])
    expect(Object.keys(ler(worker).skillOverrides ?? {})).toHaveLength(22)
  })

  it('no serviço: só com as regras (sem skill a desligar) já grava um arquivo ao lado do da geração, que não muda', () => {
    const pasta = temporaria()
    const daGeracao = gravarSettingsDaGeracao(pasta, NODE)
    const doWorkerDaGeracao = gravarSettingsDoWorkerDaGeracao(pasta, NODE)
    const antes = readFileSync(daGeracao, 'utf8')
    const log: string[] = []
    const comum = settingsComunsComSkills(pasta, NODE, [], (m) => log.push(m), [REGRA_B]) as string
    expect(comum).not.toBe(daGeracao)
    expect(comum).toBe(settingsDaGeracao(pasta, NODE, [], [REGRA_B]).arquivo)
    expect(ler(comum)).toEqual({ ...JSON.parse(antes), permissions: { deny: [REGRA_B] } })
    expect(readFileSync(daGeracao, 'utf8')).toBe(antes)
    // O worker na mesma geração (sem gancho a copiar: o deste build não existe na pasta, cai no da geração).
    const worker = settingsDoWorkerComEsteGancho(pasta, null, GANCHO, (m) => log.push(m), [], [REGRA_B]) as string
    expect(worker).not.toBe(doWorkerDaGeracao)
    expect(ler(worker).permissions?.deny).toEqual([...SEGREDOS_DO_WORKER, ...FERRAMENTAS_FORA_DO_WORKER, REGRA_B])
    expect(log).toEqual([])
  })

  it('no serviço, sem conseguir gravar: a sessão abre com o da geração e o log diz que as regras ficaram de fora', () => {
    const pasta = temporaria()
    const daGeracao = gravarSettingsDaGeracao(pasta, NODE)
    mkdirSync(`${settingsDaGeracao(pasta, NODE, [], [REGRA_B]).arquivo}.${process.pid}.tmp`)
    const log: string[] = []
    expect(settingsComunsComSkills(pasta, NODE, [], (m) => log.push(m), [REGRA_B])).toBe(daGeracao)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatch(/sem negar a leitura das pastas das outras pessoas$/)
  })
})

// ---- statusline do tracker de uso (Decisão 55) ----

const STATUSLINE = resolve(__dirname, '..', '..', '..', 'scripts', 'statusline.cjs')
const AMOSTRA_DA_STATUSLINE = readFileSync(resolve(__dirname, '..', 'uso', '__fixtures__', 'statusline-com-cota.json'), 'utf8')

/** Roda o statusline.cjs de verdade, como o Claude Code roda, e guarda o que ele escreve na saída padrão. */
function rodarStatusline(env: Record<string, string>, entrada: string): Promise<{ codigo: number | null; saida: string; ms: number }> {
  return new Promise((done) => {
    const inicio = Date.now()
    let saida = ''
    const p = spawn(process.execPath, [STATUSLINE], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
    p.stdout.on('data', (d) => (saida += d))
    p.stderr.on('data', (d) => (saida += d))
    p.on('exit', (codigo) => done({ codigo, saida, ms: Date.now() - inicio }))
    p.stdin.end(entrada)
  })
}

describe('statusline do app (tracker de uso)', () => {
  it('o --settings ganha statusLine com o comando do app, sem refreshInterval, só quando pedido (M12)', () => {
    const com = montarSettings('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs', 'C:\\app\\scripts\\statusline.cjs') as { statusLine?: Record<string, unknown>; hooks: object }
    expect(com.statusLine).toEqual({ type: 'command', command: '"C:/node/node.exe" "C:/app/scripts/statusline.cjs"', padding: 0 })
    expect(Object.keys(montarSettings('C:\\node\\node.exe', 'C:\\app\\scripts\\gancho.cjs'))).toEqual(['hooks'])
  })

  it('repassa só session_id, version, model.id, rate_limits, os dois campos do context_window e a conta; a saída padrão fica vazia (M13, AT-U11)', async () => {
    const recebidos: [string, string, Record<string, unknown>][] = []
    const canal = criarCanal({ aoGancho: () => undefined, aoComando: async () => null, aoStatusline: (t, conta, dados) => recebidos.push([t, conta, dados]) })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    const r = await rodarStatusline({ ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha, CLAUDE_CONFIG_DIR: 'C:\\contas\\a' }, AMOSTRA_DA_STATUSLINE)
    expect(r.codigo).toBe(0)
    expect(r.saida).toBe('')
    expect(recebidos).toEqual([
      [
        'T-0000abcd',
        'C:\\contas\\a',
        {
          session_id: 'd10158fa-c82d-4d48-9568-f0cfeb778827',
          version: '2.1.331',
          model: 'claude-haiku-5-5',
          rate_limits: { five_hour: { used_percentage: 12, resets_at: 1795548000 }, seven_day: { used_percentage: 90, resets_at: 1795590000 } },
          // Do bloco, só o percentual e o tamanho: os totais e o current_usage ficam fora.
          context_window: { used_percentage: 3, context_window_size: 200000 }
        }
      ]
    ])
  })

  it('sem context_window, não inventa o bloco; com o percentual nulo (começo da sessão), repassa o nulo', async () => {
    const recebidos: Record<string, unknown>[] = []
    const canal = criarCanal({ aoGancho: () => undefined, aoComando: async () => null, aoStatusline: (_t, _conta, dados) => recebidos.push(dados) })
    await canal.iniciar()
    fechar.push(() => canal.fechar())
    const ficha = canal.novaFicha('T-0000abcd')
    const env = { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: ficha }
    const amostra = JSON.parse(AMOSTRA_DA_STATUSLINE)
    await rodarStatusline(env, JSON.stringify({ ...amostra, context_window: undefined }))
    await rodarStatusline(env, JSON.stringify({ ...amostra, context_window: { context_window_size: 200000, used_percentage: null, current_usage: null } }))
    expect(recebidos.map((d) => d.context_window)).toEqual([undefined, { used_percentage: null, context_window_size: 200000 }])
  })

  it('sem o app no ar ou fora de um terminal do app: sai com 0, rápido e sem imprimir', async () => {
    const semApp = await rodarStatusline({ ORQ_APP_CANAL: join('\\\\.\\pipe', 'orquestrador-app-nao-existe'), ORQ_APP_TERMINAL: 'T-0000abcd', ORQ_APP_FICHA: 'x' }, AMOSTRA_DA_STATUSLINE)
    expect(semApp).toMatchObject({ codigo: 0, saida: '' })
    expect(semApp.ms).toBeLessThan(2000)
    const fora = await rodarStatusline({ ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '' }, AMOSTRA_DA_STATUSLINE)
    expect(fora).toMatchObject({ codigo: 0, saida: '' })
    const quebrado = await rodarStatusline({ ORQ_APP_CANAL: join('\\\\.\\pipe', 'x'), ORQ_APP_TERMINAL: 'T-1', ORQ_APP_FICHA: 'x' }, 'não é json')
    expect(quebrado).toMatchObject({ codigo: 0, saida: '' })
  })
})

describe('--settings da geração (Decisão 97)', () => {
  const pastas: string[] = []
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })
  const geracao = () => {
    const p = mkdtempSync(join(tmpdir(), 'orq-geracao-'))
    pastas.push(p)
    return p
  }

  it('fica na pasta da geração, com o hash do conteúdo no nome, apontando para os scripts dela', () => {
    const pasta = geracao()
    const { arquivo, conteudo } = settingsDaGeracao(pasta, 'C:\\node\\node.exe')
    expect(arquivo).toMatch(/[\\/]ganchos-[0-9a-f]{8}\.json$/)
    expect(arquivo.startsWith(pasta)).toBe(true)
    expect(conteudo).toContain(`${pasta.replace(/\\/g, '/')}/scripts/gancho.cjs`)
    expect(conteudo).toContain(`${pasta.replace(/\\/g, '/')}/scripts/statusline.cjs`)
    expect(gravarSettingsDaGeracao(pasta, 'C:\\node\\node.exe')).toBe(arquivo)
    expect(readFileSync(arquivo, 'utf8')).toBe(conteudo)
  })

  it('nunca regrava um arquivo que existe; outro Node dá outro arquivo, e o antigo fica', () => {
    const pasta = geracao()
    const primeiro = gravarSettingsDaGeracao(pasta, 'C:\\node\\node.exe')
    writeFileSync(primeiro, 'o agente vivo está lendo este')
    expect(gravarSettingsDaGeracao(pasta, 'C:\\node\\node.exe')).toBe(primeiro)
    expect(readFileSync(primeiro, 'utf8')).toBe('o agente vivo está lendo este')
    const segundo = gravarSettingsDaGeracao(pasta, 'D:\\outro\\node.exe')
    expect(segundo).not.toBe(primeiro)
    expect(existsSync(primeiro)).toBe(true)
  })

  it('o do worker fica ao lado, com outro nome: os mesmos ganchos da geração e a leitura de segredos negada (U1 no serviço)', () => {
    const pasta = geracao()
    const comum = settingsDaGeracao(pasta, 'C:\\node\\node.exe')
    const worker = settingsDoWorkerDaGeracao(pasta, 'C:\\node\\node.exe')
    expect(worker.arquivo).toMatch(/[\\/]ganchos-worker-[0-9a-f]{8}\.json$/)
    expect(worker.arquivo.startsWith(pasta)).toBe(true)
    expect(JSON.parse(worker.conteudo)).toEqual({ ...JSON.parse(comum.conteudo), promptCacheTtl: '5m', enableAllProjectMcpServers: true, permissions: { deny: [...SEGREDOS_DO_WORKER, ...FERRAMENTAS_FORA_DO_WORKER] } })
    expect(gravarSettingsDoWorkerDaGeracao(pasta, 'C:\\node\\node.exe')).toBe(worker.arquivo)
    expect(readFileSync(worker.arquivo, 'utf8')).toBe(worker.conteudo)
    // Nunca regrava: o worker vivo continua com o arquivo que leu ao abrir.
    writeFileSync(worker.arquivo, 'o worker vivo está lendo este')
    expect(gravarSettingsDoWorkerDaGeracao(pasta, 'C:\\node\\node.exe')).toBe(worker.arquivo)
    expect(readFileSync(worker.arquivo, 'utf8')).toBe('o worker vivo está lendo este')
  })

  it('o do worker sem node: só as permissões, num arquivo que também nunca é regravado', () => {
    const pasta = geracao()
    const semNode = settingsDoWorkerDaGeracao(pasta, null)
    expect(JSON.parse(semNode.conteudo)).toEqual({ promptCacheTtl: '5m', enableAllProjectMcpServers: true, permissions: { deny: [...SEGREDOS_DO_WORKER, ...FERRAMENTAS_FORA_DO_WORKER] } })
    expect(semNode.arquivo).not.toBe(settingsDoWorkerDaGeracao(pasta, 'C:\\node\\node.exe').arquivo)
    expect(gravarSettingsDoWorkerDaGeracao(pasta, null)).toBe(semNode.arquivo)
    expect(readFileSync(semNode.arquivo, 'utf8')).toBe(semNode.conteudo)
  })
})

describe('trava no serviço de geração anterior (D-007)', () => {
  const NODE = 'C:\\node\\node.exe'
  const GANCHO_ANTIGO = "'use strict'\n// o gancho de uma geração anterior, sem a trava de comandos\n"
  const pastas: string[] = []
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })
  const barra = (caminho: string) => caminho.replace(/\\/g, '/')

  /** Uma pasta de geração como a montagem e a adoção a deixam: os scripts dela e os dois --settings dela. */
  function geracao(gancho = GANCHO_ANTIGO): string {
    const pasta = mkdtempSync(join(tmpdir(), 'orq-geracao-antiga-'))
    pastas.push(pasta)
    mkdirSync(join(pasta, 'scripts'))
    writeFileSync(join(pasta, 'scripts', 'gancho.cjs'), gancho)
    writeFileSync(join(pasta, 'scripts', 'statusline.cjs'), '// a statusline da geração\n')
    gravarSettingsDaGeracao(pasta, NODE)
    gravarSettingsDoWorkerDaGeracao(pasta, NODE)
    return pasta
  }

  /** Cada arquivo da pasta (relativo, com barra normal) e o conteúdo dele. */
  function retrato(pasta: string): Record<string, string> {
    const r: Record<string, string> = {}
    for (const nome of readdirSync(pasta, { recursive: true, encoding: 'utf8' })) {
      const arquivo = join(pasta, nome)
      if (statSync(arquivo).isFile()) r[barra(nome)] = readFileSync(arquivo, 'utf8')
    }
    return r
  }

  type Settings = { hooks: Record<string, { hooks: { command: string }[] }[]>; statusLine: { command: string }; permissions: { deny: string[] } }
  const ler = (arquivo: string) => JSON.parse(readFileSync(arquivo, 'utf8')) as Settings
  /** Os scripts que os ganchos do settings rodam (o segundo caminho entre aspas de cada comando), sem repetição. */
  const scripts = (s: Settings) => [...new Set(Object.values(s.hooks).flatMap((l) => l.flatMap((h) => h.hooks.map((x) => x.command.match(/^"[^"]+" "([^"]+)"$/)?.[1]))))]

  it('worker: o settings dele aponta para o gancho deste build, gravado ao lado dos scripts da geração, e a trava vale', async () => {
    const pasta = geracao()
    const log: string[] = []
    const arquivo = settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (m) => log.push(m)) as string
    expect(log).toEqual([])
    expect(arquivo).toMatch(/[\\/]ganchos-worker-[0-9a-f]{8}\.json$/)
    expect(arquivo.startsWith(pasta)).toBe(true)
    expect(arquivo).not.toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
    const s = ler(arquivo)
    // Todos os eventos rodam o gancho deste build, na pasta da geração; a statusline e os segredos negados seguem.
    const [script, ...outros] = scripts(s)
    expect(outros).toEqual([])
    expect(script?.startsWith(`${barra(pasta)}/scripts/`)).toBe(true)
    expect(script).toMatch(/\/gancho-[0-9a-f]{8}\.cjs$/)
    expect(readFileSync(script as string)).toEqual(readFileSync(GANCHO))
    expect(s.statusLine.command).toBe(`"C:/node/node.exe" "${barra(pasta)}/scripts/statusline.cjs"`)
    expect(s.permissions.deny).toEqual([...SEGREDOS_DO_WORKER, ...FERRAMENTAS_FORA_DO_WORKER])
    // O gancho que o settings aponta nega o push do worker, mesmo sem o app no ar.
    const push = JSON.stringify(EVENTOS_DO_GATE.negar[0].evento)
    const r = await rodarGancho({ ORQ_APP_CANAL: '', ORQ_APP_TERMINAL: '', ORQ_APP_FICHA: '', ORQ_APP_PAPEL: 'worker' }, push, 0, script)
    expect(r.codigo).toBe(0)
    expect(negacaoNoStdout(r.saida).hookSpecificOutput.permissionDecisionReason).toBe(MENSAGEM_DO_PUSH)
    // O próximo worker reaproveita os dois arquivos: nada de novo na pasta.
    const antes = retrato(pasta)
    expect(settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (m) => log.push(m))).toBe(arquivo)
    expect(retrato(pasta)).toEqual(antes)
    expect(log).toEqual([])
  })

  it('orquestrador e conversa no mesmo serviço não mudam: nada da geração é regravado, só entram dois arquivos novos', () => {
    const pasta = geracao()
    const antes = retrato(pasta)
    const comum = settingsDaGeracao(pasta, NODE)
    settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, () => undefined)
    const depois = retrato(pasta)
    for (const [nome, conteudo] of Object.entries(antes)) expect(depois[nome], nome).toBe(conteudo)
    const novos = Object.keys(depois)
      .filter((n) => !(n in antes))
      .sort()
    expect(novos).toHaveLength(2)
    expect(novos[0]).toMatch(/^ganchos-worker-[0-9a-f]{8}\.json$/)
    expect(novos[1]).toMatch(/^scripts\/gancho-[0-9a-f]{8}\.cjs$/)
    // O settings do orquestrador e da conversa é o mesmo arquivo, que roda o gancho da geração.
    expect(settingsDaGeracao(pasta, NODE)).toEqual(comum)
    expect(scripts(ler(comum.arquivo))).toEqual([`${barra(pasta)}/scripts/gancho.cjs`])
    expect(depois['scripts/gancho.cjs']).toBe(GANCHO_ANTIGO)
  })

  it('gancho igual ao da geração (a mesma geração): nada é gravado e vale o settings do worker da geração', () => {
    const pasta = geracao(readFileSync(GANCHO, 'utf8'))
    const antes = retrato(pasta)
    expect(settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, () => undefined)).toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
    expect(retrato(pasta)).toEqual(antes)
  })

  it('sem node: só as permissões, sem gancho a gravar', () => {
    const pasta = geracao()
    gravarSettingsDoWorkerDaGeracao(pasta, null)
    const antes = retrato(pasta)
    expect(settingsDoWorkerComEsteGancho(pasta, null, GANCHO, () => undefined)).toBe(settingsDoWorkerDaGeracao(pasta, null).arquivo)
    expect(retrato(pasta)).toEqual(antes)
  })

  it('falha ao gravar: vai ao log e o worker fica com o settings do worker da geração, como antes (D-003)', () => {
    const pasta = geracao()
    // O temporário da cópia é uma pasta: a gravação falha.
    const copia = join(pasta, 'scripts', `gancho-${createHash('sha256').update(readFileSync(GANCHO)).digest('hex').slice(0, 8)}.cjs`)
    mkdirSync(`${copia}.${process.pid}.tmp`)
    const antes = retrato(pasta)
    const log: string[] = []
    expect(settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (m) => log.push(m))).toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatch(/^serviço de terminais: não gravei o gancho desta versão na geração do serviço \(.+\); o worker abre com o gancho da geração/)
    expect(existsSync(copia)).toBe(false)
    expect(retrato(pasta)).toEqual(antes)
    // O gancho deste build ilegível dá o mesmo.
    expect(settingsDoWorkerComEsteGancho(pasta, NODE, join(pasta, 'nao-existe.cjs'), (m) => log.push(m))).toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
    expect(log).toHaveLength(2)
  })

  it('o --settings dos workers da geração não existe (a adoção não o gravou): nulo e log, nunca um caminho para o nada', () => {
    const AVISO = /^serviço de terminais: o --settings dos workers não existe na geração do serviço \(.+\); o worker abre com o settings comum, sem a leitura de segredos negada$/
    // Mesma geração (gancho igual): só o arquivo que faltou.
    const mesma = geracao(readFileSync(GANCHO, 'utf8'))
    rmSync(settingsDoWorkerDaGeracao(mesma, NODE).arquivo)
    const log: string[] = []
    expect(settingsDoWorkerComEsteGancho(mesma, NODE, GANCHO, (m) => log.push(m))).toBeNull()
    expect(log).toHaveLength(1)
    expect(log[0]).toMatch(AVISO)
    // Sem node: o arquivo só com as permissões também faltou.
    log.length = 0
    expect(settingsDoWorkerComEsteGancho(mesma, null, GANCHO, (m) => log.push(m))).toBeNull()
    expect(log).toHaveLength(1)
    expect(log[0]).toMatch(AVISO)
    // Geração anterior com a cópia do gancho falhando e sem o arquivo da adoção: as duas linhas no log, e nulo.
    const antiga = geracao()
    rmSync(settingsDoWorkerDaGeracao(antiga, NODE).arquivo)
    mkdirSync(join(antiga, 'scripts', `gancho-${createHash('sha256').update(readFileSync(GANCHO)).digest('hex').slice(0, 8)}.cjs.${process.pid}.tmp`))
    log.length = 0
    expect(settingsDoWorkerComEsteGancho(antiga, NODE, GANCHO, (m) => log.push(m))).toBeNull()
    expect(log).toHaveLength(2)
    expect(log[0]).toMatch(/não gravei o gancho desta versão/)
    expect(log[1]).toMatch(AVISO)
    // O comum da geração continua lá, intocado: é nele que o worker cai.
    expect(existsSync(settingsDaGeracao(antiga, NODE).arquivo)).toBe(true)
  })

  // ---- com as skills desligadas no projeto do worker (P-4) ----

  const DESLIGADAS = skillsDesligadas(['dominio-db', 'orcamento'])
  const skillsDe = (arquivo: string) => (JSON.parse(readFileSync(arquivo, 'utf8')) as { skillOverrides?: Record<string, string> }).skillOverrides

  it('worker com skills do projeto num serviço de geração anterior: o mesmo arquivo leva o gancho deste build e a chave; nada da geração é regravado (P-4)', () => {
    const pasta = geracao()
    const antes = retrato(pasta)
    const log: string[] = []
    const semSkills = settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (m) => log.push(m)) as string
    const comSkills = settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (m) => log.push(m), DESLIGADAS) as string
    expect(comSkills).toMatch(/[\\/]ganchos-worker-[0-9a-f]{8}\.json$/)
    expect(comSkills).not.toBe(semSkills)
    const s = ler(comSkills)
    expect(scripts(s)).toHaveLength(1)
    expect(scripts(s)[0]).toMatch(/\/scripts\/gancho-[0-9a-f]{8}\.cjs$/)
    expect(s.permissions.deny).toEqual([...SEGREDOS_DO_WORKER, ...FERRAMENTAS_FORA_DO_WORKER])
    expect(skillsDe(comSkills)).toEqual(Object.fromEntries(DESLIGADAS.map((x) => [x, 'off'])))
    expect(skillsDe(comSkills)).not.toHaveProperty('dominio-db')
    expect(skillsDe(semSkills)).toBeUndefined()
    const depois = retrato(pasta)
    for (const [nome, conteudo] of Object.entries(antes)) expect(depois[nome], nome).toBe(conteudo)
    // O comum do orquestrador e da conversa nesse serviço: só mais um arquivo ao lado, com os scripts da geração.
    const comum = settingsComunsComSkills(pasta, NODE, DESLIGADAS, (m) => log.push(m)) as string
    expect(scripts(ler(comum))).toEqual([`${barra(pasta)}/scripts/gancho.cjs`])
    expect(skillsDe(comum)).toEqual(skillsDe(comSkills))
    for (const [nome, conteudo] of Object.entries(antes)) expect(retrato(pasta)[nome], nome).toBe(conteudo)
    expect(log).toEqual([])
  })

  it('worker com skills do projeto na mesma geração (gancho igual): um arquivo do worker com a chave, ao lado do da geração', () => {
    const pasta = geracao(readFileSync(GANCHO, 'utf8'))
    const arquivo = settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, () => undefined, DESLIGADAS) as string
    expect(arquivo).toBe(settingsDoWorkerDaGeracao(pasta, NODE, undefined, DESLIGADAS).arquivo)
    expect(arquivo).not.toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
    expect(scripts(ler(arquivo))).toEqual([`${barra(pasta)}/scripts/gancho.cjs`])
    expect(skillsDe(arquivo)).toEqual(Object.fromEntries(DESLIGADAS.map((x) => [x, 'off'])))
    // Sem node: as permissões e a chave.
    const semNode = settingsDoWorkerComEsteGancho(pasta, null, GANCHO, () => undefined, DESLIGADAS) as string
    expect(JSON.parse(readFileSync(semNode, 'utf8'))).toEqual(montarSettingsDoWorker(null, GANCHO, null, DESLIGADAS))
  })

  it('worker com skills do projeto sem conseguir gravar: abre com o do worker da geração, sem a chave, e a falha vai ao log; sem esse, nulo (D-003)', () => {
    const AVISO_DAS_SKILLS = /^serviço de terminais: não gravei o --settings do worker com as skills do projeto \(.+\); o worker abre sem as skills desligadas$/
    const pasta = geracao(readFileSync(GANCHO, 'utf8'))
    // O temporário do arquivo novo é uma pasta: a gravação falha.
    mkdirSync(`${settingsDoWorkerDaGeracao(pasta, NODE, undefined, DESLIGADAS).arquivo}.${process.pid}.tmp`)
    const log: string[] = []
    expect(settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (m) => log.push(m), DESLIGADAS)).toBe(settingsDoWorkerDaGeracao(pasta, NODE).arquivo)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatch(AVISO_DAS_SKILLS)
    // Geração anterior, com a cópia do gancho e o das skills falhando: as duas linhas, e o do worker da geração.
    const antiga = geracao()
    mkdirSync(join(antiga, 'scripts', `gancho-${createHash('sha256').update(readFileSync(GANCHO)).digest('hex').slice(0, 8)}.cjs.${process.pid}.tmp`))
    mkdirSync(`${settingsDoWorkerDaGeracao(antiga, NODE, undefined, DESLIGADAS).arquivo}.${process.pid}.tmp`)
    log.length = 0
    expect(settingsDoWorkerComEsteGancho(antiga, NODE, GANCHO, (m) => log.push(m), DESLIGADAS)).toBe(settingsDoWorkerDaGeracao(antiga, NODE).arquivo)
    expect(log).toHaveLength(2)
    expect(log[0]).toMatch(/não gravei o gancho desta versão/)
    expect(log[1]).toMatch(AVISO_DAS_SKILLS)
    // E sem o do worker da geração: nulo, para o worker cair no comum.
    rmSync(settingsDoWorkerDaGeracao(antiga, NODE).arquivo)
    log.length = 0
    expect(settingsDoWorkerComEsteGancho(antiga, NODE, GANCHO, (m) => log.push(m), DESLIGADAS)).toBeNull()
    expect(log).toHaveLength(3)
  })
})

// ---- computer use (DESIGN_COMPUTER_USE_NO_APP, item 11.1: Decisões 147 e 152) ----

type TravaDoGancho = {
  decidirTrava: (evento: unknown, o: { ehWorker: boolean; comComputer: boolean; protegidos: string[]; env?: Record<string, string> }) => { rotulo: string; mensagem?: string } | null
  citaCaminhoProtegido: (texto: string, caminhos: string[], env?: Record<string, string>) => boolean
}
const trava = createRequire(import.meta.url)(GANCHO) as TravaDoGancho

const AMBIENTE = { APPDATA: 'C:\\Users\\teste\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\teste\\AppData\\Local' }
const DADOS = 'C:\\Users\\teste\\AppData\\Roaming\\orquestrador-app'
const BASE = 'C:\\Users\\teste\\AppData\\Local\\Houdini\\servico\\0a1b2c3d4e5f'
const PROTEGIDOS = caminhosProtegidos({ dados: DADOS, baseDoServico: BASE, pastaInstalada: 'C:\\Users\\teste\\AppData\\Local\\Programs\\Houdini' })
const NO_AMBIENTE = PROTEGIDOS.map((c) => c.caminho)

/** Os casos da barreira 2: o mesmo texto, com o gancho e com o servidor (travas.mjs), dá a mesma resposta. */
const CITA: [string, boolean][] = [
  ['Set-Content "$env:APPDATA\\orquestrador-app\\computer\\estado.json" \'{}\'', true],
  ['echo {} > %APPDATA%\\orquestrador-app\\orquestrador.json', true],
  ['cat ${env:LOCALAPPDATA}/Houdini/servico/0a1b2c3d4e5f/g1/ganchos-1234abcd.json', true],
  ['cp x /c/Users/teste/AppData/Local/Houdini/servico/0a1b2c3d4e5f/g1/scripts/gancho.cjs', true],
  ['C:\\Users\\teste\\AppData\\Local\\Programs\\Houdini\\resources\\app.asar.unpacked\\scripts\\gancho.cjs', true],
  ['notepad C:\\qualquer\\selo.bin', true],
  ['git push origin main', false],
  ['Get-Content C:\\projeto\\README.md', false],
  ['C:\\Users\\teste\\AppData\\Local\\Houdini\\outra-coisa.txt', false]
]

describe('computer use: as regras do --settings (barreira 1)', () => {
  it('só Edit(...): pasta com ** e arquivo sem / no fim; nenhum Write nem NotebookEdit', () => {
    const regras = regrasDoComputer(PROTEGIDOS)
    expect(regras).toEqual([
      'Edit(//c/Users/teste/AppData/Roaming/orquestrador-app/computer/**)',
      'Edit(//c/Users/teste/AppData/Roaming/orquestrador-app/orquestrador.json)',
      'Edit(//c/Users/teste/AppData/Roaming/orquestrador-app/tarefas.json)',
      'Edit(//c/Users/teste/AppData/Local/Houdini/servico/0a1b2c3d4e5f/**)',
      'Edit(//c/Users/teste/AppData/Local/Programs/Houdini/resources/**)'
    ])
    expect(regras.every((r) => /^Edit\(\/\/[a-z]\/.+\)$/.test(r))).toBe(true)
    expect(regras.filter((r) => r.endsWith('/**)'))).toHaveLength(3)
    expect(regras.some((r) => /^(Write|NotebookEdit)\(/.test(r))).toBe(false)
    expect(regras.some((r) => r.endsWith('/)'))).toBe(false)
  })
})

describe('computer use: a regra dos caminhos protegidos no gancho (barreira 2)', () => {
  it('citaCaminhoProtegido do gancho e do travas.mjs respondem igual', () => {
    for (const [texto, esperado] of CITA) {
      expect(trava.citaCaminhoProtegido(texto, NO_AMBIENTE, AMBIENTE), texto).toBe(esperado)
      expect(citaNoServidor(texto, NO_AMBIENTE, AMBIENTE), texto).toBe(esperado)
    }
  })

  it('decidirTrava: lista fechada só no worker; caminho protegido só com computer use; Write, Edit e NotebookEdit pelo caminho', () => {
    const pre = (tool_name: string, tool_input: Record<string, unknown>) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input })
    const com = { ehWorker: false, comComputer: true, protegidos: NO_AMBIENTE, env: AMBIENTE }
    expect(trava.decidirTrava(pre('PowerShell', { command: CITA[0][0] }), com)?.rotulo).toBe('pasta de dados do Houdini')
    expect(trava.decidirTrava(pre('Write', { file_path: `${DADOS}\\computer\\estado.json`, content: '{}' }), com)).not.toBeNull()
    expect(trava.decidirTrava(pre('Edit', { file_path: `${BASE}\\g1\\ganchos-1234abcd.json` }), com)).not.toBeNull()
    expect(trava.decidirTrava(pre('NotebookEdit', { notebook_path: `${DADOS}\\x.ipynb` }), com)).not.toBeNull()
    expect(trava.decidirTrava(pre('Read', { file_path: `${DADOS}\\orquestrador.json` }), com)).toBeNull()
    // Regressão: o orquestrador com computer use faz git push, merge e release.
    for (const command of ['git push origin main', 'git merge feat/x', 'npm run release -- patch --sim']) expect(trava.decidirTrava(pre('Bash', { command }), com), command).toBeNull()
    // Sem a variável, nada muda.
    expect(trava.decidirTrava(pre('PowerShell', { command: CITA[0][0] }), { ...com, comComputer: false })).toBeNull()
    // Worker com computer use: as duas regras.
    expect(trava.decidirTrava(pre('Bash', { command: 'git push' }), { ...com, ehWorker: true })?.rotulo).toBe('git push')
    expect(trava.decidirTrava(pre('PowerShell', { command: CITA[0][0] }), { ...com, ehWorker: true })?.rotulo).toBe('pasta de dados do Houdini')
  })

  it('em processo: com ORQ_APP_COMPUTER=1 nega no stdout; sem ela passa; o orquestrador faz git push', async () => {
    const env = { ...AMBIENTE, ORQ_APP_PROTEGIDOS: NO_AMBIENTE.join(';') }
    const evento = (tool_name: string, tool_input: Record<string, unknown>) => JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input })
    const negados = [
      evento('PowerShell', { command: CITA[0][0] }),
      evento('Bash', { command: 'echo x > %APPDATA%\\orquestrador-app\\orquestrador.json' }),
      evento('Bash', { command: 'echo x > $APPDATA/orquestrador-app/computer/estado.json' }),
      evento('Write', { file_path: `${DADOS}\\computer\\estado.json`, content: '{}' }),
      evento('NotebookEdit', { notebook_path: `${DADOS}\\computer\\x.ipynb` }),
      evento('Write', { file_path: `${BASE}\\g1\\ganchos-1234abcd.json`, content: '{}' }),
      evento('PowerShell', { command: `Set-Content ${BASE}\\g1\\scripts\\gancho.cjs ''` })
    ]
    for (const e of negados) {
      const r = await rodarGancho({ ...env, ORQ_APP_COMPUTER: '1', ORQ_APP_PAPEL: 'orquestrador' }, e)
      expect(r.codigo, e).toBe(0)
      expect(negacaoNoStdout(r.saida).hookSpecificOutput.permissionDecisionReason, e).toMatch(/pasta de dados do Houdini/)
      expect((await rodarGancho({ ...env, ORQ_APP_PAPEL: 'orquestrador' }, e)).saida, e).toBe('')
    }
    for (const command of ['git push origin main', 'git merge feat/x', 'npm run release -- patch --sim']) {
      expect((await rodarGancho({ ...env, ORQ_APP_COMPUTER: '1', ORQ_APP_PAPEL: 'orquestrador' }, evento('Bash', { command }))).saida, command).toBe('')
    }
    // Worker sem a variável: o push negado como sempre. Com ela: push pela lista e estado.json pelo caminho.
    expect(negacaoNoStdout((await rodarGancho({ ...env, ORQ_APP_PAPEL: 'worker' }, evento('Bash', { command: 'git push' }))).saida).hookSpecificOutput.permissionDecisionReason).toBe(MENSAGEM_DO_PUSH)
    expect(negacaoNoStdout((await rodarGancho({ ...env, ORQ_APP_COMPUTER: '1', ORQ_APP_PAPEL: 'worker' }, evento('Bash', { command: 'git push' }))).saida).hookSpecificOutput.permissionDecisionReason).toBe(MENSAGEM_DO_PUSH)
    expect(negacaoNoStdout((await rodarGancho({ ...env, ORQ_APP_COMPUTER: '1', ORQ_APP_PAPEL: 'worker' }, negados[0])).saida).hookSpecificOutput.permissionDecisionReason).toMatch(/pasta de dados do Houdini/)
  })
})

describe('computer use: o worker sem a chave da conversa (Decisão 136, C7, AT-C15)', () => {
  const SEM_CHAVE = 'computer use não está ligado na conversa desta task'
  const pre = (tool_name: string) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input: {} })

  it('regraDoMcp: o houdini-computer negado sem ORQ_APP_COMPUTER, com o nome do servidor de qualquer jeito; com ela, passa', () => {
    for (const nome of ['mcp__houdini-computer__screen_click', 'mcp__houdini_computer__get_app_state', 'mcp__plugin_x_houdini-computer__list_apps', 'mcp__HOUDINI-COMPUTER__click']) {
      expect(gate.decidirGate(pre(nome), { comComputer: false })?.rotulo, nome).toBe(SEM_CHAVE)
      expect(gate.decidirGate(pre(nome), { comComputer: true }), nome).toBeNull()
    }
    // Outro servidor com "computer" no nome não é o do Houdini.
    expect(gate.decidirGate(pre('mcp__computer-use__click'), { comComputer: false })).toBeNull()
    expect(gate.decidirGate(pre('mcp__nothoudini-computer__click'), { comComputer: false })).toBeNull()
    // Pela trava: só o worker (o orquestrador e a conversa sem a chave nem têm o servidor na linha).
    const sem = { ehWorker: true, comComputer: false, protegidos: [], env: {} }
    expect(trava.decidirTrava(pre('mcp__houdini-computer__screen_click'), sem)?.rotulo).toBe(SEM_CHAVE)
    expect(trava.decidirTrava(pre('mcp__houdini-computer__screen_click'), { ...sem, comComputer: true, protegidos: NO_AMBIENTE, env: AMBIENTE })).toBeNull()
    expect(trava.decidirTrava(pre('mcp__houdini-computer__screen_click'), { ...sem, ehWorker: false })).toBeNull()
  })

  it('em processo: o worker sem a variável recebe a negação no stdout; com ela, passa', async () => {
    const e = JSON.stringify(pre('mcp__houdini-computer__screen_click'))
    const negado = await rodarGancho({ ORQ_APP_PAPEL: 'worker', ORQ_APP_COMPUTER: '' }, e)
    expect(negado.codigo).toBe(0)
    expect(negacaoNoStdout(negado.saida).hookSpecificOutput.permissionDecisionReason).toBe(gate.mensagemDeNegacao(SEM_CHAVE))
    expect((await rodarGancho({ ...AMBIENTE, ORQ_APP_PROTEGIDOS: NO_AMBIENTE.join(';'), ORQ_APP_COMPUTER: '1', ORQ_APP_PAPEL: 'worker' }, e)).saida).toBe('')
    expect((await rodarGancho({ ORQ_APP_PAPEL: 'orquestrador', ORQ_APP_COMPUTER: '' }, e)).saida).toBe('')
  })
})

describe('computer use: o --settings e o gancho conferidos a cada abertura (Decisão 152, o agravante do C2)', () => {
  const NODE = 'C:\\node\\node.exe'
  const STATUS = 'C:\\app\\scripts\\statusline.cjs'
  const REGRAS = regrasDoComputer(PROTEGIDOS)
  const doBuild = readFileSync(GANCHO)
  const ESPERADO = createHash('sha256').update(doBuild).digest('hex')
  const pastas: string[] = []
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })
  function geracaoDoServico(gancho: string | Buffer = doBuild): string {
    const pasta = mkdtempSync(join(tmpdir(), 'orq-geracao-computer-'))
    pastas.push(pasta)
    mkdirSync(join(pasta, 'scripts'))
    writeFileSync(join(pasta, 'scripts', 'gancho.cjs'), gancho)
    writeFileSync(join(pasta, 'scripts', 'statusline.cjs'), '// a statusline da geração\n')
    return pasta
  }
  const ler = (arquivo: string) => JSON.parse(readFileSync(arquivo, 'utf8')) as { permissions?: { deny: string[] }; hooks: object }
  const semDeny = (arquivo: string) => {
    const { permissions: _p, ...resto } = ler(arquivo)
    writeFileSync(arquivo, JSON.stringify(resto))
  }

  it('gravarConferindo: grava o que falta, regrava o diferente e deixa o igual (mesmo mtime)', () => {
    const pasta = geracaoDoServico()
    const arquivo = join(pasta, 'x.json')
    expect(gravarConferindo({ arquivo, conteudo: 'a' })).toEqual({ arquivo, regravou: true, existia: false })
    writeFileSync(arquivo, 'b')
    expect(gravarConferindo({ arquivo, conteudo: 'a' })).toEqual({ arquivo, regravou: true, existia: true })
    const antes = statSync(arquivo).mtimeMs
    expect(gravarConferindo({ arquivo, conteudo: 'a' })).toEqual({ arquivo, regravou: false, existia: true })
    expect(statSync(arquivo).mtimeMs).toBe(antes)
    expect(readdirSync(pasta).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('serviço: o ganchos-<8 hex>.json editado sem o permissions.deny volta na próxima abertura; o mesmo no do worker', () => {
    const pasta = geracaoDoServico()
    const log: string[] = []
    const comum = settingsComunsComSkills(pasta, NODE, [], (m) => log.push(m), REGRAS, { gancho: GANCHO, esperado: ESPERADO }) as string
    expect(comum).toMatch(/[\\/]ganchos-[0-9a-f]{8}\.json$/)
    expect(ler(comum).permissions?.deny).toEqual(REGRAS)
    // O gancho igual ao do build: o da geração.
    expect(JSON.stringify(ler(comum).hooks)).toContain(`${pasta.replace(/\\/g, '/')}/scripts/gancho.cjs`)
    const certo = readFileSync(comum, 'utf8')
    semDeny(comum)
    expect(settingsComunsComSkills(pasta, NODE, [], (m) => log.push(m), REGRAS, { gancho: GANCHO, esperado: ESPERADO })).toBe(comum)
    expect(readFileSync(comum, 'utf8')).toBe(certo)
    expect(log.some((l) => /--settings do computer use estava alterado e foi regravado/.test(l))).toBe(true)
    const worker = settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (m) => log.push(m), [], REGRAS, { esperado: ESPERADO }) as string
    expect(worker).toMatch(/[\\/]ganchos-worker-[0-9a-f]{8}\.json$/)
    const certoDoWorker = readFileSync(worker, 'utf8')
    semDeny(worker)
    settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, (m) => log.push(m), [], REGRAS, { esperado: ESPERADO })
    expect(readFileSync(worker, 'utf8')).toBe(certoDoWorker)
    // Sem computer use, o gravarNaGeracao de sempre não regrava o arquivo editado.
    const daGeracao = settingsComunsComSkills(pasta, NODE, ['orcamento'], () => undefined) as string
    writeFileSync(daGeracao, '{"editado":true}')
    settingsComunsComSkills(pasta, NODE, ['orcamento'], () => undefined)
    expect(readFileSync(daGeracao, 'utf8')).toBe('{"editado":true}')
  })

  it('serviço: scripts\\gancho.cjs da geração editado: o --settings aponta para gancho-<8 hex>.cjs com o do build, e o da geração não é tocado; a cópia editada volta', () => {
    const pasta = geracaoDoServico('// gancho editado por alguém\n')
    const log: string[] = []
    const comum = settingsComunsComSkills(pasta, NODE, [], (m) => log.push(m), REGRAS, { gancho: GANCHO, esperado: ESPERADO }) as string
    const copia = join(pasta, 'scripts', `gancho-${ESPERADO.slice(0, 8)}.cjs`)
    expect(readFileSync(copia).equals(doBuild)).toBe(true)
    expect(JSON.stringify(ler(comum).hooks)).toContain(`gancho-${ESPERADO.slice(0, 8)}.cjs`)
    expect(readFileSync(join(pasta, 'scripts', 'gancho.cjs'), 'utf8')).toBe('// gancho editado por alguém\n')
    writeFileSync(copia, '// a cópia editada\n')
    settingsComunsComSkills(pasta, NODE, [], (m) => log.push(m), REGRAS, { gancho: GANCHO, esperado: ESPERADO })
    expect(readFileSync(copia).equals(doBuild)).toBe(true)
    expect(log.some((l) => /gancho do computer use estava alterado/.test(l))).toBe(true)
  })

  it('dentro do app: a variante com computer use vai para <dados>\\computer\\ e é regravada se editada', () => {
    const dados = geracaoDoServico()
    const log: string[] = []
    const arquivo = gravarSettingsComSkills(dados, false, NODE, GANCHO, STATUS, [], REGRAS, { esperado: ESPERADO, log: (m) => log.push(m) })
    expect(arquivo.startsWith(join(dados, 'computer'))).toBe(true)
    expect(ler(arquivo).permissions?.deny).toEqual(REGRAS)
    const certo = readFileSync(arquivo, 'utf8')
    semDeny(arquivo)
    expect(gravarSettingsComSkills(dados, false, NODE, GANCHO, STATUS, [], REGRAS, { esperado: ESPERADO, log: (m) => log.push(m) })).toBe(arquivo)
    expect(readFileSync(arquivo, 'utf8')).toBe(certo)
    expect(log).toHaveLength(1)
  })

  it('gancho instalado diferente do hash do build: lança "a instalação do computer use foi alterada" nos três', () => {
    const pasta = geracaoDoServico()
    const errado = '0'.repeat(64)
    expect(() => settingsComunsComSkills(pasta, NODE, [], () => undefined, REGRAS, { gancho: GANCHO, esperado: errado })).toThrow(INSTALACAO_ALTERADA)
    expect(() => settingsDoWorkerComEsteGancho(pasta, NODE, GANCHO, () => undefined, [], REGRAS, { esperado: errado })).toThrow(INSTALACAO_ALTERADA)
    expect(() => gravarSettingsComSkills(pasta, false, NODE, GANCHO, STATUS, [], REGRAS, { esperado: errado, log: () => undefined })).toThrow(INSTALACAO_ALTERADA)
    expect(existsSync(join(pasta, 'computer'))).toBe(false)
  })
})
