// Roteiro do protótipo: roda o servidor.mjs real (runtime.ps1 de verdade) e mede.
//   node prototipos/houdini-computer/roteiro.mjs
// Regras (brief): Domínio e navegador só leitura; Excel e Bloco de Notas só em janelas novas abertas aqui, fechadas sem
// salvar; mouse real uma vez só, agrupado no fim, num segundo servidor iniciado com HOUDINI_COMPUTER_MOUSE=1.
// Grava RESULTADO.md (números, sem conteúdo de tela) e log/roteiro-<data>.json (bruto, fora do git).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirCliente } from './cliente-mcp.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const PASTA_LOG = join(AQUI, 'log');
const EXCEL = 'C:/Program Files/Microsoft Office/Root/Office16/EXCEL.EXE';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const registros = [];
const notas = {}; // app -> [texto]
const anotar = (app, t) => { (notas[app] ??= []).push(t); console.log(`  [${app}] ${t}`); };

// ---------------------------------------------------------------------------------------------------------------

function linhasDaArvore(texto) {
  return texto.split('\n').map((l) => /^(\t*)(\d+) (.*)$/.exec(l)).filter(Boolean).map((m) => ({ indice: Number(m[2]), texto: m[3] }));
}
function achar(texto, regex) { return linhasDaArvore(texto).find((l) => regex.test(l.texto))?.indice; }
function limites(texto) {
  const m = /· (-?\d+),(-?\d+) (\d+)x(\d+)/.exec(texto);
  return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null;
}
function pidsDe(texto, regexProcesso) {
  return new Set([...texto.matchAll(/processo (.+?), pid:(\d+)\)/g)].filter((m) => regexProcesso.test(m[1])).map((m) => m[2]));
}

/** Chama e registra. `tree` marca chamadas cuja saída é a árvore (mede chars e tokens). */
async function passo(cliente, app, etapa, ferramenta, args, { tree = false, privado = false } = {}) {
  const r = await cliente.chamar(ferramenta, args);
  const chars = tree && r.ok ? r.texto.length : null;
  const reg = {
    app, etapa, ferramenta, ok: r.ok, ms: r.ms,
    chars, tokens: chars == null ? null : Math.ceil(chars / 4),
    delivery: r.action?.delivery ?? null,
    verificacao: r.action?.verification?.state ?? null,
    erro: r.ok ? null : (privado ? r.texto.slice(0, 80) : r.texto.slice(0, 220)),
  };
  registros.push(reg);
  console.log(`${r.ok ? 'ok ' : 'ERR'} ${app} · ${etapa} · ${ferramenta} · ${r.ms} ms${chars ? ` · ${chars} chars` : ''}${reg.delivery ? ` · ${reg.delivery}` : ''}${r.ok ? '' : ` · ${reg.erro}`}`);
  return r;
}

function powershell(comando) {
  return spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', comando], { encoding: 'utf8' }).stdout.trim();
}
function vivo(pid) { return powershell(`if (Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { 'sim' } else { 'nao' }`) === 'sim'; }

/** Fecha a janela sem salvar: WM_CLOSE; se aparecer pergunta de salvar, clica "Não salvar" em segundo plano; por fim mata. */
async function fecharSemSalvar(cliente, app, pid) {
  if (!pid || !vivo(pid)) return 'já fechado';
  powershell(`(Get-Process -Id ${pid}).CloseMainWindow() | Out-Null`);
  for (let i = 0; i < 6; i++) { await esperar(500); if (!vivo(pid)) return 'fechado pela janela (WM_CLOSE), sem pergunta de salvar'; }
  const s = await passo(cliente, app, 'limpeza', 'get_app_state', { app: `pid:${pid}` });
  const nao = s.ok ? achar(s.texto, /^bot[aã]o N[aã]o [Ss]alvar/i) : undefined;
  if (nao !== undefined) {
    const k = await passo(cliente, app, 'limpeza', 'click', { app: `pid:${pid}`, element_index: nao });
    for (let i = 0; i < 10; i++) {
      await esperar(500);
      if (!vivo(pid)) {
        return k.ok
          ? 'fechado: pergunta de salvar respondida com "Não salvar" pelo click de segundo plano'
          : `fechou sozinho depois da pergunta de salvar, mas o click em "Não salvar" falhou (${k.texto.slice(0, 60)}); conferir se algo foi salvo`;
      }
    }
  }
  powershell(`Stop-Process -Id ${pid} -Force`);
  await esperar(500);
  return vivo(pid) ? 'NÃO FECHOU' : 'encerrado à força (Stop-Process), sem salvar';
}

