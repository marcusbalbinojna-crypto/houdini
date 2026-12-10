// Runtime falso para os testes: imita `runtime.ps1 -Serve` e `tela.ps1 -Serve` sem tocar no Windows.
// Grava cada linha recebida em RUNTIME_FALSO_REGISTRO (um JSON por linha) para os testes provarem o que chegou.
// O "mundo" (o que o Windows responderia) vem de RUNTIME_FALSO_MUNDO, um JSON relido a cada pedido, para o teste
// mudar a tela entre duas chamadas: sessao, area (área de transferência), foco, apps, janelas, ponto, pontos, resolver,
// snapshot, pausou_ms (a espera da quietude, S1) e demora ({ "<tool>": ms }, a resposta daquele pedido atrasa, como
// uma ação real longa). Sem o arquivo, valem os padrões abaixo.
// Comportamentos especiais pelo app que chega ao runtime ("pid:<nome>": o processoDoApp falso devolve o nome como pid
// para estes quatro):
//   "morrer"           encerra o processo sem responder
//   "requestId-errado" responde com outro requestId
//   "devagar"          responde depois de 300 ms
//   "bloqueado"        recusa com appBlocked, como o runtime faz com gerenciador de senha e app como administrador (R9)
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const registro = process.env.RUNTIME_FALSO_REGISTRO;
const anotar = (linha) => { if (registro) appendFileSync(registro, `${linha}\n`); };

function mundo() {
  const arquivo = process.env.RUNTIME_FALSO_MUNDO;
  if (!arquivo || !existsSync(arquivo)) return {};
  try { return JSON.parse(readFileSync(arquivo, 'utf8')); } catch { return {}; }
}

const ESPECIAIS = ['morrer', 'requestid-errado', 'devagar', 'bloqueado'];
const nomeDe = (app) => String(app ?? '').trim().toLowerCase().replace(/\.exe$/, '').replace(/^pid:/, 'pid');

// A janela pedida (windowId) volta na árvore, como no runtime real; sem ela, a 777.
const snapshot = (app, m, windowId) => ({
  snapshotId: 'falso',
  app: { name: app, bundleId: app, pid: 4242 },
  windowTitle: m.snapshot?.windowTitle ?? `Janela de ${app}`,
  windowId: windowId ?? 777,
  windowBounds: { x: 10, y: 20, width: 800, height: 600 },
  coordinateSpace: 'window',
  truncation: null,
  treeLines: m.snapshot?.treeLines ?? ['0 janela', '\t1 botão OK (Invoke)', '\t2 campo Nome (Value)'],
  elements: m.snapshot?.elements ?? [
    { index: 0, runtimeId: [42, 0] },
    { index: 1, runtimeId: [42, 1], name: 'OK', controlType: 'ControlType.Button' },
    { index: 2, runtimeId: [42, 2], name: 'Nome', controlType: 'ControlType.Edit', value: '' },
  ],
});

function alvoDoApp(op, m) {
  if (op.janela !== undefined) {
    const j = m.janelas?.[String(op.janela)];
    return j ?? { hwnd: op.janela, titulo: 'Alvo', processo: 'alvo', executavel: 'alvo', caminho: 'C:\\Program Files\\Alvo\\alvo.exe', pid: 77 };
  }
  const nome = nomeDe(op.app);
  const a = m.apps?.[nome];
  const pid = ESPECIAIS.includes(nome) ? nome : 4242;
  return a ?? { hwnd: 777, titulo: `Janela de ${op.app}`, processo: nome, executavel: nome, caminho: `C:\\Program Files\\${nome}\\${nome}.exe`, pid };
}

function noPonto(op, m) {
  const chave = op.x !== undefined ? `${Math.round(op.x)},${Math.round(op.y)}` : `${op.janela}:${Math.round(op.rx)},${Math.round(op.ry)}`;
  const p = m.pontos?.[chave] ?? m.ponto;
  return {
    alvo: p?.alvo ?? { hwnd: 555, titulo: 'Alvo', processo: 'alvo', executavel: 'alvo', caminho: 'C:\\Program Files\\Alvo\\alvo.exe', pid: 77 },
    elemento: p && 'elemento' in p ? p.elemento : { nome: 'Campo', tipo: 'Edit', senha: false, pid: 77 },
  };
}

