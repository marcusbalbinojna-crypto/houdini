// Sessões que o app roda nos próprios terminais (Decisões 13 a 22): abre o agente, recebe os ganchos pelo canal,
// calcula o estado, transmite a tela à janela, atende os comandos de worker e guarda os avisos fixos de worker na
// pasta da task (o motor os entrega). Traz de volta a sessão que foi para o segundo plano do Claude Code (D-002) e,
// ao abrir o app, retoma o que estava aberto quando ele saiu (D-003). O motor junta estas sessões às do Orca.
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { criarAviso, lerConversa, lerEventos, pastaTask, registrarConversa } from '../../../../plugin/skill/orq/scripts/registro.mjs'
import { type ComputerDaSessao, SO_NO_CLAUDE } from '@shared/computer'
import type { QuemPede } from '../computer/aprovacoes'
import { type EsperaDeSubagente, type EventoDeGancho, doSubagente, efeitoDoGancho, esperaDoSubagente } from '@shared/estadoPorGancho'
import { type EscolhaDoOrquestrador, GASTO_INICIAL, type Gasto, MENSAGEM_DO_GASTO, ehGasto, escolhaDoGasto } from '@shared/gasto'
import { mensagemDeAgenteAusente } from '@shared/ferramentas'
import { REGUA, menuAberto } from '@shared/menu'
import { type Agente, CATALOGO_FIXO, type CatalogoDoAgente } from '@shared/modelos'
import { ORQUESTRADOR_DO_MODO_OPENCODE, modeloDoOrquestradorNoOpencode } from '@shared/modoOpencode'
import type { EstadoSessao, Projeto, Recibo, Sessao, SituacaoDeRetomada } from '@shared/protocolo'
import { podeEnviarNoApp, textoParaOTerminal } from '@shared/regras'
import { skillsDesligadas } from '@shared/skillsDoProjeto'
import { type ConferenciaDoApp, type Disparo, type Programada, pedidoDaSessao } from '@shared/tarefas'
import { type EstadoDosSubagentes, type SubagenteDaSessao, aplicarAosSubagentes, daTranscricao, interromper, mesclarMeta, vazioDeSubagentes } from '@shared/subagentes'
import { type ContextoDaSessao, type UsoNoRetrato, consumoNaConclusao, contextoDaStatusline } from '@shared/uso'
import { type MensagemDoCanal, criarCanal } from '../canal/servidor'
import { RecusaDeWorker, type VinculoDoOrquestrador, type WorkerDoApp, avisoDeWorkerInterrompido, avisoDeWorkerNaoRetomado, criarWorkers } from '../canal/workers'
import { criarWorktree, removerWorktree } from '../canal/worktrees'
import { addDirDaSessao, filtrarExtras, listarSubpastas, regrasDasOutrasPessoas } from '../escritorio/linha'
import { LIMITE_DO_TEXTO, gravarPedido, pedidoDeAbertura, textoComAnexos, validarAnexos, validarPedido } from '../orca/envio'
import { pastaDasTranscricoes } from '../orca/transcricao'
import { type AvisoNovo, descartarAvisoPendente } from '../registro/decisoes'
import { destinoDaSkill } from '../registro/skill'
import { type Catalogo, type PapelNoApp, type RegistroDeSessao, type WorktreeDoWorker } from './catalogo'
import { apagarPastaVaziaAoEncerrar, camposDoRegistro, conversaTemTaskAberta, criarConversaNaBranch, mudancaParaReabrir, pastaDaConversa, worktreeDaConversaSumiu } from './conversaNaBranch'
import { emCurso } from '../paradas/marcador'
import { criarMemoriaDeDigitados } from './eventosDoChat'
import { criarLeitorDoAgora } from './fazendoAgora'
import { type Gerente, type Reanexo, type Spawn, argumentosDoAgenteExterno, criarGerente, localizarAgente } from './gerente'
import { type AmbienteDoCanal, type CanalDoTerminal, type EntregaDoCanal, type RespostaDeComando, type TerminalNoServico, ambienteDoCanal } from '../../servico/protocolo'
import type { OuvinteDoCanal, ProcessoDoServico } from './servico/cliente'
import { type Plano, type SituacaoDoServico, conferir } from './servico/conferencia'
import { type PonteDoCanal, criarPonteDoCanal } from './servico/ponteDoCanal'
import { ambienteDoOpencode, ambienteDoOrquestradorNoOpencode, argumentosDoOpencode, impedimentoNoOpencode, novoIdDeSessaoDoOpencode, segredoNaPasta, telaProntaParaOPedido, ultimaRespostaDoOpencode } from './opencode'
import { argumentosDeRetomadaExterna, casaPadraoDoCodex, idDaSessaoExterna, logDoAgy, nomeDoAgente } from './sessaoExterna'
import { type Daemon, continuacaoDe, ehSegundoPlanoDoTerminal, emSegundoPlano, idAtualPelasTranscricoes, idCurto } from './segundoPlano'
import { lerMeta, lerTodosOsMetas, pastaDosSubagentes } from './subagentes'
import { type ExecutarProcesso, criarTitulos, tituloProvisorio } from './titulos'

export class RecusaDoApp extends Error {}

/** Recusa com a saída do comando que falhou (o `claude stop`), para o painel mostrar. */
export class FalhaComSaida extends RecusaDoApp {
  constructor(
    mensagem: string,
    readonly saida: string
  ) {
    super(mensagem)
  }
}

/**
 * Ferramentas embutidas que o orquestrador não usa, fora do contexto dele (P-1 da revisão de tokens). `Artifact` e
 * `Workflow` ficam: o Marcus não decidiu tirá-las do orquestrador.
 */
export const FERRAMENTAS_FORA_DO_ORQUESTRADOR = ['SendFeedback', 'ScheduleWakeup', 'ReportFindings'] as const

/** As ferramentas do servidor `houdini-computer`, pré-aprovadas só na sessão de uma Tarefa com computer use (T11). */
export const FERRAMENTAS_DA_TAREFA = 'mcp__houdini-computer__*'

/** Sem gancho nenhum até aqui depois de abrir, o estado passa a ser lido da tela. */
const ESPERA_DO_PRIMEIRO_GANCHO_MS = 20_000
/** Pedido inicial do OpenCode: a tela é olhada a cada meio segundo, até 60 s. */
const INTERVALO_DO_PEDIDO_DO_OPENCODE_MS = 500
const LIMITE_DO_PEDIDO_DO_OPENCODE_MS = 60_000
/** Até aqui o pedido espera o rodapé mostrar o modelo da config (no 2.4.3 ele aparece ~2 s depois de abrir). */
const ESPERA_DO_MODELO_DO_OPENCODE_MS = 15_000
const AGRUPAMENTO_DA_TELA_MS = 12
const COLUNAS = 120
const LINHAS = 32

/**
 * O serviço de terminais, como as sessões o usam (Decisões 93 e 94): o Spawn do processo remoto, o --settings da
 * geração do serviço vivo, reanexar um terminal que seguiu vivo e esquecer o registro de um que saiu.
 */
export type ServicoDasSessoes = {
  /** O processo remoto traz, na onda 2, o canal do serviço do terminal e o `digitarLinha` (Decisões 98 e 100). */
  spawn: (...args: Parameters<Spawn>) => ProcessoDoServico
  /**
   * --settings na pasta da geração do serviço (Decisão 97), com as skills desligadas no projeto da sessão (P-4), que
   * dão um arquivo por conteúdo, gravado na hora. Não lança: sem conseguir gravar, o da geração, sem a chave. Nulo: sem
   * node para rodar o gancho e sem skill a desligar. `negar`: as regras do modo escritório (M15), no mesmo arquivo.
   * `comComputer` (Decisão 152): o gancho deste build conferido e o arquivo conferido e regravado se diferir; nulo
   * quando não deu (a sessão abre sem o computer use).
   */
  settings(skillsDesligadas?: readonly string[], negar?: readonly string[], comComputer?: boolean): string | null
  /**
   * --settings dos workers do Claude na pasta da geração: o da geração mais a leitura de segredos negada (U1 de
   * AJUSTES_ORQUESTRACAO) e as skills desligadas no projeto (P-4). Ausente ou nulo: o worker abre com o `settings()`.
   * Chamado a cada worker que abre ou é retomado; num serviço de geração anterior, aponta para o gancho deste build,
   * gravado na hora (D-007). Não lança; nulo também quando o arquivo do worker não existe no serviço adotado (o worker
   * cai no `settings()`). `negar`: as regras do modo escritório (M15), no mesmo arquivo.
   */
  settingsDoWorker?(skillsDesligadas?: readonly string[], negar?: readonly string[], comComputer?: boolean): string | null
  reanexar(id: string): Promise<Reanexo & { processo: ProcessoDoServico; vivo: boolean; codigo: number | null }>
  esquecer(id: string): Promise<void>
  /** O canal do serviço (onda 2). Ausente: o app não usa o canal do serviço (os terminais ficam com o do app). */
  canal?: CanalDoServicoNasSessoes
}

/** O canal do serviço como as sessões o usam (onda 2, Decisões 98 e 99): o cliente, sem o resto da conexão. */
export type CanalDoServicoNasSessoes = {
  /**
   * Quem recebe os eventos `canal`, `comando` e `comandoAbandonado` (a ponte), cada um com o serviço de onde veio, e o
   * começo e o fim de cada entrega do que o serviço guardou.
   */
  ouvir(ouvinte: OuvinteDoCanal): void
  /** `canalEntregar`: o guardado vem antes da resposta. Nulo sem conexão com um serviço que tenha o canal. */
  entregar(): Promise<EntregaDoCanal | null>
  /** Confirma e responde só ao serviço `servico` (a numeração é de cada serviço). */
  confirmar(ate: number, servico: string): void
  responder(seq: number, resposta: RespostaDeComando, servico: string): void
  /** As variáveis do canal de um terminal reanexado; nulo sem o canal do serviço. */
  ambiente(id: string): Promise<AmbienteDoCanal | null>
}

/** A central do computer use como as sessões a usam (`computer/central.ts`). */
export type ComputerNasSessoes = {
  /** Por que a chave fica desabilitada agora (sem `node`, instalação alterada); nulo, pode ligar. */
  indisponivel(): string | null
  /** As regras `Edit(...)` dos caminhos protegidos (Decisão 147, barreira 1), somadas ao `negar` do `--settings`. */
  regras(): string[]
  /** O `ORQ_APP_PROTEGIDOS` (Decisão 147, barreira 2). */
  protegidosNoAmbiente(): string
  /** A cópia conferida e o `--mcp-config` conferido (Decisão 152), a cada abertura e retomada com computer use. */
  preparar(): { mcp: string } | { motivo: string }
  /**
   * `comando: "computer"` do servidor pelo canal (Decisão 128). `sinal`: a conexão do pedido fechou. `quem`: a chave
   * de aprovação da sessão e como o cartão a mostra (Decisão 130, C7).
   */
  atender(terminal: string, mensagem: Record<string, unknown>, sinal?: AbortSignal, quem?: QuemPede): Promise<unknown>
  /** A linha `HoudiniComputer` (Decisão 135). */
  linha(terminal: string, linha: unknown): unknown
  daSessao(terminal: string, p: { ligado: boolean; emVigor: boolean; naoSubiu: string | null }): ComputerDaSessao
  /** A chave estava ligada e o computer use não subiu: log e notificação (Decisão 152). */
  naoSubiu(terminal: string, motivo: string): void
  /**
   * M1: a chave ligada pelo app e selada (`conversa:<pasta>\n<C-xxxxxx>`, `sessao:<terminal>`). O `C-xxxxxx.json` e o
   * `sessoes.json` ficam ao alcance do agente: sozinhos não ligam nada.
   */
  chaveSelada(chave: string): boolean
  /** M1: o app ligou ou desligou uma chave. */
  selarChave(chave: string, ligada: boolean): void
  /** M1: o processo abriu com o `--mcp-config` do app (na Tarefa, com a programada) ou sem ele; só os em vigor são atendidos. */
  abriu(terminal: string, comComputer: { programada: string | null } | null): void
  /** M1: o terminal abriu com o computer use do app (para a sessão reanexada, que abriu noutra execução). */
  emVigor?(terminal: string): boolean
  /** Sessão encerrada: sai de `parados` e de `atalhos` (R4). */
  encerrou(terminal: string): Promise<void>
  /** A chave "Atalhos de sistema" da sessão (R4); na Tarefa, o campo dela liga ao abrir (U4). Ausente: sem atalhos. */
  mudarAtalhos?(terminal: string, ligado: boolean): void
  /**
   * Um app da lista de uma Tarefa (T11, R1): a lista negada e os protegidos, com a chave. Ausente: a Tarefa proposta
   * pelo orquestrador com `--computer-use` é recusada (T14).
   */
  conferirAppDaTarefa?(executavel: unknown): ConferenciaDoApp
}

/** O que o serviço tinha ao abrir o app (ou ao reconectar), para a conferência com o catálogo. */
export type ConferenciaDoServico = { situacao: SituacaoDoServico; lista: TerminalNoServico[] }

/** Texto da sessão reanexada sem ligação (onda 1, M11, AT-S16). */
export const TEXTO_SEM_LIGACAO =
  'Reanexada depois de reiniciar o app, sem ligação com o app: o estado vem da tela, e os ganchos e o orq.mjs desta sessão só voltam quando ela for encerrada e retomada.'

export type DepsDasSessoesDoApp = {
  spawn: Spawn
  catalogo: Catalogo
  /** Arquivo do --settings com os ganchos, para os terminais dentro do app. Nulo: sem node; o estado vem da tela. */
  settings: string | null
  /**
   * Arquivo do --settings dos workers do Claude dentro do app: os ganchos do comum mais a leitura de segredos negada
   * (U1 de AJUSTES_ORQUESTRACAO). Ausente ou nulo: o worker abre com o comum. No serviço vale o `settingsDoWorker()` dele.
   */
  settingsDoWorker?: string | null
  /**
   * O --settings de uma sessão dentro do app com as skills desligadas no projeto dela (P-4): o comum ou o do worker,
   * mais o `skillOverrides`, num arquivo por conteúdo. Não lança. Ausente ou nulo (não gravou): a sessão abre com o
   * `settingsDoWorker` ou o `settings`, sem a chave. No serviço valem o `settings()` e o `settingsDoWorker()` dele.
   * `negar`: a leitura das pastas das outras pessoas negada (modo escritório, M15, Decisão 142), no mesmo arquivo.
   */
  settingsComSkills?(worker: boolean, skillsDesligadas: readonly string[], negar: readonly string[], comComputer?: boolean): string | null
  /**
   * Computer use (DESIGN_COMPUTER_USE_NO_APP, U1): a central no processo principal. Ausente: nenhuma sessão abre com
   * computer use, e o retrato não leva `computer`.
   */
  computer?: ComputerNasSessoes
  /**
   * Modo escritório no PC preparado (U3, Decisões 142 e 143): a pessoa e a pasta base. Nulo com o modo desligado, sem
   * pessoa ou sem `pcPreparado`, e então a linha do `claude` é a de sempre. Ausente: como nulo.
   */
  escritorioNaLinha?(): { pessoa: string; pastaBase: string } | null
  /** As subpastas da pasta base (M15). Lança se não conseguir ler. Trocável nos testes; ausente: `listarSubpastas`. */
  listarSubpastas?(pasta: string): string[]
  /** Serviço de terminais. Ausente: todos os terminais rodam dentro do app, como antes. */
  servico?: ServicoDasSessoes
  /** Onde os terminais novos rodam agora (preferência, ou a escolha "dentro do app nesta execução"). */
  ondeRodam?: () => 'servico' | 'app'
  /** O que o serviço tinha ao abrir: reanexar, tratar saídas, liberar ou não a retomada (Decisão 94). */
  conferencia?: ConferenciaDoServico
  /** Dados da tela, só da sessão anexada à janela. */
  emitirDados(sessao: string, dados: string): void
  /** Algo mudou nas sessões do app: o motor refaz o retrato. */
  aoMudar(): void
  projeto(id: string): Projeto | undefined
  /** Vínculo do terminal como orquestrador da task, pelo retrato atual do motor. */
  vinculoDoTerminal(terminal: string, task: string): VinculoDoOrquestrador | null
  registrarEvento(projetoCaminho: string, task: string, evento: Record<string, string>): void
  /**
   * Guarda um aviso ao orquestrador na pasta da task (worker parou, worker interrompido); o motor entrega quando ele
   * estiver vivo e parado. Ausente: grava direto pelo registro.
   */
  guardarAviso?(projetoCaminho: string, task: string, aviso: AvisoNovo): void
  /**
   * Marca entregue, sem digitar, o aviso pendente com esta chave: o orquestrador já leu o worker (P-5). O motor relê o
   * registro para o painel. Ausente: grava direto pelo registro.
   */
  descartarAviso?(projetoCaminho: string, task: string, chave: string): void
  /** O app gravou no registro do projeto (o arquivo da conversa passou ao id novo): o motor relê. */
  aoGravarRegistro?(): void
  /** Daemon do Claude Code (segundo plano). Ausente: o app não percebe o /bg nem confere o segundo plano ao retomar. */
  daemon?: Daemon
  /** Notificação do Windows para o Marcus: uma sessão foi para o segundo plano (D-005). */
  notificar?(aviso: { titulo: string; corpo: string; sessao: string }): void
  /** Espera entre conferências (fechar o terminal, depois do claude stop, entre retomadas). Trocável nos testes. */
  pausa?: (ms: number) => Promise<void>
  argumentosExtras(): string[]
  limiteDeWorkers(): number
  /** Processo do título curto pelo Haiku. Ausente: as conversas ficam com o nome provisório. */
  executarTitulo?: ExecutarProcesso
  canal?: string
  /** Statusline de uma sessão do app, com a sessão do Claude Code do terminal (tracker de uso, Decisão 55). */
  aoStatusline?(terminal: string, claudeSessionId: string | null, conta: string, dados: Record<string, unknown>): void
  /** Stop ou SubagentStop de uma sessão do app: o consumo dela é relido em até 1 s (S3). */
  aoParar?(claudeSessionId: string | null): void
  /**
   * Retrato do tracker de uso, o mesmo que o painel da task lê. Dá ao comando `consumo` do canal o consumo da task na
   * hora do `task concluir` (U2 de AJUSTES_ORQUESTRACAO, Decisão 6). Ausente: o comando recusa e a conclusão segue sem ele.
   */
  retratoDoUso?(): UsoNoRetrato
  /** Cada gancho que chega, do canal do app ou do serviço (contadores de desempenho). */
  aoReceberGancho?(): void
  agora?: () => number
  log?: (mensagem: string) => void
  /** Modelos que o Codex, o agy ou o OpenCode instalados aceitam (`modelosDosAgentes.ts`). Ausente: a lista fixa de `@shared/modelos`. */
  catalogoDeModelos?: (agente: Exclude<Agente, 'claude'>) => Promise<CatalogoDoAgente>
  /** Pasta do Codex (`sessions/` com os arquivos de sessão), para achar a sessão de um worker ao retomar. Ausente: CODEX_HOME ou ~/.codex. */
  casaDoCodex?: string
  /** Pasta de casa do Claude Code (~/.claude fica nela), trocável nos testes. Sem ela, a do usuário. */
  casaDoClaude?: string
  /** Pasta dos logs do agy (`--log-file`), de onde sai o id da conversa para retomar. Ausente: o agy abre sem log e não é retomado. */
  logsDoAgy?: string
  /**
   * A sessão do OpenCode exportada (`opencode session export`, `criarExportadorDoOpencode`), de onde sai a última
   * resposta de um worker OpenCode, que não tem ganchos. Nulo: a leitura falhou. Ausente: a mensagem fica vazia.
   */
  exportarDoOpencode?: (sessao: string) => Promise<unknown>
  /** Pasta da skill `orq` instalada, que a config do orquestrador no OpenCode aponta. Ausente: `destinoDaSkill()`. */
  skillDoOrquestrador?: string
}

type Vivo = {
  estado: EstadoSessao
  desde: number
  ganchos: boolean
  /**
   * O que liga o agente ao app (Decisão 95): `app`, o canal do app desta execução; `servico`, o canal do serviço, que
   * sobrevive ao app (onda 2); `perdida`, terminal reanexado cujo canal era de um app que não existe mais (nasceu num
   * serviço sem a capacidade `canal`). Com ligação perdida o estado vem da tela, sem esperar gancho.
   */
  ligacao: 'app' | 'servico' | 'perdida'
  /**
   * O processo existe: no app, desde o spawn; no serviço, desde a resposta do `abrir`, que pode esperar o serviço subir
   * (a primeira cópia leva segundos). Antes disso nada é digitado nele e o relógio da abertura não corre.
   */
  abriu: boolean
  /** Quando o processo abriu de fato. */
  abertoEm: number
  ultimaSaida: number
  /** Desde quando a tela contradiz o estado dos ganchos, e mostrando o quê (reserva da Decisão 14). */
  divergenteDesde: number | null
  divergente: EstadoSessao | null
}

/** A tela contradiz "esperando você" (pedido sumiu) ou "trabalhando" (tela quieta) por este tempo: vale a tela. */
const DIVERGENCIA_TOLERADA_MS = 2_500
/** Saída mais recente que isto conta como agente trabalhando (o spinner do Claude Code redesenha a tela). */
const SAIDA_RECENTE_MS = 3_000
/** Sem ganchos (settings ausente), o terminal recém-aberto só recebe aviso depois deste tempo. */
const ABERTURA_SEM_GANCHOS_MS = 8_000

/**
 * Depois do SubagentStart, o .meta.json do subagente é procurado algumas vezes (descrição e pai certos, Decisão 43).
 * No passo 0 ele apareceu entre 0,2 e 1,7 s depois do início: 8 tentativas de 300 ms cobrem 2,4 s.
 */
const TENTATIVAS_DO_META = 8
const INTERVALO_DO_META_MS = 300
/** Reserva do fim (M11): subagente trabalhando há mais que isto tem o .meta.json conferido, no máximo a cada 5 s. */
const RESERVA_DO_FIM_APOS_MS = 10_000
const RESERVA_DO_FIM_CADA_MS = 5_000

/**
 * SessionStart com id novo que não é /clear: o job do daemon pode demorar um instante a aparecer. Confere de novo
 * algumas vezes antes de concluir que não é o /bg deste terminal (3 s).
 */
