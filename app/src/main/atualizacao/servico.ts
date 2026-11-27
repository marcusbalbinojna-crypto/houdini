// O serviço da atualização (Decisões 108 a 110): a agenda (10 s depois de abrir e a cada 6 h de relógio de parede),
// as três ações da tela, a repetição quieta de uma consulta automática que falhou por rede, a notificação e o clique
// de "Reiniciar para atualizar", que é a entrada única da instalação (contrato para a U4). Não importa o Electron
// nem o electron-updater: os dois chegam por `deps`, e os testes rodam com um updater e um relógio falsos.
import type { EstadoDaAtualizacao, Resultado } from '@shared/protocolo'
import type { ServicoDaVersao } from './antes'
import type { FeedResolvido } from './config'
import { type EventoDaMaquina, type Maquina, desligada, inicial, nascidaEmErro, reduzir } from './maquina'
import { type Contexto, ehFalhaDeRede, motivoDe } from './motivos'
import { type Pendente, conferirAoAbrir } from './pendente'

/** O updater visto pelo serviço (`updater.ts` é o único que fala com o electron-updater). */
export type Atualizador = {
  /** A versão maior que a instalada, ou nulo se não há. Lança na falha, sem baixar nada. */
  consultar(): Promise<string | null>
  /** Baixa a versão achada e confere o sha512; resolve com a versão baixada. Lança na falha. */
  baixar(): Promise<string>
  /** O instalador baixado ainda está no disco. */
  instaladorExiste(): boolean
  /** U4: o serviço de terminais que a versão achada traz (do latest.yml); nulo quando a release não diz. */
  servicoDaVersao?(): ServicoDaVersao | null
  /** `quitAndInstall(true, true)`: dispara o instalador e agenda o `app.quit()`. Falso se não disparou. */
  instalar(): boolean
  /** O percentual do download, 0 a 100. Devolve a função que para de ouvir. */
  aoProgresso(ouvinte: (percentual: number) => void): () => void
}

export type DepsDaAtualizacao = {
  /** `app.getVersion()`. */
  versao: string
  feed: FeedResolvido
  /** Nulo quando o feed não permite consultar (desligada ou erro de configuração): nenhuma chamada de rede. */
  atualizador: Atualizador | null
  pendente: Pendente
  /** Para as frases de erro: dono e repositório, e os tokens a apagar de qualquer texto. */
  contexto: Contexto
  /** O retrato mudou (`motor.marcarApp()`). */
  aoMudar(): void
  /**
   * Ponto de extensão: chamado em `pronta`, antes de qualquer efeito, com a versão que vai ser instalada. Na U3 era a
   * pergunta do "Reiniciar o Houdini" (D-016); na U4, a pergunta única do que fecha mesmo assim (`antes.ts`, D-020).
   * Falso: nada muda, segue `pronta`.
   */
  antesDeInstalar(versao: string): Promise<boolean>
  /** `bandeja.reiniciar('instalar', true)` → `saida.sair('manter', 'instalar')`. Falso: o instalador não disparou. */
  sairParaInstalar(): Promise<boolean>
  /** "Sair" ou "Reiniciar o Houdini" já em curso: o clique não grava nem dispara nada (revisão da U3, achado 3). */
  saidaEmCurso?(): boolean
  /** Notificação do Windows (S2), só com a janela escondida, uma vez por versão. */
  notificar?(titulo: string, corpo: string): void
  janelaVisivel?(): boolean
  agora?(): number
  log?(mensagem: string): void
}

/** Ritmo da Decisão 108, em ms. */
export const RITMO = {
  primeira: 10_000,
  batida: 10 * 60_000,
  intervalo: 6 * 60 * 60_000,
  /** Repetições de uma consulta automática que falhou por rede: depois da terceira falha, o estado vira erro. */
  repeticoes: [60_000, 5 * 60_000, 15 * 60_000]
} as const

