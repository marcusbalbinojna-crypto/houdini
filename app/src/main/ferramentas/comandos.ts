// A linha de cada ação do painel Ferramentas. Puro: o serviço abre o terminal com isto.
import { join } from 'node:path'
import { DADOS_DAS_FERRAMENTAS, type FerramentaComLogin, type IdDaFerramenta } from '@shared/ferramentas'

export type LinhaDoTerminal = { comando: string; argumentos: string[] }

/** O PowerShell do Windows pelo caminho inteiro: não depende do PATH, que pode ser justamente o que falta. */
export function powershellDoWindows(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

/**
 * O instalador oficial (`DADOS_DAS_FERRAMENTAS`) num PowerShell sem perfil e com a política liberada só neste
 * processo, como manda o README do Codex. A linha aparece antes, para a pessoa ver o que roda.
 *
 * O código de saída é o do PowerShell, não o do instalador: com `-Command`, 1 quando o último comando falhou (o
 * winget saindo com qualquer código diferente de 0 vira 1; conferido no PowerShell 5.1) e 0 no resto. Não há
 * `; exit $LASTEXITCODE` de propósito: no `irm ... | iex` o script roda dentro do PowerShell e não deixa código
 * próprio; o `$LASTEXITCODE` ficaria nulo (sai 0 com o script falhando) ou com o código de algum programa que o
 * script chamou no meio. Então o 0 não garante a instalação (quem confere é a detecção ao fim do terminal), e a tela
 * diz só "terminou com erro" (`situacaoDoTerminal`), sem prometer o código do instalador.
 */
export function comandoDeInstalar(id: IdDaFerramenta, powershell: string): LinhaDoTerminal {
  const linha = DADOS_DAS_FERRAMENTAS[id].instalador
  return { comando: powershell, argumentos: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `Write-Host '> ${linha}' -ForegroundColor DarkGray; ${linha}`] }
}

/**
 * O login fica com o próprio agente: o `claude` pede o login na primeira abertura; o Codex tem o `codex login`. O app
 * só abre o terminal; não lê nem grava credencial. `.cmd` passa pelo cmd.exe no gerente (`comandoDeAbertura`).
 */
export function comandoDeLogin(id: FerramentaComLogin, executavel: string): LinhaDoTerminal {
  return { comando: executavel, argumentos: id === 'codex' ? ['login'] : [] }
}
