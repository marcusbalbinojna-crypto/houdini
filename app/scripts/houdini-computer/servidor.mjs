#!/usr/bin/env node
// houdini-computer: servidor MCP por stdio (JSON-RPC 2.0, uma mensagem por linha) sobre o runtime.ps1 do Orca e o
// tela.ps1. Node puro, sem dependência. Versão do app (DESIGN_COMPUTER_USE_NO_APP), vinda do protótipo em
// prototipos/houdini-computer; o app copia esta pasta para %LOCALAPPDATA% e a confere a cada sessão (Decisão 152).
//
// Variáveis de ambiente (postas pelo app na linha do claude e no --mcp-config):
//   ORQ_APP_CANAL, ORQ_APP_TERMINAL, ORQ_APP_FICHA   canal do app; sem eles, toda ação com alvo é recusada
//   ORQ_APP_PAPEL                    papel da sessão (a instrução do servidor muda na Tarefa, Decisão 149)
//   ORQ_APP_PROTEGIDOS               caminhos protegidos, separados por ";" (Decisão 147, barreira 3)
//   HOUDINI_COMPUTER_DADOS           <pasta de dados do app>\computer: estado.json e acoes\<terminal>.jsonl
//   HOUDINI_COMPUTER_APP_EXE         executável do app, que nunca recebe entrada (Decisão 133)
//   HOUDINI_COMPUTER_TIMEOUT_MS      tempo máximo por chamada ao runtime (padrão 90000)
//   HOUDINI_COMPUTER_RUNTIME_CMD     troca o runtime (ex.: ["node","runtime-falso.mjs"]); só nos testes: vale só com o
//                                    runtime-falso.mjs ao lado, que não vai na cópia do app (e o --mcp-config a zera)
//   HOUDINI_COMPUTER_TELA_CMD        troca o tela.ps1; só nos testes, com a mesma condição
// O grupo de mouse e teclado reais vale com o MCP ligado (C3): não há mais variável de liberação.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  atalhoDeSistema, chaveDoApp, citaCaminhoProtegido, conferirExecutavel, cortarArgs, ehItemDeColar, ehProtegido,
  instrucaoDoServidor, modificadorDeSistema, protegidosDoAmbiente, teclaDeCaractereOuColar,
} from './travas.mjs';
import { HoudiniFechado, criarCanalDoApp } from './canalDoApp.mjs';

export { atalhoDeSistema, modificadorDeSistema };

const AQUI = dirname(fileURLToPath(import.meta.url));
const VERSAO = '1.0.0';
const PROTOCOLO_PADRAO = '2025-06-18';

// ---------------------------------------------------------------------------------------------------------------
// Ferramentas

const APP = { type: 'string', description: 'Nome do processo (ex.: "notepad", "excel"), parte do título da janela, ou "pid:N".' };
const JANELA = { type: 'integer', description: 'window_id devolvido por list_windows ou get_app_state. Sem ele, vale a janela do último get_app_state do app (ou a principal).' };
const ELEMENTO = { type: 'integer', minimum: 0, description: 'Índice do elemento na árvore do último get_app_state deste mesmo app.' };
const AVISO_REAL = 'GRUPO MOUSE E TECLADO REAIS: traz a janela para a frente e toma o mouse/teclado da pessoa por um instante. Só no app aprovado; nunca em campo de senha.';
const AVISO_TELA = 'GRUPO MOUSE E TECLADO REAIS: mexe no ponteiro e no teclado da pessoa. Só no app aprovado; nunca em campo de senha.';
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
    description: `Digita texto no que estiver em foco na janela (SendInput). Texto com Tab ou Enter é recusado: mande o de cada campo numa chamada e a tecla com real_press_key; várias linhas vão com real_paste_text. ${AVISO_REAL}`,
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
        method: { type: 'string', enum: ['paste', 'keys'], description: 'paste (padrão): cola pela área de transferência, certo com acentos e pontuação. keys: digita caractere a caractere (KEYEVENTF_UNICODE); no Bloco de Notas do Windows 11 trocou caracteres; texto com Tab ou Enter é recusado (a tecla vai com screen_key).' },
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

/** Recusa do próprio servidor: nada vai ao runtime nem ao tela.ps1. `trava` vai para a linha de ação (R7). */
class Recusa extends Error {
  constructor(trava, mensagem, sensivel = false) {
    super(mensagem);
    this.trava = trava;
    this.sensivel = sensivel;
  }
}

/**
 * O comando do runtime.ps1 ou do tela.ps1. A troca pela variável só vale com o runtime-falso.mjs ao lado (os testes):
 * a cópia do app leva só os cinco arquivos, e um `setx` do agente não troca a identidade do alvo nem o foco de senha.
 */
function comandoDoScript(env, variavel, script, pasta) {
  if (env[variavel] && existsSync(join(pasta, 'runtime-falso.mjs'))) {
    const cmd = JSON.parse(env[variavel]);
    if (!Array.isArray(cmd) || cmd.length === 0) throw new Error(`${variavel} precisa ser um array JSON`);
    return cmd;
  }
  return ['powershell.exe', '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', join(pasta, script), '-Serve'];
}

export const comandoPadrao = (env, pasta = AQUI) => comandoDoScript(env, 'HOUDINI_COMPUTER_RUNTIME_CMD', 'runtime.ps1', pasta);
export const comandoTela = (env, pasta = AQUI) => comandoDoScript(env, 'HOUDINI_COMPUTER_TELA_CMD', 'tela.ps1', pasta);

