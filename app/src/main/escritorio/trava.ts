// O modelo de trava do "Preparar este PC" (M7, Decisões 133 e 134): o houdini.json que vai para o
// `managed-settings.d\` do Claude Code, com versão e hash canônico. Montado da mesma lista de segredos dos workers
// (S2). Nenhuma string que identifique um escritório: a única pista é a letra da pasta base sugerida.
import { createHash } from 'node:crypto'
import { PASTA_BASE_SUGERIDA } from '@shared/escritorio'
import { SEGREDOS_DO_WORKER } from '../terminais/ganchos'
import { caminhoNaRegra, raizDaUnidade } from './caminhoNaRegra'

export const EXTENSOES_DE_CERTIFICADO = ['pfx', 'p12', 'pem', 'key'] as const
/** A unidade das regras de certificado: a da pasta base sugerida, hoje `//z/`. */
const RAIZ_DOS_CERTIFICADOS = caminhoNaRegra(raizDaUnidade(PASTA_BASE_SUGERIDA))
/** Decisão 134: por extensão, em toda a unidade da pasta base sugerida, sem nome de pasta. `Edit` cobre o `Write`. */
export const REGRAS_DE_CERTIFICADO = EXTENSOES_DE_CERTIFICADO.flatMap((ext) => {
  const padrao = `${RAIZ_DOS_CERTIFICADOS}**/*.${ext}`
  return [`Read(${padrao})`, `Edit(${padrao})`]
})
/** A2: perguntar só por conteúdo (apagar, permissão de pasta, rede e e-mail). Nunca `PowerShell` ou `Bash` nus. */
export const ASK_POR_CONTEUDO = [
  'PowerShell(Remove-Item *)',
  'Bash(rm *)',
  'Bash(rmdir *)',
  'PowerShell(Set-Acl *)',
  'PowerShell(icacls *)',
  'PowerShell(takeown *)',
  'PowerShell(Invoke-WebRequest *)',
  'PowerShell(Invoke-RestMethod *)',
  'PowerShell(Send-MailMessage *)',
  'Bash(curl *)',
  'Bash(wget *)'
] as const
/** U0: T5, ponto 5 (P-U6). Incluídas por padrão (Decisão 135); sem necessidade, `false` e VERSAO_DA_TRAVA + 1. */
export const ASK_DO_CMD = ['PowerShell(cmd /c rmdir *)', 'PowerShell(cmd /c rd *)', 'PowerShell(cmd /c del *)'] as const
export const INCLUIR_ASK_DO_CMD: boolean = true

/** Suba a cada mudança de conteúdo: é o "N → N+1" da faixa (M17). */
export const VERSAO_DA_TRAVA = 1
export const CONTEUDO_DA_TRAVA = {
  permissions: {
    disableBypassPermissionsMode: 'disable',
    blockWritesOutsideWorkingDirectories: true,
    // S2: a mesma constante dos workers, na mesma ordem (Decisão 133), e depois os certificados.
    deny: [...SEGREDOS_DO_WORKER, ...REGRAS_DE_CERTIFICADO],
    ask: [...ASK_POR_CONTEUDO, ...(INCLUIR_ASK_DO_CMD ? ASK_DO_CMD : [])]
  }
}
/** M7 e a seção 6.2 do brainstorm: nenhuma pode aparecer, em nível nenhum. */
export const CHAVES_PROIBIDAS = [
  'allowManagedPermissionRulesOnly',
  'allowManagedHooksOnly',
  'disableAllHooks',
  'disableAutoMode',
  'additionalDirectories',
  'denyInsteadOfPrompting',
  'blockReadsOutsideWorkingDirectories',
  'defaultMode',
  'forceLoginMethod',
  'forceLoginOrgUUID',
  'cleanupPeriodDays',
  'sandbox'
] as const

/** JSON com as chaves ordenadas em todo nível e sem espaço: fim de linha, indentação e ordem não contam (M16). */
export function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`
  if (valor && typeof valor === 'object') {
    const o = valor as Record<string, unknown>
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(valor)
}

/** SHA-256 do JSON canônico. Quem compara o arquivo do disco passa o JSON já lido (`JSON.parse`). */
export const hashDaTrava = (valor: unknown): string => createHash('sha256').update(canonico(valor)).digest('hex')

export const MODELO_DE_TRAVA = {
  versao: VERSAO_DA_TRAVA,
  conteudo: CONTEUDO_DA_TRAVA,
  hash: hashDaTrava(CONTEUDO_DA_TRAVA),
  /** O que vai para o disco e para a tela, igual (M8). */
  texto: `${JSON.stringify(CONTEUDO_DA_TRAVA, null, 2)}\n`
} as const

/**
 * M10, em linguagem simples (R7): nada além do que a cerca faz. A trava vale para as ferramentas de arquivo do Claude
 * Code (Write, Edit e NotebookEdit; documentação, settings-reference) e para as regras de permissão; não para shell,
 * MCP, ganchos nem outro programa.
 */
export const TEXTO_DO_LIMITE = [
  `O que isto faz: as ferramentas de arquivo do agente do Claude Code (gravar e editar) passam a recusar qualquer pasta fora das pastas de trabalho da sessão; o modo que pula as permissões fica desligado; a ferramenta de leitura do agente fica sem acesso a segredos (como os arquivos .env e as credenciais do Claude Code) e a certificados na unidade ${raizDaUnidade(PASTA_BASE_SUGERIDA)}; os comandos mais comuns de apagar, de mudar permissão de pasta e de mandar algo para a rede pedem um "sim" antes de rodar.`,
  'O que isto não faz: não segura um comando de shell aprovado (por você ou, no modo automático, pelo classificador), um script em Node, Python ou PowerShell, nem você mesmo no Explorer. Vale só para o Claude Code: o Codex e os outros programas ficam como estão. Quem tem a senha de administrador deste PC pode desfazer.',
  'Abrir o mesmo projeto em dois PCs ao mesmo tempo não é seguro: o Houdini não trava o registro entre máquinas.'
].join('\n\n')
