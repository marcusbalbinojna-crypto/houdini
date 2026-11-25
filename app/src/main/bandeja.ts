// Segundo plano (Decisão 18, M4): fechar a janela esconde o app; os terminais seguem. O ícone perto do relógio
// reabre a janela. A saída passa por `saida.ts` (Decisão 96, D-006 opção a): "Sair" encerra os terminais, e pergunta
// antes se há agente trabalhando; "Reiniciar o Houdini" fecha e reabre o app mantendo os terminais do serviço.
// "Terminais no serviço" (S2) troca onde os terminais novos rodam, sem editar arquivo.
import { join } from 'node:path'
import { type BrowserWindow, Menu, Notification, Tray, app, dialog, nativeImage } from 'electron'
import type { OndeRodam } from './preferencias'
import type { ModoDeSaida } from './saida'

export type DepsDaBandeja = {
  janela(): BrowserWindow | null
  /** Agentes trabalhando agora nos terminais do app. */
  trabalhando(): number
  /** O caminho único de saída (`saida.ts`). */
  sair(modo: ModoDeSaida, depois?: 'reabrir'): Promise<void>
  abrir(): void
  /** Onde os terminais novos rodam (preferência). */
  ondeRodam(): OndeRodam
  trocarOndeRodam(ondeRodam: OndeRodam): void
}

export function criarBandeja(deps: DepsDaBandeja) {
  let saindo = false
  let avisouSegundoPlano = false
  const icone = nativeImage.createFromPath(join(app.getAppPath(), 'resources', 'icone.png'))
  const bandeja = new Tray(icone.isEmpty() ? nativeImage.createEmpty() : icone.resize({ width: 16, height: 16 }))
  bandeja.setToolTip('Houdini')

  async function confirmar(opcoes: Electron.MessageBoxOptions): Promise<boolean> {
    const janela = deps.janela()
    const { response } = janela && !janela.isDestroyed() ? await dialog.showMessageBox(janela, opcoes) : await dialog.showMessageBox(opcoes)
    return response === 0
  }

  /** "Sair": encerra todos os terminais, do serviço e do app. */
  async function sair(): Promise<void> {
    const trabalhando = deps.trabalhando()
    if (trabalhando > 0) {
      const ok = await confirmar({
        type: 'warning',
        buttons: ['Sair e encerrar os agentes', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        title: 'Houdini',
        message: `${trabalhando} ${trabalhando === 1 ? 'agente está trabalhando' : 'agentes estão trabalhando'} nos terminais do app.`,
        detail: 'Sair encerra todos os terminais. As sessões ficam na lista e voltam sozinhas na próxima abertura, pelo --resume. Para fechar o app sem parar os agentes, use "Reiniciar o Houdini".'
      })
      if (!ok) return
    }
    saindo = true
    await deps.sair('encerrar')
  }

  /** "Reiniciar o Houdini": fecha e reabre mantendo os terminais do serviço (D-006 opção a). */
  async function reiniciar(): Promise<void> {
    saindo = true
    await deps.sair('manter', 'reabrir')
  }

  function montarMenu(): void {
    bandeja.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Abrir', click: () => deps.abrir() },
        { type: 'separator' },
        {
          label: 'Terminais no serviço',
          type: 'checkbox',
          checked: deps.ondeRodam() === 'servico',
          toolTip: 'Ligado: os terminais novos sobrevivem a reiniciar o app. Desligado: rodam dentro do app e morrem com ele.',
          click: (item) => {
            deps.trocarOndeRodam(item.checked ? 'servico' : 'app')
            montarMenu()
          }
        },
        { label: 'Reiniciar o Houdini', click: () => void reiniciar() },
        { type: 'separator' },
        { label: 'Sair', click: () => void sair() }
      ])
    )
  }
  montarMenu()
  bandeja.on('click', () => deps.abrir())

  return {
    /** Ligue no evento "close" da janela: esconde em vez de fechar, salvo quando o Marcus pediu para sair. */
    aoFecharJanela(evento: Electron.Event, janela: BrowserWindow): void {
      if (saindo) return
      evento.preventDefault()
      janela.hide()
      if (!avisouSegundoPlano && Notification.isSupported()) {
        avisouSegundoPlano = true
        new Notification({ title: 'O Houdini continua aberto', body: 'Os terminais seguem trabalhando. Use o ícone perto do relógio para abrir, reiniciar ou sair.', silent: true }).show()
      }
    },
    sair,
    reiniciar,
    /** A preferência mudou por outro caminho: a marca do menu acompanha. */
    atualizarMenu: montarMenu,
    /** O app está saindo por outro caminho (fim do processo, captura de teste): a janela pode fechar. */
    marcarSaida(): void {
      saindo = true
    },
    saindo: (): boolean => saindo,
    destruir: () => bandeja.destroy()
  }
}