function inteiro(v) { return Number.isInteger(v) ? v : undefined; }
function numero(v) { return typeof v === 'number' && Number.isFinite(v) ? v : undefined; }
function cortar(s, n = 200) { const t = String(s); return t.length > n ? `${t.slice(0, n)}… (${t.length} chars)` : t; }
const sha256 = (conteudo) => createHash('sha256').update(conteudo).digest('hex');
function hashDe(arquivo) { try { return sha256(readFileSync(arquivo)); } catch { return null; } }

/** Só a parte do estado.json que vale para esta sessão (Decisão 129). Nulo quando o arquivo não serve. */
export function vistaDoEstado(estado, terminal, appExe = '') {
  if (!estado || typeof estado !== 'object' || estado.v !== 1) return null;
  const lista = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  const sempre = new Map();
  for (const item of Array.isArray(estado.semprePermitidos) ? estado.semprePermitidos : []) {
    const chave = typeof item?.executavel === 'string' ? item.executavel.trim().toLowerCase() : '';
    if (!chave) continue;
    // Entrada na lista negada ou nos protegidos nunca vale, venha de onde vier (Segurança).
    if (conferirExecutavel({ executavel: chave.split('|')[0] }, { appExe })) continue;
    sempre.set(chave, typeof item.nome === 'string' ? item.nome : chave);
  }
  return {
    parado: estado.pararTudo === true || lista(estado.parados).includes(terminal),
    atalhos: lista(estado.atalhos).includes(terminal),
    sempre,
  };
}

/** O lado mais restrito de duas vistas (a catraca, Decisão 147): parado se uma para, atalhos e apps só os das duas. */
export function vistaMaisRestrita(a, b) {
  return {
    parado: a.parado || b.parado,
    atalhos: a.atalhos && b.atalhos,
    sempre: new Map([...a.sempre].filter(([k]) => b.sempre.has(k))),
  };
}

const mesmaVista = (a, b) => a.parado === b.parado && a.atalhos === b.atalhos && a.sempre.size === b.sempre.size && [...a.sempre.keys()].every((k) => b.sempre.has(k));

/** Antes de subir, nada vale: a primeira leitura do estado.json afrouxa e passa pela confirmação do app. */
const VISTA_FECHADA = () => ({ parado: true, atalhos: false, sempre: new Map() });

const TIPOS_DE_MENU = new Set(['MenuItem', 'Menu', 'MenuBar']);
const ehMenu = (tipo) => TIPOS_DE_MENU.has(String(tipo ?? '').replace(/^ControlType\./, ''));
const nomeDoArquivo = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_');

/** Último `n` gravado no JSONL da sessão: a retomada abre outro servidor, e a contagem segue (o app não repete `n`). */
function ultimoN(arquivo) {
  if (!existsSync(arquivo)) return 0;
  let fd;
  try {
    fd = openSync(arquivo, 'r');
    const tamanho = fstatSync(fd).size;
    const lido = Math.min(tamanho, 8192);
    const buf = Buffer.alloc(lido);
    readSync(fd, buf, 0, lido, tamanho - lido);
    const linhas = buf.toString('utf8').trim().split('\n');
    for (let i = linhas.length - 1; i >= 0; i--) {
      try { const n = JSON.parse(linhas[i]).n; if (Number.isInteger(n)) return n; } catch { /* linha cortada no começo do bloco */ }
    }
    return 0;
  } catch { return 0; } finally { if (fd !== undefined) closeSync(fd); }
}

const MSG = {
  semCanal: 'computer use só em sessão aberta pelo Houdini: este terminal não tem o canal do app. Nada foi enviado.',
  parado: 'parado pelo Marcus: o computer use desta sessão está parado no Houdini. Nada foi enviado; espere a pessoa retomar.',
  scripts: 'a cópia do computer use foi alterada; reabra a sessão. Nada foi enviado.',
  semDados: 'o computer use desta sessão está sem a pasta de dados do Houdini e fica parado. Nada foi enviado.',
  caminho: 'pasta de dados do Houdini: o texto, a área de transferência ou a janela cita um caminho protegido do Houdini, e o computer use nunca leva isso para um app. Nada foi enviado.',
  senha: 'campo de senha: o computer use nunca digita, cola nem abre menu em campo de senha. Se um app pedir login, pare e peça à pessoa. Nada foi enviado.',
  fechado: (app) => `o Houdini está fechado; nada foi enviado. ${app} ainda não foi aprovado nesta conversa, e só os apps já aprovados seguem com o Houdini fechado.`,
  negado: (app) => `o Marcus negou ${app} nesta conversa. Nada foi enviado; não peça de novo sem falar com a pessoa.`,
  semResposta: (app) => `${app} não foi aprovado: o pedido ficou 5 min sem resposta no Houdini e conta como negado. Nada foi enviado.`,
  foraDaLista: (app) => `${app} não está na lista de apps desta tarefa. Nada foi enviado.`,
  ocupado: (quem) => `outra sessão está usando o mouse e o teclado (${quem || 'outra sessão'}): esperei 2 min na fila. Nada foi enviado; tente de novo mais tarde.`,
  tabOuEnter: 'texto com Tab ou Enter: no meio da digitação eles levam o foco a outro campo, que pode ser de senha. Mande o texto de cada campo numa chamada e a tecla (tab, enter) com real_press_key ou screen_key; o foco é conferido de novo a cada chamada. Texto de várias linhas vai com real_paste_text ou screen_type sem method. Nada foi enviado.',
};

/** Quanto o servidor espera o cartão (5 min no app) e a fila do mouse (2 min no app), com folga para a ida e volta. */
const LIMITE_DO_CARTAO_MS = 330_000;
const LIMITE_DA_VEZ_MS = 150_000;
/** A vez cai no app 5 s depois do último pedido (C11): com uma ação real em curso, o servidor a renova antes disso. */
const RENOVAR_A_VEZ_MS = 2_000;

