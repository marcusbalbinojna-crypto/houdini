// As telas só enxergam estes métodos, em window.orq. Nada de fs, child_process ou ipcRenderer cru.
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Conversa, Estado, Navegacao, PonteOrq } from '@shared/protocolo'

function ouvir<T>(canal: string, ouvinte: (valor: T) => void): () => void {
  const repassar = (_: unknown, valor: T) => ouvinte(valor)
  ipcRenderer.on(canal, repassar)
  return () => {
    ipcRenderer.removeListener(canal, repassar)
  }
}

const ponte: PonteOrq = {
  estado: () => ipcRenderer.invoke('estado.obter'),
  aoMudar: (ouvinte) => ouvir<Estado>('estado', ouvinte),
  aoMudarConversa: (ouvinte) => ouvir<Conversa>('conversa', ouvinte),
  aoNavegar: (ouvinte) => ouvir<Navegacao>('navegar', ouvinte),
  abrirConversa: (sessao) => ipcRenderer.invoke('conversa.abrir', sessao),
  fecharConversa: () => ipcRenderer.invoke('conversa.fechar'),
  enviar: (sessao, texto, anexos) => ipcRenderer.invoke('sessao.enviar', { sessao, texto, anexos }),
  responderPedido: (sessao, tecla, assinatura) => ipcRenderer.invoke('pedido.responder', { sessao, tecla, assinatura }),
  lerPedido: (sessao) => ipcRenderer.invoke('pedido.ler', sessao),
  responderDecisao: (alvo, resposta) => ipcRenderer.invoke('decisao.responder', { alvo, resposta }),
  reavisarDecisao: (alvo) => ipcRenderer.invoke('decisao.reavisar', alvo),
  trocarEstrategia: (projetoId, task, nome) => ipcRenderer.invoke('estrategia.trocar', { projetoId, task, nome }),
  novaConversa: (projetoId, pedido) => ipcRenderer.invoke('conversa.nova', { projetoId, pedido }),
  anexarImagem: (nome, tipo, bytes) => ipcRenderer.invoke('anexo.imagem', { nome, tipo, bytes }),
  caminhoDoArquivo: (arquivo) => webUtils.getPathForFile(arquivo),
  abrirNoOrca: (sessao) => ipcRenderer.invoke('orca.abrir', sessao),
  instalarSkill: () => ipcRenderer.invoke('skill.instalar'),
  abrirLink: (url) => ipcRenderer.invoke('link.abrir', url),
  preferencias: () => ipcRenderer.invoke('preferencias.obter'),
  salvarPreferencias: (preferencias) => ipcRenderer.invoke('preferencias.salvar', preferencias)
}

contextBridge.exposeInMainWorld('orq', ponte)
