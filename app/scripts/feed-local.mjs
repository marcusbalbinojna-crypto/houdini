// Feed de ensaio (Decisão 115, M15): um servidor de arquivos em 127.0.0.1, numa porta livre, que serve só uma pasta
// de os.tmpdir() e conta as chamadas. Faz as vezes das releases do GitHub para o provedor `generic` do updater,
// apontado pelo `atualizacao.local.json` do app de ensaio. Nunca serve fora da pasta, nunca escuta fora do 127.0.0.1.
//
// Uso no roteiro: `const feed = await abrirFeed(pasta)`; `publicarNoFeed(pasta, arquivo, versao)` copia o instalador e
// grava o latest.yml; `feed.modo` simula falhas ('normal', '401', 'fora'); `feed.ritmo` limita bytes por segundo.
// Uso solto: `node scripts/feed-local.mjs <pasta em %TEMP%> [<instalador> <versão>]` (Ctrl+C para parar).
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** A pasta tem de estar dentro de os.tmpdir(): o feed nunca serve outra parte do disco. */
export function pastaPermitida(pasta) {
  const dentro = (a, b) => a.toLowerCase() === b.toLowerCase() || a.toLowerCase().startsWith(`${b.toLowerCase()}${sep}`)
  const real = realpathSync(resolve(pasta))
  return dentro(real, realpathSync(tmpdir())) && real.toLowerCase() !== realpathSync(tmpdir()).toLowerCase()
}

export const sha512Base64 = (arquivo) => createHash('sha512').update(readFileSync(arquivo)).digest('base64')

/**
 * O latest.yml que o electron-builder grava, para um instalador. `sha512` troca o valor (ensaio de arquivo que não
 * confere). `servico` (U4): o serviço de terminais da versão, `<protocolo>/<geração>`, como a release grava em `vendor`.
 */
export function latestYml(nome, versao, tamanho, sha512, servico = null) {
  const vendor = servico ? `vendor:\n  servicoDeTerminais: ${servico}\n` : ''
  return `version: ${versao}\nfiles:\n  - url: ${nome}\n    sha512: ${sha512}\n    size: ${tamanho}\npath: ${nome}\nsha512: ${sha512}\n${vendor}releaseDate: '${new Date().toISOString()}'\n`
}

/** Copia o instalador para a pasta do feed com o nome da release e grava o latest.yml dele. Devolve o sha512 real. */
export function publicarNoFeed(pasta, arquivo, versao, opcoes = {}) {
  if (!pastaPermitida(pasta)) throw new Error(`o feed só serve pastas dentro de ${tmpdir()}: ${pasta}`)
  const nome = opcoes.nome ?? basename(arquivo)
  const destino = join(pasta, nome)
  if (resolve(arquivo).toLowerCase() !== resolve(destino).toLowerCase()) copyFileSync(arquivo, destino)
  const sha512 = sha512Base64(destino)
  writeFileSync(join(pasta, 'latest.yml'), latestYml(nome, versao, statSync(destino).size, opcoes.sha512 ?? sha512, opcoes.servico ?? null))
  return { nome, sha512, tamanho: statSync(destino).size }
}

/**
 * Sobe o servidor. `chamadas` lista cada pedido (método e caminho, sem a consulta); `modo` e `ritmo` mudam a resposta
 * sem reiniciar: '401' responde não autorizado a tudo, 'fora' derruba as conexões (como o servidor fora do ar).
 */
export function abrirFeed(pasta, opcoes = {}) {
  if (!pastaPermitida(pasta)) return Promise.reject(new Error(`o feed só serve pastas dentro de ${tmpdir()}: ${pasta}`))
  const raiz = realpathSync(resolve(pasta))
  const estado = { modo: 'normal', ritmo: opcoes.ritmo ?? 0, chamadas: [] }
  const servidor = createServer((req, res) => {
    const caminho = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname)
    estado.chamadas.push(`${req.method} ${caminho}`)
    if (estado.modo === 'fora') return req.socket.destroy()
    if (estado.modo === '401') {
      res.writeHead(401, { 'content-type': 'text/plain' })
      return res.end('Unauthorized')
    }
    const alvo = resolve(raiz, `.${caminho}`)
    if (!alvo.toLowerCase().startsWith(`${raiz.toLowerCase()}${sep}`) || !existsSync(alvo) || !statSync(alvo).isFile() || req.method !== 'GET') {
      res.writeHead(404, { 'content-type': 'text/plain' })
      return res.end('Not Found')
    }
    const tamanho = statSync(alvo).size
    res.writeHead(200, { 'content-type': caminho.endsWith('.yml') ? 'text/yaml' : 'application/octet-stream', 'content-length': tamanho })
    const fluxo = createReadStream(alvo, { highWaterMark: 256 * 1024 })
    if (!estado.ritmo) return fluxo.pipe(res)
    // Devagar, para a tela mostrar o percentual subindo (AT-A05).
    fluxo.on('data', (pedaco) => {
      fluxo.pause()
      res.write(pedaco, () => setTimeout(() => fluxo.resume(), (pedaco.length / estado.ritmo) * 1000))
    })
    fluxo.on('end', () => res.end())
  })
  return new Promise((ok, falha) => {
    servidor.once('error', falha)
    servidor.listen(opcoes.porta ?? 0, '127.0.0.1', () => {
      const { port } = servidor.address()
      ok({
        url: `http://127.0.0.1:${port}/`,
        porta: port,
        estado,
        get modo() {
          return estado.modo
        },
        set modo(m) {
          estado.modo = m
        },
        set ritmo(bps) {
          estado.ritmo = bps
        },
        chamadas: () => [...estado.chamadas],
        fechar() {
          servidor.closeAllConnections()
          return new Promise((r) => servidor.close(() => r()))
        }
      })
    })
  })
}

// Uso solto, para ensaiar à mão.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [pasta, instalador, versao] = process.argv.slice(2)
  if (!pasta) {
    process.stderr.write('uso: node scripts/feed-local.mjs <pasta em %TEMP%> [<instalador> <versão>]\n')
    process.exit(2)
  }
  if (instalador && versao) publicarNoFeed(pasta, instalador, versao)
  const feed = await abrirFeed(pasta)
  process.stdout.write(`feed local em ${feed.url} servindo ${pasta}\nno atualizacao.local.json do app de ensaio: { "feed": "${feed.url}" }\n`)
  setInterval(() => undefined, 1 << 30)
}
