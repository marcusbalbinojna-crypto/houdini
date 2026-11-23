// Regras puras da área de transferência do terminal do app (fatia 1 da etapa 2): o que colar, como entregar e o que
// o agente pede para copiar. Sem DOM nem Electron, para valer igual na tela e nos testes.

/** Maior texto que um agente pode mandar copiar por OSC 52 (o Windows Terminal também limita). */
export const LIMITE_DO_OSC52 = 1024 * 1024

/** Caminho com espaço vai entre aspas, para o agente ler como um argumento só. */
export const caminhoParaDigitar = (caminho: string): string => (/\s/.test(caminho) ? `"${caminho}"` : caminho)

/**
 * Caminhos de arquivos colados ou soltos, como o Windows Terminal entrega: separados por espaço, com espaço no fim
 * para o Marcus seguir digitando. Vazios são descartados; sem nenhum, devolve texto vazio.
 */
export function textoDeCaminhos(caminhos: readonly string[]): string {
  const validos = caminhos.filter((c) => c && c.trim())
  return validos.length ? `${validos.map(caminhoParaDigitar).join(' ')} ` : ''
}

/**
 * Tecla com que o agente lê a imagem da área de transferência sozinho e a anexa. No Windows o Claude Code usa
 * Alt+V (ESC v); o Codex, Ctrl+V. Outro agente: nulo (quem chama grava a imagem e cola o caminho).
 */
export function teclaDeColarImagem(agente: string | null | undefined): string | null {
  const nome = String(agente ?? '').toLowerCase()
  if (nome.startsWith('claude')) return '\x1bv'
  if (nome.startsWith('codex')) return '\x16'
  return null
}

/**
 * Corpo de um OSC 52 (`<seleções>;<base64>`) que o agente manda para copiar texto, como o Claude Code faz ao
 * selecionar com o mouse. Devolve o texto a copiar, ou nulo para consulta (`?`), base64 inválido, vazio ou grande demais.
 */
export function textoDoOsc52(corpo: string): string | null {
  const ponto = corpo.indexOf(';')
  if (ponto < 0) return null
  const selecoes = corpo.slice(0, ponto)
  const dados = corpo.slice(ponto + 1).replace(/\s+/g, '')
  if (!/^[cpqs0-7]*$/.test(selecoes)) return null
  if (!dados || dados === '?' || dados.length > (LIMITE_DO_OSC52 * 4) / 3 + 4) return null
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(dados)) return null
  try {
    const binario = atob(dados)
    const bytes = Uint8Array.from(binario, (c) => c.charCodeAt(0))
    const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return texto.length ? texto : null
  } catch {
    return null
  }
}
