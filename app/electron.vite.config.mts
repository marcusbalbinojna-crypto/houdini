import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const shared = { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) }

export default defineConfig({
  main: {
    resolve: { alias: shared }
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
