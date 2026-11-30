// O que o app põe em volta do OpenCode (`@opencode/cli` 2.4.3, V2) para abrir um worker com segurança (task
// adicionar-o-opencode-como-agente-de-worker, regras do A1). A TUI da V2 não tem `--model`: modelo, provedor e
// permissões vão na config injetada por `OPENCODE_CONFIG_CONTENT`, que vence o `opencode.json` do projeto. Nunca
// `--auto`: tudo que não tem regra pergunta na tela, e quem responde é o Marcus.
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { menuAberto } from '@shared/menu'
import type { ComandoCurto } from '../comandoCurto'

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

/** O que nunca sai da máquina nem apaga história, no shell de worker e de orquestrador. */
const SHELL_NEGADO = ['git push*', 'git reset --hard*', 'git clean*', 'curl*', 'wget*', 'Invoke-WebRequest*', 'Invoke-RestMethod*', 'iwr*', 'irm*', 'ssh*', 'scp*']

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
  ...SHELL_NEGADO.map((resource): Regra => ({ action: 'shell', resource, effect: 'deny' })),
  ...['execute', 'webfetch', 'websearch', 'browser', 'external_directory', 'subagent', 'skill'].map((action): Regra => ({ action, resource: '*', effect: 'deny' }))
]

/** Onde moram a skill `orq` (e o `scripts/orq.mjs` dela) e o registro do projeto, para as regras do orquestrador. */
export type PastasDoOrquestrador = { skill: string; projeto: string }

/** Caminho com barras normais e sem barra no fim: o OpenCode compara `\` e `/` como iguais, sem diferenciar maiúsculas. */
const barras = (caminho: string): string => caminho.replace(/\\/g, '/').replace(/\/+$/, '')

/**
 * Permissões do orquestrador no OpenCode (ensaio fechado), na mesma ordem do worker: a última regra que casa vence.
 * O curinga `ask` primeiro; ler, procurar, editar e perguntar liberados; segredos negados (o grep não respeita: o
 * Marcus aceitou o risco no orquestrador, que abre em projeto com `.env`). No shell, sem perguntar, só o `orq.mjs` da
 * skill (pelo caminho com `~`, `$HOME` ou absoluto, com ou sem aspas), o `git` e os checks (`npm run check`, `npm --prefix app
 * run check`, `npx vitest`); o resto do shell pergunta, e o que sai da máquina ou apaga história é negado, também com
 * `git -C`. Pasta de fora negada, menos a do projeto (o registro `.claude/orq` e as worktrees) e a da skill. Negados:
 * `execute`, rede, subagente (não herda estas regras) e toda skill que não é a `orq`, que some da lista do modelo.
 * O padrão é casamento de texto (`*` casa qualquer coisa): `node <orq.mjs> -e ...` também passa, como no relatório.
 */
export function permissoesDoOrquestradorNoOpencode(pastas: PastasDoOrquestrador): Regra[] {
  const skill = barras(pastas.skill)
  const projeto = barras(pastas.projeto)
  const orqMjs = [`${skill}/scripts/orq.mjs`, '~/.claude/skills/orq/scripts/orq.mjs', '$HOME/.claude/skills/orq/scripts/orq.mjs']
  const permitidos = [...orqMjs.flatMap((c) => [`node ${c} *`, `node "${c}" *`]), 'git *', 'npm run check*', 'npm --prefix app run check*', 'npx vitest*']
  const negados = [...SHELL_NEGADO, ...['push*', 'reset --hard*', 'clean*'].map((sub) => `git -C * ${sub}`)]
  return [
    { action: '*', resource: '*', effect: 'ask' },
    ...['read', 'glob', 'grep', 'edit', 'question'].map((action): Regra => ({ action, resource: '*', effect: 'allow' })),
    ...SEGREDOS.flatMap((resource): Regra[] => [
      { action: 'read', resource, effect: 'deny' },
      { action: 'edit', resource, effect: 'deny' }
    ]),
    { action: 'read', resource: '*.env.example', effect: 'allow' },
    { action: 'read', resource: '*.env.sample', effect: 'allow' },
    ...permitidos.map((resource): Regra => ({ action: 'shell', resource, effect: 'allow' })),
    ...negados.map((resource): Regra => ({ action: 'shell', resource, effect: 'deny' })),
    ...['execute', 'webfetch', 'websearch', 'browser', 'external_directory', 'subagent', 'skill'].map((action): Regra => ({ action, resource: '*', effect: 'deny' })),
    ...[projeto, skill].flatMap((pasta): Regra[] => [
      { action: 'external_directory', resource: pasta, effect: 'allow' },
      { action: 'external_directory', resource: `${pasta}/*`, effect: 'allow' }
    ]),
    { action: 'skill', resource: 'orq', effect: 'allow' }
  ]
}

