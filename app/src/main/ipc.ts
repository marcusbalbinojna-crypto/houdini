// A ponte do lado do motor: cada pedido das telas é validado antes de chegar ao Orca ou ao disco.
// Texto que um agente escreveu nunca chega aqui como comando: só ações com forma conhecida.
import { clipboard, ipcMain as ipcDoElectron, shell } from 'electron'
import type { AlvoDeDecisao, Resultado } from '@shared/protocolo'
import type { ViuNoStatus } from '@shared/escritorio'
import { TECLAS_ESPECIAIS } from '@shared/protocolo'
import type { Motor } from './estado'
import { LIMITE_DO_OSC52 } from '@shared/areaDeTransferencia'
import { MENSAGEM_DO_GASTO, ehGasto } from '@shared/gasto'
import { SKILLS_DESLIGADAS_POR_PADRAO } from '@shared/skillsDoProjeto'
import { type OperacaoDoKanban, validarOperacao } from '@shared/kanban'
import { LIMITE_DO_TEXTO, gravarImagem } from './pedido'
import { Recusa } from './recusa'
import type { Guarda } from './preferencias'
import { registrarPonteDasFerramentas } from './ferramentas/ponte'
import type { Ferramentas } from './ferramentas/servico'
import type { Trava } from './escritorio/servicoDaTrava'
import type { CentralDoComputer } from './computer/central'
import type { RespostaDoCartao } from '@shared/computer'
import { emCurso } from './paradas/marcador'

type Ouvinte = Parameters<typeof ipcDoElectron.handle>[1]

/**
 * Cada pedido da tela roda marcado para o vigia do main (`paradas/`): uma parada dentro de um canal sai com o nome
 * dele no `paradas.jsonl`. Vale a parte síncrona do pedido, que é a que pode segurar o main.
 */
const ipcMain = {
  handle(canal: string, ouvinte: Ouvinte): void {
    ipcDoElectron.handle(canal, (evento, ...args) => emCurso(`ipc ${canal}`, () => ouvinte(evento, ...args)))
  }
}

const ID_DE_SESSAO = /^[A-Za-z0-9_-]{6,120}$/
const ID_DE_PROJETO = /^[A-Za-z0-9_-]{1,120}$/
const ID_DE_TASK = /^[a-z0-9][a-z0-9-]{0,63}$/
const ID_DE_DECISAO = /^D-\d{3,}$/
const ESTRATEGIA = /^[a-z][a-z-]{1,40}$/
const ID_DE_CONVERSA = /^C-[a-z0-9]{4,12}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LIMITE_DO_NOME = 80
const LIMITE_DA_PASTA_BASE = 200

function exigir(condicao: unknown, mensagem: string): asserts condicao {
  if (!condicao) throw new Recusa(mensagem)
}

const texto = (valor: unknown, limite = LIMITE_DO_TEXTO): string => {
  exigir(typeof valor === 'string' && valor.length <= limite, 'texto inválido')
  return valor as string
}

function sessaoValida(motor: Motor, valor: unknown): string {
  exigir(typeof valor === 'string' && ID_DE_SESSAO.test(valor), 'id de sessão inválido')
  exigir(motor.sessao(valor as string), 'esta sessão não está na lista atual do Orca')
  return valor as string
}

function alvoValido(valor: unknown): AlvoDeDecisao {
  const a = (valor ?? {}) as Record<string, unknown>
  exigir(typeof a.projetoId === 'string' && ID_DE_PROJETO.test(a.projetoId), 'projeto inválido')
  exigir(typeof a.task === 'string' && ID_DE_TASK.test(a.task), 'task inválida')
  exigir(typeof a.id === 'string' && ID_DE_DECISAO.test(a.id), 'decisão inválida')
  return { projetoId: a.projetoId as string, task: a.task as string, id: a.id as string }
}

/** Erros de validação voltam com a mensagem; erros inesperados, com uma frase só. */
function tratar<A extends unknown[], R>(fn: (...args: A) => R | Promise<R>) {
  return async (_evento: Electron.IpcMainInvokeEvent, ...args: A): Promise<R> => {
    try {
      return await fn(...args)
    } catch (erro) {
      if (erro instanceof Recusa) throw new Error(erro.message)
      throw new Error((erro as Error)?.message || 'falha inesperada no app')
    }
  }
}

/** Registra um canal com o tratamento de erro desta ponte (as pontes de cada área, como a das Tarefas). */
export function registrarComTratamento(canal: string, fn: (...args: never[]) => unknown): void {
  ipcMain.handle(canal, tratar(fn as (...args: unknown[]) => unknown))
}

