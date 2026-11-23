import { describe, expect, it } from 'vitest'
import { caminhoParaDigitar, teclaDeColarImagem, textoDeCaminhos, textoDoOsc52 } from '@shared/areaDeTransferencia'

const b64 = (texto: string) => Buffer.from(texto, 'utf8').toString('base64')

describe('caminhos colados ou soltos', () => {
  it('põe entre aspas só o caminho com espaço', () => {
    expect(caminhoParaDigitar('C:\\a\\foto.png')).toBe('C:\\a\\foto.png')
    expect(caminhoParaDigitar('C:\\a\\relatório final.pdf')).toBe('"C:\\a\\relatório final.pdf"')
  })

  it('junta os caminhos com espaço e termina com espaço', () => {
    expect(textoDeCaminhos(['C:\\x\\relatório final.pdf', 'C:\\x\\foto.png'])).toBe('"C:\\x\\relatório final.pdf" C:\\x\\foto.png ')
  })

  it('descarta caminhos vazios (arquivo sem lugar no disco)', () => {
    expect(textoDeCaminhos(['', 'C:\\x\\a.txt', '  '])).toBe('C:\\x\\a.txt ')
    expect(textoDeCaminhos(['', ''])).toBe('')
    expect(textoDeCaminhos([])).toBe('')
  })
})

describe('tecla de colar imagem', () => {
  it('Claude Code usa Alt+V e Codex usa Ctrl+V', () => {
    expect(teclaDeColarImagem('claude')).toBe('\x1bv')
    expect(teclaDeColarImagem('Claude')).toBe('\x1bv')
    expect(teclaDeColarImagem('codex')).toBe('\x16')
  })

  it('agente desconhecido não tem tecla', () => {
    expect(teclaDeColarImagem('gemini')).toBeNull()
    expect(teclaDeColarImagem(undefined)).toBeNull()
    expect(teclaDeColarImagem('')).toBeNull()
  })
})

describe('OSC 52 do agente', () => {
  it('lê o texto que o Claude Code manda copiar', () => {
    expect(textoDoOsc52(`c;${b64('Crunched fo')}`)).toBe('Crunched fo')
  })

  it('aceita acentos, várias linhas e seleção vazia', () => {
    expect(textoDoOsc52(`;${b64('ação\nlinha 2')}`)).toBe('ação\nlinha 2')
    expect(textoDoOsc52(`pc;${b64('x')}`)).toBe('x')
  })

  it('ignora consulta, vazio, base64 inválido e bytes que não são UTF-8', () => {
    expect(textoDoOsc52('c;?')).toBeNull()
    expect(textoDoOsc52('c;')).toBeNull()
    expect(textoDoOsc52('semponto')).toBeNull()
    expect(textoDoOsc52('c;@@@')).toBeNull()
    expect(textoDoOsc52(`c;${Buffer.from([0xff, 0xfe, 0xfd]).toString('base64')}`)).toBeNull()
    expect(textoDoOsc52(`x;${b64('a')}`)).toBeNull()
  })

  it('recusa texto acima do limite', () => {
    expect(textoDoOsc52(`c;${b64('a'.repeat(1024 * 1024 + 10))}`)).toBeNull()
    expect(textoDoOsc52(`c;${b64('a'.repeat(1000))}`)).toHaveLength(1000)
  })
})
