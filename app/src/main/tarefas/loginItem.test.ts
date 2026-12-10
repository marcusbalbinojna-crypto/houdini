import { describe, expect, it } from 'vitest'
import { ARGUMENTO_DA_BANDEJA, AVISO_DESLIGADO, type ApiDoLogin, NOME_NO_REGISTRO, type PreferenciaDoLogin, SO_NO_INSTALADO, criarLoginItem } from './loginItem'

const EXE = 'C:\\Users\\x\\AppData\\Local\\Programs\\Houdini\\Houdini.exe'

const AUMID = 'com.squirrel.Houdini.Houdini'

/**
 * A chave Run do usuário de mentira, como o Electron 45 a trata no Windows (`browser_win.cc`, M7): o `set` grava e apaga
 * o valor com o `name` (ou o AppUserModelId sem ele); o `openAtLogin` do `get` lê só o valor do AppUserModelId; o
 * `launchItems` traz os valores com o mesmo executável, pelo nome.
 */
function apiFalsa() {
  const registro = new Map<string, string>()
  const chamadas: Parameters<ApiDoLogin['setLoginItemSettings']>[0][] = []
  const linha = (path: string, args: string[]) => [`"${path}"`, ...args].join(' ')
  const api: ApiDoLogin = {
    setLoginItemSettings: (s) => {
      chamadas.push(s)
      const nome = s.name || AUMID
      if (s.openAtLogin) registro.set(nome, linha(s.path, s.args))
      else registro.delete(nome)
    },
    getLoginItemSettings: (o) => ({
      openAtLogin: registro.get(AUMID) === linha(o.path, o.args),
      launchItems: [...registro].filter(([, v]) => v.toLowerCase().startsWith(`"${o.path.toLowerCase()}"`)).map(([name]) => ({ name, scope: 'user' }))
    })
  }
  return { api, chamadas, registro, linha }
}

describe('abrir com o Windows (T7, Decisão 140)', () => {
  it('liga com uma Tarefa ativa, minimizado na bandeja, com o nome Houdini no registro', () => {
    const { api, chamadas } = apiFalsa()
    let ativas = 1
    const login = criarLoginItem({ api, empacotado: true, caminho: EXE, preferencia: () => null, existeTarefaAtiva: () => ativas > 0 })
    login.atualizar()
    expect(chamadas).toEqual([{ openAtLogin: true, path: EXE, args: [ARGUMENTO_DA_BANDEJA], name: NOME_NO_REGISTRO }])
    expect(login.situacao()).toEqual({ disponivel: true, marcado: true, ligado: true, motivo: null })
    // Sem mudança, não grava de novo.
    login.atualizar()
    expect(chamadas).toHaveLength(1)
    // Apagou a última Tarefa ativa: desliga.
    ativas = 0
    login.atualizar()
    expect(chamadas.at(-1)).toMatchObject({ openAtLogin: false })
    expect(login.situacao().ligado).toBe(false)
  })

  it('M7: a entrada gravada com o nome Houdini é lida pelo mesmo nome; numa abertura seguinte, desmarcado, sai do registro', () => {
    const { api, chamadas, registro, linha } = apiFalsa()
    criarLoginItem({ api, empacotado: true, caminho: EXE, preferencia: () => null, existeTarefaAtiva: () => true }).atualizar()
    expect(registro.get(NOME_NO_REGISTRO)).toBe(linha(EXE, [ARGUMENTO_DA_BANDEJA]))
    // O openAtLogin do Electron não a enxerga (lê o valor do AppUserModelId).
    expect(api.getLoginItemSettings({ path: EXE, args: [ARGUMENTO_DA_BANDEJA] }).openAtLogin).toBe(false)
    // Reaberto com a mesma Tarefa ativa: não regrava.
    criarLoginItem({ api, empacotado: true, caminho: EXE, preferencia: () => null, existeTarefaAtiva: () => true }).atualizar()
    expect(chamadas).toHaveLength(1)
    // Reaberto depois de o Marcus desmarcar: a entrada sai.
    criarLoginItem({ api, empacotado: true, caminho: EXE, preferencia: () => false, existeTarefaAtiva: () => true }).atualizar()
    expect(chamadas.at(-1)).toMatchObject({ openAtLogin: false, name: NOME_NO_REGISTRO })
    expect(registro.has(NOME_NO_REGISTRO)).toBe(false)
  })

  it('respeita o "desmarcar" do Marcus, mesmo com Tarefas novas; marcar de novo volta ao automático', () => {
    const { api, chamadas } = apiFalsa()
    let preferencia: PreferenciaDoLogin = null
    const login = criarLoginItem({ api, empacotado: true, caminho: EXE, preferencia: () => preferencia, existeTarefaAtiva: () => true })
    login.atualizar()
    preferencia = false
    login.atualizar()
    expect(chamadas.at(-1)).toMatchObject({ openAtLogin: false })
    expect(login.situacao()).toEqual({ disponivel: true, marcado: false, ligado: false, motivo: AVISO_DESLIGADO })
    preferencia = null
    login.atualizar()
    expect(chamadas.at(-1)).toMatchObject({ openAtLogin: true })
  })

  it('sem Tarefa ativa, não mexe no registro que não é do app', () => {
    const { api, chamadas, registro, linha } = apiFalsa()
    // O Marcus pôs o Houdini no login por fora, sem o --na-bandeja (pelas Configurações, com o AppUserModelId).
    registro.set(AUMID, linha(EXE, []))
    const login = criarLoginItem({ api, empacotado: true, caminho: EXE, preferencia: () => null, existeTarefaAtiva: () => false })
    login.atualizar()
    expect(chamadas).toEqual([])
    expect(registro.get(AUMID)).toBe(linha(EXE, []))
  })

  it('no dev, nada é gravado e a opção fica indisponível', () => {
    const { api, chamadas } = apiFalsa()
    const login = criarLoginItem({ api, empacotado: false, caminho: EXE, preferencia: () => null, existeTarefaAtiva: () => true })
    login.atualizar()
    expect(chamadas).toEqual([])
    expect(login.situacao()).toEqual({ disponivel: false, marcado: false, ligado: false, motivo: SO_NO_INSTALADO })
  })
})
