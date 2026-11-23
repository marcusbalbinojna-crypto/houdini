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
}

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
  fase: string | null
  estrategia: { nome: string; rotulo: string; motivo: string } | null
  conversa: string | null
  /** Estado da sessão do orquestrador desta task, quando ela está aberta no Orca. */
  sessao: { terminalId: string; estado: EstadoAgente } | null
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
  /** O Orca cortou a lista de workspaces: pode haver sessões que não aparecem. */
  incompleto: boolean
  /** Nulo quando a skill orq instalada bate com a do plugin; senão, o que fazer. */
  avisoDaSkill: string | null
}

export type TarefasProjeto = {
  projeto: { id: string; nome: string; caminho: string } | null
  tasks: TaskCartao[]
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
