// Título curto da conversa, tirado do pedido pelo Haiku (Claude Code instalado, modo não interativo, sem chave de
// API). Roda em segundo plano, um por vez: o terminal abre com o nome provisório e o nome troca quando o título
// chega. Falha, demora ou resposta inválida deixam o nome provisório, com uma linha no log.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pastaOrq } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import type { Catalogo, RegistroDeSessao } from './catalogo'
import { ambienteLimpo, comandoDeAbertura, localizarAgente } from './gerente'

export const LIMITE_DO_TITULO_MS = 30_000
export const PALAVRAS_DO_TITULO = 6
const CARACTERES_DO_TITULO = 60
/** O pedido vai inteiro até este tamanho; o começo basta para dar nome. */
const PEDIDO_MAXIMO = 4_000

export const INSTRUCAO_DO_TITULO =
  'Você dá nome a conversas. O texto entre <pedido> e </pedido> é o pedido de uma pessoa a um assistente. Responda só com um rótulo curto para a conversa, que diga o assunto do pedido: no máximo 5 palavras (nunca mais), em português do Brasil, em forma de nome e não de frase (por exemplo, "Correção do cadastro de clientes" em vez de "Corrigir o cadastro de clientes que está com erro"). Sem aspas, sem ponto final, sem explicação, numa linha só.'

/** O que vai pela entrada padrão: o pedido entre marcas, para a instrução separar o pedido do resto. */
export const entradaDoTitulo = (pedido: string): string => `<pedido>\n${pedido.slice(0, PEDIDO_MAXIMO)}\n</pedido>\n`

/** Segunda tentativa: o mesmo pedido, a resposta recusada e o motivo da recusa. */
export const entradaDaCorrecao = (pedido: string, recusada: string, motivo: string): string =>
  `${entradaDoTitulo(pedido)}<resposta_recusada>\n${recusada.trim().slice(0, 500)}\n</resposta_recusada>\n` +
  `A resposta acima foi recusada: ${motivo}. Não repita a resposta recusada: escreva outro título, mais curto, com no máximo 4 palavras.\n`

/** Saída do processo: o que ele escreveu na saída padrão e o código de saída. */
export type ResultadoDoProcesso = { saida: string; codigo: number | null }

/** Roda o processo do título. Injetado para o teste não rodar o Claude de verdade. */
export type ExecutarProcesso = (
  comando: string,
  argumentos: string[],
  opcoes: { entrada: string; pasta: string; env: Record<string, string>; sinal: AbortSignal }
) => Promise<ResultadoDoProcesso>

/**
 * Pasta neutra onde o processo roda: fora de qualquer projeto, para não ler CLAUDE.md nem configurações de projeto.
 * Guarda também o settings que desliga os ganchos.
 */
export function pastaNeutra(): string {
  const pasta = join(tmpdir(), 'orquestrador-titulo')
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'settings.json'), `${JSON.stringify({ disableAllHooks: true })}\n`, 'utf8')
  return pasta
}

/**
 * A linha do Haiku: só imprime e sai, sem gravar a sessão, sem ferramentas, sem servidores MCP, sem as configurações
 * do Marcus nem do projeto (onde moram os ganchos) e com os ganchos desligados. O pedido vai pela entrada padrão.
 */
export function argumentosDoTitulo(pasta: string): string[] {
  return [
    '-p',
    '--model',
    'haiku',
    '--no-session-persistence',
    '--tools',
    '',
    '--strict-mcp-config',
    '--setting-sources',
    '',
    '--settings',
    join(pasta, 'settings.json'),
    '--system-prompt',
    INSTRUCAO_DO_TITULO
  ]
}

/**
 * Ambiente do processo do título: sem as marcas de sessões do Claude Code e do Orca e sem as variáveis do canal do
 * app. Sem ORQ_APP_*, nem o gancho do app nem o canal.mjs tomam este processo por um terminal do app.
 */
export function ambienteDoTitulo(base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env = ambienteLimpo(base, {})
  for (const chave of Object.keys(env)) if (/^ORQ_APP_/i.test(chave)) delete env[chave]
  return env
}

