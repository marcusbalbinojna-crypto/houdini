// Contrato entre o motor (processo de fundo) e as telas. Os dois lados leem só este arquivo.
import type { AppAberto, AppPermitido, ComputerDaSessao, EstadoDoComputer, LinhaDeAcao, RespostaDoCartao, ResultadoDoSemprePermitir } from './computer'
import type { EstadoDoEscritorio, ResultadoDaPessoa, ResultadoDoPreparo, ViuNoStatus } from './escritorio'
import type { FerramentaComLogin, IdDaFerramenta, RetratoDasFerramentas } from './ferramentas'
import type { Gasto } from './gasto'
import type { Kanban, LeituraDoKanban, OperacaoDoKanban } from './kanban'
import type { EstadoNaTela, MudancaDoEstado } from './partesDoEstado'
import type { PropostaDeTarefa } from './propostaDeTarefa'
import type { SubagenteDaSessao } from './subagentes'
import type { RetratoDasTarefas, SalvamentoDaTarefa } from './tarefas'
import type { ContextoDaSessao, ResultadoDoRecarregar, TempoHumanoDaTask, UsoNoRetrato } from './uso'

/** Estados que o Orca informa. `blocked` e `waiting` são pedidos do agente esperando o Marcus. */
export type EstadoSessao = 'working' | 'blocked' | 'waiting' | 'done'

/**
 * Projeto da lista do app (Decisão 23). `origem`: veio do `repo list` do Orca ou foi adicionado no app.
 * `orcaId`: id do repositório no Orca, que liga as sessões do Orca ao projeto. Ausentes num projeto de formato antigo.
 * `skillsLiberadas`: as skills de `SKILLS_DESLIGADAS_POR_PADRAO` que as sessões do app neste projeto enxergam (P-4).
 */
export type Projeto = { id: string; nome: string; caminho: string; origem?: 'orca' | 'app'; orcaId?: string | null; skillsLiberadas?: string[]; logo?: string }

/** De onde veio o logo de um projeto: a imagem escolhida pelo Marcus no cadastro ou uma achada no repositório. */
export type OrigemDoLogo = 'escolhido' | 'repositorio'

/**
 * Projeto como as telas o veem: com a situação da pasta, conferida a cada 60 s, e as skills liberadas nele.
 * `logo`: a imagem em data URL (a CSP aceita `data:`), nula quando não há, e a tela mostra as iniciais.
 * `logoEscolhido`: o Marcus escolheu uma imagem; com `origemDoLogo` diferente de 'escolhido', ela sumiu do disco.
 */
export type ProjetoNaTela = {
  id: string
  nome: string
  caminho: string
  origem: 'orca' | 'app'
  pastaExiste: boolean
  git: boolean
  skillsLiberadas: string[]
  logo: string | null
  origemDoLogo: OrigemDoLogo | null
  logoEscolhido: boolean
}

/**
 * O botão "Trazer para o app" numa sessão (Decisão 30). `visivel` falso: o botão não aparece e `motivo` é a dica.
 * `pode` falso com `visivel`: o botão fica desativado (Orca fechado) ou recusa com o motivo ao clicar.
 */
export type PodeTrazer = { visivel: boolean; pode: boolean; motivo: string | null; avisos: string[] }

/** Uma transcrição do Claude Code que pode ser a da sessão do Orca (Decisão 26). */
export type CandidataDeTranscricao = { claudeSessionId: string; modificadaEm: number; primeira: string; ultima: string }

/** O que o diálogo de confirmação do "Trazer" mostra, antes de fechar qualquer coisa. */
export type PreparoDoTrazer = { pasta: string; candidatas: CandidataDeTranscricao[]; avisos: string[] }

/** Resultado de uma ação sobre a lista de projetos. `confirmar`: a remoção precisa da confirmação do Marcus. */
export type ResultadoDeProjeto = {
  ok: boolean
  motivo: string | null
  projeto?: ProjetoNaTela
  aviso?: string | null
  confirmar?: { tasks: number }
}

export type Vinculo = {
  papel: 'orquestrador' | 'worker'
  projetoId: string
  tasks: { id: string; titulo: string }[]
  /** Conversa do orquestrador (C-xxxxxx), quando a sessão é um orquestrador. */
  conversa: string | null
  /**
   * Orquestrador: o modo de gasto atual da conversa (`C-xxxxxx.json`), nulo na conversa sem modo. Ausente no vínculo de
   * worker e em retrato de formato antigo.
   */
  gasto?: Gasto | null
  /** Orquestrador: o modo mudou e ele ainda não foi avisado (`gasto` diferente de `gastoAvisado`, Decisão 81). */
  avisoDeGastoPendente?: boolean
  /** Orquestrador: a conversa está no Modo OpenCode (`opencode: true` no `C-xxxxxx.json`). Ausente vale desligado. */
  opencode?: boolean
}

export type OpcaoDeMenu = { tecla: string; rotulo: string; detalhe: string }

export type Menu = {
  pergunta: string
  opcoes: OpcaoDeMenu[]
  /** Identifica este menu na tela. A resposta só é enviada se a tela ainda mostrar o mesmo menu. */
  assinatura: string
}

/** O que a tela do terminal mostra quando o agente para pedindo algo ao Marcus. */
export type PedidoDoAgente = {
  /** Últimas linhas da tela, para quando o menu não é reconhecido. */
  linhas: string[]
  menu: Menu | null
  /**
   * Identifica a tela que o Marcus está vendo: a do menu, se reconhecido, senão a das linhas cruas.
   * Nula quando a tela não pôde ser lida como desenhada: nenhuma tecla é aceita.
   */
  assinatura: string | null
  /** Motivo de a tela não ser confiável, quando `assinatura` é nula. */
  aviso: string | null
  lidoEm: number
}

export type MarcaDaSessao = 'decisao' | 'pedido' | 'concluida'

