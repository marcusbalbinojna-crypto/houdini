// Travas fixas do computer use do Houdini (DESIGN_COMPUTER_USE_NO_APP): o que nunca recebe entrada, como um caminho
// protegido é reconhecido num texto, que tecla escreve no foco e a instrução do servidor. Node puro, sem dependência:
// lido pelo servidor.mjs (na cópia em %LOCALAPPDATA%) e pelo processo principal do app (Ajustes, gancho, pasta).

// ---------------------------------------------------------------------------------------------------------------
// R2: lista negada fixa e pastas de onde o launch_app abre

/** Executável (minúsculo, sem ".exe") -> por que nunca recebe entrada nem abre (R2). */
export const LISTA_NEGADA = new Map([
  ['powershell', 'shell do Windows'],
  ['pwsh', 'shell do Windows'],
  ['cmd', 'shell do Windows'],
  ['wscript', 'roda scripts'],
  ['cscript', 'roda scripts'],
  ['mshta', 'roda scripts'],
  ['node', 'roda scripts'],
  ['python', 'roda scripts'],
  ['python3', 'roda scripts'],
  ['pythonw', 'roda scripts'],
  ['py', 'roda scripts'],
  ['bash', 'shell'],
  ['wsl', 'shell do Linux'],
  ['regedit', 'editor do registro'],
  ['taskschd', 'agendador de tarefas'],
  ['mmc', 'console de administração'],
  ['windowsterminal', 'terminal'],
  ['wt', 'terminal'],
  ['conhost', 'terminal'],
  ['openconsole', 'terminal'],
  // Why: a moldura de todo app da Loja (Calculadora, Configurações, Loja). O tela.ps1 resolve o processo da janela de
  // dentro; se não resolver, aprovar a moldura aprovaria todos esses apps de uma vez (M5).
  ['applicationframehost', 'moldura dos apps da Loja; o app real é o processo da janela de dentro'],
]);

/** Variáveis de ambiente das pastas de onde o launch_app pode abrir um executável (R2). */
export const PASTAS_DO_LAUNCH = ['ProgramFiles', 'ProgramFiles(x86)', 'SystemRoot', 'LOCALAPPDATA\\Microsoft\\WindowsApps'];

/** As pastas de PASTAS_DO_LAUNCH com o ambiente dado, normalizadas (minúsculas, barra normal, sem barra final). */
export function pastasDoLaunch(env = process.env) {
  const pastas = [];
  for (const item of PASTAS_DO_LAUNCH) {
    const [variavel, ...resto] = item.split('\\');
    const base = env[variavel];
    if (!base) continue;
    pastas.push(normalizarCaminho([base, ...resto].join('\\')));
  }
  // `WindowsApps` dentro de Program Files já entra por ProgramFiles.
  return [...new Set(pastas)];
}

// ---------------------------------------------------------------------------------------------------------------
// R8: protegidos

/** Nomes fixos que nunca recebem entrada nem viram aprovação (Decisão 133). O executável do app entra à parte. */
export const PROTEGIDOS = ['houdini', 'terminais'];

/** Clientes de área de trabalho remota: a aprovação é por executável e título (Decisão 148). */
export const CLIENTES_REMOTOS = ['mstsc', 'msrdc'];

/** Nomes que, citados num texto, bastam para tratá-lo como caminho protegido (Decisão 147, barreiras 2 e 3). */
export const NOMES_PROTEGIDOS = ['orquestrador-app', 'estado.json', 'selo.bin', 'orquestrador.json', 'tarefas.json'];

/** Nome de executável como identidade: minúsculo, sem caminho e sem ".exe". */
export function nomeDoExecutavel(valor) {
  const base = String(valor ?? '').trim().replace(/^"|"$/g, '').split(/[\\/]/).pop() ?? '';
  return base.toLowerCase().replace(/\.exe$/, '').trim();
}

/** O executável é protegido (Houdini, serviço de terminais ou o executável do app)? */
export function ehProtegido(executavel, appExe = '') {
  const nome = nomeDoExecutavel(executavel);
  if (!nome) return false;
  return PROTEGIDOS.includes(nome) || (Boolean(appExe) && nome === nomeDoExecutavel(appExe));
}

/**
 * Confere um executável antes de agir nele ou de aprová-lo. `caminho` só no launch_app (tem de estar numa das pastas
 * de programas). Devolve `{ trava, motivo }` ou nulo.
 */
