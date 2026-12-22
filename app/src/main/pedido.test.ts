import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Projeto } from '@shared/protocolo'
import { gravarImagem, gravarPedido, pedidoDeAbertura, textoComAnexos, validarAnexos, validarPedido } from './pedido'
import { Recusa } from './recusa'

const pastas: string[] = []
const pastaTemporaria = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-app-teste-'))
  pastas.push(p)
  return p
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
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

describe('validarPedido e gravarPedido', () => {
  it('pedido vazio é recusado e nada é gravado', () => {
    const caminho = pastaTemporaria()
    expect(() => gravarPedido(caminho, 'C-abc123', validarPedido('   '))).toThrow(Recusa)
    expect(existsSync(join(caminho, '.claude'))).toBe(false)
  })

  it('com anexo: copia para a pasta da conversa e lista o caminho da cópia na seção Anexos', () => {
    const caminho = pastaTemporaria()
    const imagem = gravarImagem('print.png', 'image/png', new Uint8Array([7, 8]), pastaTemporaria())
    const arquivo = gravarPedido(caminho, 'C-abc123', validarPedido('Corrigir o menu', [imagem]))
    const pasta = join(caminho, '.claude', 'orq', 'conversas')
    const copia = join(pasta, 'C-abc123', 'anexos', `1-${basename(imagem)}`)
    expect(arquivo).toBe(join(pasta, 'C-abc123.md'))
    expect(readFileSync(copia)).toEqual(Buffer.from([7, 8]))
    expect(readFileSync(arquivo, 'utf8')).toBe(`# Pedido do Marcus\n\nCorrigir o menu\n\n## Anexos\n\n- ${copia.replace(/\\/g, '/')}\n`)
  })

  it('só com o print, sem texto: aceita e o pedido fica só com a seção Anexos', () => {
    const caminho = pastaTemporaria()
    const imagem = gravarImagem('print.png', 'image/png', new Uint8Array([9]), pastaTemporaria())
    const arquivo = gravarPedido(caminho, 'C-abc123', validarPedido('', [imagem]))
    const copia = join(caminho, '.claude', 'orq', 'conversas', 'C-abc123', 'anexos', `1-${basename(imagem)}`)
    expect(readFileSync(copia)).toEqual(Buffer.from([9]))
    expect(readFileSync(arquivo, 'utf8')).toBe(`# Pedido do Marcus\n\n## Anexos\n\n- ${copia.replace(/\\/g, '/')}\n`)
  })

  it('anexo relativo ou inexistente é recusado e nada é gravado', () => {
    const caminho = pastaTemporaria()
    expect(() => gravarPedido(caminho, 'C-abc123', validarPedido('x', ['relativo.png']))).toThrow(Recusa)
    expect(() => gravarPedido(caminho, 'C-abc123', validarPedido('x', [join(caminho, 'nao-existe.png')]))).toThrow(Recusa)
    expect(existsSync(join(caminho, '.claude'))).toBe(false)
  })
})
