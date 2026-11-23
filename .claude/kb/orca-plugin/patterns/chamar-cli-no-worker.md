# Chamar o CLI do Orca de dentro do worker

> **Propósito**: rodar `orca.exe` do worker sem abrir o executável errado, sem faltar `APPDATA` e sem cair em `no_active_sender_terminal`.
> **MCP Validated:** 2026-11-23
> **Fontes**: `orq-probe/src/worker.ts` (leituras testadas em 23/11/2026); DESIGN, Padrão 5 (`approve` e `deny`, não testados); `orchestration approve --help`.

## Quando usar

- Ler runs, decisões, tarefas e caixa de mensagens, que a API de plugin não oferece.
- Permitir ou negar permissão de worker da orquestração (nível 2 da Decisão 10, ainda condicionado a teste).
- Nunca para o que a API de plugin já faz (agentes, terminais, workspaces).

## Implementação (leituras: testado 23/11/2026)

```ts
// plugin/src/orca-cli.ts
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

// 'orca' pelo nome abre o executável errado dentro do worker: use o caminho completo.
const ORCA_EXE = join(dirname(process.execPath), 'resources', 'bin', 'orca.exe')

// O worker recebe ambiente quase vazio; o CLI precisa saber onde fica o AppData.
function cliEnv(): NodeJS.ProcessEnv {
  const home = homedir()
  return {
    ...process.env,
    USERPROFILE: process.env.USERPROFILE ?? home,
    APPDATA: process.env.APPDATA ?? join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
  }
}

export type CliResult = { ok: boolean; code: unknown; ms: number; stdout: string; stderr: string }

export function orcaCli(args: string[]): Promise<CliResult> {
  const started = Date.now()
  return new Promise((resolve) => {
    execFile(
      ORCA_EXE,
      args,
      { env: cliEnv(), windowsHide: true, timeout: 25000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) =>
        resolve({
          ok: !error,
          code: error ? ((error as { code?: unknown }).code ?? null) : 0,
          ms: Date.now() - started,
          stdout: String(stdout),
          stderr: String(stderr)
        })
    )
  })
}

// Leituras de um run nomeado, sem se vincular a ele (é o que funcionou).
const RUN_ID = /^[A-Za-z0-9_:-]{4,80}$/
export function lerDoRun(comando: 'gate-list' | 'task-list', runId: string) {
  if (!RUN_ID.test(runId)) throw new Error('id de run inválido')
  return orcaCli(['orchestration', comando, '--environment', 'local', '--run', runId, '--json'])
}
```

## Permitir e negar (não testado)

```ts
// --prompt recebe o ID DO PEDIDO DE APROVAÇÃO (vem na escalação), não um texto.
export const negar = (dispatchId: string, approvalId: string, motivo: string) =>
  orcaCli(['orchestration', 'deny', '--environment', 'local',
    '--dispatch', dispatchId, '--prompt', approvalId, '--reason', motivo, '--json'])
// approve tem a mesma forma; só funciona com "Let coordinators approve worker permission prompts" ligado.
```

O DESIGN nomeia esse segundo argumento `pedido`, o que confunde; o `--help` chama de `approval_id`. O DESIGN também omite `--environment local`, que o plugin de teste usou.

## Configuração

| Ajuste | Valor | Por quê |
|--------|-------|---------|
| `timeout` | 25000 ms | Valor do plugin de teste; o prazo de `plugin.request` da aba é 30 s |
| `windowsHide` | `true` | Sem janela de console piscando |
| `maxBuffer` | 4 MiB | Valor do plugin de teste |
| `--environment local` | em todo comando | Fixa a máquina local, seja qual for `ORCA_ENVIRONMENT` |
| `--json` | em todo comando | Decida por `error.code`, não pelo texto |

## Exemplo de uso

```ts
orca.panels.handle('orq.decisoes', async ({ runId }: { runId: string }) => {
  const r = await lerDoRun('gate-list', runId)
  return r.ok ? JSON.parse(r.stdout) : { falhou: r.code, erro: r.stderr.slice(0, 300) }
})
```

Se o Orca mudar o caminho do executável, o CLI some: o cartão deve cair para o nível 1 (ver o pedido e ir ao terminal), como prevê o DESIGN.

## Veja também

- [cli-de-orquestracao](../concepts/cli-de-orquestracao.md)
- [worker](../concepts/worker.md)
