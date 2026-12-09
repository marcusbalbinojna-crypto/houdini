// Lançador do serviço de terminais (Decisões 88 e 90): calcula a geração, monta a pasta dela fora da pasta instalada,
// prova se há serviço vivo, adota o que estiver vivo (de qualquer geração) e só sobe um novo quando não há nenhum.
// Recebe por parâmetro o que vem do Electron (o executável, as pastas): não importa o Electron (Decisão 101).
import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { copyFile, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fimDoDiario } from '../../../servico/diario'
import { arquivosDoServico, pastaDaGeracao, pipesConhecidos } from '../../../servico/endereco'
import { PROTOCOLO, type VivoJson, validarVivo } from '../../../servico/protocolo'
import { type Conexao, FalhaDeConexao, conectar as conectarDeVerdade } from './cliente'

/** Nome da cópia do executável: não pode ser `Houdini.exe`, que o instalador mata por nome (P4). */
export const NOME_DO_EXECUTAVEL = 'terminais.exe'
/** Os três arquivos de dados sem os quais a cópia não sobe como Node (P1). */
export const DADOS_DO_EXECUTAVEL = ['icudtl.dat', 'snapshot_blob.bin', 'v8_context_snapshot.bin']
/** Limite de caminho que o ConPTY aguenta (o Orca respeita o mesmo, mapa-orca §4.2). */
export const MAIOR_CAMINHO = 250
/** Depois de subir, o app tenta o pipe a cada 200 ms por até 10 s. */
export const ESPERA_DA_SUBIDA_MS = 10_000
export const INTERVALO_DA_SUBIDA_MS = 200

/** De onde a montagem copia. Instalado: o `Houdini.exe` e o `app.asar.unpacked`; em desenvolvimento, o `electron.exe` e `app/`. */
export type Fontes = {
  /** `process.execPath`. */
  executavel: string
  /** `out/servico/servico.cjs`. */
  servico: string
  /** `node_modules/node-pty`. */
  nodePty: string
  /** Pasta com `gancho.cjs` e `statusline.cjs`. */
  scripts: string
  versaoDoElectron: string
}

/** O serviço não pode ser usado: o motivo vai à caixa da Decisão 102 e à tela do terminal que tentou abrir. */
export class ServicoIndisponivel extends Error {}

const sha256 = (conteudo: string | Buffer): string => createHash('sha256').update(conteudo).digest('hex')

function versaoDoNodePty(pasta: string): string {
  try {
    return String((JSON.parse(readFileSync(join(pasta, 'package.json'), 'utf8')) as { version?: unknown }).version ?? '?')
  } catch {
    return '?'
  }
}

/**
 * A geração: muda só quando muda algo que o agente vivo usa (o serviço, os scripts de gancho e statusline, o
 * node-pty, o runtime do executável, o protocolo). Uma atualização do app que não toca nisso reaproveita a pasta.
 */
export function geracaoDe(fontes: Fontes): string {
  const h = createHash('sha256')
  for (const arquivo of [fontes.servico, join(fontes.scripts, 'gancho.cjs'), join(fontes.scripts, 'statusline.cjs')]) h.update(sha256(readFileSync(arquivo))).update('\n')
  h.update(`node-pty ${versaoDoNodePty(fontes.nodePty)}\nelectron ${fontes.versaoDoElectron}\nprotocolo ${PROTOCOLO}\n`)
  return h.digest('hex').slice(0, 12)
}

/** O que vai do node-pty para a pasta da geração: o mesmo filtro do electron-builder (`electron-builder.yml`). */
export function entraDoNodePty(relativo: string): boolean {
  const partes = relativo.split(/[\\/]/)
  if (['src', 'deps', 'third_party', 'scripts', 'binding.gyp'].includes(partes[0])) return false
  if (partes[0] === 'prebuilds' && partes[1] && (partes[1].startsWith('darwin-') || partes[1] === 'win32-arm64')) return false
  return !/\.pdb$/i.test(relativo)
}

