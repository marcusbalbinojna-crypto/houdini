#!/usr/bin/env node
// houdini-computer: servidor MCP por stdio (JSON-RPC 2.0, uma mensagem por linha) sobre o runtime.ps1 do Orca.
// Node puro, sem dependência. Protótipo: não entra no app Electron.
//
// Variáveis de ambiente:
//   HOUDINI_COMPUTER_MOUSE=1              libera o grupo de mouse e teclado reais nesta sessão
//   HOUDINI_COMPUTER_SYSTEM_SHORTCUTS=1   segunda liberação: atalhos de sistema (só vale junto com a primeira)
//   HOUDINI_COMPUTER_SESSION=<rótulo>     rótulo da sessão gravado em cada linha do log
//   HOUDINI_COMPUTER_LOG_DIR=<pasta>      pasta do log (padrão: ./log ao lado deste arquivo)
//   HOUDINI_COMPUTER_TIMEOUT_MS=<ms>      tempo máximo por chamada ao runtime (padrão 90000)
//   HOUDINI_COMPUTER_RUNTIME_CMD=<json>   troca o runtime (ex.: ["node","runtime-falso.mjs"]); usado nos testes
//   HOUDINI_COMPUTER_TELA_CMD=<json>      troca o tela.ps1 (captura e mouse por coordenada de tela); usado nos testes
//   HOUDINI_COMPUTER_PROTEGIDOS=<nomes>   processos que nunca recebem clique nem tecla (padrão "Houdini"), além dos
//                                         processos acima do servidor na árvore (o terminal que hospeda o agente)

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const VERSAO = '0.1.0';
const PROTOCOLO_PADRAO = '2025-06-18';

// ---------------------------------------------------------------------------------------------------------------
// Atalhos de sistema

const MODIFICADORES = {
  ctrl: 'ctrl', control: 'ctrl', cmdorctrl: 'ctrl', commandorcontrol: 'ctrl',
  alt: 'alt', option: 'alt', menu: 'alt', altgr: 'alt',
  shift: 'shift',
  win: 'win', windows: 'win', lwin: 'win', rwin: 'win', meta: 'win', super: 'win', cmd: 'win', command: 'win',
};
const APELIDOS_DE_TECLA = { del: 'delete', esc: 'escape', return: 'enter', spacebar: 'space' };
const TECLAS_DE_ENERGIA = new Set(['sleep', 'poweroff', 'powerdown', 'logoff', 'suspend', 'hibernate', 'standby']);

/** Devolve o motivo se a combinação for atalho de sistema; null se não for. */
export function atalhoDeSistema(spec) {
  const bruto = String(spec ?? '').trim();
  if (!bruto) return null;
  let partes = bruto === '+' ? ['+'] : bruto.split('+');
  // "ctrl++" termina em duas partes vazias: a tecla é o próprio "+".
  if (partes.length >= 3 && partes.at(-1).trim() === '' && partes.at(-2).trim() === '') {
    partes = [...partes.slice(0, -2), '+'];
  }
  const mods = new Set();
  let tecla = '';
  for (const parte of partes) {
    const p = parte.trim().toLowerCase().replace(/[\s_-]/g, '');
    if (MODIFICADORES[p]) mods.add(MODIFICADORES[p]);
    else tecla = APELIDOS_DE_TECLA[p] ?? p;
  }
  if (mods.has('win')) return 'usa a tecla Windows';
  if (TECLAS_DE_ENERGIA.has(tecla)) return 'desliga, suspende ou encerra a sessão';
  if (mods.has('alt') && tecla === 'f4') return 'fecha a janela ou o app';
  if (mods.has('alt') && (tecla === 'tab' || tecla === 'escape')) return 'troca a janela da frente';
  if (mods.has('alt') && tecla === 'space') return 'abre o menu de sistema da janela (mover, minimizar, fechar)';
  if (mods.has('ctrl') && mods.has('alt') && tecla === 'delete') return 'abre a tela de segurança do Windows';
  if (mods.has('ctrl') && mods.has('shift') && tecla === 'escape') return 'abre o Gerenciador de Tarefas';
  if (mods.has('ctrl') && tecla === 'escape') return 'abre o menu Iniciar';
  return null;
}

/**
 * Modificadores de clique ("ctrl+shift"): devolve o motivo se algum for a tecla Windows; null se não for.
 * O runtime separa os modificadores só por "+" e aperta cada um de verdade durante o clique.
 */