/** Quem roda a sessão: o próprio app, num terminal dele, ou o Orca (mostrada como chat). */
export type OrigemDaSessao = 'app' | 'orca'

export type Sessao = {
  /** Sessão do Orca: orcaSessionId. Sessão do app: id do terminal (`T-<8 hex>`), que não muda com `/clear`. */
  id: string
  origem: OrigemDaSessao
  /** Sessão do app: com que papel o app a abriu. Só um terminal aberto como orquestrador assume uma conversa. */
  papelNoApp: 'conversa' | 'orquestrador' | 'worker' | 'tarefa' | null
  /** Sessão do app cujo processo terminou: aparece, pode ser retomada, não recebe tecla. */
  encerrada: boolean
  /** Sessão do app: id da sessão do Claude Code em curso (muda com `/clear`). */
  claudeSessionId: string | null
  /** Sessão do app sem ganchos (Codex, ou ganchos que não chegaram): estado lido da tela, aproximado. */
  estadoAproximado: boolean
  agente: string
  tipo: 'terminal' | 'chat'
  estado: EstadoSessao
  projetoId: string | null
  projeto: string
  workspace: string
  /** `repoId::caminho` do workspace, como o Orca informa. */
  worktreeId: string
  /** paneKey (`tabId:leafId`) do painel do Orca onde a sessão está aberta. */
  painel: string | null
  titulo: string
  /** Sessão do app aberta para uma conversa: o código dela (`C-xxxxxx`), mostrado discreto ao lado do título. */
  conversa?: string | null
  ultimaMensagem: string
  atualizadaEm: number
  /**
   * Quando a sessão nasceu, em ms: é a ordem da lista dentro do projeto (mais nova em cima), que a atividade não muda.
   * Sessão do app: a criação gravada no catálogo. Sessão do Orca (o CLI não diz quando ela começou): congelada na
   * primeira vez que o app a vê. Ausente em retrato antigo.
   */
  criadaEm?: number
  /** Quando o app viu a sessão entrar no estado atual, em ms. */
  desde: number
  /** Handle do terminal (term_...), quando o terminal está vivo. */
  terminal: string | null
  aceitaEscrita: boolean
  /** Listada pelo Orca, mas sem terminal vivo: workspace adormecido. Lê, não escreve. */
  adormecida: boolean
  /** Saiu da lista do Orca enquanto o app estava aberto. A conversa continua legível; não recebe mensagem. */
  fechada: boolean
  vinculo: Vinculo | null
  /** Aviso na lista; a sessão com marca sobe para o topo. */
  marca: MarcaDaSessao | null
  /** Só quando a sessão está em `waiting` ou `blocked` e a tela foi lida. */
  pedido: PedidoDoAgente | null
  /** Sessão do Orca: o botão "Trazer para o app" (Decisão 30). Nulo nas sessões do app. */
  trazer?: PodeTrazer | null
  /**
   * Subagentes que a sessão disparou (frente 4): ao vivo pelos ganchos, encerrada pela transcrição. Vazia nas sessões
   * do Orca (Decisão 49). Opcional: retrato de formato antigo, sem o campo, vale como vazia (M9).
   */
  subagentes?: SubagenteDaSessao[]
  /**
   * Sessão do app aberta como orquestrador: modo, modelo e effort com que o processo atual abriu (catálogo, Decisão 75).
   * Nulos: abriu sem modo (padrão do Claude Code). Nulo ou ausente nas outras sessões.
   */
  abertura?: { gasto: Gasto | null; modelo: string | null; effort: string | null } | null
  /**
   * Sessão do app que foi para o segundo plano do Claude Code ou que não voltou numa retomada: o que o app está
   * fazendo ou por que não conseguiu. Nula (ou ausente) no normal. Só em memória: some quando a sessão volta a abrir.
   */
  retomada?: SituacaoDeRetomada | null
  /**
   * Worker do app vivo, do Claude Code: a primeira frase da última mensagem de texto dele na transcrição, sem
   * markdown (lida pela cauda, com cache). Nula sem texto ainda; ausente nas outras sessões.
   */
  fazendoAgora?: string | null
  /**
   * Sessão do app viva, do Claude Code: o contexto que a resposta mais recente ocupou, lido da statusline (só em
   * memória). Nulo ou ausente: sem dado (sessão do Orca, Codex, Antigravity, ou a statusline ainda não chegou).
   */
  contexto?: ContextoDaSessao | null
  /**
   * Computer use (DESIGN_COMPUTER_USE_NO_APP, C1, C9, C10): a chave, se está no ar, o Parar, os atalhos e as ações.
   * Ausente nas sessões que não podem ter computer use (Orca, workers na U1, agentes que não são o Claude Code).
   */
  computer?: ComputerDaSessao
}

/**
 * - trazendo: a conversa foi para o segundo plano (/bg) e o app está trazendo de volta (claude stop e --resume);
 * - falhou: o claude stop ou a retomada falharam; o botão Retomar tenta de novo, uma vez por clique;
 * - em-segundo-plano: o Claude Code saiu logo ao retomar porque a conversa roda em segundo plano;
 * - nao-retomada: estava aberta quando o app saiu e o app não a retomou sozinho ao abrir (o motivo vem no texto);
 * - sem-ligacao: viva, reanexada do serviço de terminais depois de reiniciar o app, sem ganchos nem orq.mjs (onda 1);
 * - em-outro-servico: viva num serviço de terminais de outra versão, com o qual o app só lista e encerra.
 */
export type SituacaoDeRetomada = {
  tipo: 'trazendo' | 'falhou' | 'em-segundo-plano' | 'nao-retomada' | 'sem-ligacao' | 'em-outro-servico'
  /** Frase pronta para o Marcus. */
  texto: string
  /** Saída do comando que falhou (claude stop) ou as últimas linhas da tela do terminal; cortada. */
  saida: string | null
  desde: number
}

