// O que o app põe em volta do OpenCode (`@opencode/cli` 2.4.3, V2) para abrir um worker com segurança (task
// adicionar-o-opencode-como-agente-de-worker, regras do A1). A TUI da V2 não tem `--model`: modelo, provedor e
// permissões vão na config injetada por `OPENCODE_CONFIG_CONTENT`, que vence o `opencode.json` do projeto. Nunca
// `--auto`: tudo que não tem regra pergunta na tela, e quem responde é o Marcus.
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { menuAberto } from '@shared/menu'

/**
 * Ambiente de todo processo do OpenCode aberto pelo app (worker e `opencode models`): sem os modelos gratuitos, sem a
 * config do projeto (MCP, plugin ou comando vindos do repositório), sem atualização sozinha e sem herdar as skills do
 * Claude Code (`~/.claude/skills`), que trazem instruções feitas para ele.
 */
export const AMBIENTE_FIXO_DO_OPENCODE: Readonly<Record<string, string>> = {
  OPENCODE_DISABLE_PROJECT_CONFIG: '1',
  OPENCODE_DISABLE_FREE_MODELS: '1',
  OPENCODE_DISABLE_AUTOUPDATE: '1',
  OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1'
}

type Regra = { action: string; resource: string; effect: 'allow' | 'ask' | 'deny' }

/** Arquivos de segredo que o worker não lê nem edita (a regra de `read` não cobre `grep`/`glob`: ver `segredoNaPasta`). */
const SEGREDOS = ['*.env', '*.env.*', '.env', '.env.*', '*.pem', '*.key', '*.pfx', '*.p12', '*/.ssh/*', '~/.local/share/opencode/*', '~/.codex/auth.json']

/**
 * Permissões do worker, em ordem: a última regra que casa vence. O curinga `ask` vem primeiro, para nada novo passar
 * sem a tela; depois o que o trabalho precisa (ler, procurar, editar dentro da pasta); por último o que nunca vale:
 * segredos, `execute` (Code Mode roda código sem caixa), rede (`webfetch`, `websearch`, `browser`), pasta de fora,
 * subagente (não herda estas regras) e skill. O shell fica no `ask`, com o que sai da máquina ou apaga história negado.
 */
export const PERMISSOES_DO_OPENCODE: readonly Regra[] = [
  { action: '*', resource: '*', effect: 'ask' },
  ...['read', 'glob', 'grep', 'edit', 'question'].map((action): Regra => ({ action, resource: '*', effect: 'allow' })),
  ...SEGREDOS.flatMap((resource): Regra[] => [
    { action: 'read', resource, effect: 'deny' },
    { action: 'edit', resource, effect: 'deny' }
  ]),
  { action: 'read', resource: '*.env.example', effect: 'allow' },
  { action: 'read', resource: '*.env.sample', effect: 'allow' },
  ...['git push*', 'git reset --hard*', 'git clean*', 'curl*', 'wget*', 'Invoke-WebRequest*', 'Invoke-RestMethod*', 'iwr*', 'irm*', 'ssh*', 'scp*'].map(
    (resource): Regra => ({ action: 'shell', resource, effect: 'deny' })
  ),
  ...['execute', 'webfetch', 'websearch', 'browser', 'external_directory', 'subagent', 'skill'].map((action): Regra => ({ action, resource: '*', effect: 'deny' }))
]

/** Agentes internos do OpenCode que chamam modelo sozinhos (título, resumo, compactação): todos com o modelo pedido. */
const AGENTES_INTERNOS = ['build', 'plan', 'title', 'summary', 'compaction'] as const

/**
 * A config do worker: o modelo pedido, também nos agentes internos (o título não vai a um modelo "mais barato" de
 * outro provedor), só o provedor dele habilitado (vira a política `provider.use` da V2, que um repositório não
 * reabre), atualização desligada e as permissões acima.
 */
export function configDoOpencode(modelo: string): Record<string, unknown> {
  const provedor = modelo.slice(0, modelo.indexOf('/'))
  return {
    model: modelo,
    agents: Object.fromEntries(AGENTES_INTERNOS.map((a) => [a, { model: modelo }])),
    enabled_providers: [provedor],
    update: 'disable',
    permissions: PERMISSOES_DO_OPENCODE
  }
}

/** Variáveis do terminal do worker: as fixas e a config. O modelo já foi conferido contra o catálogo (`provedor/modelo`). */
export const ambienteDoOpencode = (modelo: string): Record<string, string> => ({
  ...AMBIENTE_FIXO_DO_OPENCODE,
  OPENCODE_CONFIG_CONTENT: JSON.stringify(configDoOpencode(modelo))
})