export function modificadorDeSistema(modificadores) {
  if (modificadores == null) return null;
  for (const parte of String(modificadores).split('+')) {
    const p = parte.trim().toLowerCase().replace(/[\s_-]/g, '');
    if (MODIFICADORES[p] === 'win') return `'${parte.trim()}' aperta a tecla Windows`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Ferramentas

const APP = { type: 'string', description: 'Nome do processo (ex.: "notepad", "excel"), parte do título da janela, ou "pid:N".' };
const JANELA = { type: 'integer', description: 'window_id devolvido por list_windows ou get_app_state. Sem ele, vale a janela do último get_app_state do app (ou a principal).' };
const ELEMENTO = { type: 'integer', minimum: 0, description: 'Índice do elemento na árvore do último get_app_state deste mesmo app.' };
const AVISO_REAL = 'GRUPO MOUSE E TECLADO REAIS: traz a janela para a frente e toma o mouse/teclado da pessoa por um instante. Só funciona se a sessão foi liberada (HOUDINI_COMPUTER_MOUSE=1); senão responde erro sem fazer nada.';
const AVISO_TELA = 'GRUPO MOUSE E TECLADO REAIS: mexe no ponteiro e no teclado da pessoa. Só funciona se a sessão foi liberada (HOUDINI_COMPUTER_MOUSE=1); senão responde erro sem fazer nada.';
// Ações por elemento devolvem só o resultado; a árvore nova vem só quando pedida.
const LEVE = {
  return_tree: { type: 'boolean', description: 'Também devolve a árvore nova depois da ação (lento em janela grande). Padrão: false; os índices continuam os do último get_app_state.' },
  screenshot: { type: 'boolean', description: 'Também devolve uma captura da janela depois da ação (rápida, sem árvore). Padrão: false.' },
};
// Coordenadas das ferramentas screen_*: pixels da imagem de uma captura.
const CAPTURA = { type: 'string', description: 'Id da captura (ex.: "c3") cujas coordenadas x,y valem. Padrão: a última captura.' };
const PX = (eixo) => ({ type: 'number', minimum: 0, description: `${eixo} em pixels da imagem da captura (0 = ${eixo === 'x' ? 'borda esquerda' : 'topo'}).` });
const DEPOIS = {
  screenshot: { type: 'boolean', description: 'Também devolve uma captura nova (do mesmo alvo da captura de referência) depois da ação. Padrão: false.' },
  wait_ms: { type: 'integer', minimum: 0, maximum: 5000, description: 'Espera antes da captura de depois, para a tela assentar. Padrão 400.' },
};

const FERRAMENTAS = [
  // --- Captura de tela (só lê) ----------------------------------------------------------------------------------
  {
    name: 'screen_capture', grupo: 'segundo_plano', via: 'tela',
    description: 'Captura rápida (sem árvore de acessibilidade) de um monitor inteiro, de uma janela ou de uma região de uma captura anterior (zoom). Devolve a imagem e um capture_id; as ferramentas screen_* usam x,y em pixels desta imagem. Só lê.',
    inputSchema: {
      type: 'object',
      properties: {
        monitor: { type: 'integer', minimum: 0, description: 'Índice do monitor (0 = principal). Padrão 0. Ignorado com app, window_id ou region.' },
        app: { type: 'string', description: 'Captura a janela visível deste app (nome do processo, parte do título ou "pid:N").' },
        window_id: { type: 'integer', description: 'Captura esta janela (window_id de list_windows ou de uma ação).' },
        region: {
          type: 'object', description: 'Zoom: retângulo em pixels da imagem de capture_id (ou da última captura), copiado da tela na resolução real.',
          properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number', exclusiveMinimum: 0 }, height: { type: 'number', exclusiveMinimum: 0 } },
          required: ['x', 'y', 'width', 'height'], additionalProperties: false,
        },
        capture_id: CAPTURA,
        max_edge: { type: 'integer', minimum: 400, maximum: 2000, description: 'Lado maior da imagem. Padrão 1400 (e no máximo ~1,15 megapixel).' },
      },
      additionalProperties: false,
    },
  },
  // --- Segundo plano --------------------------------------------------------------------------------------------
  {
    name: 'list_apps', grupo: 'segundo_plano',
    description: 'Lista os apps com janela aberta (nome e pid). Só lê.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_windows', grupo: 'segundo_plano',
    description: 'Mostra a janela principal de um app (window_id, título, posição e tamanho). Só lê.',
    inputSchema: { type: 'object', properties: { app: APP }, required: ['app'], additionalProperties: false },
  },
  {
    name: 'get_app_state', grupo: 'segundo_plano',
    description: 'Lê a árvore de UI Automation da janela, com índices numéricos para as outras ferramentas. Só lê, sem trazer a janela para a frente. Os índices valem até a próxima leitura ou ação neste app.',
    inputSchema: {
      type: 'object',
      properties: {
        app: APP, window_id: JANELA,
        screenshot: { type: 'boolean', description: 'Também devolve uma captura da janela (JPEG, lado maior até 1280 px). Padrão: false. A captura não é gravada em disco.' },
      },
      required: ['app'], additionalProperties: false,
    },
  },
  {
    name: 'launch_app', grupo: 'segundo_plano',
    description: 'Abre um app pelo nome ou caminho do executável, sem tirar o foco da pessoa. Se ele já estiver aberto, não abre outro e devolve o que já existe.',
    inputSchema: { type: 'object', properties: { app: APP }, required: ['app'], additionalProperties: false },
  },
  {
    name: 'click', grupo: 'segundo_plano',
    description: 'Clica num elemento pela UI Automation (Invoke, Select ou Toggle), em segundo plano, sem mexer no mouse. Para clique por coordenada, direito ou duplo, use real_click.',
    inputSchema: { type: 'object', properties: { app: APP, window_id: JANELA, element_index: ELEMENTO }, required: ['app', 'element_index'], additionalProperties: false },
  },
  {
    name: 'perform_secondary_action', grupo: 'segundo_plano',
    description: 'Executa uma ação secundária listada na linha do elemento (ex.: expand, collapse, scrollIntoView), em segundo plano.',
    inputSchema: { type: 'object', properties: { app: APP, window_id: JANELA, element_index: ELEMENTO, action: { type: 'string' } }, required: ['app', 'element_index', 'action'], additionalProperties: false },
  },
  {
    name: 'set_value', grupo: 'segundo_plano',
    description: 'Troca o valor inteiro de um campo (ValuePattern ou controle Win32), em segundo plano.',
    inputSchema: { type: 'object', properties: { app: APP, window_id: JANELA, element_index: ELEMENTO, value: { type: 'string' } }, required: ['app', 'element_index', 'value'], additionalProperties: false },
  },
  {
    name: 'type_text', grupo: 'segundo_plano',
    description: 'Insere texto num elemento pela UI Automation, em segundo plano. Para digitar no que está em foco, use real_type_text.',
    inputSchema: { type: 'object', properties: { app: APP, window_id: JANELA, element_index: ELEMENTO, text: { type: 'string' } }, required: ['app', 'element_index', 'text'], additionalProperties: false },
  },
  {
    name: 'scroll', grupo: 'segundo_plano',
    description: 'Rola um elemento (ou o que estiver no ponto x,y da janela) pelo ScrollPattern, em segundo plano. Se só a roda de verdade rolar, responde erro sem fazer nada.',
    inputSchema: {
      type: 'object',
      properties: {
        app: APP, window_id: JANELA, element_index: ELEMENTO,
        x: { type: 'number', description: 'Coordenada x relativa à janela (se não houver element_index).' },
        y: { type: 'number', description: 'Coordenada y relativa à janela (se não houver element_index).' },
        direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
        pages: { type: 'number', exclusiveMinimum: 0, description: 'Quantas páginas. Padrão 1.' },
      },
      required: ['app', 'direction'], additionalProperties: false,
    },
  },
  // --- Mouse e teclado reais ------------------------------------------------------------------------------------
  {
    name: 'real_click', grupo: 'real',
    description: `Clique com o mouse de verdade: por coordenada (x,y relativos à janela) ou no centro de um elemento; esquerdo, direito ou do meio; simples ou duplo; com modificadores. ${AVISO_REAL}`,
    inputSchema: {
      type: 'object',
      properties: {
        app: APP, window_id: JANELA, element_index: ELEMENTO,
        x: { type: 'number' }, y: { type: 'number' },
        button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Padrão left.' },
        click_count: { type: 'integer', minimum: 1, maximum: 3, description: 'Padrão 1; 2 = duplo clique.' },
        modifiers: { type: 'string', description: 'Ex.: "ctrl", "shift", "ctrl+shift". A tecla Windows (win, meta, super, cmd) é recusada.' },
      },
      required: ['app'], additionalProperties: false,
    },
  },
  {
    name: 'real_drag', grupo: 'real',
    description: `Arrasta com o mouse de verdade, de um ponto (ou elemento) a outro da mesma janela. ${AVISO_REAL}`,
    inputSchema: {
      type: 'object',
      properties: {
        app: APP, window_id: JANELA,
        from_element_index: ELEMENTO, to_element_index: ELEMENTO,
        from_x: { type: 'number' }, from_y: { type: 'number' }, to_x: { type: 'number' }, to_y: { type: 'number' },
      },
      required: ['app'], additionalProperties: false,
    },
  },
  {
    name: 'real_press_key', grupo: 'real',
    description: `Aperta uma tecla na janela (ex.: "enter", "tab", "escape", "f2", "a"). Atalhos de sistema são recusados. ${AVISO_REAL}`,
    inputSchema: { type: 'object', properties: { app: APP, window_id: JANELA, key: { type: 'string' } }, required: ['app', 'key'], additionalProperties: false },
  },
  {
    name: 'real_hotkey', grupo: 'real',
    description: `Atalho de teclado na janela (ex.: "ctrl+a", "ctrl+shift+n"). Win+..., Alt+F4, Alt+Tab, Alt+Espaço, Ctrl+Alt+Del, Ctrl+Shift+Esc e afins são recusados. ${AVISO_REAL}`,
    inputSchema: { type: 'object', properties: { app: APP, window_id: JANELA, keys: { type: 'string' } }, required: ['app', 'keys'], additionalProperties: false },
  },
  {
    name: 'real_paste_text', grupo: 'real',
    description: `Cola texto com a área de transferência e Ctrl+V (o conteúdo anterior da área de transferência é restaurado). ${AVISO_REAL}`,
    inputSchema: { type: 'object', properties: { app: APP, window_id: JANELA, text: { type: 'string' } }, required: ['app', 'text'], additionalProperties: false },
  },
  {
    name: 'real_type_text', grupo: 'real',
    description: `Digita texto no que estiver em foco na janela (SendInput). ${AVISO_REAL}`,
    inputSchema: { type: 'object', properties: { app: APP, window_id: JANELA, text: { type: 'string' } }, required: ['app', 'text'], additionalProperties: false },
  },
  // --- Mouse e teclado reais por coordenada de tela (modo captura) ---------------------------------------------
  {
    name: 'screen_click', grupo: 'real', via: 'tela',
    description: `Clique de verdade no ponto x,y de uma captura (como uma pessoa: o clique traz a janela para a frente, sem pedir foco antes). Esquerdo, direito ou do meio; simples, duplo ou triplo; com modificadores. ${AVISO_TELA}`,
    inputSchema: {
      type: 'object',
      properties: {
        x: PX('x'), y: PX('y'), capture_id: CAPTURA,
        button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Padrão left.' },
        click_count: { type: 'integer', minimum: 1, maximum: 3, description: 'Padrão 1; 2 = duplo clique.' },
        modifiers: { type: 'string', description: 'Ex.: "ctrl", "shift", "ctrl+shift". A tecla Windows (win, meta, super, cmd) é recusada.' },
        ...DEPOIS,
      },
      required: ['x', 'y'], additionalProperties: false,
    },
  },
  {
    name: 'screen_move', grupo: 'real', via: 'tela',
    description: `Leva o ponteiro ao ponto x,y de uma captura, sem clicar (para abrir menus de passar o mouse ou dicas). ${AVISO_TELA}`,
    inputSchema: { type: 'object', properties: { x: PX('x'), y: PX('y'), capture_id: CAPTURA, ...DEPOIS }, required: ['x', 'y'], additionalProperties: false },
  },
  {
    name: 'screen_drag', grupo: 'real', via: 'tela',
    description: `Arrasta com o botão esquerdo de x,y até to_x,to_y (todos em pixels da mesma captura). ${AVISO_TELA}`,
    inputSchema: {
      type: 'object',
      properties: { x: PX('x'), y: PX('y'), to_x: PX('x'), to_y: PX('y'), capture_id: CAPTURA, ...DEPOIS },
      required: ['x', 'y', 'to_x', 'to_y'], additionalProperties: false,
    },
  },
  {
    name: 'screen_scroll', grupo: 'real', via: 'tela',
    description: `Rola com a roda do mouse no ponto x,y de uma captura (rola o que estiver embaixo do ponteiro, sem precisar de foco). ${AVISO_TELA}`,
    inputSchema: {
      type: 'object',
      properties: {
        x: PX('x'), y: PX('y'), capture_id: CAPTURA,
        direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
        amount: { type: 'integer', minimum: 1, maximum: 50, description: 'Quantos dentes da roda. Padrão 3.' },
        ...DEPOIS,
      },
      required: ['x', 'y', 'direction'], additionalProperties: false,
    },
  },
  {
    name: 'screen_type', grupo: 'real', via: 'tela',
    description: `Escreve texto na janela que recebeu o último screen_click (ou em window_id). Por padrão cola pela área de transferência (guarda o conteúdo da pessoa, cola com Ctrl+V e devolve o conteúdo); method "keys" digita tecla a tecla. Se outra janela tiver passado para a frente, tenta trazer a janela alvo; se não der, não manda nada. ${AVISO_TELA}`,
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string' },
        method: { type: 'string', enum: ['paste', 'keys'], description: 'paste (padrão): cola pela área de transferência, certo com acentos e pontuação. keys: digita caractere a caractere (KEYEVENTF_UNICODE); no Bloco de Notas do Windows 11 trocou caracteres.' },
        window_id: { type: 'integer', description: 'Janela alvo. Padrão: a janela do último screen_click.' },
        ...DEPOIS,
      },
      required: ['text'], additionalProperties: false,
    },
  },
  {
    name: 'screen_key', grupo: 'real', via: 'tela',
    description: `Aperta uma tecla ou atalho ("enter", "tab", "escape", "ctrl+a", "shift+tab") na janela do último screen_click (ou em window_id). Win+..., Alt+F4, Alt+Tab, Alt+Espaço, Ctrl+Alt+Del, Ctrl+Shift+Esc e afins são recusados. ${AVISO_TELA}`,
    inputSchema: {
      type: 'object',
      properties: {
        keys: { type: 'string' },
        repeat: { type: 'integer', minimum: 1, maximum: 50, description: 'Quantas vezes. Padrão 1.' },
        window_id: { type: 'integer', description: 'Janela alvo. Padrão: a janela do último screen_click.' },
        ...DEPOIS,
      },
      required: ['keys'], additionalProperties: false,
    },
  },
];

