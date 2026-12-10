// node --test app/scripts/houdini-computer/servidor.test.mjs
// Usa o runtime-falso.mjs no lugar do runtime.ps1 e do tela.ps1, e um canal falso no lugar do app: nada toca no
// Windows. O "mundo" do runtime falso (foco, área de transferência, alvo no ponto) muda entre as chamadas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { comandoPadrao, comandoTela, vistaDoEstado, vistaMaisRestrita } from './servidor.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const TERMINAL = 'T-0a1b2c3d';
/** Pedidos de conferência ao tela.ps1: não mandam entrada nenhuma. O resto é ação ou leitura que chegou ao runtime. */
const CONFERENCIAS = new Set(['sessao', 'resolver', 'processoDoApp', 'alvoNoPonto', 'focoEhSenha', 'areaDeTransferencia', 'quietude']);
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const pausa = (ms) => new Promise((r) => { setTimeout(r, ms); });

const estadoCom = (m = {}) => ({
  v: 1, pararTudo: false, parados: [], atalhos: [],
  semprePermitidos: ['notepad', 'alvo', 'devagar', 'morrer', 'requestid-errado', 'bloqueado'].map((executavel) => ({ executavel, nome: executavel })),
  ...m,
});

async function abrirServidor(t, opcoes = {}) {
  const { estado = estadoCom(), mundo = {}, env = {}, semCanal = false, pastaDoServidor = AQUI } = opcoes;
  const pasta = mkdtempSync(join(tmpdir(), 'houdini-computer-teste-'));
  const dados = join(pasta, 'dados-do-app', 'computer');
  mkdirSync(dados, { recursive: true });
  const arquivoDoEstado = join(dados, 'estado.json');
  let hashDoApp = null;
  /** Grava o estado.json; `peloApp: false` é a escrita de fora (um Set-Content), que o app não confirma. */
  const gravarEstado = async (obj, { peloApp = true } = {}) => {
    const bruto = JSON.stringify(obj);
    writeFileSync(arquivoDoEstado, bruto);
    if (peloApp) hashDoApp = sha256(bruto);
    await pausa(5); // o servidor relê pelo mtime
  };
  if (estado) await gravarEstado(estado);
  const arquivoDoMundo = join(pasta, 'mundo.json');
  const mudarMundo = (m) => writeFileSync(arquivoDoMundo, JSON.stringify(m));
  mudarMundo(mundo);
  const registro = join(pasta, 'runtime-recebeu.jsonl');

  // Canal falso: responde ao "estado" com o hash do último estado.json gravado pelo app e guarda as linhas de ação. O
  // `app` responde aos outros pedidos do computer use (o teste troca): sem cartão, "negado"; a vez, sempre concedida.
  // `fechado`: o motivo com que o serviço responde sem o app (C13).
  const canal = {
    mensagens: [],
    linhas: [],
    fechado: null,
    app: (msg) => {
      if (msg.pedido === 'aprovar') return { decisao: 'negado', aprovados: [] };
      if (msg.pedido === 'vez') return { vez: 'concedida' };
      if (msg.pedido === 'soltar') return { ok: true };
      return undefined;
    },
  };
  const caminhoDoCanal = `\\\\.\\pipe\\houdini-computer-teste-${randomBytes(6).toString('hex')}`;
  let servidorDoCanal = null;
  if (!semCanal) {
    servidorDoCanal = net.createServer((socket) => {
      let resto = '';
      let tratada = false;
      socket.setEncoding('utf8');
      socket.on('error', () => {});
      socket.on('data', (pedaco) => {
        if (tratada) return;
        resto += pedaco;
        const fim = resto.indexOf('\n');
        if (fim < 0) return;
        tratada = true;
        const msg = JSON.parse(resto.slice(0, fim));
        msg.recebidaEm = Date.now();
        canal.mensagens.push(msg);
        if (msg.tipo === 'gancho') {
          canal.linhas.push(msg.evento?.linha);
          socket.end(JSON.stringify({ ok: true }));
        } else if (msg.tipo === 'worker' && msg.comando === 'computer' && canal.fechado) {
          socket.end(JSON.stringify({ ok: false, motivo: canal.fechado }));
        } else if (msg.tipo === 'worker' && msg.comando === 'computer' && msg.pedido === 'estado') {
          socket.end(JSON.stringify({ ok: true, resultado: { hash: hashDoApp } }));
        } else {
          const resultado = msg.tipo === 'worker' && msg.comando === 'computer' ? canal.app(msg) : undefined;
          socket.end(JSON.stringify(resultado === undefined ? { ok: false, motivo: 'pedido desconhecido' } : { ok: true, resultado }));
        }
      });
    });
    await new Promise((r) => servidorDoCanal.listen(caminhoDoCanal, r));
  }

  const envDoFilho = {
    ...process.env,
    ORQ_APP_CANAL: semCanal ? '' : caminhoDoCanal,
    ORQ_APP_TERMINAL: semCanal ? '' : TERMINAL,
    ORQ_APP_FICHA: semCanal ? '' : 'ficha-do-teste',
    ORQ_APP_PAPEL: 'conversa',
    ORQ_APP_PROTEGIDOS: '',
    HOUDINI_COMPUTER_DADOS: semCanal ? '' : dados,
    HOUDINI_COMPUTER_APP_EXE: 'C:\\Programas\\Houdini\\Houdini.exe',
    ...env,
    HOUDINI_COMPUTER_RUNTIME_CMD: JSON.stringify([process.execPath, join(AQUI, 'runtime-falso.mjs')]),
    // O tela.ps1 também é trocado pelo falso, gravando no mesmo registro: as recusas provam que nada chegou a nenhum dos dois.
    HOUDINI_COMPUTER_TELA_CMD: JSON.stringify([process.execPath, join(AQUI, 'runtime-falso.mjs')]),
    HOUDINI_COMPUTER_TIMEOUT_MS: '5000',
    RUNTIME_FALSO_REGISTRO: registro,
    RUNTIME_FALSO_MUNDO: arquivoDoMundo,
  };
  const filho = spawn(process.execPath, [join(pastaDoServidor, 'servidor.mjs')], { env: envDoFilho, stdio: ['pipe', 'pipe', 'inherit'] });
  const saiu = new Promise((r) => filho.once('exit', r));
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
  /** Só o que chegou ao runtime ou ao tela.ps1 como ação ou leitura (sem as conferências). */
  const acoes = () => recebidos().filter((r) => !CONFERENCIAS.has(r.tool));
  const arquivoDasAcoes = join(dados, 'acoes', `${TERMINAL}.jsonl`);
  const jsonl = () => (existsSync(arquivoDasAcoes) ? readFileSync(arquivoDasAcoes, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const encerrar = async () => {
    if (filho.exitCode === null && filho.signalCode === null) filho.kill();
    await saiu;
  };
  t.after(async () => {
    await encerrar();
    servidorDoCanal?.close();
    try { rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }); } catch { /* o Windows às vezes segura a pasta por um instante */ }
  });
  const fecharEntrada = () => filho.stdin.end();
  return { pedir, notificar, chamar, recebidos, acoes, jsonl, canal, gravarEstado, mudarMundo, dados, encerrar, envDoFilho, fecharEntrada, saiu };
}

