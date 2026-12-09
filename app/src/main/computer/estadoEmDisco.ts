// O `estado.json` do computer use (Decisão 129): Parar, atalhos de sistema e o espelho do "Sempre permitir", que o
// servidor relê antes de cada ação. Só o app grava, por `tmp` + `rename`. O vigia desfaz na hora a escrita de fora
// (Decisão 147, barreira 4), e a abertura do app vem do selo, nunca do disco (Decisão 151).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppPermitido } from '@shared/computer'
import type { SeloDoApp } from './selo'

export type EstadoJson = { v: 1; pararTudo: boolean; parados: string[]; atalhos: string[]; semprePermitidos: AppPermitido[] }

export const AVISO_DESFEITO = 'Uma mudança no computer use feita fora do Houdini foi desfeita'
export const AVISO_SEM_SELO = 'As sessões com computer use voltaram paradas porque o registro do Houdini não pôde ser lido; retome em cada uma'

const sha256 = (dados: Buffer | string): string => createHash('sha256').update(dados).digest('hex')

/** Vigia de um arquivo; devolve o "parar de vigiar". Trocável nos testes. */
export type Vigiar = (pasta: string, nome: string, aoMudar: () => void) => () => void

/** Vigia pela pasta (o `rename` troca o arquivo, e o vigia de pasta sobrevive), filtrando pelo nome. */
export const vigiarPelaPasta: Vigiar = (pasta, nome, aoMudar) => {
  let espera: ReturnType<typeof setTimeout> | null = null
  const vigia = watch(pasta, (_evento, arquivo) => {
    if (arquivo !== nome) return
    if (espera) clearTimeout(espera)
    espera = setTimeout(() => {
      espera = null
      aoMudar()
    }, 40)
  })
  vigia.on('error', () => undefined)
  return () => {
    if (espera) clearTimeout(espera)
    vigia.close()
  }
}

export type DepsDoEstadoEmDisco = {
  /** `<userData>\computer`. */
  pasta: string
  selo: SeloDoApp
  log(mensagem: string): void
  notificar(titulo: string, corpo: string): void
  vigiar?: Vigiar
}