// Ações por elemento (runtime.ps1) ganham return_tree e screenshot.
for (const f of FERRAMENTAS) {
  if (!f.via && !['list_apps', 'list_windows', 'get_app_state', 'launch_app'].includes(f.name)) Object.assign(f.inputSchema.properties, LEVE);
}

const POR_NOME = new Map(FERRAMENTAS.map((f) => [f.name, f]));

// ---------------------------------------------------------------------------------------------------------------
// Runtime (runtime.ps1 -Serve, ou o falso dos testes)

export class ErroDoRuntime extends Error {}

class Runtime {
  constructor({ comando, timeoutMs, env }) {
    this.comando = comando;
    this.timeoutMs = timeoutMs;
    this.env = env;
    this.filho = null;
    this.pronto = null; // Promise que resolve com o {"ready":true}
    this.pendente = null;
    this.proximoId = 1;
    this.fila = Promise.resolve();
    this.stderr = '';
  }

  abrir() {
    if (this.pronto) return this.pronto;
    const [programa, ...args] = this.comando;
    const filho = spawn(programa, args, { cwd: AQUI, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: this.env });
    this.filho = filho;
    this.stderr = '';
    this.pronto = new Promise((resolve, reject) => {
      let resolvido = false;
      const linhas = createInterface({ input: filho.stdout, crlfDelay: Infinity });
      linhas.on('line', (linha) => {
        let msg;
        try { msg = JSON.parse(linha); } catch { return; } // ruído antes do ready
        if (!resolvido) {
          if (msg && msg.ready === true && msg.requestId === undefined) { resolvido = true; resolve(); }
          return;
        }
        if (this.filho === filho) this.#entregar(msg);
      });
      filho.stderr.on('data', (d) => { this.stderr = (this.stderr + d.toString()).slice(-4000); });
      filho.on('error', (e) => {
        const erro = new ErroDoRuntime(`não consegui abrir o runtime: ${e.message}`);
        if (!resolvido) { resolvido = true; reject(erro); }
        if (this.filho === filho) this.#morreu(erro);
      });
      filho.on('exit', (code, signal) => {
        const detalhe = this.stderr.trim() ? `; stderr: ${this.stderr.trim().slice(-800)}` : '';
        const erro = new ErroDoRuntime(`o runtime encerrou (código ${code ?? signal})${detalhe}`);
        if (!resolvido) { resolvido = true; reject(erro); }
        if (this.filho === filho) this.#morreu(erro);
      });
      filho.stdin.on('error', () => {}); // EPIPE quando o runtime morre; o exit trata
    });
    // Se o ready nunca chegar, o tempo limite da chamada derruba tudo.
    this.pronto.catch(() => {});
    return this.pronto;
  }