/**
 * Guardas antes de usar a pasta (Decisão 88): não pode começar pela pasta instalada (o instalador fecha o que está
 * dentro, com filtro sem barra final, P4), o executável não pode se chamar `Houdini.exe`, e nenhum caminho dentro
 * dela pode passar do limite do ConPTY. Nulo: pode.
 */
export function motivoDasGuardas(pasta: string, pastaInstalada: string, nomeDoExecutavel: string, maiorRelativo: number): string | null {
  if (pastaInstalada && pasta.toLowerCase().startsWith(pastaInstalada.toLowerCase())) return `a pasta do serviço (${pasta}) fica dentro da pasta instalada do app, que o instalador troca`
  if (nomeDoExecutavel.toLowerCase() === 'houdini.exe') return 'o executável do serviço não pode se chamar Houdini.exe (o instalador o encerra pelo nome)'
  const maior = pasta.length + 1 + maiorRelativo
  if (maior > MAIOR_CAMINHO) return `o caminho mais longo dentro da pasta do serviço tem ${maior} caracteres; o limite é ${MAIOR_CAMINHO}`
  return null
}

type Materializado = { geracao: string; electron: string; protocolo: number; arquivos: Record<string, { tamanho: number; sha256: string }> }

async function hashDoArquivo(arquivo: string): Promise<string> {
  const h = createHash('sha256')
  for await (const pedaco of createReadStream(arquivo)) h.update(pedaco as Buffer)
  return h.digest('hex')
}

async function listarArquivos(pasta: string, base = pasta): Promise<string[]> {
  const saida: string[] = []
  for (const item of await readdir(pasta, { withFileTypes: true })) {
    const caminho = join(pasta, item.name)
    if (item.isDirectory()) saida.push(...(await listarArquivos(caminho, base)))
    else if (item.isFile()) saida.push(relative(base, caminho))
  }
  return saida
}

/** A pasta confere com o `materializado.json`: cada arquivo existe, com o tamanho e o SHA-256 gravados. */
export async function confere(pasta: string, geracao: string): Promise<boolean> {
  try {
    const m = JSON.parse(readFileSync(join(pasta, 'materializado.json'), 'utf8')) as Materializado
    if (m.geracao !== geracao || !m.arquivos || !Object.keys(m.arquivos).length) return false
    for (const [relativo, esperado] of Object.entries(m.arquivos)) {
      const arquivo = join(pasta, relativo)
      if (!existsSync(arquivo) || (await stat(arquivo)).size !== esperado.tamanho) return false
      if ((await hashDoArquivo(arquivo)) !== esperado.sha256) return false
    }
    return true
  } catch {
    return false
  }
}

const aleatorio = (): string => randomBytes(4).toString('hex')

/**
 * Monta a pasta da geração (Decisão 88): numa pasta `.montando-*` ao lado, renomeada no fim. Pasta que já existe e
 * confere é reaproveitada e nunca sobrescrita; a que não confere vai para `.lixo-*` antes (só acontece sem serviço
 * vivo, porque o app só monta quando vai subir um). Grava `origem.json` na base, com a pasta de dados.
 */
