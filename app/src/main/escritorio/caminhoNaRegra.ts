// A forma de caminho das regras de permissão do Claude Code (Read, Edit) para um caminho do Windows. É o único ponto
// que decide essa forma (Decisão 135): o modelo de trava (U2) e as regras das outras pessoas (U3) passam por aqui.

/**
 * Caminho do Windows na forma das regras de permissão do Claude Code: `Z:\projetos\Ana` → `//z/projetos/Ana/`.
 * Sempre termina com `/`, para quem chama acrescentar `**`. U0: T1, formas 1 e 5 (R3, P-U3). A documentação
 * normaliza `C:\Users\alice` para `/c/Users/alice` e manda negar o `.env` com `//c/` seguido de `**` e `/.env`. Outra
 * forma na U0 muda só esta função.
 */
export function caminhoNaRegra(caminhoWindows: string): string {
  const m = /^([A-Za-z]):(?:[\\/](.*))?$/.exec(caminhoWindows)
  if (!m) throw new Error(`caminho sem letra de unidade: ${caminhoWindows}`)
  const resto = (m[2] ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  return `//${m[1].toLowerCase()}/${resto ? `${resto}/` : ''}`
}

/**
 * Arquivo do Windows na forma das regras: a pasta dele por `caminhoNaRegra` mais o nome, sem `/` no fim
 * (`C:\Users\alice\AppData\Roaming\orquestrador-app\orquestrador.json` →
 * `//c/Users/alice/AppData/Roaming/orquestrador-app/orquestrador.json`). Usada nas regras do computer use (Decisão 147).
 */
export function arquivoNaRegra(arquivoWindows: string): string {
  const m = /^(.*)[\\/]([^\\/]+)$/.exec(arquivoWindows)
  if (!m) throw new Error(`arquivo sem pasta: ${arquivoWindows}`)
  return `${caminhoNaRegra(m[1].endsWith(':') ? `${m[1]}\\` : m[1])}${m[2]}`
}

/** `Z:\projetos` → `Z:\`. */
export const raizDaUnidade = (caminho: string): string => `${caminho.slice(0, 2)}\\`
