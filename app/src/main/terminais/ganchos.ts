// O --settings que liga os ganchos do Claude Code ao canal do app (Decisão 14). Soma aos ganchos que o Marcus já
// tem (testado no passo 0: os do Orca e os do app rodaram juntos). Com o tracker de uso (Decisão 55), leva também a
// statusline do app, que vale só nas sessões abertas pelo app e vence a global (a do Orca) só nelas: nada é gravado
// fora da pasta de dados do app (M12). Os workers do Claude abrem com um segundo arquivo, que soma a leitura de
// segredos negada (U1 de AJUSTES_ORQUESTRACAO, Decisão 2), as ferramentas sem uso negadas e o cache de 5 minutos (P-1
// e P-2 da revisão de tokens); a trava de comandos fica no próprio gancho. Num serviço de geração anterior, o worker
// leva o gancho deste build, gravado ao lado dos scripts daquela geração (D-007).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { GANCHOS_DO_APP } from '@shared/estadoPorGancho'

/** Caminhos com barra normal: o Claude Code roda o comando do gancho num shell que aceita os dois formatos. */
const barra = (caminho: string) => caminho.replace(/\\/g, '/')

export function localizarNode(): string | null {
  try {
    return execFileSync('where', ['node'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).find((l) => /node\.exe$/i.test(l.trim()))?.trim() ?? null
  } catch {
    return null
  }
}

export function montarSettings(node: string, gancho: string, statusline?: string | null): Record<string, unknown> {
  const comando = `"${barra(node)}" "${barra(gancho)}"`
  return {
    hooks: Object.fromEntries(
      GANCHOS_DO_APP.map(({ evento, comMatcher }) => [evento, [{ ...(comMatcher ? { matcher: '*' } : {}), hooks: [{ type: 'command', command: comando, timeout: 5 }] }]])
    ),
    // Sem refreshInterval: roda a cada resposta, no /compact e quando uma janela da cota chega ao reset (F4).
    ...(statusline ? { statusLine: { type: 'command', command: `"${barra(node)}" "${barra(statusline)}"`, padding: 0 } } : {})
  }
}

/**
 * Leitura negada só nos workers do Claude abertos pelo app (U1 de AJUSTES_ORQUESTRACAO: P6, premissa 5 e D-004). Só
 * `//` (raiz de qualquer disco; no Windows o caminho vira POSIX antes de casar) e `~/`, que não dependem da pasta do
 * arquivo: `/` simples ancoraria em `<userData>`. `//**` pega o `.env` do projeto quando o worker roda numa worktree em
 * `<projeto>/.claude/worktrees/`. A regra pega a ferramenta Read e os comandos que o Claude Code reconhece como leitura
 * (`cat`, `head`, `tail`, `sed`, `tee`, redirecionamento); não pega interpretador, `grep -r` nem PowerShell.
 */
export const SEGREDOS_DO_WORKER = [
  'Read(//**/.env)',
  'Read(//**/.env.*)',
  'Read(~/.ssh/**)',
  'Read(~/.codex/auth.json)',
  'Read(~/.claude/.credentials.json)',
  'Read(~/.claude/settings.json)',
  'Read(~/.claude/settings.backup.json)',
  'Read(//**/.claude/settings.local.json)'
] as const

/**
 * Ferramentas embutidas do Claude Code que nenhum worker usa, negadas pelo nome puro (P-1 da revisão de tokens): regra
 * sem parênteses tira a ferramenta do contexto, e não só bloqueia a chamada. As definições delas iam em toda
 * requisição do worker (perto de 20 mil tokens, a `Artifact` sozinha mais da metade). Worker a quem um brief peça um
 * artifact, um workflow ou um `/loop` não consegue; nenhuma estratégia pede. `ReportFindings` é a do `/code-review`
 * embutido: num worker, o resultado dele sai em texto.
 */
export const FERRAMENTAS_FORA_DO_WORKER = ['Artifact', 'Workflow', 'SendFeedback', 'ScheduleWakeup', 'ReportFindings', 'ListAgents'] as const

/**
 * Validade do cache da conversa principal do worker (P-2 da revisão de tokens): gravar com 5 minutos custa 1,25x a
 * entrada, com 1 hora, 2x, e quase nenhum worker fica mais de 5 minutos parado. Orquestrador e conversa seguem com o
 * padrão (1 hora): eles param por mais tempo entre os avisos.
 */
export const CACHE_DO_WORKER = '5m'

/**
 * O --settings dos workers do Claude: os mesmos ganchos e statusline do comum, mais a leitura de segredos e as
 * ferramentas sem uso negadas e o cache de 5 minutos. Sem node, só as permissões e o cache: nada disso depende do
 * gancho (a trava de comandos, que mora no gancho, aí fica de fora).
 */
export function montarSettingsDoWorker(node: string | null, gancho: string, statusline?: string | null): Record<string, unknown> {
  return {
    ...(node ? montarSettings(node, gancho, statusline) : {}),
    promptCacheTtl: CACHE_DO_WORKER,
    permissions: { deny: [...SEGREDOS_DO_WORKER, ...FERRAMENTAS_FORA_DO_WORKER] }
  }
}

function gravarJson(arquivo: string, conteudo: Record<string, unknown>): string {
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(arquivo, `${JSON.stringify(conteudo, null, 2)}\n`, 'utf8')
  return arquivo
}

/** Grava o arquivo do --settings e devolve o caminho. Só no modo "app": regravado a cada abertura. */
export function gravarSettings(arquivo: string, node: string, gancho: string, statusline?: string | null): string {
  return gravarJson(arquivo, montarSettings(node, gancho, statusline))
}

/** Grava o arquivo do --settings dos workers e devolve o caminho. Só no modo "app": regravado a cada abertura. */
export function gravarSettingsDoWorker(arquivo: string, node: string | null, gancho: string, statusline?: string | null): string {
  return gravarJson(arquivo, montarSettingsDoWorker(node, gancho, statusline))
}

/** Os 8 primeiros hex do SHA-256: o nome dos arquivos acrescentados à pasta da geração. */
const hash8 = (conteudo: string | Buffer): string => createHash('sha256').update(conteudo).digest('hex').slice(0, 8)

/** `<prefixo>-<8 hex do SHA-256 do conteúdo>.json` na pasta da geração. Função pura. */
function naGeracao(pasta: string, prefixo: string, settings: Record<string, unknown>): { arquivo: string; conteudo: string } {
  const conteudo = `${JSON.stringify(settings, null, 2)}\n`
  return { arquivo: join(pasta, `${prefixo}-${hash8(conteudo)}.json`), conteudo }
}

/** O gancho que a geração trouxe na montagem (Decisão 88). */
const ganchoDaGeracao = (pasta: string): string => join(pasta, 'scripts', 'gancho.cjs')

/**
 * O --settings de um terminal do serviço (Decisão 97): na pasta da geração do serviço vivo, apontando para os scripts
 * dela, com o nome `ganchos-<8 hex do SHA-256 do conteúdo>.json`. Função pura: o caminho sai antes de o arquivo existir.
 */
export function settingsDaGeracao(pasta: string, node: string): { arquivo: string; conteudo: string } {
  return naGeracao(pasta, 'ganchos', montarSettings(node, ganchoDaGeracao(pasta), join(pasta, 'scripts', 'statusline.cjs')))
}

/**
 * O --settings de um worker do Claude no serviço: o mesmo da geração, mais o que `montarSettingsDoWorker` soma (U1 de
 * AJUSTES_ORQUESTRACAO, P-1 e P-2), com o nome `ganchos-worker-<8 hex>.json`. Sem node, só as permissões e o cache. `gancho`
 * troca só o script dos ganchos (D-007); a statusline continua a da geração.
 */
export function settingsDoWorkerDaGeracao(pasta: string, node: string | null, gancho = ganchoDaGeracao(pasta)): { arquivo: string; conteudo: string } {
  return naGeracao(pasta, 'ganchos-worker', montarSettingsDoWorker(node, gancho, join(pasta, 'scripts', 'statusline.cjs')))
}

/**
 * Grava o arquivo da geração se ele ainda não existe e devolve o caminho. Nunca regrava: o Claude Code lê o arquivo
 * só ao abrir a sessão (P6) e um agente vivo nunca vê o dele mudar. Um caminho de Node novo dá outro arquivo.
 */
function gravarNaGeracao({ arquivo, conteudo }: { arquivo: string; conteudo: string | Buffer }): string {
  if (existsSync(arquivo)) return arquivo
  const temporario = `${arquivo}.${process.pid}.tmp`
  writeFileSync(temporario, conteudo)
  try {
    renameSync(temporario, arquivo)
  } catch (erro) {
    rmSync(temporario, { force: true })
    if (!existsSync(arquivo)) throw erro
  }
  return arquivo
}

/** Grava o --settings da geração se ele ainda não existe e devolve o caminho. */
export function gravarSettingsDaGeracao(pasta: string, node: string): string {
  return gravarNaGeracao(settingsDaGeracao(pasta, node))
}

/** Grava o --settings dos workers na geração se ele ainda não existe e devolve o caminho. */
export function gravarSettingsDoWorkerDaGeracao(pasta: string, node: string | null): string {
  return gravarNaGeracao(settingsDoWorkerDaGeracao(pasta, node))
}

/**
 * O gancho deste build ao alcance de um serviço de geração anterior (D-007). Gancho igual ao da geração (a mesma
 * geração, ou uma que mudou só o serviço): devolve o dela, sem gravar nada. Diferente: grava uma cópia ao lado,
 * `scripts/gancho-<8 hex do SHA-256 do conteúdo>.cjs`, se ela ainda não existe, e devolve o caminho dela. Só
 * acrescenta: o `gancho.cjs` da geração e os --settings dela nunca são regravados (Decisão 97).
 */
export function ganchoDestaVersaoNaGeracao(pasta: string, gancho: string): string {
  const conteudo = readFileSync(gancho)
  const daGeracao = ganchoDaGeracao(pasta)
  if (existsSync(daGeracao) && readFileSync(daGeracao).equals(conteudo)) return daGeracao
  return gravarNaGeracao({ arquivo: join(pasta, 'scripts', `gancho-${hash8(conteudo)}.cjs`), conteudo })
}

/**
 * O --settings de um worker do Claude que abre ou é retomado agora num serviço já adotado (D-007): o do worker na
 * geração, com os ganchos apontando para o gancho deste build (`ganchoDestaVersaoNaGeracao`). Assim a trava de
 * comandos vale também num serviço de uma versão anterior, e só para o worker: o orquestrador e a conversa seguem com
 * o `settingsDaGeracao`, que não muda. Sem node, não há gancho: só as permissões.
 *
 * Nunca impede a abertura (D-003: erro deixa passar). Um erro ao ler ou gravar o gancho vai ao `log`, e o worker fica
 * com o do worker da geração, gravado na adoção. Se esse também não existe (a adoção não conseguiu gravá-lo), devolve
 * nulo, com outra linha no `log`: o worker abre com o settings comum da geração, sem a leitura de segredos negada
 * (DESIGN de AJUSTES_ORQUESTRACAO, "Tratamento de erro"), e não com um --settings que aponta para o nada.
 */
export function settingsDoWorkerComEsteGancho(pasta: string, node: string | null, gancho: string, log: (mensagem: string) => void): string | null {
  if (node) {
    try {
      const desteBuild = ganchoDestaVersaoNaGeracao(pasta, gancho)
      if (desteBuild !== ganchoDaGeracao(pasta)) return gravarNaGeracao(settingsDoWorkerDaGeracao(pasta, node, desteBuild))
    } catch (erro) {
      log(`serviço de terminais: não gravei o gancho desta versão na geração do serviço (${(erro as Error).message}); o worker abre com o gancho da geração, sem a trava de comandos desta versão`)
    }
  }
  const daGeracao = settingsDoWorkerDaGeracao(pasta, node).arquivo
  if (existsSync(daGeracao)) return daGeracao
  log(`serviço de terminais: o --settings dos workers não existe na geração do serviço (${daGeracao}); o worker abre com o settings comum, sem a leitura de segredos negada`)
  return null
}
