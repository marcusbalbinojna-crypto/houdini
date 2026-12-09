// Runtime falso para os testes: imita `runtime.ps1 -Serve` sem tocar no Windows.
// Grava cada linha recebida em RUNTIME_FALSO_REGISTRO (um JSON por linha) para os testes provarem o que chegou.
// Comportamentos especiais pelo campo app:
//   "morrer"         encerra o processo sem responder
//   "requestId-errado" responde com outro requestId
//   "devagar"        responde depois de 300 ms
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const registro = process.env.RUNTIME_FALSO_REGISTRO;
const anotar = (linha) => { if (registro) appendFileSync(registro, `${linha}\n`); };

const snapshot = (app) => ({
  snapshotId: 'falso',
  app: { name: app, bundleId: app, pid: 4242 },
  windowTitle: `Janela de ${app}`,
  windowId: 777,
  windowBounds: { x: 10, y: 20, width: 800, height: 600 },
  coordinateSpace: 'window',
  truncation: null,
  treeLines: ['0 janela', '\t1 botão OK (Invoke)', '\t2 campo Nome (Value)'],
  elements: [
    { index: 0, runtimeId: [42, 0] },
    { index: 1, runtimeId: [42, 1], name: 'OK' },
    { index: 2, runtimeId: [42, 2], name: 'Nome' },
  ],
});

process.stdout.write('{"ready":true}\n');
const linhas = createInterface({ input: process.stdin, crlfDelay: Infinity });
linhas.on('line', (linha) => {
  anotar(linha);
  const op = JSON.parse(linha);
  const responder = (obj) => process.stdout.write(`${JSON.stringify({ ...obj, requestId: obj.requestId ?? op.requestId })}\n`);
  if (op.app === 'morrer') process.exit(3);
  if (op.app === 'requestId-errado') return responder({ ok: true, apps: [], requestId: op.requestId + 1000 });
  const resposta = (() => {
    switch (op.tool) {
      case 'list_apps': return { ok: true, apps: [{ name: 'notepad', bundleId: 'notepad', pid: 4242 }] };
      case 'get_app_state': return { ok: true, snapshot: snapshot(op.app) };
      case 'click': case 'set_value': case 'type_text': case 'hotkey': case 'press_key': case 'scroll':
        return {
          ok: true,
          action: { path: op.restoreWindow ? 'synthetic' : 'accessibility', actionName: op.tool, delivery: op.restoreWindow ? 'foreground' : 'background', eco: op },
          ...(op.noObserve ? {} : { snapshot: snapshot(op.app) }),
        };
      // --- tela.ps1 ---
      case 'capturar': {
        // Tela: origem (100,50), 2000x1000 reduzida para 1000x500. Janela (janela ou app): origem (300,200), 800x600 sem redução.
        const deJanela = op.janela !== undefined || op.app !== undefined;
        const base = deJanela
          ? { origemX: 300, origemY: 200, larguraTela: 800, alturaTela: 600, largura: 800, altura: 600, escalaX: 1, escalaY: 1, janela: { hwnd: op.janela ?? 999, titulo: 'Janela falsa', processo: 'falso', pid: 4242 }, visivel: 1 }
          : { origemX: 100, origemY: 50, larguraTela: 2000, alturaTela: 1000, largura: 1000, altura: 500, escalaX: 0.5, escalaY: 0.5 };
        return { ok: true, imagem: 'aW1hZ2Vt', formato: 'jpeg', metodo: 'tela', monitores: [{ index: 0, x: 0, y: 0, width: 2000, height: 1000, primary: true }], frente: null, ...base };
      }
      case 'clicar': case 'mover': case 'arrastar': case 'rolar':
        return { ok: true, acao: op.tool, x: Math.round(op.x ?? 300 + op.rx), y: Math.round(op.y ?? 200 + op.ry), x2: op.x2, y2: op.y2, alvo: { hwnd: 555, titulo: 'Alvo', processo: 'alvo', pid: 77 }, frente: { hwnd: 555, titulo: 'Alvo', processo: 'alvo', pid: 77 } };
      case 'digitar': case 'teclas':
        return { ok: true, acao: op.tool, alvo: { hwnd: op.janela, titulo: 'Alvo', processo: 'alvo', pid: 77 }, frente: null };
      default: return { ok: false, error: `unsupported tool: ${op.tool}` };
    }
  })();
  if (op.app === 'devagar') setTimeout(() => responder(resposta), 300);
  else responder(resposta);
});