const textoDe = (r) => r.content.map((c) => c.text ?? '').join('\n');
const ultimaLinha = (s) => s.jsonl().at(-1);

// ---------------------------------------------------------------------------------------------------------------
// Protocolo e instrução

test('handshake: initialize devolve capacidades de tools e a notificação não tem resposta', async (t) => {
  const s = await abrirServidor(t);
  const r = await s.pedir('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '0' } });
  assert.equal(r.result.protocolVersion, '2025-06-18');
  assert.equal(r.result.serverInfo.name, 'houdini-computer');
  assert.ok(r.result.capabilities.tools);
  s.notificar('notifications/initialized');
  assert.deepEqual((await s.pedir('ping')).result, {});
  assert.equal((await s.pedir('nao/existe')).error.code, -32601);
});

test('instrução por papel (Decisão 149): a Tarefa conta o pedido salvo como explícito; as outras, não', async (t) => {
  const instrucao = async (papel) => {
    const s = await abrirServidor(t, { env: { ORQ_APP_PAPEL: papel } });
    return (await s.pedir('initialize', { protocolVersion: '2025-06-18' })).result.instructions;
  };
  const tarefa = await instrucao('tarefa');
  assert.match(tarefa, /O pedido da Tarefa foi escrito e salvo pelo Marcus e é o pedido explícito/);
  assert.doesNotMatch(tarefa, /sem pedido explícito da pessoa/);
  assert.match(tarefa, /Nunca digite senha/);
  for (const papel of ['conversa', 'worker', '']) {
    const outra = await instrucao(papel);
    assert.match(outra, /sem pedido explícito da pessoa nesta conversa/);
    assert.doesNotMatch(outra, /O pedido da Tarefa/);
    assert.match(outra, /Nunca digite senha/);
  }
});

test('tools/list traz os dois grupos', async (t) => {
  const s = await abrirServidor(t);
  const nomes = (await s.pedir('tools/list')).result.tools.map((f) => f.name);
  for (const n of ['list_apps', 'list_windows', 'get_app_state', 'launch_app', 'click', 'set_value', 'type_text', 'scroll',
    'real_click', 'real_drag', 'real_press_key', 'real_hotkey', 'real_paste_text', 'real_type_text',
    'screen_capture', 'screen_click', 'screen_move', 'screen_drag', 'screen_scroll', 'screen_type', 'screen_key']) {
    assert.ok(nomes.includes(n), `falta ${n}`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// C3, C4, C8: grupo real, canal e registro

test('C3: o grupo real responde sem variável de liberação; HOUDINI_COMPUTER_MOUSE é ignorada', async (t) => {
  for (const valor of [undefined, '0', '']) {
    const s = await abrirServidor(t, { env: valor === undefined ? {} : { HOUDINI_COMPUTER_MOUSE: valor, HOUDINI_COMPUTER_SYSTEM_SHORTCUTS: '1' } });
    const r = await s.chamar('real_click', { app: 'notepad', x: 10, y: 20 });
    assert.equal(r.isError, false, textoDe(r));
    const op = s.acoes().at(-1);
    assert.equal(op.tool, 'click');
    assert.equal(op.restoreWindow, true);
    // O runtime recebe o processo conferido, não a busca pelo nome de novo.
    assert.equal(op.app, 'pid:4242');
    // A segunda liberação do protótipo também não vale mais: atalho de sistema segue recusado.
    const atalho = await s.chamar('real_hotkey', { app: 'notepad', keys: 'alt+f4' });
    assert.equal(atalho.isError, true);
  }
});

test('fora do app, sem canal: ação com alvo é recusada; list_apps e a captura do monitor passam', async (t) => {
  const s = await abrirServidor(t, { semCanal: true });
  const r = await s.chamar('get_app_state', { app: 'notepad' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /computer use só em sessão aberta pelo Houdini/);
  assert.equal(s.recebidos().length, 0);
  assert.equal((await s.chamar('list_apps')).isError, false);
  assert.equal((await s.chamar('screen_capture', {})).isError, false);
});

test('C4 e C8: cada chamada e cada recusa viram linha no JSONL e no canal, com ficha e terminal; sem imagem', async (t) => {
  const s = await abrirServidor(t);
  await s.chamar('get_app_state', { app: 'notepad' });
  await s.chamar('screen_capture', {});
  await s.chamar('get_app_state', { app: 'cmd' });
  await pausa(200);
  const linhas = s.jsonl();
  assert.deepEqual(linhas.map((l) => [l.n, l.ferramenta, l.resultado]), [[1, 'get_app_state', 'ok'], [2, 'screen_capture', 'ok'], [3, 'get_app_state', 'recusado']]);
  assert.equal(linhas[2].trava, 'R2');
  for (const l of linhas) {
    assert.equal(l.sessao, TERMINAL);
    for (const campo of ['ts', 'ferramenta', 'app', 'janela', 'args', 'resultado', 'trava', 'delivery', 'ms']) assert.ok(campo in l, `${campo} em ${JSON.stringify(l)}`);
    assert.doesNotMatch(JSON.stringify(l), /aW1hZ2Vt/, 'a captura nunca vai ao registro');
  }
  assert.equal(linhas[0].app, 'notepad');
  // As mesmas linhas pelo canal, como gancho HoudiniComputer, cada mensagem com a ficha e o terminal.
  assert.deepEqual(s.canal.linhas.map((l) => l.n), [1, 2, 3]);
  for (const m of s.canal.mensagens) {
    assert.equal(m.terminal, TERMINAL);
    assert.equal(m.ficha, 'ficha-do-teste');
  }
  assert.ok(s.canal.mensagens.some((m) => m.tipo === 'gancho' && m.evento.hook_event_name === 'HoudiniComputer'));
  assert.ok(s.canal.mensagens.some((m) => m.tipo === 'worker' && m.comando === 'computer' && m.pedido === 'estado'));
});

test('C8: a retomada abre outro servidor e o n continua do JSONL', async (t) => {
  const s = await abrirServidor(t);
  await s.chamar('list_apps');
  await s.chamar('list_apps');
  await s.encerrar();
  // Outro servidor na mesma pasta de dados, no mesmo terminal e com o mesmo canal (a sessão retomada).
  const outro = spawn(process.execPath, [join(AQUI, 'servidor.mjs')], { env: s.envDoFilho, stdio: ['pipe', 'pipe', 'inherit'] });
  const outroSaiu = new Promise((r) => outro.once('exit', r));
  t.after(async () => { outro.kill(); await outroSaiu; });
  const resposta = new Promise((r) => createInterface({ input: outro.stdout }).once('line', r));
  outro.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_apps', arguments: {} } })}\n`);
  await resposta;
  assert.deepEqual(s.jsonl().map((l) => l.n), [1, 2, 3]);
});

test('C8: texto de campo sensível vai como [redacted] no registro', async (t) => {
  const s = await abrirServidor(t, { mundo: { foco: { senha: true, tipo: 'Edit' } } });
  await s.chamar('real_type_text', { app: 'notepad', text: 'minha-senha-123' });
  const l = ultimaLinha(s);
  assert.equal(l.resultado, 'recusado');
  assert.equal(l.trava, 'R3');
  assert.equal(l.args.text, '[redacted]');
  assert.doesNotMatch(readFileSync(join(s.dados, 'acoes', `${TERMINAL}.jsonl`), 'utf8'), /minha-senha-123/);
});

// ---------------------------------------------------------------------------------------------------------------
// C10: Parar e a catraca do estado.json (Decisão 147)

test('C10: parado recusa com "parado pelo Marcus" e nada chega ao runtime; retomado pelo app, volta', async (t) => {
  const s = await abrirServidor(t, { estado: estadoCom({ parados: [TERMINAL] }) });
  const r = await s.chamar('get_app_state', { app: 'notepad' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /parado pelo Marcus/);
  assert.equal(ultimaLinha(s).trava, 'C10');
  assert.equal(s.acoes().length, 0);
  await s.gravarEstado(estadoCom());
  const depois = await s.chamar('get_app_state', { app: 'notepad' });
  assert.equal(depois.isError, false, textoDe(depois));
});

test('C10: parados esvaziado por fora, sem o hash do app, continua parado e registra "estado mudado fora do Houdini"', async (t) => {
  const s = await abrirServidor(t, { estado: estadoCom({ parados: [TERMINAL] }) });
  assert.equal((await s.chamar('list_apps')).isError, true);
  await s.gravarEstado(estadoCom(), { peloApp: false });
  const r = await s.chamar('list_apps');
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /parado pelo Marcus/);
  assert.ok(s.jsonl().some((l) => l.trava === 'C10' && /estado mudado fora do Houdini/.test(l.motivo)));
  // Não pergunta de novo pelo mesmo mtime: uma linha só.
  await s.chamar('list_apps');
  assert.equal(s.jsonl().filter((l) => /estado mudado fora/.test(l.motivo ?? '')).length, 1);
  assert.equal(s.acoes().length, 0);
});

test('C10: pararTudo posto por fora vale na hora (só aperta)', async (t) => {
  const s = await abrirServidor(t);
  assert.equal((await s.chamar('list_apps')).isError, false);
  await s.gravarEstado(estadoCom({ pararTudo: true }), { peloApp: false });
  const r = await s.chamar('list_apps');
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /parado pelo Marcus/);
  assert.equal(s.acoes().length, 1);
});

test('C10: estado.json ilegível fica parado (falha fechada)', async (t) => {
  const s = await abrirServidor(t);
  writeFileSync(join(s.dados, 'estado.json'), '{ quebrado');
  const r = await s.chamar('list_apps');
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /parado pelo Marcus/);
  assert.ok(s.jsonl().some((l) => /ilegível/.test(l.motivo ?? '')));
});

test('C10 e C2: tela.ps1 mudado depois da subida, a próxima ação é recusada e nada vai ao runtime falso', async (t) => {
  // Cópia da pasta, como a materializada: o teste pode editar o tela.ps1 dela.
  const pasta = mkdtempSync(join(tmpdir(), 'houdini-computer-copia-'));
  // O runtime-falso.mjs vai junto: sem ele ao lado, o servidor ignora a troca do runtime (M2).
  for (const f of ['servidor.mjs', 'travas.mjs', 'canalDoApp.mjs', 'runtime.ps1', 'tela.ps1', 'runtime-falso.mjs']) copyFileSync(join(AQUI, f), join(pasta, f));
  const s = await abrirServidor(t, { pastaDoServidor: pasta });
  t.after(async () => {
    await s.encerrar();
    try { rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }); } catch { /* idem */ }
  });
  assert.equal((await s.chamar('get_app_state', { app: 'notepad' })).isError, false);
  const antes = s.recebidos().length;
  writeFileSync(join(pasta, 'tela.ps1'), `${readFileSync(join(pasta, 'tela.ps1'), 'utf8')}\n# editado\n`);
  const r = await s.chamar('get_app_state', { app: 'notepad' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /a cópia do computer use foi alterada; reabra a sessão/);
  assert.equal(ultimaLinha(s).trava, 'C10');
  assert.equal(s.recebidos().length, antes);
});

test('M2: a troca do runtime e do tela.ps1 pelo ambiente só vale com o runtime-falso.mjs ao lado; a cópia do app não o leva', () => {
  const env = { HOUDINI_COMPUTER_RUNTIME_CMD: JSON.stringify(['node', 'do-agente.mjs']), HOUDINI_COMPUTER_TELA_CMD: JSON.stringify(['node', 'do-agente.mjs']) };
  // A cópia do app: só os cinco arquivos (um `setx` do agente não troca a identidade do alvo nem o foco de senha).
  const copia = mkdtempSync(join(tmpdir(), 'houdini-computer-copia-'));
  try {
    for (const f of ['servidor.mjs', 'travas.mjs', 'canalDoApp.mjs', 'runtime.ps1', 'tela.ps1']) copyFileSync(join(AQUI, f), join(copia, f));
    for (const [cmd, script] of [[comandoPadrao(env, copia), 'runtime.ps1'], [comandoTela(env, copia), 'tela.ps1']]) {
      assert.equal(cmd[0], 'powershell.exe');
      assert.equal(cmd.at(-2), join(copia, script));
      assert.ok(!cmd.includes('do-agente.mjs'));
    }
  } finally {
    rmSync(copia, { recursive: true, force: true });
  }
  // Na pasta dos testes, com o falso ao lado, a troca vale.
  assert.deepEqual(comandoPadrao(env), ['node', 'do-agente.mjs']);
  assert.deepEqual(comandoTela(env), ['node', 'do-agente.mjs']);
});

test('vistaDoEstado e vistaMaisRestrita: a catraca junta o lado mais restrito', () => {
  const a = vistaDoEstado(estadoCom({ atalhos: [TERMINAL] }), TERMINAL);
  const b = vistaDoEstado(estadoCom({ parados: [TERMINAL], semprePermitidos: [{ executavel: 'notepad' }, { executavel: 'excel' }] }), TERMINAL);
  const r = vistaMaisRestrita(a, b);
  assert.equal(r.parado, true);
  assert.equal(r.atalhos, false);
  assert.deepEqual([...r.sempre.keys()], ['notepad']);
  // Entrada negada ou protegida no semprePermitidos nunca vale.
  const negados = vistaDoEstado(estadoCom({ semprePermitidos: [{ executavel: 'cmd' }, { executavel: 'houdini' }, { executavel: 'calc' }] }), TERMINAL);
  assert.deepEqual([...negados.sempre.keys()], ['calc']);
  assert.equal(vistaDoEstado({ v: 2 }, TERMINAL), null);
});

// ---------------------------------------------------------------------------------------------------------------
// R1: só o "Sempre permitir" (U1)

test('C6: app em "Sempre permitir" responde sem pedir aprovação ao app', async (t) => {
  const s = await abrirServidor(t);
  assert.equal((await s.chamar('get_app_state', { app: 'notepad' })).isError, false);
  assert.ok(!s.canal.mensagens.some((m) => m.pedido === 'aprovar'));
});

test('R1 e T11: na Tarefa, o "Sempre permitir" não conta; vale a lista da programada, que o app responde', async (t) => {
  const s = await abrirServidor(t, { env: { ORQ_APP_PAPEL: 'tarefa' } });
  s.canal.app = (msg) => (msg.pedido === 'aprovar' ? { decisao: 'fora-da-lista', aprovados: ['alvo'] } : { vez: 'concedida' });
  const r = await s.chamar('get_app_state', { app: 'notepad' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /não está na lista de apps desta tarefa/);
  assert.equal(ultimaLinha(s).trava, 'R1');
  // O que veio na lista da programada passa sem perguntar de novo.
  assert.equal((await s.chamar('get_app_state', { app: 'alvo' })).isError, false);
  assert.equal(s.canal.mensagens.filter((m) => m.pedido === 'aprovar').length, 1);
});

test('R1: alvo negado pelo Marcus é recusado e nada chega ao runtime; a captura do monitor inteiro passa', async (t) => {
  const s = await abrirServidor(t);
  const r = await s.chamar('get_app_state', { app: 'excel' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /o Marcus negou excel/);
  assert.equal(ultimaLinha(s).trava, 'R1');
  assert.equal(s.acoes().length, 0);
  assert.equal((await s.chamar('screen_capture', { monitor: 0 })).isError, false);
});

test('C6: "Sempre permitir" novo escrito por fora, sem o hash do app, não vale', async (t) => {
  const s = await abrirServidor(t);
  assert.equal((await s.chamar('get_app_state', { app: 'excel' })).isError, true);
  const comExcel = estadoCom();
  comExcel.semprePermitidos.push({ executavel: 'excel', nome: 'Excel' });
  await s.gravarEstado(comExcel, { peloApp: false });
  assert.equal((await s.chamar('get_app_state', { app: 'excel' })).isError, true);
  // Gravado pelo app (o hash confere), vale.
  await s.gravarEstado({ ...comExcel, atalhos: [] });
  assert.equal((await s.chamar('get_app_state', { app: 'excel' })).isError, false);
});

test('R1: ponto que cai noutro app é recusado no screen_click', async (t) => {
  const s = await abrirServidor(t, { mundo: { ponto: { alvo: { hwnd: 900, titulo: 'Planilha', executavel: 'excel', pid: 90 }, elemento: null } } });
  await s.chamar('screen_capture', {});
  const r = await s.chamar('screen_click', { x: 10, y: 10 });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /o Marcus negou excel/);
  assert.deepEqual(s.acoes().map((a) => a.tool), ['capturar']);
});

test('R1: o clique leva o esperado ao tela.ps1, que recusa se o alvo mudou no ponto', async (t) => {
  const s = await abrirServidor(t);
  await s.chamar('screen_capture', {});
  await s.chamar('screen_click', { x: 10, y: 10 });
  assert.equal(s.acoes().at(-1).esperado, 'alvo');
});

test('R1 e Decisão 148: mstsc aprovado com o título "Domínio" recusa a janela "Outro servidor"', async (t) => {
  const estado = estadoCom({ semprePermitidos: [{ executavel: 'mstsc|dominio', nome: 'Domínio (área remota)' }] });
  const remoto = (titulo) => ({ apps: { mstsc: { hwnd: 4000, titulo, executavel: 'mstsc', pid: 400 } } });
  const s = await abrirServidor(t, { estado, mundo: remoto('Domínio - 10.0.0.5 - Conexão de Área de Trabalho Remota') });
  const ok = await s.chamar('screen_capture', { app: 'mstsc' });
  assert.equal(ok.isError, false, textoDe(ok));
  s.mudarMundo(remoto('Outro servidor - 10.0.0.9'));
  const r = await s.chamar('screen_capture', { app: 'mstsc' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /o Marcus negou mstsc\|outro servidor/);
  // O pedido ao app leva o executável e a janela: a chave remota sai do título (Decisão 148).
  const pedido = s.canal.mensagens.find((m) => m.pedido === 'aprovar');
  assert.equal(pedido.app.executavel, 'mstsc');
  assert.equal(pedido.janela, 'Outro servidor - 10.0.0.9');
});

// ---------------------------------------------------------------------------------------------------------------
// C5-C7, C11-C13 e S1 (U2): o cartão, o cache, a vez do mouse e a quietude

test('C5: app novo pede aprovação ao app com executável, nome, caminho, janela e ferramenta; permitido fica em cache', async (t) => {
  const s = await abrirServidor(t, { mundo: { apps: { excel: { hwnd: 500, titulo: 'Pasta1 - Excel', executavel: 'excel', nome: 'Microsoft Excel', caminho: 'C:\\Office\\EXCEL.EXE', pid: 50 } } } });
  s.canal.app = (msg) => (msg.pedido === 'aprovar' ? { decisao: 'permitido', aprovados: ['excel', 'calc'] } : { vez: 'concedida' });
  const r = await s.chamar('get_app_state', { app: 'excel' });
  assert.equal(r.isError, false, textoDe(r));
  const pedidos = () => s.canal.mensagens.filter((m) => m.pedido === 'aprovar');
  assert.deepEqual(pedidos().map((m) => [m.app, m.janela, m.ferramenta]), [[{ executavel: 'excel', nome: 'Microsoft Excel', caminho: 'C:\\Office\\EXCEL.EXE' }, 'Pasta1 - Excel', 'get_app_state']]);
  // O segundo uso e o outro app que veio na lista da conversa não perguntam de novo; a recusa leva o nome do app.
  s.canal.app = (msg) => (msg.pedido === 'aprovar' ? { decisao: 'negado', aprovados: [] } : { vez: 'concedida' });
  s.mudarMundo({ apps: { excel: { hwnd: 500, titulo: 'Pasta1 - Excel', executavel: 'excel', nome: 'Microsoft Excel', caminho: 'C:\\Office\\EXCEL.EXE', pid: 50 }, word: { hwnd: 600, titulo: 'Doc', executavel: 'winword', nome: 'Microsoft Word', caminho: 'C:\\Office\\WINWORD.EXE', pid: 60 } } });
  assert.match(textoDe(await s.chamar('get_app_state', { app: 'word' })), /o Marcus negou Microsoft Word \(winword\) nesta conversa/);
  assert.equal((await s.chamar('get_app_state', { app: 'excel' })).isError, false);
  assert.equal((await s.chamar('get_app_state', { app: 'calc' })).isError, false);
  assert.equal(pedidos().length, 2);
});

test('C5: negado, sem resposta e parado: nada chega ao runtime falso, com a trava na linha', async (t) => {
  const s = await abrirServidor(t);
  const casos = [
    ['negado', /o Marcus negou excel nesta conversa/, 'R1'],
    ['sem-resposta', /5 min sem resposta/, 'R1'],
    ['fora-da-lista', /não está na lista de apps desta tarefa/, 'R1'],
    ['negado-fixo', /lista negada/, 'R2'],
    ['parado', /parado pelo Marcus/, 'C10'],
  ];
  for (const [decisao, texto, trava] of casos) {
    s.canal.app = (msg) => (msg.pedido === 'aprovar' ? { decisao, aprovados: [] } : { vez: 'concedida' });
    const r = await s.chamar('real_click', { app: 'excel', x: 1, y: 1 });
    assert.equal(r.isError, true, decisao);
    assert.match(textoDe(r), texto, decisao);
    assert.equal(ultimaLinha(s).trava, trava, decisao);
  }
  assert.equal(s.acoes().length, 0);
  // Recusado antes da vez: o mouse nem foi pedido.
  assert.ok(!s.canal.mensagens.some((m) => m.pedido === 'vez'));
});

test('C13: com o app fechado, o aprovado em cache segue e o app novo é recusado com "o Houdini está fechado"', async (t) => {
  const s = await abrirServidor(t);
  s.canal.app = (msg) => (msg.pedido === 'aprovar' ? { decisao: 'permitido', aprovados: ['excel'] } : { vez: 'concedida' });
  assert.equal((await s.chamar('get_app_state', { app: 'excel' })).isError, false);
  for (const motivo of ['app-fechado: o Houdini está fechado; o pedido do computer use não foi atendido', 'o Houdini não voltou em 50 s; o comando não foi executado', 'o app reiniciou enquanto atendia este comando']) {
    s.canal.fechado = motivo;
    assert.equal((await s.chamar('get_app_state', { app: 'excel' })).isError, false, motivo);
    assert.equal((await s.chamar('get_app_state', { app: 'notepad' })).isError, false, 'o "Sempre permitir" do estado.json também segue');
    const r = await s.chamar('get_app_state', { app: 'word' });
    assert.equal(r.isError, true, motivo);
    assert.match(textoDe(r), /o Houdini está fechado; nada foi enviado/);
    assert.equal(ultimaLinha(s).trava, 'C13');
  }
  assert.ok(!s.acoes().some((a) => a.app === 'word'));
  // A ação real precisa da vez, que só o app dá.
  const real = await s.chamar('real_click', { app: 'excel', x: 1, y: 1 });
  assert.equal(real.isError, true);
  assert.match(textoDe(real), /o Houdini está fechado/);
  assert.ok(!s.acoes().some((a) => a.tool === 'click'));
});

test('C11: o grupo real pede a vez e solta depois; ocupado recusa com quem tem a vez; leitura não pede', async (t) => {
  const s = await abrirServidor(t);
  await s.chamar('get_app_state', { app: 'notepad' });
  await s.chamar('screen_capture', {});
  assert.ok(!s.canal.mensagens.some((m) => m.pedido === 'vez'), 'leitura não entra na fila');
  assert.equal((await s.chamar('screen_click', { x: 10, y: 10 })).isError, false);
  await pausa(100);
  const doMouse = () => s.canal.mensagens.filter((m) => m.pedido === 'vez' || m.pedido === 'soltar').map((m) => [m.pedido, m.ferramenta ?? null]);
  assert.deepEqual(doMouse(), [['vez', 'screen_click'], ['soltar', null]]);
  s.canal.app = (msg) => (msg.pedido === 'vez' ? { vez: 'ocupado', quem: 'Conversa C-1a2b3c · Planilha' } : { ok: true });
  const antes = s.acoes().length;
  const r = await s.chamar('real_click', { app: 'notepad', x: 1, y: 1 });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /outra sessão está usando o mouse e o teclado \(Conversa C-1a2b3c · Planilha\)/);
  assert.equal(ultimaLinha(s).trava, 'C11');
  assert.equal(s.acoes().length, antes);
  s.canal.app = (msg) => (msg.pedido === 'vez' ? { vez: 'parado' } : { ok: true });
  const parado = await s.chamar('screen_click', { x: 10, y: 10 });
  assert.match(textoDe(parado), /parado pelo Marcus/);
  assert.equal(ultimaLinha(s).trava, 'C10');
  assert.equal(s.acoes().length, antes);
});

test('C11: ao sair, a vez volta ao app antes de o processo terminar', async (t) => {
  const s = await abrirServidor(t);
  const clique = s.chamar('real_click', { app: 'devagar', x: 1, y: 1 });
  await pausa(100);
  // Fecha a entrada com a ação no meio: o servidor termina a ação, solta a vez e só então sai.
  s.fecharEntrada();
  assert.equal((await clique).isError, false);
  await Promise.race([s.saiu, pausa(3000)]);
  assert.ok(s.canal.mensagens.some((m) => m.pedido === 'soltar'));
});

test('C11 (A3): ação real mais longa que a folga de 5 s: o servidor renova a vez até terminar; perdida, para e não solta', async (t) => {
  const s = await abrirServidor(t, { mundo: { demora: { click: 4500 } } });
  const doMouse = () => s.canal.mensagens.filter((m) => m.pedido === 'vez' || m.pedido === 'soltar');
  assert.equal((await s.chamar('real_click', { app: 'notepad', x: 1, y: 1 })).isError, false);
  await pausa(100);
  const pedidos = doMouse();
  assert.equal(pedidos[0].pedido, 'vez');
  assert.notEqual(pedidos[0].renovar, true);
  assert.ok(pedidos.filter((m) => m.renovar === true).length >= 2, JSON.stringify(pedidos.map((m) => [m.pedido, m.renovar])));
  assert.equal(pedidos.at(-1).pedido, 'soltar');
  // O app nunca fica 5 s sem pedido do dono enquanto a ação corre.
  for (let i = 1; i < pedidos.length; i++) assert.ok(pedidos[i].recebidaEm - pedidos[i - 1].recebidaEm < 5000, `intervalo ${i}`);
  // A vez perdida no meio (Parar, ou já com outra sessão): para de renovar e não solta o que não tem.
  const antes = doMouse().length;
  s.mudarMundo({ demora: { click: 4500 } });
  s.canal.app = (msg) => (msg.pedido === 'vez' ? (msg.renovar ? { vez: 'ocupado', quem: 'Outra' } : { vez: 'concedida' }) : { ok: true });
  assert.equal((await s.chamar('real_click', { app: 'notepad', x: 1, y: 1 })).isError, false);
  await pausa(100);
  assert.deepEqual(doMouse().slice(antes).map((m) => [m.pedido, m.renovar ?? false]), [['vez', false], ['vez', true]]);
});

test('S1: a quietude é conferida antes de cada ação real; a espera vai à linha como pausou_ms', async (t) => {
  const s = await abrirServidor(t, { mundo: { pausou_ms: 1234 } });
  await s.chamar('get_app_state', { app: 'notepad' });
  assert.ok(!s.recebidos().some((r) => r.tool === 'quietude'), 'leitura não espera');
  await s.chamar('screen_capture', {});
  assert.equal((await s.chamar('screen_click', { x: 10, y: 10 })).isError, false);
  const tools = s.recebidos().map((r) => r.tool);
  assert.ok(tools.lastIndexOf('quietude') < tools.lastIndexOf('clicar'));
  assert.equal(ultimaLinha(s).pausou_ms, 1234);
  // A segunda ação leva há quanto terminou a primeira (a entrada do próprio agente não conta como da pessoa).
  s.mudarMundo({});
  assert.equal((await s.chamar('real_click', { app: 'notepad', x: 1, y: 1 })).isError, false);
  const quietudes = s.recebidos().filter((r) => r.tool === 'quietude');
  assert.equal(quietudes[0].proprioHaMs, undefined);
  assert.equal(typeof quietudes[1].proprioHaMs, 'number');
  assert.equal('pausou_ms' in ultimaLinha(s), false);
});

// ---------------------------------------------------------------------------------------------------------------
// R2, R4, R6, R8

test('R2: lista negada e launch fora das pastas de programas, sem chegar ao runtime', async (t) => {
  const s = await abrirServidor(t, { mundo: { resolver: { baixado: { caminho: 'C:\\Users\\Pessoa\\Downloads\\baixado.exe', executavel: 'baixado' } } } });
  for (const app of ['cmd', 'powershell', 'WindowsTerminal']) {
    const r = await s.chamar('get_app_state', { app });
    assert.equal(r.isError, true, app);
    assert.match(textoDe(r), /lista negada/);
  }
  const launch = await s.chamar('launch_app', { app: 'cmd' });
  assert.match(textoDe(launch), /lista negada/);
  const fora = await s.chamar('launch_app', { app: 'baixado' });
  assert.match(textoDe(fora), /fora das pastas de programas/);
  assert.equal(s.acoes().length, 0);
});

test('M5: app da Loja na moldura do ApplicationFrameHost: a chave é a do app de dentro e a janela conferida vai ao runtime; a moldura sem app é recusada', async (t) => {
  const calc = { hwnd: 592510, titulo: 'Calculadora', processo: 'ApplicationFrameHost', executavel: 'calculatorapp', caminho: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsCalculator_8wekyb3d8bbwe\\CalculatorApp.exe', nome: 'Calculadora', pid: 4572, moldura: true, pidDoApp: 8280 };
  const vazia = { ...calc, hwnd: 592999, titulo: 'Configurações', executavel: 'applicationframehost', caminho: 'C:\\Windows\\System32\\ApplicationFrameHost.exe', moldura: false };
  const s = await abrirServidor(t, { mundo: { apps: { calculatorapp: calc, applicationframehost: vazia } } });
  s.canal.app = (msg) => (msg.pedido === 'aprovar' ? { decisao: 'permitido', aprovados: ['calculatorapp'] } : { vez: 'concedida' });
  const r = await s.chamar('get_app_state', { app: 'calculatorapp' });
  assert.equal(r.isError, false, textoDe(r));
  const estado = s.acoes().at(-1);
  assert.equal(estado.app, 'pid:4572');
  assert.equal(estado.windowId, 592510, 'sem a janela, o runtime pegaria a principal da moldura, que pode ser outro app da Loja');
  const clique = await s.chamar('click', { app: 'calculatorapp', element_index: 1 });
  assert.equal(clique.isError, false, textoDe(clique));
  assert.equal(s.acoes().at(-1).windowId, 592510);
  const so = await s.chamar('get_app_state', { app: 'applicationframehost' });
  assert.equal(so.isError, true);
  assert.match(textoDe(so), /lista negada/);
  assert.equal(s.acoes().length, 2);
});

test('R4: alt+f4 recusado; com o terminal em atalhos (gravado pelo app), passa; posto por fora, continua recusado', async (t) => {
  const s = await abrirServidor(t);
  const r = await s.chamar('real_hotkey', { app: 'notepad', keys: 'alt+f4' });
  assert.equal(r.isError, true);
  assert.equal(ultimaLinha(s).trava, 'R4');
  await s.gravarEstado(estadoCom({ atalhos: [TERMINAL] }), { peloApp: false });
  assert.equal((await s.chamar('real_hotkey', { app: 'notepad', keys: 'alt+f4' })).isError, true);
  await s.gravarEstado(estadoCom({ atalhos: [TERMINAL], pararTudo: false, parados: [] }));
  const ok = await s.chamar('real_hotkey', { app: 'notepad', keys: 'alt+f4' });
  assert.equal(ok.isError, false, textoDe(ok));
  // Clique com a tecla Windows nos modificadores também é atalho de sistema.
  await s.gravarEstado(estadoCom());
  const win = await s.chamar('real_click', { app: 'notepad', x: 1, y: 1, modifiers: 'win' });
  assert.equal(win.isError, true);
  assert.equal(ultimaLinha(s).trava, 'R4');
});

test('R6: tela bloqueada recusa o grupo real antes de qualquer entrada', async (t) => {
  const s = await abrirServidor(t, { mundo: { sessao: 'Winlogon' } });
  const r = await s.chamar('real_click', { app: 'notepad', x: 1, y: 1 });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /tela bloqueada/);
  assert.equal(ultimaLinha(s).trava, 'R6');
  assert.equal(s.acoes().length, 0);
  // Leitura em segundo plano não manda entrada e segue.
  assert.equal((await s.chamar('get_app_state', { app: 'notepad' })).isError, false);
});

test('R8: Houdini, terminais e o executável do app são recusados; HOUDINI_COMPUTER_PROTEGIDOS é ignorada', async (t) => {
  const s = await abrirServidor(t, {
    env: { HOUDINI_COMPUTER_PROTEGIDOS: '' },
    estado: estadoCom({ semprePermitidos: [{ executavel: 'houdini' }, { executavel: 'terminais' }, { executavel: 'notepad' }] }),
  });
  for (const app of ['houdini', 'terminais', 'Houdini.exe']) {
    const r = await s.chamar('get_app_state', { app });
    assert.equal(r.isError, true, app);
    assert.match(textoDe(r), /o Houdini nunca recebe cliques nem teclas/);
  }
  assert.equal(s.acoes().length, 0);
});

test('R8: type_text com o caminho do estado.json no "Nome do arquivo" é recusado', async (t) => {
  const s = await abrirServidor(t);
  await s.chamar('get_app_state', { app: 'notepad' });
  const antes = s.acoes().length;
  const r = await s.chamar('type_text', { app: 'notepad', element_index: 2, text: '%APPDATA%\\orquestrador-app\\computer\\estado.json' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /pasta de dados do Houdini/);
  assert.equal(ultimaLinha(s).trava, 'R8');
  assert.equal(s.acoes().length, antes);
});

test('R8: ctrl+v com a área de transferência citando o caminho é recusado', async (t) => {
  const s = await abrirServidor(t, { mundo: { area: 'C:\\Users\\x\\AppData\\Roaming\\orquestrador-app\\orquestrador.json' } });
  const r = await s.chamar('real_hotkey', { app: 'notepad', keys: 'ctrl+v' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /pasta de dados do Houdini/);
  assert.equal(s.acoes().length, 0);
  s.mudarMundo({ area: 'texto comum' });
  assert.equal((await s.chamar('real_hotkey', { app: 'notepad', keys: 'ctrl+v' })).isError, false);
});

test('R8: janela cujo título ou árvore cita estado.json fica protegida na sessão', async (t) => {
  const s = await abrirServidor(t, { mundo: { apps: { notepad: { hwnd: 801, titulo: 'estado.json - Bloco de Notas', executavel: 'notepad', pid: 81 } } } });
  assert.match(textoDe(await s.chamar('get_app_state', { app: 'notepad' })), /pasta de dados do Houdini/);
  // A árvore: o título é comum, mas o campo de endereço mostra o caminho.
  const s2 = await abrirServidor(t, { mundo: { snapshot: { treeLines: ['0 janela', '\t1 endereço C:\\Users\\x\\AppData\\Roaming\\orquestrador-app\\computer'] } } });
  assert.match(textoDe(await s2.chamar('get_app_state', { app: 'notepad' })), /pasta de dados do Houdini/);
  // Depois disso, nem a árvore com o caminho fora, nem um clique: a janela está marcada.
  s2.mudarMundo({});
  const clique = await s2.chamar('real_click', { app: 'notepad', x: 1, y: 1 });
  assert.equal(clique.isError, true);
  assert.match(textoDe(clique), /pasta de dados do Houdini/);
});

// ---------------------------------------------------------------------------------------------------------------
// R3: campo de senha (Decisão 132)

test('R3: set_value e type_text em elemento [redacted] são recusados', async (t) => {
  const s = await abrirServidor(t, { mundo: { snapshot: { elements: [{ index: 0 }, { index: 1, name: 'Senha', controlType: 'ControlType.Edit', value: '[redacted]' }] } } });
  await s.chamar('get_app_state', { app: 'notepad' });
  const antes = s.acoes().length;
  for (const [nome, args] of [['set_value', { value: 'x' }], ['type_text', { text: 'x' }]]) {
    const r = await s.chamar(nome, { app: 'notepad', element_index: 1, ...args });
    assert.equal(r.isError, true, nome);
    assert.match(textoDe(r), /campo de senha/);
  }
  assert.equal(s.acoes().length, antes);
});

test('R3: com o foco num campo de senha, teclas de caractere, de colar e de menu são recusadas; tab e enter passam', async (t) => {
  const s = await abrirServidor(t, { mundo: { foco: { senha: true, tipo: 'Edit' } } });
  await s.chamar('screen_capture', {});
  await s.chamar('screen_click', { x: 10, y: 10 }); // alvo do teclado
  const antes = s.acoes().length;
  const casos = [
    ['real_press_key', { app: 'notepad', key: 'a' }], ['real_press_key', { app: 'notepad', key: 'apps' }],
    ['real_hotkey', { app: 'notepad', keys: 'ctrl+v' }], ['real_hotkey', { app: 'notepad', keys: 'shift+f10' }],
    ['screen_key', { keys: 'ctrl+v' }], ['screen_key', { keys: 'shift+insert' }], ['screen_key', { keys: 'shift+a' }], ['screen_key', { keys: 'ctrl+alt+q' }],
    ['real_type_text', { app: 'notepad', text: 'x' }], ['real_paste_text', { app: 'notepad', text: 'x' }], ['screen_type', { text: 'x' }],
  ];
  for (const [nome, args] of casos) {
    const r = await s.chamar(nome, args);
    assert.equal(r.isError, true, `${nome} ${JSON.stringify(args)}`);
    assert.match(textoDe(r), /campo de senha/, nome);
  }
  assert.equal(s.acoes().length, antes);
  for (const [nome, args] of [['real_press_key', { app: 'notepad', key: 'tab' }], ['screen_key', { keys: 'enter' }]]) {
    const r = await s.chamar(nome, args);
    assert.equal(r.isError, false, `${nome} ${textoDe(r)}`);
  }
});

test('R3 (A1): Tab ou Enter dentro do texto digitado tecla a tecla é recusado; o foco é conferido de novo depois da tecla', async (t) => {
  const s = await abrirServidor(t);
  await s.chamar('screen_capture', {});
  await s.chamar('screen_click', { x: 10, y: 10 }); // alvo do teclado
  const antes = s.acoes().length;
  for (const [nome, args] of [
    ['real_type_text', { app: 'notepad', text: 'usuario\tS3gr3d0\n' }],
    ['real_type_text', { app: 'notepad', text: 'usuario\r\nS3gr3d0' }],
    ['screen_type', { text: 'usuario\tS3gr3d0', method: 'keys' }],
  ]) {
    const r = await s.chamar(nome, args);
    assert.equal(r.isError, true, `${nome} ${JSON.stringify(args)}`);
    assert.match(textoDe(r), /Tab ou Enter/);
    assert.equal(ultimaLinha(s).trava, 'R3');
    assert.equal(ultimaLinha(s).args.text, '[redacted]');
  }
  assert.equal(s.acoes().length, antes);
  assert.doesNotMatch(readFileSync(join(s.dados, 'acoes', `${TERMINAL}.jsonl`), 'utf8'), /S3gr3d0/);
  // O caminho certo: o texto do campo, a tecla e, no campo seguinte (o de senha), a conferência de novo.
  assert.equal((await s.chamar('real_type_text', { app: 'notepad', text: 'usuario' })).isError, false);
  assert.equal((await s.chamar('real_press_key', { app: 'notepad', key: 'tab' })).isError, false);
  s.mudarMundo({ foco: { senha: true, tipo: 'Edit' } });
  const senha = await s.chamar('real_type_text', { app: 'notepad', text: 'S3gr3d0' });
  assert.equal(senha.isError, true);
  assert.match(textoDe(senha), /campo de senha/);
  // Colar várias linhas segue: o Ctrl+V não muda o foco.
  s.mudarMundo({});
  assert.equal((await s.chamar('screen_type', { text: 'olá\nmundo' })).isError, false);
  assert.equal((await s.chamar('real_paste_text', { app: 'notepad', text: 'olá\tmundo' })).isError, false);
});

test('R3 (M6): nas que escrevem, o foco de senha é lido depois da vez e da quietude, imediatamente antes de enviar', async (t) => {
  const s = await abrirServidor(t);
  assert.equal((await s.chamar('real_type_text', { app: 'notepad', text: 'oi' })).isError, false);
  assert.deepEqual(s.recebidos().map((r) => r.tool).slice(-3), ['quietude', 'focoEhSenha', 'type_text']);
  // A janela de senha vem para a frente durante a espera da quietude: vale o foco de depois.
  s.mudarMundo({ demora: { quietude: 900 } });
  const chamada = s.chamar('real_type_text', { app: 'notepad', text: 'S3gr3d0' });
  await pausa(300);
  s.mudarMundo({ foco: { senha: true, tipo: 'Edit' } });
  const r = await chamada;
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /campo de senha/);
  assert.equal(s.acoes().filter((a) => a.tool === 'type_text').length, 1);
});

test('R3: clique direito num ponto com IsPassword é recusado', async (t) => {
  const s = await abrirServidor(t, { mundo: { ponto: { elemento: { nome: 'Senha', tipo: 'Edit', senha: true, pid: 77 } } } });
  await s.chamar('screen_capture', {});
  const r = await s.chamar('screen_click', { x: 10, y: 10, button: 'right' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /campo de senha/);
  // O esquerdo no mesmo ponto passa (é como a pessoa entra no campo).
  assert.equal((await s.chamar('screen_click', { x: 10, y: 10 })).isError, false);
});

test('R3: item "Colar" de menu com o último foco do app em senha é recusado; com o foco num campo comum, passa', async (t) => {
  const elementos = [{ index: 0 }, { index: 1, name: 'OK', controlType: 'ControlType.Button' }, { index: 3, name: 'Colar', controlType: 'ControlType.MenuItem' }];
  const s = await abrirServidor(t, { mundo: { foco: { senha: true, tipo: 'Edit' }, snapshot: { elements: elementos } } });
  await s.chamar('get_app_state', { app: 'notepad' });
  // Uma ação na janela com o foco no campo de senha (o clique no menu "Editar").
  assert.equal((await s.chamar('real_click', { app: 'notepad', element_index: 1 })).isError, false);
  // O menu abriu: o foco agora é o item, e o último foco do app continua o campo de senha.
  s.mudarMundo({ foco: { senha: false, tipo: 'MenuItem', nome: 'Colar' }, snapshot: { elements: elementos } });
  const r = await s.chamar('real_click', { app: 'notepad', element_index: 3 });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /campo de senha/);
  // Foco num campo comum antes do menu: o mesmo item passa.
  s.mudarMundo({ foco: { senha: false, tipo: 'Edit' }, snapshot: { elements: elementos } });
  assert.equal((await s.chamar('real_click', { app: 'notepad', element_index: 1 })).isError, false);
  s.mudarMundo({ foco: { senha: false, tipo: 'MenuItem', nome: 'Colar' }, snapshot: { elements: elementos } });
  assert.equal((await s.chamar('real_click', { app: 'notepad', element_index: 3 })).isError, false);
});

test('R3: soltar de arrasto num elemento com IsPassword é recusado', async (t) => {
  const s = await abrirServidor(t, {
    mundo: {
      pontos: {
        '120,70': { alvo: { hwnd: 555, titulo: 'Alvo', executavel: 'alvo', pid: 77 }, elemento: { nome: 'Texto', tipo: 'Edit', senha: false, pid: 77 } },
        '160,90': { alvo: { hwnd: 555, titulo: 'Alvo', executavel: 'alvo', pid: 77 }, elemento: { nome: 'Senha', tipo: 'Edit', senha: true, pid: 77 } },
      },
    },
  });
  await s.chamar('screen_capture', {});
  const r = await s.chamar('screen_drag', { x: 10, y: 10, to_x: 30, to_y: 20 });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /campo de senha/);
  assert.deepEqual(s.acoes().map((a) => a.tool), ['capturar']);
});

// ---------------------------------------------------------------------------------------------------------------
// Runtime e modo captura (vindos do protótipo)

test('repassa ao runtime com requestId e casa cada resposta com o seu pedido', async (t) => {
  const s = await abrirServidor(t);
  const [lento, rapido] = await Promise.all([s.chamar('get_app_state', { app: 'devagar' }), s.chamar('list_apps')]);
  assert.equal(lento.isError, false, textoDe(lento));
  assert.match(textoDe(lento), /Janela de pid:devagar/);
  assert.match(textoDe(rapido), /notepad .*pid:4242/);
  const recebidos = s.acoes();
  assert.equal(recebidos.length, 2);
  const estado = recebidos.find((r) => r.tool === 'get_app_state');
  assert.equal(estado.noScreenshot, true);
  const clique = await s.chamar('click', { app: 'devagar', element_index: 1 });
  assert.equal(clique.isError, false);
  assert.equal(clique.structuredContent.action.delivery, 'background');
  const op = s.acoes().at(-1);
  assert.equal(op.tool, 'click');
  assert.equal(op.element.name, 'OK');
  assert.equal(op.windowId, 777);
  assert.equal(op.restoreWindow, undefined);
});

test('resposta com requestId errado vira erro e derruba o canal; runtime morto vira erro e a próxima reabre', async (t) => {
  const s = await abrirServidor(t);
  const r = await s.chamar('list_windows', { app: 'requestId-errado' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /não casou/);
  assert.equal((await s.chamar('list_apps')).isError, false);
  const morto = await s.chamar('get_app_state', { app: 'morrer' });
  assert.equal(morto.isError, true);
  assert.match(textoDe(morto), /runtime encerrou/);
  assert.equal((await s.chamar('list_apps')).isError, false);
  assert.ok(s.jsonl().some((l) => l.ferramenta === 'get_app_state' && l.resultado === 'erro'));
});

test('R9: a recusa appBlocked do runtime chega ao agente e vira linha de erro', async (t) => {
  const s = await abrirServidor(t);
  const r = await s.chamar('get_app_state', { app: 'bloqueado' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /appBlocked\("bloqueado"\)/);
  const l = ultimaLinha(s);
  assert.equal(l.resultado, 'erro');
  assert.match(l.motivo, /appBlocked/);
});

test('ação por elemento sem get_app_state antes não vai ao runtime', async (t) => {
  const s = await abrirServidor(t);
  const r = await s.chamar('set_value', { app: 'notepad', element_index: 2, value: 'x' });
  assert.equal(r.isError, true);
  assert.match(textoDe(r), /get_app_state/);
  assert.equal(s.acoes().length, 0);
});

test('screen_click converte x,y da imagem para pixels de tela; captura de janela vai relativa à janela', async (t) => {
  const s = await abrirServidor(t);
  await s.chamar('screen_capture', {});
  const r = await s.chamar('screen_click', { x: 200, y: 100, button: 'left', click_count: 2, modifiers: 'ctrl' });
  assert.equal(r.isError, false, textoDe(r));
  const op = s.acoes().at(-1);
  assert.deepEqual([op.tool, op.x, op.y, op.janela, op.cliques, op.modificadores], ['clicar', 500, 250, undefined, 2, 'ctrl']);
  await s.chamar('screen_capture', { app: 'notepad' }); // janela: hwnd 777
  await s.chamar('screen_click', { x: 40, y: 60 });
  const rel = s.acoes().at(-1);
  assert.deepEqual([rel.janela, rel.rx, rel.ry, rel.x], [777, 40, 60, undefined]);
});

test('screen_* sem captura ou fora da imagem não manda nada; screen_type usa a janela do último screen_click', async (t) => {
  const s = await abrirServidor(t);
  assert.match(textoDe(await s.chamar('screen_click', { x: 1, y: 1 })), /screen_capture antes/);
  assert.match(textoDe(await s.chamar('screen_type', { text: 'oi' })), /janela alvo/);
  await s.chamar('screen_capture', {});
  const antes = s.acoes().length;
  for (const args of [{ x: 1000, y: 10 }, { x: 10, y: 500 }, { x: 5, y: 5, capture_id: 'c99' }]) {
    const r = await s.chamar('screen_click', args);
    assert.equal(r.isError, true, JSON.stringify(args));
    assert.match(textoDe(r), /Nada foi enviado/);
  }
  assert.equal(s.acoes().length, antes);
  await s.chamar('screen_click', { x: 10, y: 10 }); // o falso devolve alvo hwnd 555
  await s.chamar('screen_type', { text: 'olá\nmundo' });
  const digitar = s.acoes().at(-1);
  assert.deepEqual([digitar.tool, digitar.janela, digitar.texto, digitar.modo, digitar.esperado], ['digitar', 555, 'olá\nmundo', 'colar', 'alvo']);
});
