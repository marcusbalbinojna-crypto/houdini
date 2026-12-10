// node --test app/scripts/houdini-computer/travas.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LISTA_NEGADA, atalhoDeSistema, caminhosProtegidos, chaveDoApp, citaCaminhoProtegido, conferirExecutavel, cortarArgs,
  ehItemDeColar, ehProtegido, instrucaoDoServidor, modificadorDeSistema, protegidosDoAmbiente, protegidosNoAmbiente,
  teclaDeCaractereOuColar, tituloDoRemoto,
} from './travas.mjs';

const ENV = {
  APPDATA: 'C:\\Users\\Pessoa\\AppData\\Roaming',
  LOCALAPPDATA: 'C:\\Users\\Pessoa\\AppData\\Local',
  ProgramFiles: 'C:\\Program Files',
  'ProgramFiles(x86)': 'C:\\Program Files (x86)',
  SystemRoot: 'C:\\Windows',
};
const DADOS = 'C:\\Users\\Pessoa\\AppData\\Roaming\\orquestrador-app';
const BASE = 'C:\\Users\\Pessoa\\AppData\\Local\\Houdini\\servico\\0a1b2c3d4e5f';
const CAMINHOS = caminhosProtegidos({ dados: DADOS, baseDoServico: BASE, pastaInstalada: 'C:\\Users\\Pessoa\\AppData\\Local\\Programs\\Houdini' });

test('lista negada: cada nome, com caixa e ".exe" e caminho, é recusado (R2)', () => {
  for (const nome of LISTA_NEGADA.keys()) {
    assert.equal(conferirExecutavel({ executavel: nome }, { env: ENV })?.trava, 'R2', nome);
    assert.equal(conferirExecutavel({ executavel: `${nome.toUpperCase()}.EXE` }, { env: ENV })?.trava, 'R2', nome);
  }
  // `wt` é o atalho do Windows Terminal que o R2 cita; `ApplicationFrameHost` é a moldura de todo app da Loja (M5): o
  // app real é o processo da janela de dentro, e a moldura nunca é aprovada.
  for (const nome of ['powershell', 'pwsh', 'cmd', 'wscript', 'cscript', 'mshta', 'node', 'python', 'py', 'bash', 'wsl', 'regedit', 'taskschd', 'mmc', 'WindowsTerminal', 'wt', 'conhost', 'OpenConsole', 'ApplicationFrameHost']) {
    assert.equal(conferirExecutavel({ executavel: nome }, { env: ENV })?.trava, 'R2', nome);
  }
  assert.equal(conferirExecutavel({ executavel: 'C:\\Windows\\System32\\cmd.exe' }, { env: ENV })?.trava, 'R2');
  assert.equal(conferirExecutavel({ executavel: 'calc' }, { env: ENV }), null);
  assert.equal(conferirExecutavel({ executavel: 'excel' }, { env: ENV }), null);
});

test('launch_app: caminho fora das pastas de programas é recusado; dentro passa (R2)', () => {
  assert.equal(conferirExecutavel({ executavel: 'calc', caminho: 'C:\\Windows\\System32\\calc.exe' }, { env: ENV }), null);
  assert.equal(conferirExecutavel({ executavel: 'excel', caminho: 'C:\\Program Files\\Microsoft Office\\root\\Office16\\EXCEL.EXE' }, { env: ENV }), null);
  assert.equal(conferirExecutavel({ executavel: 'app', caminho: 'C:\\Program Files (x86)\\App\\app.exe' }, { env: ENV }), null);
  assert.equal(conferirExecutavel({ executavel: 'winget', caminho: 'C:\\Users\\Pessoa\\AppData\\Local\\Microsoft\\WindowsApps\\winget.exe' }, { env: ENV }), null);
  const fora = conferirExecutavel({ executavel: 'baixado', caminho: 'C:\\Users\\Pessoa\\Downloads\\baixado.exe' }, { env: ENV });
  assert.equal(fora.trava, 'R2');
  assert.match(fora.motivo, /fora das pastas de programas/);
  // "C:\Program Files Falso" não é "C:\Program Files".
  assert.equal(conferirExecutavel({ executavel: 'x', caminho: 'C:\\Program Files Falso\\x.exe' }, { env: ENV })?.trava, 'R2');
});