/** Id de sessão que a V2 aceita em `--session` (cria se não existe): `ses_` e 26 letras ou dígitos. */
export const ID_DE_SESSAO_DO_OPENCODE = /^ses_[0-9A-Za-z]{26}$/

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/** Id novo, escolhido pelo app na abertura: o tempo em hexa (ordena como os do OpenCode) e 14 sorteados. */
export function novoIdDeSessaoDoOpencode(agora: number = Date.now()): string {
  const tempo = Math.max(0, Math.floor(agora)).toString(16).padStart(12, '0').slice(-12)
  const sorteio = [...randomBytes(14)].map((b) => BASE62[b % 62]).join('')
  return `ses_${tempo}${sorteio}`
}

/** Nome de arquivo de segredo: `.env`, `*.env`, `.env.*` (menos os de exemplo), chaves e certificados. */
export function ehArquivoDeSegredo(nome: string): boolean {
  const n = nome.toLowerCase()
  if (n === '.env.example' || n === '.env.sample') return false
  return n === '.env' || n.endsWith('.env') || n.startsWith('.env.') || /\.(pem|key|pfx|p12)$/.test(n)
}

const PASTAS_IGNORADAS = new Set(['node_modules', '.git'])

/**
 * O primeiro arquivo de segredo na pasta do worker, fora de `node_modules` (e do `.git`), como caminho relativo; nulo
 * se não há. O grep e o glob do OpenCode não respeitam o `read: deny`: com um desses na pasta, o worker não abre.
 * Não segue junções nem links (uma junção de `node_modules` aponta para fora).
 */
export function segredoNaPasta(pasta: string): string | null {
  const pilha = [pasta]
  while (pilha.length) {
    const atual = pilha.pop() as string
    let itens
    try {
      itens = readdirSync(atual, { withFileTypes: true })
    } catch {
      continue
    }
    for (const item of itens) {
      if (item.isDirectory()) {
        if (!PASTAS_IGNORADAS.has(item.name.toLowerCase())) pilha.push(join(atual, item.name))
      } else if (!item.isSymbolicLink() && ehArquivoDeSegredo(item.name)) {
        return relative(pasta, join(atual, item.name)).replace(/\\/g, '/')
      }
    }
  }
  return null
}

/**
 * Linha do OpenCode: `--standalone` (servidor privado, não o serviço de fundo) e `--session` com o id escolhido pelo
 * app, que cria a sessão na abertura e a retoma depois. Sem `--auto`. Sem `--prompt`: a TUI abre com o modelo padrão
 * do servidor e só ~1 s depois passa ao da config, e o `--prompt` sai nessa janela, com o modelo errado (visto no
 * 2.4.3: "Model unavailable: opencode/gemini-4-neon", barrado pela política do provedor). O pedido inicial é digitado
 * pelo app quando a tela já mostra o modelo (`telaProntaParaOPedido`).
 */
export const argumentosDoOpencode = (sessao: string): string[] => ['--standalone', '--session', sessao]

/** O campo vazio da TUI: "Ask anything… "Fix a TODO in the codebase"". */
const CAMPO_VAZIO = /Ask anything/
/** O rodapé do campo: "Build · GLM-5.3-Flash OpenCode Go" (agente · modelo provedor). */
const RODAPE_DO_CAMPO = /·\s*(.+)$/

const soLetrasEDigitos = (texto: string): string => texto.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * A TUI do OpenCode pode receber o pedido inicial: o campo vazio está na tela, sem caixa de permissão, e o rodapé dele
 * já mostra o modelo pedido (o nome sem o provedor, comparado só por letras e dígitos: `glm-5.3-flash` casa com
 * "GLM-5.3-Flash OpenCode Go"). `semConferirModelo`: passou o tempo de espera; vale só o campo (um modelo errado é
 * barrado pela política do provedor, não vaza).
 */
export function telaProntaParaOPedido(linhas: string[], modelo: string, semConferirModelo = false): boolean {
  if (!linhas.some((l) => CAMPO_VAZIO.test(l)) || menuAberto(linhas)) return false
  if (semConferirModelo) return true
  const nome = soLetrasEDigitos(modelo.slice(modelo.indexOf('/') + 1))
  return linhas.some((l) => {
    const rodape = RODAPE_DO_CAMPO.exec(l)
    return rodape !== null && !/unavailable/i.test(rodape[1]) && soLetrasEDigitos(rodape[1]).startsWith(nome)
  })
}