/**
 * Por que um aviso ao orquestrador ainda não saiu (o motivo da última tentativa, ou o estado dele quando o app nem
 * tentou) e desde quando (ms) é esse o motivo. Ausente: o app ainda não tentou neste ciclo de vida.
 */
export type EsperaDoAviso = { motivo: string; desde: number }

/** Aviso fixo ao orquestrador guardado na pasta da task e ainda não entregue (worker parou, interrompido, estratégia). */
export type AvisoGuardado = {
  id: string
  tipo: string
  /** `worker-parou:<id do worker>`, `worker-interrompido:<id>`, `estrategia`: de quem é o aviso (P-5). */
  chave?: string
  texto: string
  criadoEm: string
  espera?: EsperaDoAviso | null
}

export type DecisaoCartao = {
  id: string
  /** `confirmar-tarefa`: a Tarefa proposta pelo orquestrador (T14), com cartão e cor próprios. */
  tipo: 'decisao' | 'confirmar-task' | 'confirmar-tarefa'
  /** A Tarefa proposta, só em `confirmar-tarefa`; nula se o arquivo não a traz legível. */
  tarefa?: PropostaDeTarefa | null
  categoria: string
  pergunta: string
  opcoes: string[]
  origem: string | null
  criadaEm: string
  resposta: string | null
  respondidaEm: string | null
  /** Quando o orquestrador foi avisado da resposta. Nulo com resposta = aviso pendente. */
  avisadaEm: string | null
  /** Aviso da resposta ainda não entregue: por quê, desde quando. */
  esperaDoAviso?: EsperaDoAviso | null
  erro: string | null
}

export type EventoTask = {
  em: string
  tipo: string
  ator: string
  /** Resumo legível do evento. */
  texto: string
  /** Campos de texto do evento como foram gravados (agente, dispatch, status...). */
  dados: Record<string, string>
}

/** O histórico da task no retrato: `quantos` eventos e a `versao` deles (vazia sem eventos). */
export type ResumoDoHistorico = { quantos: number; versao: string }

/** Os eventos de uma task, em ordem, como o painel os pede; `versao` é a do `historico` do cartão quando foram lidos. */
export type HistoricoDaTask = { versao: string; eventos: EventoTask[] }

export type EstadoDoWorker = EstadoSessao | 'fechada' | 'desconhecido'

export type WorkerDaTask = {
  /** Estável dentro da task: o dispatch do Orca ou a posição do evento. */
  chave: string
  agente: string
  resumo: string
  iniciadoEm: string
  dispatch: string | null
  /** orcaSessionId da sessão do worker, quando foi possível ligar. */
  sessao: string | null
  estado: EstadoDoWorker
  entrega: { status: string; resumo: string; em: string } | null
  /**
   * Modelo e effort com que o worker abriu e o motivo da escolha, do evento `worker-iniciado` (Decisões 37 e 40).
   * Worker do app: sempre objeto, com `id`/`effort` nulos no padrão do Claude Code. Nulo: o app não sabe (worker da
   * orquestração do Orca, D-009 resposta 3).
   */
  modelo: { id: string | null; effort: string | null; motivo: string | null } | null
  /**
   * O `--papel` com que o orquestrador abriu o worker do app (o título da sessão), base do título nas telas
   * (`apresentarWorker`). Nulo ou ausente: worker do Orca ou antigo, e o título fica agente e modelo.
   */
  papel?: string | null
  /** Da sessão do worker (`Sessao.fazendoAgora`): o que ele está fazendo agora. Ausente sem sessão viva. */
  fazendoAgora?: string | null
}

export type Andamento = 'a-confirmar' | 'esperando' | 'em-andamento' | 'na-fila' | 'parada' | 'concluida'

/** Situação da task na fila da conversa (frente 5), derivada pelo registro (`situacaoNaFila`). */
export type SituacaoNaFila = 'a-confirmar' | 'pendente' | 'em-andamento' | 'concluida' | 'cancelada'

/**
 * Lugar da task na fila da conversa, já normalizado pelo registro (`filaDe`): task antiga, sem o campo, vem com a
 * ordem da criação e o resto nulo. `trecho`: as palavras do Marcus que pediram a task (origem `marcus`).
 */
export type FilaDaTask = {
  ordem: number
  origem: 'marcus' | 'orquestrador' | null
  trecho: string | null
  modo: 'fila' | 'paralelo' | null
  motivo: string | null
  iniciadaEm: string | null
  /** Pergunta ou consulta respondida no mesmo turno (Q1): fica só na linha recolhida e não notifica. */
  rapida: boolean
  cancelamento: { por: string; em: string; motivo: string } | null
}

/** Resultado do cancelamento no painel. `aviso`: a resposta ao cartão da task a confirmar (Decisão 68); nulo na pendente. */
export type CancelamentoNaFila = { cancelada: boolean; aviso: Entrega | null }

