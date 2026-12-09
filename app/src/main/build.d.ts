// Constantes que o electron-vite põe no build do processo principal (`electron.vite.config.mts`, `main.define`).

/**
 * Computer use (DESIGN_COMPUTER_USE_NO_APP, Decisão 152): o SHA-256 de cada arquivo do servidor houdini-computer
 * (`servidor.mjs`, `travas.mjs`, `canalDoApp.mjs`, `runtime.ps1`, `tela.ps1`) e do `scripts/gancho.cjs`, tirados da
 * fonte na hora do build. O app confere a fonte instalada contra eles uma vez por execução.
 */
declare const __COMPUTER_HASHES__: Record<string, string>
declare const __GANCHO_HASH__: string
