// Fala com o app Orquestrador pelo canal local do terminal em que o orquestrador roda (ORQ_APP_*).
// Sem essas variáveis, o terminal não é do app: os workers só abrem num terminal do app.
import net from 'node:net'

export class ErroDoCanal extends Error {}

export const noApp = () => Boolean(process.env.ORQ_APP_CANAL && process.env.ORQ_APP_TERMINAL && process.env.ORQ_APP_FICHA)

export function pedir(comando, dados = {}, limiteMs = 15_000) {
  const { ORQ_APP_CANAL: canal, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha } = process.env
  if (!canal || !terminal || !ficha) {
    return Promise.reject(new ErroDoCanal('este terminal não é do Houdini: workers só abrem num terminal do app. Abra a conversa no Houdini ou faça a task você mesmo'))
  }
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(canal, () => socket.write(`${JSON.stringify({ tipo: 'worker', comando, terminal, ficha, ...dados })}\n`))
    let resto = ''
    socket.setEncoding('utf8')
    socket.setTimeout(limiteMs, () => socket.destroy(new ErroDoCanal('o app não respondeu a tempo')))
    socket.on('data', (pedaco) => {
      resto += pedaco
    })
    socket.on('error', (erro) => reject(erro instanceof ErroDoCanal ? erro : new ErroDoCanal(`sem conexão com o app: ${erro.message}`)))
    socket.on('end', () => {
      let resposta
      try {
        resposta = JSON.parse(resto)
      } catch {
        return reject(new ErroDoCanal('resposta inválida do app'))
      }
      if (resposta.ok) resolve(resposta.resultado)
      else reject(new ErroDoCanal(resposta.motivo || 'o app recusou o pedido'))
    })
  })
}
