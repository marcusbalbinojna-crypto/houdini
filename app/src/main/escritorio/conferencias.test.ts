import { describe, expect, it } from 'vitest'
import type { SituacaoDaFerramenta } from '@shared/ferramentas'
import type { SaidaDoComando } from '../comandoCurto'
import {
  ARGUMENTOS_DO_HKLM,
  compararVersoes,
  conferirClaude,
  conferirConfiguracaoDoUsuario,
  descartesDoDoctor,
  interpretarHklm,
  juntarLinhaDoStatus,
  lerFontesDoStatus,
  regDoWindows
} from './conferencias'

const claude = (versao: string | null, instalada = true): SituacaoDaFerramenta => ({ id: 'claude', instalada, versao, caminho: instalada ? 'C:/u/.local/bin/claude.exe' : null })
const saida = (codigo: number | null, estourou = false): SaidaDoComando => ({ codigo, saida: '', erro: '', estourou })

describe('versão do Claude Code (M6 1, AT-U2-2)', () => {
  it('compara parte a parte, como número', () => {
    expect(compararVersoes('2.1.334', '2.1.314')).toBeGreaterThan(0)
    expect(compararVersoes('2.1.314', '2.1.314')).toBe(0)
    expect(compararVersoes('2.1.300', '2.1.314')).toBeLessThan(0)
    expect(compararVersoes('2.10.0', '2.9.999')).toBeGreaterThan(0)
    expect(compararVersoes('3', '2.1.314')).toBeGreaterThan(0)
    expect(compararVersoes('2.1', '2.1.0')).toBe(0)
  })

  it('ausente pede instalar; abaixo do mínimo ou sem versão, atualizar; a partir do mínimo, ok', () => {
    expect(conferirClaude(undefined)).toMatchObject({ id: 'claude', ok: false, impede: true, acao: 'instalar' })
    expect(conferirClaude(claude(null, false))).toMatchObject({ ok: false, impede: true, acao: 'instalar' })
    const antigo = conferirClaude(claude('2.1.300'))
    expect(antigo).toMatchObject({ ok: false, impede: true, acao: 'atualizar' })
    expect(antigo.motivo).toContain('2.1.300')
    expect(antigo.motivo).toContain('2.1.314')
    expect(conferirClaude(claude(null))).toMatchObject({ ok: false, impede: true, acao: 'atualizar' })
    expect(conferirClaude(claude('2.1.314'))).toEqual({ id: 'claude', ok: true, impede: false, motivo: null, acao: null })
    expect(conferirClaude(claude('2.1.334'))).toMatchObject({ ok: true })
  })
})

describe('política no registro (M6 2, AT-U2-3)', () => {
  it('reg query com a visão de 64 bits, só leitura, pelo reg.exe do System32', () => {
    expect(ARGUMENTOS_DO_HKLM).toEqual(['query', 'HKLM\\SOFTWARE\\Policies\\ClaudeCode', '/v', 'Settings', '/reg:64'])
    expect(regDoWindows({ SystemRoot: 'C:\\Windows' })).toMatch(/^C:[\\/]Windows[\\/]System32[\\/]reg\.exe$/)
    expect(regDoWindows({})).toMatch(/[\\/]System32[\\/]reg\.exe$/)
  })

  it('código 0 (o valor existe) impede citando o registro; 1 passa; outro ou estouro impede por não ter conferido', () => {
    const existe = interpretarHklm(saida(0))
    expect(existe).toMatchObject({ id: 'hklm', ok: false, impede: true, acao: null })
    expect(existe.motivo).toContain('HKLM\\SOFTWARE\\Policies\\ClaudeCode')
    expect(interpretarHklm(saida(1))).toEqual({ id: 'hklm', ok: true, impede: false, motivo: null, acao: null })
    expect(interpretarHklm(saida(5))).toMatchObject({ ok: false, impede: true })
    expect(interpretarHklm(saida(null))).toMatchObject({ ok: false, impede: true })
    expect(interpretarHklm(saida(1, true)).motivo).toMatch(/Não consegui conferir/)
  })
})