/** Agentes internos do OpenCode que chamam modelo sozinhos (título, resumo, compactação): todos com o modelo pedido. */
const AGENTES_INTERNOS = ['build', 'plan', 'title', 'summary', 'compaction'] as const

/**
 * A config do worker: o modelo pedido, também nos agentes internos (o título não vai a um modelo "mais barato" de
 * outro provedor), só o provedor dele habilitado (vira a política `provider.use` da V2, que um repositório não
 * reabre), atualização desligada e as permissões acima. O orquestrador passa as dele e a pasta da skill `orq`: a chave
 * `skills` aponta a pasta da própria skill (conferido no 2.4.3 com `opencode serve` e `GET /api/skill`: entra `orq`).
 */
export function configDoOpencode(modelo: string, permissoes: readonly Regra[] = PERMISSOES_DO_OPENCODE, skill: string | null = null): Record<string, unknown> {
  const provedor = modelo.slice(0, modelo.indexOf('/'))
  return {
    model: modelo,
    agents: Object.fromEntries(AGENTES_INTERNOS.map((a) => [a, { model: modelo }])),
    enabled_providers: [provedor],
    update: 'disable',
    permissions: permissoes,
    ...(skill ? { skills: [barras(skill)] } : {})
  }
}

/** Variáveis do terminal do worker: as fixas e a config. O modelo já foi conferido contra o catálogo (`provedor/modelo`). */
export const ambienteDoOpencode = (modelo: string): Record<string, string> => ({
  ...AMBIENTE_FIXO_DO_OPENCODE,
  OPENCODE_CONFIG_CONTENT: JSON.stringify(configDoOpencode(modelo))
})

/**
 * Variáveis do terminal do orquestrador no OpenCode: as fixas (as skills do Claude Code continuam desligadas; a `orq`
 * entra pela config), e a config com as permissões dele. Nada é gravado em `~/.config/opencode`.
 */
