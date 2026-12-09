// Cliente MCP mínimo por stdio, para o roteiro: abre o servidor.mjs e fala JSON-RPC uma linha por mensagem.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));

export async function abrirCliente(envExtra = {}) {
  const filho = spawn(process.execPath, [join(AQUI, 'servidor.mjs')], {
    env: { ...process.env, ...envExtra },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const esperando = new Map();
  createInterface({ input: filho.stdout, crlfDelay: Infinity }).on('line', (linha) => {
    const msg = JSON.parse(linha);
    esperando.get(msg.id)?.(msg);
    esperando.delete(msg.id);
  });
  let proximo = 1;
  const pedir = (method, params) => new Promise((resolve) => {
    const id = proximo++;
    esperando.set(id, resolve);
    filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const init = await pedir('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'roteiro', version: '0' } });
  filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

  /** Chama uma ferramenta e mede o tempo. Devolve { ok, ms, texto, action, resultado }. */
  async function chamar(name, args = {}) {
    const inicio = performance.now();
    const r = await pedir('tools/call', { name, arguments: args });
    const ms = Math.round(performance.now() - inicio);
    const resultado = r.result ?? { isError: true, content: [{ type: 'text', text: r.error?.message ?? 'sem resposta' }] };
    const texto = resultado.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    return { ok: !resultado.isError, ms, texto, action: resultado.structuredContent?.action ?? null, resultado };
  }

  const fechar = () => new Promise((resolve) => {
    filho.once('exit', resolve);
    filho.stdin.end();
    setTimeout(() => { filho.kill(); }, 5000).unref();
  });
  return { init: init.result, pedir, chamar, fechar };
}