  #entregar(msg) {
    const p = this.pendente;
    if (!p || msg?.requestId !== p.id) {
      // Resposta sem dono: o canal perdeu o passo. Derruba para não casar resposta errada.
      this.#derrubar(new ErroDoRuntime(`resposta do runtime não casou com o pedido (requestId ${msg?.requestId ?? 'ausente'}, esperado ${p?.id ?? 'nenhum'})`));
      return;
    }
    clearTimeout(p.timer);
    this.pendente = null;
    p.resolve(msg);
  }

  #morreu(erro) {
    this.filho = null;
    this.pronto = null;
    const p = this.pendente;
    if (p) { clearTimeout(p.timer); this.pendente = null; p.reject(erro); }
  }

  #derrubar(erro) {
    const filho = this.filho;
    const p = this.pendente;
    this.filho = null;
    this.pronto = null;
    this.pendente = null;
    if (p) { clearTimeout(p.timer); p.reject(erro); }
    if (filho) { try { filho.kill(); } catch { /* já morreu */ } }
  }

  /** Manda um pedido e espera a resposta com o mesmo requestId. Um pedido por vez, em fila. */
  chamar(pedido) {
    const vez = this.fila.then(() => this.#chamarAgora(pedido));
    this.fila = vez.catch(() => {});
    return vez;
  }

  async #chamarAgora(pedido) {
    const inicio = Date.now();
    const limite = new Promise((_, reject) => {
      const t = setTimeout(() => reject(new ErroDoRuntime(`o runtime não ficou pronto em ${this.timeoutMs} ms`)), this.timeoutMs);
      t.unref?.();
    });
    await Promise.race([this.abrir(), limite]).catch((e) => { this.#derrubar(e); throw e; });
    const restante = Math.max(1000, this.timeoutMs - (Date.now() - inicio));
    const id = this.proximoId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#derrubar(new ErroDoRuntime(`o runtime não respondeu em ${this.timeoutMs} ms; a ação pode ter sido entregue, confira antes de repetir`));
      }, restante);
      this.pendente = { id, resolve, reject, timer };
      this.filho.stdin.write(`${JSON.stringify({ ...pedido, requestId: id })}\n`);
    });
  }

  fechar() {
    if (this.filho) { try { this.filho.stdin.end(); this.filho.kill(); } catch { /* nada */ } }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Servidor

class ErroDaFerramenta extends Error {}

function comandoPadrao() {
  if (process.env.HOUDINI_COMPUTER_RUNTIME_CMD) {
    const cmd = JSON.parse(process.env.HOUDINI_COMPUTER_RUNTIME_CMD);
    if (!Array.isArray(cmd) || cmd.length === 0) throw new Error('HOUDINI_COMPUTER_RUNTIME_CMD precisa ser um array JSON');
    return cmd;
  }
  return ['powershell.exe', '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', join(AQUI, 'runtime.ps1'), '-Serve'];
}

function comandoTela() {
  if (process.env.HOUDINI_COMPUTER_TELA_CMD) {
    const cmd = JSON.parse(process.env.HOUDINI_COMPUTER_TELA_CMD);
    if (!Array.isArray(cmd) || cmd.length === 0) throw new Error('HOUDINI_COMPUTER_TELA_CMD precisa ser um array JSON');
    return cmd;
  }
  return ['powershell.exe', '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', join(AQUI, 'tela.ps1'), '-Serve'];
}

function inteiro(v) { return Number.isInteger(v) ? v : undefined; }
function numero(v) { return typeof v === 'number' && Number.isFinite(v) ? v : undefined; }
function cortar(s, n = 200) { const t = String(s); return t.length > n ? `${t.slice(0, n)}… (${t.length} chars)` : t; }

export class Servidor {
  constructor(env = process.env) {
    this.mouseLiberado = env.HOUDINI_COMPUTER_MOUSE === '1';
    this.atalhosLiberados = this.mouseLiberado && env.HOUDINI_COMPUTER_SYSTEM_SHORTCUTS === '1';
    this.sessao = env.HOUDINI_COMPUTER_SESSION || `pid-${process.pid}`;
    this.pastaLog = env.HOUDINI_COMPUTER_LOG_DIR || join(AQUI, 'log');
    const timeoutMs = Number(env.HOUDINI_COMPUTER_TIMEOUT_MS) || 90000;
    this.runtime = new Runtime({ comando: comandoPadrao(), timeoutMs });
    // Why: processo separado do runtime, para a captura e o clique não esperarem na fila atrás de uma árvore de 30 s.
    this.tela = new Runtime({
      comando: comandoTela(), timeoutMs,
      env: { ...env, HOUDINI_COMPUTER_PROTEGIDOS: env.HOUDINI_COMPUTER_PROTEGIDOS ?? 'Houdini' },
    });
    this.snapshots = new Map(); // app (minúsculo) -> último snapshot
    this.capturas = new Map(); // capture_id -> geometria da captura
    this.ultimaCaptura = null;
    this.proximaCaptura = 1;
    this.alvoDoTeclado = null; // hwnd da janela que recebeu o último screen_click
  }

  registrar(linha) {
    try {
      mkdirSync(this.pastaLog, { recursive: true });
      const dia = new Date().toISOString().slice(0, 10);
      appendFileSync(join(this.pastaLog, `houdini-computer-${dia}.jsonl`), `${JSON.stringify({ ts: new Date().toISOString(), sessao: this.sessao, ...linha })}\n`);
    } catch { /* log não pode derrubar a ação */ }
  }

  // ---- JSON-RPC -------------------------------------------------------------------------------------------------

  async tratar(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return msg && msg.id !== undefined ? erroRpc(msg.id ?? null, -32600, 'pedido inválido') : null;
    }
    const temId = msg.id !== undefined && msg.id !== null;
    switch (msg.method) {
      case 'initialize': {
        const pedida = msg.params?.protocolVersion;
        return okRpc(msg.id, {
          protocolVersion: typeof pedida === 'string' ? pedida : PROTOCOLO_PADRAO,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'houdini-computer', version: VERSAO },
          instructions: this.instrucoes(),
        });
      }
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;
      case 'ping':
        return temId ? okRpc(msg.id, {}) : null;
      case 'tools/list':
        return okRpc(msg.id, {
          tools: FERRAMENTAS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
        });
      case 'tools/call': {
        const resultado = await this.chamarFerramenta(msg.params?.name, msg.params?.arguments ?? {});
        return okRpc(msg.id, resultado);
      }
      default:
        return temId ? erroRpc(msg.id, -32601, `método desconhecido: ${msg.method}`) : null;
    }
  }

  instrucoes() {
    const real = this.mouseLiberado
      ? 'O grupo de mouse e teclado reais (real_* e screen_* menos screen_capture) está LIBERADO nesta sessão: avise a pessoa antes de usar.'
      : 'O grupo de mouse e teclado reais (real_* e screen_* menos screen_capture) NÃO está liberado nesta sessão e responde erro.';
    return [
      'Computer use do Houdini no Windows, em dois modos.',
      'Modo captura (rápido, como uma pessoa): screen_capture -> olhe a imagem -> screen_click/screen_type/screen_key com x,y em pixels da imagem -> screen_capture de novo (ou screenshot: true na ação).',
      'Modo árvore (segundo plano, sem tomar o mouse): list_apps -> get_app_state -> click/set_value/type_text por element_index. As ações devolvem só o resultado; a árvore vem com return_tree: true ou get_app_state.',
      'Prefira o segundo plano quando ele alcança; use o modo captura em janelas grandes (Chromium, Steam, Excel) ou quando o segundo plano falhar.',
      real,
      'Nunca envie, compre, apague nem salve sem pedido explícito. Gerenciadores de senha e apps como administrador são recusados.',
    ].join(' ');
  }

  // ---- Ferramentas --------------------------------------------------------------------------------------------

  async chamarFerramenta(nome, args) {
    const inicio = Date.now();
    const ferramenta = POR_NOME.get(nome);
    const resumo = resumoDosArgs(args);
    if (!ferramenta) {
      return textoErro(`ferramenta desconhecida: ${nome}`);
    }
    try {
      const recusa = this.recusa(ferramenta, args);
      if (recusa) {
        this.registrar({ ferramenta: nome, grupo: ferramenta.grupo, args: resumo, resultado: 'recusado', motivo: recusa, ms: Date.now() - inicio });
        return textoErro(recusa);
      }
      if (ferramenta.via === 'tela') {
        const { saida, registro } = await this.chamarTela(nome, args);
        this.registrar({ ferramenta: nome, grupo: ferramenta.grupo, args: resumo, ...registro, ms: Date.now() - inicio });
        return saida;
      }
      const pedido = this.montarPedido(nome, args);
      const resposta = await this.runtime.chamar(pedido);
      const ms = Date.now() - inicio;
      if (!resposta.ok) {
        this.registrar({ ferramenta: nome, grupo: ferramenta.grupo, args: resumo, resultado: 'erro', erro: cortar(resposta.error, 500), ms });
        return textoErro(String(resposta.error ?? 'erro sem mensagem do runtime'));
      }
      const saida = this.formatar(nome, args, resposta);
      if (args.screenshot === true && resposta.action) await this.anexarCapturaDaJanela(saida, resposta, args);
      this.registrar({ ferramenta: nome, grupo: ferramenta.grupo, args: resumo, resultado: 'ok', delivery: resposta.action?.delivery ?? resposta.delivery ?? null, ms });
      return saida;
    } catch (e) {
      const ms = Date.now() - inicio;
      this.registrar({ ferramenta: nome, grupo: ferramenta.grupo, args: resumo, resultado: 'erro', erro: cortar(e.message, 500), ms });
      return textoErro(e instanceof ErroDaFerramenta || e instanceof ErroDoRuntime ? e.message : `erro interno: ${e.message}`);
    }
  }

  /** Recusas do próprio servidor: nada vai ao runtime. */
  recusa(ferramenta, args) {
    if (typeof args !== 'object' || args === null || Array.isArray(args)) return 'arguments precisa ser um objeto';
    if (ferramenta.grupo === 'real' && !this.mouseLiberado) {
      return `${ferramenta.name} usa o mouse e o teclado reais, e esta sessão não foi liberada para isso (falta HOUDINI_COMPUTER_MOUSE=1 ao iniciar o servidor). Nada foi enviado. Use as ferramentas de segundo plano ou peça à pessoa para liberar.`;
    }
    const spec = ['real_hotkey', 'screen_key'].includes(ferramenta.name) ? args.keys : ferramenta.name === 'real_press_key' ? args.key : null;
    if (spec != null) {
      const motivo = atalhoDeSistema(spec);
      if (motivo && !this.atalhosLiberados) {
        return `'${spec}' é atalho de sistema (${motivo}) e fica recusado mesmo com o mouse liberado, a menos que a sessão tenha também HOUDINI_COMPUTER_SYSTEM_SHORTCUTS=1. Nada foi enviado.`;
      }
    }
    if (['real_click', 'screen_click'].includes(ferramenta.name) && !this.atalhosLiberados) {
      // Why: o runtime segura cada modificador de verdade durante o clique, então "win" apertaria a tecla Windows.
      const motivo = modificadorDeSistema(args.modifiers);
      if (motivo) {
        return `modifiers '${args.modifiers}' é atalho de sistema (${motivo}) e fica recusado mesmo com o mouse liberado, a menos que a sessão tenha também HOUDINI_COMPUTER_SYSTEM_SHORTCUTS=1. Nada foi enviado.`;
      }
    }
    for (const campo of ['app']) {
      if (ferramenta.inputSchema.required?.includes(campo) && (typeof args[campo] !== 'string' || !args[campo].trim())) {
        return `falta o argumento "${campo}"`;
      }
    }
    return null;
  }

  chave(app) { return String(app).trim().toLowerCase(); }

  elemento(app, indice, campo = 'element_index') {
    if (indice === undefined || indice === null) return undefined;
    if (!Number.isInteger(indice)) throw new ErroDaFerramenta(`${campo} precisa ser inteiro`);
    const snap = this.snapshots.get(this.chave(app));
    if (!snap) throw new ErroDaFerramenta(`não há árvore de "${app}" nesta sessão; chame get_app_state com o mesmo app antes de usar ${campo}`);
    const registro = (snap.elements ?? []).find((e) => e.index === indice);
    if (!registro) throw new ErroDaFerramenta(`o elemento ${indice} não está na última árvore de "${app}"; chame get_app_state de novo`);
    return registro;
  }

  janela(args) {
    return inteiro(args.window_id) ?? this.snapshots.get(this.chave(args.app))?.windowId;
  }

  montarPedido(nome, args) {
    // noObserve: o runtime não relê a árvore depois da ação (mudança nossa no runtime.ps1, ver README).
    const comum = () => ({ app: args.app, windowId: this.janela(args), noScreenshot: true, ...(args.return_tree === true ? {} : { noObserve: true }) });
    switch (nome) {
      case 'list_apps': return { tool: 'list_apps', noScreenshot: true };
      case 'list_windows': return { tool: 'list_windows', app: args.app, noScreenshot: true };
      case 'launch_app': return { tool: 'launch_app', app: args.app, activate: false, noScreenshot: true };
      case 'get_app_state': {
        const p = { tool: 'get_app_state', app: args.app, windowId: inteiro(args.window_id) };
        if (args.screenshot === true) { p.screenshotFormat = 'jpeg'; p.screenshotMaxEdge = 1280; } else p.noScreenshot = true;
        return p;
      }
      case 'click': {
        if (!Number.isInteger(args.element_index)) throw new ErroDaFerramenta('click em segundo plano precisa de element_index; para coordenada use real_click');
        return { tool: 'click', ...comum(), element: this.elemento(args.app, args.element_index) };
      }
      case 'perform_secondary_action':
        return { tool: 'perform_secondary_action', ...comum(), element: this.elemento(args.app, args.element_index), action: String(args.action ?? '') };
      case 'set_value':
        return { tool: 'set_value', ...comum(), element: this.elemento(args.app, args.element_index), value: String(args.value ?? '') };
      case 'type_text': {
        if (!Number.isInteger(args.element_index)) throw new ErroDaFerramenta('type_text em segundo plano precisa de element_index; para digitar no foco use real_type_text');
        return { tool: 'type_text', ...comum(), element: this.elemento(args.app, args.element_index), text: String(args.text ?? '') };
      }
      case 'scroll': {
        const element = this.elemento(args.app, args.element_index);
        if (!element && (numero(args.x) === undefined || numero(args.y) === undefined)) throw new ErroDaFerramenta('scroll precisa de element_index ou de x e y');
        return { tool: 'scroll', ...comum(), element, x: element ? undefined : numero(args.x), y: element ? undefined : numero(args.y), direction: args.direction, pages: numero(args.pages) ?? 1 };
      }
      case 'real_click': {
        const element = this.elemento(args.app, args.element_index);
        if (!element && (numero(args.x) === undefined || numero(args.y) === undefined)) throw new ErroDaFerramenta('real_click precisa de element_index ou de x e y');
        // Why: com element, botão esquerdo, clique simples e sem modificador, o runtime ainda tenta a UI Automation
        // primeiro; nesse caso action.delivery volta "background" e o mouse não se mexe.
        return {
          tool: 'click', ...comum(), element, x: element ? undefined : numero(args.x), y: element ? undefined : numero(args.y),
          mouse_button: args.button ?? 'left', click_count: inteiro(args.click_count) ?? 1,
          modifiers: typeof args.modifiers === 'string' && args.modifiers.trim() ? args.modifiers : undefined,
          restoreWindow: true,
        };
      }
      case 'real_drag': {
        const fromElement = this.elemento(args.app, args.from_element_index, 'from_element_index');
        const toElement = this.elemento(args.app, args.to_element_index, 'to_element_index');
        return {
          tool: 'drag', ...comum(), fromElement, toElement,
          from_x: numero(args.from_x), from_y: numero(args.from_y), to_x: numero(args.to_x), to_y: numero(args.to_y),
          restoreWindow: true,
        };
      }
      case 'real_press_key': return { tool: 'press_key', ...comum(), key: String(args.key), restoreWindow: true };
      case 'real_hotkey': return { tool: 'hotkey', ...comum(), key: String(args.keys), restoreWindow: true };
      case 'real_paste_text': return { tool: 'paste_text', ...comum(), text: String(args.text ?? ''), restoreWindow: true };
      case 'real_type_text': return { tool: 'type_text', ...comum(), text: String(args.text ?? ''), restoreWindow: true };
      default: throw new ErroDaFerramenta(`ferramenta sem pedido: ${nome}`);
    }
  }

  lembrar(app, snapshot) {
    if (snapshot && typeof snapshot === 'object') this.snapshots.set(this.chave(app), snapshot);
  }

  formatar(nome, args, resposta) {
    switch (nome) {
      case 'list_apps': {
        const apps = resposta.apps ?? [];
        return texto(apps.length ? apps.map((a) => `${a.name} (processo ${a.bundleId}, pid:${a.pid})`).join('\n') : 'nenhum app com janela');
      }
      case 'list_windows': {
        const linhas = (resposta.windows ?? []).map((w) => `window_id ${w.id} · "${w.title}" · ${w.x},${w.y} ${w.width}x${w.height}`);
        return texto(`${resposta.app?.name ?? args.app} (pid:${resposta.app?.pid ?? '?'})\n${linhas.join('\n')}`);
      }
      case 'launch_app':
        return texto(`${resposta.app?.name} (pid:${resposta.app?.pid}) · ${resposta.launched ? 'aberto agora' : 'já estava aberto'} · delivery ${resposta.delivery}`);
      case 'get_app_state': {
        this.lembrar(args.app, resposta.snapshot);
        return arvore(resposta.snapshot, null);
      }
      default: {
        if (!resposta.snapshot) {
          const a = resposta.action ?? {};
          return {
            content: [{ type: 'text', text: `${linhaDaAcao(a)}\nÁrvore não relida (peça return_tree: true ou chame get_app_state); os índices continuam os do último get_app_state.` }],
            structuredContent: { action: a }, isError: false,
          };
        }
        this.lembrar(args.app, resposta.snapshot);
        return arvore(resposta.snapshot, resposta.action);
      }
    }
  }

  // ---- Modo captura (tela.ps1) --------------------------------------------------------------------------------

  async pedirTela(pedido) {
    const r = await this.tela.chamar(pedido);
    if (!r.ok) throw new ErroDaFerramenta(String(r.error ?? 'erro sem mensagem do tela.ps1'));
    return r;
  }

  /** Guarda a geometria da captura e devolve o id novo. */
  guardarCaptura(r, refazer) {
    const id = `c${this.proximaCaptura++}`;
    this.capturas.set(id, {
      id, refazer,
      hwnd: r.janela?.hwnd ?? null,
      origemX: r.origemX, origemY: r.origemY, larguraTela: r.larguraTela, alturaTela: r.alturaTela,
      largura: r.largura, altura: r.altura, escalaX: r.escalaX, escalaY: r.escalaY,
    });
    // Why: guarda só as últimas 30; coordenadas de capturas velhas já não batem com a tela.
    if (this.capturas.size > 30) this.capturas.delete(this.capturas.keys().next().value);
    this.ultimaCaptura = id;
    return id;
  }

  captura(id) {
    const chave = id ?? this.ultimaCaptura;
    if (!chave) throw new ErroDaFerramenta('nenhuma captura nesta sessão; chame screen_capture antes, para clicar no que está na imagem. Nada foi enviado.');
    const c = this.capturas.get(chave);
    if (!c) throw new ErroDaFerramenta(`a captura "${chave}" não existe (ou é antiga demais); chame screen_capture de novo. Nada foi enviado.`);
    return c;
  }

  /** Converte x,y da imagem para o pedido do tela.ps1: tela absoluta, ou relativo à janela capturada. */
  ponto(c, x, y, sufixo = '') {
    const nx = numero(x); const ny = numero(y);
    if (nx === undefined || ny === undefined) throw new ErroDaFerramenta('x e y precisam ser números. Nada foi enviado.');
    if (nx < 0 || ny < 0 || nx >= c.largura || ny >= c.altura) {
      throw new ErroDaFerramenta(`o ponto (${nx},${ny}) fica fora da captura ${c.id} (${c.largura}x${c.altura}). Nada foi enviado.`);
    }
    const dx = nx / c.escalaX; const dy = ny / c.escalaY;
    if (c.hwnd != null) return { janela: c.hwnd, [`rx${sufixo}`]: dx, [`ry${sufixo}`]: dy };
    return { [`x${sufixo}`]: c.origemX + dx, [`y${sufixo}`]: c.origemY + dy };
  }

  async capturar(pedido, refazer) {
    const r = await this.pedirTela({ tool: 'capturar', ...pedido });
    const id = this.guardarCaptura(r, refazer);
    return { id, r };
  }

  montarCaptura(args) {
    const pedido = {};
    if (args.max_edge !== undefined) pedido.maxLado = inteiro(args.max_edge);
    if (args.region) {
      const c = this.captura(args.capture_id);
      const { x, y, width, height } = args.region;
      if (![x, y, width, height].every((v) => numero(v) !== undefined) || width <= 0 || height <= 0) throw new ErroDaFerramenta('region precisa de x, y, width e height numéricos');
      // A região vira um retângulo de tela; copia o que estiver à vista (zoom), sem casar com a janela.
      const x0 = Math.max(0, x); const y0 = Math.max(0, y);
      const x1 = Math.min(c.largura, x + width); const y1 = Math.min(c.altura, y + height);
      if (x1 - x0 < 2 || y1 - y0 < 2) throw new ErroDaFerramenta(`region fica fora da captura ${c.id} (${c.largura}x${c.altura})`);
      pedido.regiao = {
        x: c.origemX + x0 / c.escalaX, y: c.origemY + y0 / c.escalaY,
        width: (x1 - x0) / c.escalaX, height: (y1 - y0) / c.escalaY,
      };
    } else if (inteiro(args.window_id) !== undefined) pedido.janela = inteiro(args.window_id);
    else if (typeof args.app === 'string' && args.app.trim()) pedido.app = args.app.trim();
    else pedido.monitor = inteiro(args.monitor) ?? 0;
    return pedido;
  }

  async chamarTela(nome, args) {
    if (nome === 'screen_capture') {
      const pedido = this.montarCaptura(args);
      const { id, r } = await this.capturar(pedido, pedido);
      return { saida: saidaDaCaptura(id, r), registro: { resultado: 'ok', capture_id: id, ms_tela: r.ms } };
    }
    const depois = args.screenshot === true;
    let pedido;
    let ref = null;
    switch (nome) {
      case 'screen_click': {
        ref = this.captura(args.capture_id);
        pedido = {
          tool: 'clicar', ...this.ponto(ref, args.x, args.y),
          botao: args.button ?? 'left', cliques: inteiro(args.click_count) ?? 1,
          modificadores: typeof args.modifiers === 'string' && args.modifiers.trim() ? args.modifiers : undefined,
        };
        break;
      }
      case 'screen_move':
        ref = this.captura(args.capture_id);
        pedido = { tool: 'mover', ...this.ponto(ref, args.x, args.y) };
        break;
      case 'screen_drag':
        ref = this.captura(args.capture_id);
        pedido = { tool: 'arrastar', ...this.ponto(ref, args.x, args.y), ...this.ponto(ref, args.to_x, args.to_y, '2') };
        break;
      case 'screen_scroll':
        ref = this.captura(args.capture_id);
        pedido = { tool: 'rolar', ...this.ponto(ref, args.x, args.y), direcao: args.direction, quantidade: inteiro(args.amount) ?? 3 };
        break;
      case 'screen_type':
      case 'screen_key': {
        const janela = inteiro(args.window_id) ?? this.alvoDoTeclado;
        if (janela == null) throw new ErroDaFerramenta(`${nome} precisa de uma janela alvo: clique no campo antes com screen_click ou passe window_id. Nada foi enviado.`);
        ref = this.ultimaCaptura ? this.capturas.get(this.ultimaCaptura) : null;
        pedido = nome === 'screen_type'
          ? { tool: 'digitar', janela, texto: String(args.text ?? ''), modo: args.method === 'keys' ? 'teclas' : 'colar' }
          : { tool: 'teclas', janela, teclas: String(args.keys ?? ''), repetir: inteiro(args.repeat) ?? 1 };
        break;
      }
      default: throw new ErroDaFerramenta(`ferramenta sem pedido: ${nome}`);
    }
    const r = await this.pedirTela(pedido);
    if (nome === 'screen_click' && r.alvo?.hwnd != null) this.alvoDoTeclado = r.alvo.hwnd;
    const content = [{ type: 'text', text: textoDaAcaoDeTela(nome, args, ref, r) }];
    if (depois) {
      const espera = Math.min(5000, Math.max(0, inteiro(args.wait_ms) ?? 400));
      await new Promise((ok) => { setTimeout(ok, espera); });
      const refazer = ref?.refazer ?? { monitor: 0 };
      try {
        const { id, r: cap } = await this.capturar(refazer, refazer);
        content.push(...saidaDaCaptura(id, cap).content);
      } catch (e) {
        content.push({ type: 'text', text: `A ação foi feita, mas a captura de depois falhou: ${e.message}` });
      }
    }
    const acao = { ferramenta: nome, x: r.x, y: r.y, alvo: r.alvo ?? null, frente: r.frente ?? null, subiu: r.subiu ?? null, ms_tela: r.ms };
    return {
      saida: { content, structuredContent: { action: acao }, isError: false },
      registro: { resultado: 'ok', alvo: r.alvo?.processo ?? null, frente: r.frente?.processo ?? null, subiu: r.subiu ?? null, ms_tela: r.ms },
    };
  }

  /** screenshot: true numa ação por elemento: captura a janela da ação pelo tela.ps1 (sem árvore). */
  async anexarCapturaDaJanela(saida, resposta, args) {
    const janela = this.janela(args);
    const pedido = janela != null ? { janela } : { app: args.app };
    try {
      await new Promise((ok) => { setTimeout(ok, 300); });
      const { id, r } = await this.capturar(pedido, pedido);
      saida.content.push(...saidaDaCaptura(id, r).content);
    } catch (e) {
      saida.content.push({ type: 'text', text: `A ação foi feita, mas a captura de depois falhou: ${e.message}` });
    }
  }
}

