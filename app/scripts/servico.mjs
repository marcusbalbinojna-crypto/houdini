// Lista e encerra o serviço de terminais de uma pasta de dados, só pelo núcleo congelado do protocolo (Decisão 91):
// funciona com um serviço de qualquer versão.
//   npm run servico -- listar --dados <pasta de dados>
//   npm run servico -- encerrar --dados <pasta de dados>
// A pasta é obrigatória: sem ela o comando não adivinha (a do Houdini instalado é %APPDATA%\orquestrador-app).
// Com o app aberto na mesma pasta, o comando assume a conexão por um instante e o app reconecta sozinho.
// O endereço repete a regra de `src/servico/endereco.ts` (o teste "a linha de comando chega ao mesmo pipe", em
// `src/servico/endereco.test.ts`, confere que é igual).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const PROTOCOLO = 1

export const chaveDosDados = (dados) => createHash('sha256').update(resolve(dados).toLowerCase()).digest('hex').slice(0, 12)
export const nomeDoPipe = (dados, protocolo) => `\\\\.\\pipe\\houdini-terminais-v${protocolo}-${chaveDosDados(dados)}`
const pastaDoServico = (dados) => join(resolve(dados), 'servico')

/** Onde tentar: o `vivo.json` primeiro; sem ele, o pipe do protocolo atual e os das versões menores. */
export function candidatos(dados) {
  const lista = []
  try {
    const vivo = JSON.parse(readFileSync(join(pastaDoServico(dados), 'vivo.json'), 'utf8'))
    if (typeof vivo?.pipe === 'string' && typeof vivo?.token === 'string') lista.push({ pipe: vivo.pipe, token: vivo.token })
  } catch {
    // sem vivo.json
  }
  for (let p = PROTOCOLO; p >= 1; p -= 1) lista.push({ pipe: nomeDoPipe(dados, p), token: join(pastaDoServico(dados), `servico-v${p}.token`) })
  return lista
}

/** Conecta e faz o aperto de mão. Nulo quando o pipe não existe; erro quando existe e recusa. */
export function conectar(pipe, arquivoDoToken, tempoMs = 5_000) {
  return new Promise((resolver, rejeitar) => {
    const socket = connect(pipe)
    let resto = ''
    let n = 0
    const pendentes = new Map()
    let ola = null
    const relogio = setTimeout(() => {
      socket.destroy()
      rejeitar(new Error('o serviço não respondeu ao aperto de mão'))
    }, tempoMs)
    socket.setEncoding('utf8')
    socket.on('error', (erro) => {
      clearTimeout(relogio)
      if (!ola) return erro.code === 'ENOENT' ? resolver(null) : rejeitar(erro)
      for (const p of pendentes.values()) p.rejeitar(erro)
    })
    socket.on('close', () => {
      for (const p of pendentes.values()) p.rejeitar(new Error('a conexão caiu'))
    })
    socket.on('connect', () => {
      const token = existsSync(arquivoDoToken) ? readFileSync(arquivoDoToken, 'utf8').trim() : ''
      socket.write(`${JSON.stringify({ t: 'ola', protocolo: PROTOCOLO, token })}\n`)
    })
    socket.on('data', (pedaco) => {
      resto += pedaco
      let fim = resto.indexOf('\n')
      while (fim >= 0) {
        const m = JSON.parse(resto.slice(0, fim))
        resto = resto.slice(fim + 1)
        fim = resto.indexOf('\n')
        if (m.t === 'ola' && !ola) {
          clearTimeout(relogio)
          if (!m.ok) {
            socket.destroy()
            return rejeitar(new Error(`aperto de mão recusado: ${m.motivo}`))
          }
          ola = m
          resolver({
            ola,
            pedir(t, campos = {}) {
              n += 1
              const meu = n
              socket.write(`${JSON.stringify({ t, n: meu, ...campos })}\n`)
              return new Promise((ok, falha) => pendentes.set(meu, { resolver: ok, rejeitar: falha }))
            },
            fechar: () => socket.end()
          })
        } else if (typeof m.re === 'number' && pendentes.has(m.re)) {
          pendentes.get(m.re).resolver(m)
          pendentes.delete(m.re)
        }
      }
    })
  })
}

/** O primeiro candidato que responde, ou nulo se nenhum pipe existe. */
export async function acharServico(dados) {
  for (const c of candidatos(dados)) {
    const conexao = await conectar(c.pipe, c.token)
    if (conexao) return conexao
  }
  return null
}

const quando = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR') : '-')

export async function executar(comando, dados, escrever = (t) => process.stdout.write(`${t}\n`)) {
  const conexao = await acharServico(dados)
  if (!conexao) {
    escrever(`Nenhum serviço de terminais vivo para ${resolve(dados)}.`)
    return 0
  }
  try {
    const s = conexao.ola.servico
    escrever(`Serviço pid ${s.pid}, protocolo ${conexao.ola.protocolo}, geração ${s.geracao}, no ar desde ${quando(s.iniciadoEm)}.`)
    if (comando === 'listar') {
      const r = await conexao.pedir('listar')
      if (!r.ok) throw new Error(r.motivo)
      if (!r.terminais.length) escrever('Nenhum terminal.')
      for (const t of r.terminais) escrever(`${t.id}  pid ${t.pid}  ${t.vivo ? 'vivo' : `saiu com ${t.codigo} em ${quando(t.saiuEm)}`}  aberto em ${quando(t.abertoEm)}`)
      return 0
    }
    const r = await conexao.pedir('encerrarTodos')
    if (!r.ok) throw new Error(r.motivo)
    escrever(`${r.encerrados} terminal(is) encerrado(s). Sem terminal e sem cliente, o serviço sai sozinho em até 60 s.`)
    return 0
  } finally {
    conexao.fechar()
  }
}

async function main(argv) {
  const comando = argv[0]
  const i = argv.indexOf('--dados')
  const dados = i >= 0 ? argv[i + 1] : undefined
  if (!['listar', 'encerrar'].includes(comando) || !dados) {
    process.stderr.write('Uso: npm run servico -- listar|encerrar --dados <pasta de dados>\n')
    return 2
  }
  return executar(comando, dados)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (codigo) => process.exit(codigo),
    (erro) => {
      process.stderr.write(`${erro.message}\n`)
      process.exit(1)
    }
  )
}