const TENTATIVAS_DA_TROCA = 6
const INTERVALO_DA_TROCA_MS = 500
/** Depois do `claude stop`, até 5 s esperando o `claude agents` deixar de listar a sessão. */
const ESPERAS_DO_STOP = 10
const INTERVALO_DO_STOP_MS = 500
/** Processo retomado que sai com erro antes disto: o painel explica (em segundo plano, ou a tela do que saiu). */
const SAIDA_LOGO_AO_RETOMAR_MS = 20_000
/** Retomada automática: espera o primeiro gancho do terminal recém-aberto, até isto, antes de abrir o próximo. */
const ESPERA_DA_ABERTURA_MS = 5_000
/**
 * Export do OpenCode lido antes de a sessão gravar o fim do turno (a marca `idle`): lê de novo, até estas vezes. Sem
 * a marca depois disso, vale o que veio.
 */
const TENTATIVAS_DA_ULTIMA_DO_OPENCODE = 3
const INTERVALO_DA_ULTIMA_DO_OPENCODE_MS = 1_000

/**
 * O rodapé do Claude Code (e do Codex) mostra "esc to interrupt" enquanto o agente trabalha; o do OpenCode, "esc
 * interrupt" (V2 2.4.3). Parado, nenhum dos dois mostra.
 */
const TRABALHANDO_NA_TELA = /esc (to )?interrupt/i

/** Rodapé de trabalho nas últimas linhas com texto da tela. */
export const trabalhandoNaTela = (linhas: string[]): boolean =>
  linhas
    .filter((l) => l.trim())
    .slice(-8)
    .some((l) => TRABALHANDO_NA_TELA.test(l))

/**
 * O campo de entrada do Claude Code: a última linha que começa com ❯, ou com > logo abaixo da régua da caixa.
 * Sem TERM (o app aberto fora de um terminal), o Claude Code 2.1 troca o ❯ por > (visto na sonda); um > solto,
 * sem a régua em cima, é texto da conversa (citação, saída de comando) e não conta. Null quando não está na tela.
 */
function localizarCampo(linhas: string[]): { indice: number; coluna: number } | null {
  for (let i = linhas.length - 1; i >= 0; i -= 1) {
    if (/^\s*❯/.test(linhas[i])) return { indice: i, coluna: linhas[i].indexOf('❯') }
    if (i > 0 && REGUA.test(linhas[i - 1]) && /^\s*>/.test(linhas[i])) return { indice: i, coluna: linhas[i].indexOf('>') }
  }
  return null
}

/**
 * O texto do campo de entrada, sem o que o Claude Code desenha em apagado (sugestão do próximo pedido, texto de
 * exemplo): `semApagado` são as mesmas linhas com o apagado trocado por espaços. Null quando o campo não está na tela.
 */
function campoDeEntrada(linhas: string[], semApagado: string[] = linhas): string | null {
  const campo = localizarCampo(linhas)
  if (!campo) return null
  return (semApagado[campo.indice] ?? '').slice(campo.coluna + 1).trim()
}

/** Texto no campo de entrada: o Marcus está digitando. */
export const rascunhoNaTela = (linhas: string[], semApagado?: string[]): boolean => Boolean(campoDeEntrada(linhas, semApagado))

export const RASCUNHO_NA_TELA = 'há texto sendo digitado no terminal'

/**
 * Por que o app não pode digitar agora neste terminal, pela tela: pedido aberto, agente trabalhando, rascunho do
 * Marcus, ou campo de entrada ainda não desenhado (o claude.exe abrindo ou carregando a conversa). Nulo: pode.
 * O Codex não usa ❯: sem ganchos, o campo não é exigido.
 */
export function impedimentoNaTela(linhas: string[], exigeCampo: boolean, semApagado?: string[]): string | null {
  if (menuAberto(linhas)) return 'a tela mostra um pedido aberto'
  if (trabalhandoNaTela(linhas)) return 'a tela mostra o agente trabalhando'
  const campo = campoDeEntrada(linhas, semApagado)
  if (campo) return RASCUNHO_NA_TELA
  if (exigeCampo && campo === null) return 'o campo de entrada ainda não apareceu na tela'
  return null
}

/**
 * Por que uma mensagem do Marcus, vinda do chat, não pode ser digitada agora, pela tela. Diferente do aviso, o agente
 * trabalhando não impede: o Claude Code põe a mensagem na fila do turno. Rascunho no campo impede: digitado por cima,
 * o texto do chat sairia grudado nele. Nulo: pode.
 */
export function impedimentoDaMensagem(linhas: string[], exigeCampo: boolean, semApagado?: string[]): string | null {
  if (menuAberto(linhas)) return 'o terminal mostra um pedido esperando você; responda por lá'
  const campo = campoDeEntrada(linhas, semApagado)
  if (campo) return 'há texto digitado no campo do terminal; envie ou apague por lá antes de mandar pelo chat'
  if (exigeCampo && campo === null) return 'o campo de entrada do terminal ainda não apareceu; tente em instantes'
  return null
}

/** Rascunho do Marcus lido com segurança da tela, para devolver ao campo depois do aviso. */
export type RascunhoLido = { texto: string }

/**
 * Lê o rascunho do Marcus para guardar enquanto um aviso passa na frente (D-001 da task "aviso de worker parado").
 * Só aceita o que dá para devolver igual: uma linha só, entre a régua de cima e a de baixo da caixa (texto que
 * quebrou de linha ou tem várias linhas não fecha a caixa na linha de baixo), sem anexo colado resumido pelo Claude
 * Code ("[Pasted text #1 +20 lines]", "[Image #1]"), que digitado de volta viraria texto literal.
 */
