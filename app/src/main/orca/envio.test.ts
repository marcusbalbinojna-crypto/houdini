import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Projeto, Sessao } from '@shared/protocolo'
import type { Cli } from './cli'
import {
  Recusa,
  enviarAvisoFixo,
  enviarMensagem,
  gravarImagem,
  novaConversa,
  podeEnviar,
  responderPedido,
  sequenciaDaTecla,
  textoComAnexos,
  validarAnexos
} from './envio'

const sessao = (mudanca: Partial<Sessao> = {}): Sessao => ({
  id: 's1',
  agente: 'claude',
  tipo: 'terminal',
  estado: 'done',
  projetoId: 'r1',
  projeto: 'p',
  workspace: 'main',
  worktreeId: 'r1::C:/p',
  painel: 'tab:leaf',
  titulo: 't',
  ultimaMensagem: '',
  atualizadaEm: 0,
  desde: 0,
  terminal: 'term_1',
  aceitaEscrita: true,
  adormecida: false,
  fechada: false,
  vinculo: null,
  marca: null,
  pedido: null,
  ...mudanca
})

/** CLI falso: grava as chamadas e responde por uma função. */
function falso(responder: (args: string[]) => unknown) {
  const chamadas: string[][] = []
  const cli: Cli = async <T,>(args: string[]) => {
    chamadas.push(args)
    const r = responder(args)
    if (r instanceof Error) throw r
    return r as T
  }
  return { cli, chamadas }
}

const pastas: string[] = []
const pastaTemporaria = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-app-teste-'))
  pastas.push(p)
  return p
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

describe('podeEnviar (Decisão 6)', () => {
  it('parada envia; trabalhando envia na fila', () => {
    expect(podeEnviar(sessao())).toEqual({ ok: true, situacao: 'entregue' })
    expect(podeEnviar(sessao({ estado: 'working' }))).toEqual({ ok: true, situacao: 'na-fila' })
  })

  it('com pedido aberto, sem terminal, sem escrita ou chat: recusa com o motivo', () => {
    for (const s of [sessao({ estado: 'waiting' }), sessao({ estado: 'blocked' }), sessao({ terminal: null }), sessao({ aceitaEscrita: false }), sessao({ tipo: 'chat' })]) {
      const r = podeEnviar(s)
      expect(r.ok).toBe(false)
      expect(r.ok ? '' : r.motivo).not.toBe('')
    }
  })
})

describe('enviarMensagem', () => {
  it('envia texto com Enter e espera o turno começar quando a sessão está parada', async () => {
    const { cli, chamadas } = falso(() => ({ send: { accepted: true, prompt: { stages: ['input_accepted', 'turn_started'] } } }))
    await expect(enviarMensagem(cli, sessao(), 'olá', [])).resolves.toEqual({ situacao: 'entregue', motivo: null })
    expect(chamadas[0]).toEqual(['terminal', 'send', '--terminal', 'term_1', '--text', 'olá', '--enter', '--wait-submit', '3'])
  })

  it('para sessão trabalhando, não espera e avisa que ficou na fila', async () => {
    const { cli, chamadas } = falso(() => ({ send: { accepted: true, prompt: { stages: ['input_accepted'] } } }))
    await expect(enviarMensagem(cli, sessao({ estado: 'working' }), 'corrija o rumo', [])).resolves.toEqual({ situacao: 'na-fila', motivo: null })
    expect(chamadas[0]).not.toContain('--wait-submit')
  })

  it('não chama o CLI quando a sessão está num pedido', async () => {
    const { cli, chamadas } = falso(() => ({}))
    const r = await enviarMensagem(cli, sessao({ estado: 'waiting' }), 'x', [])
    expect(r.situacao).toBe('nao-entregue')
    expect(chamadas).toHaveLength(0)
  })

  it('recusa do terminal e erro do CLI viram não entregue, nunca sucesso', async () => {
    const recusou = falso(() => ({ send: { accepted: false } }))
    expect((await enviarMensagem(recusou.cli, sessao(), 'x', [])).situacao).toBe('nao-entregue')
    const caiu = falso(() => new Error('o Orca não respondeu'))
    expect(await enviarMensagem(caiu.cli, sessao(), 'x', [])).toEqual({ situacao: 'nao-entregue', motivo: 'o Orca não respondeu' })
  })

  it('anexos entram como caminhos no fim do texto, um por linha', async () => {
    const pasta = pastaTemporaria()
    const imagem = gravarImagem('print.png', 'image/png', new Uint8Array([1, 2, 3]), pasta)
    const { cli, chamadas } = falso(() => ({ send: { accepted: true, prompt: { stages: ['turn_started'] } } }))
    await enviarMensagem(cli, sessao(), 'veja a tela', [imagem])
    expect(chamadas[0][5]).toBe(`veja a tela\n${imagem}`)
  })
})

describe('anexos', () => {
  it('grava imagem colada só dos tipos aceitos', () => {
    const pasta = pastaTemporaria()
    const arquivo = gravarImagem('../../fora.png', 'image/png', new Uint8Array([9]), pasta)
    expect(arquivo.startsWith(pasta)).toBe(true)
    expect(readFileSync(arquivo)).toEqual(Buffer.from([9]))
    expect(() => gravarImagem('x.exe', 'application/x-msdownload', new Uint8Array([1]), pasta)).toThrow(Recusa)
    expect(() => gravarImagem('x.png', 'image/png', new Uint8Array(), pasta)).toThrow(Recusa)
  })

  it('valida caminhos: absolutos, existentes, sem quebra de linha', () => {
    const pasta = pastaTemporaria()
    const ok = gravarImagem('a.png', 'image/png', new Uint8Array([1]), pasta)
    expect(validarAnexos([ok])).toEqual([ok])
    expect(() => validarAnexos(['relativo.png'])).toThrow(Recusa)
    expect(() => validarAnexos([join(pasta, 'nao-existe.png')])).toThrow(Recusa)
    expect(() => validarAnexos([`${ok}\nrm -rf`])).toThrow(Recusa)
    expect(() => validarAnexos('x')).toThrow(Recusa)
    expect(textoComAnexos('  oi ', [])).toBe('oi')
    expect(textoComAnexos('', ['C:\\a.png'])).toBe('C:\\a.png')
  })
})