const RECUSA = {
  desligada: 'a atualização está desligada neste app',
  ocupada: 'já há uma consulta, um download ou uma instalação em andamento',
  semVersao: 'não há versão nova para baixar',
  naoPronta: 'não há atualização pronta para instalar',
  semInstalador: 'O instalador baixado não está mais no disco; baixe de novo',
  naoIniciou: 'O instalador não iniciou',
  saindo: 'o Houdini já está saindo; a atualização fica para quando ele abrir de novo'
} as const

export function criarAtualizacao(deps: DepsDaAtualizacao) {
  const agora = deps.agora ?? Date.now
  const log = deps.log ?? (() => undefined)
  const { atualizador } = deps

  // Ao abrir: o registro pendente diz se a última atualização deu certo; é apagado nos três casos (Decisão 110, 5).
  const registro = deps.pendente.ler()
  const conferido = conferirAoAbrir(deps.versao, registro)
  if (registro) {
    try {
      deps.pendente.limpar()
    } catch (erro) {
      log(`atualização: não consegui apagar o registro pendente (${(erro as Error).message})`)
    }
    if (conferido.atualizadaDe) log(`atualização: aberto na ${deps.versao}, atualizado da ${conferido.atualizadaDe}`)
    if (conferido.naoTerminou) log(`atualização: ${conferido.naoTerminou.motivo}`)
  }
  const origem = deps.feed.tipo === 'github' || deps.feed.tipo === 'local' ? deps.feed.tipo : null
  let m: Maquina =
    deps.feed.tipo === 'desligada'
      ? desligada(deps.versao, deps.feed.motivo)
      : deps.feed.tipo === 'erro' || !atualizador || !origem
        ? nascidaEmErro(deps.versao, deps.feed.tipo === 'erro' ? deps.feed.motivo : RECUSA.desligada, { atualizadaDe: conferido.atualizadaDe })
        : conferido.naoTerminou
          ? nascidaEmErro(deps.versao, conferido.naoTerminou.motivo, { etapa: 'instalacao', nova: conferido.naoTerminou.para, origem })
          : inicial(deps.versao, origem, conferido.atualizadaDe)

  /** Falhas de rede seguidas em consultas automáticas (zera quando uma consulta termina sem falha de rede). */
  let falhasDeRede = 0
  /** Quando terminou a última consulta, com ou sem falha: a batida conta 6 h a partir daqui. */
  let ultimaConsulta: number | null = null
  const notificadas = new Set<string>()
  let primeira: ReturnType<typeof setTimeout> | null = null
  let repeticao: ReturnType<typeof setTimeout> | null = null
  let batida: ReturnType<typeof setInterval> | null = null
  let pararDeOuvir: (() => void) | null = null
  /** O download em andamento (a ação devolve na hora; os testes esperam por aqui). */
  let download: Promise<void> | null = null

  function aplicar(evento: EventoDaMaquina): void {
    const antes = m
    m = reduzir(m, evento)
    if (m !== antes) deps.aoMudar()
  }

  /** A situação de agora (lida por função: `aplicar` troca `m` no meio das funções). */
  const situacao = () => m.estado.situacao

  function ocupada(): boolean {
    const s = situacao()
    return s === 'consultando' || s === 'baixando' || s === 'instalando'
  }

  function agendar(proxima: number | null): void {
    aplicar({ tipo: 'agenda', proxima })
  }

  function avisarSeEscondida(versao: string): void {
    if (notificadas.has(versao) || !deps.notificar || deps.janelaVisivel?.() !== false) return
    notificadas.add(versao)
    deps.notificar(`Houdini ${versao} disponível`, `Você está na ${deps.versao}. Abra o Houdini e use "Baixar", na faixa de cima.`)
  }

  /**
   * Uma consulta. `automatica`: a da agenda ou a repetição; uma falha de rede dela fica quieta até a terceira (Decisão
   * 108). Pedida pelo Marcus, qualquer falha vira erro na hora.
   */
  async function consultar(automatica: boolean): Promise<void> {
    if (!atualizador || ocupada()) return
    if (repeticao) {
      clearTimeout(repeticao)
      repeticao = null
    }
    aplicar({ tipo: 'consulta-comecou' })
    if (situacao() !== 'consultando') return
    try {
      const versao = await atualizador.consultar()
      ultimaConsulta = agora()
      falhasDeRede = 0
      if (versao) {
        aplicar({ tipo: 'versao-achada', versao, em: ultimaConsulta })
        if (situacao() === 'disponivel') avisarSeEscondida(versao)
      } else aplicar({ tipo: 'sem-versao-maior', em: ultimaConsulta })
      agendar(ultimaConsulta + RITMO.intervalo)
    } catch (erro) {
      const motivo = motivoDe(erro, 'consulta', deps.contexto)
      const rede = ehFalhaDeRede(erro)
      log(`atualização: consulta ${automatica ? 'automática ' : ''}falhou: ${motivo}`)
      if (automatica && rede) {
        falhasDeRede += 1
        const espera = RITMO.repeticoes[falhasDeRede - 1]
        if (falhasDeRede < 3) aplicar({ tipo: 'falha-quieta' })
        else {
          ultimaConsulta = agora()
          aplicar({ tipo: 'falha', etapa: 'consulta', motivo, em: ultimaConsulta })
        }
        if (espera !== undefined) {
          repeticao = setTimeout(() => {
            repeticao = null
            void consultar(true)
          }, espera)
          agendar(agora() + espera)
        } else agendar((ultimaConsulta ?? agora()) + RITMO.intervalo)
        return
      }
      if (!rede) falhasDeRede = 0
      ultimaConsulta = agora()
      aplicar({ tipo: 'falha', etapa: 'consulta', motivo, em: ultimaConsulta })
      agendar(ultimaConsulta + RITMO.intervalo)
    }
  }

  /** A batida de 10 min: passaram 6 h desde a última consulta (o relógio de parede conta o tempo de suspensão)? */
  function bater(): void {
    if (!atualizador || ocupada() || repeticao) return
    // Um erro da instalação fica à vista até o Marcus agir ("Tentar de novo" procura de novo).
    if (m.estado.situacao === 'erro' && m.estado.etapa === 'instalacao') return
    if (ultimaConsulta === null || agora() - ultimaConsulta >= RITMO.intervalo) void consultar(true)
  }

  async function instalar(): Promise<Resultado> {
    if (!atualizador || m.estado.situacao !== 'pronta' || !m.estado.nova) return { ok: false, motivo: RECUSA.naoPronta }
    if (!atualizador.instaladorExiste()) {
      // Sem o arquivo, o updater dispararia um caminho que não existe e o app sairia sem instalar (passo 0).
      aplicar({ tipo: 'falha', etapa: 'download', motivo: RECUSA.semInstalador })
      return { ok: false, motivo: RECUSA.semInstalador }
    }
    if (deps.saidaEmCurso?.()) return { ok: false, motivo: RECUSA.saindo }
    if (!(await deps.antesDeInstalar(m.estado.nova))) return { ok: false, motivo: null }
    if (deps.saidaEmCurso?.()) return { ok: false, motivo: RECUSA.saindo }
    // A pergunta é assíncrona: o estado pode ter mudado enquanto o Marcus decidia.
    if (situacao() !== 'pronta' || !m.estado.nova) return { ok: false, motivo: RECUSA.naoPronta }
    const para = m.estado.nova
    aplicar({ tipo: 'instalando' })
    try {
      deps.pendente.gravar({ de: deps.versao, para, em: agora() })
    } catch (erro) {
      const motivo = `Não consegui gravar o registro da atualização (${(erro as Error).message}); nada foi instalado`
      aplicar({ tipo: 'instalador-nao-disparou', motivo })
      return { ok: false, motivo }
    }
    log(`atualização: saindo para instalar a ${para}`)
    let disparou = false
    try {
      disparou = await deps.sairParaInstalar()
    } catch (erro) {
      log(`atualização: a saída para instalar falhou (${(erro as Error).message})`)
    }
    if (disparou) return { ok: true, motivo: null }
    try {
      deps.pendente.limpar()
    } catch {
      // O registro fica; a abertura seguinte confere e apaga.
    }
    aplicar({ tipo: 'instalador-nao-disparou', motivo: RECUSA.naoIniciou })
    return { ok: false, motivo: RECUSA.naoIniciou }
  }

  return {
    /** O retrato para a tela (`Estado.atualizacao`). */
    estado: (): EstadoDaAtualizacao => m.estado,
    /** Liga a agenda. Sem atualizador (desligada, sem token, feed recusado), nada: nenhuma chamada de rede. */
    iniciar(): void {
      if (!atualizador || primeira || batida) return
      pararDeOuvir = atualizador.aoProgresso((p) => aplicar({ tipo: 'progresso', percentual: p }))
      agendar(agora() + RITMO.primeira)
      primeira = setTimeout(() => {
        primeira = null
        if (m.estado.situacao === 'erro' && m.estado.etapa === 'instalacao') return agendar(null)
        void consultar(true)
      }, RITMO.primeira)
      batida = setInterval(bater, RITMO.batida)
    },
    /** "Procurar atualização agora" (S1) e o "Tentar de novo" das etapas de consulta e de instalação. */
    async procurar(): Promise<Resultado> {
      if (!atualizador) return { ok: false, motivo: m.estado.motivo ?? RECUSA.desligada }
      if (ocupada()) return { ok: false, motivo: RECUSA.ocupada }
      await consultar(false)
      return { ok: true, motivo: null }
    },
    /** "Baixar" (no clique, D-007). Devolve logo; o andamento vem pelo retrato. */
    async baixar(): Promise<Resultado> {
      if (!atualizador) return { ok: false, motivo: m.estado.motivo ?? RECUSA.desligada }
      const e = m.estado
      if (e.situacao !== 'disponivel' && !(e.situacao === 'erro' && e.etapa === 'download')) return { ok: false, motivo: ocupada() ? RECUSA.ocupada : RECUSA.semVersao }
      aplicar({ tipo: 'baixar' })
      if (situacao() !== 'baixando') return { ok: false, motivo: RECUSA.semVersao }
      const versao = m.estado.nova
      log(`atualização: baixando a ${versao}`)
      download = atualizador
        .baixar()
        .then((baixada) => {
          log(`atualização: ${baixada} baixada e conferida`)
          aplicar({ tipo: 'baixada', versao: baixada })
        })
        .catch((erro) => {
          const motivo = motivoDe(erro, 'download', deps.contexto)
          log(`atualização: download falhou: ${motivo}`)
          aplicar({ tipo: 'falha', etapa: 'download', motivo })
        })
        .finally(() => {
          download = null
        })
      return { ok: true, motivo: null }
    },
    /** "Reiniciar para atualizar": a entrada única da instalação (Decisão 110). */
    instalar,
    /**
     * U4: o serviço de terminais que a versão achada (disponível, baixando ou pronta) traz, para o aviso antes de
     * instalar. Nulo sem versão achada, ou quando a release não diz.
     */
    servicoDaNova: (): ServicoDaVersao | null => (m.estado.nova && atualizador?.servicoDaVersao ? atualizador.servicoDaVersao() : null),
    /** Para os testes e para a saída: espera o download em andamento, se houver. */
    esperarDownload: (): Promise<void> => download ?? Promise.resolve(),
    fechar(): void {
      if (primeira) clearTimeout(primeira)
      if (repeticao) clearTimeout(repeticao)
      if (batida) clearInterval(batida)
      primeira = repeticao = batida = null
      pararDeOuvir?.()
      pararDeOuvir = null
    }
  }
}

export type ServicoDaAtualizacao = ReturnType<typeof criarAtualizacao>