function linhaDaAcao(action) {
  const v = action.verification ? ` · verificação ${action.verification.state}${action.verification.reason ? ` (${action.verification.reason})` : ''}` : '';
  return `Ação: ${action.actionName ?? '?'} por ${action.path} · delivery ${action.delivery ?? '?'}${v}`;
}

function arred(n, casas = 4) { return Number.isFinite(n) ? Math.round(n * 10 ** casas) / 10 ** casas : n; }

function descreverJanela(j) { return j ? `${j.processo} "${j.titulo}" (window_id ${j.hwnd})` : 'nenhuma'; }

export function saidaDaCaptura(id, r) {
  const fator = r.escalaX > 0 ? arred(1 / r.escalaX, 3) : '?';
  const onde = r.janela
    ? `janela ${descreverJanela(r.janela)} · ${Math.round((r.visivel ?? 1) * 100)}% à vista${r.metodo === 'printwindow' ? ' (pintada por PrintWindow por trás das outras; clicar numa parte coberta tenta trazê-la para a frente)' : ''}`
    : `tela, origem (${r.origemX},${r.origemY}) ${r.larguraTela}x${r.alturaTela}`;
  const linhas = [
    `Captura ${id} · ${onde}`,
    `Imagem ${r.largura}x${r.altura} · escala ${arred(r.escalaX)} (1 px da imagem = ${fator} px da tela). Use x,y em pixels DESTA imagem nas ferramentas screen_* (capture_id "${id}", ou omita para usar a última captura); o servidor converte para a tela.`,
  ];
  if (Array.isArray(r.monitores) && r.monitores.length) {
    linhas.push(`Monitores: ${r.monitores.map((m) => `${m.index}${m.primary ? ' (principal)' : ''} ${m.x},${m.y} ${m.width}x${m.height}`).join(' · ')}`);
  }
  if (r.frente) linhas.push(`Janela da frente: ${descreverJanela(r.frente)}`);
  if (r.cursor && !r.janela) {
    const cx = (r.cursor.x - r.origemX) * r.escalaX; const cy = (r.cursor.y - r.origemY) * r.escalaY;
    if (cx >= 0 && cy >= 0 && cx < r.largura && cy < r.altura) linhas.push(`Ponteiro na imagem: (${Math.round(cx)},${Math.round(cy)})`);
  }
  linhas.push(`Tempo da captura: ${r.ms} ms`);
  return {
    content: [{ type: 'text', text: linhas.join('\n') }, { type: 'image', data: r.imagem, mimeType: 'image/jpeg' }],
    structuredContent: { capture_id: id, width: r.largura, height: r.altura, scale_x: r.escalaX, scale_y: r.escalaY },
    isError: false,
  };
}

