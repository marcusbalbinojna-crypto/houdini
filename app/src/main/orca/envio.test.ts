import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Projeto, Sessao } from '@shared/protocolo'
import { assinaturaDaTela, lerMenu } from '@shared/menu'
import type { Cli } from './cli'
import {
  Recusa,
  enviarAvisoFixo,
  enviarMensagem,
  gravarImagem,
  novaConversa,
  pedidoDeAbertura,
  podeEnviar,
  responderPedido,
  sequenciaDaTecla,
  textoComAnexos,
  validarAnexos
} from './envio'

const sessao = (mudanca: Partial<Sessao> = {}): Sessao => ({
  id: 's1', origem: 'orca', papelNoApp: null, encerrada: false, claudeSessionId: null, estadoAproximado: false,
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

/** Tela sem pedido, como o Orca devolve com `--screen`. */
const telaLivre = { terminal: { tail: ['● Pronto.', '────────', '❯ ', '────────'], source: 'screen' } }
const telaComMenu = { terminal: { tail: ['Qual cor?', '❯ 1. Azul', '  2. Verde', 'Enter to select · ↑/↓ to navigate · Esc to cancel'], source: 'screen' } }
const enviosDe = (chamadas: string[][]) => chamadas.filter((c) => c[1] === 'send')

describe('enviarMensagem', () => {
  it('confere a tela, envia o texto com Enter e espera o turno começar quando a sessão está parada', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telaLivre : { send: { accepted: true, prompt: { stages: ['input_accepted', 'turn_started'] } } }))
    await expect(enviarMensagem(cli, sessao(), 'olá', [])).resolves.toEqual({ situacao: 'entregue', motivo: null })
    expect(chamadas[0].slice(0, 2)).toEqual(['terminal', 'read'])
    expect(enviosDe(chamadas)).toEqual([['terminal', 'send', '--terminal', 'term_1', '--text=olá', '--enter', '--wait-submit', '3']])
  })

  it('texto que começa com "--" vai inteiro como valor de --text, não como opção', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telaLivre : { send: { accepted: true, prompt: { stages: ['turn_started'] } } }))
    await enviarMensagem(cli, sessao(), '--help', [])
    expect(enviosDe(chamadas)[0][4]).toBe('--text=--help')
  })

  it('para sessão trabalhando, não espera e avisa que ficou na fila', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telaLivre : { send: { accepted: true, prompt: { stages: ['input_accepted'] } } }))
    await expect(enviarMensagem(cli, sessao({ estado: 'working' }), 'corrija o rumo', [])).resolves.toEqual({ situacao: 'na-fila', motivo: null })
    expect(enviosDe(chamadas)[0]).not.toContain('--wait-submit')
  })

  it('não envia se a tela mostra um pedido aberto, mesmo com a lista dizendo "trabalhando" (I3)', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telaComMenu : { send: { accepted: true } }))
    const r = await enviarMensagem(cli, sessao({ estado: 'working' }), 'pare', [])
    expect(r.situacao).toBe('nao-entregue')
    expect(r.motivo).toContain('pedido')
    expect(enviosDe(chamadas)).toHaveLength(0)
  })

  it('não envia se a tela não pôde ser lida como desenhada', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? { terminal: { tail: ['x'], source: 'screen-unavailable' } } : { send: { accepted: true } }))
    expect((await enviarMensagem(cli, sessao(), 'oi', [])).situacao).toBe('nao-entregue')
    expect(enviosDe(chamadas)).toHaveLength(0)
  })

  it('não chama o CLI quando a sessão está num pedido', async () => {
    const { cli, chamadas } = falso(() => ({}))
    const r = await enviarMensagem(cli, sessao({ estado: 'waiting' }), 'x', [])
    expect(r.situacao).toBe('nao-entregue')
    expect(chamadas).toHaveLength(0)
  })

  it('recusa do terminal e erro do CLI viram não entregue, nunca sucesso', async () => {
    const recusou = falso((args) => (args[1] === 'read' ? telaLivre : { send: { accepted: false } }))
    expect((await enviarMensagem(recusou.cli, sessao(), 'x', [])).situacao).toBe('nao-entregue')
    const caiu = falso((args) => (args[1] === 'read' ? telaLivre : new Error('o Orca não respondeu')))
    expect(await enviarMensagem(caiu.cli, sessao(), 'x', [])).toEqual({ situacao: 'nao-entregue', motivo: 'o Orca não respondeu' })
  })

  it('anexos entram como caminhos no fim do texto, um por linha', async () => {
    const pasta = pastaTemporaria()
    const imagem = gravarImagem('print.png', 'image/png', new Uint8Array([1, 2, 3]), pasta)
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telaLivre : { send: { accepted: true, prompt: { stages: ['turn_started'] } } }))
    await enviarMensagem(cli, sessao(), 'veja a tela', [imagem])
    expect(enviosDe(chamadas)[0][4]).toBe(`--text=veja a tela\n${imagem}`)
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
  const menu = (marcada: 1 | 2) => ({ terminal: { tail: ['Qual cor?', `${marcada === 1 ? '❯' : ' '} 1. Azul`, `${marcada === 2 ? '❯' : ' '} 2. Verde`], source: 'screen' } })
  const vazio = { terminal: { tail: ['● Verde', '❯ '], source: 'screen' } }
  const assinaturaDoMenu = lerMenu(menu(1).terminal.tail)!.assinatura

  it('envia só o dígito quando o menu fecha sozinho', async () => {
    const telas = [menu(1), vazio]
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telas.shift() : { send: { accepted: true } }))
    const r = await responderPedido(cli, sessao({ estado: 'waiting' }), '2', assinaturaDoMenu, 0)
    expect(r.ok).toBe(true)
    expect(enviosDe(chamadas)).toEqual([['terminal', 'send', '--terminal', 'term_1', '--text=2']])
    expect(r.pedido?.menu).toBeNull()
  })

  it('envia Enter quando o mesmo menu continua aberto depois do dígito', async () => {
    const telas = [menu(1), menu(2), vazio]
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telas.shift() : { send: { accepted: true } }))
    await responderPedido(cli, sessao({ estado: 'blocked' }), '2', assinaturaDoMenu, 0)
    expect(enviosDe(chamadas).map((c) => c[4])).toEqual(['--text=2', '--text=\r'])
  })

  it('não envia nada sem assinatura, ou se a tela não é a que o Marcus viu (I1)', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? menu(1) : { send: { accepted: true } }))
    expect((await responderPedido(cli, sessao({ estado: 'waiting' }), '1', 'outra-assinatura', 0)).ok).toBe(false)
    expect((await responderPedido(cli, sessao({ estado: 'waiting' }), '1', null, 0)).ok).toBe(false)
    expect(enviosDe(chamadas)).toHaveLength(0)
  })

  it('tecla crua exige a assinatura da tela crua; outra tela, outro pedido, nada sai', async () => {
    const crua = { terminal: { tail: ['Algo que o app não entende', '[s/N]'], source: 'screen' } }
    const outra = { terminal: { tail: ['Outro pedido', '[s/N]'], source: 'screen' } }
    const telas = [outra]
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? (telas.shift() ?? crua) : { send: { accepted: true } }))
    const assinaturaCrua = assinaturaDaTela(crua.terminal.tail)
    expect((await responderPedido(cli, sessao({ estado: 'waiting' }), 'enter', assinaturaCrua, 0)).ok).toBe(false)
    expect(enviosDe(chamadas)).toHaveLength(0)
    expect((await responderPedido(cli, sessao({ estado: 'waiting' }), 'enter', assinaturaCrua, 0)).ok).toBe(true)
    expect(enviosDe(chamadas).map((c) => c[4])).toEqual(['--text=\r'])
  })

  it('com a tela indisponível, não envia tecla nem Enter automático (I2)', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? { terminal: { tail: menu(1).terminal.tail, source: 'screen-unavailable' } } : { send: { accepted: true } }))
    const r = await responderPedido(cli, sessao({ estado: 'waiting' }), '1', assinaturaDoMenu, 0)
    expect(r.ok).toBe(false)
    expect(enviosDe(chamadas)).toHaveLength(0)
  })

  it('tecla recusada pelo terminal não conta como resposta', async () => {
    const { cli } = falso((args) => (args[1] === 'read' ? menu(1) : { send: { accepted: false } }))
    expect((await responderPedido(cli, sessao({ estado: 'waiting' }), '1', assinaturaDoMenu, 0)).ok).toBe(false)
  })

  it('não responde sessão que não está esperando, e só aceita teclas conhecidas', async () => {
    const { cli, chamadas } = falso(() => ({}))
    expect((await responderPedido(cli, sessao({ estado: 'done' }), '1', 'x', 0)).ok).toBe(false)
    expect(chamadas).toHaveLength(0)
    await expect(responderPedido(cli, sessao({ estado: 'waiting' }), 'rm', 'x', 0)).rejects.toThrow(Recusa)
    expect(sequenciaDaTecla('esc')).toBe('\x1b')
    expect(sequenciaDaTecla('7')).toBe('7')
    expect(() => sequenciaDaTecla('0')).toThrow(Recusa)
  })
})

