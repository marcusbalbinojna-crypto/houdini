import { describe, expect, it } from 'vitest'
import type { ComandoCurto } from '../comandoCurto'
import { LEITURA_DO_PATH, atualizarPathDoRegistro, expandirVariaveis, juntarPath, partesDaLeitura } from './pathDoWindows'

describe('PATH do registro', () => {
  it('separa máquina e usuário na saída da leitura', () => {
    expect(partesDaLeitura('C:\\Windows;C:\\Git\\cmd\r\n--orq-path--\r\nC:\\u\\.local\\bin;C:\\u\\npm\r\n')).toEqual({ maquina: 'C:\\Windows;C:\\Git\\cmd', usuario: 'C:\\u\\.local\\bin;C:\\u\\npm' })
    // Usuário sem PATH próprio: a linha vem vazia.
    expect(partesDaLeitura('C:\\Windows\n--orq-path--\n\n')).toEqual({ maquina: 'C:\\Windows', usuario: '' })
    expect(partesDaLeitura('erro')).toBeNull()
  })

  it('expande o %VAR% que sobrou, sem diferença de maiúsculas; desconhecida fica', () => {
    expect(expandirVariaveis('%USERPROFILE%\\bin;%SystemRoot%;%NAO_TEM%', { UserProfile: 'C:\\u', SYSTEMROOT: 'C:\\Windows' })).toBe('C:\\u\\bin;C:\\Windows;%NAO_TEM%')
  })

  it('máquina, usuário e o que só o processo tinha, sem repetir', () => {
    const junto = juntarPath('C:\\Windows;C:\\Program Files\\nodejs\\', 'C:\\u\\.local\\bin;c:/windows', 'C:\\repo\\node_modules\\.bin;C:\\Windows\\;C:\\u\\.local\\bin')
    expect(junto).toBe('C:\\Windows;C:\\Program Files\\nodejs\\;C:\\u\\.local\\bin;C:\\repo\\node_modules\\.bin')
  })

  it('põe o PATH novo no ambiente, na chave que ele já usa', async () => {
    const chamadas: string[][] = []
    const comando: ComandoCurto = async (exe, args) => {
      chamadas.push([exe, ...args])
      return { codigo: 0, saida: 'C:\\Windows;C:\\Program Files\\Git\\cmd\r\n--orq-path--\r\n%USERPROFILE%\\.local\\bin\r\n', erro: '', estourou: false }
    }
    const env: NodeJS.ProcessEnv = { Path: 'C:\\Windows', USERPROFILE: 'C:\\u' }
    expect(await atualizarPathDoRegistro(comando, 'ps.exe', env)).toBe(true)
    expect(env.Path).toBe('C:\\Windows;C:\\Program Files\\Git\\cmd;C:\\u\\.local\\bin')
    expect(Object.keys(env).filter((k) => k.toUpperCase() === 'PATH')).toEqual(['Path'])
    expect(chamadas[0]).toEqual(['ps.exe', '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', LEITURA_DO_PATH])
  })

  it('leitura que falhou deixa o PATH como estava', async () => {
    const env: NodeJS.ProcessEnv = { PATH: 'C:\\x' }
    const falha: ComandoCurto = async () => ({ codigo: 1, saida: '', erro: 'negado', estourou: false })
    expect(await atualizarPathDoRegistro(falha, 'ps.exe', env)).toBe(false)
    const semSeparador: ComandoCurto = async () => ({ codigo: 0, saida: 'lixo', erro: '', estourou: false })
    expect(await atualizarPathDoRegistro(semSeparador, 'ps.exe', env)).toBe(false)
    expect(env.PATH).toBe('C:\\x')
  })
})