function textoDaAcaoDeTela(nome, args, ref, r) {
  const onde = ref && args.x !== undefined ? ` em (${args.x},${args.y}) da captura ${ref.id} → tela (${r.x},${r.y})` : '';
  const ate = nome === 'screen_drag' ? ` até (${args.to_x},${args.to_y}) → tela (${r.x2},${r.y2})` : '';
  const modo = r.modo ? ` · ${r.modo === 'colar' ? `colado pela área de transferência (conteúdo anterior: ${r.areaAnterior ?? '?'})` : 'digitado tecla a tecla'}` : '';
  const partes = [`${nome}${onde}${ate}${modo} · feito em ${r.ms} ms`];
  if (r.formatosNaoRestaurados?.length) partes.push(`Formatos da área de transferência que não voltaram: ${r.formatosNaoRestaurados.join(', ')}`);
  if (r.alvo) partes.push(`Janela atingida: ${descreverJanela(r.alvo)}`);
  if (r.subiu && r.subiu !== 'ja_estava') partes.push(`A janela foi trazida para a frente antes (${r.subiu}).`);
  if (r.frente) partes.push(`Janela da frente agora: ${descreverJanela(r.frente)}`);
  if (!args.screenshot) partes.push('Confira o efeito com screen_capture (ou passe screenshot: true).');
  return partes.join('\n');
}

