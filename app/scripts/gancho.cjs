// Gancho do Claude Code nos terminais do app (Decisão 14). Repassa o evento ao canal local, com a ficha do terminal,
// e sai com código 0 em até 300 ms, com ou sem o app respondendo: o agente nunca espera pelo app.
// Sem as variáveis do app (terminal de fora do app), não faz nada.
const net = require('node:net')

const sair = () => process.exit(0)
setTimeout(sair, 300).unref?.()

const { ORQ_APP_CANAL: canal, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha } = process.env
if (!canal || !terminal || !ficha) sair()

let entrada = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (pedaco) => {
  entrada += pedaco
})
process.stdin.on('end', () => {
  let evento
  try {
    evento = JSON.parse(entrada)
  } catch {
    return sair()
  }
  // A resposta final do subagente pode passar do limite do canal (256 KiB) e o app não a usa (Decisão 47).
  if (evento && evento.hook_event_name === 'SubagentStop') delete evento.last_assistant_message
  const socket = net.createConnection(canal, () => socket.end(`${JSON.stringify({ tipo: 'gancho', terminal, ficha, evento })}\n`, sair))
  socket.on('error', sair)
})
