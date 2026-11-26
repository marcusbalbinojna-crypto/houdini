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