function resumoDosArgs(args) {
  if (!args || typeof args !== 'object') return args;
  const r = {};
  for (const [k, v] of Object.entries(args)) r[k] = typeof v === 'string' ? cortar(v) : v;
  return r;
}

export function textoDaArvore(snapshot) {
  if (!snapshot) return '';
  const b = snapshot.windowBounds;
  const cab = [
    `App: ${snapshot.app?.name ?? '?'} (pid:${snapshot.app?.pid ?? '?'}) · janela "${snapshot.windowTitle ?? ''}" · window_id ${snapshot.windowId}`
      + (b ? ` · ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)}` : ''),
    'Coordenadas x,y das ferramentas são relativas à janela.',
  ];
  if (snapshot.truncation) cab.push(`Árvore cortada: ${JSON.stringify(snapshot.truncation)}`);
  if (snapshot.screenshotError) cab.push(`Captura falhou: ${snapshot.screenshotError}`);
  return `${cab.join('\n')}\n\n${(snapshot.treeLines ?? []).join('\n')}`;
}

function arvore(snapshot, action) {
  const partes = [];
  if (action) partes.push(linhaDaAcao(action));
  partes.push(textoDaArvore(snapshot));
  const content = [{ type: 'text', text: partes.join('\n\n') }];
  if (snapshot?.screenshotBase64) {
    content.push({ type: 'image', data: snapshot.screenshotBase64, mimeType: snapshot.screenshotFormat === 'jpeg' ? 'image/jpeg' : 'image/png' });
  }
  return { content, structuredContent: action ? { action } : undefined, isError: false };
}

