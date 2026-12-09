import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const shared = { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) }

/**
 * Computer use (DESIGN_COMPUTER_USE_NO_APP, Decisão 152): o hash de cada arquivo do servidor e do gancho, tirado da
 * fonte no build. O app instalado confere a fonte contra eles e copia o servidor só se baterem.
 */
const sha256 = (relativo: string): string => createHash('sha256').update(readFileSync(new URL(relativo, import.meta.url))).digest('hex')
const ARQUIVOS_DO_COMPUTER = ['servidor.mjs', 'travas.mjs', 'canalDoApp.mjs', 'runtime.ps1', 'tela.ps1']
const hashesDoComputer = Object.fromEntries(ARQUIVOS_DO_COMPUTER.map((a) => [a, sha256(`./scripts/houdini-computer/${a}`)]))

export default defineConfig({
  main: {
    resolve: { alias: shared },
    define: {
      __COMPUTER_HASHES__: JSON.stringify(hashesDoComputer),
      __GANCHO_HASH__: JSON.stringify(sha256('./scripts/gancho.cjs'))
    }
  },
  preload: {
    resolve: { alias: shared },
    build: {
      // A janela roda em modo restrito (sandbox): o preload precisa sair num arquivo só.
      externalizeDeps: false
    }
  },
  renderer: {
    resolve: { alias: shared },
    plugins: [react()]
  }
})