/** Ferramentas que escrevem no foco: conferem o campo em foco antes (R3). */
const ESCREVEM_NO_FOCO = new Set(['real_type_text', 'real_paste_text', 'screen_type']);
/** Tab e Enter viram teclas de verdade na digitação tecla a tecla (runtime.ps1 e tela.ps1) e mudam o foco (R3). */
const TECLA_NO_TEXTO = /[\t\n\r]/;
const digitaTeclaATecla = (nome, args) => nome === 'real_type_text' || (nome === 'screen_type' && args.method === 'keys');
/** Ferramentas que só leem: não mexem no foco nem pedem a tela livre. */
const LEITURAS = new Set(['list_apps', 'list_windows', 'get_app_state', 'screen_capture']);

export class Servidor {
  constructor(env = process.env) {
    this.env = env;
    this.terminal = env.ORQ_APP_TERMINAL || null;
    this.sessao = this.terminal || `pid-${process.pid}`;
    this.papel = env.ORQ_APP_PAPEL || '';
    this.dados = env.HOUDINI_COMPUTER_DADOS || null;
    this.appExe = env.HOUDINI_COMPUTER_APP_EXE || '';
    this.canal = criarCanalDoApp(env);
    // Os caminhos que o app passou, mais os da própria pasta de dados (a pasta computer e os dois arquivos ao lado).
    const pastaDoApp = this.dados ? dirname(this.dados) : null;
    this.caminhos = [
      ...protegidosDoAmbiente(env.ORQ_APP_PROTEGIDOS),
      ...(this.dados ? [this.dados, join(pastaDoApp, 'orquestrador.json'), join(pastaDoApp, 'tarefas.json')] : []),
    ];
    const timeoutMs = Number(env.HOUDINI_COMPUTER_TIMEOUT_MS) || 90000;
    this.runtime = new Runtime({ comando: comandoPadrao(env), timeoutMs, env });
    // Why: processo separado do runtime, para a captura e o clique não esperarem na fila atrás de uma árvore de 30 s.
    this.tela = new Runtime({ comando: comandoTela(env), timeoutMs, env });
    this.snapshots = new Map(); // app (minúsculo) -> último snapshot
    this.capturas = new Map(); // capture_id -> geometria da captura
    this.ultimaCaptura = null;
    this.proximaCaptura = 1;
    this.alvoDoTeclado = null; // hwnd da janela que recebeu o último screen_click
    // Catraca do estado.json (Decisão 147): a visão em vigor só afrouxa com o hash do app.
    this.vista = VISTA_FECHADA();
    this.marcaDoEstado = null;
    this.filaDoEstado = Promise.resolve();
    this.janelasProtegidas = new Set(); // hwnd de janela cujo título ou árvore citou caminho protegido (R8)
    this.focoEraSenha = new Map(); // pid -> o último foco lido no app era campo de senha (R3, item "Colar")
    // Aprovação por conversa (C5, C13, Decisão 130): os aprovados que o app mandou nas respostas, para seguir com ele fechado.
    this.aprovados = new Set();
    // A vez do mouse (C11, Decisão 134): ações reais em curso, se a vez é nossa e quando terminou a última (S1).
    this.reaisEmCurso = 0;
    this.comAVez = false;
    this.fimDaUltimaReal = null;
    this.soltando = null;
    this.renovacao = null; // o intervalo que renova a vez enquanto há ação real em curso (A3)
    // conferirScripts (Decisão 152): o runtime.ps1 e o tela.ps1 são lidos pelo PowerShell a cada subida.
    this.hashesDosScripts = { runtime: hashDe(join(AQUI, 'runtime.ps1')), tela: hashDe(join(AQUI, 'tela.ps1')) };
    this.scriptsAlterados = false;
    this.arquivoDasAcoes = this.dados ? join(this.dados, 'acoes', `${nomeDoArquivo(this.sessao)}.jsonl`) : null;
    this.n = this.arquivoDasAcoes ? ultimoN(this.arquivoDasAcoes) : 0;
  }

  // ---- Registro (C8, R7) ------------------------------------------------------------------------------------------