export type TaskCartao = {
  /** `${projetoId}/${id}`: único entre projetos. */
  chave: string
  projetoId: string
  projeto: string
  id: string
  titulo: string
  pedido: string
  criterios: string[]
  estado: 'proposta' | 'confirmada' | 'concluida' | 'cancelada'
  /**
   * Situação e lugar na fila da conversa (frente 5), sempre preenchidos pelo motor. Opcionais como `subagentes`: um
   * retrato de formato antigo, sem os campos, vale como antes da fila (`situacaoDe` e `filaDaTask` em `shared/fila`).
   */
  situacao?: SituacaoNaFila
  fila?: FilaDaTask
  andamento: Andamento
  /** Fase do SDD, quando a task usa SDD. Só uma etiqueta. */
  fase: string | null
  estrategia: { nome: string; rotulo: string; motivo: string } | null
  conversa: string | null
  /** orcaSessionId do orquestrador desta task, quando a sessão está na lista do Orca. */
  orquestrador: string | null
  orquestradorEstado: EstadoSessao | null
  /**
   * A conversa da task foi aberta no app e a sessão do Claude Code dela não está em nenhum terminal vivo
   * (o app saiu, ou um `/clear` trocou a sessão): o cartão oferece retomá-la.
   */
  orquestradorRetomavel: boolean
  /** O que está acontecendo agora na task, escrito pelo orquestrador (`orq.mjs agora`), com a hora. Nulo = nunca escreveu. */
  resumoDoAgora: { texto: string; em: string } | null
  /** Modo de gasto atual da conversa da task (`C-xxxxxx.json`); nulo na conversa sem modo (D-008). */
  gasto: Gasto | null
  /** A conversa da task está no Modo OpenCode: todo worker abre no OpenCode Go. Ausente vale desligado. */
  opencode?: boolean
  workers: WorkerDaTask[]
  decisoes: DecisaoCartao[]
  /**
   * Avisos guardados em `.claude/orq/tasks/<task>/avisos/` esperando o orquestrador parado (os entregues não vêm).
   * Opcional: cartão de formato antigo vale como sem avisos.
   */
  avisosPendentes?: AvisoGuardado[]
  /**
   * Quantos eventos a task tem (os últimos, até 200) e a versão deles. Os eventos não vêm no retrato (eram 3,7 MB dos
   * 5,7 MB do estado, S2 d): o painel da task os pede com `eventosDaTask` e pede de novo quando a versão muda.
   */
  historico: ResumoDoHistorico
  /**
   * Tempo humano estimado pelo orquestrador no `task concluir` (`tempoHumano` do último `task-concluida`), com a hora
   * da conclusão. Nulo ou ausente: task aberta, concluída sem estimativa ou retrato antigo.
   */
  tempoHumano?: TempoHumanoDaTask | null
  criadaEm: string
  erro: string | null
}

/** Conversa aberta que ainda não propôs task: o orquestrador está lendo o pedido. */
export type ConversaSemTask = {
  chave: string
  projetoId: string
  projeto: string
  id: string
  pedido: string
  iniciadaEm: string
  sessao: string | null
  /** Modo de gasto da conversa; nulo na conversa sem modo (D-008). */
  gasto: Gasto | null
  /** A conversa está no Modo OpenCode. Ausente vale desligado. */
  opencode?: boolean
}

export type EstadoDaSkill = 'ok' | 'ausente' | 'desatualizada'

/**
 * O serviço de terminais para a tela (Decisão 102, S1). A U4 monta o aviso de atualização em cima deste estado.
 * - modo: onde os terminais novos rodam nesta execução (preferência, ou "dentro do app nesta execução");
 * - situacao: ligado; subindo (os terminais novos esperam); indisponivel (não montou ou não subiu, `motivo`);
 *   outra-versao (vivo, de outro protocolo: só listar e encerrar); inalcancavel (vivo e mudo: nada foi retomado);
 *   ausente (nenhum serviço vivo e o modo é "app");
 * - geracao: a do serviço vivo (nula sem serviço); geracaoDoApp: a deste build; anterior: o vivo é de outra geração;
 * - vivos: terminais deste app no serviço; orfaos: vivos no serviço sem sessão no catálogo.
 */
/**
 * Onde os terminais rodam e como está o serviço (Decisão 102). `anterior`: o serviço vivo é de outra geração deste
 * build (U4: os terminais novos também abrem nele até "Trocar para o serviço novo"). `trocando` (U4): a troca está
 * encerrando o serviço anterior (ou de outra versão); os terminais novos esperam o desta versão subir.
 */
export type EstadoDoServico = {
  modo: 'servico' | 'app'
  situacao: 'ligado' | 'subindo' | 'indisponivel' | 'outra-versao' | 'inalcancavel' | 'ausente' | 'trocando'
  motivo: string | null
  geracao: string | null
  geracaoDoApp: string | null
  anterior: boolean
  vivos: number
  orfaos: number
}

/**
 * Versão e atualização do app (Decisão 109, contrato para a U4). A tela lê; quem muda é o processo principal.
 * - desligada: em desenvolvimento ou em captura de teste (`motivo` diz por quê); nenhuma chamada de rede;
 * - sem-novidade, consultando, disponivel (há `nova`), baixando (`progresso`), pronta (baixada e conferida),
 *   instalando (o app está saindo para o instalador), erro (`motivo` e `etapa`).
 * Não traz token, caminho de arquivo nem endereço.
 */
export type SituacaoDaAtualizacao = 'desligada' | 'sem-novidade' | 'consultando' | 'disponivel' | 'baixando' | 'pronta' | 'instalando' | 'erro'
export type EtapaDaAtualizacao = 'consulta' | 'download' | 'instalacao'

export type EstadoDaAtualizacao = {
  /** A versão deste app (`app.getVersion()`). */
  versao: string
  situacao: SituacaoDaAtualizacao
  /** A versão achada: em disponivel, baixando, pronta e instalando; em erro, a que falhou, se havia. */
  nova: string | null
  /** 0 a 100, inteiro; só em baixando. */
  progresso: number | null
  /** Em erro e em desligada: a frase para o Marcus, já sem token. */
  motivo: string | null
  /** Em erro: o que "Tentar de novo" refaz. */
  etapa: EtapaDaAtualizacao | null
  /** Última consulta que terminou e a próxima prevista (ms); nulos em desligada. */
  consultadaEm: number | null
  proximaConsultaEm: number | null
  /** De onde vem o feed: o repositório no GitHub ou o arquivo local de ensaio. */
  origem: 'github' | 'local' | null
  /** Primeira execução depois de uma atualização: a versão de antes. Nulo nas outras. */
  atualizadaDe: string | null
}

