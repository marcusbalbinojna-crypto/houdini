// Cliente do canal do app (pipe local com ORQ_APP_CANAL, ORQ_APP_TERMINAL e ORQ_APP_FICHA) para o servidor
// houdini-computer. Usa os dois tipos que qualquer geração do serviço de terminais já repassa (Decisão 128):
// - `worker` com `comando: "computer"` para os pedidos que esperam resposta (aprovar, vez, soltar, estado);
// - `gancho` com `hook_event_name: "HoudiniComputer"` para a linha de ação, sem esperar.
import net from 'node:net';

/** O Houdini não respondeu: app fechado, serviço sem app por 50 s ou app reiniciado. Nada foi enviado. */
export class HoudiniFechado extends Error {
  constructor() {
    super('o Houdini está fechado; nada foi enviado');
  }
}

// Respostas do serviço de terminais quando o app não está (canal.ts): recusa na hora, 50 s sem app, app reiniciado.
const SEM_APP = /app-fechado|não voltou|reiniciou|sem conexão/i;

/** As variáveis do canal estão no ambiente? Sem elas, o terminal não é do Houdini. */
export const temCanal = (env = process.env) => Boolean(env.ORQ_APP_CANAL && env.ORQ_APP_TERMINAL && env.ORQ_APP_FICHA);

function enviar(env, mensagem, limiteMs, esperarResposta) {
  return new Promise((resolve, reject) => {
    let resto = '';
    let fim = false;
    const terminar = (erro, valor) => {
      if (fim) return;
      fim = true;
      socket.destroy();
      if (erro) reject(erro);
      else resolve(valor);
    };
    const socket = net.createConnection(env.ORQ_APP_CANAL, () => {
      const linha = `${JSON.stringify({ ...mensagem, terminal: env.ORQ_APP_TERMINAL, ficha: env.ORQ_APP_FICHA })}\n`;
      if (esperarResposta) socket.write(linha);
      else socket.end(linha);
    });
    socket.setEncoding('utf8');
    socket.setTimeout(limiteMs, () => terminar(new HoudiniFechado()));
    socket.on('data', (pedaco) => {
      resto += pedaco;
    });
    socket.on('error', () => terminar(new HoudiniFechado()));
    socket.on('end', () => {
      let resposta;
      try {
        resposta = JSON.parse(resto);
      } catch {
        return terminar(esperarResposta ? new HoudiniFechado() : null, null);
      }
      if (resposta.ok) return terminar(null, resposta.resultado ?? null);
      const motivo = String(resposta.motivo ?? '');
      terminar(SEM_APP.test(motivo) ? new HoudiniFechado() : new Error(motivo || 'o Houdini recusou o pedido'));
    });
    socket.on('close', () => terminar(esperarResposta ? new HoudiniFechado() : null, null));
  });
}

export function criarCanalDoApp(env = process.env) {
  const disponivel = temCanal(env);
  return {
    disponivel,
    /** Pedido que espera a resposta do app. Rejeita com HoudiniFechado quando o app não está. */
    pedir(corpo, limiteMs = 60_000) {
      if (!disponivel) return Promise.reject(new HoudiniFechado());
      return enviar(env, { tipo: 'worker', comando: 'computer', ...corpo }, limiteMs, true);
    },
    /** Linha de ação para o painel: não espera o app; sem canal, ou com o app fechado, some (o JSONL tem tudo). */
    linha(linha) {
      if (!disponivel) return Promise.resolve();
      return enviar(env, { tipo: 'gancho', evento: { hook_event_name: 'HoudiniComputer', linha } }, 5_000, false).catch(() => undefined);
    },
  };
}