export function lerRascunho(linhas: string[], semApagado: string[] = linhas): RascunhoLido | { motivo: string } {
  const campo = localizarCampo(linhas)
  if (!campo) return { motivo: 'o campo de entrada não está na tela' }
  const texto = (semApagado[campo.indice] ?? '').slice(campo.coluna + 1).trim()
  if (!texto) return { motivo: 'o campo de entrada está vazio' }
  if (!REGUA.test(linhas[campo.indice - 1] ?? '') || !REGUA.test(linhas[campo.indice + 1] ?? '')) {
    return { motivo: 'o rascunho tem mais de uma linha ou não cabe na tela, e não dá para guardar igual' }
  }
  if (/\[(Pasted text|Image) #\d+/i.test(texto)) return { motivo: 'o rascunho tem anexo colado, que não dá para digitar de volta' }
  return { texto }
}

/** Limpa o campo de entrada do Claude Code: Ctrl+E (fim da linha) e Ctrl+U (apaga até o começo; nas versões novas, a caixa toda). */
export const LIMPAR_CAMPO = '\x05\x15'

/** Linhas com texto da tela que o diário dos avisos guarda: as que a conferência olha (o menu vê as últimas 15). */
const LINHAS_NO_DIARIO = 15
/** A tela lida pela conferência de um aviso vale para o diário por este tempo; depois, ele lê a de agora. */
const TELA_DO_AVISO_VALE_MS = 2_000

/**
 * A tela para o diário dos avisos (task envio-pelo-chat-nao-chega-ao-agente): as últimas linhas com texto, sem o
 * rascunho do Marcus. O campo com texto que não é apagado vira "[rascunho omitido]", e as linhas de continuação dele,
 * até a régua de baixo da caixa, saem. A sugestão em apagado do Claude Code fica: não é dele.
 */
export function telaSemRascunho(linhas: string[], semApagado: string[] = linhas, quantas = LINHAS_NO_DIARIO): string[] {
  const saida = [...linhas]
  const campo = localizarCampo(linhas)
  if (campo) {
    let fim = campo.indice + 1
    while (fim < linhas.length && !REGUA.test(linhas[fim])) fim += 1
    // Sem a régua de baixo, não dá para saber onde a caixa acaba: só a linha do campo conta como dele.
    if (fim >= linhas.length) fim = campo.indice + 1
    const texto = (semApagado[campo.indice] ?? '').slice(campo.coluna + 1).trim()
    const continuacao = semApagado.slice(campo.indice + 1, fim).some((l) => l.trim())
    if (texto || continuacao) saida.splice(campo.indice, fim - campo.indice, `${linhas[campo.indice].slice(0, campo.coluna + 1)} [rascunho omitido]`)
  }
  return saida.filter((l) => l.trim()).map((l) => l.trimEnd()).slice(-quantas)
}

const novoId = (): string => `T-${randomBytes(4).toString('hex')}`

export async function criarSessoesDoApp(deps: DepsDasSessoesDoApp) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const catalogo = deps.catalogo
  const skillDoOrquestrador = deps.skillDoOrquestrador ?? destinoDaSkill()
  const vivos = new Map<string, Vivo>()
  /**
   * OpenCode parado pela tela: a leitura da última resposta (o export da sessão) em curso, ou feita e ainda não
   * aplicada. A troca para parado espera por ela, para o `esperar` e o aviso de parada já levarem a mensagem.
   */
  const ultimasDoOpencode = new Map<string, 'lendo' | 'lida'>()
  const pausa = deps.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const guardarAviso = deps.guardarAviso ?? ((caminho: string, task: string, aviso: AvisoNovo) => void criarAviso(caminho, task, aviso))
  const descartarAviso = deps.descartarAviso ?? ((caminho: string, task: string, chave: string) => void descartarAvisoPendente(caminho, task, chave))
  const fichas = new Map<string, string>()
  let anexado: string | null = null
  /** Bytes do terminal anexado ainda não mandados à janela; `inicioDoBuffer` é a posição do primeiro na saída dele. */
  let buffer = ''
  let inicioDoBuffer = 0
  let envio: ReturnType<typeof setTimeout> | null = null
  /** Terminal cujo retrato está sendo tirado: nada dele vai à janela até o corte (sem perder nem repetir bytes). */
  let retratando: string | null = null
  /** Terminais em que um aviso está sendo digitado agora: um segundo aviso espera. */
  const digitando = new Set<string>()
  /** A última tela que a conferência de um aviso leu, por terminal: o diário grava a que contou na recusa. */
  const telasDoAviso = new Map<string, { linhas: string[]; semApagado: string[]; em: number }>()
  /**
   * O que o app digitou (ou mandou no pedido inicial) em cada terminal, com quem mandou: o chat mostra aviso, pedido
   * de abertura e mensagem do orquestrador como linha de evento, e a mensagem do Marcus como dele (eventosDoChat.ts).
   */
  const digitados = criarMemoriaDeDigitados()
  /**
   * Saídas que não geram aviso nem explicação: o orquestrador mandou encerrar o worker (foi ele mesmo quem pediu), ou o
   * app fechou o terminal para trazer a sessão de volta do segundo plano.
   */
  const saidasSemAviso = new Set<string>()
  /** O app está saindo e leva todos os terminais junto: nenhuma saída gera aviso. */
  let saindo = false
  /**
   * U4, "Trocar para o serviço novo": terminais do serviço anterior que vão ser encerrados para voltar por --resume no
   * serviço desta versão. A saída deles guarda a marca de retomada e não gera aviso de parada (o aviso de interrompido,
   * se for o caso, sai na retomada, como num reinício).
   */
  const emTroca = new Set<string>()
  /** Subagentes de cada terminal, em memória (Decisão 45): nada é gravado. */
  const subagentes = new Map<string, EstadoDosSubagentes>()
  /** Sessões encerradas sem nada em memória (app reaberto): lidas uma vez da transcrição, por sessão do Claude Code. */
  const subagentesLidos = new Map<string, SubagenteDaSessao[]>()
  /** O "fazendo agora" de cada worker vivo, da cauda da transcrição (frente título e resumo dos workers). */
  const leitorDoAgora = criarLeitorDoAgora({ agora })
  /** O `fazendoAgora` que o último retrato levou, por worker: o ciclo do motor confere se a frase mudou (S2). */
  const agoraNoRetrato = new Map<string, string | null>()
  /** Última conferência da reserva do fim, por terminal. */
  const conferidoEm = new Map<string, number>()
  /** Pedido aberto por um subagente, por terminal: a próxima ferramenta dele encerra a espera (Decisão 44). */
  const esperasDeSubagente = new Map<string, EsperaDeSubagente>()
  const esperasDoMeta = new Set<ReturnType<typeof setTimeout>>()
  /** Situação de retomada de cada terminal, para a tela (trazendo de volta, falhou, não retomada). Só em memória. */
  const situacoes = new Map<string, SituacaoDeRetomada>()
  /**
   * Contexto usado por terminal vivo, pela última statusline, com a sessão do Claude Code de quando chegou: depois de
   * um /clear, o número da sessão anterior não aparece até a statusline nova. Só em memória; sai com o processo.
   */
  const contextos = new Map<string, { sessao: string | null; contexto: ContextoDaSessao }>()
  /**
   * Terminais (ou conversas, `conversa:<projeto>/<C>`) sendo retomados agora, com espera no meio (claude stop): um
   * segundo Retomar não abre outro processo, e nenhum aviso é digitado neles.
   */
  const emRetomada = new Set<string>()
  /** Terminal → id novo de um SessionStart sendo conferido no daemon (o /bg dele, ou uma sessão "spare" a ignorar). */
  const classificando = new Map<string, string>()
  /** Terminais abertos com --resume, e quando: o processo que sai logo, com erro, ganha explicação no painel. */
  const retomadas = new Map<string, number>()
  const esperasDaTroca = new Set<ReturnType<typeof setTimeout>>()
  /**
   * Terminais que o serviço diz estarem vivos e que não estão ligados ao app (serviço de outra versão, reanexo que
   * falhou), com o motivo: a conversa deles nunca é retomada por cima (a invariante da Decisão 94).
   */
  const vivosFora = new Map<string, string>()
  /** A retomada por --resume só com o serviço ligado ou comprovadamente ausente (Decisão 94). Sem serviço, sempre. */
  let podeRetomar = true
  /** Sessões cuja retomada a conferência suspendeu (serviço vivo e mudo): a situação delas sai na próxima conferência. */
  const suspensas = new Set<string>()
  /** Terminais do serviço com o qual o app perdeu o contato sem prova de queda: seguem "vivos", sem retomada. */
  const semContato = new Set<string>()
  let plano: Plano | null = null
  /** Processos remotos deste app, por terminal: o canal do serviço de cada um e o `digitarLinha` (onda 2). */
  const remotos = new Map<string, ProcessoDoServico>()
  /** As variáveis do canal do serviço de cada terminal ligado a ele (as fichas do canal do app ficam em `fichas`). */
  const ambientes = new Map<string, AmbienteDoCanal>()
  /** Os terminais novos vão para o serviço (preferência em "servico" e serviço presente). */
  const usaServico = (): boolean => Boolean(deps.servico) && (deps.ondeRodam?.() ?? 'servico') === 'servico'
  /** O processo da sessão está vivo, no app ou fora dele (no serviço, sem ligação com o app). */
  const vivoEmAlgumLugar = (id: string): boolean => gerente.vivo(id) || vivosFora.has(id)
  /**
   * Computer use (DESIGN_COMPUTER_USE_NO_APP, U1): o processo vivo abriu com o `--mcp-config` (`emVigor`); a chave estava
   * ligada e o computer use não subiu, com o motivo (`naoSubiu`, Decisão 152); a chave das conversas do orquestrador,
   * lida do `C-xxxxxx.json` uma vez e mantida pelas gravações do app (`chavesDasConversas`).
   */
  const emVigor = new Map<string, boolean>()
  const naoSubiu = new Map<string, string>()
  const chavesDasConversas = new Map<string, boolean>()
  /** O `--mcp-config=` que o app pôs na linha de cada sessão (um igual nos argumentos extras não conta). */
  const mcpDaAbertura = new Map<string, string>()
  // M1: a chave do arquivo só vale com a selada pelo app; a do catálogo (`sessoes.json`), com a da sessão.
  const chaveDaConversa = (caminho: string, conversa: string): string => `conversa:${caminho}\n${conversa}`
  const chaveDaSessao = (id: string): string => `sessao:${id}`
  const selada = (chave: string): boolean => deps.computer?.chaveSelada(chave) === true
  const doCatalogo = (r: RegistroDeSessao | null | undefined): boolean => r?.computerUse === true && selada(chaveDaSessao(r.id))

  function agendarEnvio(): void {
    envio ??= setTimeout(() => {
      envio = null
      if (!anexado || retratando === anexado || !buffer) return
      const pedaco = buffer
      inicioDoBuffer += pedaco.length
      buffer = ''
      deps.emitirDados(anexado, pedaco)
    }, AGRUPAMENTO_DA_TELA_MS)
  }

  /** Statusline de um terminal vivo, pelo canal do app ou pelo do serviço (tracker de uso, Decisão 55). */
  function aoStatuslineDoTerminal(terminal: string, conta: string, dados: Record<string, unknown>): void {
    emCurso('statusline', () => statuslineDoTerminal(terminal, conta, dados))
  }

  function statuslineDoTerminal(terminal: string, conta: string, dados: Record<string, unknown>): void {
    const registro = catalogo.obter(terminal)
    if (!registro || !vivos.has(terminal)) return
    guardarContexto(terminal, dados)
    deps.aoStatusline?.(terminal, registro.claudeSessionId, conta, dados)
  }

  /** O `context_window` da statusline vai para a sessão (Fluxo e painel); a tela só é avisada quando o número muda. */
  function guardarContexto(terminal: string, dados: Record<string, unknown>): void {
    const contexto = contextoDaStatusline(dados.context_window)
    const sessao = typeof dados.session_id === 'string' && dados.session_id ? dados.session_id : null
    const antes = contextos.get(terminal)
    if (!contexto) {
      if (antes && contextos.delete(terminal)) deps.aoMudar()
      return
    }
    if (antes && antes.sessao === sessao && antes.contexto.usadoPct === contexto.usadoPct && antes.contexto.janela === contexto.janela) return
    contextos.set(terminal, { sessao, contexto })
    deps.aoMudar()
  }

  /** O contexto do terminal vivo, se é da sessão do Claude Code em curso (depois de um /clear, só o da nova). */
  function contextoDe(r: RegistroDeSessao): ContextoDaSessao | null {
    const c = contextos.get(r.id)
    if (!c) return null
    return c.sessao && r.claudeSessionId && c.sessao !== r.claudeSessionId ? null : c.contexto
  }

  // Computer use (Decisão 128): a linha de ação e os pedidos do servidor vão à central antes do resto.
  const aoGanchoDoCanal = (terminal: string, evento: Record<string, unknown>): void =>
    emCurso(`gancho ${String(evento.hook_event_name ?? '?').slice(0, 40)}`, () => {
      deps.aoReceberGancho?.()
      if (evento.hook_event_name === 'HoudiniComputer') {
        deps.computer?.linha(terminal, evento.linha)
        return
      }
      aplicarGancho(terminal, evento as EventoDeGancho)
    })
  const aoComandoDoCanal = (terminal: string, mensagem: MensagemDoCanal, sinal: AbortSignal): Promise<unknown> =>
    emCurso(`canal ${String(mensagem.comando ?? '?').slice(0, 40)}`, () => {
      if (mensagem.comando === 'computer') {
        if (!deps.computer) return Promise.reject(new Error('o computer use não está ligado neste Houdini'))
        return deps.computer.atender(terminal, mensagem, sinal, quemPede(terminal))
      }
      return workers.executar(terminal, mensagem, sinal)
    })
  const canal = criarCanal(
    {
      aoGancho: aoGanchoDoCanal,
      aoComando: aoComandoDoCanal,
      aoStatusline: aoStatuslineDoTerminal,
      log
    },
    deps.canal
  )
  await canal.iniciar()

  // Onda 2 (Decisões 98 e 99): o canal do serviço chega pela ponte às mesmas funções do canal do app. Os comandos que
  // esperavam ficam segurados até `liberarComandos` (a fila e as saídas antes, e o motor com o retrato).
  const canalDoServico = deps.servico?.canal ?? null
  const ponte: PonteDoCanal | null = canalDoServico
    ? criarPonteDoCanal({
        aoGancho: aoGanchoDoCanal,
        aoStatusline: aoStatuslineDoTerminal,
        aoComando: aoComandoDoCanal,
        aoPerder: (terminal) => relerDepoisDaPerda(terminal),
        // Um Stop mudou a última mensagem (e o estado): vai ao disco antes de o serviço descartar o gancho.
        antesDeConfirmar: () => catalogo.gravarAgora(),
        confirmar: (ate, servico) => canalDoServico.confirmar(ate, servico),
        responder: (seq, resposta, servico) => canalDoServico.responder(seq, resposta, servico),
        log
      })
    : null
  if (canalDoServico && ponte) {
    canalDoServico.ouvir({
      evento: (evento, servico) => ponte.receber(evento, servico),
      entregando: (servico) => ponte.entregando(servico),
      entregue: (entrega, servico) => ponte.entregue(entrega, servico)
    })
  }

  const titulos = deps.executarTitulo ? criarTitulos({ catalogo, executar: deps.executarTitulo, aoMudar: () => deps.aoMudar(), log }) : null
  // Conversas de antes do título curto ganham o delas uma vez, em segundo plano.
  void titulos?.revisarTodas()

  const gerente: Gerente = criarGerente({
    spawn: deps.spawn,
    aoProduzir(id, dados) {
      const vivo = vivos.get(id)
      if (vivo) vivo.ultimaSaida = agora()
      if (id !== anexado) return
      buffer += dados
      agendarEnvio()
    },
    aoEncerrar(id, codigo) {
      processarSaida(id, codigo, vivos.get(id)?.estado, agora())
    },
    aoAbrir(id) {
      const vivo = vivos.get(id)
      if (!vivo || vivo.abriu) return
      const tempo = agora()
      Object.assign(vivo, { abriu: true, abertoEm: tempo, ultimaSaida: tempo, desde: tempo })
      // O serviço abriu o terminal com o canal dele (onda 2): é esse que o agente tem no ambiente.
      const doServico = remotos.get(id)?.canal
      if (doServico) ligarAoCanalDoServico(id, doServico)
      deps.aoMudar()
    }
  })

  /**
   * O terminal fala com o app pelo canal do serviço (Decisão 98): a ligação sobrevive a um reinício do app. A ficha do
   * canal do app que ia no pedido nunca chegou ao agente (o serviço pôs a dele por cima) e deixa de valer.
   */
  function ligarAoCanalDoServico(id: string, doServico: CanalDoTerminal): void {
    const vivo = vivos.get(id)
    if (!vivo) return
    vivo.ligacao = 'servico'
    ambientes.set(id, ambienteDoCanal(doServico.caminho, id, doServico.ficha))
    canal.esquecer(id)
    fichas.delete(id)
  }

  /**
   * A fila do serviço encheu com o app fora e eventos deste terminal se perderam (Decisão 99): os subagentes voltam a
   * partir da transcrição e o estado, da tela.
   */
  function relerDepoisDaPerda(id: string): void {
    const r = catalogo.obter(id)
    const vivo = vivos.get(id)
    if (!r || !vivo) return
    subagentes.set(id, { ...vazioDeSubagentes(), lista: daTranscricao(lerTodosOsMetas(pastaDe(r)), true) })
    void estadoDaTela(id, vivo, agora()).then((tela) => {
      if (vivos.get(id) === vivo) mudarEstado(id, tela)
    })
  }

  /**
   * O processo de uma sessão saiu (Decisão 94, M4): com o app aberto (`aoEncerrar`), ou com o app fora, achado na
   * conferência com o código e a hora guardados pelo serviço e o estado anterior tirado do catálogo. O mesmo
   * tratamento nos dois casos: sessão encerrada no catálogo, com o código, e aviso ao orquestrador quando era um
   * worker que não tinha parado.
   */
  function processarSaida(id: string, codigo: number, antes: EstadoSessao | null | undefined, quando: number): void {
    emCurso('saída de terminal', () => saidaDeTerminal(id, codigo, antes, quando))
  }

  function saidaDeTerminal(id: string, codigo: number, antes: EstadoSessao | null | undefined, quando: number): void {
    // Encerrado pela troca de serviço (U4): sai como num reinício, com a marca para voltar e sem aviso de parada.
    const naTroca = emTroca.delete(id)
    const semAviso = saidasSemAviso.delete(id) || naTroca
    const retomadaEm = retomadas.get(id)
    retomadas.delete(id)
    vivos.delete(id)
    vivosFora.delete(id)
    contextos.delete(id)
    // A situação de quem estava vivo fora do app não vale mais para o processo que acabou.
    const situacao = situacoes.get(id)?.tipo
    if (situacao === 'sem-ligacao' || situacao === 'em-outro-servico') situacoes.delete(id)
    // O que ainda trabalhava morreu com o processo (Decisão 46).
    const sub = subagentes.get(id)
    if (sub) subagentes.set(id, { ...sub, lista: interromper(sub.lista, agora()), chamadas: [] })
    conferidoEm.delete(id)
    esperasDeSubagente.delete(id)
    ultimasDoOpencode.delete(id)
    // Computer use: o processo acabou; o Parar e os atalhos da sessão saem (R4). Com o app saindo, a abertura seguinte
    // refaz o estado pelo selo (Decisão 151).
    emVigor.delete(id)
    naoSubiu.delete(id)
    if (!saindo && !naTroca && deps.computer) void deps.computer.encerrou(id).catch((erro: Error) => log(`computer use: ${erro.message}`))
    canal.esquecer(id)
    fichas.delete(id)
    remotos.delete(id)
    ambientes.delete(id)
    // Encerrou com o app aberto (/exit, Encerrar, crash): não volta sozinha. Com o app saindo, a marca fica.
    const fimDaMarca = saindo || naTroca ? {} : { viviaAoSair: false, estadoAoSair: null }
    catalogo.mudar(id, { encerradaEm: new Date(quando || agora()).toISOString(), codigoSaida: codigo, estado: 'done', ...fimDaMarca }, true)
    const encerrado = catalogo.obter(id)
    if (encerrado?.papel === 'orquestrador') apagarPastaVaziaAoEncerrar(encerrado.worktree, deps.projeto(encerrado.projetoId)?.caminho, log)
    // Saiu depois de um /bg (a conversa segue no daemon com outro id): é trazida de volta, não é uma parada.
    const foiParaSegundoPlano = !saindo && !semAviso && encerrado !== null && segundoPlanoAoSair(encerrado)
    // Worker que sai sem ter parado antes (crash, /exit, o Marcus fechando o terminal) é uma parada: avisa. Já
    // parado, o aviso daquela parada já saiu ou está guardado; o orquestrador encerrando, ou o app saindo (D-004 avisa
    // na volta), não avisa.
    if (!foiParaSegundoPlano && antes && antes !== 'done' && !semAviso && !saindo && encerrado?.papel === 'worker') aoWorkerParar(id)
    // Retomado e saiu logo com erro (o caso típico: a conversa roda em segundo plano e o --resume recusa): explica.
    if (!foiParaSegundoPlano && !semAviso && !saindo && codigo !== 0 && retomadaEm !== undefined && agora() - retomadaEm < SAIDA_LOGO_AO_RETOMAR_MS) {
      void explicarSaida(id, codigo)
    }
    deps.aoMudar()
  }

  // ---- ganchos ----

  /** Único caminho de mudança de estado: ganchos, tela e digitação passam por aqui. */
  /** `voltaDeSubagente`: volta ao estado de antes de um pedido de subagente; se é parado, já tinha parado (sem aviso novo). */
  function mudarEstado(id: string, estado: EstadoSessao, voltaDeSubagente = false): void {
    const vivo = vivos.get(id)
    if (!vivo || vivo.estado === estado) return
    const antes = vivo.estado
    vivo.estado = estado
    vivo.desde = agora()
    vivo.divergenteDesde = null
    vivo.divergente = null
    catalogo.mudar(id, { estado })
    // Parou vindo de trabalhando ou de um pedido aberto (permissão recusada com Esc não tem gancho: a tela leva
    // de waiting direto para done).
    if (antes !== 'done' && estado === 'done' && !voltaDeSubagente && catalogo.obter(id)?.papel === 'worker') aoWorkerParar(id)
    deps.aoMudar()
  }

  /**
   * Id de sessão do Claude Code que um gancho informa. Só o SessionStart troca o id (/clear, /resume dentro do
   * terminal), e nunca para o id que outro terminal vivo está usando: um processo dentro de um terminal não toma a
   * sessão de outro (I1). Worker que anuncie o id do orquestrador também não vira orquestrador: isso é o papelNoApp.
   */
  function idAceito(registro: RegistroDeSessao, evento: EventoDeGancho, novo: string | null): string | null {
    if (!novo || novo === registro.claudeSessionId) return null
    if (evento.hook_event_name !== 'SessionStart') {
      log(`terminal ${registro.id}: gancho ${String(evento.hook_event_name)} com outra sessão do Claude Code ignorado`)
      return null
    }
    const emUso = catalogo.lista().some((r) => r.id !== registro.id && r.claudeSessionId === novo && vivos.has(r.id))
    if (emUso) {
      log(`terminal ${registro.id}: SessionStart com a sessão de outro terminal aberto ignorado`)
      return null
    }
    return novo
  }

  /**
   * O que um gancho pode mudar e alguém lê: a sessão como o retrato a mostra (menos o `fazendoAgora`, que o ciclo do
   * motor confere à parte), a transcrição (ligações do tracker de uso) e o "digitou" da Tarefa (o olhar das execuções).
   */
  function assinaturaDoGancho(id: string): string {
    const r = catalogo.obter(id)
    return r ? JSON.stringify([paraSessao(r, false), r.transcricao ?? null, digitadoNaTarefa.has(id)]) : ''
  }

  function aplicarGancho(id: string, evento: EventoDeGancho): void {
    const vivo = vivos.get(id)
    const registro = catalogo.obter(id)
    if (!vivo || !registro) return
    const antes = assinaturaDoGancho(id)
    vivo.ganchos = true
    marcarDigitadoNaTarefa(registro, evento)
    const efeito = efeitoDoGancho(evento, vivo.estado)
    const mudanca: Partial<RegistroDeSessao> = {}
    let idNovo = idAceito(registro, evento, efeito.claudeSessionId)
    // Só o /clear e o /resume trocam a sessão na hora. Outro SessionStart com id novo é o /bg deste terminal (a
    // conversa foi para o segundo plano) ou uma sessão "spare" do daemon que herdou o terminal: quem diz é o daemon.
    // O /resume também passa pela conferência: o /bg pode chegar com esse source.
    if (idNovo && evento.source !== 'clear') {
      // Confirmado na hora como /bg, o terminal já passou ao id novo e está sendo trazido de volta: nada a trocar aqui.
      const foiParaSegundoPlano = classificarTroca(id, registro.claudeSessionId, idNovo, efeito.transcricao, 0)
      if (foiParaSegundoPlano || evento.source !== 'resume') idNovo = null
    }
    if (idNovo) mudanca.claudeSessionId = idNovo
    if (efeito.transcricao && efeito.transcricao !== registro.transcricao && (idNovo || efeito.claudeSessionId === registro.claudeSessionId)) {
      mudanca.transcricao = efeito.transcricao
    }
    if (efeito.ultimaMensagem !== null) mudanca.ultimaMensagem = efeito.ultimaMensagem
    if (Object.keys(mudanca).length) catalogo.mudar(id, mudanca, Boolean(mudanca.claudeSessionId))
    if (idNovo) log(`terminal ${id}: o terminal passou para outra sessão do Claude Code; o vínculo com a task anterior caiu`)
    const espera = esperaDoSubagente(esperasDeSubagente.get(id) ?? null, evento, vivo.estado, efeito)
    if (espera.espera) esperasDeSubagente.set(id, espera.espera)
    else esperasDeSubagente.delete(id)
    if (efeito.estado) mudarEstado(id, efeito.estado)
    else if (espera.estado) mudarEstado(id, espera.estado, true)
    aplicarAosSubagentesDe(id, evento, catalogo.obter(id) ?? registro)
    if (evento.hook_event_name === 'Stop' || evento.hook_event_name === 'SubagentStop') deps.aoParar?.((catalogo.obter(id) ?? registro).claudeSessionId)
    // Gancho novo da própria sessão confirma o estado: a contagem da reserva pela tela recomeça. Gancho de dentro de
    // um subagente não diz nada do estado da sessão (Decisão 44).
    if (!doSubagente(evento) && evento.hook_event_name !== 'SubagentStart' && evento.hook_event_name !== 'SubagentStop') {
      vivo.divergenteDesde = null
      vivo.divergente = null
    }
    // S2 do mapa dos travamentos: o PreToolUse e o PostToolUse de um worker trabalhando não mudam nada do que se vê, e
    // cada aoMudar refazia o retrato inteiro. A mudança de estado já avisou pelo mudarEstado.
    if (assinaturaDoGancho(id) !== antes) deps.aoMudar()
  }

  // ---- subagentes ----

  const pastaDe = (r: RegistroDeSessao): string | null => pastaDosSubagentes(r.transcricao, r.claudeSessionId)

  /** Lista da transcrição: sem fim e sem processo vivo que o rode, interrompido (M6). */
  const lerDaTranscricao = (r: RegistroDeSessao): SubagenteDaSessao[] => daTranscricao(lerTodosOsMetas(pastaDe(r)), false)

  function aplicarAosSubagentesDe(id: string, evento: EventoDeGancho, r: RegistroDeSessao): void {
    let antes = subagentes.get(id) ?? vazioDeSubagentes()
    // Retomada: a lista parte do que a transcrição já tem; os ganchos novos somam a ela (M6).
    if (evento.hook_event_name === 'SessionStart' && evento.source === 'resume' && !antes.lista.length) antes = { ...antes, lista: lerDaTranscricao(r) }
    const depois = aplicarAosSubagentes(antes, evento, agora())
    subagentes.set(id, depois)
    // Item novo, do SubagentStart ou do resultado do Agent em segundo plano: o .meta.json completa.
    if (depois.lista === antes.lista) return
    const ja = new Set(antes.lista.map((x) => x.id))
    for (const x of depois.lista) if (!ja.has(x.id)) completarPelaTranscricao(id, x.id, 0)
  }

  /** Descrição, pai e workflow pelo .meta.json, que aparece pouco depois do SubagentStart (Decisão 43). */
  function completarPelaTranscricao(id: string, agentId: string, tentativa: number): void {
    const espera = setTimeout(() => {
      esperasDoMeta.delete(espera)
      const r = catalogo.obter(id)
      if (!r || !subagentes.get(id)?.lista.some((x) => x.id === agentId)) return
      const lido = lerMeta(pastaDe(r), agentId)
      if (!lido) {
        if (tentativa + 1 < TENTATIVAS_DO_META) completarPelaTranscricao(id, agentId, tentativa + 1)
        return
      }
      const atual = subagentes.get(id) as EstadoDosSubagentes
      subagentes.set(id, { ...atual, lista: atual.lista.map((x) => (x.id === agentId ? mesclarMeta(x, lido.meta, lido.workflow) : x)) })
      deps.aoMudar()
    }, INTERVALO_DO_META_MS)
    espera.unref?.()
    esperasDoMeta.add(espera)
  }

  /**
   * Reserva do fim (M11, Decisão 47): um SubagentStop que não chegou (canal, gancho lento) não deixa o subagente
   * trabalhando para sempre. Trabalhando há mais de 10 s, com "finished" no .meta.json (ou resultado no journal do
   * workflow): terminou. Cada terminal é conferido no máximo a cada 5 s.
   */
  function atualizarSubagentes(): boolean {
    const tempo = agora()
    let mudou = false
    for (const [id, s] of subagentes) {
      if (!vivos.has(id) || tempo - (conferidoEm.get(id) ?? 0) < RESERVA_DO_FIM_CADA_MS) continue
      const velhos = s.lista.filter((x) => x.estado === 'trabalhando' && tempo - x.inicio > RESERVA_DO_FIM_APOS_MS)
      if (!velhos.length) continue
      conferidoEm.set(id, tempo)
      const r = catalogo.obter(id)
      if (!r) continue
      const pasta = pastaDe(r)
      const terminados = new Set(velhos.filter((x) => lerMeta(pasta, x.id)?.terminou).map((x) => x.id))
      if (!terminados.size) continue
      subagentes.set(id, { ...s, lista: s.lista.map((x) => (terminados.has(x.id) && x.estado === 'trabalhando' ? { ...x, estado: 'terminou', fim: tempo } : x)) })
      mudou = true
    }
    return mudou
  }

  /** Subagentes para o retrato: os da memória; encerrada sem memória (app reaberto), os da transcrição, lidos uma vez. */
  function subagentesDe(r: RegistroDeSessao, viva: boolean): SubagenteDaSessao[] {
    const s = subagentes.get(r.id)
    if (s) return s.lista
    if (viva || !r.claudeSessionId) return []
    const chave = [r.claudeSessionId, r.transcricao ?? ''].join('|')
    let lidos = subagentesLidos.get(chave)
    if (!lidos) {
      lidos = lerDaTranscricao(r)
      subagentesLidos.set(chave, lidos)
    }
    return lidos
  }

  /** Guarda um aviso ao orquestrador na pasta da task do worker. Falha de disco vai para o log. */
  function guardar(r: RegistroDeSessao, aviso: AvisoNovo): void {
    const projeto = deps.projeto(r.projetoId)
    if (!projeto || !r.task) return
    try {
      guardarAviso(projeto.caminho, r.task, aviso)
    } catch (erro) {
      log(`aviso ${aviso.tipo} de ${r.id}: ${(erro as Error).message}`)
    }
  }

  /**
   * O worker parou sem o orquestrador esperar por ele: evento na task e aviso guardado na pasta dela (D-005), que sai
   * quando o orquestrador da task, quem quer que seja na hora, estiver vivo e parado. O mesmo worker parado duas
   * vezes antes da entrega gera um aviso só (mesma chave).
   */
  function aoWorkerParar(id: string): void {
    const r = catalogo.obter(id)
    // Um `esperar` por ele segurado pela ponte (chegou com o app fora) também conta: ele responde a parada.
    if (!r?.task || !r.orquestrador || workers.esperado(id) || ponte?.esperando(id)) return
    const projeto = deps.projeto(r.projetoId)
    if (projeto) {
      try {
        deps.registrarEvento(projeto.caminho, r.task, { tipo: 'worker-terminou', ator: 'app', workerApp: id, resumo: r.titulo })
      } catch (erro) {
        log(`worker-terminou de ${id}: ${(erro as Error).message}`)
      }
    }
    guardar(r, { tipo: 'worker-parou', chave: `worker-parou:${id}`, texto: workers.avisoDeWorkerParado(id, r.task) })
  }

  /**
   * O estado que a tela mostra agora: pedido aberto (menu ou permissão), trabalhando ou parado. O Claude Code 2.1
   * mostra "esc to interrupt" no rodapé só enquanto trabalha (visto na sonda), e o spinner redesenha a tela sem
   * parar: rodapé de trabalho ou saída recente contam como trabalhando. Parado é tela quieta e sem esse rodapé.
   */
  async function estadoDaTela(id: string, vivo: Vivo, tempo: number): Promise<EstadoSessao> {
    const linhas = (await gerente.espelho(id)?.linhas()) ?? []
    if (menuAberto(linhas)) return 'waiting'
    if (trabalhandoNaTela(linhas) || tempo - vivo.ultimaSaida < SAIDA_RECENTE_MS) return 'working'
    return 'done'
  }

  /**
   * Reserva da Decisão 14. Há turnos que terminam sem gancho: recusar uma permissão com Esc, interromper com Esc
   * (o Stop não dispara), um Stop maior que o limite do canal. Quando a tela contradiz o estado dos ganchos por
   * mais de 2,5 s, vale a tela. Sem ganchos (Codex, ou ganchos que não chegaram), o estado é sempre o da tela.
   */
  async function atualizarAproximados(): Promise<boolean> {
    let mudou = false
    const tempo = agora()
    for (const [id, vivo] of [...vivos]) {
      // Processo que ainda não abriu no serviço: não há tela para ler.
      if (!vivo.abriu) continue
      // Reanexado sem ligação: nenhum gancho vai chegar; a tela, já carregada, vale na hora (Decisão 95).
      if (!vivo.ganchos && vivo.ligacao !== 'perdida' && tempo - vivo.abertoEm < ESPERA_DO_PRIMEIRO_GANCHO_MS) continue
      if (vivo.estado === 'done' && vivo.ganchos) continue
      const tela = await estadoDaTela(id, vivo, tempo)
      // Leitura feita para um parado que a tela já desmentiu: a do próximo parado é outra.
      if (tela !== 'done' && ultimasDoOpencode.get(id) === 'lida') ultimasDoOpencode.delete(id)
      if (tela === vivo.estado) {
        vivo.divergenteDesde = null
        continue
      }
      // Com ganchos, "parado" pela tela só vale depois do tempo de tolerância; sem ganchos, vale na hora.
      if (vivo.ganchos) {
        if (vivo.divergenteDesde === null || vivo.divergente !== tela) {
          vivo.divergenteDesde = tempo
          vivo.divergente = tela
          continue
        }
        if (tempo - vivo.divergenteDesde < DIVERGENCIA_TOLERADA_MS) continue
      }
      // OpenCode (sem ganchos): parado só depois de a última resposta sair do export da sessão.
      if (tela === 'done' && esperaAUltimaDoOpencode(id, vivo)) continue
      mudarEstado(id, tela)
      mudou = true
    }
    return mudou
  }

  // ---- abrir terminais ----

  /**
   * Modelo e effort pedidos para a linha do `claude`; nulos: o padrão. Conversas usam o padrão; orquestradores, o perfil
   * do modo de gasto da conversa (`escolhaDoOrquestrador`), que é o padrão na conversa sem modo.
   */
  type EscolhaDaLinha = { modelo: string | null; effort: string | null }

  /**
   * Decisões 75 e 76: modo, modelo e effort de toda retomada de orquestrador. Vale o modo atual da conversa (o
   * `C-xxxxxx.json`); o do catálogo só quando o arquivo sumiu ou está ilegível; sem nenhum, sem flags (M12).
   */
  function escolhaDoOrquestrador(projetoCaminho: string | undefined, conversa: string | null, r: RegistroDeSessao | null): EscolhaDoOrquestrador {
    let doArquivo: { gasto?: unknown } | null = null
    if (projetoCaminho && conversa) {
      try {
        doArquivo = lerConversa(projetoCaminho, conversa) as { gasto?: unknown } | null
      } catch (erro) {
        log(`conversa ${conversa}: não consegui ler o modo de gasto (${(erro as Error).message}); vale o do catálogo`)
      }
    }
    const gasto = doArquivo ? (ehGasto(doArquivo.gasto) ? doArquivo.gasto : null) : ehGasto(r?.gasto) ? r.gasto : null
    return escolhaDoGasto(gasto)
  }

  /** O processo do orquestrador vai abrir com esta escolha: o catálogo guarda como ele abriu (M7). */
  const comoAbriu = (e: EscolhaDoOrquestrador): Pick<RegistroDeSessao, 'gasto' | 'modelo' | 'effort'> => ({ gasto: e.gasto, modelo: e.modelo, effort: e.effort })

  /**
   * Linha do `claude`. O orquestrador abre e retoma com `--disallowedTools` (P-1 da revisão de tokens); o worker nega
   * as dele pelo settings. O `--model` e o `--effort` do worker vêm depois dos argumentos extras da preferência: com
   * dois na linha, vale o último (Decisões 34 e 40). Só saem de listas fixas (`@shared/modelos`); o motivo nunca vem
   * aqui.
   *
   * No PC preparado do modo escritório (U3, `escritorioNaLinha()` não nulo), três coisas mudam e nenhuma é acrescentada
   * fora delas: o `--settings` nega a leitura das pastas das outras pessoas (M15, Decisão 142), a sessão numa worktree
   * ganha `--add-dir=<raiz>` depois do `--disallowedTools` (M12) e os extras perdem o bypass, o `--permission-mode`, o
   * `--add-dir` e o `--settings` (M13, Decisão 143). Com ele nulo (o padrão), a linha é a de sempre (AT-ESC-01).
   *
   * `computer` (DESIGN_COMPUTER_USE_NO_APP, C2): a sessão `id` abre com computer use. A cada abertura e retomada, a
   * central confere a cópia do servidor e o `--mcp-config`, e o `--settings` sai conferido, com as regras dos caminhos
   * protegidos no `negar` (Decisões 147 e 152); com tudo certo, `--mcp-config=<arquivo>` vai depois do
   * `--disallowedTools` e antes dos extras, sem `--strict-mcp-config`. Se algo falhar, a sessão abre sem o
   * `--mcp-config`, com o `--settings` de sempre, e o motivo vai ao cabeçalho, ao log e à notificação.
   */
  function argumentosDoClaude(
    papel: PapelNoApp,
    projetoId: string,
    sessao: { nova?: string; retomar?: string },
    pedido: string | null,
    escolha: EscolhaDaLinha,
    worktree: WorktreeDoWorker | null,
    computer: { id: string } | null = null
  ): string[] {
    const args = sessao.retomar ? ['--resume', sessao.retomar] : ['--session-id', sessao.nova as string]
    const esc = deps.escritorioNaLinha?.() ?? null
    const outras = esc ? regrasDasOutrasPessoas(esc.pastaBase, esc.pessoa, deps.listarSubpastas ?? listarSubpastas) : null
    if (outras?.motivo) log(outras.motivo)
    if (outras?.puladas.length) log(`modo escritório: fora das regras de leitura negada (nome que a regra do nome recusa): ${outras.puladas.join(', ')}`)
    if (outras?.alemDoLimite.length) log(`modo escritório: fora das regras de leitura negada (passou do teto de ${outras.regras.length} regras): ${outras.alemDoLimite.length} pasta(s), a primeira ${outras.alemDoLimite[0]}`)
    const negar = outras?.regras ?? []
    // No serviço, o --settings da geração dele (Decisão 97); dentro do app, o de sempre. `iniciarProcesso` escolhe o
    // mesmo modo na mesma volta. Nos dois, o worker abre e retoma com o settings dele (segredos negados); orquestrador
    // e conversa, com o comum (P1 de AJUSTES_ORQUESTRACAO). Todos levam as skills desligadas no projeto da sessão
    // (P-4): a lista do app menos as liberadas nele; projeto que saiu da lista, a lista toda. Sem conseguir levá-las, a
    // sessão abre com o settings de sempre.
    const worker = papel === 'worker'
    const servico = usaServico() ? (deps.servico as ServicoDasSessoes) : null
    const desligadas = skillsDesligadas(deps.projeto(projetoId)?.skillsLiberadas)
    const comComputer = computer ? computerDaAbertura(computer.id, worker, servico, desligadas, negar) : null
    if (computer) {
      if (comComputer) mcpDaAbertura.set(computer.id, `--mcp-config=${comComputer.mcp}`)
      else mcpDaAbertura.delete(computer.id)
    }
    const settings =
      comComputer?.settings ??
      (servico
        ? ((worker ? servico.settingsDoWorker?.(desligadas, negar) : null) ?? servico.settings(desligadas, negar))
        : ((desligadas.length || negar.length ? deps.settingsComSkills?.(worker, desligadas, negar) : null) ?? (worker ? deps.settingsDoWorker : null) ?? deps.settings))
    if (settings) args.push('--settings', settings)
    // O orquestrador sem as ferramentas embutidas que não usa (P-1): o settings comum serve também às conversas do
    // Marcus, então o corte vai na linha. Com `=`: a flag aceita vários valores e, separada, engoliria o pedido.
    if (papel === 'orquestrador') args.push(`--disallowedTools=${FERRAMENTAS_FORA_DO_ORQUESTRADOR.join(',')}`)
    // Computer use (C2): com `=`, como o `--disallowedTools`; repetido em toda retomada, porque o `--resume` não o guarda.
    // Na Tarefa (T11), as ferramentas do servidor não pedem permissão: a lista de apps dela é a aprovação. As outras
    // ferramentas seguem o modo de permissão do Marcus. Só com o servidor de fato na linha.
    if (comComputer) args.push(`--mcp-config=${comComputer.mcp}`)
    if (comComputer && papel === 'tarefa') args.push(`--allowedTools=${FERRAMENTAS_DA_TAREFA}`)
    const extras = deps.argumentosExtras()
    if (esc) {
      args.push(...addDirDaSessao(worktree, esc.pastaBase))
      const { mantidos, ignorados } = filtrarExtras(extras)
      if (ignorados.length) log(`sessão ${sessao.nova ?? sessao.retomar}: modo escritório, ignorei nos argumentos extras ${ignorados.join(' ')}`)
      args.push(...mantidos)
    } else args.push(...extras)
    if (escolha.modelo) args.push('--model', escolha.modelo)
    // --effort não persiste no --resume (A-M9): a retomada sempre repassa o gravado.
    if (escolha.effort) args.push('--effort', escolha.effort)
    if (pedido) args.push(pedido)
    return args
  }

  /**
   * Computer use na abertura (Decisão 152): a central confere a cópia e o `--mcp-config`; o `--settings` sai com as
   * regras dos caminhos protegidos, o gancho deste build conferido e o arquivo regravado se diferir. Nulo quando algo
   * falhou: o motivo fica para o cabeçalho (`naoSubiu`) e vai ao log e à notificação.
   */
  function computerDaAbertura(
    id: string,
    worker: boolean,
    servico: ServicoDasSessoes | null,
    desligadas: readonly string[],
    negar: readonly string[]
  ): { settings: string; mcp: string } | null {
    const c = deps.computer
    const falhou = (motivo: string): null => {
      naoSubiu.set(id, motivo)
      if (c) c.naoSubiu(id, motivo)
      else log(`sessão ${id}: abriu sem o computer use (${motivo})`)
      return null
    }
    if (!c) return falhou('o computer use não está disponível neste Houdini')
    const indisponivel = c.indisponivel()
    if (indisponivel) return falhou(indisponivel)
    const preparo = c.preparar()
    if ('motivo' in preparo) return falhou(preparo.motivo)
    const comRegras = [...negar, ...c.regras()]
    let settings: string | null = null
    try {
      settings = servico
        ? ((worker ? servico.settingsDoWorker?.(desligadas, comRegras, true) : null) ?? servico.settings(desligadas, comRegras, true))
        : (deps.settingsComSkills?.(worker, desligadas, comRegras, true) ?? null)
    } catch (erro) {
      return falhou((erro as Error).message)
    }
    if (!settings) return falhou('o --settings com as travas do computer use não foi gravado')
    naoSubiu.delete(id)
    return { settings, mcp: preparo.mcp }
  }

  /**
   * comPedido: o agente abre já com um pedido (trabalhando); sem ele, numa retomada, abre parado esperando o Marcus.
   * retomada: abre com --resume (a saída logo depois, com erro, ganha explicação).
   */
  function iniciarProcesso(registro: RegistroDeSessao, argumentos: string[], comPedido: boolean, retomada = false): void {
    const comando = localizarAgente(registro.agente)
    if (!comando) throw new RecusaDoApp(mensagemDeAgenteAusente(registro.agente))
    const doAgente = registro.agente === 'opencode' ? variaveisDoOpencode(registro, registro.modelo ?? null) : {}
    // Um pedido de encerrar de antes (processo que não saiu) não cala as paradas do processo novo.
    saidasSemAviso.delete(registro.id)
    const ficha = canal.novaFicha(registro.id)
    fichas.set(registro.id, ficha)
    // Computer use (C7, Decisão 147): a sessão abriu com o `--mcp-config` do app; o gancho passa a negar os caminhos
    // protegidos. Um `--mcp-config=` nos argumentos extras não conta (M1).
    const doApp = mcpDaAbertura.get(registro.id)
    mcpDaAbertura.delete(registro.id)
    const comComputer = registro.agente === 'claude' && doApp !== undefined && argumentos.includes(doApp)
    const doComputer: Record<string, string> = comComputer && deps.computer ? { ORQ_APP_COMPUTER: '1', ORQ_APP_PROTEGIDOS: deps.computer.protegidosNoAmbiente() } : {}
    const doServico = usaServico() ? (deps.servico as ServicoDasSessoes).spawn : null
    try {
      gerente.abrir({
        id: registro.id,
        comando,
        argumentos,
        pasta: registro.pasta,
        cols: COLUNAS,
        rows: LINHAS,
        // O canal do app vai no pedido. Um serviço com a capacidade `canal` (onda 2) põe o dele por cima, e o terminal
        // passa à ligação `servico` quando abre (`aoAbrir`); um serviço da onda 1 o deixa como está (M22). O papel diz
        // ao gancho se a trava dos workers vale nesta sessão (U1 de AJUSTES_ORQUESTRACAO, Decisão 1); o serviço o
        // mantém, porque só põe as variáveis do canal por cima.
        variaveis: { ...doAgente, ...doComputer, ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: registro.id, ORQ_APP_FICHA: ficha, ORQ_APP_PAPEL: registro.papel },
        // O modo em vigor (Decisão 93): no serviço, o processo sobrevive ao app; falha de abertura chega como saída -1.
        ...(doServico
          ? {
              spawn: (arquivo: string, args: string[], opcoes: Parameters<Spawn>[2]) => {
                const processo = doServico(arquivo, args, opcoes)
                remotos.set(registro.id, processo)
                return processo
              }
            }
          : {})
      })
    } catch (erro) {
      canal.esquecer(registro.id)
      if (!gerente.vivo(registro.id)) remotos.delete(registro.id)
      throw erro
    }
    if (!subagentes.has(registro.id)) subagentes.set(registro.id, vazioDeSubagentes())
    emVigor.set(registro.id, comComputer)
    // M1: a central só atende o terminal que abriu com o `--mcp-config` do app, com a programada na Tarefa.
    deps.computer?.abriu(registro.id, comComputer ? { programada: registro.papel === 'tarefa' ? (registro.programada ?? '') : null } : null)
    // Orquestrador e worker: o catálogo guarda como o processo abriu (a chave é a do `C-xxxxxx.json` da conversa; o
    // worker cai nela só quando a conversa sumiu, C7). Sessão `conversa`: o catálogo é a chave, e fica como o Marcus deixou.
    if ((registro.papel === 'orquestrador' || registro.papel === 'worker') && registro.agente === 'claude' && (registro.computerUse === true) !== comComputer) {
      catalogo.mudar(registro.id, { computerUse: comComputer })
    }
    // M1: o selo guarda o mesmo "como abriu" (orquestrador, worker e Tarefa); na sessão `conversa`, a chave é do Marcus.
    if (registro.agente === 'claude' && registro.papel !== 'conversa') deps.computer?.selarChave(chaveDaSessao(registro.id), comComputer)
    const tempo = agora()
    const estado: EstadoSessao = comPedido ? 'working' : 'done'
    // No serviço o processo só existe quando o `abrir` responde (`aoAbrir`); dentro do app, já existe.
    vivos.set(registro.id, { estado, desde: tempo, ganchos: false, ligacao: 'app', abriu: !gerente.remoto(registro.id), abertoEm: tempo, ultimaSaida: tempo, divergenteDesde: null, divergente: null })
    if (retomada) retomadas.set(registro.id, tempo)
    else retomadas.delete(registro.id)
    situacoes.delete(registro.id)
    // Viva: a marca já vai para o disco agora (D-003). Se o app morrer sem o "Sair" (kill do instalador, Gerenciador de
    // Tarefas, Ctrl+C do `npm run dev`), a próxima abertura ainda sabe que ela estava aberta. Sai quando ela encerra.
    catalogo.mudar(registro.id, { encerradaEm: null, codigoSaida: null, estado, viviaAoSair: true, estadoAoSair: null }, true)
    deps.aoMudar()
  }

  type NovoTerminal = {
    agente: Agente
    papel: PapelNoApp
    projeto: Projeto
    pasta: string
    titulo: string
    task: string | null
    conversa: string | null
    orquestrador: string | null
    worktree: WorktreeDoWorker | null
    pedido: string
    /** Worker: modelo e effort já validados contra o catálogo do agente (`@shared/modelos`); nulos abrem no padrão dele. */
    modelo: string | null
    effort: string | null
    /** Papel `tarefa` (U4): a programada e o computer use dela, gravados no catálogo antes de o processo abrir. */
    programada?: string | null
    computerUse?: boolean
  }

  /** O `--log-file` do agy deste terminal (a pasta é criada aqui); nulo para os outros agentes ou sem a pasta. */
  function logDoAgyDe(r: RegistroDeSessao): string | null {
    if (r.agente !== 'agy' || !deps.logsDoAgy) return null
    try {
      mkdirSync(deps.logsDoAgy, { recursive: true })
    } catch {
      return null
    }
    return logDoAgy(deps.logsDoAgy, r.id)
  }

  /** Codex, agy e OpenCode: o id da sessão do CLI, o gravado ou descoberto agora (e então gravado no registro). */
  function sessaoExterna(r: RegistroDeSessao): string | null {
    const id = idDaSessaoExterna(r, { casaDoCodex: deps.casaDoCodex ?? casaPadraoDoCodex(), logsDoAgy: deps.logsDoAgy ?? null })
    if (id && id !== r.sessaoDoAgente) {
      catalogo.mudar(r.id, { sessaoDoAgente: id }, true)
      log(`terminal ${r.id}: sessão do ${r.agente} ${id}`)
    }
    return id
  }

  /**
   * OpenCode, na abertura e na retomada: recusa a pasta do worker com arquivo de segredo (o grep dele não respeita o
   * `read: deny`) e devolve a config segura do ambiente, com o modelo gravado (o OpenCode sempre abre com um,
   * `conferirEscolha`). O orquestrador (ensaio fechado) abre em projeto com `.env`, por decisão do Marcus, com a
   * leitura e a edição dos segredos negadas na config dele, a skill `orq` e as permissões do orquestrador.
   */
  function variaveisDoOpencode(r: Pick<RegistroDeSessao, 'pasta' | 'papel' | 'projetoId'>, modelo: string | null): Record<string, string> {
    if (!modelo) throw new RecusaDoApp('o OpenCode abre só com um modelo escolhido (--modelo provedor/modelo)')
    if (r.papel === 'orquestrador') {
      const projeto = deps.projeto(r.projetoId)
      if (!projeto) throw new RecusaDoApp('projeto desconhecido')
      return ambienteDoOrquestradorNoOpencode(modelo, { skill: skillDoOrquestrador, projeto: projeto.caminho })
    }
    const pasta = r.pasta
    const segredo = segredoNaPasta(pasta)
    if (segredo) throw new RecusaDoApp(`a pasta do worker tem ${segredo}; o OpenCode não abre em pasta com .env, chave ou certificado (o grep dele lê esses arquivos)`)
    return ambienteDoOpencode(modelo)
  }

  const semSessaoExterna = (r: RegistroDeSessao): string => `não achei a sessão do ${nomeDoAgente(r.agente as Exclude<Agente, 'claude'>)} deste terminal para retomar`

  function abrirNovo(novo: NovoTerminal): RegistroDeSessao {
    const id = novoId()
    // OpenCode: a pasta e o modelo conferidos antes de existir registro (a abertura confere de novo, como a retomada).
    if (novo.agente === 'opencode') variaveisDoOpencode({ pasta: novo.pasta, papel: novo.papel, projetoId: novo.projeto.id }, novo.modelo)
    const claudeSessionId = novo.agente === 'claude' ? randomUUID() : null
    // O OpenCode abre com o id que o app escolhe (`--session`, que cria), já gravado para a retomada.
    const sessaoDoAgente = novo.agente === 'opencode' ? novoIdDeSessaoDoOpencode(agora()) : null
    const registro = catalogo.criar({
      id,
      agente: novo.agente,
      papel: novo.papel,
      projetoId: novo.projeto.id,
      projeto: novo.projeto.nome,
      pasta: novo.pasta,
      claudeSessionId,
      titulo: novo.titulo,
      task: novo.task,
      conversa: novo.conversa,
      orquestrador: novo.orquestrador,
      worktree: novo.worktree,
      modelo: novo.modelo,
      effort: novo.effort,
      ...(sessaoDoAgente ? { sessaoDoAgente } : {}),
      ...(novo.papel === 'tarefa' ? { programada: novo.programada ?? null, computerUse: novo.computerUse === true } : {})
    })
    const escolha = { modelo: novo.modelo, effort: novo.effort }
    // Computer use (C7): o worker do Claude Code herda a chave da conversa do orquestrador que o abre; a Tarefa (T11)
    // abre com o da programada.
    const computer =
      novo.agente !== 'claude' ? null : novo.papel === 'worker' ? computerNaAbertura(registro, computerDoWorker(registro)) : novo.papel === 'tarefa' ? computerNaAbertura(registro, novo.computerUse === true) : null
    const argumentos =
      novo.agente === 'claude'
        ? argumentosDoClaude(novo.papel, novo.projeto.id, { nova: claudeSessionId as string }, novo.pedido, escolha, novo.worktree, computer)
        : argumentosDoAgenteExterno(novo.agente, novo.pedido, escolha, logDoAgyDe(registro), sessaoDoAgente)
    if (novo.pedido) digitados.lembrar(id, novo.pedido, 'abertura')
    iniciarProcesso(registro, argumentos, true)
    if (novo.agente === 'opencode' && novo.pedido && novo.modelo) {
      pedidosDoOpencode.add(id)
      void entregarPedidoDoOpencode(id, novo.pedido, novo.modelo).finally(() => pedidosDoOpencode.delete(id))
    }
    return registro
  }

  /** Workers do OpenCode cujo pedido inicial ainda não foi digitado: o orquestrador não escreve neles antes. */
  const pedidosDoOpencode = new Set<string>()

  /**
   * Worker ou orquestrador do OpenCode que a tela mostra parado e o export ainda não foi lido: começa a leitura (sem
   * segurar o laço) e diz para esperar. Os outros agentes, e o OpenCode sem exportador ou com a leitura feita, seguem
   * na hora. No orquestrador, o aviso só sai depois disso: parado com a última mensagem já lida.
   */
  function esperaAUltimaDoOpencode(id: string, vivo: Vivo): boolean {
    const r = catalogo.obter(id)
    const exportar = deps.exportarDoOpencode
    if (r?.agente !== 'opencode' || (r.papel !== 'worker' && r.papel !== 'orquestrador') || !r.sessaoDoAgente || !exportar) return false
    const leitura = ultimasDoOpencode.get(id)
    if (leitura === 'lida') {
      ultimasDoOpencode.delete(id)
      return false
    }
    if (leitura === 'lendo') return true
    ultimasDoOpencode.set(id, 'lendo')
    void lerUltimaDoOpencode(id, r.sessaoDoAgente, exportar).finally(() => {
      if (vivos.get(id) === vivo && ultimasDoOpencode.get(id) === 'lendo') ultimasDoOpencode.set(id, 'lida')
      else ultimasDoOpencode.delete(id)
    })
    return true
  }

  /** A última resposta do OpenCode, do export da sessão, gravada como `ultimaMensagem`. Falha fica no log e não muda nada. */
  async function lerUltimaDoOpencode(id: string, sessao: string, exportar: (sessao: string) => Promise<unknown>): Promise<void> {
    try {
      let ultima: ReturnType<typeof ultimaRespostaDoOpencode> = null
      for (let tentativa = 1; tentativa <= TENTATIVAS_DA_ULTIMA_DO_OPENCODE; tentativa += 1) {
        if (tentativa > 1) await pausa(INTERVALO_DA_ULTIMA_DO_OPENCODE_MS)
        ultima = ultimaRespostaDoOpencode(await exportar(sessao))
        if (ultima?.parado) break
      }
      if (!ultima) return log(`terminal ${id}: não consegui ler a última resposta do OpenCode (export da sessão ${sessao})`)
      if (!catalogo.obter(id) || catalogo.obter(id)?.ultimaMensagem === ultima.texto) return
      catalogo.mudar(id, { ultimaMensagem: ultima.texto })
      deps.aoMudar()
    } catch (erro) {
      log(`terminal ${id}: a última resposta do OpenCode não foi lida: ${(erro as Error).message}`)
    }
  }

  /**
   * O pedido inicial do OpenCode, digitado como o Marcus faria assim que a TUI mostra o campo vazio com o modelo da
   * config no rodapé (`telaProntaParaOPedido`). Depois de `ESPERA_DO_MODELO_DO_OPENCODE_MS` sem o modelo no rodapé,
   * basta o campo. Processo que saiu ou tela que não ficou pronta a tempo: fica no log, e o orquestrador vê o worker
   * parado.
   */
  async function entregarPedidoDoOpencode(id: string, pedido: string, modelo: string): Promise<void> {
    // Por voltas, não pelo relógio: a pausa é a dos testes também.
    for (let volta = 1; volta * INTERVALO_DO_PEDIDO_DO_OPENCODE_MS <= LIMITE_DO_PEDIDO_DO_OPENCODE_MS; volta += 1) {
      await pausa(INTERVALO_DO_PEDIDO_DO_OPENCODE_MS)
      const vivo = vivos.get(id)
      if (!vivo || !gerente.vivo(id)) return log(`terminal ${id}: o OpenCode saiu antes de receber o pedido inicial`)
      if (!vivo.abriu || digitando.has(id)) continue
      const { linhas } = await lerTela(id)
      if (!telaProntaParaOPedido(linhas, modelo, volta * INTERVALO_DO_PEDIDO_DO_OPENCODE_MS > ESPERA_DO_MODELO_DO_OPENCODE_MS)) continue
      try {
        await digitar(id, pedido)
      } catch (erro) {
        log(`terminal ${id}: o pedido inicial do OpenCode não foi digitado: ${(erro as Error).message}`)
      }
      return
    }
    log(`terminal ${id}: a tela do OpenCode não ficou pronta para o pedido inicial em ${LIMITE_DO_PEDIDO_DO_OPENCODE_MS / 1000} s`)
  }

  // ---- workers ----

  const paraWorker = (r: RegistroDeSessao): WorkerDoApp => {
    const vivo = vivos.get(r.id)
    return {
      id: r.id,
      task: r.task,
      projetoId: r.projetoId,
      orquestrador: r.orquestrador,
      estado: vivo?.estado ?? 'done',
      encerrada: !vivo,
      ultimaMensagem: r.ultimaMensagem,
      titulo: r.titulo,
      pasta: r.pasta,
      agente: r.agente,
      worktree: r.worktree,
      // Sessões gravadas antes desta frente não têm os campos: padrão (M9, M16).
      modelo: r.modelo ?? null,
      effort: r.effort ?? null
    }
  }

  const retratoDoUso = deps.retratoDoUso
  const workers = criarWorkers({
    vinculoDoTerminal: (terminal, task) => deps.vinculoDoTerminal(terminal, task),
    // A Tarefa proposta pelo orquestrador (T14) com `--computer-use` passa pela mesma conferência do formulário (U4).
    computerDaTarefa: () => {
      const c = deps.computer
      const conferir = c?.conferirAppDaTarefa
      return c && conferir ? { indisponivel: c.indisponivel(), conferirApp: (executavel: unknown) => conferir.call(c, executavel) } : null
    },
    ...(deps.catalogoDeModelos ? { catalogoDe: deps.catalogoDeModelos } : {}),
    // O total da task pela chave do painel (`projetoId/task`), no momento do pedido (U2, Decisão 6).
    // Com os formatos não reconhecidos, para o "formato desconhecido" do painel ir também para o registro (A1).
    ...(retratoDoUso
      ? {
          consumoDaTask: (projetoId: string, task: string) => {
            const uso = retratoDoUso()
            return consumoNaConclusao(uso.tasks[`${projetoId}/${task}`], new Date(agora()), uso.formatos)
          }
        }
      : {}),
    async abrirTerminal(p) {
      const projeto = deps.projeto(p.projetoId)
      if (!projeto) throw new RecusaDeWorker('projeto desconhecido')
      return abrirNovo({ agente: p.agente, papel: 'worker', projeto, pasta: p.pasta, titulo: p.titulo, task: p.task, conversa: null, orquestrador: p.orquestrador, worktree: p.worktree, pedido: p.pedidoInicial, modelo: p.modelo, effort: p.effort }).id
    },
    worker: (id) => {
      const r = catalogo.obter(id)
      return r && r.papel === 'worker' ? paraWorker(r) : null
    },
    workersDaTask: (projetoId, task) => catalogo.lista().filter((r) => r.papel === 'worker' && r.projetoId === projetoId && r.task === task).map(paraWorker),
    digitar: (id, texto) => {
      digitados.lembrar(id, texto, 'orquestrador')
      return digitar(id, texto)
    },
    // Pedido aberto, agente trabalhando, rascunho do Marcus, terminal abrindo, outro texto sendo digitado ou o pedido
    // inicial do OpenCode ainda por digitar: o orquestrador não escreve.
    telaComPedido: async (id) => {
      const tela = await lerTela(id)
      const vivo = vivos.get(id)
      return !vivo || !pronto(vivo) || digitando.has(id) || pedidosDoOpencode.has(id) || impedimentoNaTela(tela.linhas, exigeCampo(id, vivo), tela.semApagado) !== null
    },
    async encerrar(id) {
      if (gerente.vivo(id)) saidasSemAviso.add(id)
      gerente.encerrar(id)
      for (let i = 0; i < 50 && gerente.vivo(id); i += 1) await new Promise((r) => setTimeout(r, 100))
    },
    registrarEvento: deps.registrarEvento,
    // A mesma chave do aviso guardado em `aoWorkerParar`.
    avisoLido: (caminho, task, id) => descartarAviso(caminho, task, `worker-parou:${id}`),
    eventosDaTask: (caminho, task) => lerEventos(pastaTask(caminho, task), 100_000) as Record<string, unknown>[],
    mudarTask(id, task) {
      catalogo.mudar(id, { task }, true)
      deps.aoMudar()
    },
    criarWorktree,
    removerWorktree,
    limitePorTask: deps.limiteDeWorkers()
  })

  // ---- escrever ----

  /**
   * O agente terminou de abrir: um gancho já chegou, ou passou o tempo de abertura sem nenhum (Codex, ou ganchos que
   * não chegam). Antes disso o texto iria para um agente que ainda desenha a tela e se perderia (I4).
   */
  const pronto = (vivo: Vivo): boolean => vivo.abriu && (vivo.ganchos || vivo.ligacao === 'perdida' || agora() - vivo.abertoEm > ABERTURA_SEM_GANCHOS_MS)

  /**
   * O campo de entrada (❯) é exigido na tela antes de digitar: com ganchos (Claude Code), ou no Claude Code reanexado
   * sem ligação, que já abriu há tempo. O Codex não usa ❯.
   */
  const exigeCampo = (id: string, vivo: Vivo): boolean => vivo.ganchos || (vivo.ligacao === 'perdida' && catalogo.obter(id)?.agente === 'claude')

  /** O texto da tela e as mesmas linhas sem o apagado (sugestão e exemplo do Claude Code no campo). */
  async function lerTela(id: string): Promise<{ linhas: string[]; semApagado: string[] }> {
    const espelho = gerente.espelho(id)
    if (!espelho) return { linhas: [], semApagado: [] }
    const linhas = await espelho.linhas()
    return { linhas, semApagado: await espelho.linhasSemApagado() }
  }

  /**
   * Digita uma linha e Enter, como o Marcus faria. O Enter vai separado: colado junto, vira parte do texto.
   * Antes da primeira tecla o terminal fica travado e passa a contar como trabalhando: outro aviso, de outro
   * caminho (IPC, tick, canal), não entra antes do UserPromptSubmit (I3).
   *
   * Com `rascunho` (D-001): limpa o campo, confere na tela que ficou vazio, digita e envia o texto, e devolve o
   * rascunho ao campo sem Enter. Campo que não esvaziou: nada é enviado, e o que sobrou fica como está (o
   * rascunho original vai ao log).
   *
   * No serviço com a capacidade `digitar-linha` (Decisão 100, M21), texto, Enter e rascunho saem numa operação só,
   * escrita pelo serviço: se o app morre no meio, o aviso sai inteiro. A limpeza e a conferência do campo continuam
   * aqui, porque leem a tela; o rascunho vai ao log antes de limpar, para não sumir sem rastro se o app morrer ali.
   */
  async function digitar(id: string, texto: string, rascunho: RascunhoLido | null = null): Promise<void> {
    if (digitando.has(id)) throw new RecusaDoApp('outro texto está sendo digitado neste terminal')
    digitando.add(id)
    try {
      const remoto = remotos.get(id)
      if (rascunho) {
        if (remoto) log(`terminal ${id}: rascunho do campo guardado antes do aviso: ${rascunho.texto}`)
        gerente.escrever(id, LIMPAR_CAMPO)
        await new Promise((r) => setTimeout(r, 300))
        const tela = await lerTela(id)
        const sobra = campoDeEntrada(tela.linhas, tela.semApagado)
        if (sobra !== '') {
          // Só devolve o rascunho com o campo vazio: digitado por cima do que sobrou, sairia duplicado.
          if (sobra === null) log(`terminal ${id}: o campo sumiu ao limpar o rascunho; guardado: ${rascunho.texto}`)
          else if (sobra !== rascunho.texto) log(`terminal ${id}: o campo não esvaziou ao limpar o rascunho; ficou "${sobra}", era "${rascunho.texto}"`)
          throw new RecusaDoApp('o rascunho do campo de entrada não saiu ao limpar; o aviso sai quando ele parar')
        }
      }
      const antes = vivos.get(id)?.estado
      mudarEstado(id, 'working')
      const marcadoEm = vivos.get(id)?.desde
      const linha = remoto?.digitarLinha?.(texto, rascunho?.texto) ?? null
      if (linha) {
        try {
          await linha
        } catch (erro) {
          // O pedido saiu e a resposta não veio: o serviço termina texto e Enter sozinho. Repetir o aviso o digitaria
          // duas vezes (revisão da U2, achado 5); só o que não saiu (sem conexão, recusa do serviço) volta a esperar.
          if (!(erro as { semConfirmacao?: boolean }).semConfirmacao) {
            // Nada chegou ao terminal: nenhum UserPromptSubmit nem Stop vai tirar a sessão de "trabalhando". Presa
            // ali, o orquestrador ficava parado e os avisos guardados não saíam mais (só saem com ele parado). Volta
            // ao estado de antes, sem aviso de worker parado (como a volta de um subagente), se nenhum gancho o mudou.
            const vivo = vivos.get(id)
            if (antes && antes !== 'working' && vivo?.estado === 'working' && vivo.desde === marcadoEm) mudarEstado(id, antes, true)
            throw erro
          }
          log(`terminal ${id}: o aviso foi entregue ao serviço, que termina de digitá-lo sozinho, mas a confirmação não chegou (${semPonto((erro as Error).message)}); conta como entregue`)
        }
      } else {
        gerente.escrever(id, texto)
        await new Promise((r) => setTimeout(r, 300))
        gerente.escrever(id, '\r')
        if (rascunho) {
          // O Enter esvazia o campo; o rascunho volta depois, sem Enter (com o agente trabalhando o Claude Code aceita texto).
          await new Promise((r) => setTimeout(r, 300))
          gerente.escrever(id, rascunho.texto)
        }
      }
      if (rascunho) log(`terminal ${id}: aviso entregue com o rascunho guardado e devolvido ao campo`)
      const vivo = vivos.get(id)
      if (vivo) vivo.ultimaSaida = agora()
    } finally {
      digitando.delete(id)
    }
  }

  /**
   * Aviso fixo: só com o terminal pronto, parado, sem pedido aberto, sem o agente trabalhando na tela e com o campo
   * de entrada desenhado. Rascunho do Marcus no campo (D-001): guardado, o aviso passa na frente e ele volta ao campo
   * sem envio; rascunho que não dá para ler com segurança (várias linhas, cortado, anexo) mantém a espera, com o
   * motivo. Lança quando não pode; quem chama decide se fica na fila.
   */
  async function digitarAviso(id: string, texto: string): Promise<void> {
    const vivo = vivos.get(id)
    if (!vivo) throw new RecusaDoApp('o terminal do orquestrador não está aberto no app')
    // Depois de um /bg o terminal mostra a visão de agentes do Claude Code: nada é digitado até a conversa voltar.
    if (classificando.has(id) || emRetomada.has(id)) throw new RecusaDoApp('a sessão deste terminal está mudando (segundo plano); o aviso sai quando ela voltar')
    if (!pronto(vivo)) throw new RecusaDoApp('o terminal do orquestrador ainda está abrindo')
    const doOpencode = catalogo.obter(id)?.agente === 'opencode'
    if (doOpencode && pedidosDoOpencode.has(id)) throw new RecusaDoApp('o pedido de abertura do OpenCode ainda não foi digitado; o aviso sai depois dele')
    if (vivo.estado !== 'done' || digitando.has(id)) throw new RecusaDoApp('o orquestrador não está parado; o aviso sai quando ele parar')
    const tela = await lerTela(id)
    telasDoAviso.set(id, { ...tela, em: agora() })
    const impedimento = doOpencode ? impedimentoNoOpencode(tela.linhas) : impedimentoNaTela(tela.linhas, exigeCampo(id, vivo), tela.semApagado)
    let rascunho: RascunhoLido | null = null
    if (impedimento === RASCUNHO_NA_TELA && !doOpencode) {
      const lido = lerRascunho(tela.linhas, tela.semApagado)
      if ('motivo' in lido) {
        log(`terminal ${id}: aviso esperando o rascunho do campo (${lido.motivo})`)
        throw new RecusaDoApp(`${impedimento} e ${lido.motivo}; o aviso sai quando o campo esvaziar`)
      }
      rascunho = lido
    } else if (impedimento) throw new RecusaDoApp(`${impedimento}; o aviso sai quando ele parar`)
    // A leitura da tela esperou: confere de novo, sem pausa até a trava do digitar.
    if (vivos.get(id)?.estado !== 'done' || digitando.has(id)) throw new RecusaDoApp('o orquestrador não está parado; o aviso sai quando ele parar')
    digitados.lembrar(id, texto, 'aviso')
    await digitar(id, texto, rascunho)
  }

  /**
   * Mensagem do Marcus pelo chat da sessão do app: texto e anexos digitados no terminal com Enter, como ele faria lá.
   * Recusa com o motivo (nunca em silêncio) quando o terminal não pode receber agora; nada é reenviado sozinho.
   */
  async function enviarMensagem(id: string, texto: string, anexos: string[]): Promise<Recibo> {
    if (typeof texto !== 'string' || texto.length > LIMITE_DO_TEXTO) throw new RecusaDoApp('mensagem vazia ou longa demais')
    const final = textoComAnexos(texto, validarAnexos(anexos))
    if (!final) throw new RecusaDoApp('escreva a mensagem ou anexe um arquivo')
    const naoEntregue = (motivo: string): Recibo => ({ situacao: 'nao-entregue', motivo })
    const pode = podeEnviarNoApp(paraSessao(exigirRegistro(id), false))
    if (!pode.ok) return naoEntregue(pode.motivo)
    const vivo = vivos.get(id)
    if (!vivo) return naoEntregue('o terminal desta sessão não está aberto no app')
    if (classificando.has(id) || emRetomada.has(id)) return naoEntregue('a sessão deste terminal está mudando (segundo plano); tente quando ela voltar')
    if (!pronto(vivo)) return naoEntregue('o terminal ainda está abrindo; tente em instantes')
    if (digitando.has(id)) return naoEntregue('o app está digitando outro texto neste terminal; tente em instantes')
    const tela = await lerTela(id)
    const impedimento = impedimentoDaMensagem(tela.linhas, exigeCampo(id, vivo), tela.semApagado)
    if (impedimento) return naoEntregue(impedimento)
    const situacao = vivos.get(id)?.estado === 'working' ? 'na-fila' : 'entregue'
    const noTerminal = textoParaOTerminal(final)
    // Dele, mesmo que o texto pareça um aviso do app: o chat não o transforma em evento.
    digitados.lembrar(id, noTerminal, 'marcus')
    try {
      await digitar(id, noTerminal)
    } catch (erro) {
      return naoEntregue((erro as Error).message)
    }
    return { situacao, motivo: null }
  }

  /**
   * A transcrição do Claude Code da sessão em curso: a que os ganchos informaram, se é desta sessão, senão a da pasta
   * do terminal pelo nome que o Claude Code dá (~/.claude/projects/<pasta>/<id>.jsonl). Nula fora do Claude Code.
   */
  function transcricaoDe(id: string): string | null {
    const r = catalogo.obter(id)
    if (!r || r.agente !== 'claude' || !r.claudeSessionId) return null
    if (r.transcricao && basename(r.transcricao) === `${r.claudeSessionId}.jsonl`) return r.transcricao
    return join(pastaDasTranscricoes(r.pasta, deps.casaDoClaude), `${r.claudeSessionId}.jsonl`)
  }

  // ---- segundo plano do Claude Code (D-002) e retomada ----

  const quem = (r: RegistroDeSessao): string => (r.papel === 'orquestrador' ? 'O orquestrador' : r.papel === 'worker' ? 'O worker' : r.papel === 'tarefa' ? 'A Tarefa' : 'A conversa')

  function situar(id: string, tipo: SituacaoDeRetomada['tipo'], texto: string, saida: string | null = null): void {
    situacoes.set(id, { tipo, texto, saida: saida ? saida.slice(-1_500) : null, desde: agora() })
    deps.aoMudar()
  }

  /** Motivo de erro numa frase do painel: sem ponto final (a frase põe o dela). */
  const semPonto = (texto: string): string => texto.trim().replace(/[.\s]+$/, '')

  /**
   * O arquivo da conversa passa ao id novo, só se ainda apontava para o anterior (o terminal continuava dono dela).
   * Devolve se gravou.
   */
  function ligarConversa(projetoId: string, conversa: string, anterior: string, novo: string): boolean {
    const projeto = deps.projeto(projetoId)
    if (!projeto) return false
    try {
      const gravada = lerConversa(projeto.caminho, conversa) as { claudeSessionId?: unknown } | null
      if (gravada?.claudeSessionId !== anterior) return false
      registrarConversa(projeto.caminho, conversa, { claudeSessionId: novo })
      deps.aoGravarRegistro?.()
      return true
    } catch (erro) {
      log(`conversa ${conversa}: não gravei o id novo ${novo} (${(erro as Error).message})`)
      return false
    }
  }

  /**
   * Um SessionStart trouxe um id novo que não é /clear. É o /bg deste terminal quando o daemon tem o job "bg" desse id,
   * na pasta do terminal, ligado à sessão anterior (`ehSegundoPlanoDoTerminal`). O job pode demorar um instante: tenta
   * algumas vezes. Não sendo, um /resume já foi aceito como sempre; o resto (sessão "spare" do daemon) é ignorado.
   * Devolve se a primeira conferência, síncrona, já confirmou o /bg.
   */
  function classificarTroca(id: string, anterior: string | null, novo: string, transcricaoNova: string | null, tentativa: number): boolean {
    const daemon = deps.daemon
    if (!daemon) return false
    if (tentativa === 0) classificando.set(id, novo)
    const r = catalogo.obter(id)
    if (!r || classificando.get(id) !== novo || !vivos.has(id)) {
      if (classificando.get(id) === novo) classificando.delete(id)
      return false
    }
    const continuou = anterior && r.transcricao ? continuacaoDe(dirname(r.transcricao), anterior) : null
    if (ehSegundoPlanoDoTerminal(daemon.lerJob(novo), novo, r.pasta, continuou)) {
      classificando.delete(id)
      aoSegundoPlano(id, anterior, novo, transcricaoNova)
      return true
    }
    if (tentativa + 1 < TENTATIVAS_DA_TROCA) {
      const espera = setTimeout(() => {
        esperasDaTroca.delete(espera)
        classificarTroca(id, anterior, novo, transcricaoNova, tentativa + 1)
      }, INTERVALO_DA_TROCA_MS)
      espera.unref?.()
      esperasDaTroca.add(espera)
      return false
    }
    classificando.delete(id)
    if (catalogo.obter(id)?.claudeSessionId !== novo) log(`terminal ${id}: SessionStart da sessão ${novo} ignorado (não é /clear, /resume nem o segundo plano deste terminal; provavelmente uma sessão "spare" do daemon)`)
    return false
  }

  /**
   * O processo do terminal saiu: se a conversa dele continuou em segundo plano (marca continued-in e job bg), traz de
   * volta. Também o /bg que chegou como /resume (o id já trocou) e ainda estava em conferência quando o processo saiu.
   */
  function segundoPlanoAoSair(r: RegistroDeSessao): boolean {
    const daemon = deps.daemon
    if (!daemon || r.agente !== 'claude' || !r.claudeSessionId || !r.transcricao) return false
    const pasta = dirname(r.transcricao)
    let de = r.claudeSessionId
    let novo = continuacaoDe(pasta, r.claudeSessionId)
    const anterior = r.sessoesAnteriores.at(-1)
    if (!novo && classificando.get(r.id) === r.claudeSessionId && anterior && continuacaoDe(pasta, anterior) === r.claudeSessionId) {
      de = anterior
      novo = r.claudeSessionId
    }
    if (!novo || !ehSegundoPlanoDoTerminal(daemon.lerJob(novo), novo, r.pasta, novo)) return false
    classificando.delete(r.id)
    aoSegundoPlano(r.id, de, novo, null)
    return true
  }

  /**
   * Antes de retomar: a conversa do terminal continuou em outro id (/bg que o app não viu, por exemplo com ele
   * fechado)? Então o terminal passa a esse id, e o arquivo da conversa do orquestrador também; retomar o id velho
   * perderia o que foi feito em segundo plano. Devolve o id a retomar.
   */
  function seguirContinuacao(r: RegistroDeSessao): string | null {
    if (!r.claudeSessionId || !r.transcricao) return r.claudeSessionId
    const pasta = dirname(r.transcricao)
    const atual = idAtualPelasTranscricoes(pasta, r.claudeSessionId)
    if (atual === r.claudeSessionId) return atual
    catalogo.mudar(r.id, { claudeSessionId: atual, transcricao: join(pasta, `${atual}.jsonl`) }, true)
    if (r.papel === 'orquestrador' && r.conversa) ligarConversa(r.projetoId, r.conversa, r.claudeSessionId, atual)
    log(`terminal ${r.id}: a sessão ${r.claudeSessionId} continuou em ${atual} (segundo plano); retoma esta`)
    return atual
  }

  /**
   * D-002 e D-005: a conversa do terminal foi para o segundo plano. O terminal segue dono dela com o id novo (catálogo
   * e, no orquestrador, o arquivo da conversa, que liga a task), o Marcus é avisado e o app traz de volta sozinho.
   */
  function aoSegundoPlano(id: string, anterior: string | null, novo: string, transcricaoNova: string | null): void {
    const r = catalogo.obter(id)
    if (!r) return
    if (r.claudeSessionId !== novo) {
      const transcricao = transcricaoNova ?? (r.transcricao ? join(dirname(r.transcricao), `${novo}.jsonl`) : null)
      catalogo.mudar(id, { claudeSessionId: novo, transcricao }, true)
    }
    if (r.papel === 'orquestrador' && r.conversa && anterior) ligarConversa(r.projetoId, r.conversa, anterior, novo)
    log(`terminal ${id}: a sessão ${anterior ?? '?'} foi para o segundo plano do Claude Code como ${novo}; trazendo de volta`)
    deps.notificar?.({ titulo: `${quem(r)} foi para o segundo plano · ${r.projeto}`, corpo: `${r.titulo}: trazendo de volta para o terminal do app.`, sessao: id })
    void trazerDeVolta(id)
  }

  /**
   * Antes de retomar: a conversa roda em segundo plano no Claude Code? Então `claude stop` e espera o daemon soltá-la;
   * o --resume com as flags do app seria recusado (status 1). Sem o `claude agents` (falhou), segue: se ela ainda
   * estiver lá, o processo sai logo e o painel explica.
   */
  async function pararSegundoPlano(claudeSessionId: string): Promise<void> {
    const daemon = deps.daemon
    if (!daemon) return
    const agentes = await daemon.agentes()
    const bg = agentes ? emSegundoPlano(agentes, claudeSessionId) : null
    if (!bg) return
    const curto = bg.id ?? idCurto(claudeSessionId)
    log(`a sessão ${claudeSessionId} roda em segundo plano no Claude Code (${curto}): claude stop antes de retomar`)
    const parou = await daemon.parar(curto)
    if (parou.codigo !== 0) throw new FalhaComSaida(`o "claude stop ${curto}" falhou (saída ${parou.codigo ?? 'sem código'})`, parou.saida)
    for (let i = 0; i < ESPERAS_DO_STOP; i += 1) {
      const depois = await daemon.agentes()
      if (!depois || !emSegundoPlano(depois, claudeSessionId)) return
      await pausa(INTERVALO_DO_STOP_MS)
    }
    throw new FalhaComSaida(`a sessão continua em segundo plano depois do "claude stop ${curto}"`, parou.saida)
  }

  /** Retomar com a conferência do segundo plano: segue o /bg e para a cópia de lá. Quem chama marca `emRetomada`. */
  async function abrirRetomando(id: string): Promise<void> {
    const r = exigirRegistro(id)
    if (gerente.vivo(id)) throw new RecusaDoApp('esta sessão já está aberta')
    // Codex, agy e OpenCode não têm segundo plano: direto.
    if (r.agente !== 'claude') return retomarDireto(id)
    if (!r.claudeSessionId) throw new RecusaDoApp('esta sessão não tem o id do Claude Code para retomar')
    await pararSegundoPlano(seguirContinuacao(r) ?? r.claudeSessionId)
    retomarDireto(id)
  }

  /**
   * Traz de volta, no mesmo terminal, a sessão que foi para o segundo plano: fecha o processo do terminal (depois do
   * /bg ele fica como cliente do daemon), `claude stop` e `--resume` com as flags de sempre. Falhou: não tenta de novo
   * sozinho; o painel mostra o motivo e a saída, e o botão Retomar fica.
   */
  async function trazerDeVolta(id: string): Promise<void> {
    const r = catalogo.obter(id)
    if (!r || emRetomada.has(id)) return
    emRetomada.add(id)
    situar(id, 'trazendo', `${quem(r)} foi para o segundo plano do Claude Code; trazendo de volta para este terminal.`)
    try {
      if (gerente.vivo(id)) {
        saidasSemAviso.add(id)
        gerente.encerrar(id)
        for (let i = 0; i < 50 && gerente.vivo(id); i += 1) await pausa(100)
        if (gerente.vivo(id)) throw new RecusaDoApp('o processo do terminal não fechou')
      }
      await abrirRetomando(id)
      log(`terminal ${id}: trazido de volta do segundo plano`)
    } catch (erro) {
      const motivo = semPonto((erro as Error).message)
      log(`terminal ${id}: não consegui trazer de volta do segundo plano: ${motivo}`)
      situar(id, 'falhou', `Não consegui trazer de volta do segundo plano: ${motivo}. "Retomar" tenta de novo.`, erro instanceof FalhaComSaida ? erro.saida : null)
    } finally {
      emRetomada.delete(id)
      deps.aoMudar()
    }
  }

  /** Retomado e saiu logo com erro: diz por quê, com as últimas linhas da tela. Não tenta de novo. */
  async function explicarSaida(id: string, codigo: number): Promise<void> {
    const r = catalogo.obter(id)
    if (!r?.claudeSessionId) return
    const tela =
      ((await gerente.espelho(id)?.linhas()) ?? [])
        .filter((l) => l.trim())
        .slice(-8)
        .join('\n') || null
    const agentes = deps.daemon ? await deps.daemon.agentes() : null
    if (gerente.vivo(id) || emRetomada.has(id)) return
    if (agentes && emSegundoPlano(agentes, r.claudeSessionId)) {
      situar(
        id,
        'em-segundo-plano',
        `O Claude Code saiu com status ${codigo} ao retomar: esta conversa roda em segundo plano (aparece no "claude agents"). "Retomar" para a cópia de segundo plano e traz de volta para este terminal.`,
        tela
      )
    } else {
      situar(id, 'falhou', `O Claude Code saiu com status ${codigo} logo ao retomar.`, tela)
    }
  }

  /**
   * A barreira do serviço antes de qualquer --resume (Decisão 94): o processo da sessão está vivo no serviço sem estar
   * ligado ao app, ou o serviço está inalcançável e a sessão estava viva (pode estar viva lá). Nulo: pode.
   */
  function bloqueioDoServico(r: RegistroDeSessao): string | null {
    const fora = vivosFora.get(r.id)
    if (fora) return fora
    if (!podeRetomar && r.viviaAoSair) return 'há um serviço de terminais vivo com o qual o app não consegue falar, e esta sessão pode estar viva nele'
    return null
  }

  /** Por que a retomada automática não abre esta sessão; nulo: pode. */
  function motivoParaNaoRetomar(r: RegistroDeSessao): string | null {
    const servico = bloqueioDoServico(r)
    if (servico) return servico
    if (r.agente !== 'claude') {
      const externa = sessaoExterna(r)
      if (!externa) return semSessaoExterna(r)
      if (catalogo.lista().some((x) => x.id !== r.id && x.sessaoDoAgente === externa && vivoEmAlgumLugar(x.id))) return 'a mesma sessão já está aberta em outro terminal do app'
    } else {
      if (!r.claudeSessionId) return 'esta sessão não tem o id do Claude Code para retomar'
      if (catalogo.lista().some((x) => x.id !== r.id && x.claudeSessionId === r.claudeSessionId && vivoEmAlgumLugar(x.id))) return 'a mesma conversa já está aberta em outro terminal do app'
    }
    // Antes da pasta: a pasta do orquestrador é a worktree, e "removida" diz mais do que "não existe". Nenhum dos dois
    // chama o git; quem recria a worktree é só o Retomar (`mudancaParaReabrir`).
    const pastaDoProjeto = deps.projeto(r.projetoId)?.caminho
    if (pastaDoProjeto && worktreeDaConversaSumiu(r, pastaDoProjeto)) {
      // Conversa sem task aberta (tudo concluído, worktree removida no fim): não há o que retomar, e a faixa não
      // convida ao Retomar, que recriaria a worktree.
      return conversaTemTaskAberta(pastaDoProjeto, r.conversa)
        ? 'a worktree da conversa foi removida; "Retomar" a recria a partir da branch'
        : `a conversa ${r.conversa} não tem task aberta e a worktree dela foi removida`
    }
    if (!existsSync(r.pasta)) return `a pasta ${r.pasta} não existe mais`
    if (r.papel === 'worker' && r.task) {
      const limite = deps.limiteDeWorkers()
      const abertos = catalogo.lista().filter((x) => x.papel === 'worker' && x.projetoId === r.projetoId && x.task === r.task && vivoEmAlgumLugar(x.id)).length
      if (abertos >= limite) return `a task ${r.task} já tem ${abertos} workers abertos; o limite é ${limite}`
    }
    return null
  }

  /** Espera o terminal recém-aberto dar o primeiro gancho (ou o tempo de abertura), para abrir o próximo. */
  async function esperarAbertura(id: string): Promise<void> {
    for (let i = 0; i < ESPERA_DA_ABERTURA_MS / 200 && gerente.vivo(id) && !vivos.get(id)?.ganchos; i += 1) await pausa(200)
  }

  /** O id em que a conversa está agora: o gravado, ou para onde ele foi com /bg (marcas continued-in das transcrições). */
  function idAtualDaConversa(projeto: Projeto, conversa: string, claudeSessionId: string): string {
    const dono = donoDaConversa(projeto, conversa, claudeSessionId)
    return dono?.transcricao ? idAtualPelasTranscricoes(dirname(dono.transcricao), claudeSessionId) : claudeSessionId
  }

  const donoDaConversa = (projeto: Projeto, conversa: string, claudeSessionId: string): RegistroDeSessao | undefined =>
    catalogo.lista().find((r) => r.conversa === conversa && r.projetoId === projeto.id && (r.claudeSessionId === claudeSessionId || r.sessoesAnteriores.includes(claudeSessionId)))

  /** Sessão encerrada: novo processo no mesmo terminal do app, retomando a sessão do Claude Code (M5). */
  function retomarDireto(id: string): void {
    const r = exigirRegistro(id)
    if (gerente.vivo(id)) throw new RecusaDoApp('esta sessão já está aberta')
    const servico = bloqueioDoServico(r)
    if (servico) throw new RecusaDoApp(servico)
    // A mesma conversa viva em outro terminal, no app ou no serviço: nunca em dois processos.
    if (r.claudeSessionId && catalogo.lista().some((x) => x.id !== id && x.claudeSessionId === r.claudeSessionId && vivoEmAlgumLugar(x.id))) {
      throw new RecusaDoApp('a mesma conversa já está aberta em outro terminal do app')
    }
    if (r.agente !== 'claude') {
      // Codex, agy e OpenCode: a sessão do CLI, com o modelo e o effort gravados; abre parado, sem pedido.
      const externa = sessaoExterna(r)
      if (!externa) throw new RecusaDoApp(semSessaoExterna(r))
      // Orquestrador no OpenCode (ensaio): a worktree da conversa, recriada se sumiu, como no Claude Code.
      if (r.papel === 'orquestrador') {
        const volta = mudancaParaReabrir(r, deps.projeto(r.projetoId)?.caminho, log)
        if (volta) catalogo.mudar(id, volta, true)
      }
      const registro = catalogo.obter(id) as RegistroDeSessao
      iniciarProcesso(registro, argumentosDeRetomadaExterna(r.agente, externa, { modelo: r.modelo ?? null, effort: r.effort ?? null }, logDoAgyDe(registro)), false, true)
      return
    }
    if (!r.claudeSessionId) throw new RecusaDoApp('esta sessão não tem o id do Claude Code para retomar')
    const caminho = deps.projeto(r.projetoId)?.caminho
    const volta = mudancaParaReabrir(r, caminho, log)
    if (volta) catalogo.mudar(id, volta, true)
    // Orquestrador: o modo atual da conversa (M8), também ao voltar do segundo plano e na retomada ao abrir o app.
    // Worker e conversa: o modelo e o effort gravados (Decisões 36 e 40). A worktree é a do registro depois da volta
    // (a conversa cuja worktree sumiu retoma na pasta do projeto, sem `--add-dir`).
    const atual = catalogo.obter(id) as RegistroDeSessao
    if (r.papel === 'orquestrador' && r.conversa) {
      const escolha = escolhaDoOrquestrador(caminho, r.conversa, r)
      // Computer use (C1): a chave atual da conversa, como o modo de gasto.
      const computer = computerNaAbertura(atual, computerUseDaConversa(caminho, r.conversa, r))
      // O catálogo só passa ao perfil novo depois que o processo abriu: guarda aquele com que o atual abriu (M7).
      iniciarProcesso(atual, argumentosDoClaude(r.papel, r.projetoId, { retomar: r.claudeSessionId }, null, escolha, atual.worktree, computer), false, true)
      catalogo.mudar(id, comoAbriu(escolha), true)
      return
    }
    // Sessão `conversa`: a chave é a do catálogo. Worker (C7): a da conversa do orquestrador, relida agora; sem ela, a
    // do catálogo (como abriu da última vez). A do catálogo só com a selada (M1).
    const computer = computerNaAbertura(atual, r.papel === 'worker' ? computerDoWorker(atual) : doCatalogo(atual))
    iniciarProcesso(atual, argumentosDoClaude(r.papel, r.projetoId, { retomar: r.claudeSessionId }, null, { modelo: r.modelo ?? null, effort: r.effort ?? null }, atual.worktree, computer), false, true)
  }

  /**
   * A conversa de uma task não está em terminal vivo (o app saiu, ou um /clear trocou a sessão): retoma a sessão do
   * Claude Code dela, seguindo o /bg se houve (o arquivo da conversa passa ao id atual). Usa o terminal que a tinha, se
   * estiver livre; senão, um terminal novo.
   */
  function retomarConversaDireto(projeto: Projeto, conversa: string, gravado: string): string {
    const claudeSessionId = idAtualDaConversa(projeto, conversa, gravado)
    if (claudeSessionId !== gravado && ligarConversa(projeto.id, conversa, gravado, claudeSessionId)) {
      log(`conversa ${conversa}: a sessão ${gravado} continuou em ${claudeSessionId} (segundo plano); o arquivo da conversa foi corrigido`)
    }
    const dono = donoDaConversa(projeto, conversa, claudeSessionId)
    const bloqueio = dono ? bloqueioDoServico(dono) : null
    if (bloqueio) throw new RecusaDoApp(bloqueio)
    const escolha = escolhaDoOrquestrador(projeto.caminho, conversa, dono ?? null)
    // Computer use (C1): a chave atual da conversa.
    const ligado = computerUseDaConversa(projeto.caminho, conversa, dono ?? null)
    if (dono && !gerente.vivo(dono.id)) {
      catalogo.mudar(dono.id, { claudeSessionId, ...mudancaParaReabrir(dono, projeto.caminho, log) }, true)
      const atual = catalogo.obter(dono.id) as RegistroDeSessao
      iniciarProcesso(atual, argumentosDoClaude(dono.papel, dono.projetoId, { retomar: claudeSessionId }, null, escolha, atual.worktree, computerNaAbertura(atual, ligado)), false, true)
      // Só depois que o processo abriu (M7), como em `retomarDireto`.
      catalogo.mudar(dono.id, comoAbriu(escolha), true)
      return dono.id
    }
    const id = novoId()
    const destino = pastaDaConversa(projeto.caminho, conversa, dono?.worktree ?? null, log)
    const registro = catalogo.criar({
      id,
      agente: 'claude',
      papel: 'orquestrador',
      projetoId: projeto.id,
      projeto: projeto.nome,
      pasta: destino.pasta,
      claudeSessionId,
      titulo: dono?.titulo ?? `Conversa ${conversa}`,
      task: null,
      conversa,
      orquestrador: null,
      worktree: destino.worktree,
      ...comoAbriu(escolha)
    })
    iniciarProcesso(registro, argumentosDoClaude(registro.papel, registro.projetoId, { retomar: claudeSessionId }, null, escolha, registro.worktree, computerNaAbertura(registro, ligado)), false, true)
    void titulos?.daConversa(id)
    return id
  }

  // ---- serviço de terminais (Decisões 93 a 95) ----

  /**
   * Um terminal que seguiu vivo no serviço volta para a sessão do catálogo: mesmo processo, sem --resume. O estado
   * parte do catálogo; os subagentes vêm da transcrição, com o que não terminou "trabalhando" (P8). Com o canal do
   * serviço (onda 2), a ligação sobreviveu: os ganchos guardados trazem estado e subagentes até o presente, e daí em
   * diante vale o gancho, como num terminal aberto agora. Sem ele (nasceu num serviço da onda 1), o canal do agente era
   * o do app anterior: a ligação fica perdida, o estado vem da tela (M11, M22).
   */
  function reanexarSessao(r: Reanexo & { processo: ProcessoDoServico }, comCanal: boolean): void {
    const registro = catalogo.obter(r.id)
    if (!registro) return
    gerente.reanexar(r)
    remotos.set(r.id, r.processo)
    vivosFora.delete(r.id)
    const tempo = agora()
    vivos.set(r.id, { estado: registro.estado ?? 'done', desde: tempo, ganchos: comCanal, ligacao: comCanal ? 'servico' : 'perdida', abriu: true, abertoEm: tempo, ultimaSaida: 0, divergenteDesde: null, divergente: null })
    subagentes.set(r.id, { ...vazioDeSubagentes(), lista: daTranscricao(lerTodosOsMetas(pastaDe(registro)), true) })
    // Vale o serviço para "está vivo": a marca de encerrada sai; viviaAoSair segue, estadoAoSair volta a nulo. A sessão
    // de uma Tarefa nunca fica marcada para voltar (Decisão 137, M4): a execução, ao abrir, a encerra.
    catalogo.mudar(r.id, { encerradaEm: null, codigoSaida: null, viviaAoSair: registro.papel !== 'tarefa', estadoAoSair: null }, true)
    if (!comCanal) {
      situacoes.set(r.id, { tipo: 'sem-ligacao', texto: TEXTO_SEM_LIGACAO, saida: null, desde: tempo })
      return
    }
    situacoes.delete(r.id)
    // As variáveis do canal, uma vez, para `ambienteDoTerminal` (que é síncrono).
    void canalDoServico
      ?.ambiente(r.id)
      .then((a) => {
        if (a && remotos.get(r.id) === r.processo) ambientes.set(r.id, a)
      })
      .catch(() => undefined)
  }

  /**
   * Saiu com o app fora, com o canal do serviço (onda 2): fica presente o bastante para os ganchos guardados dele
   * valerem antes da saída (o Stop do worker que parou e depois saiu gera o aviso de "parou", na ordem). Os
   * subagentes partem da transcrição; a saída, logo depois, interrompe os que não terminaram.
   */
  function marcarPresente(id: string): void {
    const r = catalogo.obter(id)
    if (!r || vivos.has(id)) return
    const tempo = agora()
    vivos.set(id, { estado: r.estado ?? 'done', desde: tempo, ganchos: true, ligacao: 'servico', abriu: true, abertoEm: tempo, ultimaSaida: 0, divergenteDesde: null, divergente: null })
    subagentes.set(id, { ...vazioDeSubagentes(), lista: daTranscricao(lerTodosOsMetas(pastaDe(r)), true) })
  }

  /**
   * O canal do serviço entrega o que guardou: aplicado pela ponte antes da resposta, em ordem (Decisão 99). A ponte
   * sabe do começo e do fim da entrega pelo cliente.
   */
  async function receberOGuardado(): Promise<void> {
    if (!canalDoServico || !ponte) return
    try {
      await canalDoServico.entregar()
    } catch (erro) {
      log(`canal do serviço: a entrega do que chegou com o app fora falhou (${semPonto((erro as Error).message)})`)
    }
  }

  /**
   * A conferência (Decisão 94), na ordem: situação do serviço, reanexar todos os vivos (um por vez, esperando o
   * retrato de cada um), (onda 2) aplicar o que o canal guardou com o app fora, tratar as saídas guardadas, esquecer.
   * Os comandos que esperavam vêm depois (`liberarComandos`), e a retomada por último, por `retomarOQueEstavaAberto`,
   * que já pula quem está vivo, e só se a situação libera.
   */
  async function aplicarConferencia(c: ConferenciaDoServico): Promise<Plano> {
    const p = conferir(catalogo.lista(), c.lista, c.situacao)
    plano = p
    podeRetomar = p.podeRetomar
    vivosFora.clear()
    for (const [id, s] of [...situacoes]) if (s.tipo === 'em-outro-servico' || suspensas.delete(id)) situacoes.delete(id)
    // O contato com o serviço foi refeito (ou ele se foi): a faixa da perda de contato sai; a da ligação perdida volta.
    for (const id of semContato) {
      if (situacoes.get(id)?.tipo === 'falhou') situacoes.delete(id)
      if (vivos.get(id)?.ligacao === 'perdida') situacoes.set(id, { tipo: 'sem-ligacao', texto: TEXTO_SEM_LIGACAO, saida: null, desde: agora() })
    }
    semContato.clear()
    // Serviço vivo e mudo: as sessões que estavam vivas podem seguir vivas nele; cada uma diz por que não voltou (M5).
    if (!p.podeRetomar) {
      for (const r of catalogo.lista()) {
        if (!r.viviaAoSair || gerente.vivo(r.id) || p.emOutroServico.includes(r.id)) continue
        suspensas.add(r.id)
        situacoes.set(r.id, {
          tipo: 'nao-retomada',
          texto: 'Estava aberta quando o app saiu e pode seguir viva num serviço de terminais com o qual o app não consegue falar; não foi retomada para não abrir a mesma conversa duas vezes.',
          saida: null,
          desde: agora()
        })
      }
    }
    for (const id of p.emOutroServico) {
      vivosFora.set(id, 'esta sessão segue viva num serviço de terminais de outra versão; encerre os terminais dele para retomá-la aqui')
      situacoes.set(id, {
        tipo: 'em-outro-servico',
        texto: 'Esta sessão segue viva num serviço de terminais de outra versão, com o qual o app só consegue listar e encerrar. Ela não é retomada aqui enquanto ele estiver vivo.',
        saida: null,
        desde: agora()
      })
    }
    const servico = deps.servico
    if (servico) {
      const comCanal = new Set(p.canal)
      for (const id of p.reanexar) {
        if (gerente.vivo(id)) continue
        try {
          reanexarSessao(await servico.reanexar(id), comCanal.has(id))
        } catch (erro) {
          const motivo = `segue viva no serviço de terminais, mas o app não conseguiu reanexá-la (${semPonto((erro as Error).message)})`
          vivosFora.set(id, `esta sessão ${motivo}`)
          situar(id, 'falhou', `Esta sessão ${motivo}.`)
          log(`terminal ${id}: ${motivo}`)
        }
      }
      // Onda 2: o que chegou pelo canal com o app fora, antes das saídas (os ganchos de um terminal vêm antes da saída
      // dele, SC7). Quem saiu fica presente até a saída ser tratada.
      if (ponte) {
        for (const s of p.saidas) if (comCanal.has(s.id) && !gerente.vivo(s.id)) marcarPresente(s.id)
        await receberOGuardado()
      }
      for (const s of p.saidas) {
        if (gerente.vivo(s.id)) continue
        processarSaida(s.id, s.codigo, catalogo.obter(s.id)?.estado, s.em)
        void servico.esquecer(s.id).catch(() => undefined)
      }
      for (const id of p.esquecer) void servico.esquecer(id).catch(() => undefined)
    }
    log(`conferência com o serviço de terminais (${c.situacao}): ${p.reanexar.length} reanexada(s), ${p.saidas.length} saída(s) com o app fora, ${p.orfaos.length} órfão(s), ${p.emOutroServico.length} em outro serviço`)
    deps.aoMudar()
    return p
  }

  // ---- Tarefas programadas (U3, Decisão 137) ----

  /** Sessões de Tarefa em que o Marcus escreveu depois do pedido de abertura: o app não as encerra sozinho. */
  const digitadoNaTarefa = new Set<string>()

  /** Um pedido que não é o de abertura, numa sessão de Tarefa, é o Marcus escrevendo nela (Decisão 139). */
  function marcarDigitadoNaTarefa(r: RegistroDeSessao, evento: EventoDeGancho): void {
    const prompt = (evento as { prompt?: unknown }).prompt
    if (r.papel !== 'tarefa' || evento.hook_event_name !== 'UserPromptSubmit' || typeof prompt !== 'string') return
    if (digitados.origem(r.id, prompt) !== 'abertura') digitadoNaTarefa.add(r.id)
  }

  /**
   * Abre a sessão de uma Tarefa (T4, Decisão 137): papel `tarefa`, na pasta do projeto, sem orquestrador, task nem
   * branch, com o pedido mais a instrução da linha RESULTADO, no modelo e effort do modo de gasto dela. A sessão aparece
   * na lista como "Tarefa: <nome>" e o Marcus pode abrir o terminal e escrever nela. Recusa antes de gravar qualquer
   * coisa quando falta o `claude` ou o projeto.
   *
   * Com computer use (T11, U4): `--mcp-config=` e `--allowedTools=mcp__houdini-computer__*`, conferidos como em toda
   * sessão com computer use (Decisão 152); a aprovação é a lista de apps da programada (`quemPede`). Com o campo
   * "Atalhos de sistema" (R4), a sessão entra nos atalhos do `estado.json`, que saem quando ela encerra. Se o computer
   * use não subir, a sessão abre sem ele, com o motivo no cabeçalho, como as outras.
   */
  function abrirTarefa(programada: Programada, _disparo: Disparo): string {
    const projeto = deps.projeto(programada.projetoId)
    if (!projeto) throw new RecusaDoApp('o projeto não está mais na lista')
    if (!existsSync(projeto.caminho)) throw new RecusaDoApp('a pasta do projeto não existe mais')
    if (!localizarAgente('claude')) throw new RecusaDoApp(mensagemDeAgenteAusente('claude'))
    const escolha = escolhaDoGasto(programada.gasto)
    const r = abrirNovo({
      agente: 'claude',
      papel: 'tarefa',
      projeto,
      pasta: projeto.caminho,
      titulo: `Tarefa: ${programada.nome}`,
      task: null,
      conversa: null,
      orquestrador: null,
      worktree: null,
      pedido: pedidoDaSessao(programada.pedido),
      modelo: escolha.modelo,
      effort: escolha.effort,
      programada: programada.id,
      computerUse: programada.computerUse
    })
    // A sessão de uma Tarefa não volta sozinha numa reabertura do app (viviaAoSair falso).
    catalogo.mudar(r.id, { programada: programada.id, gasto: escolha.gasto, viviaAoSair: false }, true)
    if (programada.computerUse && programada.atalhosDeSistema && emVigor.get(r.id)) deps.computer?.mudarAtalhos?.(r.id, true)
    return r.id
  }

  /** O que a execução da Tarefa olha a cada mudança (execucao.ts). Nulo: a sessão não está no catálogo. */
  function situacaoDaTarefa(id: string): { viva: boolean; estado: EstadoSessao; ultimaMensagem: string; digitou: boolean } | null {
    const r = catalogo.obter(id)
    if (!r) return null
    const vivo = vivos.get(id)
    return { viva: Boolean(vivo) || vivoEmAlgumLugar(id), estado: vivo?.estado ?? 'done', ultimaMensagem: r.ultimaMensagem, digitou: digitadoNaTarefa.has(id) }
  }

  // ---- computer use (DESIGN_COMPUTER_USE_NO_APP, U1) ----

  /**
   * A chave da conversa do orquestrador (Decisão 143): o `computerUse` do `C-xxxxxx.json` atual, como o `gasto`
   * (Decisão 75); o do catálogo (como o processo abriu) só quando o arquivo sumiu ou está ilegível. M1: só vale com a
   * chave da conversa selada pelo app (o arquivo fica na pasta do projeto, ao alcance do agente).
   */
  function computerUseDaConversa(projetoCaminho: string | undefined, conversa: string | null, r: RegistroDeSessao | null): boolean {
    let doArquivo: { computerUse?: unknown } | null = null
    if (projetoCaminho && conversa) {
      try {
        doArquivo = lerConversa(projetoCaminho, conversa) as { computerUse?: unknown } | null
      } catch (erro) {
        log(`conversa ${conversa}: não consegui ler a chave do computer use (${(erro as Error).message}); vale a do catálogo`)
      }
    }
    const doDisco = doArquivo ? doArquivo.computerUse === true : doCatalogo(r)
    const ligado = projetoCaminho && conversa ? doDisco && selada(chaveDaConversa(projetoCaminho, conversa)) : doDisco
    if (projetoCaminho && conversa) chavesDasConversas.set(`${projetoCaminho}\n${conversa}`, ligado)
    return ligado
  }

  /** A chave como o retrato mostra: da memória, lida do disco só na primeira vez. O worker mostra a da conversa (C7). */
  function chaveDoComputer(r: RegistroDeSessao): boolean {
    if (r.papel === 'worker') {
      const orq = r.orquestrador ? catalogo.obter(r.orquestrador) : undefined
      const caminho = orq?.conversa ? deps.projeto(orq.projetoId)?.caminho : undefined
      if (!orq?.conversa || !caminho) return doCatalogo(r)
      return chavesDasConversas.get(`${caminho}\n${orq.conversa}`) ?? computerDoWorker(r)
    }
    if (r.papel !== 'orquestrador' || !r.conversa) return doCatalogo(r)
    const caminho = deps.projeto(r.projetoId)?.caminho
    if (!caminho) return doCatalogo(r)
    return chavesDasConversas.get(`${caminho}\n${r.conversa}`) ?? computerUseDaConversa(caminho, r.conversa, r)
  }

  /**
   * A chave do worker (C7, item 38): a da conversa do orquestrador que o abriu, lida do `C-xxxxxx.json` na hora, na
   * abertura e na retomada. Sem o orquestrador, a conversa ou o projeto: o do catálogo (como o worker abriu), selado.
   */
  function computerDoWorker(r: RegistroDeSessao): boolean {
    const orq = r.orquestrador ? catalogo.obter(r.orquestrador) : undefined
    if (!orq || orq.papel !== 'orquestrador' || !orq.conversa) return doCatalogo(r)
    const caminho = deps.projeto(orq.projetoId)?.caminho
    if (!caminho) return doCatalogo(r)
    return computerUseDaConversa(caminho, orq.conversa, r)
  }

  /**
   * A chave de aprovação da sessão (Decisão 130) e como o cartão a mostra (C7): o orquestrador e os workers dele
   * aprovam pela conversa (`<projeto>/C-xxxxxx`), e o cartão abre na sessão do orquestrador; a sessão `conversa`, pelo
   * terminal; a de Tarefa, pela programada (a lista dela, sem cartão, T11).
   */
  function quemPede(terminal: string): QuemPede {
    const sozinha = (quem: string): QuemPede => ({ chave: terminal, sessao: terminal, quem, dona: terminal, programada: null })
    const r = catalogo.obter(terminal)
    if (!r) return sozinha(terminal)
    if (r.papel === 'tarefa') return { chave: `programada:${r.programada ?? ''}`, sessao: terminal, quem: r.titulo || terminal, dona: terminal, programada: r.programada ?? '' }
    if (r.papel === 'worker') {
      const orq = r.orquestrador ? catalogo.obter(r.orquestrador) : undefined
      if (orq?.conversa) return { chave: `${orq.projetoId}/${orq.conversa}`, sessao: terminal, quem: `Worker ${r.titulo} da conversa ${orq.conversa}`, dona: orq.id, programada: null }
      return r.orquestrador ? { chave: r.orquestrador, sessao: terminal, quem: `Worker ${r.titulo}`, dona: r.orquestrador, programada: null } : sozinha(`Worker ${r.titulo}`)
    }
    if (r.papel === 'orquestrador' && r.conversa) return { chave: `${r.projetoId}/${r.conversa}`, sessao: terminal, quem: r.titulo || `Conversa ${r.conversa}`, dona: terminal, programada: null }
    return sozinha(r.titulo || terminal)
  }

  /**
   * A sessão abre com computer use? Só o Claude Code (R10), e só com a chave ligada: a da conversa no orquestrador e
   * nos workers dela (C7), a do catálogo na sessão `conversa`.
   */
  function computerNaAbertura(r: RegistroDeSessao, ligado: boolean): { id: string } | null {
    if (!ligado || r.agente !== 'claude') return null
    return { id: r.id }
  }

  /** O `Sessao.computer`: sessões do Claude Code (o worker com a chave herdada). Ausente nas outras e sem a central. */
  function computerDaSessao(r: RegistroDeSessao, vivo: boolean): ComputerDaSessao | null {
    if (!deps.computer || r.agente !== 'claude') return null
    return deps.computer.daSessao(r.id, {
      ligado: chaveDoComputer(r),
      // Reanexada (abriu noutra execução do app): o que o selo guardou da abertura, não o `sessoes.json` (M1).
      emVigor: vivo && (emVigor.get(r.id) ?? deps.computer.emVigor?.(r.id) ?? false),
      naoSubiu: vivo ? (naoSubiu.get(r.id) ?? null) : null
    })
  }

  // ---- sessões para o retrato ----

  /** `comAgora`: lê o `fazendoAgora` da transcrição (o retrato); sem ele, a sessão sai sem a frase (assinatura do gancho). */
  function paraSessao(r: RegistroDeSessao, comAgora = true): Sessao {
    const vivo = vivos.get(r.id)
    // Como o processo do orquestrador abriu (Decisão 78); registro de antes da feature: tudo nulo, padrão do Claude Code.
    const abertura = r.papel === 'orquestrador' ? { gasto: ehGasto(r.gasto) ? r.gasto : null, modelo: r.modelo ?? null, effort: r.effort ?? null } : null
    const estado: EstadoSessao = vivo?.estado ?? 'done'
    const contexto = vivo ? contextoDe(r) : null
    const computer = computerDaSessao(r, Boolean(vivo))
    return {
      id: r.id,
      origem: 'app',
      papelNoApp: r.papel,
      encerrada: !vivo,
      claudeSessionId: r.claudeSessionId,
      estadoAproximado: Boolean(vivo && vivo.abriu && !vivo.ganchos && (vivo.ligacao === 'perdida' || agora() - vivo.abertoEm >= ESPERA_DO_PRIMEIRO_GANCHO_MS)),
      agente: r.agente,
      tipo: 'terminal',
      estado,
      projetoId: r.projetoId,
      projeto: r.projeto,
      workspace: r.worktree ? r.worktree.branch : basename(r.pasta),
      worktreeId: `${r.projetoId}::${r.pasta}`,
      painel: null,
      titulo: r.titulo,
      conversa: r.conversa,
      ultimaMensagem: r.ultimaMensagem,
      atualizadaEm: Date.parse(r.atualizadaEm) || 0,
      criadaEm: Date.parse(r.criadaEm) || 0,
      desde: vivo?.desde ?? (Date.parse(r.encerradaEm ?? r.atualizadaEm) || 0),
      terminal: null,
      aceitaEscrita: false,
      adormecida: false,
      fechada: false,
      vinculo: null,
      marca: null,
      pedido: null,
      subagentes: subagentesDe(r, Boolean(vivo)),
      abertura,
      retomada: situacoes.get(r.id) ?? null,
      ...(r.papel === 'worker' && vivo && comAgora ? { fazendoAgora: lembrarDoAgora(r.id) } : {}),
      ...(contexto ? { contexto } : {}),
      ...(computer ? { computer } : {})
    }
  }

  /** Só o Claude Code tem transcrição; sem ela, nulo. A transcrição muda com `/clear`: o leitor lembra por caminho. */
  function fazendoAgoraDe(id: string): string | null {
    const caminho = transcricaoDe(id)
    return caminho ? leitorDoAgora.ler(caminho) : null
  }

  function lembrarDoAgora(id: string): string | null {
    const frase = fazendoAgoraDe(id)
    agoraNoRetrato.set(id, frase)
    return frase
  }

  /**
   * A frase de algum worker vivo mudou desde o último retrato? Antes, cada gancho refazia o retrato e trazia a frase
   * nova de carona; agora o ciclo do motor pergunta aqui (o leitor relê cada transcrição no máximo a cada 2 s, só o
   * que entrou nela).
   */
  function atualizarFazendoAgora(): boolean {
    let mudou = false
    for (const id of [...agoraNoRetrato.keys()]) if (!vivos.has(id)) agoraNoRetrato.delete(id)
    for (const id of vivos.keys()) {
      if (catalogo.obter(id)?.papel !== 'worker') continue
      if (fazendoAgoraDe(id) !== (agoraNoRetrato.get(id) ?? null)) mudou = true
    }
    return mudou
  }

  function exigirRegistro(id: string): RegistroDeSessao {
    const r = catalogo.obter(id)
    if (!r) throw new RecusaDoApp('esta sessão não é do app')
    return r
  }

  /** Marca das sessões no meio de uma retomada antes de `prepararSaida`: `desfazerSaida` a devolve (revisão da U3, achado 9). */
  const marcaAntesDaSaida = new Map<string, { viviaAoSair: boolean; estadoAoSair: RegistroDeSessao['estadoAoSair'] }>()

  /** Marca quem está vivo (e em que estado) para voltar na próxima abertura (D-003, D-004) e liga `saindo`. */
  function prepararSaida(): void {
    for (const [id, vivo] of vivos) {
      // A sessão de uma Tarefa não é retomada sozinha (Decisão 137): o disparo dela termina como "o Houdini saiu".
      if (catalogo.obter(id)?.papel === 'tarefa') continue
      catalogo.mudar(id, { viviaAoSair: true, estadoAoSair: vivo.estado })
    }
    for (const id of emRetomada) {
      const r = catalogo.obter(id)
      if (!r || vivos.has(id)) continue
      if (!marcaAntesDaSaida.has(id)) marcaAntesDaSaida.set(id, { viviaAoSair: Boolean(r.viviaAoSair), estadoAoSair: r.estadoAoSair ?? null })
      catalogo.mudar(id, { viviaAoSair: true, estadoAoSair: 'done' })
    }
    saindo = true
    catalogo.gravarAgora()
  }

  /**
   * A saída foi preparada e não aconteceu (U3: o instalador não disparou, Decisão 110): desliga `saindo`, e os avisos
   * de worker parado voltam a sair. A marca de quem estava vivo fica (é a de todo terminal aberto); o estado gravado
   * para a volta, não.
   */
  function desfazerSaida(): void {
    saindo = false
    for (const id of vivos.keys()) catalogo.mudar(id, { estadoAoSair: null })
    // As que estavam no meio de uma retomada voltam à marca de antes, salvo se a retomada já as trouxe de volta.
    for (const [id, marca] of marcaAntesDaSaida) if (catalogo.obter(id) && !vivos.has(id)) catalogo.mudar(id, marca)
    marcaAntesDaSaida.clear()
    catalogo.gravarAgora()
  }

  // ---- ensaio fechado: o orquestrador no OpenCode ----

  /**
   * Conversa nova com o orquestrador no OpenCode (interruptor experimental): o modelo da linha do orquestrador
   * (`ORQUESTRADOR_DO_MODO_OPENCODE`, conferido antes pelo motor contra o catálogo), sem `claudeSessionId`. O arquivo
   * da conversa grava `agente: 'opencode'`, o terminal do app (`terminalApp`, por onde o orquestrador é achado) e a
   * sessão do OpenCode escolhida pelo app (`sessaoDoAgente`, que o `--session` cria). O pedido de abertura é digitado
   * quando a tela mostra o modelo, como no worker. O modo de gasto vai na linha (os workers do Claude o seguem), mas
   * não decide o modelo do orquestrador.
   */
  async function novaConversaNoOpencode(projeto: Projeto, validado: ReturnType<typeof validarPedido>, gasto: Gasto, opencode: boolean, modelo: string): Promise<{ conversa: string; sessao: string }> {
    if (modelo !== ORQUESTRADOR_DO_MODO_OPENCODE.principal && modelo !== ORQUESTRADOR_DO_MODO_OPENCODE.reserva) {
      throw new RecusaDoApp(`o orquestrador no OpenCode abre só com ${ORQUESTRADOR_DO_MODO_OPENCODE.principal} ou ${ORQUESTRADOR_DO_MODO_OPENCODE.reserva}`)
    }
    // Sem o opencode, nada é gravado: nem conversa, nem catálogo. O ambiente é montado antes, pela mesma razão.
    if (!localizarAgente('opencode')) throw new RecusaDoApp(mensagemDeAgenteAusente('opencode'))
    variaveisDoOpencode({ pasta: projeto.caminho, papel: 'orquestrador', projetoId: projeto.id }, modelo)
    const { texto } = validado
    const conversa = `C-${randomBytes(3).toString('hex')}`
    gravarPedido(projeto.caminho, conversa, validado)
    const id = novoId()
    const sessaoDoAgente = novoIdDeSessaoDoOpencode(agora())
    const naBranch = await criarConversaNaBranch(projeto.caminho, conversa, log)
    registrarConversa(projeto.caminho, conversa, {
      agente: 'opencode',
      origem: 'app',
      sessionId: null,
      claudeSessionId: null,
      sessaoDoAgente,
      terminalApp: id,
      orquestradorOpencode: true,
      gasto,
      gastoAvisado: gasto,
      ...(opencode ? { opencode: true } : {}),
      ...camposDoRegistro(naBranch)
    })
    const registro = catalogo.criar({
      id,
      agente: 'opencode',
      papel: 'orquestrador',
      projetoId: projeto.id,
      projeto: projeto.nome,
      pasta: naBranch?.worktree ?? projeto.caminho,
      claudeSessionId: null,
      titulo: texto ? tituloProvisorio(conversa, texto) : `Conversa ${conversa}`,
      task: null,
      conversa,
      orquestrador: null,
      worktree: naBranch?.catalogo ?? null,
      sessaoDoAgente,
      gasto,
      modelo,
      effort: null
    })
    const abertura = pedidoDeAbertura(conversa, projeto, camposDoRegistro(naBranch), gasto, opencode, true)
    digitados.lembrar(id, abertura, 'abertura')
    iniciarProcesso(registro, argumentosDoOpencode(sessaoDoAgente), true)
    pedidosDoOpencode.add(id)
    void entregarPedidoDoOpencode(id, abertura, modelo).finally(() => pedidosDoOpencode.delete(id))
    if (texto) void titulos?.gerar(id, texto)
    return { conversa, sessao: id }
  }

  /**
   * O modelo do orquestrador no OpenCode, pelo catálogo do `opencode models` (`modeloDoOrquestradorNoOpencode`): o
   * principal, ou a reserva quando o principal não está nele. Recusa quando nenhum dos dois está.
   */
  async function modeloDoOrquestradorNoOpencodeAgora(): Promise<string> {
    const catalogoDoOpencode = deps.catalogoDeModelos ? await deps.catalogoDeModelos('opencode') : CATALOGO_FIXO.opencode
    const modelo = modeloDoOrquestradorNoOpencode(catalogoDoOpencode)
    if (!modelo) {
      const { principal, reserva } = ORQUESTRADOR_DO_MODO_OPENCODE
      throw new RecusaDoApp(`o opencode instalado não oferece ${principal} nem ${reserva} (opencode models); confira o login no OpenCode Go`)
    }
    if (modelo !== ORQUESTRADOR_DO_MODO_OPENCODE.principal) log(`orquestrador no OpenCode: ${ORQUESTRADOR_DO_MODO_OPENCODE.principal} fora do catálogo; abre com a reserva ${modelo}`)
    return modelo
  }

  /**
   * "Retomar o orquestrador" de uma conversa com o orquestrador no OpenCode: o terminal do app gravado na conversa
   * (`terminalApp`), que precisa ser um orquestrador do OpenCode desta conversa, retomado pela sessão dele. Sem ele no
   * catálogo, recusa: nesta versão o app não cria outro terminal para a mesma sessão.
   */
  function retomarOrquestradorNoOpencode(projeto: Projeto, conversa: string, terminal: string): string {
    const r = catalogo.obter(terminal)
    if (!r || r.agente !== 'opencode' || r.papel !== 'orquestrador' || r.conversa !== conversa || r.projetoId !== projeto.id) {
      throw new RecusaDoApp('o terminal do orquestrador no OpenCode desta conversa não está mais no app')
    }
    if (emRetomada.has(r.id)) throw new RecusaDoApp('esta conversa já está sendo retomada')
    retomarDireto(r.id)
    return r.id
  }

  // A conferência roda antes de o motor emitir o primeiro retrato e antes de qualquer retomada (Decisão 94).
  if (deps.conferencia) await aplicarConferencia(deps.conferencia)

  return {
    canal: canal.caminho,
    sessoes: (): Sessao[] => catalogo.lista().map((r) => paraSessao(r)),
    vivo: (id: string): boolean => gerente.vivo(id),
    trabalhando: (): number => [...vivos.values()].filter((v) => v.estado === 'working').length,
    /** Terminais com processo vivo agora (contadores de desempenho). */
    quantosVivos: (): number => vivos.size,
    /** Agentes trabalhando em terminais de dentro do app (modo "app"): morrem se o app reiniciar. */
    trabalhandoDentroDoApp: (): number => [...vivos].filter(([id, v]) => v.estado === 'working' && !gerente.remoto(id)).length,
    /**
     * U4: os terminais vivos de um lado, com o título e se o agente trabalha, para o aviso antes de atualizar e a
     * pergunta da troca de serviço. `app`: os de dentro do app (morrem com ele); `servico`: os que rodam no serviço.
     */
    terminaisVivos(onde: 'app' | 'servico'): { id: string; titulo: string; trabalhando: boolean }[] {
      return [...vivos]
        .filter(([id]) => gerente.vivo(id) && gerente.remoto(id) === (onde === 'servico'))
        .map(([id, v]) => ({ id, titulo: catalogo.obter(id)?.titulo ?? id, trabalhando: v.estado === 'working' }))
    },
    /**
     * U4, "Trocar para o serviço novo": marca os terminais vivos no serviço para voltar por --resume (como num reinício)
     * e faz a saída deles não avisar parada. Grava o catálogo na hora. Devolve os ids marcados.
     */
    prepararTroca(): string[] {
      const ids = [...vivos.keys()].filter((id) => gerente.vivo(id) && gerente.remoto(id))
      for (const id of ids) {
        emTroca.add(id)
        catalogo.mudar(id, { viviaAoSair: true, estadoAoSair: vivos.get(id)?.estado ?? 'done' })
      }
      catalogo.gravarAgora()
      return ids
    },
    /** A troca não aconteceu: quem segue vivo volta a sair como antes (sem a marca do estado para a volta). */
    desfazerTroca(): void {
      for (const id of emTroca) if (vivos.has(id)) catalogo.mudar(id, { estadoAoSair: null })
      emTroca.clear()
      catalogo.gravarAgora()
    },
    atualizarAproximados,
    atualizarFazendoAgora,
    atualizarSubagentes,
    digitarAviso,

    /**
     * Estado e tela de um terminal para o diário dos avisos: a tela que a conferência do aviso acabou de ler (a que
     * contou na recusa), ou a de agora quando o laço nem chegou a tentar. Sem o rascunho do Marcus.
     */
    async retratoParaODiario(id: string): Promise<{ estado: EstadoSessao | null; tela: string[] | null }> {
      const estado = vivos.get(id)?.estado ?? catalogo.obter(id)?.estado ?? null
      const lida = telasDoAviso.get(id)
      const tela = lida && agora() - lida.em < TELA_DO_AVISO_VALE_MS ? lida : gerente.espelho(id) ? await lerTela(id) : null
      return { estado, tela: tela ? telaSemRascunho(tela.linhas, tela.semApagado) : null }
    },
    enviarMensagem,
    transcricaoDe,
    /** Quem digitou este texto no terminal, pela memória do app; nulo quando não foi o app (chat, eventosDoChat.ts). */
    origemDigitada: (id: string, texto: string) => digitados.origem(id, texto),

    /** Roda a conferência de novo (o serviço voltou a responder, ou foi encerrado e outro subiu). */
    conferirServico: (c: ConferenciaDoServico): Promise<Plano> => aplicarConferencia(c),
    /** O plano da última conferência: órfãos e sessões em outro serviço, para o estado e as caixas. */
    plano: (): Plano | null => plano,
    /** A retomada por --resume está liberada (serviço ligado, ausente ou sem serviço). */
    podeRetomar: (): boolean => podeRetomar,
    /** Terminais deste app que rodam no serviço. */
    vivosNoServico: (): number => gerente.vivos().filter((id) => gerente.remoto(id)).length,
    /**
     * O serviço caiu com o app aberto (Decisão 93): os processos já saíram com -1; cada sessão diz por quê, e o
     * Retomar a reabre num serviço novo. Sem retomada automática (pergunta 3 do DEFINE).
     */
    /**
     * O app perdeu o contato com o serviço sem prova de que ele caiu (Decisão 94, "na dúvida vale inalcancavel"): os
     * processos podem seguir vivos lá. Nada sai nem é dado como encerrado; a retomada fica bloqueada, nos dois modos,
     * até o contato voltar (nova conferência) ou a queda ser provada (`aoCairOServico`).
     */
    aoPerderContatoComOServico(ids: string[]): void {
      podeRetomar = false
      for (const id of ids) {
        if (!catalogo.obter(id)) continue
        semContato.add(id)
        situacoes.set(id, {
          tipo: 'falhou',
          texto: 'O app perdeu o contato com o serviço de terminais, que pode seguir vivo: esta sessão pode continuar rodando nele. Ela não é retomada nem dada como encerrada até o serviço responder ("Tentar de novo" na caixa do serviço).',
          saida: null,
          desde: agora()
        })
      }
      deps.aoMudar()
    },
    aoCairOServico(ids: string[]): void {
      for (const id of ids) {
        if (gerente.vivo(id) || !catalogo.obter(id)) continue
        situacoes.set(id, { tipo: 'falhou', texto: 'O serviço de terminais caiu e levou o processo desta sessão. "Retomar" a reabre num serviço novo.', saida: null, desde: agora() })
      }
      deps.aoMudar()
    },

    /**
     * Nova conversa no app (M2): o pedido vai para o arquivo da conversa; o orquestrador abre com a skill orq, no
     * modelo e effort do modo de gasto escolhido (M3 a M7). Sem `gasto`, vale o Padrão. `opencode`: o Modo OpenCode,
     * gravado como `opencode: true` e dito na linha de abertura; o orquestrador continua no Claude.
     */
    async novaConversa(
      projeto: Projeto,
      pedido: string,
      anexos: string[] = [],
      gasto: unknown = GASTO_INICIAL,
      opencode = false,
      orquestrador: { modelo: string } | null = null,
      computerUse = false
    ): Promise<{ conversa: string; sessao: string }> {
      // Pedido, anexos e modo conferidos antes de tudo: com qualquer recusa, nada é gravado (M4).
      const validado = validarPedido(pedido, anexos)
      if (!ehGasto(gasto)) throw new RecusaDoApp(MENSAGEM_DO_GASTO)
      if (typeof opencode !== 'boolean') throw new RecusaDoApp('o Modo OpenCode aceita true ou false')
      // Computer use (C1, R10): só no Claude Code, fora do Modo OpenCode, e com a central disponível.
      if (typeof computerUse !== 'boolean') throw new RecusaDoApp('o computer use aceita true ou false')
      if (computerUse && (orquestrador || opencode)) throw new RecusaDoApp(SO_NO_CLAUDE)
      if (computerUse) {
        const motivo = deps.computer ? deps.computer.indisponivel() : 'o computer use não está disponível neste Houdini'
        if (motivo) throw new RecusaDoApp(motivo)
      }
      if (orquestrador) return novaConversaNoOpencode(projeto, validado, gasto, opencode, orquestrador.modelo)
      const { texto } = validado
      // Sem o claude.exe, nada é gravado: nem conversa, nem catálogo.
      if (!localizarAgente('claude')) throw new RecusaDoApp(mensagemDeAgenteAusente('claude'))
      const conversa = `C-${randomBytes(3).toString('hex')}`
      gravarPedido(projeto.caminho, conversa, validado)
      const id = novoId()
      const claudeSessionId = randomUUID()
      // O git da branch e da worktree roda sem segurar o main (`gitAssincrono`).
      const naBranch = await criarConversaNaBranch(projeto.caminho, conversa, log)
      // O modo entra já avisado: a linha de abertura diz qual é (Decisão 81).
      registrarConversa(projeto.caminho, conversa, {
        agente: 'claude',
        origem: 'app',
        sessionId: null,
        claudeSessionId,
        terminalApp: id,
        gasto,
        gastoAvisado: gasto,
        ...(opencode ? { opencode: true } : {}),
        ...(computerUse ? { computerUse: true } : {}),
        ...camposDoRegistro(naBranch)
      })
      deps.computer?.selarChave(chaveDaConversa(projeto.caminho, conversa), computerUse)
      chavesDasConversas.set(`${projeto.caminho}\n${conversa}`, computerUse)
      const escolha = escolhaDoGasto(gasto)
      const registro = catalogo.criar({
        id,
        agente: 'claude',
        papel: 'orquestrador',
        projetoId: projeto.id,
        projeto: projeto.nome,
        pasta: naBranch?.worktree ?? projeto.caminho,
        claudeSessionId,
        titulo: texto ? tituloProvisorio(conversa, texto) : `Conversa ${conversa}`,
        task: null,
        conversa,
        orquestrador: null,
        worktree: naBranch?.catalogo ?? null,
        ...comoAbriu(escolha)
      })
      const abertura = pedidoDeAbertura(conversa, projeto, camposDoRegistro(naBranch), gasto, opencode)
      digitados.lembrar(registro.id, abertura, 'abertura')
      iniciarProcesso(registro, argumentosDoClaude(registro.papel, registro.projetoId, { nova: claudeSessionId }, abertura, escolha, registro.worktree, computerNaAbertura(registro, computerUse)), true)
      // O terminal já abriu com o nome provisório; o título curto chega depois.
      // Pedido só com anexo: não há texto para o título; fica o nome provisório.
      if (texto) void titulos?.gerar(id, texto)
      return { conversa, sessao: id }
    },

    modeloDoOrquestradorNoOpencode: modeloDoOrquestradorNoOpencodeAgora,
    retomarOrquestradorNoOpencode,

    // ---- Tarefas programadas (U3) ----
    abrirTarefa,
    situacaoDaTarefa,
    /** Encerra a sessão de uma Tarefa (resultado lido ou tempo máximo, R5). */
    encerrarTarefa(id: string): void {
      if (catalogo.obter(id)?.papel !== 'tarefa') throw new RecusaDoApp('esta sessão não é de uma Tarefa')
      gerente.encerrar(id)
    },
    /**
     * A chave "Computer use" do cabeçalho (Decisão 143): grava no `C-xxxxxx.json` (orquestrador) ou no catálogo (sessão
     * `conversa`) e nunca reabre o processo; vale na próxima abertura ou retomada ("vale ao retomar").
     */
    mudarComputerUse(id: string, ligado: boolean): { ok: boolean; motivo: string | null } {
      const r = exigirRegistro(id)
      if (typeof ligado !== 'boolean') throw new RecusaDoApp('o computer use aceita true ou false')
      if (r.agente !== 'claude') throw new RecusaDoApp(SO_NO_CLAUDE)
      if (r.papel === 'worker') throw new RecusaDoApp('o worker segue a chave da conversa do orquestrador')
      if (ligado) {
        const motivo = deps.computer ? deps.computer.indisponivel() : 'o computer use não está disponível neste Houdini'
        if (motivo) throw new RecusaDoApp(motivo)
      }
      if (r.papel === 'orquestrador' && r.conversa) {
        const caminho = deps.projeto(r.projetoId)?.caminho
        if (!caminho) throw new RecusaDoApp('o projeto desta conversa saiu da lista do app')
        registrarConversa(caminho, r.conversa, { computerUse: ligado })
        deps.computer?.selarChave(chaveDaConversa(caminho, r.conversa), ligado)
        chavesDasConversas.set(`${caminho}\n${r.conversa}`, ligado)
        deps.aoGravarRegistro?.()
      } else {
        catalogo.mudar(id, { computerUse: ligado }, true)
        deps.computer?.selarChave(chaveDaSessao(id), ligado)
      }
      log(`sessão ${id}: computer use ${ligado ? 'ligado' : 'desligado'}${vivoEmAlgumLugar(id) ? ' (vale ao retomar)' : ''}`)
      deps.aoMudar()
      return { ok: true, motivo: null }
    },
    /** Os terminais vivos (no app ou no serviço), para a abertura do computer use pelo selo (Decisão 151). */
    vivosAgora: (): string[] => catalogo.lista().filter((r) => vivoEmAlgumLugar(r.id)).map((r) => r.id),

    /** Sessão encerrada: novo processo no mesmo terminal do app, retomando a sessão do Claude Code (M5). Sem conferir o daemon. */
    retomar(id: string): void {
      if (emRetomada.has(id)) throw new RecusaDoApp('esta sessão já está sendo retomada')
      retomarDireto(id)
    },

    /**
     * O Retomar do Marcus: antes, se a conversa roda em segundo plano no Claude Code, `claude stop` (D-002). Um clique,
     * uma tentativa.
     */
    async retomarConferindo(id: string): Promise<void> {
      if (emRetomada.has(id)) throw new RecusaDoApp('esta sessão já está sendo retomada')
      emRetomada.add(id)
      try {
        await abrirRetomando(id)
      } finally {
        emRetomada.delete(id)
        deps.aoMudar()
      }
    },

    /** Retoma a conversa de uma task sem conferir o daemon (ver `retomarConversaDireto`). */
    retomarConversa(projeto: Projeto, conversa: string, claudeSessionId: string): string {
      const dono = donoDaConversa(projeto, conversa, idAtualDaConversa(projeto, conversa, claudeSessionId))
      if (emRetomada.has(dono?.id ?? '') || emRetomada.has(`conversa:${projeto.id}/${conversa}`)) throw new RecusaDoApp('esta conversa já está sendo retomada')
      return retomarConversaDireto(projeto, conversa, claudeSessionId)
    },

    /** "Retomar o orquestrador": segue o /bg, para a cópia de segundo plano (`claude stop`) e retoma no app. */
    async retomarConversaConferindo(projeto: Projeto, conversa: string, claudeSessionId: string): Promise<string> {
      const atual = idAtualDaConversa(projeto, conversa, claudeSessionId)
      const trava = donoDaConversa(projeto, conversa, atual)?.id ?? `conversa:${projeto.id}/${conversa}`
      if (emRetomada.has(trava)) throw new RecusaDoApp('esta conversa já está sendo retomada')
      emRetomada.add(trava)
      try {
        await pararSegundoPlano(atual)
        return retomarConversaDireto(projeto, conversa, claudeSessionId)
      } finally {
        emRetomada.delete(trava)
        deps.aoMudar()
      }
    },

    /**
     * D-003: ao abrir o app, retoma sozinho o que estava vivo quando ele saiu (`viviaAoSair`), um por vez:
     * orquestradores e conversas primeiro, depois os workers, respeitando o limite de workers por task e conferindo o
     * segundo plano de cada um (Codex e agy retomam pela sessão do CLI, `sessaoExterna.ts`). Não retoma: sessão do CLI não achada, conversa já aberta em outro terminal, pasta que sumiu, worktree de
     * conversa removida (não recria sozinho; conversa sem task aberta nem convida ao Retomar). Worker interrompido no
     * meio do trabalho, ou que não voltou, gera aviso guardado ao orquestrador da task (D-004); o app não digita
     * "continue" no worker.
     */
    async retomarOQueEstavaAberto(): Promise<{ retomadas: string[]; naoRetomadas: { id: string; motivo: string }[] }> {
      // Serviço vivo com o qual o app não fala (inalcançável, outro protocolo): nada é retomado sozinho (M5).
      if (!podeRetomar) {
        log('retomada ao abrir: suspensa, há um serviço de terminais vivo com o qual o app não consegue falar')
        return { retomadas: [], naoRetomadas: [] }
      }
      const marcados = catalogo
        .lista()
        .filter((r) => r.viviaAoSair)
        .sort((a, b) => (a.criadaEm < b.criadaEm ? -1 : a.criadaEm > b.criadaEm ? 1 : 0))
      const ordem = [...marcados.filter((r) => r.papel !== 'worker'), ...marcados.filter((r) => r.papel === 'worker')]
      const resumo = { retomadas: [] as string[], naoRetomadas: [] as { id: string; motivo: string }[] }
      for (const marcado of ordem) {
        const r = catalogo.obter(marcado.id)
        // O Marcus já retomou (ou o app já abriu) esta enquanto as anteriores abriam.
        if (!r?.viviaAoSair || vivoEmAlgumLugar(r.id) || emRetomada.has(r.id)) continue
        // Sem `estadoAoSair` (o app morreu sem o "Sair"), vale o último estado gravado.
        const estadoAoSair = r.estadoAoSair ?? r.estado
        const interrompido = r.papel === 'worker' && estadoAoSair != null && estadoAoSair !== 'done'
        // A marca sai antes de tentar: se o app cair no meio, a mesma sessão não é tentada para sempre.
        catalogo.mudar(r.id, { viviaAoSair: false, estadoAoSair: null }, true)
        let motivo = motivoParaNaoRetomar(r)
        let saida: string | null = null
        if (!motivo) {
          emRetomada.add(r.id)
          try {
            await abrirRetomando(r.id)
          } catch (erro) {
            motivo = semPonto((erro as Error).message)
            saida = erro instanceof FalhaComSaida ? erro.saida : null
          } finally {
            emRetomada.delete(r.id)
          }
        }
        if (motivo) {
          situar(r.id, 'nao-retomada', `Estava aberta quando o app saiu e não foi retomada ao abrir: ${motivo}.`, saida)
          resumo.naoRetomadas.push({ id: r.id, motivo })
        } else {
          resumo.retomadas.push(r.id)
        }
        if (r.papel === 'worker' && r.task && (motivo || interrompido)) {
          const texto = motivo ? avisoDeWorkerNaoRetomado(r.id, r.task, motivo) : avisoDeWorkerInterrompido(r.id, r.task)
          guardar(r, { tipo: 'worker-interrompido', chave: `worker-interrompido:${r.id}`, texto })
        }
        if (!motivo) await esperarAbertura(r.id)
      }
      if (ordem.length) log(`retomada ao abrir: ${resumo.retomadas.length} retomada(s), ${resumo.naoRetomadas.length} não (${resumo.naoRetomadas.map((n) => `${n.id}: ${n.motivo}`).join('; ') || 'nenhuma'})`)
      deps.aoMudar()
      return resumo
    },

    /** Algum terminal do app vivo já roda esta sessão do Claude Code? Antes de trazer do Orca, não pode haver (M6). */
    vivoComSessao(claudeSessionId: string): boolean {
      return catalogo.lista().some((r) => r.claudeSessionId === claudeSessionId && vivoEmAlgumLugar(r.id))
    },

    /** O claude.exe que o app abre existe? Conferido antes de fechar a sessão no Orca. */
    claudeDisponivel: (): boolean => Boolean(localizarAgente('claude')),

    /**
     * Sessão que estava no Orca (Decisão 27, passo 7): registro novo e o processo retomando a mesma conversa, com a
     * configuração normal do app, sem herdar o modo de permissão do Orca (Decisão 31). Orquestrador de uma conversa
     * `orq` entra como orquestrador dela (Decisão 29).
     */
    trazerDoOrca(t: { projeto: Projeto; pasta: string; claudeSessionId: string; titulo: string; papel: 'conversa' | 'orquestrador'; conversa: string | null }): string {
      if (catalogo.lista().some((r) => r.claudeSessionId === t.claudeSessionId && vivoEmAlgumLugar(r.id))) throw new RecusaDoApp('esta conversa já está aberta no app')
      if (!localizarAgente('claude')) throw new RecusaDoApp(mensagemDeAgenteAusente('claude'))
      const id = novoId()
      // Orquestrador de uma conversa `orq`: o modo dela, se tiver (quase nunca: pelo Orca a conversa abre sem modo).
      const escolha = t.papel === 'orquestrador' ? escolhaDoOrquestrador(t.projeto.caminho, t.conversa, null) : escolhaDoGasto(null)
      const registro = catalogo.criar({
        id,
        agente: 'claude',
        papel: t.papel,
        projetoId: t.projeto.id,
        projeto: t.projeto.nome,
        pasta: t.pasta,
        claudeSessionId: t.claudeSessionId,
        titulo: t.titulo || 'Sessão trazida do Orca',
        task: null,
        conversa: t.conversa,
        orquestrador: null,
        worktree: null,
        ...(t.papel === 'orquestrador' ? comoAbriu(escolha) : {})
      })
      iniciarProcesso(registro, argumentosDoClaude(registro.papel, registro.projetoId, { retomar: t.claudeSessionId }, null, escolha, registro.worktree), false)
      return id
    },

    // ---- a janela ----

    async anexar(id: string, cols: number, rows: number): Promise<string> {
      exigirRegistro(id)
      const espelho = gerente.espelho(id)
      anexado = id
      retratando = id
      buffer = ''
      inicioDoBuffer = espelho?.recebidos() ?? 0
      try {
        if (gerente.vivo(id)) gerente.redimensionar(id, cols, rows)
        const { texto, ate } = (await espelho?.retratoComPosicao()) ?? { texto: '', ate: 0 }
        // Outra conversa foi anexada enquanto isso: o acumulado já é dela.
        if (anexado !== id) return texto
        // O que o retrato já tem sai do acumulado; o resto vai à janela depois da resposta.
        const corte = Math.min(buffer.length, Math.max(0, ate - inicioDoBuffer))
        buffer = buffer.slice(corte)
        inicioDoBuffer += corte
        return texto
      } finally {
        if (retratando === id) {
          retratando = null
          if (buffer) agendarEnvio()
        }
      }
    },
    desanexar(id: string): void {
      if (anexado === id) anexado = null
    },
    escrever(id: string, texto: string): void {
      exigirRegistro(id)
      if (!gerente.vivo(id)) throw new RecusaDoApp('a sessão está encerrada; use Retomar')
      gerente.escrever(id, texto)
    },
    redimensionar(id: string, cols: number, rows: number): void {
      if (gerente.vivo(id)) gerente.redimensionar(id, cols, rows)
    },
    async encerrar(id: string): Promise<void> {
      exigirRegistro(id)
      gerente.encerrar(id)
    },
    /**
     * As variáveis do canal que o terminal recebeu: as do canal do serviço (onda 2) ou as do canal do app. Só para o
     * aceite, no processo de fundo: rodar o orq.mjs como se fosse de dentro daquele terminal. Nunca passa pela ponte.
     */
    ambienteDoTerminal(id: string): Record<string, string> | null {
      if (!gerente.vivo(id)) return null
      const doServico = ambientes.get(id)
      if (doServico) return { ...doServico }
      const ficha = fichas.get(id)
      return ficha ? { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: id, ORQ_APP_FICHA: ficha } : null
    },
    /**
     * Os comandos de worker que chegaram pelo canal do serviço com o app fora podem ser atendidos (Decisão 99, passo 5
     * da ordem ao voltar): a fila e as saídas já foram aplicadas, e o motor já tem o retrato que diz quem é orquestrador
     * de qual task. Daí em diante, os que chegarem são atendidos na hora.
     */
    liberarComandos(): void {
      ponte?.liberarComandos()
    },
    /** Saída planejada (`sair('manter')`): espera os comandos com efeito em curso terminarem, até `ms`. */
    esperarComandosComEfeito: (ms: number): Promise<boolean> => (ponte ? ponte.esperarComandosComEfeito(ms) : Promise.resolve(true)),
    async textoDaTela(id: string): Promise<string[]> {
      return (await gerente.espelho(id)?.linhas()) ?? []
    },
    /**
     * O app vai sair (Decisão 96, `saida.ts`): marca quem está vivo (e em que estado) para voltar na próxima abertura
     * (D-003, D-004) e cala os avisos de worker parado. Não mata ninguém: sessão no meio de uma retomada (claude stop)
     * também conta como viva. Os terminais do serviço seguem; os de dentro do app morrem com ele.
     */
    prepararSaida,
    desfazerSaida,
    /** Encerra os terminais de dentro do app (modo "app"); os do serviço seguem. */
    encerrarOsDoApp(): void {
      gerente.encerrarLocais()
    },
    /** Sair encerrando, só pelo gerente: prepara a saída e mata todos os processos, do app e do serviço. */
    encerrarTodos(): void {
      prepararSaida()
      gerente.encerrarTodos()
      catalogo.gravarAgora()
    },
    fechar(): void {
      for (const espera of esperasDoMeta) clearTimeout(espera)
      esperasDoMeta.clear()
      for (const espera of esperasDaTroca) clearTimeout(espera)
      esperasDaTroca.clear()
      titulos?.parar()
      canal.fechar()
    }
  }
}

export type SessoesDoApp = Awaited<ReturnType<typeof criarSessoesDoApp>>
