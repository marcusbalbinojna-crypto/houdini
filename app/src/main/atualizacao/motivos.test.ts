// As mensagens são montadas como o updater 6.8.12 as monta (builder-util-runtime e os provedores), não inventadas.
import { HttpError, newError } from 'builder-util-runtime'
import { describe, expect, it } from 'vitest'
import { ehFalhaDeRede, motivoDe, semToken, statusHttp } from './motivos'

const TOKEN = 'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTU'
const github = { origem: 'github' as const, dono: 'marcusbalbinojna-crypto', repo: 'houdini', tokens: [TOKEN] }
const local = { origem: 'local' as const }

/** Como o GitHubProvider (público, sem token) embrulha a falha do feed de releases (GitHubProvider.js:173). */
function doProvedorPublico(interno: Error): Error {
  const url = 'https://github.com/marcusbalbinojna-crypto/houdini/releases.atom'
  return newError(`Unable to find latest version on GitHub (${url}), please ensure a production release exists: ${interno.stack || interno.message}`, 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND')
}

const http = (status: number, texto: string, cabecalhos: Record<string, string> = {}) => new HttpError(status, `${status} ${texto}\nHeaders: ${JSON.stringify(cabecalhos, null, 2)}`)

describe('semToken (Decisão 106)', () => {
  it('troca tokens do GitHub, o valor depois de authorization e o token em uso', () => {
    expect(semToken(`falhou com ${TOKEN} no meio`)).toBe('falhou com [token] no meio')
    expect(semToken('clássico ghp_ABCdef0123456789abcdef e de app ghs_zzzZZZ999')).toBe('clássico [token] e de app [token]')
    expect(semToken('"authorization": "token abc.def-123"')).toBe('"authorization": "token [token]"')
    expect(semToken('Authorization: Bearer xyz987')).toBe('Authorization: Bearer [token]')
    expect(semToken('token-de-teste-fora-do-padrao apareceu', ['token-de-teste-fora-do-padrao'])).toBe('[token] apareceu')
    expect(semToken('nada a esconder', [null, undefined, ''])).toBe('nada a esconder')
  })
})

describe('motivoDe e ehFalhaDeRede (M11, AT-A11)', () => {
  it('sem conexão: erro do net do Electron e ECONNREFUSED do feed local são de rede', () => {
    const semRede = new Error('net::ERR_INTERNET_DISCONNECTED')
    expect(ehFalhaDeRede(semRede)).toBe(true)
    expect(ehFalhaDeRede(doProvedorPublico(semRede))).toBe(true)
    expect(motivoDe(doProvedorPublico(semRede), 'consulta', github)).toBe('Sem conexão com o GitHub')
    const recusado = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:61234'), { code: 'ECONNREFUSED' })
    expect(ehFalhaDeRede(recusado)).toBe(true)
    expect(motivoDe(recusado, 'consulta', local)).toBe('Sem conexão com o feed local')
    expect(ehFalhaDeRede(new Error('Request timed out'))).toBe(true)
  })

  it('o GitHub fora do ar (5xx) repete quieto como rede e diz o status', () => {
    const e = doProvedorPublico(http(503, 'Service Unavailable'))
    expect(statusHttp(e)).toBe(503)
    expect(ehFalhaDeRede(e)).toBe(true)
    expect(motivoDe(e, 'consulta', github)).toMatch(/O GitHub não respondeu agora \(HTTP 503\)/)
  })

  it('consulta recusada (401), embrulhada pelo provedor público: não é rede, diz o repositório e não fala de token', () => {
    const e = doProvedorPublico(http(401, 'Unauthorized'))
    expect(statusHttp(e)).toBe(401)
    expect(ehFalhaDeRede(e)).toBe(false)
    const m = motivoDe(e, 'consulta', github)
    expect(m).toBe('O GitHub recusou a consulta (HTTP 401): as releases de marcusbalbinojna-crypto/houdini deveriam ser públicas')
    expect(m).not.toMatch(/token|atualizacao\.local\.json/)
    expect(motivoDe(http(401, 'Unauthorized'), 'consulta', local)).toBe('O feed local recusou a consulta (HTTP 401)')
  })

  it('não encontrado (404): o repositório ou a release, com dono e repositório; no feed local, a release', () => {
    const e = doProvedorPublico(http(404, 'Not Found'))
    expect(motivoDe(e, 'consulta', github)).toBe(
      'Repositório ou release não encontrados: marcusbalbinojna-crypto/houdini não é público, ou ainda não há release publicada'
    )
    expect(motivoDe(http(404, 'Not Found'), 'download', local)).toBe('O feed local não tem a release')
  })

  it('limite de chamadas (403 com o limite zerado); 403 de outro tipo cai no texto original', () => {
    const limite = doProvedorPublico(http(403, 'Forbidden', { 'x-ratelimit-remaining': '0' }))
    expect(motivoDe(limite, 'consulta', github)).toMatch(/Limite de consultas do GitHub atingido/)
    expect(motivoDe(doProvedorPublico(http(403, 'Forbidden')), 'consulta', github)).toMatch(/^Falha na atualização: Unable to find latest version on GitHub/)
  })

  it('release sem latest.yml (generic e GitHub) ou sem o instalador: incompleta', () => {
    const generic = newError('Cannot find channel "latest.yml" update info: HttpError: 404 Not Found', 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND')
    expect(motivoDe(generic, 'consulta', local)).toBe('A release mais recente está incompleta')
    expect(motivoDe(newError('Cannot find latest.yml in the latest release artifacts (x)', 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND'), 'consulta', github)).toBe('A release mais recente está incompleta')
    expect(motivoDe(newError('Cannot find asset "Houdini-Setup-0.3.0.exe" in: []', 'ERR_UPDATER_ASSET_NOT_FOUND'), 'download', github)).toBe('A release mais recente está incompleta')
  })

  it('arquivo que não confere com o sha512 da release', () => {
    const e = newError('sha512 checksum mismatch, expected abc, got def', 'ERR_CHECKSUM_MISMATCH')
    expect(ehFalhaDeRede(e)).toBe(false)
    expect(motivoDe(e, 'download', local)).toBe('O arquivo baixado não confere com a release; baixe de novo')
  })

  it('disco ou permissão no download; qualquer outro: a primeira linha, sem token, até 200 caracteres', () => {
    const disco = Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })
    expect(motivoDe(disco, 'download', github)).toBe('Não consegui gravar o instalador: ENOSPC')
    const outro = new Error(`algo estranho com ${TOKEN}\nsegunda linha`)
    const m = motivoDe(outro, 'consulta', github)
    expect(m).toBe('Falha na atualização: algo estranho com [token]')
    expect(m).not.toContain(TOKEN)
    expect(motivoDe(new Error('x'.repeat(500)), 'consulta', github).length).toBeLessThanOrEqual('Falha na atualização: '.length + 200)
  })
})
