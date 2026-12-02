// O adaptador com o módulo electron-updater trocado por um falso (AT-A06: o updater nunca instala ao sair).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const falso = vi.hoisted(() => {
  const { EventEmitter } = require('node:events') as typeof import('node:events')
  const u = Object.assign(new EventEmitter(), {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    disableDifferentialDownload: false,
    disableWebInstaller: false,
    allowPrerelease: true,
    allowDowngrade: true,
    logger: null as unknown,
    quitAndInstallCalled: false,
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn()
  })
  return u
})
vi.mock('electron-updater', () => ({ autoUpdater: falso }))

import { createClient } from 'electron-updater/out/providerFactory'
import { GitHubProvider } from 'electron-updater/out/providers/GitHubProvider'
import { PrivateGitHubProvider } from 'electron-updater/out/providers/PrivateGitHubProvider'
import { criarDiario, criarUpdater } from './updater'

const TOKEN = 'github_pat_11ABCDEF_segredo0123456789'
const pasta = mkdtempSync(join(tmpdir(), 'orq-atualizacao-updater-'))
afterAll(() => rmSync(pasta, { recursive: true, force: true }))

beforeEach(() => {
  falso.removeAllListeners()
  falso.setFeedURL.mockReset()
  falso.checkForUpdates.mockReset()
  falso.downloadUpdate.mockReset()
  falso.quitAndInstall.mockReset()
  falso.quitAndInstallCalled = false
})

