// O --settings que liga os ganchos do Claude Code ao canal do app (Decisão 14). Soma aos ganchos que o Marcus já
// tem (testado no passo 0: os do Orca e os do app rodaram juntos). Com o tracker de uso (Decisão 55), leva também a
// statusline do app, que vale só nas sessões abertas pelo app e vence a global (a do Orca) só nelas: nada é gravado
// fora da pasta de dados do app (M12). Os workers do Claude abrem com um segundo arquivo, que soma a leitura de
// segredos negada (U1 de AJUSTES_ORQUESTRACAO, Decisão 2), as ferramentas sem uso negadas e o cache de 5 minutos (P-1
// e P-2 da revisão de tokens); a trava de comandos fica no próprio gancho. Num serviço de geração anterior, o worker
// leva o gancho deste build, gravado ao lado dos scripts daquela geração (D-007). Toda sessão do app leva ainda as
// skills desligadas no projeto dela (P-4, `@shared/skillsDoProjeto`): o conteúdo muda por projeto, e o hash no nome
// separa os arquivos. No PC preparado do modo escritório, a leitura das pastas das outras pessoas negada (`negar`, M15,
// Decisão 142) entra pelo mesmo caminho; sem ela, cada função devolve o mesmo conteúdo de antes. As sessões com
// computer use levam as regras dos caminhos protegidos (`regrasDoComputer`, Decisão 147) num arquivo próprio, que é
// conferido e regravado se diferir a cada abertura, com o gancho deste build conferido contra o hash do build (Decisão 152).
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { INSTALACAO_ALTERADA } from '@shared/computer'
import { GANCHOS_DO_APP } from '@shared/estadoPorGancho'
import { arquivoNaRegra, caminhoNaRegra } from '../escritorio/caminhoNaRegra'
import { emCurso } from '../paradas/marcador'

/** Caminhos com barra normal: o Claude Code roda o comando do gancho num shell que aceita os dois formatos. */
const barra = (caminho: string) => caminho.replace(/\\/g, '/')

export function localizarNode(): string | null {
  try {
    return emCurso('where node', () => execFileSync('where', ['node'], { encoding: 'utf8', windowsHide: true })).split(/\r?\n/).find((l) => /node\.exe$/i.test(l.trim()))?.trim() ?? null
  } catch {
    return null
  }
}

/**
 * `skillsDesligadas`: as skills que a sessão não enxerga (P-4 da revisão de tokens). `"off"` no `skillOverrides` tira a
 * skill da listagem que vai em toda requisição e do menu `/`; vale em arquivo passado com `--settings` e não alcança
 * skill de plugin (documentação do Claude Code, conferida pelo Context7; a chave funciona desde a 2.1.129). Sem node
 * não há gancho nem statusline: sobra só essa chave.
 *
 * `negar`: as regras `Read(...)` das pastas das outras pessoas (M15). Só entram em `permissions.deny` quando há alguma:
 * vazio dá o mesmo objeto de sempre, então o mesmo hash e o mesmo arquivo (AT-ESC-01).
 */
