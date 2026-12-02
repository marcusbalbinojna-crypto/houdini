// Painel Ferramentas no motor: a detecção, o terminal do instalador ou do login e a detecção de novo quando ele sai.
// O terminal é o mesmo do app (gerente + node-pty, Decisões 13 e 22), dentro do app: um instalador não precisa
// sobreviver a reiniciar o Houdini. Um terminal por vez, e só ações de forma conhecida: a tela diz qual ferramenta, e
// a linha sai de `comandos.ts`. O app não lê nem grava credencial de nenhum agente.
import { DADOS_DAS_FERRAMENTAS, type AcaoDaFerramenta, type IdDaFerramenta, type RetratoDasFerramentas, type SituacaoDaFerramenta, type TerminalDaFerramenta, ehFerramenta, mensagemDeAgenteAusente, temLogin } from '@shared/ferramentas'
import { type Spawn, criarGerente } from '../terminais/gerente'
import { type LinhaDoTerminal, comandoDeInstalar, comandoDeLogin } from './comandos'

export class RecusaDeFerramenta extends Error {}

export type DadosDoTerminalDaFerramenta = { terminal: string; dados: string }

export type DepsDasFerramentas = {
  spawn: Spawn
  /** As quatro, com versão (`detectarFerramentas`). */
  detectar(): Promise<SituacaoDaFerramenta[]>
  /** Relê o PATH do registro para o processo do app (`atualizarPathDoRegistro`). Falso quando a leitura falhou. */
  atualizarPath(): Promise<boolean>
  localizarAgente(agente: 'claude' | 'codex'): string | null
  powershell: string
  /** Onde o terminal abre: a pasta do usuário. */
  pasta: string
  /** O app abriu com o Node achado: os ganchos foram montados com ele. */
  nodeAoAbrir: boolean
  /** O modo escritório (Decisão 131): `atualizar` e `abrirConferencia` só existem com ele ligado (AT-ESC-01). */
  escritorioLigado(): boolean
  emitir(retrato: RetratoDasFerramentas): void
  emitirDados(dados: DadosDoTerminalDaFerramenta): void
  log(mensagem: string): void
  agora?: () => number
  ambiente?: NodeJS.ProcessEnv
  /** Para os testes: o envio do que chegou durante o retrato. */
  depois?: (fn: () => void) => void
}

const COLUNAS = 110
const LINHAS = 30

