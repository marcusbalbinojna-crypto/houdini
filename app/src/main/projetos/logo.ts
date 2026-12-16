// O logo de cada projeto no Quadro e no diálogo de Projetos. Resolvido aqui, no processo principal. A tela recebe só um
// endereço do protocolo `houdini-logo:` com o id do projeto e a versão da imagem (a CSP aceita `img-src houdini-logo:`),
// e o main serve os bytes pelo id: a tela nunca lê arquivo nem recebe caminho para abrir. Antes a imagem ia inteira,
// em data URL, em cada estado mandado à tela (S2 c do mapa dos travamentos).
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { extname, isAbsolute, join } from 'node:path'
import type { OrigemDoLogo } from '@shared/protocolo'
import { normalizarCaminho } from './lista'

/** Acima disto a imagem é ignorada: cai para a próxima candidata ou para as iniciais. */
export const LIMITE_DO_LOGO = 256 * 1024

/** Formatos aceitos, pela extensão do arquivo. São também os filtros do seletor de imagem. */
export const TIPOS_DO_LOGO: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
}

const comExtensoes = (base: string, extensoes: string[]): string[] => extensoes.map((e) => `${base}.${e}`)

/**
 * Onde o app procura o logo de um projeto, em ordem, relativo à pasta dele. Só estes caminhos fixos: o repositório
 * nunca é varrido. Os ícones quadrados (favicon) vêm antes dos logos porque são feitos para tamanho pequeno, e o logo
 * de um site costuma ser horizontal (a marca com o nome), ilegível em 18 px.
 *
 *   1. public/favicon.svg|png|ico        (Vite, Next, Create React App)
 *   2. app/public/favicon.svg|png|ico    (o app numa subpasta, como aqui)
 *   3. favicon.svg|png|ico               (na raiz)
 *   4. logo.svg|png|webp|jpg             (na raiz)
 *   5. public/logo.svg|png|webp|jpg
 *   6. app/public/logo.svg|png|webp|jpg
 *   7. assets/logo.svg|png|webp|jpg
 *   8. src/assets/logo.svg|png|webp|jpg
 *   9. build/icon.png, app/build/icon.png, resources/icon.png, app/resources/icon.png   (ícone do electron-builder)
 *  10. resources/icone.png, app/resources/icone.png   (o mesmo, com o nome em português, como no próprio orquestrador)
 */
export const CANDIDATAS_DE_LOGO: readonly string[] = [
  ...comExtensoes('public/favicon', ['svg', 'png', 'ico']),
  ...comExtensoes('app/public/favicon', ['svg', 'png', 'ico']),
  ...comExtensoes('favicon', ['svg', 'png', 'ico']),
  ...['', 'public/', 'app/public/', 'assets/', 'src/assets/'].flatMap((pasta) => comExtensoes(`${pasta}logo`, ['svg', 'png', 'webp', 'jpg'])),
  'build/icon.png',
  'app/build/icon.png',
  'resources/icon.png',
  'app/resources/icon.png',
  'resources/icone.png',
  'app/resources/icone.png'
]

/** Logo como as telas o recebem. `origem`: a imagem escolhida pelo Marcus ou uma candidata achada no repositório. */
export type LogoResolvido = { dados: string; origem: OrigemDoLogo }

/** O disco, trocável nos testes. `info` nulo: não existe ou não é arquivo. */
export type DiscoDoLogo = { info(caminho: string): { tamanho: number; mtimeMs: number } | null; ler(caminho: string): Buffer }

export const discoReal: DiscoDoLogo = {
  info: (caminho) => {
    try {
      const s = statSync(caminho)
      return s.isFile() ? { tamanho: s.size, mtimeMs: s.mtimeMs } : null
    } catch {
      return null
    }
  },
  ler: (caminho) => readFileSync(caminho)
}

export const tipoDoLogo = (caminho: string): string | null => TIPOS_DO_LOGO[extname(caminho).toLowerCase()] ?? null

/** Por que esta imagem não serve de logo; nulo quando serve. Usado ao escolher, para recusar com o motivo. */
export function motivoParaRecusarLogo(caminho: string, disco: DiscoDoLogo = discoReal): string | null {
  if (!isAbsolute(caminho)) return 'o caminho da imagem precisa ser absoluto'
  if (!tipoDoLogo(caminho)) return 'a imagem precisa ser png, jpg, svg, ico ou webp'
  const info = disco.info(caminho)
  if (!info) return 'a imagem escolhida não existe'
  if (info.tamanho > LIMITE_DO_LOGO) return `a imagem passa de ${LIMITE_DO_LOGO / 1024} KB; escolha uma menor`
  if (info.tamanho === 0) return 'a imagem escolhida está vazia'
  return null
}

type Lido = { tamanho: number; mtimeMs: number; dados: string | null }