function texto(t) { return { content: [{ type: 'text', text: t }], isError: false }; }
function textoErro(t) { return { content: [{ type: 'text', text: t }], isError: true }; }
function okRpc(id, result) { return { jsonrpc: '2.0', id, result }; }
function erroRpc(id, code, message) { return { jsonrpc: '2.0', id, error: { code, message } }; }

// ---------------------------------------------------------------------------------------------------------------
// stdio

export function iniciar() {
  const servidor = new Servidor();
  const escrever = (obj) => { if (obj) process.stdout.write(`${JSON.stringify(obj)}\n`); };
  const linhas = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let emVoo = 0;
  let stdinFechou = false;
  const talvezSair = () => { if (stdinFechou && emVoo === 0) { servidor.runtime.fechar(); servidor.tela.fechar(); process.exit(0); } };
  linhas.on('line', (linha) => {
    if (!linha.trim()) return;
    let msg;
    try { msg = JSON.parse(linha); } catch { escrever(erroRpc(null, -32700, 'JSON inválido')); return; }
    emVoo++;
    // Cada mensagem é tratada sem bloquear a leitura; o runtime põe as chamadas em fila.
    Promise.resolve(servidor.tratar(msg))
      .then(escrever, (e) => escrever(msg?.id !== undefined ? erroRpc(msg.id, -32603, e.message) : null))
      .finally(() => { emVoo--; talvezSair(); });
  });
  linhas.on('close', () => { stdinFechou = true; talvezSair(); });
  process.on('SIGTERM', () => { servidor.runtime.fechar(); servidor.tela.fechar(); process.exit(0); });
  return servidor;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) iniciar();