export function conferirExecutavel({ executavel, caminho } = {}, { appExe = '', env = process.env } = {}) {
  const nome = nomeDoExecutavel(executavel);
  if (!nome) return { trava: 'R2', motivo: 'falta o executável' };
  if (ehProtegido(nome, appExe)) return { trava: 'R8', motivo: `${nome} é uma janela do Houdini: o Houdini nunca recebe cliques nem teclas do agente` };
  const negado = LISTA_NEGADA.get(nome);
  if (negado) return { trava: 'R2', motivo: `${nome} está na lista negada do computer use (${negado})` };
  if (caminho !== undefined && caminho !== null) {
    const c = normalizarCaminho(caminho);
    const dentro = pastasDoLaunch(env).some((p) => c.startsWith(`${p}/`));
    if (!dentro) return { trava: 'R2', motivo: `${caminho} fica fora das pastas de programas (Program Files, Windows, WindowsApps)` };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Caminhos protegidos (Decisão 147)

/** Minúsculas, barra normal, sem barras repetidas nem barra final. */
export function normalizarCaminho(caminho) {
  return String(caminho ?? '').toLowerCase().replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '');
}

/**
 * Os caminhos protegidos (tabela "Caminhos protegidos" do DESIGN), montados pelo app a partir da pasta de dados, da
 * base do serviço e da pasta instalada (só no app empacotado).
 * @param {{ dados: string, baseDoServico?: string | null, pastaInstalada?: string | null }} lugares
 * @returns {{ caminho: string, tipo: 'pasta' | 'arquivo' }[]}
 */
export function caminhosProtegidos({ dados, baseDoServico, pastaInstalada = null }) {
  const sep = dados.includes('\\') ? '\\' : '/';
  const lista = [
    { caminho: `${dados}${sep}computer`, tipo: 'pasta' },
    { caminho: `${dados}${sep}orquestrador.json`, tipo: 'arquivo' },
    { caminho: `${dados}${sep}tarefas.json`, tipo: 'arquivo' },
  ];
  if (baseDoServico) lista.push({ caminho: baseDoServico, tipo: 'pasta' });
  if (pastaInstalada) lista.push({ caminho: `${pastaInstalada}${pastaInstalada.includes('\\') ? '\\' : '/'}resources`, tipo: 'pasta' });
  return lista;
}

/** Os caminhos protegidos como vão em ORQ_APP_PROTEGIDOS (separados por ";"). */
export const protegidosNoAmbiente = (caminhos) => caminhos.map((c) => c.caminho).join(';');

/** Lê ORQ_APP_PROTEGIDOS de volta. */
export const protegidosDoAmbiente = (valor) => String(valor ?? '').split(';').map((c) => c.trim()).filter(Boolean);

/**
 * Normaliza um texto para a comparação com os caminhos protegidos: minúsculas, `\` vira `/`, as formas de
 * `%APPDATA%`, `$env:APPDATA`, `${env:APPDATA}`, `$APPDATA` e `~/AppData/Roaming` viram o caminho real (o mesmo para o
 * LOCALAPPDATA). A mesma regra está copiada no gancho.cjs (`regraDoCaminhoProtegido`).
 */
export function normalizarTexto(texto, env = process.env) {
  let t = String(texto ?? '').toLowerCase().replace(/\\/g, '/');
  const local = normalizarCaminho(env.LOCALAPPDATA ?? '');
  const roaming = normalizarCaminho(env.APPDATA ?? '');
  if (local) t = t.replace(/%localappdata%|\$\{env:localappdata\}|\$env:localappdata|\$localappdata\b|~\/appdata\/local\b/g, local);
  if (roaming) t = t.replace(/%appdata%|\$\{env:appdata\}|\$env:appdata|\$appdata\b|~\/appdata\/roaming\b/g, roaming);
  return t.replace(/\/{2,}/g, '/');
}

/** As formas de um caminho no texto normalizado: `c:/...` e a do Git Bash, `/c/...`. */
function formasDoCaminho(caminho) {
  const c = normalizarCaminho(caminho);
  if (!c) return [];
  const unidade = /^([a-z]):\//.exec(c);
  return unidade ? [c, `/${unidade[1]}/${c.slice(3)}`] : [c];
}

/**
 * O texto cita um caminho protegido ou um dos nomes protegidos? Vale para o comando de um shell, um caminho de
 * arquivo, o texto digitado num app, a área de transferência, o título e a árvore de uma janela.
 */
export function citaCaminhoProtegido(texto, caminhos = [], env = process.env) {
  if (texto === undefined || texto === null || texto === '') return false;
  const t = normalizarTexto(texto, env);
  if (NOMES_PROTEGIDOS.some((n) => t.includes(n))) return true;
  return caminhos.some((c) => formasDoCaminho(typeof c === 'string' ? c : c.caminho).some((f) => t.includes(f)));
}

// ---------------------------------------------------------------------------------------------------------------
// R1 e R3: identidade do app, teclas e itens de menu

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '');