/** O tela.ps1 confere o processo no ponto contra o "esperado" antes de enviar (Decisão 131). */
function conferirEsperado(op, alvo) {
  if (!op.esperado) return null;
  const [exe] = String(op.esperado).split('|');
  return exe === alvo.executavel ? null : `alvo_mudou: no ponto agora está ${alvo.executavel} ("${alvo.titulo}"), e não o app aprovado (${op.esperado}); nada foi enviado`;
}

process.stdout.write('{"ready":true}\n');
const linhas = createInterface({ input: process.stdin, crlfDelay: Infinity });
linhas.on('line', (linha) => {
  anotar(linha);
  const op = JSON.parse(linha);
  const m = mundo();
  const responder = (obj) => process.stdout.write(`${JSON.stringify({ ...obj, requestId: obj.requestId ?? op.requestId })}\n`);
  const especial = typeof op.app === 'string' && op.app.startsWith('pid:') ? op.app.slice(4).toLowerCase() : null;
  if (especial === 'morrer') process.exit(3);
  if (especial === 'requestid-errado') return responder({ ok: true, apps: [], requestId: op.requestId + 1000 });
  if (especial === 'bloqueado') return responder({ ok: false, error: 'appBlocked("bloqueado")', requestId: op.requestId });
  const resposta = (() => {
    switch (op.tool) {
      case 'list_apps': return { ok: true, apps: [{ name: 'notepad', bundleId: 'notepad', pid: 4242 }] };
      case 'list_windows': return { ok: true, app: { name: op.app, pid: 4242 }, windows: [{ id: 777, title: `Janela de ${op.app}`, x: 0, y: 0, width: 800, height: 600 }] };
      case 'launch_app': return { ok: true, app: { name: op.app, pid: 4242 }, launched: true, delivery: 'background' };
      case 'get_app_state': return { ok: true, snapshot: snapshot(op.app, m, op.windowId) };
      case 'click': case 'set_value': case 'type_text': case 'hotkey': case 'press_key': case 'scroll': case 'paste_text': case 'drag': case 'perform_secondary_action':
        return {
          ok: true,
          action: { path: op.restoreWindow ? 'synthetic' : 'accessibility', actionName: op.tool, delivery: op.restoreWindow ? 'foreground' : 'background', eco: op },
          ...(op.noObserve ? {} : { snapshot: snapshot(op.app, m) }),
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
      case 'clicar': case 'mover': case 'arrastar': case 'rolar': {
        const { alvo } = noPonto(op, m);
        const recusa = conferirEsperado(op, alvo);
        if (recusa) return { ok: false, error: recusa };
        return { ok: true, acao: op.tool, x: Math.round(op.x ?? 300 + op.rx), y: Math.round(op.y ?? 200 + op.ry), x2: op.x2, y2: op.y2, alvo, frente: alvo };
      }
      case 'digitar': case 'teclas': {
        const alvo = alvoDoApp({ janela: op.janela }, m);
        const recusa = conferirEsperado(op, alvo);
        if (recusa) return { ok: false, error: recusa };
        return { ok: true, acao: op.tool, alvo, frente: null };
      }
      case 'sessao': return { ok: true, livre: (m.sessao ?? 'Default') === 'Default', nome: m.sessao ?? 'Default' };
      case 'resolver': {
        const nome = nomeDe(op.app);
        const r = m.resolver?.[nome];
        return { ok: true, ...(r ?? { caminho: `C:\\Program Files\\${nome}\\${nome}.exe`, executavel: nome }) };
      }
      case 'processoDoApp': {
        if (m.apps && op.app !== undefined && m.apps[nomeDe(op.app)] === null) return { ok: false, error: `appNotFound("${op.app}")` };
        return { ok: true, alvo: alvoDoApp(op, m) };
      }
      case 'alvoNoPonto': return { ok: true, ...noPonto(op, m) };
      case 'focoEhSenha': return { ok: true, senha: m.foco?.senha ?? false, tipo: m.foco?.tipo ?? 'Edit', nome: m.foco?.nome ?? '' };
      case 'areaDeTransferencia': return { ok: true, texto: m.area ?? null };
      case 'quietude': return { ok: true, pausou_ms: m.pausou_ms ?? 0 };
      default: return { ok: false, error: `unsupported tool: ${op.tool}` };
    }
  })();
  const demora = especial === 'devagar' ? 300 : Number(m.demora?.[op.tool]) || 0;
  if (demora > 0) setTimeout(() => responder(resposta), demora);
  else responder(resposta);
});
