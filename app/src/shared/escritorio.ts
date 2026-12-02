// Modo escritório (DESIGN_HOUDINI_NO_ESCRITORIO, Decisões 131 a 147). Sem Electron nem Node: o motor e a tela usam
// este arquivo. Nenhuma string que identifique um escritório (Decisão 134): a pasta base sugerida usa só uma letra.

/** Sugestão do primeiro uso; a pessoa confirma ou troca (A11, Decisão 131). */
export const PASTA_BASE_SUGERIDA = 'Z:\\projetos'
/** Mínimo de `blockWritesOutsideWorkingDirectories` (documentação do Claude Code, settings-reference, 01/12/2026). */
export const VERSAO_MINIMA_DO_CLAUDE = '2.1.314'
/** Onde o "Preparar este PC" grava (A6). Lido por Usuários; gravado só pelo PowerShell elevado. */
export const CAMINHO_DA_TRAVA = 'C:\\Program Files\\ClaudeCode\\managed-settings.d\\houdini.json'
/** Revarredura do registro com o modo ligado. U0: T4 (R2). Se a demora no Z: passar de 10 s, mude só aqui. */
export const VARREDURA_NO_ESCRITORIO_MS = 10_000

export type PcPreparado = { versao: number; hash: string; em: string }

/** Chave `escritorio` do orquestrador.json. Com `ligado` falso (o padrão), nada desta feature roda (Decisão 131). */
export type Escritorio = { ligado: boolean; pessoa: string | null; pastaBase: string | null; pcPreparado: PcPreparado | null }
export const ESCRITORIO_PADRAO: Escritorio = { ligado: false, pessoa: null, pastaBase: null, pcPreparado: null }

export type SituacaoDaTrava = 'nao-preparado' | 'preparado' | 'modelo-novo' | 'arquivo-sumiu' | 'arquivo-diferente'
export type EtapaDoPreparo = 'parado' | 'conferindo' | 'esperando-uac' | 'conferindo-status' | 'confirmar-status'
export type ViuNoStatus = 'drop-ins' | 'outra-fonte' | 'nao-vi'

export type EstadoDaPessoa = {
  pessoa: string | null
  /** A gravada, ou `PASTA_BASE_SUGERIDA` antes do primeiro uso. */
  pastaBase: string
  /** `<pastaBase>\<pessoa>`; nulo sem pessoa. */
  pastaDaPessoa: string | null
  /** Modo ligado e sem pessoa: a tela abre a pergunta do nome. */
  primeiroUso: boolean
  /** O usuário do Windows, para preencher a pergunta (A11). */
  nomeSugerido: string
}

export type EstadoDaTrava = {
  situacao: SituacaoDaTrava
  versaoDoModelo: number
  versaoPreparada: number | null
  caminho: string
  /** O JSON exatamente como vai para o disco. */
  texto: string
  /** O texto de M10. */
  limite: string
  /** Por que a última tentativa não marcou o PC (M11). Nulo: nenhuma falha desde a última vez. */
  motivo: string | null
  /** S3: `additionalDirectories` na configuração da pessoa. */
  avisoDaConfiguracao: string | null
  preparo: EtapaDoPreparo
  /** Na etapa `confirmar-status`: o terminal do painel Ferramentas com o `claude` aberto na pasta da pessoa. */
  terminalDaConferencia: string | null
}

/** No retrato (`Estado.escritorio`). Nulo com o modo desligado: a tela não mostra nada (Decisão 140). */
export type EstadoDoEscritorio = {
  pessoa: EstadoDaPessoa // U1
  trava: EstadoDaTrava | null // U2 e U4; nulo só nos instantes antes de o serviço da trava ser criado, ao abrir o app
  argumentosIgnorados: string[] // U3; vazio sem pcPreparado
}

export type ResultadoDaPessoa = { ok: boolean; motivo: string | null; confirmar?: 'pasta-existe'; aviso?: string | null }

/** Uma conferência de M6. `impede` falso: aviso, que pede "Preparar mesmo assim" (Decisão 147). */
export type ConferenciaAntes = {
  id: 'claude' | 'hklm' | 'configuracao-da-pessoa'
  ok: boolean
  impede: boolean
  motivo: string | null
  acao: 'instalar' | 'atualizar' | null
}

export type ResultadoDoPreparo = { ok: boolean; motivo: string | null; etapa: EtapaDoPreparo; conferencias: ConferenciaAntes[] }
