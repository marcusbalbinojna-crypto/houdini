// Statusline das sessões do app (Decisão 55): repassa a cota ao canal local e NÃO imprime nada (M13), então a tela
// do terminal fica como era. Só vem por `--settings` nas sessões que o app abre; a statusline global (a do Orca) não
// muda (M12). Do JSON recebido só saem `session_id`, `version`, `model.id`, `rate_limits` e, do `context_window`, só
// `used_percentage` e `context_window_size` (o contexto usado por sessão no Fluxo e no painel), mais a pasta de
// configuração da conta: nada do texto da conversa, do cwd nem do custo. Sai em até 300 ms, com ou sem o app.
// Sem as variáveis do app (rodando fora de um terminal do app), não faz nada.
const net = require('node:net')

const sair = () => process.exit(0)
setTimeout(sair, 300).unref?.()

const { ORQ_APP_CANAL: canal, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha } = process.env
const conta = process.env.CLAUDE_CONFIG_DIR || ''
if (!canal || !terminal || !ficha) sair()

let entrada = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (pedaco) => {
  entrada += pedaco
})
process.stdin.on('end', () => {
  let j
  try {
    j = JSON.parse(entrada)
  } catch {
    return sair()
  }
  if (!j || typeof j !== 'object') return sair()
  const ctx = j.context_window && typeof j.context_window === 'object' ? j.context_window : null
  const dados = {
    session_id: j.session_id,
    version: j.version,
    model: j.model && typeof j.model === 'object' ? j.model.id : undefined,
    rate_limits: j.rate_limits,
    context_window: ctx ? { used_percentage: ctx.used_percentage, context_window_size: ctx.context_window_size } : undefined
  }
  const socket = net.createConnection(canal, () => socket.end(`${JSON.stringify({ tipo: 'statusline', terminal, ficha, conta, dados })}\n`, sair))
  socket.on('error', sair)
})
