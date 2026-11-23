// Segundo plano (Decisão 18, M4): fechar a janela esconde o app; os terminais seguem. O ícone perto do relógio
// reabre a janela. Só "Sair" encerra, e pergunta antes se há agente trabalhando.
import { join } from 'node:path'
import { type BrowserWindow, Menu, Notification, Tray, app, dialog, nativeImage } from 'electron'

export type DepsDaBandeja = {
  janela(): BrowserWindow | null
  /** Agentes trabalhando agora nos terminais do app. */
  trabalhando(): number
  /** Encerra os terminais e o canal antes de sair. */
  encerrar(): void
  abrir(): void
}

export function criarBandeja(deps: DepsDaBandeja) {
  let saindo = false
  let avisouSegundoPlano = false
  const icone = nativeImage.createFromPath(join(app.getAppPath(), 'resources', 'icone.png'))
  const bandeja = new Tray(icone.isEmpty() ? nativeImage.createEmpty() : icone.resize({ width: 16, height: 16 }))
  bandeja.setToolTip('Orquestrador')

  async function sair(): Promise<void> {
    const trabalhando = deps.trabalhando()
    if (trabalhando > 0) {
      const janela = deps.janela()
      const opcoes = {
        type: 'warning' as const,
        buttons: ['Sair e encerrar os agentes', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        title: 'Orquestrador',
        message: `${trabalhando} ${trabalhando === 1 ? 'agente está trabalhando' : 'agentes estão trabalhando'} nos terminais do app.`,
        detail: 'Sair encerra todos os terminais. As sessões ficam na lista como encerradas e podem ser retomadas depois.'
      }
      const { response } = janela && !janela.isDestroyed() ? await dialog.showMessageBox(janela, opcoes) : await dialog.showMessageBox(opcoes)
      if (response !== 0) return
    }
    saindo = true
    deps.encerrar()
    app.quit()
  }

  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir', click: () => deps.abrir() },
      { type: 'separator' },
      { label: 'Sair', click: () => void sair() }
    ])
  )
  bandeja.on('click', () => deps.abrir())

  return {
    /** Ligue no evento "close" da janela: esconde em vez de fechar, salvo quando o Marcus pediu para sair. */
    aoFecharJanela(evento: Electron.Event, janela: BrowserWindow): void {
      if (saindo) return
      evento.preventDefault()
      janela.hide()
      if (!avisouSegundoPlano && Notification.isSupported()) {
        avisouSegundoPlano = true
        new Notification({ title: 'O Orquestrador continua aberto', body: 'Os terminais seguem trabalhando. Use o ícone perto do relógio para abrir ou sair.', silent: true }).show()
      }
    },
    sair,
    /** O app está saindo por outro caminho (fim do processo, captura de teste): a janela pode fechar. */
    marcarSaida(): void {
      saindo = true
    },
    saindo: (): boolean => saindo,
    destruir: () => bandeja.destroy()
  }
}
