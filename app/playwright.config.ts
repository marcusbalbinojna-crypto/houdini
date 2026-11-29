// `npm run e2e`: abre o app de verdade (Electron) pelo Playwright e confere a janela. Não entra no `check`: é lento e
// abre janela. O script compila antes (`npm run build`); o teste usa o `out/` que o build deixou.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // Um app por vez: cada rodada tem pasta de dados e serviço de terminais próprios.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  outputDir: './test-results'
})
