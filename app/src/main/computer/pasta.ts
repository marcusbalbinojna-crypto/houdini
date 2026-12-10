// A cópia do servidor houdini-computer e o --mcp-config de cada sessão (Decisões 126, 127 e 152). O `claude` nunca
// aponta para a pasta instalada: a cada sessão com computer use, a fonte (conferida uma vez por execução contra o hash
// do build) é copiada para `<base do serviço>\computer\<hash12>\`, arquivo por arquivo, cada um conferido antes do
// `rename`; o `mcp-<hash>.json` é montado, comparado byte a byte e regravado se diferir.
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { INSTALACAO_ALTERADA, SEM_NODE_PARA_O_COMPUTER } from '@shared/computer'
import { gravarConferindo } from '../terminais/ganchos'

/** Os cinco arquivos que rodam (os testes e o runtime falso ficam fora do instalador e da cópia). */
export const ARQUIVOS_DO_SERVIDOR = ['servidor.mjs', 'travas.mjs', 'canalDoApp.mjs', 'runtime.ps1', 'tela.ps1'] as const

export type HashesDoServidor = Record<string, string>

/** O que o build espera: `__COMPUTER_HASHES__` e `__GANCHO_HASH__` (ou o recalculado no dev). */
export type Esperado = { computer: HashesDoServidor; gancho: string }

export const DIAS_DAS_PASTAS_VELHAS = 7

const sha256 = (dados: Buffer | string): string => createHash('sha256').update(dados).digest('hex')
const aleatorio = (): string => randomBytes(4).toString('hex')

export function hashDoArquivo(arquivo: string): string | null {
  try {
    return sha256(readFileSync(arquivo))
  } catch {
    return null
  }
}

/** O nome da pasta da cópia: 12 hex do SHA-256 dos cinco hashes. Outra versão do servidor, outra pasta. */
export function hash12(hashes: HashesDoServidor): string {
  return sha256(ARQUIVOS_DO_SERVIDOR.map((a) => `${a}:${hashes[a] ?? ''}`).join('\n')).slice(0, 12)
}

/**
 * Confere a fonte (os cinco arquivos e o gancho instalado) contra o hash do build. Empacotado: diferença desliga o
 * computer use até reinstalar. Dev: a diferença vai ao log e vale o recalculado, porque o Marcus edita a fonte.
 */
export function conferirFonte(o: { fonte: string; gancho: string; doBuild: Esperado | null; empacotado: boolean; log: (mensagem: string) => void }): { esperado: Esperado } | { motivo: string } {
  const computer: HashesDoServidor = {}
  for (const arquivo of ARQUIVOS_DO_SERVIDOR) {
    const h = hashDoArquivo(join(o.fonte, arquivo))
    if (!h) {
      o.log(`computer use: falta ${arquivo} na fonte (${o.fonte})`)
      return { motivo: INSTALACAO_ALTERADA }
    }
    computer[arquivo] = h
  }
  const gancho = hashDoArquivo(o.gancho)
  if (!gancho) {
    o.log(`computer use: falta o gancho (${o.gancho})`)
    return { motivo: INSTALACAO_ALTERADA }
  }
  const igual = o.doBuild !== null && gancho === o.doBuild.gancho && ARQUIVOS_DO_SERVIDOR.every((a) => o.doBuild?.computer[a] === computer[a])
  if (igual) return { esperado: o.doBuild as Esperado }
  if (o.empacotado) {
    o.log(`computer use: a fonte em ${o.fonte} ou o gancho não batem com o build; o computer use fica desligado até reinstalar`)
    return { motivo: INSTALACAO_ALTERADA }
  }
  o.log('computer use (dev): a fonte mudou desde que o dev subiu; vale o hash recalculado agora')
  return { esperado: { computer, gancho } }
}

/** Copia um arquivo da fonte para `destino` conferindo o que foi copiado; nunca renomeia um que não bate. */
function copiarConferindo(origem: string, destino: string, esperado: string): boolean {
  const temporario = `${destino}.${process.pid}.${aleatorio()}.tmp`
  try {
    copyFileSync(origem, temporario)
    if (hashDoArquivo(temporario) !== esperado) {
      rmSync(temporario, { force: true })
      return false
    }
    renameSync(temporario, destino)
    return true
  } catch (erro) {
    rmSync(temporario, { force: true })
    throw erro
  }
}

/**
 * A cópia da sessão (Decisão 152): sem confiar no `materializado.json`, recalcula cada arquivo de `<base>\<hash12>\`.
 * Pasta faltando: monta em `.montando-*` e renomeia, cada arquivo conferido antes. Arquivo faltando ou diferente:
 * copia de novo só ele, por `tmp` + `rename` (a pasta pode estar em uso por outra sessão). Sobrando: apagado. Fonte que
 * mudou depois da conferência (a cópia não bate): nada é renomeado e volta o motivo.
 */
