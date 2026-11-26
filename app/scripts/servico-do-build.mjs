// O serviço de terminais que um build leva (U4, slice ATUALIZAR_SEM_FECHAR 4): o protocolo e a geração, calculados
// dos mesmos arquivos e da mesma regra de `geracaoDe` (`src/main/terminais/servico/lancador.ts`, Decisão 88). O comando
// de release e o ensaio os gravam no `latest.yml` (`releaseInfo.vendor.servicoDeTerminais`), e o app instalado sabe,
// antes de instalar, se a versão nova traz um serviço de terminais novo ou de outro protocolo. Um teste do vitest
// confere que esta conta e a do app dão o mesmo resultado.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** O campo do `latest.yml`, dentro de `vendor`. */
export const CAMPO = 'servicoDeTerminais'

const sha256 = (conteudo) => createHash('sha256').update(conteudo).digest('hex')

function versaoDe(pacote) {
  try {
    return String(JSON.parse(readFileSync(pacote, 'utf8')).version ?? '?')
  } catch {
    return '?'
  }
}

/** O número do protocolo, lido do código do serviço (`export const PROTOCOLO = N`). */
export function protocoloDoCodigo(app) {
  const m = /export const PROTOCOLO = (\d+)/.exec(readFileSync(join(app, 'src', 'servico', 'protocolo.ts'), 'utf8'))
  if (!m) throw new Error('não achei o PROTOCOLO em src/servico/protocolo.ts')
  return Number(m[1])
}

/**
 * A geração, com a regra de `geracaoDe`: o `out/servico/servico.cjs` construído, os dois scripts de gancho, a versão
 * do node-pty, a do Electron e o protocolo. Rode depois do `npm run build` (o `servico.cjs` vem dele).
 */
export function geracaoDoBuild(app, protocolo = protocoloDoCodigo(app)) {
  const h = createHash('sha256')
  for (const arquivo of [join(app, 'out', 'servico', 'servico.cjs'), join(app, 'scripts', 'gancho.cjs'), join(app, 'scripts', 'statusline.cjs')]) {
    h.update(sha256(readFileSync(arquivo))).update('\n')
  }
  const nodePty = versaoDe(join(app, 'node_modules', 'node-pty', 'package.json'))
  const electron = versaoDe(join(app, 'node_modules', 'electron', 'package.json'))
  h.update(`node-pty ${nodePty}\nelectron ${electron}\nprotocolo ${protocolo}\n`)
  return h.digest('hex').slice(0, 12)
}

/**
 * O valor do campo: `<protocolo>/<geração>`. Uma string com barra, para o CLI do electron-builder (yargs) nunca a ler
 * como número (uma geração só de dígitos perderia o formato).
 */
export function servicoDoBuild(app) {
  const protocolo = protocoloDoCodigo(app)
  const geracao = geracaoDoBuild(app, protocolo)
  return { protocolo, geracao, valor: `${protocolo}/${geracao}` }
}

/** O argumento do electron-builder que grava o campo no `latest.yml`. */
export const argumentoDoBuilder = (valor) => `-c.releaseInfo.vendor.${CAMPO}=${valor}`

/** O valor do campo num `latest.yml` (texto), ou nulo. */
export function servicoNoLatest(texto) {
  const bloco = /^vendor:\r?\n((?:[ \t]+.*(?:\r?\n|$))+)/m.exec(texto)?.[1] ?? ''
  const v = new RegExp(`^[ \\t]+${CAMPO}:[ \\t]*['"]?([^'"\\r\\n]+?)['"]?[ \\t]*$`, 'm').exec(bloco)?.[1] ?? null
  return v && /^\d+\/[0-9a-f]{12}$/.test(v) ? v : null
}

/** O `latest.yml` gerado tem de levar o serviço da versão; sem ele (ou outro), a release não segue para promover. */
export function exigirServicoNoLatest(texto, esperado) {
  const noLatest = servicoNoLatest(texto)
  if (noLatest !== esperado) throw new Error(`o latest.yml não levou o serviço de terminais da versão (esperado ${esperado}, veio ${noLatest ?? 'nada'})`)
}
