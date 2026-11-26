// O único arquivo que importa o electron-updater (Decisão 104). Configura o updater para consultar sozinho e baixar e
// instalar só por pedido, aponta o feed (Decisão 105: token nas opções, nunca no ambiente) e traduz o que ele faz para
// o `Atualizador` do serviço. O diário (`atualizacao.log`, S3) recebe tudo o que o updater escreve, já sem token.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { autoUpdater } from 'electron-updater'
import { type ServicoDaVersao, lerServicoDaVersao } from './antes'
import type { FeedResolvido } from './config'
import { semToken } from './motivos'
import type { Atualizador } from './servico'

export const ARQUIVO_DO_DIARIO = 'atualizacao.log'
const LIMITE_DO_DIARIO = 1024 * 1024

/** Diário em arquivo, para diagnosticar no app instalado (que não tem console). Passa de 1 MB: o antigo vira `.1`. */
export function criarDiario(arquivo: string, tokens: readonly (string | null | undefined)[] = []): (linha: string) => void {
  return (linha) => {
    try {
      mkdirSync(dirname(arquivo), { recursive: true })
      if (existsSync(arquivo) && statSync(arquivo).size > LIMITE_DO_DIARIO) renameSync(arquivo, `${arquivo}.1`)
      appendFileSync(arquivo, `${new Date().toISOString()} ${semToken(linha, tokens).replace(/\r?\n/g, '\n    ')}\n`)
    } catch {
      // O diário é ajuda, não requisito: um disco cheio não derruba a atualização.
    }
  }
}

type FeedConsultavel = Extract<FeedResolvido, { tipo: 'github' | 'local' }>

/**
 * Feed local (Decisão 113): o provedor `generic` aceita no `latest.yml` um `url` absoluto, que levaria o download para
 * fora do 127.0.0.1. Todo arquivo da versão tem de estar no mesmo endereço do feed (revisão da U3, achado 8).
 */
function conferirArquivosDoFeedLocal(info: { path?: string; files?: { url: string }[] }, base: string): void {
  const origem = new URL(base).origin
  for (const u of [...(info.files ?? []).map((f) => f.url), info.path].filter((x): x is string => typeof x === 'string' && x !== '')) {
    let alvo: string
    try {
      alvo = new URL(u, base).origin
    } catch {
      alvo = ''
    }
    if (alvo !== origem) throw new Error(`o latest.yml aponta o instalador para fora do feed local (${u}); só ${origem} vale`)
  }
}

/** Configura o autoUpdater do electron-updater e o devolve como `Atualizador`. Só com um feed que permite consultar. */
export function criarUpdater(feed: FeedConsultavel, diario: (linha: string) => void): Atualizador {
  const tokens = feed.tipo === 'github' ? [feed.token] : []
  const escrever = (nivel: string) => (m: unknown) => diario(`updater ${nivel}: ${semToken(m instanceof Error ? (m.stack ?? m.message) : String(m), tokens)}`)
  autoUpdater.logger = { info: escrever('info'), warn: escrever('aviso'), error: escrever('erro'), debug: () => undefined }
  // D-007: baixa no clique. M7: "Sair", "Reiniciar o Houdini" e o Windows desligando nunca instalam.
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  // YAGNI do brainstorm; no provedor privado o .blockmap não se deriva do endereço da API (Decisão 104).
  autoUpdater.disableDifferentialDownload = true
  autoUpdater.disableWebInstaller = true
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false
  // Sem `private`: o updater não lê GH_TOKEN/GITHUB_TOKEN do ambiente (providerFactory.js:24); com o token nas opções,
  // usa o provedor privado, que fala com api.github.com e manda o token só no cabeçalho.
  autoUpdater.setFeedURL(feed.tipo === 'local' ? { provider: 'generic', url: feed.url } : { provider: 'github', owner: feed.dono, repo: feed.repo, token: feed.token })
  diario(`updater: feed ${feed.tipo === 'local' ? `local ${feed.url}` : `github ${feed.dono}/${feed.repo}`}`)

  // Sem ouvinte, um 'error' emitido pelo updater derrubaria o processo principal. As falhas chegam pelas promessas.
  autoUpdater.on('error', (erro) => diario(`updater evento de erro: ${semToken(String((erro as Error)?.message ?? erro), tokens)}`))
  let achada: string | null = null
  /** O serviço de terminais que a versão achada traz (`vendor` do latest.yml, U4); nulo quando a release não diz. */
  let servicoDaAchada: ServicoDaVersao | null = null
  let arquivo: string | null = null
  autoUpdater.on('update-downloaded', (evento) => {
    arquivo = evento.downloadedFile
  })

  return {
    async consultar() {
      // Uma consulta que falha (rede, 401) não apaga o que se sabia da versão achada: o updater também segue com a
      // informação da consulta anterior (AppUpdater.doCheckForUpdates só a troca no sucesso), e o aviso antes de
      // instalar continua sabendo o serviço que ela traz (revisão da U4, achado 4).
      const r = await autoUpdater.checkForUpdates()
      achada = null
      servicoDaAchada = null
      if (!r) throw new Error('o updater não está ativo neste app')
      if (feed.tipo === 'local') conferirArquivosDoFeedLocal(r.updateInfo, feed.url)
      achada = r.isUpdateAvailable ? r.updateInfo.version : null
      servicoDaAchada = achada ? lerServicoDaVersao((r.updateInfo as { vendor?: unknown }).vendor) : null
      if (achada) diario(`updater: a ${achada} traz o serviço de terminais ${servicoDaAchada ? `${servicoDaAchada.protocolo}/${servicoDaAchada.geracao}` : '(a release não diz)'}`)
      return achada
    },
    async baixar() {
      const versao = achada
      if (!versao) throw new Error('nenhuma versão achada para baixar; procure de novo')
      const arquivos = await autoUpdater.downloadUpdate()
      arquivo = arquivos.find((a) => /\.exe$/i.test(a)) ?? arquivos[0] ?? arquivo
      return versao
    },
    instaladorExiste: () => Boolean(arquivo && existsSync(arquivo)),
    servicoDaVersao: () => servicoDaAchada,
    /**
     * Silencioso e reabre (P11; NsisUpdater.js:107-113): dispara o instalador e agenda o `app.quit()`. Falso se não
     * disparou: o updater emite `error` durante a chamada (BaseUpdater.js:50-53) e desliga a marca de chamado (:24-26).
     */
    instalar(): boolean {
      let falhou = false
      const aoErrar = () => {
        falhou = true
      }
      autoUpdater.on('error', aoErrar)
      try {
        autoUpdater.quitAndInstall(true, true)
      } catch (erro) {
        falhou = true
        diario(`updater: quitAndInstall lançou: ${semToken((erro as Error).message, tokens)}`)
      } finally {
        autoUpdater.removeListener('error', aoErrar)
      }
      const chamado = (autoUpdater as unknown as { quitAndInstallCalled?: boolean }).quitAndInstallCalled
      return !falhou && chamado !== false
    },
    aoProgresso(ouvinte) {
      const repassar = (p: { percent: number }) => ouvinte(p.percent)
      autoUpdater.on('download-progress', repassar)
      return () => {
        autoUpdater.removeListener('download-progress', repassar)
      }
    }
  }
}