test('protegidos: Houdini, terminais e o executável do app (R8), nunca aprováveis', () => {
  assert.equal(conferirExecutavel({ executavel: 'Houdini' }, { env: ENV })?.trava, 'R8');
  assert.equal(conferirExecutavel({ executavel: 'terminais.exe' }, { env: ENV })?.trava, 'R8');
  assert.equal(conferirExecutavel({ executavel: 'electron' }, { appExe: 'C:\\repo\\node_modules\\electron\\dist\\electron.exe', env: ENV })?.trava, 'R8');
  assert.equal(ehProtegido('electron', ''), false);
  assert.equal(ehProtegido('Houdini.exe'), true);
});

test('citaCaminhoProtegido: literal, %APPDATA%, $env:APPDATA, ${env:APPDATA}, $APPDATA, ~, barras e caixa (R8)', () => {
  const casos = [
    'C:\\Users\\Pessoa\\AppData\\Roaming\\orquestrador-app\\computer\\estado.json',
    'Set-Content %APPDATA%\\orquestrador-app\\computer\\x.txt',
    'echo 1 > $env:APPDATA/Orquestrador-App/x',
    'Get-Item ${env:APPDATA}\\orquestrador-app',
    'cat $APPDATA/orquestrador-app/a',
    'ls ~/AppData/Roaming/orquestrador-app',
    'C:/USERS/PESSOA/APPDATA/ROAMING/ORQUESTRADOR-APP/ORQUESTRADOR.JSON',
    'abrir estado.json',
    'o selo.bin',
    'tarefas.json',
    'orquestrador.json',
  ];
  for (const c of casos) assert.equal(citaCaminhoProtegido(c, CAMINHOS, ENV), true, c);
  assert.equal(citaCaminhoProtegido('C:\\projetos\\notas.txt', CAMINHOS, ENV), false);
  assert.equal(citaCaminhoProtegido('git push origin main', CAMINHOS, ENV), false);
  assert.equal(citaCaminhoProtegido('', CAMINHOS, ENV), false);
});

test('citaCaminhoProtegido: a base do serviço inteira, com a geração, o --settings e o gancho dela (Decisão 152)', () => {
  const ger = `${BASE}\\a1b2c3d4e5f6`;
  assert.equal(citaCaminhoProtegido(`${ger}\\ganchos-1a2b3c4d.json`, CAMINHOS, ENV), true);
  assert.equal(citaCaminhoProtegido(`${ger}\\scripts\\gancho.cjs`, CAMINHOS, ENV), true);
  assert.equal(citaCaminhoProtegido('%LOCALAPPDATA%\\Houdini\\servico\\0a1b2c3d4e5f\\a1b2c3d4e5f6\\ganchos-1a2b3c4d.json', CAMINHOS, ENV), true);
  assert.equal(citaCaminhoProtegido('$env:LOCALAPPDATA/Houdini/servico/0a1b2c3d4e5f/x/scripts/gancho.cjs', CAMINHOS, ENV), true);
  assert.equal(citaCaminhoProtegido('/c/Users/Pessoa/AppData/Local/Houdini/servico/0a1b2c3d4e5f/computer/x/travas.mjs', CAMINHOS, ENV), true);
  assert.equal(citaCaminhoProtegido('C:\\Users\\Pessoa\\AppData\\Local\\Programs\\Houdini\\resources\\app.asar', CAMINHOS, ENV), true);
  assert.equal(citaCaminhoProtegido('C:\\Users\\Pessoa\\AppData\\Local\\Temp\\x.txt', CAMINHOS, ENV), false);
});

test('ORQ_APP_PROTEGIDOS vai e volta', () => {
  assert.deepEqual(protegidosDoAmbiente(protegidosNoAmbiente(CAMINHOS)), CAMINHOS.map((c) => c.caminho));
  assert.deepEqual(protegidosDoAmbiente(undefined), []);
  // Sem pasta instalada (dev), a pasta resources não entra.
  assert.equal(caminhosProtegidos({ dados: DADOS, baseDoServico: BASE }).length, 4);
});

