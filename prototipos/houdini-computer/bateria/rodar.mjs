// Cliente da bateria ao vivo: mantém UMA sessão MCP com o servidor (os índices e o capture_id valem só dentro dela)
// e recebe pedidos por um pipe nomeado local, para o agente olhar cada captura antes de decidir a próxima ação.
//
//   node bateria/rodar.mjs servir                 abre o servidor (HOUDINI_COMPUTER_MOUSE=1) e fica escutando
//   node bateria/rodar.mjs <ferramenta> '<json>'  chama a ferramenta na sessão aberta e imprime o resultado
//   node bateria/rodar.mjs fim                    fecha a sessão
//
// Imagens vão para log/bateria/<sessão>/ e o registro de tempos para log/bateria/ (fora do git). Cada chamada vira uma linha em
// log/bateria/passos.jsonl com a ferramenta, os argumentos, ok e o tempo medido no cliente.
import { createServer, connect } from 'node:net';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirCliente } from '../cliente-mcp.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const SAIDA = join(AQUI, '..', 'log', 'bateria');
const PIPE = '\\\\.\\pipe\\houdini-computer-bateria';

async function servir() {
  // Imagens numa subpasta por sessão: a numeração recomeça a cada sessão e não pode sobrescrever a anterior.
  const pasta = join(SAIDA, new Date().toISOString().replace(/[-:]/g, '').slice(0, 15));
  mkdirSync(pasta, { recursive: true });
  const c = await abrirCliente({ HOUDINI_COMPUTER_MOUSE: '1', HOUDINI_COMPUTER_SESSION: 'bateria-ao-vivo' });
  let n = 0;
  let fila = Promise.resolve();
  const srv = createServer((sock) => {
    let buf = '';
    sock.on('data', (d) => {
      buf += d;
      if (!buf.includes('\n')) return;
      const pedido = JSON.parse(buf.slice(0, buf.indexOf('\n')));
      fila = fila.then(async () => {
        if (pedido.tool === 'fim') {
          sock.end(`${JSON.stringify({ ok: true, texto: 'sessão fechada' })}\n`);
          await c.fechar();
          srv.close();
          return;
        }
        const i = ++n;
        const r = await c.chamar(pedido.tool, pedido.args ?? {});
        const imagens = [];
        for (const [k, item] of r.resultado.content.entries()) {
          if (item.type !== 'image') continue;
          const arq = join(pasta, `${String(i).padStart(3, '0')}-${pedido.tool}-${k}.jpg`);
          writeFileSync(arq, Buffer.from(item.data, 'base64'));
          imagens.push(arq);
        }
        appendFileSync(join(SAIDA, 'passos.jsonl'), `${JSON.stringify({
          i, quando: new Date().toISOString(), rotulo: pedido.rotulo ?? null, tool: pedido.tool, args: pedido.args,
          ok: r.ok, ms: r.ms, texto: r.texto.slice(0, 400), imagens,
        })}\n`);
        sock.end(`${JSON.stringify({ i, ok: r.ok, ms: r.ms, texto: r.texto, imagens })}\n`);
      });
    });
  });
  srv.listen(PIPE, () => console.log(`bateria escutando em ${PIPE}`));
}

function pedir(tool, args, rotulo) {
  return new Promise((resolve, reject) => {
    const sock = connect(PIPE);
    let buf = '';
    sock.on('data', (d) => { buf += d; });
    sock.on('end', () => resolve(JSON.parse(buf)));
    sock.on('error', reject);
    sock.write(`${JSON.stringify({ tool, args, rotulo })}\n`);
  });
}

const [, , tool, argsJson, rotulo] = process.argv;
if (tool === 'servir') {
  await servir();
} else if (tool) {
  const r = await pedir(tool, argsJson ? JSON.parse(argsJson) : {}, rotulo);
  const limite = Number(process.env.BATERIA_MAX_TEXTO ?? 3000);
  console.log(`#${r.i ?? '-'} ok=${r.ok} ms=${r.ms ?? '-'}${r.imagens?.length ? ` img=${r.imagens.join(',')}` : ''}`);
  console.log(r.texto.length > limite ? `${r.texto.slice(0, limite)}\n…(${r.texto.length} chars)` : r.texto);
} else {
  console.log('uso: node bateria/rodar.mjs servir | <ferramenta> \'<json>\' [rótulo] | fim');
}
