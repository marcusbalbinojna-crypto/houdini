// As telas só enxergam estes métodos, em window.orq. Nada de fs, child_process ou ipcRenderer cru.
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { LinhaDeAcao } from '@shared/computer'
import type { RetratoDasFerramentas } from '@shared/ferramentas'
import type { MudancaDoEstado } from '@shared/partesDoEstado'
import type { Conversa, DadosDoTerminal, DesempenhoDaTela, Navegacao, PonteOrq } from '@shared/protocolo'

function ouvir<T>(canal: string, ouvinte: (valor: T) => void): () => void {
  const repassar = (_: unknown, valor: T) => ouvinte(valor)
  ipcRenderer.on(canal, repassar)
  return () => {
    ipcRenderer.removeListener(canal, repassar)
  }
}

// Contadores de desempenho (mapa dos travamentos, seção 3.2): os eventos são contados aqui, onde chegam uma vez só,
// sem outra cópia do estado pela ponte. O tempo até o quadro vai da chegada do `estado` (antes da cópia para a tela e
// do render do React) ao próximo quadro. A tela soma as tarefas longas e chama `relatarDesempenho` a cada 10 s.
// Mapa do congelamento (seção 5 A): `quadros` conta os quadros pintados que atenderam esses pedidos, um por quadro (os
// pedidos servidos no mesmo quadro recebem a mesma hora do quadro), e o relato leva a visibilidade da página. Estados
// chegando, página visível e nenhum quadro é a tela que não pinta, que o vigia de quadros do main procura.
const contagem = { estados: 0, conversas: 0, msAteOQuadro: 0, quadros: 0 }
let ultimoQuadro = -1
ipcRenderer.on('estado', () => {
  contagem.estados += 1
  const inicio = performance.now()
  requestAnimationFrame((horaDoQuadro) => {
    contagem.msAteOQuadro += performance.now() - inicio
    if (horaDoQuadro !== ultimoQuadro) {
      ultimoQuadro = horaDoQuadro
      contagem.quadros += 1
    }
  })
})
ipcRenderer.on('conversa', () => {
  contagem.conversas += 1
})
const numero = (valor: unknown): number => (typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 ? valor : 0)

function relatarDesempenho(relato: DesempenhoDaTela): void {
  ipcRenderer.send('desempenho.tela', {
    longtasks: numero(relato?.longtasks),
    msLongtasks: numero(relato?.msLongtasks),
    maiorLongtask: numero(relato?.maiorLongtask),
    ...contagem,
    visibilidade: document.visibilityState === 'visible' ? 'visible' : 'hidden'
  })
  contagem.estados = 0
  contagem.conversas = 0
  contagem.msAteOQuadro = 0
  contagem.quadros = 0
}