export function criarFerramentas(deps: DepsDasFerramentas) {
  const agora = deps.agora ?? Date.now
  const depois = deps.depois ?? ((fn: () => void) => void setTimeout(fn, 0))
  let ferramentas: SituacaoDaFerramenta[] | null = null
  let detectadoEm: number | null = null
  let emDeteccao: Promise<RetratoDasFerramentas> | null = null
  // Um terminal saiu durante uma detecção: a que corria pode ter lido o PATH antes do instalador terminar.
  let deNovo = false
  let terminal: TerminalDaFerramenta | null = null
  let contador = 0
  // A janela recebe só o terminal anexado; durante o retrato, o que chega espera e vai depois da resposta.
  let anexado: string | null = null
  let segurando = false
  let guardado = ''
  // Cada anexo tem a sua vez: um anexo antigo não solta o que o mais novo está segurando.
  let vezDoAnexo = 0

  const gerente = criarGerente({
    spawn: deps.spawn,
    ambiente: deps.ambiente,
    aoProduzir(id, dados) {
      if (id !== anexado) return
      if (segurando) guardado += dados
      else deps.emitirDados({ terminal: id, dados })
    },
    aoEncerrar(id, codigo) {
      if (terminal?.id !== id) return
      terminal = { ...terminal, vivo: false, codigo }
      deps.log(`ferramentas: ${terminal.acao} do ${terminal.ferramenta} terminou (código ${codigo})`)
      emitir()
      // O instalador mudou o PATH no registro: relê e confere tudo de novo, sozinho. Sempre uma rodada nova.
      void detectar(true, true)
    }
  })

  function retrato(): RetratoDasFerramentas {
    const node = ferramentas?.find((f) => f.id === 'node')
    return { ferramentas, detectando: emDeteccao !== null, detectadoEm, terminal, reiniciarParaONode: !deps.nodeAoAbrir && Boolean(node?.instalada) }
  }

  function emitir(): void {
    deps.emitir(retrato())
  }

  /**
   * Detecta as quatro. `relerPath`: antes, relê o PATH do registro (depois de um terminal do painel e no "Conferir de
   * novo"). A detecção da abertura do app não relê: o PATH com que o app abriu fica como está até a pessoa agir.
   * Pedidos juntos esperam a mesma detecção. `nova` (o fim de um terminal do painel): com uma detecção em curso, que
   * pode ter lido o PATH antes do instalador terminar, roda outra logo depois dela; quem espera recebe a nova.
   */
  function detectar(relerPath = true, nova = false): Promise<RetratoDasFerramentas> {
    if (emDeteccao) {
      if (nova) deNovo = true
      return emDeteccao
    }
    const rodada = (async () => {
      try {
        if (relerPath && !(await deps.atualizarPath())) deps.log('ferramentas: não consegui reler o PATH do registro; detecto com o PATH de agora')
      } catch (erro) {
        deps.log(`ferramentas: leitura do PATH falhou (${(erro as Error).message})`)
      }
      try {
        ferramentas = await deps.detectar()
        detectadoEm = agora()
      } catch (erro) {
        deps.log(`ferramentas: detecção falhou (${(erro as Error).message})`)
      }
    })()
    emDeteccao = rodada.then(() => {
      emDeteccao = null
      if (deNovo) {
        deNovo = false
        return detectar(true)
      }
      emitir()
      return retrato()
    })
    emitir()
    return emDeteccao
  }

  function exigirLivre(): void {
    if (terminal?.vivo) throw new RecusaDeFerramenta(`o terminal "${DADOS_DAS_FERRAMENTAS[terminal.ferramenta].nome}" ainda está aberto no painel; espere terminar ou encerre-o`)
  }

  function exigirTerminal(id: string): TerminalDaFerramenta {
    if (!terminal || terminal.id !== id) throw new RecusaDeFerramenta('este terminal do painel Ferramentas não está mais aberto')
    return terminal
  }

  /** Modo escritório desligado (o padrão): o painel fica como era, sem atualizar nem conferência (AT-ESC-01). */
  function exigirEscritorio(): void {
    if (!deps.escritorioLigado()) throw new RecusaDeFerramenta('isso só existe com o modo escritório ligado')
  }

  /** `pasta`: onde o terminal abre; a pasta do usuário, salvo a conferência do "Preparar este PC" (pasta da pessoa). */
  function abrir(ferramenta: IdDaFerramenta, acao: AcaoDaFerramenta, linha: LinhaDoTerminal, pasta: string = deps.pasta): RetratoDasFerramentas {
    const id = `F-${ferramenta}-${++contador}`
    const anterior = terminal
    gerente.abrir({ id, comando: linha.comando, argumentos: linha.argumentos, pasta, cols: COLUNAS, rows: LINHAS, variaveis: {} })
    // Só a tela do último fica guardada.
    if (anterior) gerente.esquecer(anterior.id)
    terminal = { id, ferramenta, acao, vivo: true, codigo: null }
    deps.log(`ferramentas: ${acao} do ${ferramenta} aberto (${linha.comando})`)
    emitir()
    return retrato()
  }

  return {
    retrato,
    detectar,

    /** O instalador oficial num terminal do app. Recusa ferramenta desconhecida, já instalada, ou com outro terminal aberto. */
    instalar(id: unknown): RetratoDasFerramentas {
      if (!ehFerramenta(id)) throw new RecusaDeFerramenta('ferramenta desconhecida')
      exigirLivre()
      const atual = ferramentas?.find((f) => f.id === id)
      if (atual?.instalada) throw new RecusaDeFerramenta(`o ${DADOS_DAS_FERRAMENTAS[id].nome} já está instalado${atual.versao ? ` (${atual.versao})` : ''}`)
      return abrir(id, 'instalar', comandoDeInstalar(id, deps.powershell))
    },

    /** O próprio agente num terminal do app, para a pessoa logar nele. Só Claude Code e Codex, e só instalados. */
    login(id: unknown): RetratoDasFerramentas {
      if (!temLogin(id)) throw new RecusaDeFerramenta('só o Claude Code e o Codex têm login pelo painel')
      exigirLivre()
      const executavel = deps.localizarAgente(id)
      if (!executavel) throw new RecusaDeFerramenta(mensagemDeAgenteAusente(id))
      return abrir(id, 'login', comandoDeLogin(id, executavel))
    },

    /**
     * Modo escritório (Decisão 139): o instalador oficial do Claude Code com ele já instalado, para subir uma versão
     * abaixo do mínimo da trava. Só o Claude Code; sem administrador, na conta da pessoa (A10).
     */
    atualizar(id: unknown): RetratoDasFerramentas {
      exigirEscritorio()
      if (id !== 'claude') throw new RecusaDeFerramenta('só o Claude Code se atualiza pelo painel')
      exigirLivre()
      return abrir('claude', 'atualizar', comandoDeInstalar('claude', deps.powershell))
    },

    /**
     * Modo escritório (Decisão 138): o `claude` sem argumentos na pasta da pessoa, sem o `--settings` do app, para a
     * conferência do `/status` ler só o que o Claude Code carrega sozinho. O serviço da trava escreve e lê a tela.
     */
    abrirConferencia(pasta: string): RetratoDasFerramentas {
      exigirEscritorio()
      exigirLivre()
      const executavel = deps.localizarAgente('claude')
      if (!executavel) throw new RecusaDeFerramenta(mensagemDeAgenteAusente('claude'))
      return abrir('claude', 'conferir', { comando: executavel, argumentos: [] }, pasta)
    },

    /** As linhas visíveis do terminal do painel; nulo quando a tela dele não está mais guardada. */
    async telaDoTerminal(id: string): Promise<string[] | null> {
      return (await gerente.espelho(id)?.linhas()) ?? null
    },

    /** Liga a janela ao terminal: a tela inteira agora; depois, só os bytes novos (como `anexar` das sessões). */
    async anexar(id: string, cols: number, rows: number): Promise<string> {
      exigirTerminal(id)
      const espelho = gerente.espelho(id)
      anexado = id
      const vez = ++vezDoAnexo
      segurando = true
      guardado = ''
      const inicio = espelho?.recebidos() ?? 0
      try {
        if (gerente.vivo(id)) gerente.redimensionar(id, cols, rows)
        const { texto, ate } = (await espelho?.retratoComPosicao()) ?? { texto: '', ate: 0 }
        // O que o retrato já tem sai do guardado.
        guardado = guardado.slice(Math.min(guardado.length, Math.max(0, ate - inicio)))
        return texto
      } finally {
        // Depois da resposta, na ordem: o guardado, e daí em diante direto.
        depois(() => {
          if (vez !== vezDoAnexo) return
          segurando = false
          const resto = guardado
          guardado = ''
          if (resto && anexado === id) deps.emitirDados({ terminal: id, dados: resto })
        })
      }
    },
    desanexar(id: string): void {
      if (anexado === id) anexado = null
    },
    escrever(id: string, texto: string): void {
      const t = exigirTerminal(id)
      if (!t.vivo || !gerente.vivo(id)) throw new RecusaDeFerramenta('este terminal já terminou')
      gerente.escrever(id, texto)
    },
    redimensionar(id: string, cols: number, rows: number): void {
      if (terminal?.id === id && gerente.vivo(id)) gerente.redimensionar(id, cols, rows)
    },
    encerrar(id: string): void {
      exigirTerminal(id)
      gerente.encerrar(id)
    },
    /** O app está saindo: o instalador ou o login aberto vai junto. */
    fechar(): void {
      gerente.encerrarTodos()
    }
  }
}

export type Ferramentas = ReturnType<typeof criarFerramentas>