export function materializarServidor(o: { fonte: string; base: string; esperado: HashesDoServidor; log: (mensagem: string) => void }): { pasta: string } | { motivo: string } {
  const pasta = join(o.base, hash12(o.esperado))
  try {
    mkdirSync(o.base, { recursive: true })
    if (!existsSync(pasta)) {
      const montando = join(o.base, `.montando-${process.pid}-${aleatorio()}`)
      mkdirSync(montando)
      for (const arquivo of ARQUIVOS_DO_SERVIDOR) {
        copyFileSync(join(o.fonte, arquivo), join(montando, arquivo))
        if (hashDoArquivo(join(montando, arquivo)) !== o.esperado[arquivo]) {
          rmSync(montando, { recursive: true, force: true })
          o.log(`computer use: ${arquivo} da fonte não bate com o esperado; a cópia não foi montada`)
          return { motivo: INSTALACAO_ALTERADA }
        }
      }
      writeFileSync(join(montando, 'materializado.json'), `${JSON.stringify({ hashes: o.esperado, em: new Date().toISOString() }, null, 2)}\n`, 'utf8')
      try {
        renameSync(montando, pasta)
      } catch (erro) {
        rmSync(montando, { recursive: true, force: true })
        // Outra abertura montou a mesma pasta ao mesmo tempo: segue para a conferência dela.
        if (!existsSync(pasta)) throw erro
      }
    }
    let refeita = false
    for (const arquivo of ARQUIVOS_DO_SERVIDOR) {
      const alvo = join(pasta, arquivo)
      if (hashDoArquivo(alvo) === o.esperado[arquivo]) continue
      if (!copiarConferindo(join(o.fonte, arquivo), alvo, o.esperado[arquivo])) {
        o.log(`computer use: ${arquivo} da fonte não bate com o esperado; a cópia ficou como estava`)
        return { motivo: INSTALACAO_ALTERADA }
      }
      refeita = true
    }
    for (const nome of readdirSync(pasta)) {
      if ((ARQUIVOS_DO_SERVIDOR as readonly string[]).includes(nome) || nome === 'materializado.json') continue
      rmSync(join(pasta, nome), { recursive: true, force: true })
      refeita = true
    }
    if (refeita) o.log(`computer use: a cópia do computer use estava alterada e foi refeita (${pasta})`)
    // A data da pasta marca o último uso, para a limpeza das velhas.
    const agora = new Date()
    utimesSync(pasta, agora, agora)
    return { pasta }
  } catch (erro) {
    o.log(`computer use: não consegui montar a cópia em ${pasta} (${(erro as Error).message})`)
    return { motivo: `não consegui copiar o servidor do computer use (${(erro as Error).message})` }
  }
}

const barra = (caminho: string): string => caminho.replace(/\\/g, '/')

/**
 * O `--mcp-config` (Decisão 127), função pura: o `node`, o `servidor.mjs` da cópia conferida, a pasta de dados e o exe
 * do app; as variáveis do canal e os caminhos protegidos por `${}` (a ficha nunca vai ao disco). As duas trocas de
 * script dos testes vão vazias (M2): um `setx` do agente não troca o runtime. O nome é o hash do conteúdo.
 */
export function montarMcpConfig(o: { node: string; pasta: string; dados: string; appExe: string }): { arquivo: string; conteudo: string } {
  const config = {
    mcpServers: {
      'houdini-computer': {
        command: barra(o.node),
        args: [barra(join(o.pasta, 'servidor.mjs'))],
        env: {
          ORQ_APP_CANAL: '${ORQ_APP_CANAL}',
          ORQ_APP_TERMINAL: '${ORQ_APP_TERMINAL}',
          ORQ_APP_FICHA: '${ORQ_APP_FICHA}',
          ORQ_APP_PAPEL: '${ORQ_APP_PAPEL}',
          ORQ_APP_PROTEGIDOS: '${ORQ_APP_PROTEGIDOS}',
          HOUDINI_COMPUTER_DADOS: barra(o.dados),
          HOUDINI_COMPUTER_APP_EXE: barra(o.appExe),
          HOUDINI_COMPUTER_RUNTIME_CMD: '',
          HOUDINI_COMPUTER_TELA_CMD: ''
        },
        timeout: 600000
      }
    }
  }
  const conteudo = `${JSON.stringify(config, null, 2)}\n`
  return { arquivo: join(o.dados, `mcp-${sha256(conteudo).slice(0, 8)}.json`), conteudo }
}

