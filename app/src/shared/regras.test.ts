import { describe, expect, it } from 'vitest'
import type { Sessao, SituacaoDeRetomada } from './protocolo'
import { podeEnviarNoApp, textoParaOTerminal } from './regras'

type DoApp = Pick<Sessao, 'estado' | 'encerrada' | 'agente' | 'retomada'>
const viva = (mudanca: Partial<DoApp> = {}): DoApp => ({ estado: 'done', encerrada: false, agente: 'claude', retomada: null, ...mudanca })
const situacao = (tipo: SituacaoDeRetomada['tipo']): SituacaoDeRetomada => ({ tipo, texto: '', saida: null, desde: 0 })

describe('envio pelo chat da sessão do app', () => {
  it('parada entrega; trabalhando entra na fila do agente', () => {
    expect(podeEnviarNoApp(viva())).toEqual({ ok: true, situacao: 'entregue' })
    expect(podeEnviarNoApp(viva({ estado: 'working' }))).toEqual({ ok: true, situacao: 'na-fila' })
    // Reanexada sem ganchos: o terminal está vivo e aceita texto.
    expect(podeEnviarNoApp(viva({ retomada: situacao('sem-ligacao') })).ok).toBe(true)
  })

  it('desabilita com o motivo: encerrada, esperando no terminal, trazendo, em outro serviço, outro agente', () => {
    const motivo = (s: DoApp) => {
      const r = podeEnviarNoApp(s)
      return r.ok ? null : r.motivo
    }
    expect(motivo(viva({ encerrada: true }))).toMatch(/encerrada.*Retomar/)
    expect(motivo(viva({ estado: 'waiting' }))).toMatch(/esperando você no terminal/)
    expect(motivo(viva({ estado: 'blocked' }))).toMatch(/esperando você no terminal/)
    expect(motivo(viva({ encerrada: true, retomada: situacao('trazendo') }))).toMatch(/trazendo/)
    expect(motivo(viva({ encerrada: true, retomada: situacao('em-outro-servico') }))).toMatch(/outra versão/)
    expect(motivo(viva({ agente: 'codex' }))).toMatch(/Claude Code/)
  })
})

describe('texto do chat para o terminal', () => {
  it('uma linha vai digitada; várias linhas ou tab vão como colagem, para o Enter não sair no meio', () => {
    expect(textoParaOTerminal('  oi  ')).toBe('oi')
    expect(textoParaOTerminal('linha 1\r\nlinha 2')).toBe('\x1b[200~linha 1\nlinha 2\x1b[201~')
    expect(textoParaOTerminal('a\tb')).toBe('\x1b[200~a\tb\x1b[201~')
  })

  it('tira teclas de controle que mexeriam no terminal', () => {
    expect(textoParaOTerminal('oi\x1b[201~\x03\x7f fim')).toBe('oi[201~ fim')
  })
})