export async function materializar(opcoes: { base: string; geracao: string; fontes: Fontes; pastaInstalada: string; dados: string }): Promise<string> {
  const { base, geracao, fontes } = opcoes
  const destino = pastaDaGeracao(base, geracao)
  try {
    await mkdir(base, { recursive: true })
    await writeFile(join(base, 'origem.json'), `${JSON.stringify({ dados: opcoes.dados }, null, 2)}\n`, 'utf8')
    // O que será copiado, para as guardas valerem antes de copiar.
    const doNodePty = (await listarArquivos(fontes.nodePty)).filter(entraDoNodePty).map((r) => join('node_modules', 'node-pty', r))
    const copias: [string, string][] = [
      [fontes.executavel, NOME_DO_EXECUTAVEL],
      ...DADOS_DO_EXECUTAVEL.map((a): [string, string] => [join(dirname(fontes.executavel), a), a]),
      [fontes.servico, 'servico.cjs'],
      [join(fontes.scripts, 'gancho.cjs'), join('scripts', 'gancho.cjs')],
      [join(fontes.scripts, 'statusline.cjs'), join('scripts', 'statusline.cjs')],
      ...doNodePty.map((r): [string, string] => [join(fontes.nodePty, relative(join('node_modules', 'node-pty'), r)), r])
    ]
    const maiorRelativo = Math.max(...copias.map(([, r]) => r.length), 'ganchos-00000000.json'.length)
    const guarda = motivoDasGuardas(destino, opcoes.pastaInstalada, NOME_DO_EXECUTAVEL, maiorRelativo)
    if (guarda) throw new ServicoIndisponivel(guarda)
    if (existsSync(destino)) {
      if (await confere(destino, geracao)) return destino
      await rename(destino, join(base, `.lixo-${aleatorio()}`))
    }
    const montando = join(base, `.montando-${process.pid}-${aleatorio()}`)
    const materializado: Materializado = { geracao, electron: fontes.versaoDoElectron, protocolo: PROTOCOLO, arquivos: {} }
    for (const [origem, relativo] of copias) {
      const alvo = join(montando, relativo)
      await mkdir(dirname(alvo), { recursive: true })
      await copyFile(origem, alvo)
      materializado.arquivos[relativo.replace(/\\/g, '/')] = { tamanho: (await stat(alvo)).size, sha256: await hashDoArquivo(alvo) }
    }
    await writeFile(join(montando, 'materializado.json'), `${JSON.stringify(materializado, null, 2)}\n`, 'utf8')
    await rename(montando, destino)
    return destino
  } catch (erro) {
    if (erro instanceof ServicoIndisponivel) throw erro
    throw new ServicoIndisponivel(`não consegui montar a pasta do serviço em ${destino}: ${(erro as Error).message}`)
  }
}

/**
 * Poda (S3): ao subir um serviço novo (com o anterior comprovadamente ausente), apaga as outras gerações e as sobras;
 * o que falhar fica para a próxima. Nunca apaga pela metade a pasta de uma geração em uso: cada uma é primeiro
 * renomeada para `.lixo-*` (o Windows recusa renomear pasta com executável ou arquivo aberto dentro) e só a renomeada é
 * apagada. Assíncrona: apagar uma geração (cerca de 260 MB) não pode travar o processo principal.
 */
export async function podar(base: string, manter: string[]): Promise<void> {
  let itens: string[] = []
  try {
    itens = readdirSync(base)
  } catch {
    return
  }
  for (const nome of itens) {
    if (manter.includes(nome) || nome === 'origem.json') continue
    try {
      const pasta = join(base, nome)
      if (!statSync(pasta).isDirectory()) continue
      const lixo = nome.startsWith('.lixo-') ? pasta : join(base, `.lixo-${aleatorio()}`)
      if (lixo !== pasta) await rename(pasta, lixo)
      await rm(lixo, { recursive: true, force: true })
    } catch {
      // em uso (um serviço vivo daquela geração, um agente dela): fica inteira, para a próxima
    }
  }
}

/** Bases cuja pasta de dados não existe mais (testes) são apagadas; a do app atual fica. */
export async function podarBasesOrfas(raiz: string, baseAtual: string): Promise<void> {
  let bases: string[] = []
  try {
    bases = readdirSync(raiz)
  } catch {
    return
  }
  for (const nome of bases) {
    const base = join(raiz, nome)
    if (base.toLowerCase() === baseAtual.toLowerCase()) continue
    try {
      const { dados } = JSON.parse(readFileSync(join(base, 'origem.json'), 'utf8')) as { dados?: unknown }
      if (typeof dados === 'string' && !existsSync(dados)) await rm(base, { recursive: true, force: true })
    } catch {
      // sem origem.json, ou em uso: não é nossa para decidir agora
    }
  }
}

