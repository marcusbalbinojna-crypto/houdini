// Segundo plano (Decisão 18, M4): fechar a janela esconde o app; os terminais seguem. O ícone perto do relógio
// reabre a janela. A saída passa por `saida.ts` (Decisão 96, D-006 opção a): "Sair" encerra os terminais, e pergunta
// antes se há agente trabalhando; "Reiniciar o Houdini" fecha e reabre o app mantendo os terminais do serviço.
// "Terminais no serviço" (S2) troca onde os terminais novos rodam, sem editar arquivo. A atualização (U3, Decisão 110)
// usa o mesmo caminho do "Reiniciar o Houdini", com o instalador no lugar do relançamento.
import { join } from 'node:path'
import { type BrowserWindow, Menu, Notification, Tray, app, dialog, nativeImage } from 'electron'
import type { OndeRodam } from './preferencias'
import type { DepoisDeSair, ModoDeSaida } from './saida'

export type DepsDaBandeja = {
  janela(): BrowserWindow | null
  /** Agentes trabalhando agora nos terminais do app. */
  trabalhando(): number
  /** Agentes trabalhando em terminais de dentro do app (modo "app"): morrem num reinício. */
  trabalhandoDentroDoApp(): number
  /** O caminho único de saída (`saida.ts`). Falso quando o Marcus desistiu e o app não sai. */
  sair(modo: ModoDeSaida, depois?: DepoisDeSair): Promise<boolean>
  abrir(): void
  /** Onde os terminais novos rodam (preferência). */
  ondeRodam(): OndeRodam
  trocarOndeRodam(ondeRodam: OndeRodam): void
  /** Procura o serviço de terminais de novo e refaz a conferência (depois de "Deixar" numa caixa dele). */
  conferirServico(): void
  /** Modo escritório (Decisão 131): desligado por padrão; ligado só por este menu. */
  escritorioLigado(): boolean
  trocarEscritorio(ligado: boolean): void
  /** "Abrir com o Windows" das Tarefas (T7): só no app instalado; marcado enquanto o Marcus não desmarcar. */
  abrirComOWindows?(): { disponivel: boolean; marcado: boolean }
  trocarAbrirComOWindows?(marcado: boolean): void
  /**
   * Computer use (DESIGN_COMPUTER_USE_NO_APP, C10): o "Parar o computer use" de todas as sessões, inclusive as que
   * abrirem depois, até o "Retomar". Ausente: o menu não mostra o item.
   */
  computerParado?(): boolean
  mudarPararTudo?(parado: boolean): void
  /**
   * Os cartões "Permitir *X* nesta conversa?" abertos (C5), na lista de pendências do menu: o clique abre a conversa
   * dona do cartão. Ausente: o menu não mostra a lista.
   */
  cartoesDoComputer?(): { id: string; nome: string; quem: string; dona: string | null }[]
  abrirCartao?(dona: string | null): void
}

