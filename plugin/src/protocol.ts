// Contrato entre a aba Quadro e o worker. Os dois lados leem este arquivo.

export type EstadoAgente = 'working' | 'blocked' | 'waiting' | 'done'

export type AgenteVivo = {
  terminalId: string
  workspaceId: string
  projectId: string | null
  projeto: string
  workspace: string
  agente: string
  titulo: string
  estado: EstadoAgente
  /** Quando entrou no estado atual, em ms. */
  desde: number
  sessionId: string | null
  ultima: { em: number; ferramenta: string; alvo: string } | null
  /** Últimas linhas da tela, só quando o agente está travado. */
  trecho: string[] | null
  /** Título da tarefa que a orquestração do Orca despachou para esta sessão, quando ela é um worker. */
  tarefaOrca: string | null
  /** A que task do quadro esta sessão pertence, e em que papel. Nulo para sessões avulsas. */
  vinculo: Vinculo | null
}

export type Vinculo = {
  papel: 'orquestrador' | 'worker'
  projectId: string
  tasks: { id: string; titulo: string }[]
}

export type WorkerDaTask = Pick<AgenteVivo, 'terminalId' | 'agente' | 'titulo' | 'estado' | 'desde' | 'ultima' | 'tarefaOrca'>

export type DecisaoCartao = {
  id: string
  tipo: 'decisao' | 'confirmar-task'
  categoria: string
  pergunta: string
  opcoes: string[]
  origem: string | null
  criadaEm: string
  resposta: string | null
  respondidaEm: string | null
  /** Quando o orquestrador foi avisado da resposta. Nulo com resposta = aviso pendente. */
  avisadaEm: string | null
}

export type EventoCartao = { em: string; tipo: string; ator: string; texto: string }

export type TaskCartao = {
  id: string
  titulo: string
  pedido: string
  estado: 'proposta' | 'confirmada' | 'concluida' | 'cancelada'
  /** Em que pé a task está; decide a coluna do quadro. */
  andamento: 'a-confirmar' | 'esperando' | 'em-andamento' | 'parada' | 'concluida'
  /** Fase do SDD, quando a task usa SDD. É só uma etiqueta no cartão. */
  fase: string | null
  estrategia: { nome: string; rotulo: string; motivo: string } | null
  conversa: string | null
  /** Estado da sessão do orquestrador desta task, quando ela está aberta no Orca. */
  sessao: { terminalId: string; estado: EstadoAgente } | null
  /** Sessões de worker abertas agora que trabalham nesta task. */
  workers: WorkerDaTask[]
  pendentes: DecisaoCartao[]
  respondidas: DecisaoCartao[]
  eventos: EventoCartao[]
  erro: string | null
}

export type Pendencia = { projectId: string; projeto: string; decisoes: number }

export type EstadoQuadro = {
  agora: number
  agentes: AgenteVivo[]
  /** Decisões pendentes por projeto, para o contador global. */
  pendencias: Pendencia[]
  estrategias: { nome: string; rotulo: string }[]
  /** Todos os projetos locais do Orca, para trocar de quadro sem sair da tela. */
  projetos: { id: string; nome: string }[]
  /** O Orca cortou a lista de workspaces: pode haver sessões que não aparecem. */
  incompleto: boolean
  /** Nulo quando a skill orq instalada bate com a do plugin; senão, o que fazer. */
  avisoDaSkill: string | null
}

/** Conversa aberta pelo plugin que ainda não tem task: o orquestrador está lendo o pedido. */
export type ConversaSemTask = {
  id: string
  pedido: string
  iniciadaEm: string
  sessao: { terminalId: string; estado: EstadoAgente } | null
}

export type TarefasProjeto = {
  projeto: { id: string; nome: string; caminho: string } | null
  tasks: TaskCartao[]
  conversas: ConversaSemTask[]
  erro: string | null
}

export type Entrega = { gravada: boolean; aviso: 'entregue' | 'nao-entregue'; motivo: string | null }

declare module 'orca' {
  interface PluginRequests {
    'quadro.estado': { output: EstadoQuadro }
    'quadro.tarefas': { input: { projectId: string }; output: TarefasProjeto }
    'quadro.abrirProjeto': { input: { projectId: string }; output: { aberto: boolean } }
    'decisao.responder': {
      input: { projectId: string; task: string; id: string; resposta: string }
      output: Entrega
    }
    'decisao.reenviarAviso': { input: { projectId: string; task: string; id: string }; output: Entrega }
    'estrategia.trocar': { input: { projectId: string; task: string; nome: string }; output: Entrega }
    'conversa.nova': { input: { projectId: string; pedido: string }; output: { conversa: string } }
    'conversa.retomar': { input: { projectId: string; task: string }; output: { terminalId: string } }
    'terminal.ir': { input: { terminalId: string }; output: { focado: boolean } }
    'registro.abrir': { input: { projectId: string; task: string }; output: { aberto: boolean } }
  }
  interface PluginPanelEvents {
    /** Algo mudou; a aba busca o estado de novo. */
    'quadro.mudou': { motivo: string }
  }
}