/** Sobe o serviço solto (Decisão 90): sem IPC, sem stdout, fora da árvore de espera do app. */
export function lancar(pasta: string, dados: string, geracao: string, opcoes: { executavel?: string; ambiente?: NodeJS.ProcessEnv } = {}): ChildProcess {
  const executavel = opcoes.executavel ?? join(pasta, NOME_DO_EXECUTAVEL)
  const filho = spawn(executavel, [join(pasta, 'servico.cjs'), '--dados', dados, '--geracao', geracao], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    // Na pasta da geração: o serviço não segura a pasta instalada como diretório atual.
    cwd: pasta,
    env: { ...(opcoes.ambiente ?? process.env), ELECTRON_RUN_AS_NODE: '1' }
  })
  filho.unref()
  return filho
}

/** Imagens que podem ser o serviço: a cópia do executável, o `electron.exe` em desenvolvimento ou o Node do sistema. */
const IMAGENS_DO_SERVICO = ['terminais.exe', 'electron.exe', 'node.exe']

/** A imagem do processo do PID pelo `tasklist` (A-S10): o nome, `nenhum` (não existe) ou `desconhecido` (o tasklist falhou). */
export function imagemDoPid(pid: number): Promise<string | 'nenhum' | 'desconhecido'> {
  return new Promise((resolve) => {
    execFile('tasklist', ['/FI', `PID eq ${Math.floor(pid)}`, '/FO', 'CSV', '/NH'], { encoding: 'latin1', windowsHide: true, timeout: 5_000 }, (erro, saida) => {
      if (erro) return resolve('desconhecido')
      const linha = String(saida).trim()
      if (!linha.startsWith('"')) return resolve('nenhum')
      resolve(linha.split('","')[0].replace(/^"/, '').toLowerCase())
    })
  })
}

/** A linha de comando de um PID. Vazia quando não deu para ler (sem prova nenhuma). */
export function linhaDeComando(pid: number): Promise<string> {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${Math.floor(pid)}').CommandLine`], { windowsHide: true, timeout: 15_000 }, (erro, saida) =>
      resolve(erro ? '' : String(saida).trim())
    )
  })
}

/** A linha de comando é a do serviço desta pasta de dados: `servico.cjs --dados <a pasta>`. */
export function ehOServicoDe(linha: string, dados: string): boolean {
  const l = linha.toLowerCase()
  return l.includes('servico.cjs') && l.includes('--dados') && l.includes(resolve(dados).toLowerCase())
}

/**
 * Quem é o PID do `vivo.json` (Decisão 94, A-S10): `servico` só com prova (imagem do serviço e linha de comando com o
 * `servico.cjs` desta pasta de dados); `nenhum` (não existe) e `outro` (PID reaproveitado por outro programa) provam
 * que o serviço não está ali; `desconhecido` quando o tasklist ou a linha de comando não puderam ser lidos.
 */
export type IdentidadeDoPid = 'servico' | 'outro' | 'nenhum' | 'desconhecido'

export async function identidadeDoPid(
  pid: number,
  dados: string,
  deps: { imagem?: (pid: number) => Promise<string>; linhaDeComando?: (pid: number) => Promise<string> } = {}
): Promise<IdentidadeDoPid> {
  const imagem = await (deps.imagem ?? imagemDoPid)(pid)
  if (imagem === 'nenhum' || imagem === 'desconhecido') return imagem
  if (!IMAGENS_DO_SERVICO.includes(imagem)) return 'outro'
  const linha = await (deps.linhaDeComando ?? linhaDeComando)(pid)
  if (!linha) return 'desconhecido'
  return ehOServicoDe(linha, dados) ? 'servico' : 'outro'
}

export type Procura =
  | { situacao: 'ligado'; conexao: Conexao }
  | { situacao: 'nucleo'; conexao: Conexao }
  | { situacao: 'ausente' }
  | { situacao: 'inalcancavel'; motivo: string; vivo: VivoJson | null }

export type DepsDaProcura = {
  conectar?: (pipe: string, token: string) => Promise<Conexao>
  identidadeDoPid?: (pid: number, dados: string) => Promise<IdentidadeDoPid>
}

