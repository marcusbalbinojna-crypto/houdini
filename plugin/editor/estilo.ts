// Estilo e pequenos utilitários de tela. As cores vêm do tema do Orca.

const CSS = `
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { height: 100%; }
  body { margin: 0; display: flex; flex-direction: column; font: 13px/1.45 var(--orca-font-sans, system-ui, sans-serif);
         color: var(--orca-foreground); background: var(--orca-background); }
  button, select, textarea { font: inherit; color: inherit; }
  button { cursor: pointer; border-radius: 4px; border: 1px solid var(--orca-border); background: var(--orca-secondary);
           color: var(--orca-secondary-foreground); padding: 3px 10px; }
  button.principal { background: var(--orca-primary); color: var(--orca-primary-foreground); border-color: transparent; font-weight: 600; }
  button.discreto { background: transparent; border-color: transparent; color: var(--orca-muted-foreground); padding: 2px 4px; text-decoration: underline; }
  button:disabled { opacity: .55; cursor: default; }
  button:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
  textarea, select { width: 100%; background: var(--orca-background); border: 1px solid var(--orca-input); border-radius: 4px; padding: 5px 7px; }
  textarea { min-height: 46px; resize: vertical; }
  .apagado { color: var(--orca-muted-foreground); }
  .mono { font-family: var(--orca-font-mono, ui-monospace, monospace); font-size: 11.5px; }

  .topo { display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--orca-border); flex-wrap: wrap; }
  .topo h1 { font-size: 15px; margin: 0; font-weight: 600; }
  .topo select.projeto { width: auto; max-width: 320px; font-size: 15px; font-weight: 600; border-color: transparent; background: transparent; padding: 2px 4px; }
  .topo select.projeto:hover { border-color: var(--orca-input); }
  .topo .espaco { flex: 1; }
  .selo { padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--orca-muted); color: var(--orca-muted-foreground); border: 0; }
  .selo.alerta { background: var(--orca-destructive); color: var(--orca-destructive-foreground); }
  .nova { padding: 10px 16px; border-bottom: 1px solid var(--orca-border); display: flex; flex-direction: column; gap: 6px; }
  .nova .linha { display: flex; gap: 8px; align-items: center; }
  .aviso { padding: 6px 16px; border-bottom: 1px solid var(--orca-border); background: var(--orca-muted); }

  .corpo { flex: 1; min-height: 0; display: grid; grid-template-columns: 340px minmax(0, 1fr); }
  .agentes { border-right: 1px solid var(--orca-border); overflow-y: auto; }
  .titulo-secao { margin: 0; padding: 9px 14px; font-size: 11.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase;
                  border-bottom: 1px solid var(--orca-border); display: flex; justify-content: space-between; gap: 8px; }
  .agente { padding: 9px 14px; border-bottom: 1px solid var(--orca-border); display: grid; grid-template-columns: 10px minmax(0, 1fr); gap: 3px 10px; }
  .agente .ponto { width: 8px; height: 8px; border-radius: 50%; margin-top: 5px; background: var(--orca-muted-foreground); }
  .agente.working .ponto { background: var(--orca-primary); box-shadow: 0 0 0 3px var(--orca-accent); }
  .agente.blocked .ponto, .agente.waiting .ponto { background: var(--orca-destructive); }
  .agente.done { opacity: .62; }
  .agente.filho { padding-left: 34px; border-left: 2px solid var(--orca-border); margin-left: 17px; }
  .agente .papel { color: var(--orca-foreground); }
  .workers { display: flex; flex-direction: column; gap: 4px; border-top: 1px solid var(--orca-border); padding-top: 7px; }
  .worker { display: grid; grid-template-columns: 8px minmax(0, 1fr); gap: 2px 8px; font-size: 12px; }
  .worker .ponto { width: 7px; height: 7px; border-radius: 50%; margin-top: 5px; background: var(--orca-muted-foreground); }
  .worker.working .ponto { background: var(--orca-primary); }
  .worker.blocked .ponto, .worker.waiting .ponto { background: var(--orca-destructive); }
  .worker .quem, .worker .oque { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .worker .oque { grid-column: 2; color: var(--orca-muted-foreground); }
  .agente .nome { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .agente .linha2, .agente .fazendo, .agente .tela, .agente .acoes { grid-column: 2; }
  .agente .linha2 { font-size: 12px; color: var(--orca-muted-foreground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .agente .fazendo { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tela { margin: 4px 0; padding: 6px 8px; max-height: 150px; overflow: auto; white-space: pre; border-radius: 4px;
          background: var(--orca-muted); border: 1px solid var(--orca-border); }

  .quadro { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .colunas { flex: 1; min-height: 0; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(196px, 1fr); overflow-x: auto; }
  .coluna { border-right: 1px solid var(--orca-border); display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .cartoes { padding: 10px; display: flex; flex-direction: column; gap: 10px; overflow-y: auto; }
  .cartao { background: var(--orca-card); color: var(--orca-card-foreground); border: 1px solid var(--orca-border);
            border-radius: var(--orca-radius, 6px); padding: 10px 12px; display: flex; flex-direction: column; gap: 7px; }
  .cartao.precisa { border-color: var(--orca-destructive); }
  .cartao .titulo { font-weight: 600; }
  .cartao.conversa { border-style: dashed; }
  .etiqueta { align-self: flex-start; font-size: 11px; padding: 1px 8px; border-radius: 999px; background: var(--orca-muted); color: var(--orca-muted-foreground); }
  .cartao .linha { display: flex; gap: 8px; align-items: center; justify-content: space-between; font-size: 12px; flex-wrap: wrap; }
  .decisao { border-top: 1px solid var(--orca-border); padding-top: 7px; display: flex; flex-direction: column; gap: 6px; }
  .decisao .opcoes { display: flex; gap: 6px; flex-wrap: wrap; }
  .eventos { margin: 0; padding: 0; list-style: none; font-size: 12px; color: var(--orca-muted-foreground); display: flex; flex-direction: column; gap: 2px; }
  .eventos li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vazio { padding: 18px 14px; color: var(--orca-muted-foreground); }
  .erro { color: var(--orca-destructive); }
`

export function instalarEstilo(): void {
  const estilo = document.createElement('style')
  estilo.textContent = CSS
  document.head.append(estilo)
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  classe = '',
  texto?: string
): HTMLElementTagNameMap[K] {
  const no = document.createElement(tag)
  if (classe) no.className = classe
  if (texto !== undefined) no.textContent = texto
  return no
}

export function botao(rotulo: string, classe: string, aoClicar: (botao: HTMLButtonElement) => void): HTMLButtonElement {
  const b = el('button', classe, rotulo)
  b.type = 'button'
  b.addEventListener('click', () => aoClicar(b))
  return b
}

export function haQuanto(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `há ${s} s`
  if (s < 3600) return `há ${Math.round(s / 60)} min`
  if (s < 86400) return `há ${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`
  return `há ${Math.round(s / 86400)} d`
}

export const ESTADOS: Record<string, string> = {
  working: 'trabalhando',
  blocked: 'travado',
  waiting: 'esperando',
  done: 'parado'
}