/** As três ações da atualização (Decisão 109): o processo principal valida a transição; a tela só pede. */
export type AcoesDaAtualizacao = { procurar(): Promise<Resultado>; baixar(): Promise<Resultado>; instalar(): Promise<Resultado> }

export function registrarPonte(
  motor: Motor,
  guarda: Guarda,
  atualizacao: AcoesDaAtualizacao | null = null,
  trocarServico: (() => Promise<Resultado>) | null = null,
  ferramentas: Ferramentas | null = null,
  trava: Trava | null = null,
  computer: CentralDoComputer | null = null
): void {
  // O estado inteiro, com a versão: a base sobre a qual a tela junta os envios por partes (S2 b).
  ipcMain.handle('estado.obter', tratar(() => motor.estadoParaATela()))
  // O histórico do painel da task (S2 d): só ids validados, procurados nas leituras do motor.
  ipcMain.handle(
    'task.eventos',
    tratar((dados: { projetoId?: unknown; task?: unknown }) => {
      exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
      exigir(typeof dados?.task === 'string' && ID_DE_TASK.test(dados.task), 'task inválida')
      return motor.eventosDaTask(dados.projetoId as string, dados.task as string)
    })
  )
  ipcMain.handle('conversa.abrir', tratar((sessao: unknown) => motor.abrirConversa(sessaoValida(motor, sessao))))
  ipcMain.handle('conversa.fechar', tratar(() => motor.fecharConversa()))

  ipcMain.handle(
    'sessao.enviar',
    tratar((dados: { sessao?: unknown; texto?: unknown; anexos?: unknown }) => {
      const sessao = sessaoValida(motor, dados?.sessao)
      exigir(Array.isArray(dados?.anexos), 'anexos inválidos')
      return motor.enviar(sessao, texto(dados.texto), dados.anexos as string[])
    })
  )

  ipcMain.handle(
    'pedido.responder',
    tratar((dados: { sessao?: unknown; tecla?: unknown; assinatura?: unknown }) => {
      const sessao = sessaoValida(motor, dados?.sessao)
      const tecla = dados?.tecla
      exigir(typeof tecla === 'string' && (/^[1-9]$/.test(tecla) || (TECLAS_ESPECIAIS as readonly string[]).includes(tecla)), 'tecla não permitida')
      const assinatura = dados?.assinatura
      exigir(assinatura === null || (typeof assinatura === 'string' && /^[0-9a-f]{8}$/.test(assinatura)), 'assinatura inválida')
      return motor.responderPedido(sessao, tecla as string, assinatura as string | null)
    })
  )
  ipcMain.handle('pedido.ler', tratar((sessao: unknown) => motor.lerPedido(sessaoValida(motor, sessao))))

  ipcMain.handle(
    'decisao.responder',
    tratar((dados: { alvo?: unknown; resposta?: unknown; tarefa?: unknown }) => {
      const resposta = texto(dados?.resposta, 4_000).trim()
      exigir(resposta, 'escreva a resposta')
      // A Tarefa do cartão "Confirmar a Tarefa" (T14) só passa adiante como objeto; quem valida é o armazém.
      const tarefa = dados?.tarefa && typeof dados.tarefa === 'object' && !Array.isArray(dados.tarefa) ? (dados.tarefa as Record<string, unknown>) : undefined
      return motor.responderDecisao(alvoValido(dados?.alvo), resposta, tarefa)
    })
  )
  ipcMain.handle('decisao.reavisar', tratar((alvo: unknown) => motor.reavisarDecisao(alvoValido(alvo))))

  ipcMain.handle(
    'estrategia.trocar',
    tratar((dados: { projetoId?: unknown; task?: unknown; nome?: unknown }) => {
      exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
      exigir(typeof dados?.task === 'string' && ID_DE_TASK.test(dados.task), 'task inválida')
      exigir(typeof dados?.nome === 'string' && ESTRATEGIA.test(dados.nome), 'estratégia inválida')
      return motor.trocarEstrategia(dados.projetoId as string, dados.task as string, dados.nome as string)
    })
  )

  // ---- fila da conversa (frente 5): o main lê a vizinha e a situação no registro; a tela só diz qual e para onde ----

  const taskDaFila = (dados: { projetoId?: unknown; task?: unknown } | undefined): [string, string] => {
    exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
    exigir(typeof dados?.task === 'string' && ID_DE_TASK.test(dados.task), 'task inválida')
    return [dados.projetoId as string, dados.task as string]
  }
  ipcMain.handle(
    'fila.mover',
    tratar((dados: { projetoId?: unknown; task?: unknown; direcao?: unknown }) => {
      const [projetoId, task] = taskDaFila(dados)
      exigir(dados.direcao === 'subir' || dados.direcao === 'descer', 'direção inválida')
      return motor.moverNaFila(projetoId, task, dados.direcao as 'subir' | 'descer')
    })
  )
  ipcMain.handle(
    'fila.cancelar',
    tratar((dados: { projetoId?: unknown; task?: unknown }) => motor.cancelarNaFila(...taskDaFila(dados)))
  )
  ipcMain.handle(
    'fila.seguir',
    tratar((dados: { projetoId?: unknown; conversa?: unknown }) => {
      exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
      exigir(typeof dados?.conversa === 'string' && ID_DE_CONVERSA.test(dados.conversa), 'conversa inválida')
      return motor.seguirFila(dados.projetoId as string, dados.conversa as string)
    })
  )

  // ---- kanban do projeto (Decisão 119): a tela manda o id do projeto e uma operação; nunca um caminho ----
  const operacaoValida = (valor: unknown): OperacaoDoKanban => {
    try {
      return validarOperacao(valor)
    } catch (erro) {
      throw new Recusa((erro as Error).message)
    }
  }
  ipcMain.handle(
    'kanban.ler',
    tratar((dados: { projetoId?: unknown }) => {
      exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
      return motor.lerKanban(dados.projetoId as string)
    })
  )
  ipcMain.handle(
    'kanban.mudar',
    tratar((dados: { projetoId?: unknown; operacao?: unknown }) => {
      exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
      return motor.mudarKanban(dados.projetoId as string, operacaoValida(dados.operacao))
    })
  )

  ipcMain.handle(
    'conversa.nova',
    tratar((dados: { projetoId?: unknown; pedido?: unknown; anexos?: unknown; gasto?: unknown; opencode?: unknown; orquestradorOpencode?: unknown; computerUse?: unknown }) => {
      exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
      exigir(dados.anexos === undefined || Array.isArray(dados.anexos), 'anexos inválidos')
      // Sem `gasto` (chamada antiga), o motor usa o Padrão; com, só um dos cinco valores de GASTOS (M4).
      exigir(dados.gasto === undefined || ehGasto(dados.gasto), MENSAGEM_DO_GASTO)
      // Modo OpenCode: ausente (chamada antiga) é desligado; com, só true ou false.
      exigir(dados.opencode === undefined || typeof dados.opencode === 'boolean', 'o Modo OpenCode aceita true ou false')
      // Orquestrador no OpenCode (ensaio): ausente é o Claude; com, só true ou false.
      exigir(dados.orquestradorOpencode === undefined || typeof dados.orquestradorOpencode === 'boolean', 'o orquestrador no OpenCode aceita true ou false')
      // Computer use (C1): ausente é desligado; com, só true ou false.
      exigir(dados.computerUse === undefined || typeof dados.computerUse === 'boolean', 'o computer use aceita true ou false')
      return motor.novaConversa(
        dados.projetoId as string,
        texto(dados.pedido),
        (dados.anexos ?? []) as string[],
        dados.gasto,
        dados.opencode === true,
        dados.orquestradorOpencode === true,
        dados.computerUse === true
      )
    })
  )

  ipcMain.handle(
    'conversa.gasto',
    tratar((dados: { projetoId?: unknown; conversa?: unknown; gasto?: unknown }) => {
      exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
      exigir(typeof dados?.conversa === 'string' && ID_DE_CONVERSA.test(dados.conversa), 'conversa inválida')
      exigir(ehGasto(dados.gasto), MENSAGEM_DO_GASTO)
      return motor.trocarGasto(dados.projetoId as string, dados.conversa as string, dados.gasto)
    })
  )

  ipcMain.handle(
    'anexo.imagem',
    tratar((dados: { nome?: unknown; tipo?: unknown; bytes?: unknown }) => {
      exigir(dados?.bytes instanceof Uint8Array, 'imagem inválida')
      return gravarImagem(texto(dados.nome ?? 'imagem', 200), texto(dados.tipo, 60), dados.bytes as Uint8Array)
    })
  )

  ipcMain.handle('orca.abrir', tratar((sessao: unknown) => motor.abrirNoOrca(sessaoValida(motor, sessao))))

  // ---- lista de projetos: a tela nunca manda caminho; o seletor do Windows escolhe a pasta (Decisão 24) ----

  const projetoValido = (valor: unknown): string => {
    exigir(typeof valor === 'string' && ID_DE_PROJETO.test(valor), 'projeto inválido')
    return valor as string
  }
  ipcMain.handle('projeto.adicionar', tratar(() => motor.adicionarProjeto()))
  ipcMain.handle(
    'projeto.remover',
    tratar((dados: { projetoId?: unknown; confirmado?: unknown }) => motor.removerProjeto(projetoValido(dados?.projetoId), dados?.confirmado === true))
  )
  ipcMain.handle(
    'projeto.renomear',
    tratar((dados: { projetoId?: unknown; nome?: unknown }) => {
      const nome = texto(dados?.nome, LIMITE_DO_NOME).trim()
      exigir(nome && !/[\r\n\t]/.test(nome), `o nome precisa ter de 1 a ${LIMITE_DO_NOME} caracteres, numa linha`)
      return motor.renomearProjeto(projetoValido(dados?.projetoId), nome)
    })
  )
  // Só uma skill da lista que o app desliga (P-4): a tela não libera nem esconde nenhuma outra.
  ipcMain.handle(
    'projeto.skill',
    tratar((dados: { projetoId?: unknown; skill?: unknown; liberada?: unknown }) => {
      const skill = typeof dados?.skill === 'string' ? dados.skill : ''
      exigir((SKILLS_DESLIGADAS_POR_PADRAO as readonly string[]).includes(skill), 'skill fora da lista das que o app desliga')
      exigir(typeof dados?.liberada === 'boolean', 'liberada precisa ser verdadeiro ou falso')
      return motor.liberarSkill(projetoValido(dados?.projetoId), skill, dados.liberada === true)
    })
  )

  // Logo do projeto: a tela só diz qual projeto; o seletor de imagem do Windows escolhe o arquivo.
  ipcMain.handle('projeto.escolherLogo', tratar((dados: { projetoId?: unknown }) => motor.escolherLogo(projetoValido(dados?.projetoId))))
  ipcMain.handle('projeto.logoAutomatico', tratar((dados: { projetoId?: unknown }) => motor.logoAutomatico(projetoValido(dados?.projetoId))))

  // ---- modo escritório (U1): nome e pasta base só viram caminho no motor, depois da regra do nome e da unidade ----
  ipcMain.handle(
    'escritorio.pessoa',
    tratar((dados: { nome?: unknown; pastaBase?: unknown; confirmado?: unknown }) => {
      const nome = texto(dados?.nome, LIMITE_DO_NOME)
      const pastaBase = texto(dados?.pastaBase, LIMITE_DA_PASTA_BASE)
      exigir(/^[A-Za-z]:[\\/]/.test(pastaBase) && !/[\r\n\t]/.test(pastaBase), 'a pasta base precisa começar com a letra de uma unidade, como Z:\\')
      exigir(typeof dados?.confirmado === 'boolean', 'confirmado precisa ser verdadeiro ou falso')
      return motor.definirPessoa(nome, pastaBase, dados.confirmado === true)
    })
  )
  ipcMain.handle('projeto.novo', tratar((dados: { nome?: unknown }) => motor.novoProjeto(texto(dados?.nome, LIMITE_DO_NOME))))

  // ---- trazer para o app: só sessão do Orca; o id do Claude Code só como uuid (Decisão 27) ----

  ipcMain.handle('sessao.prepararTrazer', tratar((sessao: unknown) => motor.prepararTrazer(sessaoValida(motor, sessao))))
  ipcMain.handle(
    'sessao.trazer',
    tratar((dados: { sessao?: unknown; claudeSessionId?: unknown }) => {
      const sessao = sessaoValida(motor, dados?.sessao)
      exigir(typeof dados?.claudeSessionId === 'string' && UUID.test(dados.claudeSessionId), 'id de sessão do Claude Code inválido')
      return motor.trazer(sessao, dados.claudeSessionId as string)
    })
  )
  ipcMain.handle('skill.instalar', tratar(() => motor.instalarSkill()))
  // Painel Ferramentas: detectar, instalar, logar e o terminal dele (validados em `ferramentas/ponte.ts`).
  if (ferramentas) registrarPonteDasFerramentas((canal, fn) => ipcMain.handle(canal, tratar(fn as (...args: unknown[]) => unknown)), ferramentas)
  // Sem argumento: a tela só pede; o token fica no leitor do Fable e a resposta é só o resultado.
  ipcMain.handle('cota.recarregar', tratar(() => motor.recarregarCota()))

  // ---- atualização (U3): sem argumento, como a cota; a entrada da instalação é uma só (Decisão 110) ----
  const semAtualizacao = async (): Promise<Resultado> => ({ ok: false, motivo: 'a atualização não está disponível neste app' })
  ipcMain.handle('atualizacao.procurar', tratar(() => (atualizacao ? atualizacao.procurar() : semAtualizacao())))
  ipcMain.handle('atualizacao.baixar', tratar(() => (atualizacao ? atualizacao.baixar() : semAtualizacao())))
  ipcMain.handle('atualizacao.instalar', tratar(() => (atualizacao ? atualizacao.instalar() : semAtualizacao())))
  // U4: a troca para o serviço de terminais desta versão. Sem argumento; a pergunta é do processo principal.
  ipcMain.handle('servico.trocar', tratar(() => (trocarServico ? trocarServico() : Promise.resolve<Resultado>({ ok: false, motivo: 'o serviço de terminais não está disponível neste app' }))))

  ipcMain.handle(
    'link.abrir',
    tratar(async (url: unknown) => {
      exigir(typeof url === 'string' && url.length < 2_000, 'link inválido')
      const endereco = new URL(url as string)
      exigir(endereco.protocol === 'https:' || endereco.protocol === 'http:', 'só links http e https abrem fora do app')
      await shell.openExternal(endereco.toString())
    })
  )

  ipcMain.handle('preferencias.obter', tratar(() => guarda.preferencias()))
  ipcMain.handle('preferencias.salvar', tratar((preferencias: unknown) => guarda.salvarPreferencias(preferencias)))

  // ---- terminais do app: só sessões do app; teclas só vão para terminal vivo ----

  const tamanho = (valor: unknown, minimo: number, maximo: number): number => {
    exigir(typeof valor === 'number' && Number.isFinite(valor), 'tamanho inválido')
    return Math.max(minimo, Math.min(maximo, Math.floor(valor as number)))
  }

  ipcMain.handle(
    'terminal.anexar',
    tratar((dados: { sessao?: unknown; cols?: unknown; rows?: unknown }) =>
      motor.anexarTerminal(sessaoValida(motor, dados?.sessao), tamanho(dados?.cols, 20, 500), tamanho(dados?.rows, 5, 300))
    )
  )
  ipcMain.handle('terminal.desanexar', tratar((sessao: unknown) => motor.desanexarTerminal(sessaoValida(motor, sessao))))
  ipcMain.handle(
    'terminal.escrever',
    tratar((dados: { sessao?: unknown; texto?: unknown }) => motor.escreverNoTerminal(sessaoValida(motor, dados?.sessao), texto(dados?.texto, LIMITE_DA_ESCRITA)))
  )
  ipcMain.handle(
    'terminal.redimensionar',
    tratar((dados: { sessao?: unknown; cols?: unknown; rows?: unknown }) =>
      motor.redimensionarTerminal(sessaoValida(motor, dados?.sessao), tamanho(dados?.cols, 20, 500), tamanho(dados?.rows, 5, 300))
    )
  )
  ipcMain.handle('terminal.encerrar', tratar((sessao: unknown) => motor.encerrarTerminal(sessaoValida(motor, sessao))))
  ipcMain.handle('sessao.retomar', tratar((sessao: unknown) => motor.retomarSessao(sessaoValida(motor, sessao))))
  ipcMain.handle(
    'orquestrador.retomar',
    tratar((dados: { projetoId?: unknown; task?: unknown }) => {
      exigir(typeof dados?.projetoId === 'string' && ID_DE_PROJETO.test(dados.projetoId), 'projeto inválido')
      exigir(typeof dados?.task === 'string' && ID_DE_TASK.test(dados.task), 'task inválida')
      return motor.retomarOrquestrador(dados.projetoId as string, dados.task as string)
    })
  )
  ipcMain.handle('terminal.aparencia', tratar(() => guarda.terminal().aparencia))

  // ---- área de transferência do terminal (fatia 1 da etapa 2) ----

  // Copiar pelo processo principal: vale mesmo com a janela sem foco (o OSC 52 do agente chega a qualquer hora).
  ipcMain.handle('area.copiar', tratar((valor: unknown) => clipboard.writeText(texto(valor, LIMITE_DO_OSC52))))
  // Colar como o Ctrl+V do sistema: o evento paste chega à tela com texto, imagem ou os arquivos do Explorer.
  ipcMain.handle('area.colar', (evento) => {
    evento.sender.paste()
  })

  // ---- modo escritório: "Preparar este PC" (U2). O motor recusa com o modo desligado (Decisão 131) ----
  if (trava) {
    ipcMain.handle('escritorio.conferir', tratar(() => trava.conferirAntes()))
    ipcMain.handle(
      'escritorio.preparar',
      tratar((dados: { mesmoComAviso?: unknown }) => {
        exigir(typeof dados?.mesmoComAviso === 'boolean', 'pedido de preparo inválido')
        return trava.preparar(dados.mesmoComAviso as boolean)
      })
    )
    ipcMain.handle(
      'escritorio.status',
      tratar((dados: { viu?: unknown }) => {
        exigir(VIU_NO_STATUS.includes(dados?.viu as ViuNoStatus), 'resposta do /status inválida')
        return trava.confirmarStatus(dados.viu as ViuNoStatus)
      })
    )
  }

  // ---- computer use (DESIGN_COMPUTER_USE_NO_APP, U1): só sessões do app; a lista passa pelo travas.mjs na central ----
  if (computer) {
    const sessaoDoApp = (valor: unknown): string => {
      const sessao = sessaoValida(motor, valor)
      exigir(ID_DO_TERMINAL.test(sessao), 'computer use só nas sessões do app')
      return sessao
    }
    const ligado = (valor: unknown): boolean => {
      exigir(typeof valor === 'boolean', 'a chave aceita true ou false')
      return valor as boolean
    }
    const feito = { ok: true, motivo: null }
    ipcMain.handle(
      'conversa.computerUse',
      tratar((dados: { sessao?: unknown; ligado?: unknown }) => motor.mudarComputerUse(sessaoDoApp(dados?.sessao), ligado(dados?.ligado)))
    )
    ipcMain.handle('computer.parar', tratar(async (sessao: unknown) => (await computer.parar(sessaoDoApp(sessao)), feito)))
    ipcMain.handle('computer.retomar', tratar(async (sessao: unknown) => (await computer.retomar(sessaoDoApp(sessao)), feito)))
    ipcMain.handle('computer.pararTudo', tratar(async (dados: { ligado?: unknown }) => (await computer.mudarPararTudo(ligado(dados?.ligado)), feito)))
    ipcMain.handle(
      'computer.atalhos',
      tratar((dados: { sessao?: unknown; ligado?: unknown }) => (computer.mudarAtalhos(sessaoDoApp(dados?.sessao), ligado(dados?.ligado)), feito))
    )
    ipcMain.handle('computer.acoes', tratar((sessao: unknown) => computer.acoes(sessaoDoApp(sessao))))
    ipcMain.handle(
      'computer.semprePermitidos',
      tratar((lista: unknown) => {
        exigir(Array.isArray(lista) && lista.length <= 200, 'lista inválida')
        return computer.salvarSemprePermitidos(lista)
      })
    )
    ipcMain.handle(
      'computer.pendente',
      tratar((dados: { id?: unknown; permitir?: unknown }) => {
        exigir(typeof dados?.id === 'string' && /^A-[0-9a-f]{8}$/.test(dados.id), 'pendência inválida')
        return computer.responderPendente(dados.id as string, ligado(dados?.permitir))
      })
    )
    ipcMain.handle('computer.appsAbertos', tratar(() => computer.appsAbertos()))
    // U2 (C5, C6): a resposta do cartão "Permitir *X* nesta conversa?".
    ipcMain.handle(
      'computer.responder',
      tratar((dados: { id?: unknown; resposta?: unknown }) => {
        exigir(typeof dados?.id === 'string' && /^A-[0-9a-f]{8}$/.test(dados.id), 'pedido inválido')
        exigir(dados.resposta === 'permitir' || dados.resposta === 'sempre' || dados.resposta === 'negar', 'a resposta do cartão é permitir, sempre ou negar')
        return computer.responder(dados.id as string, dados.resposta as RespostaDoCartao)
      })
    )
  }
}

const ID_DO_TERMINAL = /^T-[0-9a-f]{8}$/

const VIU_NO_STATUS: readonly ViuNoStatus[] = ['drop-ins', 'outra-fonte', 'nao-vi']

/** Uma escrita é o que o xterm manda por tecla ou colagem; colagem maior que isso é recusada. */
const LIMITE_DA_ESCRITA = 64 * 1024