export function criarEstadoEmDisco(deps: DepsDoEstadoEmDisco) {
  const arquivo = join(deps.pasta, 'estado.json')
  const vigiar = deps.vigiar ?? vigiarPelaPasta
  // Antes da abertura, a memória é o lado fechado: nada parado de propósito, mas o servidor também não afrouxa sem o
  // hash, que só existe depois da primeira gravação.
  let memoria: EstadoJson = { v: 1, pararTudo: false, parados: [], atalhos: [], semprePermitidos: [] }
  let ultimoHash: string | null = null
  let pararDeVigiar: (() => void) | null = null

  /** Grava a memória inteira. Falha vai ao log; a memória continua valendo para o app. */
  function gravar(): boolean {
    const bytes = `${JSON.stringify(memoria)}\n`
    try {
      mkdirSync(deps.pasta, { recursive: true })
      const temporario = `${arquivo}.${process.pid}.tmp`
      writeFileSync(temporario, bytes, 'utf8')
      try {
        renameSync(temporario, arquivo)
      } catch (erro) {
        rmSync(temporario, { force: true })
        throw erro
      }
      ultimoHash = sha256(bytes)
      return true
    } catch (erro) {
      deps.log(`computer use: não gravei o estado.json (${(erro as Error).message})`)
      return false
    }
  }

  /** O vigia: conteúdo que não é o último gravado pelo app volta ao da memória, com log e aviso. */
  function conferir(): void {
    let atual: Buffer | null = null
    try {
      atual = existsSync(arquivo) ? readFileSync(arquivo) : null
    } catch {
      atual = null
    }
    if (atual && ultimoHash && sha256(atual) === ultimoHash) return
    deps.log('computer use: o estado.json mudou fora do Houdini e foi regravado com o que o app tem na memória')
    gravar()
    deps.notificar('Houdini', AVISO_DESFEITO)
  }

  const seloDoParar = (): Promise<boolean> => deps.selo.gravar({ pararTudo: memoria.pararTudo, parados: [...memoria.parados] })

  return {
    arquivo,
    /**
     * Abertura do app (Decisão 151): `atalhos` vazio; `pararTudo` e `parados` do selo (só os terminais vivos); sem selo
     * legível, todos os vivos parados e o aviso. O "Sempre permitir" é o do arquivo que também está no selo; os do
     * arquivo fora do selo voltam como pendentes. Grava o `estado.json`, regrava o selo e liga o vigia.
     */
    async abrir(entrada: { vivos: string[]; semprePermitidosDoArquivo: AppPermitido[] }): Promise<{ semprePermitidos: AppPermitido[]; pendentes: AppPermitido[]; semSelo: boolean }> {
      const selo = await deps.selo.ler()
      const vivos = new Set(entrada.vivos)
      if (selo) {
        memoria.pararTudo = selo.pararTudo
        memoria.parados = selo.parados.filter((t) => vivos.has(t))
      } else {
        memoria.pararTudo = false
        memoria.parados = [...vivos]
        deps.log(`computer use: sem selo legível na abertura; ${vivos.size} sessão(ões) com computer use ficam paradas e os apps do "Sempre permitir" esperam confirmação`)
        if (vivos.size) deps.notificar('Houdini', AVISO_SEM_SELO)
      }
      memoria.atalhos = []
      const doSelo = new Set(selo?.semprePermitidos ?? [])
      const semprePermitidos = entrada.semprePermitidosDoArquivo.filter((a) => doSelo.has(a.executavel))
      const pendentes = entrada.semprePermitidosDoArquivo.filter((a) => !doSelo.has(a.executavel))
      memoria.semprePermitidos = semprePermitidos
      gravar()
      await deps.selo.gravar({ pararTudo: memoria.pararTudo, parados: [...memoria.parados], semprePermitidos: semprePermitidos.map((a) => a.executavel) })
      pararDeVigiar?.()
      try {
        pararDeVigiar = vigiar(deps.pasta, 'estado.json', conferir)
      } catch (erro) {
        deps.log(`computer use: o vigia do estado.json não ligou (${(erro as Error).message})`)
      }
      return { semprePermitidos, pendentes, semSelo: !selo }
    },
    memoria: (): Readonly<EstadoJson> => memoria,
    /** SHA-256 do último `estado.json` que o app gravou (o `pedido: "estado"` do servidor). Nulo antes da abertura. */
    hash: (): string | null => ultimoHash,
    parado: (terminal: string): boolean => memoria.pararTudo || memoria.parados.includes(terminal),
    atalhos: (terminal: string): boolean => memoria.atalhos.includes(terminal),
    pararTudo: (): boolean => memoria.pararTudo,
    /** Parar aperta: o selo vai antes do arquivo. */
    async parar(terminal: string): Promise<void> {
      if (!memoria.parados.includes(terminal)) memoria.parados = [...memoria.parados, terminal]
      await seloDoParar()
      gravar()
    },
    /** Retomar afrouxa: o arquivo vai antes do selo. Com o "Parar tudo" ligado, a sessão continua parada por ele. */
    async retomar(terminal: string): Promise<void> {
      memoria.parados = memoria.parados.filter((t) => t !== terminal)
      gravar()
      await seloDoParar()
    },
    async mudarPararTudo(ligado: boolean): Promise<void> {
      memoria.pararTudo = ligado
      if (ligado) {
        await seloDoParar()
        gravar()
      } else {
        gravar()
        await seloDoParar()
      }
    },
    /** A chave "Atalhos de sistema" da sessão (R4). Não vai ao selo: a abertura do app sempre zera. */
    mudarAtalhos(terminal: string, ligado: boolean): void {
      memoria.atalhos = ligado ? [...new Set([...memoria.atalhos, terminal])] : memoria.atalhos.filter((t) => t !== terminal)
      gravar()
    },
    /** O espelho do "Sempre permitir" (a ordem do selo fica com quem chama). */
    espelharSemprePermitidos(lista: AppPermitido[]): void {
      memoria.semprePermitidos = lista.map((a) => ({ executavel: a.executavel, nome: a.nome }))
      gravar()
    },
    /** Sessão encerrada: sai de `parados` e de `atalhos` (R4: volta a desligar quando a sessão fecha). */
    async encerrou(terminal: string): Promise<void> {
      if (!memoria.parados.includes(terminal) && !memoria.atalhos.includes(terminal)) return
      const estavaParada = memoria.parados.includes(terminal)
      memoria.parados = memoria.parados.filter((t) => t !== terminal)
      memoria.atalhos = memoria.atalhos.filter((t) => t !== terminal)
      gravar()
      if (estavaParada) await seloDoParar()
    },
    /** Só para os testes e o vigia: confere agora, sem esperar o `fs.watch`. */
    conferirAgora: conferir,
    fechar(): void {
      pararDeVigiar?.()
      pararDeVigiar = null
    }
  }
}

export type EstadoEmDisco = ReturnType<typeof criarEstadoEmDisco>