const lerToken = (arquivo: string): string => {
  try {
    return readFileSync(arquivo, 'utf8').trim()
  } catch {
    return ''
  }
}

export function lerVivo(dados: string): VivoJson | null {
  try {
    return validarVivo(JSON.parse(readFileSync(arquivosDoServico(dados, PROTOCOLO).vivo, 'utf8')))
  } catch {
    return null
  }
}

/**
 * A situação do serviço da pasta de dados (Decisão 94): o pipe do `vivo.json` primeiro; sem ele, o do protocolo atual
 * e os dos menores. `ausente` só com prova: todos os pipes recusam (ENOENT) e o PID do `vivo.json` não existe ou é de
 * outro programa, conferido pela linha de comando (A-S10; um `vivo.json` velho com o PID reaproveitado por outro
 * `node.exe` não segura o app). Na dúvida (não deu para ler quem é o PID), `inalcancavel`, que não retoma nada.
 */
export async function situacaoDoServico(dados: string, deps: DepsDaProcura = {}): Promise<Procura> {
  const conectar = deps.conectar ?? ((pipe: string, token: string) => conectarDeVerdade(pipe, token))
  const vivo = lerVivo(dados)
  const candidatos = [...(vivo ? [{ pipe: vivo.pipe, token: vivo.token }] : []), ...pipesConhecidos(dados, PROTOCOLO)]
  const tentados = new Set<string>()
  for (const c of candidatos) {
    if (tentados.has(c.pipe)) continue
    tentados.add(c.pipe)
    try {
      const conexao = await conectar(c.pipe, lerToken(c.token))
      return conexao.soNucleo ? { situacao: 'nucleo', conexao } : { situacao: 'ligado', conexao }
    } catch (erro) {
      if (erro instanceof FalhaDeConexao && erro.tipo === 'recusada') continue
      return { situacao: 'inalcancavel', motivo: (erro as Error).message, vivo }
    }
  }
  if (!vivo) return { situacao: 'ausente' }
  const quem = await (deps.identidadeDoPid ?? identidadeDoPid)(vivo.pid, dados)
  if (quem === 'servico') return { situacao: 'inalcancavel', motivo: `o processo do serviço (pid ${vivo.pid}) está vivo e o pipe dele não responde`, vivo }
  if (quem === 'desconhecido') return { situacao: 'inalcancavel', motivo: `não consegui conferir se o pid ${vivo.pid} do vivo.json é o serviço de terminais`, vivo }
  return { situacao: 'ausente' }
}

export type DepsDaSubida = DepsDaProcura & {
  dados: string
  base: string
  fontes: Fontes
  pastaInstalada: string
  /** Trocável nos testes (Node do sistema no lugar da cópia, ou um servidor em processo). */
  lancar?: (pasta: string, dados: string, geracao: string) => Pick<ChildProcess, 'on'> | null
  materializar?: typeof materializar
  esperaMs?: number
  intervaloMs?: number
  log?: (mensagem: string) => void
}

export type Garantido = Procura | { situacao: 'subiu'; conexao: Conexao; pasta: string; geracao: string }

/**
 * Sobe um serviço da geração do app: refaz a prova de ausência na hora e, só com o serviço comprovadamente ausente,
 * monta a pasta, poda as antigas, lança e espera o pipe responder. Serviço vivo (de qualquer geração) é devolvido para
 * ser adotado; vivo e mudo, ou de outro protocolo, também volta como está: nunca leva um segundo serviço nem a poda das
 * pastas dele (Decisões 90 e 94). Se outro serviço ocupou o pipe enquanto este subia (código 20), adota esse.
 */
