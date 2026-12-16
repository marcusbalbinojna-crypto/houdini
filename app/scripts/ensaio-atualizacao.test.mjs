// A guarda do build de ensaio que roda antes de qualquer instalador (revisão da U3, achado 4): o appId define a chave
// de registro e, com ela, a pasta que o instalador troca. Importar o roteiro não roda o ensaio.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as ensaio from './ensaio-atualizacao.mjs'

/** Como o electron-builder 26 grava o builder-effective-config.yaml na pasta de saída. */
const efetiva = (troca = {}) => {
  const v = { appId: 'com.marcus.houdini.ensaio', productName: 'Ensaio Houdini', shortcutName: 'Ensaio Houdini', uninstallDisplayName: 'Ensaio Houdini', ...troca }
  return [
    'directories:',
    '  output: C:\\Users\\x\\AppData\\Local\\Temp\\houdini-ensaio-abc\\build-0.0.1',
    '  buildResources: resources',
    `appId: ${v.appId}`,
    `productName: ${v.productName}`,
    'extraMetadata:',
    '  name: houdini-ensaio',
    "  version: 0.0.1",
    'nsis:',
    '  oneClick: false',
    '  perMachine: false',
    `  shortcutName: ${v.shortcutName}`,
    `  uninstallDisplayName: ${v.uninstallDisplayName}`,
    '  artifactName: Ensaio-Houdini-Setup-${version}.${ext}',
    'electronVersion: 45.4.1',
    ''
  ].join('\n')
}

describe('configuração efetiva do build de ensaio (achado 4)', () => {
  it('a do ensaio passa', () => {
    assert.deepEqual(ensaio.conferirConfigDoBuild(efetiva()), [])
    assert.deepEqual(ensaio.conferirConfigDoBuild(efetiva({ productName: "'Ensaio Houdini'", appId: '"com.marcus.houdini.ensaio"' })), [])
  })

  it('appId do Houdini real, nome que começa por "Houdini" ou atalho com o nome do Houdini: recusa antes de instalar', () => {
    assert.match(ensaio.conferirConfigDoBuild(efetiva({ appId: 'com.marcus.houdini' })).join(), /appId/)
    assert.match(ensaio.conferirConfigDoBuild(efetiva({ productName: 'Houdini' })).join(), /productName/)
    assert.match(ensaio.conferirConfigDoBuild(efetiva({ productName: 'Houdini Ensaio' })).join(), /productName/)
    assert.match(ensaio.conferirConfigDoBuild(efetiva({ shortcutName: 'Houdini' })).join(), /shortcutName/)
    assert.match(ensaio.conferirConfigDoBuild(efetiva({ uninstallDisplayName: 'Houdini' })).join(), /uninstallDisplayName/)
    assert.match(ensaio.conferirConfigDoBuild('').join(), /appId/)
  })
})

describe('U4: as telas inteiras depois de atualizar', () => {
  const historico = ['Claude Code v2.1.332', '> ENSAIO AUTOMÁTICO DA ATUALIZAÇÃO DO HOUDINI (U4)', 'Vou rodar o ping.', 'linha 4', 'linha 5', 'linha 6', 'linha 7', 'linha 8']
  const viva = (s) => [`⎿  Running… (${s}s · timeout 10m)`, `✶ Recombobulating… (${s}s · ↓ 343 tokens)`, '─────', '❯', '─────', 'Opus 5.5 · ensaio-u4', '? for shortcuts', '']
  it('a área viva (contador, spinner, rodapé) e o marcador que pisca podem mudar; o histórico, não', () => {
    const antes = [...historico, '● Bash(ping -n 200 127.0.0.1)', ...viva(7)].join('\r\n')
    const depois = [...historico, '  Bash(ping -n 200 127.0.0.1)', ...viva(31), 'Resposta de 127.0.0.1'].join('\r\n')
    const r = ensaio.telaInteira(antes, depois)
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.ok(r.faltam.length >= 2)
    // Sem tirar o marcador, a linha da ferramenta (no histórico) reprovaria.
    assert.ok(!r.faltam.some((l) => l.includes('Bash(ping')))
  })
  it('uma linha do histórico que some reprova', () => {
    const antes = [...historico, '● Bash(ping -n 200 127.0.0.1)', ...viva(7)].join('\n')
    const depois = [historico[0], ...historico.slice(2), '● Bash(ping -n 200 127.0.0.1)', ...viva(9)].join('\n')
    const r = ensaio.telaInteira(antes, depois)
    assert.equal(r.ok, false)
    assert.deepEqual(r.historico, ['> ENSAIO AUTOMÁTICO DA ATUALIZAÇÃO DO HOUDINI (U4)'])
  })
})

