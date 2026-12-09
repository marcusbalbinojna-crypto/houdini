// node --test prototipos/houdini-computer/servidor.test.mjs
// Usa o runtime-falso.mjs no lugar do runtime.ps1: nada toca no Windows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atalhoDeSistema, modificadorDeSistema } from './servidor.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));

function abrirServidor(t, envExtra = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'houdini-computer-teste-'));
  const registro = join(pasta, 'runtime-recebeu.jsonl');
  const filho = spawn(process.execPath, [join(AQUI, 'servidor.mjs')], {
    env: {
      ...process.env,
      HOUDINI_COMPUTER_MOUSE: '',
      HOUDINI_COMPUTER_SYSTEM_SHORTCUTS: '',
      ...envExtra,
      HOUDINI_COMPUTER_RUNTIME_CMD: JSON.stringify([process.execPath, join(AQUI, 'runtime-falso.mjs')]),
      // O tela.ps1 também é trocado pelo falso, gravando no mesmo registro: as recusas provam que nada chegou a nenhum dos dois.
      HOUDINI_COMPUTER_TELA_CMD: JSON.stringify([process.execPath, join(AQUI, 'runtime-falso.mjs')]),
      HOUDINI_COMPUTER_LOG_DIR: join(pasta, 'log'),
      HOUDINI_COMPUTER_TIMEOUT_MS: '5000',
      RUNTIME_FALSO_REGISTRO: registro,
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const esperando = new Map();
  createInterface({ input: filho.stdout }).on('line', (linha) => {
    const msg = JSON.parse(linha);
    esperando.get(msg.id)?.(msg);
    esperando.delete(msg.id);
  });
  let proximo = 1;
  const pedir = (method, params) => new Promise((resolve) => {
    const id = proximo++;
    esperando.set(id, resolve);
    filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const notificar = (method, params) => filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  const chamar = (name, args = {}) => pedir('tools/call', { name, arguments: args }).then((r) => r.result);
  const recebidos = () => (existsSync(registro) ? readFileSync(registro, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const log = () => {
    const dir = join(pasta, 'log');
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap((f) => readFileSync(join(dir, f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  };
  t.after(() => { filho.kill(); rmSync(pasta, { recursive: true, force: true }); });
  return { pedir, notificar, chamar, recebidos, log };
}

const textoDe = (r) => r.content.map((c) => c.text ?? '').join('\n');

test('handshake: initialize devolve capacidades de tools e a notificação não tem resposta', async (t) => {
  const s = abrirServidor(t);
  const r = await s.pedir('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '0' } });
  assert.equal(r.result.protocolVersion, '2025-06-18');
  assert.equal(r.result.serverInfo.name, 'houdini-computer');
  assert.ok(r.result.capabilities.tools);
  s.notificar('notifications/initialized');
  const ping = await s.pedir('ping');
  assert.deepEqual(ping.result, {});
  const desconhecido = await s.pedir('nao/existe');
  assert.equal(desconhecido.error.code, -32601);
});

test('tools/list traz os dois grupos', async (t) => {
  const s = abrirServidor(t);
  const r = await s.pedir('tools/list');
  const nomes = r.result.tools.map((f) => f.name);
  for (const n of ['list_apps', 'list_windows', 'get_app_state', 'click', 'set_value', 'type_text', 'scroll',
    'real_click', 'real_drag', 'real_press_key', 'real_hotkey', 'real_paste_text', 'real_type_text',
    'screen_capture', 'screen_click', 'screen_move', 'screen_drag', 'screen_scroll', 'screen_type', 'screen_key']) {
    assert.ok(nomes.includes(n), `falta ${n}`);
  }
  for (const f of r.result.tools) assert.equal(f.inputSchema.type, 'object');
});

test('repassa ao runtime com requestId e casa cada resposta com o seu pedido', async (t) => {
  const s = abrirServidor(t);
  // Duas chamadas ao mesmo tempo: a fila manda uma por vez e cada uma recebe a sua.
  const [lento, rapido] = await Promise.all([
    s.chamar('get_app_state', { app: 'devagar' }),
    s.chamar('list_apps'),
  ]);
  assert.equal(lento.isError, false);
  assert.match(textoDe(lento), /Janela de devagar/);
  assert.match(textoDe(rapido), /notepad .*pid:4242/);
  const recebidos = s.recebidos();
  assert.equal(recebidos.length, 2);
  assert.deepEqual(recebidos.map((r) => r.requestId), [1, 2]);
  assert.equal(recebidos[0].tool, 'get_app_state');
  assert.equal(recebidos[0].noScreenshot, true);

  // Ação em segundo plano usa o registro do elemento do último get_app_state e a janela dele.
  const clique = await s.chamar('click', { app: 'devagar', element_index: 1 });
  assert.equal(clique.isError, false);
  assert.equal(clique.structuredContent.action.delivery, 'background');
  const op = s.recebidos()[2];
  assert.equal(op.tool, 'click');
  assert.deepEqual(op.element, { index: 1, runtimeId: [42, 1], name: 'OK' });
  assert.equal(op.windowId, 777);
  assert.equal(op.restoreWindow, undefined);
});

test('resposta com requestId errado vira erro e derruba o canal', async (t) => {
  const s = abrirServidor(t);
  const r = await s.chamar('list_windows', { app: 'requestId-errado' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /não casou/);
  // O próximo pedido abre um runtime novo e funciona.
  const depois = await s.chamar('list_apps');
  assert.equal(depois.isError, false);
});

test('sem a liberação, o grupo de mouse real é recusado e nada chega ao runtime', async (t) => {
  const s = abrirServidor(t);
  await s.chamar('get_app_state', { app: 'notepad' }); // abre o runtime e guarda a árvore
  await s.chamar('screen_capture', {}); // abre o tela falso e guarda a captura
  const antes = s.recebidos().length;
  const chamadas = [
    ['real_click', { app: 'notepad', x: 10, y: 10 }],
    ['real_click', { app: 'notepad', element_index: 1, button: 'right' }],
    ['real_drag', { app: 'notepad', from_x: 1, from_y: 1, to_x: 5, to_y: 5 }],
    ['real_press_key', { app: 'notepad', key: 'enter' }],
    ['real_hotkey', { app: 'notepad', keys: 'ctrl+a' }],
    ['real_paste_text', { app: 'notepad', text: 'oi' }],
    ['real_type_text', { app: 'notepad', text: 'oi' }],
    ['screen_click', { x: 10, y: 10 }],
    ['screen_click', { x: 10, y: 10, button: 'right', click_count: 2 }],
    ['screen_move', { x: 10, y: 10 }],
    ['screen_drag', { x: 1, y: 1, to_x: 5, to_y: 5 }],
    ['screen_scroll', { x: 10, y: 10, direction: 'down' }],
    ['screen_type', { text: 'oi', window_id: 555 }],
    ['screen_key', { keys: 'enter', window_id: 555 }],
  ];
  for (const [nome, args] of chamadas) {
    const r = await s.chamar(nome, args);
    assert.equal(r.isError, true, nome);
    assert.match(textoDe(r), /HOUDINI_COMPUTER_MOUSE=1/);
    assert.match(textoDe(r), /Nada foi enviado/);
  }
  assert.equal(s.recebidos().length, antes, 'o runtime falso recebeu algo do grupo real');
  const recusas = s.log().filter((l) => l.resultado === 'recusado');
  assert.equal(recusas.length, chamadas.length);
});

test('com a liberação, o grupo real vai ao runtime com restoreWindow', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1' });
  const r = await s.chamar('real_click', { app: 'notepad', x: 30, y: 40, click_count: 2 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.action.delivery, 'foreground');
  const op = s.recebidos().at(-1);
  assert.equal(op.tool, 'click');
  assert.equal(op.restoreWindow, true);
  assert.equal(op.x, 30);
  assert.equal(op.click_count, 2);
  const h = await s.chamar('real_hotkey', { app: 'notepad', keys: 'ctrl+a' });
  assert.equal(h.isError, false);
  assert.equal(s.recebidos().at(-1).key, 'ctrl+a');
  const linha = s.log().find((l) => l.ferramenta === 'real_click');
  assert.equal(linha.resultado, 'ok');
  assert.equal(linha.delivery, 'foreground');
});

test('atalho de sistema é recusado mesmo com o mouse liberado', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1' });
  for (const [nome, args] of [
    ['real_hotkey', { app: 'notepad', keys: 'alt+f4' }],
    ['real_hotkey', { app: 'notepad', keys: 'Win+R' }],
    ['real_hotkey', { app: 'notepad', keys: 'ctrl+alt+del' }],
    ['real_hotkey', { app: 'notepad', keys: 'Ctrl + Shift + Esc' }],
    ['real_press_key', { app: 'notepad', key: 'lwin' }],
    ['real_hotkey', { app: 'notepad', keys: 'alt+space' }],
    ['real_press_key', { app: 'notepad', key: 'Alt + Space' }],
    ['screen_key', { keys: 'alt+f4', window_id: 555 }],
    ['screen_key', { keys: 'win+r', window_id: 555 }],
    ['screen_key', { keys: 'ctrl+shift+esc', window_id: 555 }],
    ['screen_key', { keys: 'alt+tab', window_id: 555 }],
  ]) {
    const r = await s.chamar(nome, args);
    assert.equal(r.isError, true, JSON.stringify(args));
    assert.match(textoDe(r), /atalho de sistema/);
  }
  assert.equal(s.recebidos().length, 0);
});

test('real_click com a tecla Windows nos modifiers é recusado mesmo com o mouse liberado', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1' });
  for (const modifiers of ['win', 'ctrl+meta', 'Super', 'shift + cmd', 'command', 'lwin', 'RWin']) {
    const r = await s.chamar('real_click', { app: 'notepad', x: 10, y: 10, modifiers });
    assert.equal(r.isError, true, modifiers);
    assert.match(textoDe(r), /atalho de sistema/);
    assert.match(textoDe(r), /Nada foi enviado/);
    const t = await s.chamar('screen_click', { x: 10, y: 10, modifiers });
    assert.equal(t.isError, true, `screen_click ${modifiers}`);
    assert.match(textoDe(t), /atalho de sistema/);
    assert.match(textoDe(t), /Nada foi enviado/);
  }
  assert.equal(s.recebidos().length, 0);
  // Modificadores comuns seguem passando.
  const ok = await s.chamar('real_click', { app: 'notepad', x: 10, y: 10, modifiers: 'ctrl+shift' });
  assert.equal(ok.isError, false);
  assert.equal(s.recebidos().length, 1);
  assert.equal(s.recebidos()[0].modifiers, 'ctrl+shift');
});

test('a segunda liberação deixa passar a tecla Windows nos modifiers do clique', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1', HOUDINI_COMPUTER_SYSTEM_SHORTCUTS: '1' });
  const r = await s.chamar('real_click', { app: 'notepad', x: 10, y: 10, modifiers: 'win' });
  assert.equal(r.isError, false);
  assert.equal(s.recebidos().length, 1);
});

test('a segunda liberação deixa passar o atalho de sistema', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1', HOUDINI_COMPUTER_SYSTEM_SHORTCUTS: '1' });
  const r = await s.chamar('real_hotkey', { app: 'notepad', keys: 'alt+f4' });
  assert.equal(r.isError, false);
  assert.equal(s.recebidos().length, 1);
});

test('a segunda liberação sozinha não vale', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_SYSTEM_SHORTCUTS: '1' });
  const r = await s.chamar('real_hotkey', { app: 'notepad', keys: 'ctrl+a' });
  assert.equal(r.isError, true);
  assert.equal(s.recebidos().length, 0);
});

test('quando o runtime morre, a chamada pendente vira erro e a próxima reabre', async (t) => {
  const s = abrirServidor(t);
  const r = await s.chamar('get_app_state', { app: 'morrer' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /runtime encerrou/);
  const depois = await s.chamar('list_apps');
  assert.equal(depois.isError, false);
  assert.ok(s.log().some((l) => l.ferramenta === 'get_app_state' && l.resultado === 'erro'));
});

test('ação por elemento sem get_app_state antes é recusada sem ir ao runtime', async (t) => {
  const s = abrirServidor(t);
  const r = await s.chamar('set_value', { app: 'notepad', element_index: 2, value: 'x' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /get_app_state/);
  const sem = await s.chamar('click', { app: 'notepad' });
  assert.equal(sem.isError, true);
  assert.equal(s.recebidos().length, 0);
});

test('atalhoDeSistema reconhece as combinações proibidas e deixa as comuns', () => {
  for (const proibido of ['alt+f4', 'ALT + F4', 'win+l', 'meta+d', 'super', 'ctrl+alt+delete', 'ctrl+alt+del', 'ctrl+shift+escape', 'alt+tab', 'ctrl+esc', 'sleep', 'alt+space', 'Alt+Spacebar']) {
    assert.ok(atalhoDeSistema(proibido), proibido);
  }
  for (const comum of ['ctrl+a', 'ctrl+c', 'ctrl+v', 'enter', 'f2', 'ctrl+shift+n', 'ctrl++', 'alt+f', 'space', 'ctrl+space']) {
    assert.equal(atalhoDeSistema(comum), null, comum);
  }
});

test('modificadorDeSistema acha a tecla Windows em qualquer apelido', () => {
  for (const m of ['win', 'ctrl+meta', 'super', 'cmd', 'command', 'lwin', 'rwin', 'shift + Windows']) {
    assert.ok(modificadorDeSistema(m), m);
  }
  for (const m of [undefined, '', 'ctrl', 'shift', 'alt', 'ctrl+shift+alt']) {
    assert.equal(modificadorDeSistema(m), null, String(m));
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Modo captura (tela.ps1)

test('screen_capture devolve imagem, capture_id e escala, sem liberação de mouse', async (t) => {
  const s = abrirServidor(t);
  const r = await s.chamar('screen_capture', { monitor: 0 });
  assert.equal(r.isError, false, textoDe(r));
  assert.equal(r.content.find((c) => c.type === 'image')?.mimeType, 'image/jpeg');
  assert.equal(r.structuredContent.capture_id, 'c1');
  assert.match(textoDe(r), /Imagem 1000x500 · escala 0\.5 \(1 px da imagem = 2 px da tela\)/);
  const op = s.recebidos().at(-1);
  assert.equal(op.tool, 'capturar');
  assert.equal(op.monitor, 0);
});

test('screen_click converte x,y da imagem para pixels de tela (captura de tela)', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1' });
  await s.chamar('screen_capture', {});
  const r = await s.chamar('screen_click', { x: 200, y: 100, button: 'right', click_count: 2, modifiers: 'ctrl' });
  assert.equal(r.isError, false, textoDe(r));
  const op = s.recebidos().at(-1);
  assert.equal(op.tool, 'clicar');
  // origem (100,50) + (200,100) / 0,5
  assert.equal(op.x, 500);
  assert.equal(op.y, 250);
  assert.equal(op.janela, undefined);
  assert.equal(op.botao, 'right');
  assert.equal(op.cliques, 2);
  assert.equal(op.modificadores, 'ctrl');
  assert.equal(r.structuredContent.action.alvo.hwnd, 555);
  assert.ok(!r.content.some((c) => c.type === 'image'), 'sem screenshot pedido, a ação não devolve imagem');
  const linha = s.log().find((l) => l.ferramenta === 'screen_click');
  assert.equal(linha.resultado, 'ok');
  assert.equal(linha.grupo, 'real');
});

test('captura de janela: o clique vai relativo à janela, e capture_id escolhe a captura', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1' });
  await s.chamar('screen_capture', { window_id: 321 }); // c1: janela
  await s.chamar('screen_capture', {}); // c2: tela
  await s.chamar('screen_click', { x: 40, y: 60, capture_id: 'c1' });
  const op = s.recebidos().at(-1);
  assert.equal(op.janela, 321);
  assert.equal(op.rx, 40);
  assert.equal(op.ry, 60);
  assert.equal(op.x, undefined);
  await s.chamar('screen_drag', { x: 10, y: 10, to_x: 30, to_y: 20 }); // última = c2 (tela)
  const drag = s.recebidos().at(-1);
  assert.equal(drag.tool, 'arrastar');
  assert.deepEqual([drag.x, drag.y, drag.x2, drag.y2], [120, 70, 160, 90]);
});

test('screen_* sem captura, com ponto fora da imagem ou capture_id inexistente não manda nada', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1' });
  const sem = await s.chamar('screen_click', { x: 1, y: 1 });
  assert.equal(sem.isError, true);
  assert.match(textoDe(sem), /screen_capture antes/);
  await s.chamar('screen_capture', {});
  const antes = s.recebidos().length;
  for (const args of [{ x: 1000, y: 10 }, { x: 10, y: 500 }, { x: -1, y: 3 }, { x: 5, y: 5, capture_id: 'c99' }]) {
    const r = await s.chamar('screen_click', args);
    assert.equal(r.isError, true, JSON.stringify(args));
    assert.match(textoDe(r), /Nada foi enviado/);
  }
  assert.equal(s.recebidos().length, antes);
});

test('screen_type e screen_key usam a janela do último screen_click; sem alvo, não mandam nada', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1' });
  const sem = await s.chamar('screen_type', { text: 'oi' });
  assert.equal(sem.isError, true);
  assert.match(textoDe(sem), /janela alvo/);
  assert.equal(s.recebidos().length, 0);
  await s.chamar('screen_capture', {});
  await s.chamar('screen_click', { x: 10, y: 10 }); // o falso devolve alvo hwnd 555
  await s.chamar('screen_type', { text: 'olá\nmundo' });
  const digitar = s.recebidos().at(-1);
  assert.equal(digitar.tool, 'digitar');
  assert.equal(digitar.janela, 555);
  assert.equal(digitar.texto, 'olá\nmundo');
  assert.equal(digitar.modo, 'colar', 'colar pela área de transferência é o padrão');
  await s.chamar('screen_type', { text: 'abc', method: 'keys' });
  assert.equal(s.recebidos().at(-1).modo, 'teclas');
  await s.chamar('screen_key', { keys: 'ctrl+a', repeat: 2, window_id: 777 });
  const teclas = s.recebidos().at(-1);
  assert.deepEqual([teclas.tool, teclas.janela, teclas.teclas, teclas.repetir], ['teclas', 777, 'ctrl+a', 2]);
});

test('screenshot: true numa ação de tela devolve a captura nova do mesmo alvo', async (t) => {
  const s = abrirServidor(t, { HOUDINI_COMPUTER_MOUSE: '1' });
  await s.chamar('screen_capture', { monitor: 1 });
  const r = await s.chamar('screen_click', { x: 10, y: 10, screenshot: true, wait_ms: 0 });
  assert.equal(r.isError, false);
  assert.ok(r.content.some((c) => c.type === 'image'));
  assert.match(textoDe(r), /Captura c2/);
  const ops = s.recebidos().map((o) => o.tool);
  assert.deepEqual(ops, ['capturar', 'clicar', 'capturar']);
  assert.equal(s.recebidos().at(-1).monitor, 1);
});

test('ações por elemento são leves: sem árvore por padrão, com árvore só quando pedida', async (t) => {
  const s = abrirServidor(t);
  await s.chamar('get_app_state', { app: 'notepad' });
  const leve = await s.chamar('click', { app: 'notepad', element_index: 1 });
  assert.equal(leve.isError, false);
  assert.equal(s.recebidos().at(-1).noObserve, true);
  assert.doesNotMatch(textoDe(leve), /botão OK/);
  assert.match(textoDe(leve), /Árvore não relida/);
  assert.equal(leve.structuredContent.action.delivery, 'background');
  // Os índices continuam valendo depois da ação leve.
  const outra = await s.chamar('set_value', { app: 'notepad', element_index: 2, value: 'x' });
  assert.equal(outra.isError, false);
  const cheia = await s.chamar('click', { app: 'notepad', element_index: 1, return_tree: true });
  assert.equal(s.recebidos().at(-1).noObserve, undefined);
  assert.match(textoDe(cheia), /botão OK/);
});

test('screenshot: true numa ação por elemento captura a janela pelo tela.ps1, sem árvore', async (t) => {
  const s = abrirServidor(t);
  await s.chamar('get_app_state', { app: 'notepad' });
  const r = await s.chamar('click', { app: 'notepad', element_index: 1, screenshot: true });
  assert.equal(r.isError, false);
  assert.ok(r.content.some((c) => c.type === 'image'));
  const op = s.recebidos().at(-1);
  assert.equal(op.tool, 'capturar');
  assert.equal(op.janela, 777);
});