export async function subir(deps: DepsDaSubida): Promise<Garantido> {
  const antes = await situacaoDoServico(deps.dados, deps)
  if (antes.situacao !== 'ausente') return antes
  const geracao = geracaoDe(deps.fontes)
  const pasta = await (deps.materializar ?? materializar)({ base: deps.base, geracao, fontes: deps.fontes, pastaInstalada: deps.pastaInstalada, dados: deps.dados })
  // Em segundo plano: o serviço sobe sem esperar a poda. A pasta `computer` da base é a cópia do servidor do computer
  // use (DESIGN_COMPUTER_USE_NO_APP, Decisão 126), que uma sessão dentro do app pode estar usando: fica.
  void podar(deps.base, [geracao, 'computer'])
  let saiuCom: number | null = null
  const filho = (deps.lancar ?? lancar)(pasta, deps.dados, geracao)
  filho?.on('exit', (codigo) => {
    saiuCom = codigo ?? -1
  })
  deps.log?.(`serviço de terminais: subindo a geração ${geracao}`)
  const fim = Date.now() + (deps.esperaMs ?? ESPERA_DA_SUBIDA_MS)
  let ultimo = ''
  while (Date.now() < fim) {
    // Enquanto sobe, o vivo.json pode ser o velho: o PID dele não importa, só o pipe novo responder.
    const achado = await situacaoDoServico(deps.dados, { ...deps, identidadeDoPid: async () => 'outro' })
    if (achado.situacao === 'ligado' || achado.situacao === 'nucleo') {
      if (achado.situacao === 'nucleo') {
        achado.conexao.fechar()
        throw new ServicoIndisponivel('outro serviço de terminais, de outra versão, ocupou a pasta de dados enquanto este subia')
      }
      return { situacao: 'subiu', conexao: achado.conexao, pasta: achado.conexao.ola.servico.pasta || pasta, geracao: achado.conexao.ola.servico.geracao }
    }
    if (achado.situacao === 'inalcancavel') ultimo = achado.motivo
    // Saiu sem ser por pipe ocupado: não vai responder.
    if (saiuCom !== null && saiuCom !== 20) break
    await new Promise((r) => setTimeout(r, deps.intervaloMs ?? INTERVALO_DA_SUBIDA_MS))
  }
  const diario = fimDoDiario(arquivosDoServico(deps.dados, PROTOCOLO).diario)
  const porque = saiuCom !== null && saiuCom !== 20 ? `o processo do serviço saiu com o código ${saiuCom}` : `o serviço não respondeu em ${Math.round((deps.esperaMs ?? ESPERA_DA_SUBIDA_MS) / 1000)} s`
  throw new ServicoIndisponivel([porque, ultimo, diario ? `Fim do diário:\n${diario}` : ''].filter(Boolean).join('. '))
}

/**
 * Adotar ou subir (Decisão 90), o caminho que o app usa sempre que precisa de um serviço: o vivo da pasta de dados é
 * adotado, de qualquer geração; só sem serviço vivo (provado na hora, por `subir`) sobe um novo. `podeSubir` falso
 * (preferência "app"): procura, mas não sobe.
 */
export async function garantir(deps: DepsDaSubida & { podeSubir: boolean }): Promise<Garantido> {
  return deps.podeSubir ? subir(deps) : situacaoDoServico(deps.dados, deps)
}

/**
 * "Encerrar o serviço à força" (caixa da Decisão 102): mata o PID do `vivo.json` só se a linha de comando dele for a
 * do serviço desta pasta de dados (um PID reaproveitado por outro programa nunca é morto). Os terminais dele fecham
 * junto (A-S11).
 */
export async function encerrarAForca(dados: string, vivo: VivoJson, deps: { linhaDeComando?: (pid: number) => Promise<string>; matar?: (pid: number) => void } = {}): Promise<boolean> {
  const linha = await (deps.linhaDeComando ?? linhaDeComando)(vivo.pid)
  if (!ehOServicoDe(linha, dados)) return false
  try {
    ;(deps.matar ?? ((pid) => process.kill(pid)))(vivo.pid)
    return true
  } catch {
    return false
  }
}

/** Remove o `vivo.json` de um serviço que já não existe (depois de encerrar à força). */
export async function apagarVivo(dados: string): Promise<void> {
  await rm(arquivosDoServico(dados, PROTOCOLO).vivo, { force: true })
}