  registrar(linha) {
    const completa = { n: ++this.n, ts: new Date().toISOString(), sessao: this.sessao, ...linha };
    if (this.arquivoDasAcoes) {
      try {
        mkdirSync(dirname(this.arquivoDasAcoes), { recursive: true });
        appendFileSync(this.arquivoDasAcoes, `${JSON.stringify(completa)}\n`);
      } catch { /* o registro não pode derrubar a ação */ }
    }
    void this.canal.linha(completa);
    return completa;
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
          instructions: instrucaoDoServidor(this.papel),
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

  // ---- Ferramentas --------------------------------------------------------------------------------------------

  async chamarFerramenta(nome, args) {
    const inicio = Date.now();
    const ferramenta = POR_NOME.get(nome);
    const ctx = { app: null, janela: null, sensivel: false };
    if (!ferramenta) {
      this.registrar({ ferramenta: String(nome), app: null, janela: null, args: {}, resultado: 'erro', trava: null, delivery: null, ms: 0, motivo: 'ferramenta desconhecida' });
      return textoErro(`ferramenta desconhecida: ${nome}`);
    }
    const base = () => ({ ferramenta: nome, app: ctx.app, janela: ctx.janela, args: cortarArgs(args, ctx.sensivel), ...(ctx.pausou_ms > 0 ? { pausou_ms: ctx.pausou_ms } : {}) });
    try {
      const { saida, delivery } = await this.executar(ferramenta, args, ctx);
      this.registrar({ ...base(), resultado: 'ok', trava: null, delivery: delivery ?? null, ms: Date.now() - inicio });
      return saida;
    } catch (e) {
      const ms = Date.now() - inicio;
      if (e instanceof Recusa) {
        if (e.sensivel) ctx.sensivel = true;
        this.registrar({ ...base(), resultado: 'recusado', trava: e.trava, delivery: null, ms, motivo: cortar(e.message, 300) });
        return textoErro(e.message);
      }
      this.registrar({ ...base(), resultado: 'erro', trava: null, delivery: null, ms, motivo: cortar(e.message, 300) });
      return textoErro(e instanceof ErroDaFerramenta || e instanceof ErroDoRuntime ? e.message : `erro interno: ${e.message}`);
    }
  }

  /** A ordem das conferências do DESIGN ("Ordem das conferências no servidor, por chamada"). */
  async executar(ferramenta, args, ctx) {
    const nome = ferramenta.name;
    // 1. Argumentos.
    if (typeof args !== 'object' || args === null || Array.isArray(args)) throw new ErroDaFerramenta('arguments precisa ser um objeto');
    for (const campo of ['app']) {
      if (ferramenta.inputSchema.required?.includes(campo) && (typeof args[campo] !== 'string' || !args[campo].trim())) throw new ErroDaFerramenta(`falta o argumento "${campo}"`);
    }
    const real = ferramenta.grupo === 'real';
    // R3: Tab e Enter dentro do texto levariam o foco a outro campo depois da conferência; o texto pode ter senha.
    if (digitaTeclaATecla(nome, args) && typeof args.text === 'string' && TECLA_NO_TEXTO.test(args.text)) throw new Recusa('R3', MSG.tabOuEnter, true);
    const comAlvo = !(nome === 'list_apps' || (nome === 'screen_capture' && args.app === undefined && args.window_id === undefined));
    if (comAlvo && !this.canal.disponivel) throw new Recusa('C4', MSG.semCanal);
    // 2. Cópia conferida e estado.json pela catraca.
    this.conferirScripts();
    await this.lerEstado();
    if (this.vista.parado) throw new Recusa('C10', this.dados || !this.canal.disponivel ? MSG.parado : MSG.semDados);
    // 3. Tela bloqueada (só o grupo real manda entrada de verdade).
    if (real) {
      const s = await this.pedirTela({ tool: 'sessao' });
      if (!s.livre) throw new Recusa('R6', `tela bloqueada: o Windows não está recebendo entrada (área de trabalho ${s.nome ?? 'ilegível'}). Nada foi enviado.`);
    }
    // 4. Atalhos de sistema (R4).
    const teclas = ['real_hotkey', 'screen_key'].includes(nome) ? args.keys : nome === 'real_press_key' ? args.key : null;
    if (teclas != null) {
      const motivo = atalhoDeSistema(teclas);
      if (motivo && !this.vista.atalhos) throw new Recusa('R4', `'${teclas}' é atalho de sistema (${motivo}) e fica recusado: os atalhos de sistema estão desligados nesta sessão (chave "Atalhos de sistema" no Houdini). Nada foi enviado.`);
    }
    if (['real_click', 'screen_click'].includes(nome)) {
      // Why: o runtime segura cada modificador de verdade durante o clique, então "win" apertaria a tecla Windows.
      const motivo = modificadorDeSistema(args.modifiers);
      if (motivo && !this.vista.atalhos) throw new Recusa('R4', `modifiers '${args.modifiers}' é atalho de sistema (${motivo}) e fica recusado: os atalhos de sistema estão desligados nesta sessão. Nada foi enviado.`);
    }
    if (!comAlvo) return this.agir(ferramenta, args, null, ctx);
    // 5. O alvo (Decisão 131) e os protegidos (R8).
    const alvo = await this.identificar(nome, args);
    ctx.app = alvo.chave;
    ctx.janela = alvo.titulo ?? null;
    for (const a of [alvo, alvo.destino].filter(Boolean)) {
      if (ehProtegido(a.executavel, this.appExe)) throw new Recusa('R8', `o Houdini nunca recebe cliques nem teclas do agente: ${a.executavel} é uma janela do Houdini. Nada foi enviado.`);
      // 6. Lista negada e pastas do launch (R2).
      const negado = conferirExecutavel({ executavel: a.executavel, ...(nome === 'launch_app' ? { caminho: a.caminho } : {}) }, { appExe: this.appExe, env: this.env });
      if (negado) throw new Recusa(negado.trava, `${negado.motivo}. Nada foi enviado.`);
    }
    // 6b. Caminho protegido no texto, na área de transferência, no título ou numa janela já marcada (R8).
    for (const a of [alvo, alvo.destino].filter(Boolean)) {
      if (a.hwnd != null && this.janelasProtegidas.has(a.hwnd)) throw new Recusa('R8', MSG.caminho);
      if (citaCaminhoProtegido(a.titulo, this.caminhos, this.env)) {
        if (a.hwnd != null) this.janelasProtegidas.add(a.hwnd);
        throw new Recusa('R8', MSG.caminho);
      }
    }
    for (const campo of ['text', 'value']) {
      if (typeof args[campo] === 'string' && citaCaminhoProtegido(args[campo], this.caminhos, this.env)) throw new Recusa('R8', MSG.caminho);
    }
    const tipoDaTecla = teclas != null ? teclaDeCaractereOuColar(teclas) : null;
    if (tipoDaTecla === 'colar') {
      const area = await this.pedirTela({ tool: 'areaDeTransferencia' });
      if (citaCaminhoProtegido(area.texto, this.caminhos, this.env)) throw new Recusa('R8', MSG.caminho);
    }
    // 7. Aprovado? O cache das respostas do app, o "Sempre permitir" e então o app (o cartão) (R1, C5, C6, C13).
    for (const a of [alvo, alvo.destino].filter(Boolean)) await this.conferirAprovacao(a, nome);
    // 8. Campo de senha (R3, Decisão 132). O foco das que escrevem é lido depois, colado ao envio.
    const escreve = ESCREVEM_NO_FOCO.has(nome) || (tipoDaTecla !== null && tipoDaTecla !== undefined);
    await this.conferirSenha(nome, args, alvo, escreve);
    if (!real) return this.agir(ferramenta, args, alvo, ctx);
    // 9. A vez do mouse (C11, renovada enquanto a ação durar) e a pessoa quieta (S1). 8b. O foco de senha, lido
    // imediatamente antes de enviar, com a janela trazida (a vez e a quietude podem ter levado até 2 min e 10 s).
    // 10 e 11. Runtime ou tela.ps1, com o esperado; a linha sai no chamarFerramenta. A vez é solta quando não há outra
    // ação real em curso.
    this.reaisEmCurso++;
    let enviou = false;
    try {
      await this.pedirAVez(nome);
      ctx.pausou_ms = await this.esperarQuietude();
      if (escreve) await this.lerFoco(alvo, true);
      enviou = true;
      return await this.agir(ferramenta, args, alvo, ctx);
    } finally {
      this.reaisEmCurso--;
      // A entrada do próprio agente (S1): só conta a ação que chegou a ir ao runtime ou ao tela.ps1.
      if (enviou) this.fimDaUltimaReal = Date.now();
      if (this.reaisEmCurso === 0) void this.soltarAVez();
    }
  }

  /**
   * Conferência 7 (Decisão 130): aprovado no cache (as respostas do app nesta sessão) ou no "Sempre permitir" passa
   * sem perguntar; senão pede ao app, que abre o cartão "Permitir *X* nesta conversa?" e espera até 5 min. Com o app
   * fechado (C13), só o que já estava aprovado segue. Na Tarefa, só a lista dela (R1, T11): o "Sempre permitir" não
   * conta, e o app responde pela lista da programada.
   */
  async conferirAprovacao(a, ferramenta) {
    if (this.aprovados.has(a.chave) || (this.papel !== 'tarefa' && this.vista.sempre.has(a.chave))) return;
    // Como o agente lê o app na recusa: o nome que o Windows dá (o do cartão) e a chave.
    const app = a.nome && a.nome.toLowerCase() !== a.chave ? `${a.nome} (${a.chave})` : a.chave;
    let r;
    try {
      r = await this.canal.pedir({ pedido: 'aprovar', app: { executavel: a.executavel, nome: a.nome || a.executavel, caminho: a.caminho ?? null }, janela: a.titulo ?? '', ferramenta }, LIMITE_DO_CARTAO_MS);
    } catch (e) {
      if (e instanceof HoudiniFechado) throw new Recusa('C13', MSG.fechado(app));
      throw e;
    }
    for (const x of Array.isArray(r?.aprovados) ? r.aprovados : []) if (typeof x === 'string' && x) this.aprovados.add(x.toLowerCase());
    switch (r?.decisao) {
      case 'permitido': return;
      case 'parado': throw new Recusa('C10', MSG.parado);
      case 'negado': throw new Recusa('R1', MSG.negado(app));
      case 'sem-resposta': throw new Recusa('R1', MSG.semResposta(app));
      case 'fora-da-lista': throw new Recusa('R1', MSG.foraDaLista(app));
      case 'negado-fixo': throw new Recusa('R2', `${app} está na lista negada do computer use. Nada foi enviado.`);
      default: throw new Recusa('R1', `${app} não foi aprovado (resposta do Houdini sem decisão). Nada foi enviado.`);
    }
  }

  /** Conferência 9 (C11, Decisão 134): a vez do mouse e do teclado, pedida ao app a cada ação real. */
  async pedirAVez(ferramenta) {
    let r;
    try {
      r = await this.canal.pedir({ pedido: 'vez', ferramenta }, LIMITE_DA_VEZ_MS);
    } catch (e) {
      if (e instanceof HoudiniFechado) throw new Recusa('C13', 'o Houdini está fechado; nada foi enviado. O mouse e o teclado reais só andam com o Houdini aberto, que dá a vez entre as sessões.');
      throw e;
    }
    if (r?.vez === 'concedida') {
      this.comAVez = true;
      this.renovarAVez(ferramenta);
      return;
    }
    if (r?.vez === 'parado') throw new Recusa('C10', MSG.parado);
    throw new Recusa('C11', MSG.ocupado(typeof r?.quem === 'string' ? r.quem : ''));
  }

  /**
   * A3: o app solta a vez 5 s depois do último pedido (o servidor morto não a segura). Enquanto houver ação real em
   * curso (a quietude espera até 10 s; o runtime, até 90 s), o servidor renova a cada 2 s com `renovar: true`, que no
   * app nunca entra na fila. Vez perdida (Parar, outra sessão): para de renovar e não solta o que não tem.
   */
  renovarAVez(ferramenta) {
    if (this.renovacao) return;
    this.renovacao = setInterval(() => {
      if (!this.comAVez || this.reaisEmCurso === 0) return this.pararDeRenovar();
      // Uma resposta atrasada, de antes de um soltar e de uma vez nova, não derruba a vez nova.
      const renovacao = this.renovacao;
      this.canal.pedir({ pedido: 'vez', ferramenta, renovar: true }, RENOVAR_A_VEZ_MS).then((r) => {
        if (r?.vez !== 'concedida' && this.comAVez && this.renovacao === renovacao) {
          this.comAVez = false;
          this.pararDeRenovar();
        }
      }, () => undefined);
    }, RENOVAR_A_VEZ_MS);
    this.renovacao.unref?.();
  }

  pararDeRenovar() {
    if (this.renovacao) clearInterval(this.renovacao);
    this.renovacao = null;
  }

  /**
   * Solta a vez (ao terminar a última ação real em curso e ao sair). Sem o app, a vez cai sozinha em 5 s. Devolve o
   * soltar em curso, que a saída espera.
   */
  soltarAVez() {
    this.pararDeRenovar();
    if (this.comAVez) {
      this.comAVez = false;
      this.soltando = this.canal.pedir({ pedido: 'soltar' }, 2_000).then(() => undefined, () => undefined); // sem o app, a folga de 5 s resolve
    }
    return this.soltando ?? Promise.resolve();
  }

  /**
   * S1 (Decisão 146): antes da ação real, o tela.ps1 confere se a pessoa mexeu no mouse ou no teclado nos últimos 2 s
   * (descontada a entrada do próprio agente) e espera até 10 s. Devolve quanto esperou.
   */
  async esperarQuietude() {
    const proprioHaMs = this.fimDaUltimaReal == null ? undefined : Math.max(0, Date.now() - this.fimDaUltimaReal);
    const r = await this.pedirTela({ tool: 'quietude', ...(proprioHaMs === undefined ? {} : { proprioHaMs }) });
    const ms = Number(r?.pausou_ms);
    return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
  }

  /** Recalcula o SHA-256 do runtime.ps1 e do tela.ps1; mudou desde a subida, a sessão para de agir (Decisão 152). */
  conferirScripts() {
    if (!this.scriptsAlterados) {
      const agora = { runtime: hashDe(join(AQUI, 'runtime.ps1')), tela: hashDe(join(AQUI, 'tela.ps1')) };
      if (agora.runtime !== this.hashesDosScripts.runtime || agora.tela !== this.hashesDosScripts.tela) this.scriptsAlterados = true;
    }
    if (this.scriptsAlterados) throw new Recusa('C10', MSG.scripts);
  }

  /** Relê o estado.json quando ele muda (Decisão 129), pela catraca (Decisão 147). Um por vez. */
  lerEstado() {
    const vez = this.filaDoEstado.then(() => this.#lerEstadoAgora());
    this.filaDoEstado = vez.catch(() => {});
    return vez;
  }

  async #lerEstadoAgora() {
    if (!this.dados) {
      // Fora do app, sem canal: só as leituras sem alvo passam. Com canal e sem pasta: falha fechada.
      this.vista = this.canal.disponivel ? VISTA_FECHADA() : { parado: false, atalhos: false, sempre: new Map() };
      return;
    }
    const arquivo = join(this.dados, 'estado.json');
    let marca = 'ausente';
    try { const st = statSync(arquivo); marca = `${st.mtimeMs}:${st.size}`; } catch { /* ausente */ }
    if (marca === this.marcaDoEstado) return;
    this.marcaDoEstado = marca;
    let bruto = null;
    let nova = null;
    try {
      bruto = readFileSync(arquivo);
      nova = vistaDoEstado(JSON.parse(bruto.toString('utf8')), this.terminal, this.appExe);
    } catch { nova = null; }
    if (!nova) {
      // Ilegível ou ausente: fica tudo parado (falha fechada) e registra.
      this.vista = { ...this.vista, parado: true };
      this.registrar({ ferramenta: '(estado)', app: null, janela: null, args: {}, resultado: 'recusado', trava: 'C10', delivery: null, ms: 0, motivo: 'estado.json ilegível: o computer use fica parado' });
      return;
    }
    const restrita = vistaMaisRestrita(this.vista, nova);
    this.vista = restrita;
    if (mesmaVista(restrita, nova)) return; // só apertou: vale na hora
    // Afrouxou: só vale com o app confirmando que foi ele quem gravou este arquivo.
    let doApp = null;
    try { doApp = (await this.canal.pedir({ pedido: 'estado' }, 60_000))?.hash ?? null; } catch { doApp = null; }
    if (doApp && doApp === sha256(bruto)) {
      this.vista = nova;
      return;
    }
    this.registrar({ ferramenta: '(estado)', app: null, janela: null, args: {}, resultado: 'recusado', trava: 'C10', delivery: null, ms: 0, motivo: 'estado mudado fora do Houdini' });
  }

  /** Identidade do alvo pelo tela.ps1 (resolver, processoDoApp, alvoNoPonto), antes de qualquer entrada. */
  async identificar(nome, args) {
    // `moldura` (M5): app da Loja dentro do ApplicationFrameHost; o `pid` é o da moldura, e a identidade, a do app.
    const identidade = (a, extra = {}) => ({
      executavel: String(a?.executavel ?? '').toLowerCase(), caminho: a?.caminho ?? null, titulo: a?.titulo ?? '', nome: typeof a?.nome === 'string' ? a.nome : null,
      hwnd: a?.hwnd ?? null, pid: a?.pid ?? null, moldura: a?.moldura === true, chave: chaveDoApp(a?.executavel ?? '', a?.titulo ?? ''), ...extra,
    });
    const doApp = async () => {
      const pedido = inteiro(args.window_id) !== undefined ? { janela: inteiro(args.window_id) } : { app: String(args.app).trim() };
      return identidade((await this.pedirTela({ tool: 'processoDoApp', ...pedido })).alvo);
    };
    const noPonto = async (pedido) => {
      const r = await this.pedirTela({ tool: 'alvoNoPonto', ...pedido });
      return identidade(r.alvo, { elemento: r.elemento ?? null });
    };
    switch (nome) {
      case 'launch_app': {
        const r = await this.pedirTela({ tool: 'resolver', app: String(args.app) });
        if (!r.caminho) throw new ErroDaFerramenta(`appNotFound("${args.app}"): não achei o executável pelo caminho, pelo PATH nem pelo App Paths. Nada foi aberto.`);
        return identidade({ executavel: r.executavel, caminho: r.caminho, titulo: '' });
      }
      case 'screen_capture':
        return doApp();
      case 'screen_click': case 'screen_move': case 'screen_scroll': {
        const ref = this.captura(args.capture_id);
        const p = this.ponto(ref, args.x, args.y);
        return { ...(await noPonto(p)), ref, pontoDoPedido: p };
      }
      case 'screen_drag': {
        const ref = this.captura(args.capture_id);
        const de = this.ponto(ref, args.x, args.y);
        const ate = this.ponto(ref, args.to_x, args.to_y);
        const origem = await noPonto(de);
        const destino = await noPonto(ate);
        return { ...origem, ref, destino: destino.chave === origem.chave ? null : destino, elementoDoDestino: destino.elemento };
      }
      case 'screen_type': case 'screen_key': {
        const janela = inteiro(args.window_id) ?? this.alvoDoTeclado;
        if (janela == null) throw new ErroDaFerramenta(`${nome} precisa de uma janela alvo: clique no campo antes com screen_click ou passe window_id. Nada foi enviado.`);
        return { ...identidade((await this.pedirTela({ tool: 'processoDoApp', janela })).alvo), janelaDoTeclado: janela };
      }
      default:
        return doApp();
    }
  }

  /**
   * O campo em foco é de senha? As que escrevem no foco (`escreve`) trazem a janela, leem e recusam; as outras só leem,
   * se a janela já estiver na frente, para o item "Colar" de menu. O executar chama a das que escrevem depois da vez e
   * da quietude, imediatamente antes de enviar (M6).
   */
  async lerFoco(alvo, escreve) {
    const janelaDoFoco = alvo.janelaDoTeclado ?? alvo.hwnd;
    if (janelaDoFoco == null) return;
    let foco = null;
    try {
      foco = await this.pedirTela({ tool: 'focoEhSenha', janela: janelaDoFoco, trazer: escreve });
    } catch (e) {
      if (escreve) throw e;
    }
    // Com um menu aberto, o foco é o item do menu: o último foco do app (o campo) continua o que valia antes.
    if (foco && foco.senha !== null && foco.senha !== undefined && !ehMenu(foco.tipo) && alvo.pid != null) this.focoEraSenha.set(alvo.pid, foco.senha === true);
    if (escreve && foco?.senha === true) throw new Recusa('R3', MSG.senha, true);
  }

  /**
   * Conferência 8 (R3): elemento redigido, clique direito, item "Colar" e soltar de arrasto. O foco das que escrevem
   * (`escreve`) fica para o `lerFoco` colado ao envio.
   */
  async conferirSenha(nome, args, alvo, escreve) {
    const senha = () => new Recusa('R3', MSG.senha, true);
    if (LEITURAS.has(nome) || nome === 'launch_app') return;
    // Elemento da última árvore: o runtime põe "[redacted]" no valor de campo de senha ou sensível.
    const elementoDaArvore = (campo) => (args[campo] === undefined || args.app === undefined ? null : this.elemento(args.app, args[campo], campo));
    const registro = elementoDaArvore('element_index');
    if (['set_value', 'type_text', 'real_type_text', 'real_paste_text'].includes(nome) && registro?.value === '[redacted]') throw senha();
    if (!escreve) await this.lerFoco(alvo, false);
    // Clique direito num campo de senha abre o menu de contexto dele.
    const direito = (nome === 'real_click' || nome === 'screen_click') && args.button === 'right';
    let noPonto = alvo.elemento ?? null;
    if (nome === 'real_click' && registro === null && numero(args.x) !== undefined && alvo.hwnd != null) {
      noPonto = (await this.pedirTela({ tool: 'alvoNoPonto', janela: alvo.hwnd, rx: numero(args.x), ry: numero(args.y) })).elemento ?? null;
    }
    if (direito && (registro?.value === '[redacted]' || noPonto?.senha === true)) throw senha();
    // Item "Colar" de menu com o último foco do app num campo de senha.
    if (['click', 'real_click', 'screen_click'].includes(nome) && this.focoEraSenha.get(alvo.pid) === true) {
      const item = registro ? { tipo: registro.controlType, nome: registro.name } : noPonto;
      if (item && ehMenu(item.tipo) && String(item.tipo ?? '').replace(/^ControlType\./, '') === 'MenuItem' && ehItemDeColar(item.nome)) throw senha();
    }
    // Soltar de arrasto num campo de senha.
    if (nome === 'screen_drag' && alvo.elementoDoDestino?.senha === true) throw senha();
    if (nome === 'real_drag') {
      const destino = elementoDaArvore('to_element_index');
      if (destino?.value === '[redacted]') throw senha();
      if (!destino && numero(args.to_x) !== undefined && alvo.hwnd != null) {
        const e = (await this.pedirTela({ tool: 'alvoNoPonto', janela: alvo.hwnd, rx: numero(args.to_x), ry: numero(args.to_y) })).elemento;
        if (e?.senha === true) throw senha();
      }
    }
  }

  /** Conferência 10: a chamada ao runtime ou ao tela.ps1, com o processo aprovado no pedido. */
  async agir(ferramenta, args, alvo, ctx) {
    const nome = ferramenta.name;
    if (ferramenta.via === 'tela') {
      const { saida } = await this.chamarTela(nome, args, alvo);
      return { saida, delivery: null };
    }
    const pedido = this.montarPedido(nome, args, alvo);
    const resposta = await this.chamarRuntime(pedido);
    if (!resposta.ok) throw new ErroDaFerramenta(String(resposta.error ?? 'erro sem mensagem do runtime'));
    if (nome === 'get_app_state' && citaCaminhoProtegido(textoDaArvore(resposta.snapshot), this.caminhos, this.env)) {
      // A árvore cita a pasta de dados do Houdini: a janela fica protegida nesta sessão (R8).
      if (alvo?.hwnd != null) this.janelasProtegidas.add(alvo.hwnd);
      const janela = inteiro(resposta.snapshot?.windowId);
      if (janela !== undefined) this.janelasProtegidas.add(janela);
      throw new Recusa('R8', MSG.caminho);
    }
    const saida = this.formatar(nome, args, resposta);
    if (args.screenshot === true && resposta.action) await this.anexarCapturaDaJanela(saida, resposta, args, alvo);
    ctx.janela = ctx.janela ?? resposta.snapshot?.windowTitle ?? null;
    return { saida, delivery: resposta.action?.delivery ?? resposta.delivery ?? null };
  }

  chamarRuntime(pedido) {
    this.conferirScripts();
    return this.runtime.chamar(pedido);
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

  montarPedido(nome, args, alvo) {
    // O runtime recebe o processo que o servidor conferiu ("pid:N"), e não a busca de novo pelo nome (Decisão 131).
    const app = alvo?.pid != null ? `pid:${alvo.pid}` : args.app;
    // M5: a moldura do ApplicationFrameHost hospeda todos os apps da Loja; sem a janela, o runtime pegaria a principal
    // dela, que pode ser outro app. Vai a janela conferida.
    const daMoldura = alvo?.moldura && alvo.hwnd != null ? alvo.hwnd : undefined;
    // noObserve: o runtime não relê a árvore depois da ação (mudança nossa no runtime.ps1, ver README).
    const comum = () => ({ app, windowId: this.janela(args) ?? daMoldura, noScreenshot: true, ...(args.return_tree === true ? {} : { noObserve: true }) });
    switch (nome) {
      case 'list_apps': return { tool: 'list_apps', noScreenshot: true };
      case 'list_windows': return { tool: 'list_windows', app, noScreenshot: true };
      case 'launch_app': return { tool: 'launch_app', app: alvo?.caminho ?? args.app, activate: false, noScreenshot: true };
      case 'get_app_state': {
        const p = { tool: 'get_app_state', app, windowId: inteiro(args.window_id) ?? daMoldura };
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
    this.conferirScripts();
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

  montarCaptura(args, alvo) {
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
    } else if (alvo?.hwnd != null) pedido.janela = alvo.hwnd;
    else if (inteiro(args.window_id) !== undefined) pedido.janela = inteiro(args.window_id);
    else if (typeof args.app === 'string' && args.app.trim()) pedido.app = args.app.trim();
    else pedido.monitor = inteiro(args.monitor) ?? 0;
    return pedido;
  }

  async chamarTela(nome, args, alvo) {
    if (nome === 'screen_capture') {
      const pedido = this.montarCaptura(args, alvo);
      const { id, r } = await this.capturar(pedido, pedido);
      return { saida: saidaDaCaptura(id, r) };
    }
    const depois = args.screenshot === true;
    const esperado = alvo?.chave ?? undefined;
    let pedido;
    let ref = null;
    switch (nome) {
      case 'screen_click': {
        ref = alvo.ref;
        pedido = {
          tool: 'clicar', ...alvo.pontoDoPedido, esperado,
          botao: args.button ?? 'left', cliques: inteiro(args.click_count) ?? 1,
          modificadores: typeof args.modifiers === 'string' && args.modifiers.trim() ? args.modifiers : undefined,
        };
        break;
      }
      case 'screen_move':
        ref = alvo.ref;
        pedido = { tool: 'mover', ...alvo.pontoDoPedido, esperado };
        break;
      case 'screen_drag':
        ref = alvo.ref;
        pedido = { tool: 'arrastar', ...this.ponto(ref, args.x, args.y), ...this.ponto(ref, args.to_x, args.to_y, '2'), esperado };
        break;
      case 'screen_scroll':
        ref = alvo.ref;
        pedido = { tool: 'rolar', ...alvo.pontoDoPedido, esperado, direcao: args.direction, quantidade: inteiro(args.amount) ?? 3 };
        break;
      case 'screen_type':
      case 'screen_key': {
        const janela = alvo.janelaDoTeclado;
        ref = this.ultimaCaptura ? this.capturas.get(this.ultimaCaptura) : null;
        pedido = nome === 'screen_type'
          ? { tool: 'digitar', janela, esperado, texto: String(args.text ?? ''), modo: args.method === 'keys' ? 'teclas' : 'colar' }
          : { tool: 'teclas', janela, esperado, teclas: String(args.keys ?? ''), repetir: inteiro(args.repeat) ?? 1 };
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
    return { saida: { content, structuredContent: { action: acao }, isError: false } };
  }

  /** screenshot: true numa ação por elemento: captura a janela da ação pelo tela.ps1 (sem árvore). */
  async anexarCapturaDaJanela(saida, resposta, args, alvo) {
    const janela = this.janela(args) ?? alvo?.hwnd;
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
  let saindo = false;
  // Ao sair, a vez do mouse volta ao app (C11); o soltar tem 2 s e não segura a saída além disso.
  const sair = () => {
    if (saindo) return;
    saindo = true;
    servidor.runtime.fechar();
    servidor.tela.fechar();
    servidor.soltarAVez().finally(() => process.exit(0));
  };
  const talvezSair = () => { if (stdinFechou && emVoo === 0) sair(); };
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
  process.on('SIGTERM', sair);
  return servidor;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) iniciar();