const ponte: PonteOrq = {
  estado: () => ipcRenderer.invoke('estado.obter'),
  eventosDaTask: (projetoId, task) => ipcRenderer.invoke('task.eventos', { projetoId, task }),
  // Só a mudança atravessa a ponte (S2 b): a tela junta no estado que tem, sem copiar o resto de novo.
  aoMudar: (ouvinte) => ouvir<MudancaDoEstado>('estado', ouvinte),
  aoMudarConversa: (ouvinte) => ouvir<Conversa>('conversa', ouvinte),
  aoNavegar: (ouvinte) => ouvir<Navegacao>('navegar', ouvinte),
  abrirConversa: (sessao) => ipcRenderer.invoke('conversa.abrir', sessao),
  fecharConversa: () => ipcRenderer.invoke('conversa.fechar'),
  enviar: (sessao, texto, anexos) => ipcRenderer.invoke('sessao.enviar', { sessao, texto, anexos }),
  responderPedido: (sessao, tecla, assinatura) => ipcRenderer.invoke('pedido.responder', { sessao, tecla, assinatura }),
  lerPedido: (sessao) => ipcRenderer.invoke('pedido.ler', sessao),
  responderDecisao: (alvo, resposta, tarefa) => ipcRenderer.invoke('decisao.responder', { alvo, resposta, tarefa }),
  reavisarDecisao: (alvo) => ipcRenderer.invoke('decisao.reavisar', alvo),
  trocarEstrategia: (projetoId, task, nome) => ipcRenderer.invoke('estrategia.trocar', { projetoId, task, nome }),
  moverNaFila: (projetoId, task, direcao) => ipcRenderer.invoke('fila.mover', { projetoId, task, direcao }),
  cancelarNaFila: (projetoId, task) => ipcRenderer.invoke('fila.cancelar', { projetoId, task }),
  seguirFila: (projetoId, conversa) => ipcRenderer.invoke('fila.seguir', { projetoId, conversa }),
  lerKanban: (projetoId) => ipcRenderer.invoke('kanban.ler', { projetoId }),
  mudarKanban: (projetoId, operacao) => ipcRenderer.invoke('kanban.mudar', { projetoId, operacao }),
  novaConversa: (projetoId, pedido, anexos, gasto, opencode, orquestradorOpencode, computerUse) =>
    ipcRenderer.invoke('conversa.nova', { projetoId, pedido, anexos, gasto, opencode, orquestradorOpencode, computerUse }),
  trocarGasto: (projetoId, conversa, gasto) => ipcRenderer.invoke('conversa.gasto', { projetoId, conversa, gasto }),
  anexarImagem: (nome, tipo, bytes) => ipcRenderer.invoke('anexo.imagem', { nome, tipo, bytes }),
  caminhoDoArquivo: (arquivo) => webUtils.getPathForFile(arquivo),
  abrirNoOrca: (sessao) => ipcRenderer.invoke('orca.abrir', sessao),
  adicionarProjeto: () => ipcRenderer.invoke('projeto.adicionar'),
  removerProjeto: (projetoId, confirmado) => ipcRenderer.invoke('projeto.remover', { projetoId, confirmado }),
  renomearProjeto: (projetoId, nome) => ipcRenderer.invoke('projeto.renomear', { projetoId, nome }),
  liberarSkill: (projetoId, skill, liberada) => ipcRenderer.invoke('projeto.skill', { projetoId, skill, liberada }),
  escolherLogo: (projetoId) => ipcRenderer.invoke('projeto.escolherLogo', { projetoId }),
  logoAutomatico: (projetoId) => ipcRenderer.invoke('projeto.logoAutomatico', { projetoId }),
  prepararTrazer: (sessao) => ipcRenderer.invoke('sessao.prepararTrazer', sessao),
  trazer: (sessao, claudeSessionId) => ipcRenderer.invoke('sessao.trazer', { sessao, claudeSessionId }),
  instalarSkill: () => ipcRenderer.invoke('skill.instalar'),
  recarregarCota: () => ipcRenderer.invoke('cota.recarregar'),
  // Sem argumento: quem valida a transição é o processo principal (Decisão 109).
  procurarAtualizacao: () => ipcRenderer.invoke('atualizacao.procurar'),
  baixarAtualizacao: () => ipcRenderer.invoke('atualizacao.baixar'),
  reiniciarParaAtualizar: () => ipcRenderer.invoke('atualizacao.instalar'),
  trocarServicoDeTerminais: () => ipcRenderer.invoke('servico.trocar'),
  abrirLink: (url) => ipcRenderer.invoke('link.abrir', url),
  preferencias: () => ipcRenderer.invoke('preferencias.obter'),
  salvarPreferencias: (preferencias) => ipcRenderer.invoke('preferencias.salvar', preferencias),
  anexarTerminal: (sessao, cols, rows) => ipcRenderer.invoke('terminal.anexar', { sessao, cols, rows }),
  desanexarTerminal: (sessao) => ipcRenderer.invoke('terminal.desanexar', sessao),
  aoReceberDoTerminal: (sessao, ouvinte) =>
    ouvir<DadosDoTerminal>('terminal.dados', (d) => {
      if (d.sessao === sessao) ouvinte(d.dados)
    }),
  escreverNoTerminal: (sessao, texto) => ipcRenderer.invoke('terminal.escrever', { sessao, texto }),
  redimensionarTerminal: (sessao, cols, rows) => ipcRenderer.invoke('terminal.redimensionar', { sessao, cols, rows }),
  encerrarTerminal: (sessao) => ipcRenderer.invoke('terminal.encerrar', sessao),
  retomarSessao: (sessao) => ipcRenderer.invoke('sessao.retomar', sessao),
  retomarOrquestrador: (projetoId, task) => ipcRenderer.invoke('orquestrador.retomar', { projetoId, task }),
  aparencia: () => ipcRenderer.invoke('terminal.aparencia'),
  copiarTexto: (texto) => ipcRenderer.invoke('area.copiar', texto),
  colarDaArea: () => ipcRenderer.invoke('area.colar'),
  ferramentas: () => ipcRenderer.invoke('ferramentas.retrato'),
  detectarFerramentas: () => ipcRenderer.invoke('ferramentas.detectar'),
  aoMudarFerramentas: (ouvinte) => ouvir<RetratoDasFerramentas>('ferramentas', ouvinte),
  instalarFerramenta: (id) => ipcRenderer.invoke('ferramentas.instalar', id),
  loginNaFerramenta: (id) => ipcRenderer.invoke('ferramentas.login', id),
  anexarTerminalDaFerramenta: (terminal, cols, rows) => ipcRenderer.invoke('ferramentas.terminal.anexar', { terminal, cols, rows }),
  desanexarTerminalDaFerramenta: (terminal) => ipcRenderer.invoke('ferramentas.terminal.desanexar', terminal),
  aoReceberDoTerminalDaFerramenta: (terminal, ouvinte) =>
    ouvir<{ terminal: string; dados: string }>('ferramentas.dados', (d) => {
      if (d.terminal === terminal) ouvinte(d.dados)
    }),
  escreverNoTerminalDaFerramenta: (terminal, texto) => ipcRenderer.invoke('ferramentas.terminal.escrever', { terminal, texto }),
  redimensionarTerminalDaFerramenta: (terminal, cols, rows) => ipcRenderer.invoke('ferramentas.terminal.redimensionar', { terminal, cols, rows }),
  encerrarTerminalDaFerramenta: (terminal) => ipcRenderer.invoke('ferramentas.terminal.encerrar', terminal),
  // Modo escritório (DESIGN_HOUDINI_NO_ESCRITORIO, Padrão 2).
  definirPessoa: (nome, pastaBase, confirmado) => ipcRenderer.invoke('escritorio.pessoa', { nome, pastaBase, confirmado }),
  novoProjeto: (nome) => ipcRenderer.invoke('projeto.novo', { nome }),
  conferirAntesDePreparar: () => ipcRenderer.invoke('escritorio.conferir'),
  prepararEstePc: (mesmoComAviso) => ipcRenderer.invoke('escritorio.preparar', { mesmoComAviso }),
  confirmarStatus: (viu) => ipcRenderer.invoke('escritorio.status', { viu }),
  atualizarFerramenta: (id) => ipcRenderer.invoke('ferramentas.atualizar', id),
  // Tarefas programadas (U3).
  salvarTarefa: (id, dados) => ipcRenderer.invoke('tarefas.salvar', { id, dados }),
  pausarTarefa: (id, ativa) => ipcRenderer.invoke('tarefas.pausar', { id, ativa }),
  rodarTarefaAgora: (id) => ipcRenderer.invoke('tarefas.rodarAgora', { id }),
  reconfirmarTarefa: (id) => ipcRenderer.invoke('tarefas.reconfirmar', { id }),
  apagarTarefa: (id) => ipcRenderer.invoke('tarefas.apagar', { id }),
  verAvisoDasTarefas: () => ipcRenderer.invoke('tarefas.verAviso'),
  // Computer use (DESIGN_COMPUTER_USE_NO_APP, U1).
  mudarComputerUse: (sessao, ligado) => ipcRenderer.invoke('conversa.computerUse', { sessao, ligado }),
  pararComputer: (sessao) => ipcRenderer.invoke('computer.parar', sessao),
  retomarComputer: (sessao) => ipcRenderer.invoke('computer.retomar', sessao),
  pararTodoComputer: (ligado) => ipcRenderer.invoke('computer.pararTudo', { ligado }),
  atalhosDoComputer: (sessao, ligado) => ipcRenderer.invoke('computer.atalhos', { sessao, ligado }),
  acoesDoComputer: (sessao) => ipcRenderer.invoke('computer.acoes', sessao),
  aoAcaoDoComputer: (ouvinte) => ouvir<{ sessao: string; linha: LinhaDeAcao }>('computer.acao', (d) => ouvinte(d.sessao, d.linha)),
  salvarSemprePermitidos: (lista) => ipcRenderer.invoke('computer.semprePermitidos', lista),
  responderPendenteDoComputer: (id, permitir) => ipcRenderer.invoke('computer.pendente', { id, permitir }),
  appsAbertos: () => ipcRenderer.invoke('computer.appsAbertos'),
  responderCartaoDoComputer: (id, resposta) => ipcRenderer.invoke('computer.responder', { id, resposta }),
  relatarDesempenho,
  recarregarTela: (motivo) => ipcRenderer.send('tela.recarregar', typeof motivo === 'string' ? motivo.slice(0, 500) : '')
}

contextBridge.exposeInMainWorld('orq', ponte)