export const ambienteDoOrquestradorNoOpencode = (modelo: string, pastas: PastasDoOrquestrador): Record<string, string> => ({
  ...AMBIENTE_FIXO_DO_OPENCODE,
  OPENCODE_CONFIG_CONTENT: JSON.stringify(configDoOpencode(modelo, permissoesDoOrquestradorNoOpencode(pastas), pastas.skill))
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

/** A borda de baixo da caixa do campo (`╹▀▀▀`) e o rodapé logo acima dela, "Build · GLM-5.3-Flash OpenCode Go". */
const BORDA_DO_CAMPO = /^\s*╹▀/
const RODAPE_NA_CAIXA = /^\s*┃\s+\S.*·/
const LINHA_DA_CAIXA = /^\s*┃/

/**
 * O campo de entrada da TUI do OpenCode, na tela inicial e no meio da sessão: a última caixa que termina no rodapé
 * "Agente · Modelo" e na borda `╹▀`, e as linhas `┃` acima do rodapé. Vazio: nelas só há espaço ou o exemplo
 * apagado da tela inicial ("Ask anything…", que no meio da sessão não aparece: o 2.4.3 só passa os exemplos na tela
 * inicial). Nulo: a caixa não está na tela (pedido de permissão aberto no lugar dela, a TUI ainda abrindo).
 */
export function campoDoOpencode(linhas: string[]): { vazio: boolean } | null {
  for (let i = linhas.length - 1; i > 0; i -= 1) {
    if (!BORDA_DO_CAMPO.test(linhas[i])) continue
    if (!RODAPE_NA_CAIXA.test(linhas[i - 1])) return null
    let vazio = true
    for (let j = i - 2; j >= 0 && LINHA_DA_CAIXA.test(linhas[j]); j -= 1) {
      const texto = linhas[j].replace(LINHA_DA_CAIXA, '').trim()
      if (texto && !CAMPO_VAZIO.test(texto)) vazio = false
    }
    return { vazio }
  }
  return null
}

/**
 * Por que o app não digita um aviso agora no orquestrador do OpenCode (ensaio fechado), pela tela. O rascunho do
 * Marcus não é guardado nem limpo, como no Claude Code (os atalhos de limpar o campo não foram conferidos na TUI): o
 * aviso só sai com o campo vazio. Nulo: pode.
 */
export function impedimentoNoOpencode(linhas: string[]): string | null {
  if (menuAberto(linhas)) return 'a tela mostra um pedido aberto'
  if (linhas.filter((l) => l.trim()).slice(-8).some((l) => /esc (to )?interrupt/i.test(l))) return 'a tela mostra o agente trabalhando'
  const campo = campoDoOpencode(linhas)
  if (!campo) return 'o campo de entrada do OpenCode não está na tela'
  if (!campo.vazio) return 'há texto no campo do OpenCode (rascunho), que o app não guarda'
  return null
}

/**
 * Linha que exporta a sessão do worker em JSON (`opencode session export`): só leitura, sem prompt nem cota. Com
 * `--standalone`, como o `opencode models`: não sobe o serviço de fundo. Vale de qualquer pasta (o id basta).
 */
export const argumentosDoExportDoOpencode = (sessao: string): string[] => ['session', 'export', '--standalone', sessao]

type ParteDoExport = { type?: unknown; text?: unknown }
type MensagemDoExport = { type?: unknown; content?: unknown }

/**
 * A última resposta do agente numa sessão exportada (`opencode session export`, V2 2.4.3): o texto inteiro (as partes
 * `text`, sem raciocínio nem ferramentas) da última mensagem `assistant` com texto depois do último pedido do usuário.
 * `texto` vazio: o turno não respondeu com texto (interrompido, só ferramentas). `parado`: a sessão termina com a
 * marca `idle`, o turno fechou e o banco já tem a resposta final. Nulo: o JSON não tem a forma do export.
 */
export function ultimaRespostaDoOpencode(exportado: unknown): { texto: string; parado: boolean } | null {
  const mensagens = (exportado as { messages?: unknown } | null)?.messages
  if (!Array.isArray(mensagens)) return null
  const lista = mensagens as MensagemDoExport[]
  const parado = lista.length > 0 && lista[lista.length - 1]?.type === 'idle'
  for (let i = lista.length - 1; i >= 0; i -= 1) {
    const m = lista[i]
    if (m?.type === 'user') break
    if (m?.type !== 'assistant' || !Array.isArray(m.content)) continue
    const partes = (m.content as ParteDoExport[]).filter((p) => p?.type === 'text' && typeof p.text === 'string').map((p) => p.text as string)
    if (partes.length) return { texto: partes.join('\n\n'), parado }
  }
  return { texto: '', parado }
}

/** Sessão longa (saídas de ferramenta inteiras) passa fácil de alguns MB; o tempo cobre o `--standalone` subir. */
const LIMITE_DO_EXPORT_BYTES = 64 * 1024 * 1024
const TEMPO_DO_EXPORT_MS = 20_000

/**
 * Lê a sessão do OpenCode pelo export, com o mesmo ambiente fixo dos workers. Devolve o JSON lido; nulo: sem o
 * `opencode`, sessão não achada, tempo ou tamanho estourado, ou saída que não é JSON.
 */
export function criarExportadorDoOpencode(comando: ComandoCurto, localizar: () => string | null) {
  return async (sessao: string): Promise<unknown> => {
    if (!ID_DE_SESSAO_DO_OPENCODE.test(sessao)) return null
    const opencode = localizar()
    if (!opencode) return null
    const r = await comando(opencode, argumentosDoExportDoOpencode(sessao), { tempoMs: TEMPO_DO_EXPORT_MS, limiteBytes: LIMITE_DO_EXPORT_BYTES, env: { ...AMBIENTE_FIXO_DO_OPENCODE } })
    if (r.codigo !== 0 || r.estourou) return null
    try {
      return JSON.parse(r.saida)
    } catch {
      return null
    }
  }
}