describe('adaptador do electron-updater (Decisão 104)', () => {
  it('consulta sozinho, baixa e instala só por pedido: nada de baixar nem de instalar ao sair (M7, AT-A06)', () => {
    criarUpdater({ tipo: 'local', url: 'http://127.0.0.1:5000/' }, () => undefined)
    expect(falso).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: false, disableDifferentialDownload: true, disableWebInstaller: true, allowPrerelease: false, allowDowngrade: false })
    expect(falso.setFeedURL).toHaveBeenCalledWith({ provider: 'generic', url: 'http://127.0.0.1:5000/' })
    // Um 'error' emitido sem ouvinte derrubaria o processo: o adaptador sempre ouve.
    expect(() => falso.emit('error', new Error('x'))).not.toThrow()
  })

  it('github público: o feed vai sem token e sem `private` (o updater não lê GH_TOKEN), e o diário segue sem token', async () => {
    const linhas: string[] = []
    criarUpdater({ tipo: 'github', dono: 'marcusbalbinojna-crypto', repo: 'houdini' }, (l) => linhas.push(l))
    expect(falso.setFeedURL).toHaveBeenCalledTimes(1)
    expect(falso.setFeedURL.mock.calls[0][0]).toEqual({ provider: 'github', owner: 'marcusbalbinojna-crypto', repo: 'houdini' })
    expect(falso.setFeedURL.mock.calls[0][0]).not.toHaveProperty('token')
    expect(falso.setFeedURL.mock.calls[0][0]).not.toHaveProperty('private')
    expect(linhas).toContain('updater: feed github marcusbalbinojna-crypto/houdini')
    const logger = falso.logger as { info(m: unknown): void; error(m: unknown): void }
    logger.info(`Checking with authorization: token ${TOKEN}`)
    logger.error(new Error(`falhou ${TOKEN}`))
    falso.emit('error', new Error(`evento ${TOKEN}`))
    expect(linhas.join('\n')).not.toContain(TOKEN)
    expect(linhas.join('\n')).toContain('[token]')
  })

  it('github público: o feed que o adaptador passa vira o provedor público do updater, mesmo com GH_TOKEN no ambiente', () => {
    criarUpdater({ tipo: 'github', dono: 'marcusbalbinojna-crypto', repo: 'houdini' }, () => undefined)
    const opcoes = falso.setFeedURL.mock.calls[0][0]
    const antes = { GH_TOKEN: process.env.GH_TOKEN, GITHUB_TOKEN: process.env.GITHUB_TOKEN }
    process.env.GH_TOKEN = 'ghp_doAmbienteQueNaoPodeSerUsado'
    process.env.GITHUB_TOKEN = 'ghp_doAmbienteQueNaoPodeSerUsado'
    try {
      // A fábrica de verdade do electron-updater 6.8.12 (providerFactory.js:24-26), sem rede: só escolhe o provedor.
      const provedor = createClient(opcoes, { channel: null } as never, {} as never)
      expect(provedor).toBeInstanceOf(GitHubProvider)
      expect(provedor).not.toBeInstanceOf(PrivateGitHubProvider)
    } finally {
      for (const [nome, valor] of Object.entries(antes)) {
        if (valor === undefined) delete process.env[nome]
        else process.env[nome] = valor
      }
    }
  })

  it('consultar devolve a versão maior ou nulo; baixar devolve a versão baixada e guarda o instalador', async () => {
    const u = criarUpdater({ tipo: 'local', url: 'http://127.0.0.1:5000/' }, () => undefined)
    falso.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: false, updateInfo: { version: '0.2.0' } })
    expect(await u.consultar()).toBeNull()
    await expect(u.baixar()).rejects.toThrow(/nenhuma versão achada/)
    falso.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: true, updateInfo: { version: '9.9.9' } })
    expect(await u.consultar()).toBe('9.9.9')
    const exe = join(pasta, 'Ensaio-Houdini-Setup-9.9.9.exe')
    writeFileSync(exe, 'x')
    falso.downloadUpdate.mockResolvedValueOnce([exe])
    expect(await u.baixar()).toBe('9.9.9')
    expect(u.instaladorExiste()).toBe(true)
    rmSync(exe)
    expect(u.instaladorExiste()).toBe(false)
    falso.checkForUpdates.mockResolvedValueOnce(null)
    await expect(u.consultar()).rejects.toThrow(/não está ativo/)
  })

  it('U4: o serviço de terminais da versão achada vem do vendor do latest.yml; release sem ele, nulo', async () => {
    const linhas: string[] = []
    const u = criarUpdater({ tipo: 'local', url: 'http://127.0.0.1:5000/' }, (l) => linhas.push(l))
    expect(u.servicoDaVersao?.()).toBeNull()
    falso.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: true, updateInfo: { version: '9.9.9', vendor: { servicoDeTerminais: '2/0123456789ab' } } })
    await u.consultar()
    expect(u.servicoDaVersao?.()).toEqual({ protocolo: 2, geracao: '0123456789ab' })
    expect(linhas.join(' | ')).toContain('a 9.9.9 traz o serviço de terminais 2/0123456789ab')
    // Uma consulta que falha por rede não apaga o serviço da versão achada (revisão da U4, achado 4).
    falso.checkForUpdates.mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED'))
    await expect(u.consultar()).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/)
    expect(u.servicoDaVersao?.()).toEqual({ protocolo: 2, geracao: '0123456789ab' })
    falso.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: true, updateInfo: { version: '9.9.10' } })
    await u.consultar()
    expect(u.servicoDaVersao?.()).toBeNull()
    expect(linhas.join(' | ')).toContain('a 9.9.10 traz o serviço de terminais (a release não diz)')
    falso.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: false, updateInfo: { version: '0.0.1', vendor: { servicoDeTerminais: '1/0123456789ab' } } })
    await u.consultar()
    expect(u.servicoDaVersao?.()).toBeNull()
  })

  it('feed local: o latest.yml não aponta o instalador para fora do feed; um endereço de fora recusa a consulta (revisão da U3, achado 8)', async () => {
    const u = criarUpdater({ tipo: 'local', url: 'http://127.0.0.1:5000/' }, () => undefined)
    const info = (url: string) => ({ isUpdateAvailable: true, updateInfo: { version: '9.9.9', path: url, files: [{ url, sha512: 'x', size: 1 }] } })
    for (const fora of ['http://exemplo.com/Ensaio-Houdini-Setup-9.9.9.exe', 'http://127.0.0.1:6000/x.exe', 'https://127.0.0.1:5000/x.exe', '//exemplo.com/x.exe']) {
      falso.checkForUpdates.mockResolvedValueOnce(info(fora))
      await expect(u.consultar()).rejects.toThrow(/aponta o instalador para fora do feed local/)
      await expect(u.baixar()).rejects.toThrow(/nenhuma versão achada/)
    }
    for (const dentro of ['Ensaio-Houdini-Setup-9.9.9.exe', 'http://127.0.0.1:5000/sub/x.exe']) {
      falso.checkForUpdates.mockResolvedValueOnce(info(dentro))
      expect(await u.consultar()).toBe('9.9.9')
    }
    // No GitHub os arquivos vêm da API, de outro endereço: a regra é só do feed local.
    const g = criarUpdater({ tipo: 'github', dono: 'd', repo: 'r' }, () => undefined)
    falso.checkForUpdates.mockResolvedValueOnce(info('https://github.com/d/r/releases/download/v9.9.9/x.exe'))
    expect(await g.consultar()).toBe('9.9.9')
  })

  it('instalar chama quitAndInstall(true, true); falso quando o updater emite erro durante a chamada ou desliga a marca', () => {
    const u = criarUpdater({ tipo: 'local', url: 'http://127.0.0.1:5000/' }, () => undefined)
    falso.quitAndInstall.mockImplementationOnce(() => {
      falso.quitAndInstallCalled = true
    })
    expect(u.instalar()).toBe(true)
    expect(falso.quitAndInstall).toHaveBeenCalledWith(true, true)
    falso.quitAndInstall.mockImplementationOnce(() => {
      falso.emit('error', new Error("No update filepath provided, can't quit and install"))
      falso.quitAndInstallCalled = false
    })
    expect(u.instalar()).toBe(false)
    falso.quitAndInstall.mockImplementationOnce(() => {
      falso.quitAndInstallCalled = false
    })
    expect(u.instalar()).toBe(false)
    expect(falso.listenerCount('error')).toBe(1)
  })

  it('o progresso do download chega como percentual e para de chegar ao desligar', () => {
    const u = criarUpdater({ tipo: 'local', url: 'http://127.0.0.1:5000/' }, () => undefined)
    const vistos: number[] = []
    const parar = u.aoProgresso((p) => vistos.push(p))
    falso.emit('download-progress', { percent: 12.5 })
    parar()
    falso.emit('download-progress', { percent: 50 })
    expect(vistos).toEqual([12.5])
  })
})

describe('diário (S3)', () => {
  it('grava com hora, sem token, e vira .1 depois de 1 MB', () => {
    const arquivo = join(pasta, 'd', 'atualizacao.log')
    const diario = criarDiario(arquivo, ['meu-token-de-teste'])
    diario(`linha com meu-token-de-teste e ${TOKEN}`)
    const texto = readFileSync(arquivo, 'utf8')
    expect(texto).toMatch(/^\d{4}-\d{2}-\d{2}T.* linha com \[token\] e \[token\]\n$/)
    writeFileSync(arquivo, 'x'.repeat(1024 * 1024 + 1))
    diario('depois')
    expect(readFileSync(`${arquivo}.1`, 'utf8').length).toBe(1024 * 1024 + 1)
    expect(readFileSync(arquivo, 'utf8')).toMatch(/ depois\n$/)
  })
})