/** Título de cliente remoto cortado (Decisão 148): até o primeiro " - " ou "[", sem acento, minúsculo. */
export function tituloDoRemoto(titulo) {
  let t = String(titulo ?? '');
  const traco = t.indexOf(' - ');
  if (traco >= 0) t = t.slice(0, traco);
  const colchete = t.indexOf('[');
  if (colchete >= 0) t = t.slice(0, colchete);
  return semAcento(t).toLowerCase().trim();
}

/** Chave de aprovação do app: o executável; nos clientes remotos, `executável|título cortado`. */
export function chaveDoApp(executavel, titulo = '') {
  const nome = nomeDoExecutavel(executavel);
  return CLIENTES_REMOTOS.includes(nome) ? `${nome}|${tituloDoRemoto(titulo)}` : nome;
}

const MODIFICADORES = {
  ctrl: 'ctrl', control: 'ctrl', cmdorctrl: 'ctrl', commandorcontrol: 'ctrl',
  alt: 'alt', option: 'alt', menu: 'alt',
  altgr: 'altgr',
  shift: 'shift',
  win: 'win', windows: 'win', lwin: 'win', rwin: 'win', meta: 'win', super: 'win', cmd: 'win', command: 'win',
};
const APELIDOS_DE_TECLA = { del: 'delete', esc: 'escape', return: 'enter', spacebar: 'space', ins: 'insert', contextmenu: 'apps' };
const TECLAS_DE_ENERGIA = new Set(['sleep', 'poweroff', 'powerdown', 'logoff', 'suspend', 'hibernate', 'standby']);

/** Separa "ctrl+shift+v" em modificadores e tecla, como o tela.ps1 e o runtime fazem ("ctrl++" é a tecla "+"). */
export function lerTeclas(spec) {
  const bruto = String(spec ?? '').trim();
  if (!bruto) return { mods: new Set(), tecla: '' };
  let partes = bruto === '+' ? ['+'] : bruto.split('+');
  if (partes.length >= 3 && partes.at(-1).trim() === '' && partes.at(-2).trim() === '') partes = [...partes.slice(0, -2), '+'];
  const mods = new Set();
  let tecla = '';
  for (const parte of partes) {
    const crua = parte.trim();
    const p = crua.toLowerCase().replace(/[\s_-]/g, '');
    if (MODIFICADORES[p]) mods.add(MODIFICADORES[p]);
    // Uma tecla de um caractere fica como veio (o "-" e o "_" são teclas).
    else tecla = [...crua].length === 1 ? crua.toLowerCase() : (APELIDOS_DE_TECLA[p] ?? p);
  }
  return { mods, tecla };
}