export function montarSettings(node: string | null, gancho: string, statusline?: string | null, skillsDesligadas: readonly string[] = [], negar: readonly string[] = []): Record<string, unknown> {
  const comando = node ? `"${barra(node)}" "${barra(gancho)}"` : null
  return {
    ...(comando
      ? {
          hooks: Object.fromEntries(
            GANCHOS_DO_APP.map(({ evento, comMatcher }) => [evento, [{ ...(comMatcher ? { matcher: '*' } : {}), hooks: [{ type: 'command', command: comando, timeout: 5 }] }]])
          )
        }
      : {}),
    // Sem refreshInterval: roda a cada resposta, no /compact e quando uma janela da cota chega ao reset (F4).
    ...(node && statusline ? { statusLine: { type: 'command', command: `"${barra(node)}" "${barra(statusline)}"`, padding: 0 } } : {}),
    ...(skillsDesligadas.length ? { skillOverrides: Object.fromEntries(skillsDesligadas.map((skill) => [skill, 'off'])) } : {}),
    ...(negar.length ? { permissions: { deny: [...negar] } } : {})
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
 * O --settings dos workers do Claude: os mesmos ganchos, statusline e skills desligadas do comum, mais a leitura de
 * segredos e as ferramentas sem uso negadas, o cache de 5 minutos e os MCP do projeto aprovados. Sem node, só as skills, as permissões e o cache:
 * nada disso depende do gancho (a trava de comandos, que mora no gancho, aí fica de fora). `negar` (M15) vai ao fim
 * do `deny`, depois dos segredos e das ferramentas.
 */
export function montarSettingsDoWorker(node: string | null, gancho: string, statusline?: string | null, skillsDesligadas: readonly string[] = [], negar: readonly string[] = []): Record<string, unknown> {
  return {
    ...montarSettings(node, gancho, statusline, skillsDesligadas),
    promptCacheTtl: CACHE_DO_WORKER,
    // Aprova sozinho os servidores do .mcp.json do projeto: cada worktree nova é um projeto novo para o Claude Code, e o
    // worker parava na tela de escolher os MCP até o Marcus aceitar um por um. Orquestrador e conversa não levam.
    enableAllProjectMcpServers: true,
    permissions: { deny: [...SEGREDOS_DO_WORKER, ...FERRAMENTAS_FORA_DO_WORKER, ...negar] }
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
 * Com `skillsDesligadas` (P-4) o conteúdo é o do projeto da sessão, e o hash dá outro arquivo ao lado.
 */
export function settingsDaGeracao(pasta: string, node: string | null, skillsDesligadas: readonly string[] = [], negar: readonly string[] = []): { arquivo: string; conteudo: string } {
  return naGeracao(pasta, 'ganchos', montarSettings(node, ganchoDaGeracao(pasta), join(pasta, 'scripts', 'statusline.cjs'), skillsDesligadas, negar))
}

/**
 * O --settings de um worker do Claude no serviço: o mesmo da geração, mais o que `montarSettingsDoWorker` soma (U1 de
 * AJUSTES_ORQUESTRACAO, P-1 e P-2), com o nome `ganchos-worker-<8 hex>.json`. Sem node, só as permissões e o cache. `gancho`
 * troca só o script dos ganchos (D-007); a statusline continua a da geração. `skillsDesligadas`: as do projeto (P-4).
 */
export function settingsDoWorkerDaGeracao(
  pasta: string,
  node: string | null,
  gancho = ganchoDaGeracao(pasta),
  skillsDesligadas: readonly string[] = [],
  negar: readonly string[] = []
): { arquivo: string; conteudo: string } {
  return naGeracao(pasta, 'ganchos-worker', montarSettingsDoWorker(node, gancho, join(pasta, 'scripts', 'statusline.cjs'), skillsDesligadas, negar))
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

/**
 * Grava conferindo (Decisão 152): lê o arquivo que existe e compara byte a byte; faltando ou diferente, regrava por
 * `tmp` + `rename`. Para os arquivos que são a própria trava do computer use (o `--mcp-config`, o `--settings` com as
 * regras e o gancho), que uma sessão sem computer use alcança com um `Write`. `existia`: havia um arquivo diferente
 * (quem chama escreve no log). Lança se não gravar.
 */
export function gravarConferindo({ arquivo, conteudo }: { arquivo: string; conteudo: string | Buffer }): { arquivo: string; regravou: boolean; existia: boolean } {
  const esperado = typeof conteudo === 'string' ? Buffer.from(conteudo, 'utf8') : conteudo
  let existia = false
  try {
    existia = existsSync(arquivo)
    if (existia && readFileSync(arquivo).equals(esperado)) return { arquivo, regravou: false, existia }
  } catch {
    // ilegível: regrava
  }
  mkdirSync(dirname(arquivo), { recursive: true })
  const temporario = `${arquivo}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
  writeFileSync(temporario, esperado)
  try {
    renameSync(temporario, arquivo)
  } catch (erro) {
    rmSync(temporario, { force: true })
    throw erro
  }
  return { arquivo, regravou: true, existia }
}

/** Um caminho protegido do computer use (tabela "Caminhos protegidos" do DESIGN), como o `travas.mjs` monta. */
export type CaminhoProtegido = { caminho: string; tipo: 'pasta' | 'arquivo' }

/**
 * A barreira 1 da Decisão 147: uma regra `Edit(...)` por caminho protegido, que vale para o Write, o Edit e o
 * NotebookEdit. Pasta: `caminhoNaRegra(pasta) + '**'`; arquivo: `arquivoNaRegra(arquivo)`, sem `/` no fim.
 */
export function regrasDoComputer(caminhos: readonly CaminhoProtegido[]): string[] {
  return caminhos.map((c) => `Edit(${c.tipo === 'pasta' ? `${caminhoNaRegra(c.caminho)}**` : arquivoNaRegra(c.caminho)})`)
}

/** O gancho deste build e o SHA-256 que o build espera dele (`__GANCHO_HASH__`, ou o recalculado no dev). */
export type GanchoConferido = { gancho: string; esperado: string }

/** O conteúdo do gancho instalado, se o hash bate com o do build; senão lança "a instalação ... foi alterada". */
function conteudoDoGanchoConferido(c: GanchoConferido): Buffer {
  const conteudo = readFileSync(c.gancho)
  if (createHash('sha256').update(conteudo).digest('hex') !== c.esperado) throw new Error(INSTALACAO_ALTERADA)
  return conteudo
}

/** Grava conferindo e escreve no log quando um arquivo diferente foi trocado. */
function conferido(alvo: { arquivo: string; conteudo: string | Buffer }, log: (mensagem: string) => void, oQue: string): string {
  const r = gravarConferindo(alvo)
  if (r.existia && r.regravou) log(`computer use: ${oQue} estava alterado e foi regravado (${r.arquivo})`)
  return r.arquivo
}

/**
 * O gancho deste build na geração, conferido (Decisão 152): o `gancho.cjs` da geração se for igual; senão
 * `scripts/gancho-<8 hex>.cjs`, regravado se diferir. O `gancho.cjs` da geração nunca é regravado: pode ser
 * legitimamente o de outro build.
 */
function ganchoConferidoNaGeracao(pasta: string, c: GanchoConferido, log: (mensagem: string) => void): string {
  const conteudo = conteudoDoGanchoConferido(c)
  const daGeracao = ganchoDaGeracao(pasta)
  if (existsSync(daGeracao) && readFileSync(daGeracao).equals(conteudo)) return daGeracao
  return conferido({ arquivo: join(pasta, 'scripts', `gancho-${hash8(conteudo)}.cjs`), conteudo }, log, 'o gancho do computer use')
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
 * O --settings de uma sessão dentro do app com as skills desligadas no projeto dela (P-4): na pasta de dados, ao lado
 * do `ganchos.json`, com o nome `ganchos-<8 hex>.json` (worker: `ganchos-worker-<8 hex>.json`). O hash do conteúdo
 * separa os projetos; os que desligam as mesmas skills dividem o arquivo. Nunca regrava: a sessão viva segue com o
 * que leu ao abrir, e a edição na tela Projetos dá outro arquivo às sessões seguintes. Lança se não gravar: quem chama
 * abre a sessão com o settings de sempre.
 */
export function gravarSettingsComSkills(
  pasta: string,
  worker: boolean,
  node: string | null,
  gancho: string,
  statusline: string | null,
  skillsDesligadas: readonly string[],
  negar: readonly string[] = [],
  computer: { esperado: string; log: (mensagem: string) => void } | null = null
): string {
  const settings = worker ? montarSettingsDoWorker(node, gancho, statusline, skillsDesligadas, negar) : montarSettings(node, gancho, statusline, skillsDesligadas, negar)
  // Com computer use (Decisão 152): em `<userData>\computer\` (pasta protegida), com o gancho conferido contra o build
  // e o arquivo conferido e regravado se diferir a cada abertura.
  if (computer) {
    if (!node) throw new Error('sem node para o gancho')
    conteudoDoGanchoConferido({ gancho, esperado: computer.esperado })
    return conferido(naGeracao(join(pasta, 'computer'), worker ? 'ganchos-worker' : 'ganchos', settings), computer.log, 'o --settings do computer use')
  }
  mkdirSync(pasta, { recursive: true })
  return gravarNaGeracao(naGeracao(pasta, worker ? 'ganchos-worker' : 'ganchos', settings))
}

/** O fim da linha do log quando o arquivo que não gravou levava também as regras do modo escritório (M15). */
const semAsRegras = (negar: readonly string[]): string => (negar.length ? ' e sem negar a leitura das pastas das outras pessoas' : '')

/**
 * O --settings comum (orquestrador e conversa) de uma sessão que abre ou é retomada agora num serviço adotado, com as
 * skills desligadas no projeto dela (P-4): gravado na hora na pasta da geração do serviço, apontando para os scripts
 * dela. Só acrescenta um arquivo, como o D-007, e por isso vale também num serviço de geração anterior.
 *
 * Nunca impede a abertura: um erro ao gravar vai ao `log` e a sessão abre com o comum da geração, sem a chave. Sem
 * skill a desligar, é o comum da geração (nulo sem node, como antes).
 */
export function settingsComunsComSkills(
  pasta: string,
  node: string | null,
  skillsDesligadas: readonly string[],
  log: (mensagem: string) => void,
  negar: readonly string[] = [],
  computer: GanchoConferido | null = null
): string | null {
  // Com computer use (Decisão 152): o gancho deste build conferido e o arquivo conferido e regravado se diferir. Lança
  // com o motivo: quem chama abre a sessão sem o computer use.
  if (computer) {
    if (!node) throw new Error('sem node para o gancho')
    const gancho = ganchoConferidoNaGeracao(pasta, computer, log)
    return conferido(naGeracao(pasta, 'ganchos', montarSettings(node, gancho, join(pasta, 'scripts', 'statusline.cjs'), skillsDesligadas, negar)), log, 'o --settings do computer use')
  }
  if (skillsDesligadas.length || negar.length) {
    try {
      return gravarNaGeracao(settingsDaGeracao(pasta, node, skillsDesligadas, negar))
    } catch (erro) {
      log(`serviço de terminais: não gravei o --settings com as skills do projeto (${(erro as Error).message}); a sessão abre sem as skills desligadas${semAsRegras(negar)}`)
    }
  }
  return node ? settingsDaGeracao(pasta, node).arquivo : null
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
 * o `settingsDaGeracao`, que não muda. Sem node, não há gancho: só as permissões. `skillsDesligadas` são as do projeto
 * do worker (P-4) e entram no mesmo arquivo, gravado na hora nos dois casos (gancho deste build ou o da geração).
 *
 * Nunca impede a abertura (D-003: erro deixa passar). Um erro ao ler ou gravar o gancho vai ao `log`, e o worker fica
 * com o do worker da geração, gravado na adoção; um erro ao gravar o das skills também vai ao `log`, e o worker abre
 * com esse mesmo, sem as skills desligadas. Se o do worker da geração também não existe (a adoção não conseguiu
 * gravá-lo), devolve nulo, com outra linha no `log`: o worker abre com o settings comum da geração, sem a leitura de
 * segredos negada (DESIGN de AJUSTES_ORQUESTRACAO, "Tratamento de erro"), e não com um --settings que aponta para o nada.
 */
export function settingsDoWorkerComEsteGancho(
  pasta: string,
  node: string | null,
  gancho: string,
  log: (mensagem: string) => void,
  skillsDesligadas: readonly string[] = [],
  negar: readonly string[] = [],
  computer: { esperado: string } | null = null
): string | null {
  // Com computer use (Decisão 152), como no `settingsComunsComSkills`: conferido, e lança com o motivo.
  if (computer) {
    if (!node) throw new Error('sem node para o gancho')
    const desteBuild = ganchoConferidoNaGeracao(pasta, { gancho, esperado: computer.esperado }, log)
    return conferido(settingsDoWorkerDaGeracao(pasta, node, desteBuild, skillsDesligadas, negar), log, 'o --settings do computer use')
  }
  if (node) {
    try {
      const desteBuild = ganchoDestaVersaoNaGeracao(pasta, gancho)
      if (desteBuild !== ganchoDaGeracao(pasta)) return gravarNaGeracao(settingsDoWorkerDaGeracao(pasta, node, desteBuild, skillsDesligadas, negar))
    } catch (erro) {
      log(`serviço de terminais: não gravei o gancho desta versão na geração do serviço (${(erro as Error).message}); o worker abre com o gancho da geração, sem a trava de comandos desta versão`)
    }
  }
  if (skillsDesligadas.length || negar.length) {
    try {
      return gravarNaGeracao(settingsDoWorkerDaGeracao(pasta, node, undefined, skillsDesligadas, negar))
    } catch (erro) {
      log(`serviço de terminais: não gravei o --settings do worker com as skills do projeto (${(erro as Error).message}); o worker abre sem as skills desligadas${semAsRegras(negar)}`)
    }
  }
  const daGeracao = settingsDoWorkerDaGeracao(pasta, node).arquivo
  if (existsSync(daGeracao)) return daGeracao
  log(`serviço de terminais: o --settings dos workers não existe na geração do serviço (${daGeracao}); o worker abre com o settings comum, sem a leitura de segredos negada`)
  return null
}