export type Estado = {
  agora: number
  /** Os terminais do app estão no ar: conversa nova abre no app, sem precisar do Orca. */
  terminaisDoApp: boolean
  /** O `opencode` está instalado (achado no PATH): só então a janela Nova conversa mostra o Modo OpenCode. */
  opencodeInstalado?: boolean
  /** Serviço de terminais (Decisão 102). Opcional: retrato de formato antigo, ou motor sem o serviço (testes). */
  servico?: EstadoDoServico | null
  /** Versão e atualização (Decisão 109). Opcional: retrato antigo, ou motor sem o serviço (testes). */
  atualizacao?: EstadoDaAtualizacao | null
  orca: { aberto: boolean; versao: string | null; motivo: string | null }
  skill: { estado: EstadoDaSkill; aviso: string | null }
  projetos: ProjetoNaTela[]
  sessoes: Sessao[]
  tasks: TaskCartao[]
  conversas: ConversaSemTask[]
  estrategias: { nome: string; rotulo: string }[]
  /**
   * Tracker de uso (frente 6): cota por conta e consumo por task. Opcional: retrato de formato antigo, ou motor sem o
   * serviço de uso (testes), não tem o campo e a tela não mostra nada de uso.
   */
  uso?: UsoNoRetrato | null
  /** Modo escritório (Decisão 140). Nulo com o modo desligado; opcional: retrato antigo, ou motor sem ele (testes). */
  escritorio?: EstadoDoEscritorio | null
  /** Tarefas programadas (U3). Opcional: retrato antigo, ou motor sem elas (testes). */
  tarefas?: RetratoDasTarefas | null
  /** Computer use (DESIGN_COMPUTER_USE_NO_APP): Parar tudo, "Sempre permitir" e pendências. Opcional: motor sem ele (testes). */
  computer?: EstadoDoComputer | null
}

/**
 * Que tipo de linha automática é: o pedido que abriu a sessão, um aviso do app ao orquestrador, uma mensagem do
 * orquestrador ao worker, ou o que o próprio Claude Code injeta (fim de comando em segundo plano, de subagente, de
 * monitor, interrupção do turno, outra notificação).
 */
export type TipoDeEvento = 'abertura' | 'aviso' | 'orquestrador' | 'segundo-plano' | 'subagente' | 'monitor' | 'interrupcao' | 'notificacao'

/** Linha "do usuário" na transcrição que o Marcus não escreveu: o chat mostra o resumo, e o texto original ao expandir. */
export type EventoDaConversa = { tipo: TipoDeEvento; resumo: string }

export type EntradaDaConversa = {
  papel: 'user' | 'assistant' | 'outro'
  texto: string
  ferramentas: string[]
  /** Só no chat das sessões do app: a entrada é um evento automático, não mensagem do Marcus. O Orca nunca preenche. */
  evento?: EventoDaConversa
}

export type Conversa = {
  sessao: string
  entradas: EntradaDaConversa[]
  /** Estado do último turno segundo a transcrição; nulo = desconhecido. */
  estado: string | null
  lidaEm: number
  erro: string | null
}

/** Resultado de uma mensagem do Marcus a uma sessão. */
export type Recibo = {
  situacao: 'entregue' | 'na-fila' | 'nao-entregue'
  motivo: string | null
}

/** Resultado de responder uma decisão: a resposta grava sempre; o aviso pode ficar pendente. */
export type Entrega = {
  gravada: boolean
  aviso: 'entregue' | 'pendente' | 'nao-entregue'
  motivo: string | null
}

export type RespostaDePedido = {
  ok: boolean
  motivo: string | null
  /** Tela depois da resposta, para o cartão mostrar o resultado. */
  pedido: PedidoDoAgente | null
}

export type Tela = 'conversas' | 'quadro' | 'fluxo' | 'kanban' | 'tarefas'

/** `programada` e `disparo`: o clique na notificação de uma Tarefa abre a tela Tarefas nela (T12). */
export type Navegacao = { tela: Tela; sessao: string | null; task: string | null; programada?: string | null; disparo?: string | null }

export type AlvoDeDecisao = { projetoId: string; task: string; id: string }

/**
 * Lista lateral: a seção das inativas (encerradas, fechadas e adormecidas) aberta ou recolhida, os projetos
 * recolhidos (pelo nome do grupo), os orquestradores com os workers recolhidos e as sessões fixadas no topo (pelo
 * id da sessão, na ordem em que foram fixadas). Substitui o antigo `filtroDaLista` ('ativas' | 'todas'), que ainda é lido.
 */
export type PreferenciasDaLista = {
  inativasAbertas: boolean
  projetosRecolhidos: string[]
  orquestradoresRecolhidos: string[]
  fixadas: string[]
}

/**
 * Ordem estável das sessões na lista (dentro de um projeto, workers embaixo do orquestrador e o topo "Precisa de
 * você" na mesma prioridade): a mais nova em cima, pela criação, e o id desempata. Não usa `atualizadaEm`: a conversa
 * que recebe mensagem não pula de lugar. Sem `criadaEm` (retrato antigo), vai para o fim.
 */