export function criarBandeja(deps: DepsDaBandeja) {
  let saindo = false
  let avisouSegundoPlano = false
  const icone = nativeImage.createFromPath(join(app.getAppPath(), 'resources', 'icone.png'))
  const iconeNormal = icone.isEmpty() ? nativeImage.createEmpty() : icone.resize({ width: 16, height: 16 })
  const bandeja = new Tray(iconeNormal)
  // A versão do build (M1): a mesma da faixa de cima.
  const dica = `Houdini v${app.getVersion()}`
  bandeja.setToolTip(dica)
  // Computer use (C12): o ícone com o ponto laranja enquanto uma sessão usa o mouse e o teclado reais.
  let iconeEmUso: Electron.NativeImage | null = null
  let emUsoAgora: string | null = null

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
    if (!(await deps.sair('encerrar'))) saindo = false
  }

  /**
   * A pergunta do "Reiniciar o Houdini" (D-006 opção a): os terminais de dentro do app (modo "app") morrem e voltam por
   * --resume, parados; com agente trabalhando neles, pergunta antes. Verdadeiro para seguir. (O clique de atualizar tem
   * a pergunta dele, `atualizacao/antes.ts`, U4.)
   */
  async function confirmarReinicio(): Promise<boolean> {
    const dentro = deps.trabalhandoDentroDoApp()
    if (dentro <= 0) return true
    return confirmar({
      type: 'warning',
      buttons: ['Reiniciar mesmo assim', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      title: 'Houdini',
      message: `${dentro} ${dentro === 1 ? 'agente está trabalhando' : 'agentes estão trabalhando'} em terminais de dentro do app.`,
      detail: 'Os terminais de dentro do app (fora do serviço) não sobrevivem ao reinício: os agentes deles param e voltam por --resume, parados. Os do serviço seguem trabalhando.'
    })
  }

  /**
   * "Reiniciar o Houdini": fecha e reabre mantendo os terminais do serviço (D-006 opção a). Com `instalar` (U3), sai
   * do mesmo jeito e dispara o instalador no lugar do relançamento. `jaConfirmado`: quem chamou já fez a pergunta (o
   * clique de atualizar sempre faz a dele antes).
   * Falso quando o Marcus desistiu ou o instalador não disparou: o app segue aberto, e a janela volta a esconder ao fechar.
   */
  async function reiniciar(depois: DepoisDeSair = 'reabrir', jaConfirmado = false): Promise<boolean> {
    if (!jaConfirmado && !(await confirmarReinicio())) return false
    saindo = true
    if (await deps.sair('manter', depois)) return true
    saindo = false
    return false
  }

  /** T7: com uma Tarefa ativa o Houdini abre no login, na bandeja; desmarcar tira, mesmo com Tarefas novas. */
  function itemDoLogin(s: { disponivel: boolean; marcado: boolean }): Electron.MenuItemConstructorOptions {
    return {
      label: s.disponivel ? 'Abrir com o Windows' : 'Abrir com o Windows (só no app instalado)',
      type: 'checkbox',
      checked: s.marcado,
      enabled: s.disponivel,
      toolTip: 'Marcado: com uma Tarefa ativa, o Houdini abre no login do Windows, na bandeja, e as Tarefas rodam no horário.',
      click: (item) => {
        deps.trocarAbrirComOWindows?.(item.checked)
        montarMenu()
      }
    }
  }

  /** As pendências do computer use (C5): cada cartão aberto, com o clique que leva à conversa dele. */
  function cartoesNoMenu(): Electron.MenuItemConstructorOptions[] {
    const cartoes = deps.cartoesDoComputer?.() ?? []
    if (!cartoes.length) return []
    return [
      ...cartoes.slice(0, 8).map((c) => ({
        label: `Permitir ${c.nome} nesta conversa?`.slice(0, 80),
        toolTip: `Pedido por ${c.quem}. Abra a conversa para Permitir, Sempre permitir ou Negar.`,
        click: () => deps.abrirCartao?.(c.dona)
      })),
      { type: 'separator' as const }
    ]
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
        {
          label: 'Modo escritório',
          type: 'checkbox',
          checked: deps.escritorioLigado(),
          toolTip: 'Ligado: o Houdini pergunta o nome da pessoa, cria a pasta dela e oferece "Novo projeto". Desligado: tudo como antes; nada é apagado.',
          click: (item) => {
            deps.trocarEscritorio(item.checked)
            montarMenu()
          }
        },
        ...(deps.abrirComOWindows ? [itemDoLogin(deps.abrirComOWindows())] : []),
        ...cartoesNoMenu(),
        ...(deps.computerParado && deps.mudarPararTudo
          ? [
              {
                label: deps.computerParado() ? 'Retomar o computer use' : 'Parar o computer use',
                toolTip: 'Parar: nenhuma sessão controla apps até você retomar. Vale também para as sessões que abrirem depois.',
                click: () => {
                  deps.mudarPararTudo?.(!deps.computerParado?.())
                  montarMenu()
                }
              },
              { type: 'separator' as const }
            ]
          : []),
        { label: 'Conferir o serviço de terminais', click: () => deps.conferirServico() },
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
    /**
     * Computer use (C12): `quem` usa o mouse e o teclado reais agora (nulo: ninguém). O ícone ganha o ponto laranja
     * e a dica diz quem é.
     */
    emUso(quem: string | null): void {
      if (quem === emUsoAgora) return
      emUsoAgora = quem
      if (quem) {
        if (!iconeEmUso) {
          const doArquivo = nativeImage.createFromPath(join(app.getAppPath(), 'resources', 'icone-em-uso.ico'))
          iconeEmUso = doArquivo.isEmpty() ? iconeNormal : doArquivo.resize({ width: 16, height: 16 })
        }
        bandeja.setImage(iconeEmUso)
        bandeja.setToolTip(`${dica} · ${quem} está usando o mouse e o teclado`.slice(0, 127))
      } else {
        bandeja.setImage(iconeNormal)
        bandeja.setToolTip(dica)
      }
    },
    /** O app está saindo por outro caminho (fim do processo, captura de teste): a janela pode fechar. */
    marcarSaida(): void {
      saindo = true
    },
    saindo: (): boolean => saindo,
    destruir: () => bandeja.destroy()
  }
}
