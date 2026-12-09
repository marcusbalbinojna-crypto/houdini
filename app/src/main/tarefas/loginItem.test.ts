import { describe, expect, it } from 'vitest'
import { ARGUMENTO_DA_BANDEJA, AVISO_DESLIGADO, type ApiDoLogin, NOME_NO_REGISTRO, type PreferenciaDoLogin, SO_NO_INSTALADO, criarLoginItem } from './loginItem'

const EXE = 'C:\\Users\\x\\AppData\\Local\\Programs\\Houdini\\Houdini.exe'

/** O registro do Windows de mentira: uma entrada por (caminho, argumentos). */
function apiFalsa() {
  const registro = new Map<string, boolean>()
  const chamadas: Parameters<ApiDoLogin['setLoginItemSettings']>[0][] = []
  const chave = (path: string, args: string[]) => `${path}|${args.join(' ')}`
  const api: ApiDoLogin = {
    setLoginItemSettings: (s) => {
      chamadas.push(s)
      registro.set(chave(s.path, s.args), s.openAtLogin)
    },
    getLoginItemSettings: (o) => ({ openAtLogin: registro.get(chave(o.path, o.args)) ?? false })
  }
  return { api, chamadas, registro, chave }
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
    const { api, chamadas, registro, chave } = apiFalsa()
    // O Marcus pôs o Houdini no login por fora, sem o --na-bandeja.
    registro.set(chave(EXE, []), true)
    const login = criarLoginItem({ api, empacotado: true, caminho: EXE, preferencia: () => null, existeTarefaAtiva: () => false })
    login.atualizar()
    expect(chamadas).toEqual([])
    expect(registro.get(chave(EXE, []))).toBe(true)
  })

  it('no dev, nada é gravado e a opção fica indisponível', () => {
    const { api, chamadas } = apiFalsa()
    const login = criarLoginItem({ api, empacotado: false, caminho: EXE, preferencia: () => null, existeTarefaAtiva: () => true })
    login.atualizar()
    expect(chamadas).toEqual([])
    expect(login.situacao()).toEqual({ disponivel: false, marcado: false, ligado: false, motivo: SO_NO_INSTALADO })
  })
})