describe('aviso fixo', () => {
  it('só vai para sessão parada e sem pedido na tela', async () => {
    const { cli, chamadas } = falso((args) => (args[1] === 'read' ? telaLivre : { send: { accepted: true } }))
    await expect(enviarAvisoFixo(cli, sessao({ estado: 'working' }), 'aviso')).rejects.toThrow(Recusa)
    await expect(enviarAvisoFixo(cli, sessao({ estado: 'waiting' }), 'aviso')).rejects.toThrow(Recusa)
    expect(chamadas).toHaveLength(0)
    await enviarAvisoFixo(cli, sessao(), 'aviso')
    expect(enviosDe(chamadas)).toEqual([['terminal', 'send', '--terminal', 'term_1', '--text=aviso', '--enter']])
    const comMenu = falso((args) => (args[1] === 'read' ? telaComMenu : { send: { accepted: true } }))
    await expect(enviarAvisoFixo(comMenu.cli, sessao(), 'aviso')).rejects.toThrow(Recusa)
    expect(enviosDe(comMenu.chamadas)).toHaveLength(0)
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

  it('com anexo: copia para a pasta da conversa e lista o caminho da cópia na seção Anexos', async () => {
    const caminho = pastaTemporaria()
    const imagem = gravarImagem('print.png', 'image/png', new Uint8Array([7, 8]), pastaTemporaria())
    const { cli } = falso(() => ({ outcome: { kind: 'terminal', handle: 'term_novo', paneKey: 'tab:leaf' } }))
    const { conversa } = await novaConversa(cli, { id: 'r1', nome: 'p', caminho }, 'Corrigir o menu', [imagem])
    const pasta = join(caminho, '.claude', 'orq', 'conversas')
    const copia = join(pasta, conversa, 'anexos', `1-${basename(imagem)}`)
    expect(readFileSync(copia)).toEqual(Buffer.from([7, 8]))
    expect(readFileSync(join(pasta, `${conversa}.md`), 'utf8')).toBe(`# Pedido do Marcus\n\nCorrigir o menu\n\n## Anexos\n\n- ${copia.replace(/\\/g, '/')}\n`)
  })

  it('só com o print, sem texto: aceita e o pedido fica só com a seção Anexos', async () => {
    const caminho = pastaTemporaria()
    const imagem = gravarImagem('print.png', 'image/png', new Uint8Array([9]), pastaTemporaria())
    const { cli, chamadas } = falso(() => ({ outcome: { kind: 'terminal', handle: 'term_novo', paneKey: 'tab:leaf' } }))
    const { conversa } = await novaConversa(cli, { id: 'r1', nome: 'p', caminho }, '', [imagem])
    const pasta = join(caminho, '.claude', 'orq', 'conversas')
    const copia = join(pasta, conversa, 'anexos', `1-${basename(imagem)}`)
    expect(readFileSync(copia)).toEqual(Buffer.from([9]))
    expect(readFileSync(join(pasta, `${conversa}.md`), 'utf8')).toBe(`# Pedido do Marcus\n\n## Anexos\n\n- ${copia.replace(/\\/g, '/')}\n`)
    expect(chamadas).toHaveLength(1)
  })

  it('anexo relativo ou inexistente é recusado e nada é gravado nem aberto', async () => {
    const caminho = pastaTemporaria()
    const { cli, chamadas } = falso(() => ({}))
    const projeto: Projeto = { id: 'r1', nome: 'p', caminho }
    await expect(novaConversa(cli, projeto, 'x', ['relativo.png'])).rejects.toThrow(Recusa)
    await expect(novaConversa(cli, projeto, 'x', [join(caminho, 'nao-existe.png')])).rejects.toThrow(Recusa)
    expect(chamadas).toHaveLength(0)
    expect(existsSync(join(caminho, '.claude'))).toBe(false)
  })
})

describe('pedidoDeAbertura', () => {
  const projeto: Projeto = { id: 'r1', nome: 'p', caminho: 'C:\\Projetos\\p' }

  it('sem branch: a linha de sempre, com o pedido relativo à pasta do projeto', () => {
    expect(pedidoDeAbertura('C-abc123', projeto)).toBe(
      'Use a skill orq. Conversa C-abc123. Projeto em C:/Projetos/p. Leia o pedido do Marcus em .claude/orq/conversas/C-abc123.md e siga a skill.'
    )
  })

  it('com branch: "Projeto em" continua a pasta principal; diz a worktree, a branch e a base, e o pedido vai com caminho completo', () => {
    const texto = pedidoDeAbertura('C-abc123', projeto, { branch: 'orq/conversa/C-abc123', worktree: 'C:\\Projetos\\p\\.claude\\worktrees\\conversa-C-abc123', branchBase: 'main' })
    expect(texto).toContain('Projeto em C:/Projetos/p.')
    expect(texto).toContain('worktree C:/Projetos/p/.claude/worktrees/conversa-C-abc123')
    expect(texto).toContain('branch orq/conversa/C-abc123')
    expect(texto).toContain('branch base main')
    expect(texto).toContain('C:/Projetos/p/.claude/orq/conversas/C-abc123.md')
  })

  it('com modo de gasto: a frase logo antes de "Leia o pedido", com e sem branch (AT-G03, AT-G05)', () => {
    expect(pedidoDeAbertura('C-abc123', projeto, null, 'economico')).toBe(
      'Use a skill orq. Conversa C-abc123. Projeto em C:/Projetos/p. Modo de gasto: Econômico (gasto=economico). Leia o pedido do Marcus em .claude/orq/conversas/C-abc123.md e siga a skill.'
    )
    const naBranch = { branch: 'orq/conversa/C-abc123', worktree: 'C:\\Projetos\\p\\.claude\\worktrees\\conversa-C-abc123', branchBase: 'main' }
    const comBranch = pedidoDeAbertura('C-abc123', projeto, naBranch, 'maximo')
    expect(comBranch).toContain('Modo de gasto: Máximo (gasto=maximo). Leia o pedido do Marcus em C:/Projetos/p/.claude/orq/conversas/C-abc123.md')
    expect(comBranch.indexOf('branch base main')).toBeLessThan(comBranch.indexOf('Modo de gasto'))
    // Sem modo, byte a byte a linha de sempre (M12).
    expect(pedidoDeAbertura('C-abc123', projeto, naBranch, null)).toBe(pedidoDeAbertura('C-abc123', projeto, naBranch))
  })

  it('com o Modo OpenCode: a frase dele logo depois da do gasto, antes de "Leia o pedido"; desligado, nada muda', () => {
    expect(pedidoDeAbertura('C-abc123', projeto, null, 'economico', true)).toBe(
      'Use a skill orq. Conversa C-abc123. Projeto em C:/Projetos/p. Modo de gasto: Econômico (gasto=economico). Modo OpenCode: ligado (opencode=true). Leia o pedido do Marcus em .claude/orq/conversas/C-abc123.md e siga a skill.'
    )
    const naBranch = { branch: 'orq/conversa/C-abc123', worktree: 'C:\\Projetos\\p\\.claude\\worktrees\\conversa-C-abc123', branchBase: 'main' }
    expect(pedidoDeAbertura('C-abc123', projeto, naBranch, 'padrao', true)).toContain('Modo de gasto: Padrão (gasto=padrao). Modo OpenCode: ligado (opencode=true). Leia o pedido do Marcus em C:/Projetos/p/')
    expect(pedidoDeAbertura('C-abc123', projeto, naBranch, 'padrao', false)).toBe(pedidoDeAbertura('C-abc123', projeto, naBranch, 'padrao'))
  })
})