export const ordemDeCriacao = (a: Pick<Sessao, 'id' | 'criadaEm'>, b: Pick<Sessao, 'id' | 'criadaEm'>): number =>
  (b.criadaEm ?? 0) - (a.criadaEm ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export const LISTA_PADRAO: PreferenciasDaLista = { inativasAbertas: false, projetosRecolhidos: [], orquestradoresRecolhidos: [], fixadas: [] }

/**
 * Seções do painel da task que abrem e recolhem pelo título. "Esperando você" (decisões pendentes) fica de fora de
 * propósito: decisão pendente nunca some atrás de uma seção fechada.
 */
export const SECOES_DO_PAINEL = ['agora', 'estrategia', 'pedido', 'consumo', 'workers', 'respondidas', 'eventos', 'computer'] as const
export type SecaoDoPainel = (typeof SECOES_DO_PAINEL)[number]

/** Aberta (true) ou recolhida, por seção e não por task: vale para todas as tasks. */
export type PreferenciasDoPainel = Record<SecaoDoPainel, boolean>

/** O que importa para decidir fica aberto; o que é histórico ou detalhe técnico (estratégia, consumo) começa recolhido. */
export const PAINEL_PADRAO: PreferenciasDoPainel = {
  agora: true,
  estrategia: false,
  pedido: true,
  consumo: false,
  workers: false,
  respondidas: false,
  eventos: false,
  /** "Ações no computador" (C9): aberta, para o Marcus ver o que o agente fez nos apps. */
  computer: true
}

/** Vista do centro numa sessão do app: o chat ou o terminal. */
export type VistaDaConversa = 'chat' | 'terminal'

/** Vista com que abre a sessão com chat sem escolha própria, quando o Marcus não escolheu outra em Ajustes. */
export const VISTA_PADRAO: VistaDaConversa = 'terminal'

/**
 * `vistas`: a vista escolhida por sessão do app (pelo id do terminal); a sessão que não está aqui abre em `vistaPadrao`.
 * `painelAberto`: o painel lateral da tela Conversas aberto (padrão) ou recolhido numa faixa fina.
 * `kanbanProjeto`: caminho da pasta do último projeto escolhido na aba Kanban (pelo caminho, não pelo id `P-`, que muda
 * ao remover e adicionar a pasta).
 * Todos opcionais: arquivo de antes destas versões não tem os campos.
 */
export type Preferencias = {
  tela: Tela
  sessao: string | null
  task: string | null
  lista: PreferenciasDaLista
  painel: PreferenciasDoPainel
  vistas?: Record<string, VistaDaConversa>
  vistaPadrao?: VistaDaConversa
  painelAberto?: boolean
  kanbanProjeto?: string | null
}

/** Aparência do terminal do app (S3). Começa igual à do Orca do Marcus. */
export type AparenciaDoTerminal = { fonte: string; tamanho: number; tema: 'tango-dark' }

/** Bytes novos de um terminal do app, só da sessão que a janela tem aberta. */
export type DadosDoTerminal = { sessao: string; dados: string }

/** Resultado de uma ação sobre um terminal do app. */
export type Resultado = { ok: boolean; motivo: string | null }

/** Teclas que o cartão de pedido pode enviar quando o menu não foi reconhecido. */
export const TECLAS_ESPECIAIS = ['enter', 'esc', 'cima', 'baixo', 'tab'] as const
export type TeclaEspecial = (typeof TECLAS_ESPECIAIS)[number]

/** A API que o preload expõe em `window.orq`. Nada além disto chega às telas. */
export type PonteOrq = {
  /** O estado inteiro, com a versão: a base sobre a qual a tela junta os envios por partes (S2 b). */
  estado(): Promise<EstadoNaTela>
  /** Cada envio do estado traz só o que mudou desde a versão anterior (`juntarMudanca` em `@shared/partesDoEstado`). */
  aoMudar(ouvinte: (mudanca: MudancaDoEstado) => void): () => void
  aoMudarConversa(ouvinte: (conversa: Conversa) => void): () => void
  aoNavegar(ouvinte: (navegacao: Navegacao) => void): () => void
  abrirConversa(sessao: string): Promise<Conversa>
  fecharConversa(): Promise<void>
  enviar(sessao: string, texto: string, anexos: string[]): Promise<Recibo>
  /** `tecla`: um dígito de 1 a 9 ou uma de TECLAS_ESPECIAIS. `assinatura`: a do menu que o Marcus viu. */
  responderPedido(sessao: string, tecla: string, assinatura: string | null): Promise<RespostaDePedido>
  lerPedido(sessao: string): Promise<PedidoDoAgente | null>
  /**
   * `tarefa`: no cartão "Confirmar a Tarefa", a Tarefa como o Marcus viu ou editou; com a resposta "Confirmar a
   * Tarefa", o app cria a programada antes de gravar a resposta (T14).
   */
  responderDecisao(alvo: AlvoDeDecisao, resposta: string, tarefa?: PropostaDeTarefa): Promise<Entrega>
  reavisarDecisao(alvo: AlvoDeDecisao): Promise<Entrega>
  trocarEstrategia(projetoId: string, task: string, nome: string): Promise<Entrega>
  /** Sobe ou desce uma pendente uma posição na fila da conversa (M7). Recusa com a mensagem quando não há vizinha. */
  moverNaFila(projetoId: string, task: string, direcao: 'subir' | 'descer'): Promise<Resultado>
  /** Cancela uma pendente ou a confirmar (Decisão 68). Em andamento é recusada: pede-se na conversa. */
  cancelarNaFila(projetoId: string, task: string): Promise<CancelamentoNaFila>
  /** "Seguir a fila" (Q2): digita a linha fixa no orquestrador parado da conversa. */
  seguirFila(projetoId: string, conversa: string): Promise<Entrega>
  /** Kanban da pasta do projeto (Decisão 119). Arquivo ilegível ou de versão mais nova vem com `erro` e sem kanban. */
  lerKanban(projetoId: string): Promise<LeituraDoKanban>
  /** Aplica a operação sobre o arquivo e devolve o kanban gravado. Nunca abre terminal, conversa nem agente (M6). */
  mudarKanban(projetoId: string, operacao: OperacaoDoKanban): Promise<Kanban>
  /** Abre no terminal do app quando ele está disponível; sessao é o terminal novo, para a tela abrir nele. */
  /** `anexos`: caminhos absolutos; o motor copia cada um para a pasta da conversa e lista no pedido. */
  /** `gasto`: o modo escolhido na janela; só vale nos terminais do app (pelo Orca é ignorado, Decisão 82). */
  /** `opencode`: o Modo OpenCode ligado na janela; como o gasto, só nos terminais do app. */
  /** `orquestradorOpencode`: o interruptor experimental (ensaio fechado); o orquestrador abre no OpenCode, só no app. */
  /** `computerUse`: a chave "Computer use" da janela (C1); só nos terminais do app e só no Claude Code. */
  novaConversa(
    projetoId: string,
    pedido: string,
    anexos: string[],
    gasto?: Gasto,
    opencode?: boolean,
    orquestradorOpencode?: boolean,
    computerUse?: boolean
  ): Promise<{ conversa: string; sessao?: string }>
  /** Troca o modo de gasto da conversa (U4): grava e avisa o orquestrador, agora ou quando ele parar. */
  trocarGasto(projetoId: string, conversa: string, gasto: Gasto): Promise<Entrega>
  /** Grava uma imagem colada como arquivo temporário e devolve o caminho. */
  anexarImagem(nome: string, tipo: string, bytes: Uint8Array): Promise<string>
  /** Caminho no disco de um arquivo arrastado ou escolhido. */
  caminhoDoArquivo(arquivo: File): string
  abrirNoOrca(sessao: string): Promise<{ ok: boolean; motivo: string | null }>
  /** Abre o seletor de pasta do Windows no processo de fundo; a tela nunca manda um caminho (Decisão 24). */
  adicionarProjeto(): Promise<ResultadoDeProjeto>
  /** Sem `confirmado`, um projeto com tasks abertas devolve `confirmar` em vez de remover (P6). */
  removerProjeto(projetoId: string, confirmado: boolean): Promise<ResultadoDeProjeto>
  renomearProjeto(projetoId: string, nome: string): Promise<ResultadoDeProjeto>
  /** Libera ou esconde, nas sessões do app deste projeto, uma das skills que o app desliga por padrão (P-4). */
  liberarSkill(projetoId: string, skill: string, liberada: boolean): Promise<ResultadoDeProjeto>
  /** Abre o seletor de imagem no processo de fundo e grava a escolhida como logo do projeto; a tela não manda caminho. */
  escolherLogo(projetoId: string): Promise<ResultadoDeProjeto>
  /** Esquece a imagem escolhida: o logo volta a ser o achado no repositório, ou as iniciais. */
  logoAutomatico(projetoId: string): Promise<ResultadoDeProjeto>
  /** Confere se a sessão do Orca pode vir e acha a transcrição dela. Não fecha nada. */
  prepararTrazer(sessao: string): Promise<PreparoDoTrazer>
  /** Fecha a sessão no Orca, confirma e retoma a conversa num terminal do app; `sessao` é o terminal novo. */
  trazer(sessao: string, claudeSessionId: string): Promise<{ sessao: string }>
  instalarSkill(): Promise<{ ok: boolean; mensagem: string }>
  /** Botão do rodapé: passada local na hora e consulta do Fable fora do ciclo, sem furar os limites dele. */
  recarregarCota(): Promise<ResultadoDoRecarregar>
  /** Consulta agora, fora do ciclo de 6 h. Também é o "Tentar de novo" da etapa de consulta (Decisão 109). */
  procurarAtualizacao(): Promise<Resultado>
  /** Baixa a versão achada. Só em `disponivel`, ou em `erro` na etapa de download. */
  baixarAtualizacao(): Promise<Resultado>
  /** "Reiniciar para atualizar". Só em `pronta`. `ok` falso com motivo nulo: o Marcus cancelou a pergunta. */
  reiniciarParaAtualizar(): Promise<Resultado>
  /**
   * U4: "Trocar para o serviço novo" (serviço anterior) ou "Encerrar os terminais do serviço antigo" (outro
   * protocolo). Pergunta antes, no processo principal. `ok` falso com motivo nulo: o Marcus disse "Agora não".
   */
  trocarServicoDeTerminais(): Promise<Resultado>
  abrirLink(url: string): Promise<void>
  preferencias(): Promise<Preferencias>
  salvarPreferencias(preferencias: Preferencias): Promise<void>
  /** Liga a janela ao terminal de uma sessão do app: devolve o retrato da tela; depois chegam só os bytes novos. */
  anexarTerminal(sessao: string, cols: number, rows: number): Promise<string>
  desanexarTerminal(sessao: string): Promise<void>
  aoReceberDoTerminal(sessao: string, ouvinte: (dados: string) => void): () => void
  escreverNoTerminal(sessao: string, texto: string): Promise<void>
  redimensionarTerminal(sessao: string, cols: number, rows: number): Promise<void>
  encerrarTerminal(sessao: string): Promise<Resultado>
  /** Sessão do app encerrada: abre um terminal novo na mesma pasta, com a conversa anterior do Claude Code. */
  retomarSessao(sessao: string): Promise<Resultado>
  /** Task cuja conversa do orquestrador não está em nenhum terminal vivo: retoma a sessão dela no app. */
  retomarOrquestrador(projetoId: string, task: string): Promise<{ sessao: string }>
  aparencia(): Promise<AparenciaDoTerminal>
  /** Grava texto na área de transferência do Windows. */
  copiarTexto(texto: string): Promise<void>
  /** Cola no elemento em foco como o Ctrl+V do sistema (dispara o evento paste com texto, imagem ou arquivos). */
  colarDaArea(): Promise<void>
  // ---- painel Ferramentas: Claude Code, Codex, Node e Git ----
  /** O último retrato, sem detectar de novo. */
  ferramentas(): Promise<RetratoDasFerramentas>
  /** Relê o PATH do registro e detecta as quatro de novo. */
  detectarFerramentas(): Promise<RetratoDasFerramentas>
  aoMudarFerramentas(ouvinte: (retrato: RetratoDasFerramentas) => void): () => void
  /** Abre o instalador oficial num terminal do app. Recusa com outro terminal do painel aberto. */
  instalarFerramenta(id: IdDaFerramenta): Promise<RetratoDasFerramentas>
  /** Abre o próprio agente num terminal do app para a pessoa logar nele. O app não lê credencial. */
  loginNaFerramenta(id: FerramentaComLogin): Promise<RetratoDasFerramentas>
  anexarTerminalDaFerramenta(terminal: string, cols: number, rows: number): Promise<string>
  desanexarTerminalDaFerramenta(terminal: string): Promise<void>
  aoReceberDoTerminalDaFerramenta(terminal: string, ouvinte: (dados: string) => void): () => void
  escreverNoTerminalDaFerramenta(terminal: string, texto: string): Promise<void>
  redimensionarTerminalDaFerramenta(terminal: string, cols: number, rows: number): Promise<void>
  encerrarTerminalDaFerramenta(terminal: string): Promise<void>
  // ---- modo escritório (DESIGN_HOUDINI_NO_ESCRITORIO, Padrão 2) ----
  /** Primeiro uso: grava a pessoa e a pasta base (`escritorio.pessoa`). */
  definirPessoa(nome: string, pastaBase: string, confirmado: boolean): Promise<ResultadoDaPessoa>
  /** Cria a pasta do projeto dentro da pasta da pessoa e adiciona o projeto (`projeto.novo`). */
  novoProjeto(nome: string): Promise<ResultadoDeProjeto>
  /** As conferências de antes do "Preparar este PC" (`escritorio.conferir`). */
  conferirAntesDePreparar(): Promise<ResultadoDoPreparo>
  /** Grava a trava com elevação (`escritorio.preparar`). */
  prepararEstePc(mesmoComAviso: boolean): Promise<ResultadoDoPreparo>
  /** O que a pessoa viu no `/status` do Claude Code (`escritorio.status`). */
  confirmarStatus(viu: ViuNoStatus): Promise<ResultadoDoPreparo>
  /** Atualiza o Claude Code num terminal do painel Ferramentas (`ferramentas.atualizar`). */
  atualizarFerramenta(id: 'claude'): Promise<RetratoDasFerramentas>
  // ---- Tarefas programadas (U3, T1) ----
  /** Cria (`id` nulo) ou edita uma Tarefa; recusa com a mensagem de cada campo. */
  salvarTarefa(id: string | null, dados: unknown): Promise<SalvamentoDaTarefa>
  pausarTarefa(id: string, ativa: boolean): Promise<Resultado>
  rodarTarefaAgora(id: string): Promise<Resultado>
  /** A Tarefa que mudou fora do Houdini volta a ativa com o conteúdo que a tela mostra (Decisão 151, U4). */
  reconfirmarTarefa(id: string): Promise<Resultado>
  apagarTarefa(id: string): Promise<Resultado>
  /** O Marcus viu o aviso do tarefas.json estragado: o relógio volta a rodar. */
  verAvisoDasTarefas(): Promise<void>
  // ---- computer use (DESIGN_COMPUTER_USE_NO_APP, U1) ----
  /** A chave da conversa da sessão (`conversa.computerUse`, Decisão 143): grava e nunca reabre o processo. */
  mudarComputerUse(sessao: string, ligado: boolean): Promise<Resultado>
  /** Parar e Retomar o computer use de uma sessão (C10). */
  pararComputer(sessao: string): Promise<Resultado>
  retomarComputer(sessao: string): Promise<Resultado>
  /** "Parar o computer use" e "Retomar" de todas as sessões (bandeja e Ajustes). */
  pararTodoComputer(ligado: boolean): Promise<Resultado>
  /** A chave "Atalhos de sistema" da sessão (R4). */
  atalhosDoComputer(sessao: string, ligado: boolean): Promise<Resultado>
  /** As ações da sessão, as mais novas em cima (C9). */
  acoesDoComputer(sessao: string): Promise<LinhaDeAcao[]>
  aoAcaoDoComputer(ouvinte: (sessao: string, linha: LinhaDeAcao) => void): () => void
  /** Troca a lista "Sempre permitir" (C6). Recusa inteira, com o motivo, se um app não pode entrar. */
  salvarSemprePermitidos(lista: AppPermitido[]): Promise<ResultadoDoSemprePermitir>
  /** "Permitir sempre" ou "Descartar" de um app que entrou na lista fora do Houdini (Decisão 151). */
  responderPendenteDoComputer(id: string, permitir: boolean): Promise<ResultadoDoSemprePermitir>
  /** Os apps com janela aberta agora, para escolher nos Ajustes. */
  appsAbertos(): Promise<AppAberto[]>
  /** A resposta do Marcus no cartão "Permitir *X* nesta conversa?" (C5, C6). Recusa com o motivo, e o cartão fica. */
  responderCartaoDoComputer(id: string, resposta: RespostaDoCartao): Promise<{ ok: boolean; motivo: string | null }>
  /**
   * Contadores de desempenho da tela, a cada 10 s: as tarefas longas somadas pela tela. O preload junta os eventos
   * `estado` e `conversa` recebidos e o tempo até o quadro, e manda ao main, que grava em `desempenho.jsonl`.
   */
  relatarDesempenho(relato: DesempenhoDaTela): void
  /** "Recarregar a tela" da tela de erro (mapa do congelamento, seção 6): o main faz `webContents.reload()`. */
  recarregarTela(motivo: string): void
  /** Os eventos da task, para o histórico do painel (S2 d). Nulo: a task não está nas leituras do motor. */
  eventosDaTask(projetoId: string, task: string): Promise<HistoricoDaTask | null>
}

/** O que a tela soma das tarefas longas (PerformanceObserver de `longtask`) numa janela de 10 s. */
export type DesempenhoDaTela = { longtasks: number; msLongtasks: number; maiorLongtask: number }
