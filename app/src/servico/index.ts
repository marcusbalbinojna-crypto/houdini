// Entrada do serviço de terminais (Decisões 87, 88 e 90): processo separado, sem janela, dono dos PTYs e das telas.
// Roda de uma cópia do executável do app com `ELECTRON_RUN_AS_NODE=1` (ou do Node do sistema, nos testes):
//   servico.cjs --dados <pasta de dados> --geracao <id> [--ocioso-ms <n>] [--espera-comum-ms <n>]
// Escuta o pipe antes de qualquer outra coisa; com o pipe já ocupado (outro serviço vivo nesta pasta de dados) sai
// com o código 20 sem tocar em nada. Depois abre o pipe do canal (onda 2), grava o token (novo a cada subida) e o
// `vivo.json`. Sai sozinho pela regra do núcleo, apagando os dois; o que há por entregar inclui a fila do canal e os
// comandos esperando. Pronto é o pipe respondendo: o executável é gráfico e não escreve no console (P1), então nada
// vai para stdout; o que acontece vai ao diário. Não importa nada do Electron (Decisão 101).
// `--ocioso-ms` e `--espera-comum-ms` (os 50 s de um comando sem o app) são só para os testes encurtarem o relógio.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import * as pty from 'node-pty'
import { criarCanalDoServico, nomeDoCanal } from './canal'
import { arquivosDoServico, nomeDoPipe } from './endereco'
import { criarDiario } from './diario'
import { CODIGO_PIPE_OCUPADO, PROTOCOLO, type VivoJson, deveSairSozinho, validarVivo } from './protocolo'
import { type Servidor, criarServidor } from './servidor'
import { type PtySpawn, criarTerminais } from './terminais'

export type Argumentos = { dados: string; geracao: string; ociosoMs: number | undefined; esperaComumMs?: number }

export function lerArgumentos(argv: string[]): Argumentos | null {
  const valor = (nome: string): string | undefined => {
    const i = argv.indexOf(nome)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const positivo = (nome: string): number | undefined => {
    const n = Number(valor(nome))
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  const dados = valor('--dados')
  const geracao = valor('--geracao')
  if (!dados || !geracao) return null
  const esperaComumMs = positivo('--espera-comum-ms')
  return { dados: resolve(dados), geracao, ociosoMs: positivo('--ocioso-ms'), ...(esperaComumMs ? { esperaComumMs } : {}) }
}

/** Grava por cima de forma atômica: quem lê nunca vê o arquivo pela metade. */
function gravarAtomico(arquivo: string, conteudo: string): void {
  const temporario = `${arquivo}.${process.pid}.tmp`
  writeFileSync(temporario, conteudo, 'utf8')
  renameSync(temporario, arquivo)
}

export async function iniciarServico(args: Argumentos, spawn: PtySpawn, pastaDaGeracao: string, sair: (codigo: number) => void) {
  const arquivos = arquivosDoServico(args.dados, PROTOCOLO)
  const pipe = nomeDoPipe(args.dados, PROTOCOLO)
  const iniciadoEm = Date.now()
  const token = randomBytes(32).toString('hex')
  let registrar: (evento: string, dados?: Record<string, unknown>) => void = () => undefined
  let servidor: Servidor | null = null
  // O canal (onda 2): pipe novo a cada subida, fichas só em memória, fila do que chega com o app fora.
  const canal = criarCanalDoServico({ caminho: nomeDoCanal(args.dados), esperaComumMs: args.esperaComumMs, registrar: (e, d) => registrar(e, d) })
  const terminais = criarTerminais({ spawn, aoEvento: (e) => servidor?.aoEvento(e), registrar: (e, d) => registrar(e, d), aoEsquecer: (id) => canal.esquecer(id) })
  servidor = criarServidor({ pipe, token, identidade: { pid: process.pid, iniciadoEm, geracao: args.geracao, pasta: pastaDaGeracao }, terminais, canal, registrar: (e, d) => registrar(e, d) })
  try {
    await servidor.iniciar()
  } catch (erro) {
    // Outro serviço vivo nesta pasta de dados: o app adota aquele. Nada é tocado.
    sair((erro as NodeJS.ErrnoException).code === 'EADDRINUSE' ? CODIGO_PIPE_OCUPADO : 1)
    return null
  }
  mkdirSync(arquivos.pasta, { recursive: true })
  registrar = criarDiario(arquivos.diario)
  try {
    await canal.iniciar()
  } catch (erro) {
    // Sem o canal o serviço não sobe pela metade: sai antes de gravar o token e o vivo.json; o app mostra o diário.
    registrar('canal-nao-abriu', { motivo: (erro as Error).message })
    await servidor.fechar()
    sair(1)
    return null
  }
  gravarAtomico(arquivos.token, token)
  const vivo: VivoJson = { pid: process.pid, protocolo: PROTOCOLO, pipe, token: arquivos.token, iniciadoEm, geracao: args.geracao }
  gravarAtomico(arquivos.vivo, `${JSON.stringify(vivo, null, 2)}\n`)
  registrar('subiu', { pid: process.pid, geracao: args.geracao, protocolo: PROTOCOLO, node: process.versions.node, electron: process.versions.electron ?? null })

  let saindo = false
  async function encerrarServico(motivo: string): Promise<void> {
    if (saindo) return
    saindo = true
    clearInterval(relogio)
    registrar('saiu', { motivo })
    canal.fechar()
    await servidor?.fechar()
    // Só apaga o que é seu: um serviço novo pode já ter gravado o dele.
    try {
      if (validarVivo(JSON.parse(readFileSync(arquivos.vivo, 'utf8')))?.pid === process.pid) {
        rmSync(arquivos.vivo, { force: true })
        rmSync(arquivos.token, { force: true })
      }
    } catch {
      // o arquivo já não existe
    }
    sair(0)
  }
  const relogio = setInterval(() => {
    const s = servidor as Servidor
    // Por entregar: saídas guardadas e, na onda 2, a fila do canal e os comandos esperando o app.
    const pendentes = terminais.pendentes() + canal.pendentes()
    if (deveSairSozinho({ vivos: terminais.vivos(), pendentes, temCliente: s.temCliente(), semClienteHaMs: Date.now() - s.semClienteDesde(), ociosoMs: args.ociosoMs })) {
      void encerrarServico('ocioso')
    }
  }, Math.min(1_000, args.ociosoMs ?? 1_000))
  return { terminais, servidor, canal, encerrar: encerrarServico, registrar: (e: string, d?: Record<string, unknown>) => registrar(e, d) }
}

async function main(): Promise<void> {
  const args = lerArgumentos(process.argv.slice(2))
  if (!args) {
    process.exitCode = 2
    return
  }
  const pastaDaGeracao = dirname(resolve(process.argv[1] ?? '.'))
  const servico = await iniciarServico(args, pty.spawn as unknown as PtySpawn, pastaDaGeracao, (codigo) => process.exit(codigo))
  if (!servico) return
  // Um erro não derruba o serviço: os agentes dependem dele. Vai ao diário e o processo continua.
  process.on('uncaughtException', (erro) => servico.registrar('excecao', { motivo: erro.message }))
  process.on('unhandledRejection', (erro) => servico.registrar('rejeicao', { motivo: String((erro as Error)?.message ?? erro) }))
}

// Só roda quando é o arquivo de entrada (`servico.cjs`); importado (testes), não sobe nada.
if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) void main()