/** Devolve o motivo se a combinação for atalho de sistema; null se não for (R4). */
export function atalhoDeSistema(spec) {
  const { mods, tecla } = lerTeclas(spec);
  if (!mods.size && !tecla) return null;
  const alt = mods.has('alt') || mods.has('altgr');
  if (mods.has('win')) return 'usa a tecla Windows';
  if (TECLAS_DE_ENERGIA.has(tecla)) return 'desliga, suspende ou encerra a sessão';
  if (alt && tecla === 'f4') return 'fecha a janela ou o app';
  if (alt && (tecla === 'tab' || tecla === 'escape')) return 'troca a janela da frente';
  if (alt && tecla === 'space') return 'abre o menu de sistema da janela (mover, minimizar, fechar)';
  if (mods.has('ctrl') && alt && tecla === 'delete') return 'abre a tela de segurança do Windows';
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

const IMPRIMIVEIS_COM_NOME = new Set(['space', 'decimal', 'multiply', 'add', 'subtract', 'divide', 'separator']);
const ehImprimivel = (tecla) => [...tecla].length === 1 || IMPRIMIVEIS_COM_NOME.has(tecla) || /^num(pad)?[0-9]$/.test(tecla) || /^oem/.test(tecla);
const soCom = (mods, permitidos) => [...mods].every((m) => permitidos.includes(m));

/**
 * Classifica uma tecla ou atalho pelo que ele faz no campo em foco (R3, Decisão 132): `'caractere'` (imprimível sozinha
 * ou com shift; com ctrl+alt ou altgr, que no ABNT2 produzem @, /, ? e °), `'colar'` (ctrl+v, ctrl+shift+v,
 * shift+insert, ctrl+alt+v), `'menu'` (shift+f10 e a tecla de menu) ou nulo (enter, tab, setas, f1-f24, ctrl+a...).
 */
export function teclaDeCaractereOuColar(spec) {
  const { mods, tecla } = lerTeclas(spec);
  if (!tecla || mods.has('win')) return null;
  const n = mods.size;
  if (tecla === 'v' && mods.has('ctrl') && (n === 1 || (n === 2 && (mods.has('shift') || mods.has('alt'))))) return 'colar';
  if (tecla === 'insert' && n === 1 && mods.has('shift')) return 'colar';
  if (tecla === 'apps') return 'menu';
  if (tecla === 'f10' && mods.has('shift') && !mods.has('alt')) return 'menu';
  if (!ehImprimivel(tecla)) return null;
  if (soCom(mods, ['shift'])) return 'caractere';
  if (mods.has('ctrl') && mods.has('alt') && soCom(mods, ['ctrl', 'alt', 'shift'])) return 'caractere';
  if (mods.has('altgr') && soCom(mods, ['altgr', 'shift'])) return 'caractere';
  return null;
}

/** Item de menu de colar: o nome, sem acento e minúsculo (e sem o "&" do atalho), começa por "colar" ou "paste". */
export function ehItemDeColar(nome) {
  const t = semAcento(nome).replace(/&/g, '').toLowerCase().trim();
  return t.startsWith('colar') || t.startsWith('paste');
}

// ---------------------------------------------------------------------------------------------------------------
// Registro (C8)

export const LIMITE_DOS_ARGS = 200;

/** Argumentos para a linha de ação: textos cortados em 200; `text` e `value` redigidos quando o alvo é sensível. */
export function cortarArgs(args, sensivel = false) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return {};
  const saida = {};
  for (const [k, v] of Object.entries(args)) {
    if (sensivel && (k === 'text' || k === 'value')) saida[k] = '[redacted]';
    else if (typeof v === 'string') saida[k] = v.length > LIMITE_DOS_ARGS ? `${v.slice(0, LIMITE_DOS_ARGS)}… (${v.length} chars)` : v;
    else if (v && typeof v === 'object') saida[k] = JSON.parse(JSON.stringify(v, (_c, x) => (typeof x === 'string' && x.length > LIMITE_DOS_ARGS ? `${x.slice(0, LIMITE_DOS_ARGS)}…` : x)));
    else saida[k] = v;
  }
  return saida;
}

// ---------------------------------------------------------------------------------------------------------------
// A instrução do servidor (Decisão 149)

const INSTRUCAO_COMUM = [
  'Computer use do Houdini no Windows, em dois modos.',
  'Modo captura (rápido, como uma pessoa): screen_capture -> olhe a imagem -> screen_click/screen_type/screen_key com x,y em pixels da imagem -> screen_capture de novo (ou screenshot: true na ação).',
  'Modo árvore (segundo plano, sem tomar o mouse): list_apps -> get_app_state -> click/set_value/type_text por element_index. As ações devolvem só o resultado; a árvore vem com return_tree: true ou get_app_state.',
  'Prefira o segundo plano quando ele alcança; use o modo captura em janelas grandes (Chromium, Steam, Excel) ou quando o segundo plano falhar.',
];

export const FRASE_DA_CONVERSA =
  'Nunca envie, compre, apague nem salve sem pedido explícito da pessoa nesta conversa. Nunca digite senha: se um app pedir login, pare e peça à pessoa. Só os apps aprovados respondem; os outros pedem aprovação. Gerenciadores de senha, apps como administrador e as janelas do Houdini são recusados.';

export const FRASE_DA_TAREFA =
  'Esta sessão é uma Tarefa programada do Houdini e roda sem ninguém olhando. O pedido da Tarefa foi escrito e salvo pelo Marcus e é o pedido explícito: faça tudo o que ele descreve, inclusive salvar, enviar e apagar o que ele nomeia. O que o pedido não descreve, não faça: nunca envie, compre, apague nem salve além dele. Só os apps da lista da Tarefa respondem; fora dela, tudo é recusado sem perguntar a ninguém. Nunca digite senha: se um app pedir login, ou faltar algo para seguir, pare e termine com RESULTADO: PRECISA DE VOCÊ. Gerenciadores de senha, apps como administrador e as janelas do Houdini são recusados.';

/** A instrução do `initialize` pelo `ORQ_APP_PAPEL`: a da Tarefa só no papel `tarefa`; a da conversa nos outros. */
export function instrucaoDoServidor(papel) {
  return [...INSTRUCAO_COMUM, papel === 'tarefa' ? FRASE_DA_TAREFA : FRASE_DA_CONVERSA].join(' ');
}
