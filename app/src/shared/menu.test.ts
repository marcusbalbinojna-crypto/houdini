import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assinaturaDaTela, lerMenu, menuAberto } from './menu'

const amostra = (nome: string): string[] =>
  JSON.parse(readFileSync(join(__dirname, '..', '..', 'test', 'amostras', nome), 'utf8')).result.terminal.tail

describe('lerMenu', () => {
  it('lê pergunta, opções e descrições de uma pergunta do agente (tela real do Claude Code 2.1)', () => {
    const menu = lerMenu(amostra('tela-menu.json'))
    expect(menu).not.toBeNull()
    expect(menu!.pergunta).toBe('Cor\nQual cor você prefere?')
    expect(menu!.opcoes.map((o) => [o.tecla, o.rotulo])).toEqual([
      ['1', 'Azul'],
      ['2', 'Verde'],
      ['3', 'Type something.'],
      ['4', 'Chat about this']
    ])
    expect(menu!.opcoes[0].detalhe).toBe('Escolher a cor azul.')
    expect(menu!.opcoes[3].detalhe).toBe('')
  })

  it('lê um pedido de permissão', () => {
    const menu = lerMenu(amostra('tela-permissao.json'))
    expect(menu?.opcoes.map((o) => o.tecla)).toEqual(['1', '2', '3'])
    expect(menu?.pergunta).toContain('Do you want to proceed?')
    expect(menu?.opcoes[1].rotulo).toContain("don't ask again")
  })

  it('ignora a lista numerada da conversa e fica com o menu de baixo', () => {
    const menu = lerMenu([
      '● Passos:',
      '  1. Ler o arquivo',
      '  2. Corrigir',
      '  3. Testar',
      '────────────',
      'Seguir?',
      '❯ 1. Sim',
      '  2. Não'
    ])
    expect(menu?.pergunta).toBe('Seguir?')
    expect(menu?.opcoes.map((o) => o.rotulo)).toEqual(['Sim', 'Não'])
  })

  it('sem bloco 1, 2... não inventa menu', () => {
    expect(lerMenu(['● Pronto.', '❯ '])).toBeNull()
    expect(lerMenu(['  2. solto', '  3. outro'])).toBeNull()
    expect(lerMenu(['❯ 1. só uma'])).toBeNull()
  })

  it('menuAberto reconhece o rodapé de menu e de permissão, e não a tela parada', () => {
    expect(menuAberto(amostra('tela-menu.json'))).toBe(true)
    expect(menuAberto(amostra('tela-permissao.json'))).toBe(true)
    expect(menuAberto(['● Passos:', '  1. Ler', '  2. Corrigir', '────', '❯ ', '────', '  ⏵⏵ bypass permissions on (shift+tab to cycle)'])).toBe(false)
  })

  it('menuAberto exige a seta de seleção numa opção: lista numerada da resposta citando o rodapé não é pedido', () => {
    // Worker parado cuja última resposta tem lista numerada e cita o rodapé de menu (T-9f262ff4).
    const resposta = ['● Opções:', '  1. Entregar com rascunho', '  2. Esperar a caixa vazia', '  O menu mostra "Enter to select · Esc to cancel".']
    expect(menuAberto([...resposta, '────', '❯ ', '────', '  ? for shortcuts'])).toBe(false)
    expect(menuAberto(resposta)).toBe(false)
    // Resposta que cita um menu inteiro, com seta, e o campo de entrada desenhado embaixo: também não.
    expect(menuAberto(['Qual cor?', '❯ 1. Azul', '  2. Verde', 'Enter to select · Esc to cancel', '────', '❯ ', '────'])).toBe(false)
    // O menu de verdade, com a seta em outra opção ou sem TERM (">").
    expect(menuAberto(['Qual cor?', '  1. Azul', '❯ 2. Verde', 'Enter to select · Esc to cancel'])).toBe(true)
    expect(menuAberto(['Do you want to proceed?', '> 1. Yes', '  2. No', '', 'Esc to cancel'])).toBe(true)
  })

  it('menuAberto reconhece o diálogo de opções sem número que o Claude Code abre sozinho depois de um turno', () => {
    // Tela real do Claude Code 2.1.332 (sonda da task aviso-de-worker-parado-nao-chega-ao-orquestrador): o "Teach auto
    // mode" na segunda etapa, com a seta numa opção sem número. Antes, a linha da seta era lida como o campo de entrada.
    const dialogo = [
      '❯ Responda apenas com a palavra ok 1.',
      '',
      '● ok',
      '',
      '✻ Crunched for 1s · done 13:08',
      '',
      '❯ /auto-mode-setup',
      '',
      '─'.repeat(120),
      '  Teach auto mode about your environment?',
      '',
      '  Claude Code reads this project, your recent Claude sessions, and optionally your shell history and other',
      '  repositories. Claude analyzes this data and customizes auto mode to make better decisions.',
      '',
      '    How you use Claude here     Mixed',
      '  ❯ Also scan shell history     on',
      '    Also scan your other repos  off',
      '',
      '    Continue',
      '',
      '  ↑/↓ to navigate · Space to toggle · Esc to cancel'
    ]
    expect(menuAberto(dialogo)).toBe(true)
    // O campo de entrada logo abaixo da régua, com o rodapé citado na resposta de cima, continua não sendo pedido.
    expect(menuAberto(['● O rodapé diz "↑/↓ to navigate · Esc to cancel".', '─'.repeat(120), '❯ ', '─'.repeat(120), '  Esc to cancel'])).toBe(false)
  })

  it('menuAberto reconhece a caixa de permissão do OpenCode (tela real do 2.4.3), e não as outras telas dele', () => {
    const telas = JSON.parse(readFileSync(join(__dirname, '..', 'main', 'terminais', '__fixtures__', 'opencode-telas.json'), 'utf8')) as Record<string, string[]>
    expect(menuAberto(telas.permissao)).toBe(true)
    for (const outra of ['parado', 'trabalhando', 'retomadaPresa']) expect(menuAberto(telas[outra])).toBe(false)
    // O título sem os botões abaixo (resposta que cita o texto) não é pedido; os botões sem o título também não.
    expect(menuAberto(['● A caixa diz "△ Permission required".', '  ┃  Ask anything…'])).toBe(false)
    expect(menuAberto(['  ┃   Allow once   Always allow   Reject', '  ┃  △ Permission required'])).toBe(false)
    // Sem número, nada de opções lidas: o cartão mostra a tela crua.
    expect(lerMenu(telas.permissao)).toBeNull()
  })

  it('a assinatura da tela crua muda com qualquer linha', () => {
    expect(assinaturaDaTela(['a', 'b'])).toBe(assinaturaDaTela(['a', 'b  ']))
    expect(assinaturaDaTela(['a', 'b'])).not.toBe(assinaturaDaTela(['a', 'c']))
  })

  it('a assinatura muda quando o menu muda e se repete quando é o mesmo', () => {
    const a = lerMenu(['Pergunta A', '❯ 1. Sim', '  2. Não'])
    const b = lerMenu(['Pergunta A', '  1. Sim', '❯ 2. Não'])
    const c = lerMenu(['Pergunta B', '❯ 1. Sim', '  2. Não'])
    expect(a?.assinatura).toBe(b?.assinatura)
    expect(a?.assinatura).not.toBe(c?.assinatura)
  })
})
