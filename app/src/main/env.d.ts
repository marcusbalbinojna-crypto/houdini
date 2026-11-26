// Variáveis do build que o electron-vite grava só no processo principal (prefixo MAIN_VITE_, de app/.env.local).
// Lidas num lugar só (index.ts) e passadas por parâmetro: o resto do código não conhece a origem (Decisão 106).
interface ImportMetaEnv {
  /** Token de leitura das releases (fine-grained, "Contents: Read-only"). Vazio ou ausente: o build não se atualiza. */
  readonly MAIN_VITE_ATUALIZACAO_TOKEN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
