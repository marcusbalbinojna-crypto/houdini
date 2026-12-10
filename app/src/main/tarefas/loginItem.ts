// "Abrir com o Windows" (T7, Decisão 140): o Houdini abre no login, na bandeja (`--na-bandeja`), quando há pelo menos
// uma Tarefa ativa e o Marcus não desmarcou. Só no app instalado. Sem Tarefa ativa, o app tira só o registro dele
// (com o `--na-bandeja`), nunca o que o Marcus tenha feito fora do app.

/** O `app` do Electron, só no que o login item usa (injetado nos testes). */
export type ApiDoLogin = {
  setLoginItemSettings(s: { openAtLogin: boolean; path: string; args: string[]; name: string }): void
  getLoginItemSettings(o: { path: string; args: string[] }): { openAtLogin: boolean; launchItems?: { name: string; scope: string }[] }
}

export const ARGUMENTO_DA_BANDEJA = '--na-bandeja'
export const NOME_NO_REGISTRO = 'Houdini'
export const SO_NO_INSTALADO = 'só no app instalado'
export const AVISO_DESLIGADO = 'As Tarefas só rodam com o Houdini aberto; abrir com o Windows está desligado'

/** A preferência `abrirComOWindows`: nulo é automático (segue as Tarefas ativas); falso, o Marcus desmarcou. */
export type PreferenciaDoLogin = null | false

export type DepsDoLogin = {
  api: ApiDoLogin
  empacotado: boolean
  /** O executável do app (`process.execPath`). */
  caminho: string
  preferencia(): PreferenciaDoLogin
  existeTarefaAtiva(): boolean
  log?: (mensagem: string) => void
}

export type SituacaoDoLogin = {
  /** Só no app instalado. */
  disponivel: boolean
  /** A marca do item da bandeja: o Marcus não desmarcou. */
  marcado: boolean
  /** O registro do Windows está (ou fica) ligado agora. */
  ligado: boolean
  /** Por que está indisponível, ou o aviso da tela Tarefas quando desmarcado; nulo sem nada a dizer. */
  motivo: string | null
}

export function criarLoginItem(deps: DepsDoLogin) {
  const log = deps.log ?? (() => undefined)
  const alvo = { path: deps.caminho, args: [ARGUMENTO_DA_BANDEJA] }
  let ligado = false

  /**
   * M7: no Windows, o `openAtLogin` do Electron lê só o valor com o nome do AppUserModelId (`browser_win.cc`), e não o
   * "Houdini" que o `set` grava e apaga; com ele, desmarcar nunca tirava a entrada. Vale o `launchItems` (os valores do
   * Run com este executável), pelo mesmo nome e no usuário.
   */
  function lerAtual(): boolean {
    try {
      const r = deps.api.getLoginItemSettings(alvo)
      if (Array.isArray(r.launchItems)) return r.launchItems.some((i) => i.name === NOME_NO_REGISTRO && i.scope === 'user')
      return r.openAtLogin
    } catch {
      return false
    }
  }

  /** Recalcula e grava, a cada mudança nas Tarefas e na preferência. No dev, nada é gravado. */
  function atualizar(): void {
    if (!deps.empacotado) return
    const queremos = deps.existeTarefaAtiva() && deps.preferencia() !== false
    const atual = lerAtual()
    ligado = queremos
    if (queremos === atual) return
    try {
      deps.api.setLoginItemSettings({ openAtLogin: queremos, ...alvo, name: NOME_NO_REGISTRO })
      log(`abrir com o Windows: ${queremos ? 'ligado' : 'desligado'}`)
    } catch (erro) {
      log(`abrir com o Windows: não consegui ${queremos ? 'ligar' : 'desligar'} (${(erro as Error).message})`)
    }
  }

  return {
    atualizar,
    situacao(): SituacaoDoLogin {
      if (!deps.empacotado) return { disponivel: false, marcado: false, ligado: false, motivo: SO_NO_INSTALADO }
      const marcado = deps.preferencia() !== false
      return { disponivel: true, marcado, ligado, motivo: marcado ? null : AVISO_DESLIGADO }
    }
  }
}

export type LoginItem = ReturnType<typeof criarLoginItem>