describe('o estado lido na janela do app', () => {
  it('lê o estado inteiro de dentro do `{ versao, estado }` que o window.orq.estado() devolve', async () => {
    const estado = {
      agora: 1,
      atualizacao: { situacao: 'pronta' },
      servico: { situacao: 'ligado' },
      sessoes: [{ id: 'T-1', estado: 'working', encerrada: false, claudeSessionId: 'c-1', retomada: null, titulo: 'fica de fora' }]
    }
    const janela = { orq: { estado: async () => ({ versao: 7, estado }) } }
    const lido = await new Function('window', `return ${ensaio.LER_ESTADO_NA_JANELA}`)(janela)
    assert.deepEqual(lido.atualizacao, { situacao: 'pronta' })
    assert.deepEqual(lido.servico, { situacao: 'ligado' })
    assert.deepEqual(lido.sessoes, [{ id: 'T-1', estado: 'working', encerrada: false, claudeSessionId: 'c-1', retomada: null }])
    assert.equal(lido.json, JSON.stringify(estado))
  })
})

describe('U4: o script do orquestrador de ensaio', () => {
  it('é um módulo válido (só roda dentro do agente de ensaio)', async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { spawnSync } = await import('node:child_process')
    const pasta = mkdtempSync(join(tmpdir(), 'ensaio-orq-'))
    try {
      const arquivo = join(pasta, 'ensaio-orq.mjs')
      writeFileSync(arquivo, ensaio.scriptDoOrquestrador(pasta))
      const r = spawnSync(process.execPath, ['--check', arquivo], { encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })
})

describe('U4: a limpeza só pega o que os agentes do ensaio abriram (revisão, achado 8)', () => {
  const p = (pid, pai, nome, criado, linha = '') => ({ pid, pai, nome, criado: `2026-11-26T10:00:${String(criado).padStart(2, '0')}Z`, linha })
  it('descendentes pela árvore, com a hora de criação; um ping alheio não entra, nem um filho de PID reaproveitado', () => {
    const lista = [
      p(10, 1, 'claude.exe', 5, 'claude --session-id do-ensaio'),
      p(11, 10, 'bash.exe', 6),
      p(12, 11, 'PING.EXE', 7, 'ping -n 200 127.0.0.1'),
      p(20, 1, 'bash.exe', 1),
      p(21, 20, 'PING.EXE', 8, 'ping -n 200 127.0.0.1'),
      // Filho de um processo antigo que tinha o PID 10 antes do claude do ensaio: nasceu antes dele.
      p(30, 10, 'node.exe', 2)
    ]
    const d = ensaio.descendentesDe(lista, (x) => x.nome === 'claude.exe' && x.linha.includes('do-ensaio'))
    assert.deepEqual(d.map((x) => x.pid), [11, 12])
  })
})

describe('U4: a tela sem os códigos do terminal', () => {
  it('o avanço do cursor vira espaço (o Claude Code às vezes desenha os espaços assim)', () => {
    const ESC = String.fromCharCode(27)
    assert.equal(ensaio.semAnsi(`Bash(ping${ESC}[1C-n${ESC}[1C200${ESC}[2C127.0.0.1)${ESC}[38;2;1;2;3m!`), 'Bash(ping -n 200  127.0.0.1)!')
  })
})
