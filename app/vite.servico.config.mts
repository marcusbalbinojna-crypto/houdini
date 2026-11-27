// Build do serviço de terminais num arquivo só (Decisões 88 e 101): `out/servico/servico.cjs`, com o xterm dentro e
// o node-pty de fora (ele carrega o .node e o conpty de node_modules\node-pty, que vai inteiro para a pasta da
// geração). Roda no Node comum: no app empacotado, pela cópia do executável com ELECTRON_RUN_AS_NODE=1.
import { builtinModules } from 'node:module'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const externos = ['node-pty', ...builtinModules, ...builtinModules.map((m) => `node:${m}`)]

export default defineConfig({
  resolve: { alias: { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) } },
  publicDir: false,
  ssr: { target: 'node', noExternal: true, external: ['node-pty'] },
  build: {
    ssr: 'src/servico/index.ts',
    outDir: 'out/servico',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    rolldownOptions: {
      external: externos,
      output: { format: 'cjs', entryFileNames: 'servico.cjs' }
    }
  }
})