/**
 * Resolve o logo dos projetos: (a) a imagem escolhida no cadastro; (b) a primeira de `CANDIDATAS_DE_LOGO` que existir;
 * (c) nenhum, e a tela mostra as iniciais. Imagem que sumiu, vazia, grande demais ou ilegível só cai para a próxima.
 * Cache por caminho + mtime + tamanho: o ciclo de 60 s confere com `stat` e só relê o arquivo que mudou.
 */
export function criarResolvedorDeLogo(disco: DiscoDoLogo = discoReal) {
  let cache = new Map<string, Lido>()
  let usados = new Set<string>()

  function dataUrl(caminho: string): string | null {
    const tipo = tipoDoLogo(caminho)
    if (!tipo) return null
    const info = disco.info(caminho)
    if (!info || info.tamanho === 0 || info.tamanho > LIMITE_DO_LOGO) return null
    const chave = normalizarCaminho(caminho)
    usados.add(chave)
    const guardado = cache.get(chave)
    if (guardado && guardado.mtimeMs === info.mtimeMs && guardado.tamanho === info.tamanho) return guardado.dados
    let dados: string | null = null
    try {
      const bytes = disco.ler(caminho)
      dados = bytes.length && bytes.length <= LIMITE_DO_LOGO ? `data:${tipo};base64,${bytes.toString('base64')}` : null
    } catch {
      dados = null
    }
    cache.set(chave, { ...info, dados })
    return dados
  }

  function logoDe(projeto: { caminho: string; logo?: string }): LogoResolvido | null {
    if (projeto.logo) {
      const dados = dataUrl(projeto.logo)
      if (dados) return { dados, origem: 'escolhido' }
    }
    for (const relativo of CANDIDATAS_DE_LOGO) {
      const dados = dataUrl(join(projeto.caminho, relativo))
      if (dados) return { dados, origem: 'repositorio' }
    }
    return null
  }

  return {
    logoDe,
    /** O logo de cada projeto, por id. O cache fica só com o que esta rodada usou: imagem trocada não fica na memória. */
    logosDe(projetos: { id: string; caminho: string; logo?: string }[]): Map<string, LogoResolvido | null> {
      usados = new Set()
      const saida = new Map(projetos.map((p) => [p.id, logoDe(p)]))
      cache = new Map([...cache].filter(([chave]) => usados.has(chave)))
      return saida
    }
  }
}

export type ResolvedorDeLogo = ReturnType<typeof criarResolvedorDeLogo>

// ---- o protocolo que serve os logos à tela ----

/** O esquema do protocolo, registrado como privilegiado antes do `ready` e atendido por `respostaDoLogo`. */
export const ESQUEMA_DO_LOGO = 'houdini-logo'
/** O "host" fixo dos endereços. Num esquema padrão o host vira minúsculo: o id do projeto vai no caminho. */
const HOST_DO_LOGO = 'logo'

/**
 * O endereço do logo na tela: o id do projeto e a versão da imagem (os 12 primeiros dígitos do SHA-1 do data URL).
 * Imagem trocada muda o endereço, e o `<img>` busca de novo; a mesma imagem mantém o endereço e o navegador reaproveita.
 */
export function enderecoDoLogo(id: string, dados: string): string {
  const versao = createHash('sha1').update(dados).digest('hex').slice(0, 12)
  return `${ESQUEMA_DO_LOGO}://${HOST_DO_LOGO}/${encodeURIComponent(id)}?v=${versao}`
}

/** O id do projeto pedido num endereço do protocolo; nulo para qualquer outro formato. */
export function projetoDoEndereco(endereco: string): string | null {
  let url: URL
  try {
    url = new URL(endereco)
  } catch {
    return null
  }
  if (url.protocol !== `${ESQUEMA_DO_LOGO}:` || url.hostname !== HOST_DO_LOGO) return null
  const partes = url.pathname.split('/').filter(Boolean)
  if (partes.length !== 1) return null
  try {
    return decodeURIComponent(partes[0]) || null
  } catch {
    return null
  }
}

/** Os bytes e o tipo de um data URL em base64, como o resolvedor monta; nulo para outro formato. */
export function bytesDoLogo(dados: string): { tipo: string; bytes: Buffer } | null {
  const casou = /^data:([^;,]+);base64,(.*)$/s.exec(dados)
  return casou ? { tipo: casou[1], bytes: Buffer.from(casou[2], 'base64') } : null
}

/**
 * A resposta a um pedido do protocolo. `logoDe` dá o data URL do logo atual do projeto (nulo: sem logo ou projeto
 * desconhecido). Só serve o logo resolvido de um projeto da lista: nunca abre caminho vindo da tela.
 */
export function respostaDoLogo(endereco: string, logoDe: (id: string) => string | null): Response {
  const id = projetoDoEndereco(endereco)
  const logo = id ? bytesDoLogo(logoDe(id) ?? '') : null
  if (!logo) return new Response(null, { status: 404 })
  return new Response(new Uint8Array(logo.bytes), {
    // O endereço muda com a imagem: o que veio por um endereço não muda mais.
    headers: { 'content-type': logo.tipo, 'cache-control': 'max-age=31536000, immutable', 'x-content-type-options': 'nosniff' }
  })
}