// ---------------------------------------------------------------------------------------------------------------

async function main() {
  mkdirSync(PASTA_LOG, { recursive: true });
  const inicio = new Date();
  const env = { HOUDINI_COMPUTER_SESSION: 'roteiro', HOUDINI_COMPUTER_MOUSE: '', HOUDINI_COMPUTER_SYSTEM_SHORTCUTS: '' };
  let pidExcel = null;
  let pidNotepad = null;
  const fechamento = {};

  // ===== Servidor A: sem liberação do mouse ==================================================================
  console.log('\n== Servidor A (sem liberação do mouse real)');
  const tIni = performance.now();
  const a = await abrirCliente(env);
  const msInit = Math.round(performance.now() - tIni);
  const ferramentas = (await a.pedir('tools/list')).result.tools.length;
  const apps = await passo(a, 'geral', 'primeira chamada (abre o PowerShell e compila o C#)', 'list_apps', {});
  const primeiraChamadaA = apps.ms;
  await passo(a, 'geral', 'recusa sem liberação (não chega ao runtime)', 'real_click', { app: 'notepad', x: 10, y: 10 });

  try {
    // ---- Domínio: só ler ----
    const dominio = [...apps.texto.matchAll(/^(.+?) \(processo (.+?), pid:(\d+)\)$/gm)]
      .find((m) => /dom[ií]nio|contabil|escrita|folha|lalur|patrim|onvio/i.test(`${m[1]} ${m[2]}`));
    if (!dominio) {
      anotar('Domínio', 'não aberto: nada a ler (o roteiro não abre o Domínio)');
      registros.push({ app: 'Domínio', etapa: 'leitura', ferramenta: '—', ok: null, ms: null, chars: null, tokens: null, delivery: null, erro: 'não aberto' });
    } else {
      const alvo = `pid:${dominio[3]}`;
      anotar('Domínio', `aberto como processo ${dominio[2]}`);
      await passo(a, 'Domínio', 'leitura', 'list_windows', { app: alvo }, { privado: true });
      const s = await passo(a, 'Domínio', 'leitura', 'get_app_state', { app: alvo }, { tree: true, privado: true });
      if (s.ok) anotar('Domínio', `árvore com ${linhasDaArvore(s.texto).length} elementos`);
    }

    // ---- Navegador: só ler ----
    const nav = ['chrome', 'msedge', 'vivaldi', 'brave', 'opera', 'firefox']
      .map((n) => [...pidsDe(apps.texto, new RegExp(`^${n}$`, 'i'))].map((pid) => ({ n, pid }))[0]).find(Boolean);
    if (!nav) {
      anotar('Navegador', 'nenhum navegador aberto');
    } else {
      anotar('Navegador', `${nav.n} aberto${['chrome', 'msedge'].includes(nav.n) ? '' : ' (Chrome e Edge fechados; usei o navegador que estava aberto, também Chromium)'}`);
      await passo(a, 'Navegador', 'leitura', 'list_windows', { app: `pid:${nav.pid}` }, { privado: true });
      // Why: o Chromium só monta a árvore de acessibilidade depois que um cliente UIA aparece; a primeira leitura vem
      // quase vazia e a segunda, alguns segundos depois, traz a página.
      await passo(a, 'Navegador', 'leitura 1 (liga a acessibilidade do Chromium)', 'get_app_state', { app: `pid:${nav.pid}` }, { tree: true, privado: true });
      await esperar(3000);
      const s = await passo(a, 'Navegador', 'leitura 2', 'get_app_state', { app: `pid:${nav.pid}` }, { tree: true, privado: true });
      if (s.ok) {
        const l = linhasDaArvore(s.texto);
        anotar('Navegador', `árvore com ${l.length} elementos; ${l.filter((x) => /^(link|hiperlink)/i.test(x.texto)).length} links, ${l.filter((x) => /^(bot[aã]o|button)/i.test(x.texto)).length} botões, ${l.filter((x) => /^(editar|edit|caixa de edi)/i.test(x.texto)).length} campos de edição visíveis na árvore`);
      }
    }

    // ---- Excel: pasta nova e vazia, numa instância separada (/x) ----
    console.log('\n-- Excel');
    if (!existsSync(EXCEL)) {
      anotar('Excel', `não instalado em ${EXCEL}`);
    } else {
      const antes = pidsDe((await a.chamar('list_apps')).texto, /^excel$/i);
      const filho = spawn(EXCEL, ['/x'], { detached: true, stdio: 'ignore' });
      filho.unref();
      pidExcel = String(filho.pid);
      let pronto = false;
      for (let i = 0; i < 60 && !pronto; i++) {
        await esperar(500);
        pronto = pidsDe((await a.chamar('list_apps')).texto, /^excel$/i).has(pidExcel);
      }
      if (antes.size) anotar('Excel', `já havia Excel aberto (pid ${[...antes].join(', ')}); não foi tocado, o roteiro usou só a instância nova (/x, pid ${pidExcel})`);
      if (!pronto) {
        anotar('Excel', 'a janela da instância nova não apareceu em 30 s');
      } else {
        await esperar(2000);
        const alvo = `pid:${pidExcel}`;
        let s = await passo(a, 'Excel', 'tela inicial', 'get_app_state', { app: alvo }, { tree: true });
        const branco = achar(s.texto, /Pasta de trabalho em branco|Blank workbook/i);
        if (branco !== undefined) {
          await passo(a, 'Excel', 'abrir pasta em branco (Select por UIA)', 'click', { app: alvo, element_index: branco });
          await esperar(2500);
        }
        s = await passo(a, 'Excel', 'pasta vazia', 'get_app_state', { app: alvo }, { tree: true });
        if (/truncated":true/.test(s.texto)) anotar('Excel', 'a árvore da pasta passa de 1.200 nós e vem cortada pelo runtime');
        const caixaNome = achar(s.texto, /^editar Caixa de nome/i);
        if (caixaNome !== undefined) await passo(a, 'Excel', 'ir para B3 pela Caixa de nome', 'set_value', { app: alvo, element_index: caixaNome, value: 'B3' });
        else anotar('Excel', 'Caixa de nome não apareceu na árvore');
        s = await passo(a, 'Excel', 'releitura', 'get_app_state', { app: alvo }, { tree: true });
        const formula = achar(s.texto, /^editar Barra de F[oó]rmulas/i);
        if (formula !== undefined) await passo(a, 'Excel', 'digitar na Barra de Fórmulas', 'type_text', { app: alvo, element_index: formula, text: 'houdini' });
        s = await passo(a, 'Excel', 'releitura', 'get_app_state', { app: alvo }, { tree: true });
        const grade = achar(s.texto, /^painel Planilha /i);
        if (grade !== undefined) await passo(a, 'Excel', 'rolar a grade', 'scroll', { app: alvo, element_index: grade, direction: 'down', pages: 1 });
        const celulas = linhasDaArvore(s.texto).filter((l) => /^item de dados|^dataitem|^c[eé]lula/i.test(l.texto)).length;
        anotar('Excel', `${celulas} células aparecem como elementos na árvore`);
      }
    }

    // ---- Bloco de Notas: janela nova ----
    console.log('\n-- Bloco de Notas');
    const antesN = pidsDe((await a.chamar('list_apps')).texto, /^notepad$/i);
    if (antesN.size) {
      anotar('Bloco de Notas', `já havia Bloco de Notas aberto (pid ${[...antesN].join(', ')}): pulado para não mexer em abas da pessoa`);
    } else {
      spawn('notepad.exe', [], { detached: true, stdio: 'ignore' }).unref();
      for (let i = 0; i < 30 && !pidNotepad; i++) {
        await esperar(500);
        pidNotepad = [...pidsDe((await a.chamar('list_apps')).texto, /^notepad$/i)].find((p) => !antesN.has(p)) ?? null;
      }
      if (!pidNotepad) {
        anotar('Bloco de Notas', 'a janela não apareceu em 15 s');
      } else {
        const alvo = `pid:${pidNotepad}`;
        let s = await passo(a, 'Bloco de Notas', 'janela nova', 'get_app_state', { app: alvo }, { tree: true });
        if (!/N[aã]o modificado/i.test(s.texto)) anotar('Bloco de Notas', 'aviso: a aba ativa não parece ser nova');
        const editor = achar(s.texto, /^documento Editor de texto|^editar Editor de texto|^documento|^editar/i);
        await passo(a, 'Bloco de Notas', 'digitar no editor por elemento', 'type_text', { app: alvo, element_index: editor, text: 'houdini-computer: type_text em segundo plano. ' });
        s = await passo(a, 'Bloco de Notas', 'releitura', 'get_app_state', { app: alvo }, { tree: true });
        const editor2 = achar(s.texto, /^documento Editor de texto|^editar Editor de texto|^documento|^editar/i);
        await passo(a, 'Bloco de Notas', 'trocar o texto todo', 'set_value', { app: alvo, element_index: editor2, value: 'houdini-computer: set_value em segundo plano.\nlinha 2\nlinha 3' });
        await passo(a, 'Bloco de Notas', 'rolar o editor', 'scroll', { app: alvo, element_index: editor2, direction: 'down', pages: 1 });
      }
    }
  } finally {
    await a.fechar();
  }

  // ===== Servidor B: liberação do mouse real, ações agrupadas no fim =========================================
  console.log('\n== Servidor B (HOUDINI_COMPUTER_MOUSE=1): mouse e teclado reais, uma vez cada');
  const b = await abrirCliente({ ...env, HOUDINI_COMPUTER_MOUSE: '1' });
  let primeiraChamadaB = null;
  try {
    if (pidNotepad && vivo(pidNotepad)) {
      const alvo = `pid:${pidNotepad}`;
      const s = await passo(b, 'Bloco de Notas', 'leitura (primeira chamada do servidor B)', 'get_app_state', { app: alvo }, { tree: true });
      primeiraChamadaB = s.ms;
      const j = limites(s.texto);
      if (j) {
        await passo(b, 'Bloco de Notas', 'clique por coordenada no meio do editor', 'real_click', { app: alvo, x: Math.round(j.w / 2), y: Math.round(j.h / 2) });
        await passo(b, 'Bloco de Notas', 'digitar no foco (SendInput)', 'real_type_text', { app: alvo, text: ' [mouse real]' });
        await passo(b, 'Bloco de Notas', 'colar pela área de transferência', 'real_paste_text', { app: alvo, text: ' [colado]' });
        await passo(b, 'Bloco de Notas', 'Ctrl+A', 'real_hotkey', { app: alvo, keys: 'ctrl+a' });
        await passo(b, 'Bloco de Notas', 'recusa de Alt+F4 (não chega ao runtime)', 'real_hotkey', { app: alvo, keys: 'alt+f4' });
        const s2 = await passo(b, 'Bloco de Notas', 'releitura', 'get_app_state', { app: alvo }, { tree: true });
        const ed = achar(s2.texto, /^documento Editor de texto|^editar Editor de texto|^documento|^editar/i);
        // Limpa o texto antes de fechar, para nenhuma restauração de sessão do Bloco de Notas guardar o teste.
        if (ed !== undefined) await passo(b, 'Bloco de Notas', 'limpar antes de fechar', 'set_value', { app: alvo, element_index: ed, value: '' });
      }
    }
    if (pidExcel && vivo(pidExcel)) {
      const alvo = `pid:${pidExcel}`;
      const s = await passo(b, 'Excel', 'leitura', 'get_app_state', { app: alvo }, { tree: true });
      primeiraChamadaB ??= s.ms;
      const j = limites(s.texto);
      if (j) {
        const cx = Math.round(j.w * 0.3);
        const cy = Math.round(j.h * 0.55);
        await passo(b, 'Excel', 'duplo clique numa célula (modo de edição)', 'real_click', { app: alvo, x: cx, y: cy, click_count: 2 });
        await passo(b, 'Excel', 'digitar na célula (SendInput)', 'real_type_text', { app: alvo, text: '42' });
        await passo(b, 'Excel', 'Enter', 'real_press_key', { app: alvo, key: 'enter' });
        await passo(b, 'Excel', 'arrastar para selecionar células', 'real_drag', { app: alvo, from_x: cx, from_y: cy, to_x: cx + 250, to_y: cy + 120 });
        await passo(b, 'Excel', 'clique direito (menu de contexto)', 'real_click', { app: alvo, x: cx, y: cy, button: 'right' });
        await passo(b, 'Excel', 'Esc fecha o menu', 'real_press_key', { app: alvo, key: 'escape' });
      }
    }

    // ---- Limpeza: fechar sem salvar ----
    console.log('\n-- Limpeza');
    if (pidNotepad) fechamento['Bloco de Notas'] = await fecharSemSalvar(b, 'Bloco de Notas', pidNotepad);
    if (pidExcel) fechamento.Excel = await fecharSemSalvar(b, 'Excel', pidExcel);
    for (const [app, como] of Object.entries(fechamento)) anotar(app, `fechamento: ${como}`);
  } finally {
    await b.fechar();
  }

  const bruto = { inicio: inicio.toISOString(), fim: new Date().toISOString(), msInit, ferramentas, primeiraChamadaA, primeiraChamadaB, registros, notas, fechamento };
  writeFileSync(join(PASTA_LOG, `roteiro-${inicio.toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(bruto, null, 2));
  escreverResultado(bruto);
  console.log('\nRESULTADO.md gravado.');
}

// ---------------------------------------------------------------------------------------------------------------

const MARCA = '<!-- análise manual: o roteiro preserva o que vem abaixo desta linha -->';

function escreverResultado(b) {
  const arquivo = join(AQUI, 'RESULTADO.md');
  const manual = existsSync(arquivo) && readFileSync(arquivo, 'utf8').includes(MARCA)
    ? readFileSync(arquivo, 'utf8').split(MARCA)[1]
    : '\n\n## Análise\n\n(preencher)\n';
  const fmt = (v) => (v == null ? '—' : String(v));
  const st = (r) => (r.ok == null ? '—' : r.ok ? 'ok' : 'erro');
  const tabela = [
    '| App | Etapa | Ferramenta | Resultado | ms | chars | tokens (chars/4) | delivery | verificação | Erro |',
    '|---|---|---|---|---:|---:|---:|---|---|---|',
    ...b.registros.map((r) => `| ${r.app} | ${r.etapa} | \`${r.ferramenta}\` | ${st(r)} | ${fmt(r.ms)} | ${fmt(r.chars)} | ${fmt(r.tokens)} | ${fmt(r.delivery)} | ${fmt(r.verificacao)} | ${r.erro ? r.erro.replace(/\|/g, '\\|').replace(/\s+/g, ' ') : ''} |`),
  ];
  const porApp = {};
  for (const r of b.registros) (porApp[r.app] ??= []).push(r);
  const resumo = Object.entries(porApp).filter(([app]) => app !== 'geral').map(([app, rs]) => {
    const acoes = rs.filter((r) => !['get_app_state', 'list_windows', 'list_apps', '—'].includes(r.ferramenta) && r.etapa !== 'limpeza');
    const funcionou = acoes.filter((r) => r.ok).map((r) => `\`${r.ferramenta}\` ${r.etapa} (${r.delivery ?? '?'})`);
    const falhou = acoes.filter((r) => r.ok === false).map((r) => `\`${r.ferramenta}\` ${r.etapa}`);
    const arvores = rs.filter((r) => r.ferramenta === 'get_app_state' && r.ok);
    const maior = arvores.reduce((m, r) => Math.max(m, r.chars ?? 0), 0);
    const media = arvores.length ? Math.round(arvores.reduce((s, r) => s + r.ms, 0) / arvores.length) : null;
    return [
      `### ${app}`,
      '',
      ...(b.notas[app] ?? []).map((n) => `- ${n}`),
      arvores.length ? `- Leitura da árvore: ${arvores.length}x, maior com ${maior} chars (~${Math.ceil(maior / 4)} tokens), média de ${media} ms.` : '- Leitura da árvore: nenhuma.',
      `- Funcionou: ${funcionou.length ? funcionou.join('; ') : 'nenhuma ação'}.`,
      `- Não funcionou: ${falhou.length ? falhou.join('; ') : 'nada'}.`,
      '',
    ].join('\n');
  });
  const texto = [
    '# Resultado do roteiro do houdini-computer',
    '',
    `> Gerado por \`node prototipos/houdini-computer/roteiro.mjs\` em ${b.inicio} (fim ${b.fim}). Só números e nomes de`,
    '> elementos de teste; o conteúdo das telas (abas do navegador, arquivos recentes) fica fora deste arquivo. O bruto vai',
    '> para `log/roteiro-*.json`, fora do git.',
    '',
    '## Números gerais',
    '',
    `- \`initialize\` do servidor: ${b.msInit} ms; ferramentas expostas: ${b.ferramentas}.`,
    `- Primeira chamada ao runtime (abre o PowerShell e compila o C#): ${b.primeiraChamadaA} ms no servidor A${b.primeiraChamadaB != null ? `, ${b.primeiraChamadaB} ms no servidor B (inclui ler a árvore)` : ''}.`,
    '- Tokens estimados como caracteres / 4 do texto que o agente recebe (cabeçalho + árvore).',
    '',
    '## Por app',
    '',
    ...resumo,
    '## Todas as chamadas',
    '',
    ...tabela,
    '',
    MARCA,
  ].join('\n');
  writeFileSync(arquivo, texto + manual);
}

main().catch((e) => { console.error(e); process.exit(1); });
