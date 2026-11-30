// Lê o pedido que o Claude Code desenha na tela: a pergunta e as opções numeradas ("❯ 1. Yes", "  2. No").
// Sem bloco reconhecido devolve null, e o cartão mostra as linhas cruas com botões de tecla.
import type { Menu, OpcaoDeMenu } from './protocolo'

const OPCAO = /^\s*(?:[❯›>]\s*)?(\d)\.\s+(.+?)\s*$/
/** Linha horizontal do Claude Code: separa a pergunta das opções e fecha a caixa do campo de entrada. */
export const REGUA = /^\s*[─━═-]{8,}\s*$/
const RODAPE = /(Enter to (select|confirm)|Esc to (cancel|exit)|↑\/↓ to navigate)/i

type Achado = { tecla: number; rotulo: string; linha: number }

/** O último bloco numerado 1, 2, 3... da tela. Listas numeradas da conversa, mais acima, ficam de fora. */
function ultimoBloco(linhas: string[]): Achado[] | null {
  const achados: Achado[] = []
  linhas.forEach((texto, linha) => {
    const achado = OPCAO.exec(texto)
    if (achado) achados.push({ tecla: Number(achado[1]), rotulo: achado[2], linha })
  })
  for (let inicio = achados.length - 1; inicio >= 0; inicio -= 1) {
    if (achados[inicio].tecla !== 1) continue
    const bloco = [achados[inicio]]
    for (let i = inicio + 1; i < achados.length && achados[i].tecla === bloco.length + 1; i += 1) bloco.push(achados[i])
    if (bloco.length >= 2) return bloco
  }
  return null
}

/** Linhas entre a régua (ou o começo da caixa) e a primeira opção. */
function perguntaAntes(linhas: string[], primeira: number): string {
  const trecho: string[] = []
  for (let i = primeira - 1; i >= 0 && trecho.length < 8; i -= 1) {
    if (REGUA.test(linhas[i])) break
    trecho.unshift(linhas[i])
  }
  return trecho
    .map((l) => l.replace(/^[\s│|☐☒✔]+/, '').replace(/[\s│|]+$/, ''))
    .filter((l) => /\p{L}|\d/u.test(l))
    .join('\n')
}

/** Assinatura curta do menu: muda quando a pergunta ou as opções mudam. */
export function assinaturaDe(pergunta: string, opcoes: Pick<OpcaoDeMenu, 'tecla' | 'rotulo'>[]): string {
  return resumo(`${pergunta}\u0000${opcoes.map((o) => `${o.tecla}.${o.rotulo}`).join('\u0000')}`)
}

/** Assinatura da tela crua, para quando o menu não foi reconhecido: muda com qualquer linha. */
export const assinaturaDaTela = (linhas: string[]): string => resumo(linhas.map((l) => l.trimEnd()).join('\n'))

/** Título e botões da caixa de permissão do OpenCode (V2 2.4.3): "△ Permission required" e "Allow once   Always allow   Reject". */
const TITULO_DA_PERMISSAO = /Permission required/
const BOTOES_DA_PERMISSAO = /Allow once\s+Always allow\s+Reject/

/**
 * A caixa de permissão do OpenCode está aberta: o título e, abaixo dele, a linha dos três botões, nas últimas linhas
 * com texto. Não tem número nem o rodapé do Claude Code; um Enter ali aprovaria o comando com o botão em foco.
 */
function permissaoDoOpencode(finais: string[]): boolean {
  const titulo = finais.findLastIndex((l) => TITULO_DA_PERMISSAO.test(l))
  return titulo >= 0 && finais.slice(titulo + 1).some((l) => BOTOES_DA_PERMISSAO.test(l))
}

/** A seta de seleção do Claude Code numa opção numerada ("❯ 1. Yes"); sem TERM ela vira ">" ou "›". */
const CURSOR_NA_OPCAO = /^\s*[❯›>]\s*\d+\.\s+\S/
/** Linha que começa com o marcador do campo de entrada (ou da seta), com ou sem texto. */
const MARCADOR = /^\s*[❯›>]/

/**
 * Há um pedido aberto na tela? O Claude Code desenha o rodapé "Enter to select · Esc to cancel" embaixo de
 * menus e pedidos de permissão, com a seta de seleção numa das opções acima dele. Com isso na tela, um Enter vindo
 * de uma mensagem confirmaria a opção destacada. Só o rodapé não basta: uma resposta que cita esse texto, ou uma
 * lista numerada "1. ... 2. ..." da conversa, não é pedido. Campo de entrada desenhado depois do rodapé também não.
 */
export function menuAberto(linhas: string[]): boolean {
  const finais = linhas.filter((l) => l.trim()).slice(-15)
  if (permissaoDoOpencode(finais)) return true
  let rodape = -1
  for (let i = finais.length - 1; i >= Math.max(0, finais.length - 5); i -= 1) {
    if (RODAPE.test(finais[i])) {
      rodape = i
      break
    }
  }
  if (rodape < 0) return false
  if (finais.slice(rodape + 1).some((l) => MARCADOR.test(l) && !CURSOR_NA_OPCAO.test(l))) return false
  if (finais.slice(0, rodape).some((l) => CURSOR_NA_OPCAO.test(l))) return true
  // Diálogo de opções sem número (o "Teach auto mode", com "↑/↓ to navigate · Space to toggle · Esc to cancel"):
  // a seta numa linha da caixa, abaixo da última régua e não logo depois dela (ali seria o campo de entrada). Sem
  // isto, a linha da seta era lida como o campo, e o texto da opção como rascunho do Marcus.
  let regua = -1
  for (let i = rodape - 1; i >= 0; i -= 1) {
    if (REGUA.test(finais[i])) {
      regua = i
      break
    }
  }
  return regua >= 0 && finais.slice(regua + 2, rodape).some((l) => MARCADOR.test(l))
}

function resumo(texto: string): string {
  let hash = 2166136261
  for (let i = 0; i < texto.length; i += 1) {
    hash ^= texto.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function lerMenu(linhas: string[]): Menu | null {
  const bloco = ultimoBloco(linhas)
  if (!bloco) return null
  const opcoes: OpcaoDeMenu[] = bloco.map((achado, i) => {
    const fim = i + 1 < bloco.length ? bloco[i + 1].linha : Math.min(linhas.length, achado.linha + 3)
    const detalhe = linhas
      .slice(achado.linha + 1, fim)
      .filter((l) => !REGUA.test(l) && !RODAPE.test(l) && /\p{L}/u.test(l))
      .map((l) => l.trim())
      .join(' ')
    return { tecla: String(achado.tecla), rotulo: achado.rotulo.replace(/^[❯›>]\s*/, ''), detalhe }
  })
  const pergunta = perguntaAntes(linhas, bloco[0].linha)
  return { pergunta, opcoes, assinatura: assinaturaDe(pergunta, opcoes) }
}