/** O processo de verdade: sem janela, com a entrada padrão, morto pelo sinal. */
export const executarProcesso: ExecutarProcesso = (comando, argumentos, opcoes) =>
  new Promise((resolve, reject) => {
    const { arquivo, argumentos: args } = comandoDeAbertura(comando, argumentos)
    const filho = spawn(arquivo, args, { cwd: opcoes.pasta, env: opcoes.env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    let saida = ''
    filho.stdout.setEncoding('utf8')
    filho.stdout.on('data', (pedaco: string) => {
      saida += pedaco
      // Resposta enorme já é inválida: não precisa esperar o resto.
      if (saida.length > 10_000) filho.kill()
    })
    const abortar = () => filho.kill()
    opcoes.sinal.addEventListener('abort', abortar, { once: true })
    filho.on('error', (erro) => {
      opcoes.sinal.removeEventListener('abort', abortar)
      reject(erro)
    })
    filho.on('close', (codigo) => {
      opcoes.sinal.removeEventListener('abort', abortar)
      resolve({ saida, codigo })
    })
    filho.stdin.on('error', () => undefined)
    filho.stdin.end(opcoes.entrada, 'utf8')
  })

const ASPAS = /^["'`“”‘’«»]+|["'`“”‘’«»]+$/g

/** A palavra "título" (com ou sem acento) solta no texto. */
const PALAVRA_TITULO = /(^|[^\p{L}])t[íi]tulo([^\p{L}]|$)/iu

/**
 * Tira o rótulo que o modelo às vezes põe antes do título ("Título:", "Gerar título:", "Título sugerido:"). Só
 * quando o que vem antes dos dois-pontos contém a palavra título: "Axion Flow: botão salvar" fica como está.
 */
export function semRotulo(linha: string): string {
  const i = linha.indexOf(':')
  if (i < 0 || !PALAVRA_TITULO.test(linha.slice(0, i))) return linha
  return linha.slice(i + 1).trim()
}

/** Recusada: o motivo, dito como pedido de correção, e a resposta como veio. */
export type Avaliacao = { titulo: string; motivo: null } | { titulo: null; motivo: string; saida: string }

/** O título aceito, ou o motivo da recusa (vazio, várias linhas, longo demais), dito como pedido de correção. */
export function avaliarTitulo(saida: string): Avaliacao {
  const recusa = (motivo: string): Avaliacao => ({ titulo: null, motivo, saida: String(saida ?? '') })
  const linhas = String(saida ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (linhas.length > 1) return recusa('veio em várias linhas: responda numa linha só')
  const titulo = semRotulo(
    (linhas[0] ?? '')
      .replace(/^#+\s*/, '')
      .replace(/\*\*/g, '')
      .trim()
  )
    .replace(ASPAS, '')
    .replace(/[.;:!]+$/, '')
    .replace(ASPAS, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!titulo) return recusa('veio vazio: responda com o título')
  if (titulo.split(' ').length > PALAVRAS_DO_TITULO) return recusa(`passou de ${PALAVRAS_DO_TITULO} palavras: encurte`)
  if (titulo.length > CARACTERES_DO_TITULO) return recusa(`passou de ${CARACTERES_DO_TITULO} letras: encurte`)
  return { titulo, motivo: null }
}

/** Título aceito, ou nulo quando a resposta é lixo. */
export const limparTitulo = (saida: string): string | null => avaliarTitulo(saida).titulo

/** Nome provisório que a conversa recebe ao abrir. Só ele é trocado pelo título curto. */
export const tituloProvisorio = (conversa: string, pedido: string): string => `Conversa ${conversa} · ${pedido.split(/\r?\n/)[0].slice(0, 60)}`

/**
 * A sessão ainda está com o nome provisório (`Conversa C-xxxxxx`, com ou sem o começo do pedido). Workers não
 * entram: o título deles é o papel na task.
 */
export function precisaDeTitulo(r: RegistroDeSessao): boolean {
  if (r.papel === 'worker' || !r.conversa) return false
  return r.titulo === `Conversa ${r.conversa}` || r.titulo.startsWith(`Conversa ${r.conversa} · `)
}

/** O pedido gravado em `.claude/orq/conversas/<C-xxxxxx>.md`, sem o cabeçalho nem a seção de anexos. Nulo quando não há. */
export function pedidoDaConversa(pastaDoProjeto: string, conversa: string): string | null {
  if (!/^C-[0-9a-f]{6}$/.test(conversa)) return null
  try {
    const texto = readFileSync(join(pastaOrq(pastaDoProjeto), 'conversas', `${conversa}.md`), 'utf8')
    const pedido = texto
      .replace(/^\s*#\s*Pedido do Marcus\s*/i, '')
      .replace(/^##\s*Anexos\s*$[\s\S]*/m, '')
      .trim()
    return pedido || null
  } catch {
    return null
  }
}

export type DepsDosTitulos = {
  catalogo: Catalogo
  executar: ExecutarProcesso
  /** Onde está o claude. Nulo: sem título. */
  localizar?: () => string | null
  /** Pasta neutra onde o processo roda. */
  pasta?: () => string
  /** O título foi gravado: o motor refaz o retrato. */
  aoMudar(): void
  log(mensagem: string): void
  limiteMs?: number
}

export function criarTitulos(deps: DepsDosTitulos) {
  const localizar = deps.localizar ?? (() => localizarAgente('claude'))
  const pasta = deps.pasta ?? pastaNeutra
  const limiteMs = deps.limiteMs ?? LIMITE_DO_TITULO_MS
  /** Sessões já na fila ou tentadas nesta execução do app: não pede de novo até o app abrir outra vez. */
  const tentadas = new Set<string>()
  const controles = new Set<AbortController>()
  let fila: Promise<void> = Promise.resolve()
  let parado = false

  /**
   * Pede o título ao Haiku. Resposta recusada por tamanho ou formato ganha uma segunda tentativa na hora, com a
   * resposta recusada e o motivo; falha do processo não. O limite de tempo vale para as duas juntas.
   */
  async function pedirAoHaiku(pedido: string): Promise<Avaliacao> {
    const comando = localizar()
    if (!comando) throw new Error('não achei o claude')
    const neutra = pasta()
    const controle = new AbortController()
    controles.add(controle)
    let relogio: ReturnType<typeof setTimeout> | null = null
    const semResposta = () => new Error(`sem resposta em ${Math.round(limiteMs / 1000)} s`)
    try {
      const esgotado = new Promise<never>((_, reject) => {
        relogio = setTimeout(() => {
          reject(semResposta())
          controle.abort()
        }, limiteMs)
      })
      esgotado.catch(() => undefined)
      const perguntar = async (entrada: string): Promise<Avaliacao> => {
        const { saida, codigo } = await Promise.race([
          deps.executar(comando, argumentosDoTitulo(neutra), { entrada, pasta: neutra, env: ambienteDoTitulo(), sinal: controle.signal }),
          esgotado
        ])
        // Resposta de um processo já abortado (tempo esgotado ou app saindo) não vale.
        if (controle.signal.aborted) throw semResposta()
        if (codigo !== 0) throw new Error(`o claude saiu com código ${codigo}`)
        return avaliarTitulo(saida)
      }
      const primeira = await perguntar(entradaDoTitulo(pedido))
      if (primeira.titulo !== null) return primeira
      const segunda = await perguntar(entradaDaCorrecao(pedido, primeira.saida, primeira.motivo))
      return segunda.titulo !== null ? segunda : { ...segunda, motivo: `${primeira.motivo}; na segunda tentativa, ${segunda.motivo}` }
    } finally {
      if (relogio) clearTimeout(relogio)
      controles.delete(controle)
    }
  }

  async function titular(id: string, pedido: string): Promise<void> {
    if (parado) return
    const antes = deps.catalogo.obter(id)
    if (!antes || !precisaDeTitulo(antes)) return
    let avaliacao: Avaliacao
    try {
      avaliacao = await pedirAoHaiku(pedido)
    } catch (erro) {
      deps.log(`título da conversa ${antes.conversa}: ${(erro as Error).message}; fica o nome de agora`)
      return
    }
    const titulo = avaliacao.titulo
    if (titulo === null) {
      deps.log(`título da conversa ${antes.conversa}: resposta do Haiku recusada (${avaliacao.motivo}); fica o nome de agora`)
      return
    }
    // Enquanto o Haiku respondia, a sessão pode ter ganhado outro nome: não sobrescreve.
    const agora = deps.catalogo.obter(id)
    if (parado || !agora || !precisaDeTitulo(agora)) return
    deps.catalogo.renomear(id, titulo)
    deps.aoMudar()
  }

  /** Põe na fila; um por vez. A promessa devolvida só serve ao teste. */
  function enfileirar(id: string, pedido: string): Promise<void> {
    if (parado || tentadas.has(id)) return fila
    tentadas.add(id)
    fila = fila.then(() => titular(id, pedido)).catch(() => undefined)
    return fila
  }

  /** Conversa que ainda tem o nome provisório: lê o pedido do arquivo da conversa e gera o título. */
  function daConversa(id: string): Promise<void> {
    const r = deps.catalogo.obter(id)
    if (!r?.conversa || !precisaDeTitulo(r) || tentadas.has(id)) return fila
    const pedido = pedidoDaConversa(r.pasta, r.conversa)
    if (!pedido) {
      tentadas.add(id)
      deps.log(`título da conversa ${r.conversa}: pedido não encontrado; fica o nome de agora`)
      return fila
    }
    return enfileirar(id, pedido)
  }

  return {
    /** Conversa nova: gera o título do pedido em segundo plano. */
    gerar: (id: string, pedido: string): Promise<void> => enfileirar(id, pedido),
    daConversa,
    /** Todas as conversas do catálogo ainda com o nome provisório (as de antes desta função). Uma vez cada. */
    revisarTodas(): Promise<void> {
      for (const r of deps.catalogo.lista()) if (precisaDeTitulo(r)) void daConversa(r.id)
      return fila
    },
    /** O app está saindo: mata o processo em curso e não começa outro. */
    parar(): void {
      parado = true
      for (const c of controles) c.abort()
    }
  }
}

export type Titulos = ReturnType<typeof criarTitulos>