describe('additionalDirectories na configuração da pessoa (M6 3, AT-U2-4, Decisão 147)', () => {
  it('nas duas formas, não vazio: aviso que não impede, citando a chave', () => {
    const dentro = conferirConfiguracaoDoUsuario('{"permissions":{"additionalDirectories":["C:\\\\x"]}}')
    expect(dentro).toMatchObject({ id: 'configuracao-da-pessoa', ok: false, impede: false, acao: null })
    expect(dentro.motivo).toContain('permissions.additionalDirectories')
    expect(dentro.motivo).toContain('~/.claude/settings.json')
    const solta = conferirConfiguracaoDoUsuario('\uFEFF{"additionalDirectories":["D:\\\\y"]}')
    expect(solta.motivo).toContain('additionalDirectories')
    expect(solta.impede).toBe(false)
  })

  it('sem arquivo, JSON ilegível, lista vazia ou sem a chave: ok', () => {
    for (const texto of [null, '', '{', '[]', '{"permissions":{"additionalDirectories":[]}}', '{"model":"x"}']) {
      expect(conferirConfiguracaoDoUsuario(texto)).toEqual({ id: 'configuracao-da-pessoa', ok: true, impede: false, motivo: null, acao: null })
    }
  })
})

describe('a linha Setting sources do /status (M9, P-U9)', () => {
  const tela = (linha: string) => ['  Version: 2.1.334', `  ${linha}`, '  Model: x']

  it('drop-ins em qualquer forma vale; remote e HKLM sem drop-ins não', () => {
    expect(lerFontesDoStatus(tela('Setting sources: User settings, Enterprise managed settings (drop-ins)')).fonte).toBe('drop-ins')
    expect(lerFontesDoStatus(tela('Setting sources: Enterprise managed settings (file + drop-ins), User settings')).fonte).toBe('drop-ins')
    expect(lerFontesDoStatus(tela('Setting sources: Enterprise managed settings (remote + drop-ins, merged)')).fonte).toBe('drop-ins')
    expect(lerFontesDoStatus(tela('Setting sources: User settings, Enterprise managed settings (remote)')).fonte).toBe('remote')
    expect(lerFontesDoStatus(tela('Setting sources: Enterprise managed settings (remote + file, merged)')).fonte).toBe('remote')
    expect(lerFontesDoStatus(tela('Setting sources: Enterprise managed settings (HKLM)')).fonte).toBe('hklm')
  })

  it('outra fonte, sem fonte gerenciada ou sem a linha', () => {
    expect(lerFontesDoStatus(tela('Setting sources: Enterprise managed settings (HKCU)')).fonte).toBe('outra')
    expect(lerFontesDoStatus(tela('Setting sources: Enterprise managed settings (file)')).fonte).toBe('outra')
    const sem = lerFontesDoStatus(tela('Setting sources: User settings, Project local settings'))
    expect(sem).toEqual({ fonte: 'outra', linha: '  Setting sources: User settings, Project local settings' })
    expect(lerFontesDoStatus(['❯ ', 'qualquer coisa'])).toEqual({ fonte: 'ausente', linha: null })
  })

  it('a linha quebrada pela largura do terminal é juntada à seguinte', () => {
    const quebrada = ['  Setting sources: User settings, Project settings, Enterprise managed', '  settings (drop-ins)', '  Model: x']
    expect(lerFontesDoStatus(quebrada).fonte).toBe('outra')
    const junta = juntarLinhaDoStatus(quebrada)
    expect(junta).toEqual(['  Setting sources: User settings, Project settings, Enterprise managed settings (drop-ins)', '  Model: x'])
    expect(lerFontesDoStatus(junta).fonte).toBe('drop-ins')
    // A seguinte que é outro campo ("Model: x") não entra.
    expect(juntarLinhaDoStatus(tela('Setting sources: User settings'))).toEqual(tela('Setting sources: User settings'))
    expect(juntarLinhaDoStatus(['sem a linha'])).toEqual(['sem a linha'])
  })
})

describe('entradas descartadas no claude doctor', () => {
  it('pega as linhas de entrada descartada e deixa as que negam', () => {
    const texto = ['Settings', '  houdini.json: permissions.deny[3]: invalid rule "Read(" (dropped)', '  No invalid entries in user settings', '  0 skipped', 'ok'].join('\r\n')
    expect(descartesDoDoctor(texto)).toEqual(['houdini.json: permissions.deny[3]: invalid rule "Read(" (dropped)'])
    expect(descartesDoDoctor('')).toEqual([])
  })
})