/**
 * Na abertura do app: apaga as cópias e os `mcp-*.json` sem uso há 7 dias (a data é renovada a cada sessão que usa),
 * menos a cópia e o `--mcp-config` deste build.
 */
export function limparPastasVelhas(o: { base: string; dados: string; manter: string[]; agora?: number; log: (mensagem: string) => void }): number {
  const limite = (o.agora ?? Date.now()) - DIAS_DAS_PASTAS_VELHAS * 24 * 60 * 60 * 1000
  let apagados = 0
  const varrer = (pasta: string, entra: (nome: string) => boolean) => {
    if (!existsSync(pasta)) return
    for (const nome of readdirSync(pasta)) {
      if (!entra(nome) || o.manter.includes(nome)) continue
      try {
        const caminho = join(pasta, nome)
        if (statSync(caminho).mtimeMs >= limite) continue
        rmSync(caminho, { recursive: true, force: true })
        apagados += 1
      } catch (erro) {
        o.log(`computer use: não apaguei ${nome} (${(erro as Error).message})`)
      }
    }
  }
  varrer(o.base, (nome) => /^[0-9a-f]{12}$/.test(nome) || nome.startsWith('.montando-'))
  varrer(o.dados, (nome) => /^mcp-[0-9a-f]{8}\.json$/.test(nome))
  return apagados
}

export type DepsDaPasta = {
  /** A fonte: `app.asar.unpacked\scripts\houdini-computer` (empacotado) ou `app\scripts\houdini-computer` (dev). */
  fonte: string
  /** O `scripts\gancho.cjs` instalado. */
  gancho: string
  doBuild: Esperado | null
  empacotado: boolean
  /** `<base do serviço>\computer`. */
  base: string
  /** `<userData>\computer`. */
  dados: string
  node: string | null
  appExe: string
  log(mensagem: string): void
}

/**
 * A cópia e o `--mcp-config` com o estado da execução: a fonte é conferida uma vez; uma fonte alterada (na conferência
 * ou descoberta numa recópia) desliga o computer use até o fim da execução.
 */
export function criarPastaDoServidor(deps: DepsDaPasta) {
  let conferencia: { esperado: Esperado } | { motivo: string } | null = null
  let alterada: string | null = null

  function conferir(): { esperado: Esperado } | { motivo: string } {
    if (alterada) return { motivo: alterada }
    if (!conferencia) conferencia = conferirFonte({ fonte: deps.fonte, gancho: deps.gancho, doBuild: deps.doBuild, empacotado: deps.empacotado, log: deps.log })
    if ('motivo' in conferencia) alterada = conferencia.motivo
    return conferencia
  }

  return {
    /** Por que a chave fica desabilitada agora; nulo, pode ligar. Não confere a fonte (isso fica para a primeira sessão). */
    indisponivel: (): string | null => (!deps.node ? SEM_NODE_PARA_O_COMPUTER : alterada),
    /** O esperado do build (ou o recalculado no dev), conferindo a fonte na primeira vez. */
    conferir,
    /** A cópia conferida e o `--mcp-config` conferido. */
    preparar(): { mcp: string; pasta: string } | { motivo: string } {
      if (!deps.node) return { motivo: SEM_NODE_PARA_O_COMPUTER }
      const c = conferir()
      if ('motivo' in c) return c
      const copia = materializarServidor({ fonte: deps.fonte, base: deps.base, esperado: c.esperado.computer, log: deps.log })
      if ('motivo' in copia) {
        if (copia.motivo === INSTALACAO_ALTERADA) alterada = INSTALACAO_ALTERADA
        return copia
      }
      try {
        const r = gravarConferindo(montarMcpConfig({ node: deps.node, pasta: copia.pasta, dados: deps.dados, appExe: deps.appExe }))
        if (r.existia && r.regravou) deps.log(`computer use: o --mcp-config do computer use estava alterado e foi regravado (${r.arquivo})`)
        return { mcp: r.arquivo, pasta: copia.pasta }
      } catch (erro) {
        deps.log(`computer use: não gravei o --mcp-config (${(erro as Error).message})`)
        return { motivo: `não consegui gravar o --mcp-config do computer use (${(erro as Error).message})` }
      }
    },
    /** A limpeza da abertura do app, mantendo a cópia deste build. */
    limpar(): number {
      const c = deps.node ? conferir() : null
      const manter = c && 'esperado' in c ? [hash12(c.esperado.computer)] : []
      return limparPastasVelhas({ base: deps.base, dados: deps.dados, manter, log: deps.log })
    }
  }
}

export type PastaDoServidor = ReturnType<typeof criarPastaDoServidor>