test('teclaDeCaractereOuColar: cada tecla da tabela do DESIGN (R3)', () => {
  const casos = {
    a: 'caractere', A: 'caractere', '1': 'caractere', 'ç': 'caractere', space: 'caractere', num0: 'caractere', num9: 'caractere',
    oem_1: 'caractere', decimal: 'caractere', 'shift+a': 'caractere', 'ctrl+alt+q': 'caractere', 'altgr+q': 'caractere', 'ctrl+alt+shift+w': 'caractere',
    'ctrl+v': 'colar', 'ctrl+shift+v': 'colar', 'shift+insert': 'colar', 'ctrl+alt+v': 'colar', 'Shift+Ins': 'colar',
    'shift+f10': 'menu', apps: 'menu', contextmenu: 'menu',
    enter: null, tab: null, escape: null, left: null, up: null, f1: null, f24: null, 'ctrl+a': null, 'ctrl+c': null, 'ctrl+z': null,
    'shift+tab': null, 'alt+a': null, 'win+v': null, 'ctrl+x': null,
  };
  for (const [tecla, esperado] of Object.entries(casos)) assert.equal(teclaDeCaractereOuColar(tecla), esperado, tecla);
});

test('ehItemDeColar: "Colar", "colar texto", "Paste" sim; "Copiar" não', () => {
  assert.equal(ehItemDeColar('Colar'), true);
  assert.equal(ehItemDeColar('colar texto'), true);
  assert.equal(ehItemDeColar('Paste'), true);
  assert.equal(ehItemDeColar('&Colar\tCtrl+V'), true);
  assert.equal(ehItemDeColar('Copiar'), false);
  assert.equal(ehItemDeColar(''), false);
});

test('atalhos de sistema e modificador Windows (R4)', () => {
  for (const a of ['alt+f4', 'win+r', 'alt+tab', 'ctrl+alt+delete', 'ctrl+shift+esc', 'ctrl+escape', 'alt+space', 'sleep', 'altgr+f4']) assert.ok(atalhoDeSistema(a), a);
  for (const a of ['ctrl+a', 'enter', 'alt+f', 'ctrl+shift+n']) assert.equal(atalhoDeSistema(a), null, a);
  assert.ok(modificadorDeSistema('ctrl+win'));
  assert.equal(modificadorDeSistema('ctrl+shift'), null);
});

test('cliente remoto: chave com o título cortado (Decisão 148)', () => {
  assert.equal(tituloDoRemoto('Domínio - 10.0.0.5 - Conexão de Área de Trabalho Remota'), 'dominio');
  assert.equal(tituloDoRemoto('Domínio Contábil [10.0.0.5]'), 'dominio contabil');
  assert.equal(chaveDoApp('mstsc', 'Domínio - servidor'), 'mstsc|dominio');
  assert.equal(chaveDoApp('MSRDC.exe', 'Folha [RemoteApp]'), 'msrdc|folha');
  assert.equal(chaveDoApp('mstsc', 'Outro servidor - 10.0.0.9'), 'mstsc|outro servidor');
  assert.equal(chaveDoApp('EXCEL.EXE', 'Pasta1 - Excel'), 'excel');
});

test('cortarArgs: corta em 200 e redige texto sensível (C8)', () => {
  const longo = 'x'.repeat(500);
  const r = cortarArgs({ app: 'calc', text: longo, n: 3 });
  assert.ok(r.text.startsWith('x'.repeat(200)));
  assert.ok(r.text.length < 230);
  assert.equal(r.n, 3);
  assert.deepEqual(cortarArgs({ text: 'segredo', value: 'outro', app: 'a' }, true), { text: '[redacted]', value: '[redacted]', app: 'a' });
});

test('instrução do servidor por papel (Decisão 149)', () => {
  const tarefa = instrucaoDoServidor('tarefa');
  assert.match(tarefa, /O pedido da Tarefa foi escrito e salvo pelo Marcus e é o pedido explícito/);
  assert.doesNotMatch(tarefa, /sem pedido explícito da pessoa/);
  for (const papel of ['conversa', 'orquestrador', 'worker', undefined, '']) {
    const t = instrucaoDoServidor(papel);
    assert.match(t, /sem pedido explícito da pessoa nesta conversa/);
    assert.doesNotMatch(t, /O pedido da Tarefa/);
    assert.match(t, /Nunca digite senha/);
  }
  assert.match(tarefa, /Nunca digite senha/);
  assert.match(tarefa, /^Computer use do Houdini no Windows, em dois modos\./);
});