describe('responderPedido (Decisão 5)', () => {
  const menu = (marcada: 1 | 2) => ({ terminal: { tail: ['Qual cor?', `${marcada === 1 ? '❯' : ' '} 1. Azul`, `${marcada === 2 ? '❯' : ' '} 2. Verde`] } })
  const vazio = { terminal: { tail: ['● Verde', '❯ '] } }

  it('envia só o dígito quando o menu fecha sozinho', async () => {
    const telas = [menu(1), vazio, vazio]
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telas.shift() : { send: { accepted: true } }))
    const assinatura = (await import('@shared/menu')).lerMenu(menu(1).terminal.tail)!.assinatura
    const r = await responderPedido(cli, sessao({ estado: 'waiting' }), '2', assinatura, 0)
    expect(r.ok).toBe(true)
    const envios = chamadas.filter((c) => c[1] === 'send')
    expect(envios).toEqual([['terminal', 'send', '--terminal', 'term_1', '--text', '2']])
    expect(r.pedido?.menu).toBeNull()
  })

  it('envia Enter quando o mesmo menu continua aberto depois do dígito', async () => {
    const telas = [menu(1), menu(2), vazio]
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telas.shift() : { send: { accepted: true } }))
    await responderPedido(cli, sessao({ estado: 'blocked' }), '2', null, 0)
    expect(chamadas.filter((c) => c[1] === 'send').map((c) => c[5])).toEqual(['2', '\r'])
  })

  it('não envia nada se o menu na tela não é o que o Marcus viu', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? menu(1) : { send: { accepted: true } }))
    const r = await responderPedido(cli, sessao({ estado: 'waiting' }), '1', 'outra-assinatura', 0)
    expect(r.ok).toBe(false)
    expect(chamadas.some((c) => c[1] === 'send')).toBe(false)
  })

  it('não responde sessão que não está esperando, e só aceita teclas conhecidas', async () => {
    const { cli, chamadas } = falso(() => ({}))
    expect((await responderPedido(cli, sessao({ estado: 'done' }), '1', null, 0)).ok).toBe(false)
    expect(chamadas).toHaveLength(0)
    await expect(responderPedido(cli, sessao({ estado: 'waiting' }), 'rm', null, 0)).rejects.toThrow(Recusa)
    expect(sequenciaDaTecla('esc')).toBe('\x1b')
    expect(sequenciaDaTecla('7')).toBe('7')
    expect(() => sequenciaDaTecla('0')).toThrow(Recusa)
  })
})

describe('aviso fixo', () => {
  it('só vai para sessão parada', async () => {
    const { cli, chamadas } = falso(() => ({ send: { accepted: true } }))
    await expect(enviarAvisoFixo(cli, sessao({ estado: 'working' }), 'aviso')).rejects.toThrow(Recusa)
    await expect(enviarAvisoFixo(cli, sessao({ estado: 'waiting' }), 'aviso')).rejects.toThrow(Recusa)
    expect(chamadas).toHaveLength(0)
    await enviarAvisoFixo(cli, sessao(), 'aviso')
    expect(chamadas[0]).toEqual(['terminal', 'send', '--terminal', 'term_1', '--text', 'aviso', '--enter'])
  })
})

describe('novaConversa', () => {
  it('grava o pedido no projeto, abre o orquestrador com a linha fixa e guarda terminal e painel', async () => {
    const caminho = pastaTemporaria()
    const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
    const { cli, chamadas } = falso(() => ({ outcome: { kind: 'terminal', handle: 'term_novo', paneKey: 'tab:leaf' } }))
    const { conversa, terminal, painel } = await novaConversa(cli, projeto, 'Importar as notas do mês')
    expect(conversa).toMatch(/^C-[0-9a-f]{6}$/)
    expect([terminal, painel]).toEqual(['term_novo', 'tab:leaf'])
    const pasta = join(caminho, '.claude', 'orq', 'conversas')
    expect(readFileSync(join(pasta, `${conversa}.md`), 'utf8')).toContain('Importar as notas do mês')
    expect(JSON.parse(readFileSync(join(pasta, `${conversa}.json`), 'utf8'))).toMatchObject({ terminalId: 'term_novo', paneKey: 'tab:leaf', origem: 'app' })
    const args = chamadas[0]
    expect(args.slice(0, 8)).toEqual(['agent', 'launch', '--agent', 'claude', '--worktree', `path:${caminho}`, '--surface', 'terminal'])
    expect(args[9]).toContain(`Use a skill orq. Conversa ${conversa}.`)
    expect(args[9]).not.toContain('Importar as notas')
  })

  it('pedido vazio não abre nada', async () => {
    const caminho = pastaTemporaria()
    const { cli, chamadas } = falso(() => ({}))
    await expect(novaConversa(cli, { id: 'r1', nome: 'p', caminho }, '   ')).rejects.toThrow(Recusa)
    expect(chamadas).toHaveLength(0)
    expect(existsSync(join(caminho, '.claude'))).toBe(false)
  })
})
