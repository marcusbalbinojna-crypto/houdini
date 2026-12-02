// Nome da pessoa e dos projetos dela no modo escritório (DESIGN_HOUDINI_NO_ESCRITORIO, Decisão 144). Vira nome de
// pasta do Windows e entra nas regras de permissão do Claude Code (`Read(...)`): por isso a regra é a do Windows mais
// os sinais que a sintaxe das regras usa. Sem Electron nem Node: a tela, o motor e as preferências usam este arquivo.

/** O mesmo teto do nome de projeto (`LIMITE_DO_NOME` em `projetos/lista.ts`). */
export const LIMITE_DO_NOME_DA_PESSOA = 80

const PROIBIDOS_NO_WINDOWS = /[\\/:*?"<>|]/
const PROIBIDOS_NAS_REGRAS = /[()[\]{}]/
// Caracteres de controle (0 a 31 e 127): quebram a pasta e a linha do log.
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\u0000-\u001f\u007f]/
/** CON, PRN, AUX, NUL, COM1-COM9 e LPT1-LPT9, também com extensão (`CON.txt`), sem diferenciar maiúsculas. */
const RESERVADO = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/**
 * O motivo da recusa, em texto para a tela, ou nulo quando o nome serve. Vale para o nome da pessoa (M1) e para o
 * "Novo projeto" (M4). Acento, espaço no meio, `@`, hífen e ponto no meio são aceitos.
 */
export function motivoParaRecusarNome(nome: string): string | null {
  if (!nome) return 'escreva um nome'
  if (nome.length > LIMITE_DO_NOME_DA_PESSOA) return `o nome pode ter até ${LIMITE_DO_NOME_DA_PESSOA} caracteres`
  if (CONTROLE.test(nome)) return 'o nome precisa caber numa linha, sem tabulação'
  if (/^\s|\s$/.test(nome)) return 'o nome não pode começar nem terminar com espaço'
  if (nome.endsWith('.')) return 'o nome não pode terminar com ponto'
  if (PROIBIDOS_NO_WINDOWS.test(nome)) return 'o nome não pode ter nenhum destes sinais: \\ / : * ? " < > |'
  if (PROIBIDOS_NAS_REGRAS.test(nome)) return 'o nome não pode ter parênteses, colchetes nem chaves'
  if (RESERVADO.test(nome)) return `"${nome}" é um nome reservado do Windows; escolha outro`
  return null
}

/**
 * O usuário do Windows como sugestão da pergunta do primeiro uso (A11), já dentro da regra: tira os sinais proibidos
 * e os espaços e pontos das pontas. Se mesmo assim não servir, a sugestão fica vazia e a pessoa escreve.
 */
export function nomeSugerido(usuarioDoWindows: string): string {
  const limpo = (usuarioDoWindows ?? '')
    .replace(new RegExp(`${PROIBIDOS_NO_WINDOWS.source}|${PROIBIDOS_NAS_REGRAS.source}|${CONTROLE.source}`, 'g'), '')
    .slice(0, LIMITE_DO_NOME_DA_PESSOA)
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return motivoParaRecusarNome(limpo) === null ? limpo : ''
}
