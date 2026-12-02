// O "Preparar este PC" no motor (M6 → M8 → M9 → M11, Padrão 7): as conferências sem administrador, a elevação, a
// conferência do arquivo e do /status, e o resultado nas preferências. `pcPreparado` só é gravado depois da
// conferência do /status (automática ou confirmada pela pessoa) e do `claude doctor`. Tudo só com o modo escritório
// ligado (Decisão 131): desligado, cada ação recusa sem ler nem gravar nada. A U4 compara o modelo com as preferências
// e com o disco ao abrir e a cada 60 s (`conferirAgora`, Decisão 145).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CAMINHO_DA_TRAVA,
  type ConferenciaAntes,
  type Escritorio,
  type EstadoDaTrava,
  type EtapaDoPreparo,
  type ResultadoDoPreparo,
  type SituacaoDaTrava,
  type ViuNoStatus
} from '@shared/escritorio'
import { menuAberto } from '@shared/menu'
import type { ComandoCurto } from '../comandoCurto'
import type { Ferramentas } from '../ferramentas/servico'
import { impedimentoNaTela } from '../terminais/sessoesDoApp'
import { ARGUMENTOS_DO_HKLM, type FonteDoStatus, conferirClaude, conferirConfiguracaoDoUsuario, descartesDoDoctor, interpretarHklm, juntarLinhaDoStatus, lerFontesDoStatus } from './conferencias'
import { type ArquivoDaTrava, compararTrava, lerArquivoDaTrava } from './comparacao'
import { type RodarPowershell, elevarEGravar } from './elevacao'
import { MODELO_DE_TRAVA, TEXTO_DO_LIMITE } from './trava'

export type DepsDaTrava = {
  escritorio(): Escritorio
  /** `guarda.salvarEscritorio`: falso quando não gravou. */
  salvar(m: Partial<Escritorio>): boolean
  ferramentas: Pick<Ferramentas, 'retrato' | 'detectar' | 'abrirConferencia' | 'telaDoTerminal' | 'escrever' | 'encerrar'>
  /** Texto do arquivo; nulo quando não existe; lança quando não deu para ler. */
  ler(caminho: string): string | null
  /** `~/.claude/settings.json` da pessoa; nulo quando não existe. */
  lerConfiguracaoDaPessoa(): string | null
  comando: ComandoCurto
  /** O `reg.exe` do System32, pelo caminho inteiro. */
  reg: string
  rodarPowershell: RodarPowershell
  aoMudar(): void
  log(mensagem: string): void
  agora?: () => number
  pausa?: (ms: number) => Promise<void>
  /** `process.env.ORQ_ESCRITORIO_TESTE=json-invalido` e `ORQ_ESCRITORIO_STATUS_MANUAL=1`, lidos no index.ts. */
  teste?: { jsonInvalido: boolean; statusManual: boolean }
}

/** Até quando a conferência espera o campo de entrada do `claude` aparecer (Decisão 138). */
export const ESPERA_DO_CAMPO_MS = 20_000
/** Até quando ela lê a tela depois de pedir o `/status`. */
export const ESPERA_DO_STATUS_MS = 15_000
export const INTERVALO_DA_TELA_MS = 500
export const ESPERA_DO_DOCTOR_MS = 30_000
/** O que `ORQ_ESCRITORIO_TESTE=json-invalido` manda elevar no lugar do modelo: o script sai com 2 (AT-U2-12). */
export const JSON_INVALIDO_DE_TESTE = '{ "permissions": '

/** Os textos de motivo da faixa (M11). */
export const MOTIVOS = {
  desligado: 'O modo escritório está desligado.',
  semPessoa: 'Antes de preparar, responda o primeiro uso (o seu nome e a sua pasta): a conferência do /status abre na sua pasta.',
  cancelada: 'Você cancelou a janela do Windows: nada foi gravado.',
  semCodigo: 'Não sei se a janela do Windows gravou o arquivo: ele não está igual ao modelo, e nada foi marcado.',
  outraFonte: (fonte: string) => `O Claude Code está usando outra fonte (${fonte}): o arquivo do Houdini é ignorado. Nada foi marcado.`,
  semConfirmacao: 'Sem a confirmação do /status, o PC não foi marcado como preparado.',
  semEspera: 'Não há conferência do /status esperando a sua resposta.',
  naoGravouPreferencia: 'O PC está com a trava, mas não consegui gravar isso nas preferências do Houdini.'
} as const

/** O `ler` de verdade: o texto do arquivo, nulo quando ele não existe; lança em qualquer outra falha de leitura. */
export function lerSeExistir(caminho: string): string | null {
  try {
    return readFileSync(caminho, 'utf8')
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw erro
  }
}

const AUSENTE = { fonte: 'ausente' as FonteDoStatus, linha: null }

type Arquivo = { igual: boolean; problema: string | null }

export function criarTrava(deps: DepsDaTrava) {
  const agora = deps.agora ?? Date.now
  const pausa = deps.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const teste = deps.teste ?? { jsonInvalido: false, statusManual: false }
  let preparo: EtapaDoPreparo = 'parado'
  let motivo: string | null = null
  let avisoDaConfiguracao: string | null = null
  /** O terminal do painel Ferramentas com o `claude` da conferência, enquanto ela dura. */
  let terminal: string | null = null
  /** Um preparo (ou uma confirmação) por vez. */
  let emCurso: Promise<ResultadoDoPreparo> | null = null
  /** A última leitura do arquivo da trava (U4). Nulo: ainda não lido; até lá, só as preferências contam. */
  let arquivo: ArquivoDaTrava | null = null

  const ligado = (): boolean => deps.escritorio().ligado === true
  const desligado = (): ResultadoDoPreparo => ({ ok: false, motivo: MOTIVOS.desligado, etapa: 'parado', conferencias: [] })

  function etapa(nova: EtapaDoPreparo): void {
    preparo = nova
    deps.aoMudar()
  }

  function falhar(texto: string, conferencias: ConferenciaAntes[] = []): ResultadoDoPreparo {
    encerrarConferencia()
    motivo = texto
    preparo = 'parado'
    deps.log(`trava: não marcou o PC (${texto})`)
    deps.aoMudar()
    return { ok: false, motivo: texto, etapa: 'parado', conferencias }
  }

  /** M11: só aqui `pcPreparado` é gravado, e só depois da conferência do /status e do doctor. */
  function marcar(): ResultadoDoPreparo {
    const gravou = deps.salvar({ pcPreparado: { versao: MODELO_DE_TRAVA.versao, hash: MODELO_DE_TRAVA.hash, em: new Date(agora()).toISOString() } })
    if (!gravou) return falhar(MOTIVOS.naoGravouPreferencia)
    motivo = null
    preparo = 'parado'
    deps.log(`trava: PC preparado com o modelo ${MODELO_DE_TRAVA.versao}`)
    deps.aoMudar()
    return { ok: true, motivo: null, etapa: 'parado', conferencias: [] }
  }

  function encerrarConferencia(): void {
    if (!terminal) return
    const id = terminal
    terminal = null
    try {
      deps.ferramentas.encerrar(id)
    } catch {
      // Já tinha saído (a pessoa encerrou, ou o app trocou o terminal do painel).
    }
  }

  function pastaDaPessoa(): string | null {
    const e = deps.escritorio()
    return e.pessoa && e.pastaBase ? join(e.pastaBase, e.pessoa) : null
  }

  /**
   * O arquivo no disco é o do modelo? Pelo hash canônico (BOM, fim de linha e indentação não contam). Cada leitura
   * fica guardada para a situação do retrato (U4): depois de um preparo, a faixa já vê o arquivo novo.
   */
  function arquivoNoDisco(): Arquivo {
    let erroDeLeitura: string | null = null
    const lido = lerArquivoDaTrava((caminho) => {
      try {
        return deps.ler(caminho)
      } catch (erro) {
        erroDeLeitura = (erro as Error).message
        throw erro
      }
    })
    arquivo = lido
    if (!lido.existe) return { igual: false, problema: 'o arquivo não existe' }
    if (lido.hash === null) return { igual: false, problema: erroDeLeitura !== null ? `não consegui ler o arquivo (${erroDeLeitura})` : 'o arquivo não é um JSON válido' }
    return lido.hash === MODELO_DE_TRAVA.hash ? { igual: true, problema: null } : { igual: false, problema: 'o conteúdo é outro' }
  }

  /** Decisão 145. Antes da primeira leitura do disco, só as preferências contra o modelo (o arquivo conta como igual). */
  function situacao(): SituacaoDaTrava {
    return compararTrava({
      pcPreparado: deps.escritorio().pcPreparado,
      modelo: MODELO_DE_TRAVA,
      arquivo: arquivo ?? { existe: true, hash: MODELO_DE_TRAVA.hash }
    })
  }

  /** M6: as três conferências, sem administrador. Guarda o aviso da configuração da pessoa para a faixa (S3). */
  async function conferencias(): Promise<ConferenciaAntes[]> {
    let claude: ConferenciaAntes
    try {
      const retrato = await deps.ferramentas.detectar(false)
      claude = conferirClaude(retrato.ferramentas?.find((f) => f.id === 'claude'))
    } catch (erro) {
      deps.log(`trava: detecção do Claude Code falhou (${(erro as Error).message})`)
      claude = conferirClaude(undefined)
    }
    const hklm = interpretarHklm(await deps.comando(deps.reg, ARGUMENTOS_DO_HKLM, { tempoMs: 15_000 }))
    return [claude, hklm, conferirAPessoa()]
  }

  /** M6 (3) e S3: `additionalDirectories` na configuração da pessoa; o motivo fica para a faixa. */
  function conferirAPessoa(): ConferenciaAntes {
    let configuracao: string | null = null
    try {
      configuracao = deps.lerConfiguracaoDaPessoa()
    } catch (erro) {
      deps.log(`trava: não consegui ler ~/.claude/settings.json (${(erro as Error).message})`)
    }
    const daPessoa = conferirConfiguracaoDoUsuario(configuracao)
    avisoDaConfiguracao = daPessoa.ok ? null : daPessoa.motivo
    return daPessoa
  }

  /**
   * Decisão 138: espera o campo de entrada, pede o /status e lê a linha Setting sources. Pergunta na tela (a de
   * confiança na pasta, por exemplo), tempo esgotado ou linha não achada: `ausente`, e a pessoa confirma à mão.
   */
  async function lerStatusAutomatico(id: string): Promise<{ fonte: FonteDoStatus; linha: string | null }> {
    const inicio = agora()
    let pronto = false
    let comPergunta = 0
    while (agora() - inicio < ESPERA_DO_CAMPO_MS) {
      const linhas = await deps.ferramentas.telaDoTerminal(id)
      if (!linhas) return AUSENTE
      // Uma pergunta que fica na tela (duas leituras seguidas) é da pessoa: ela responde no terminal.
      comPergunta = menuAberto(linhas) ? comPergunta + 1 : 0
      if (comPergunta >= 2) return AUSENTE
      if (impedimentoNaTela(linhas, true) === null) {
        pronto = true
        break
      }
      await pausa(INTERVALO_DA_TELA_MS)
    }
    if (!pronto) return AUSENTE
    deps.ferramentas.escrever(id, '/status')
    await pausa(300)
    deps.ferramentas.escrever(id, '\r')
    const pedido = agora()
    while (agora() - pedido < ESPERA_DO_STATUS_MS) {
      await pausa(INTERVALO_DA_TELA_MS)
      const linhas = await deps.ferramentas.telaDoTerminal(id)
      if (!linhas) return AUSENTE
      const lido = lerFontesDoStatus(juntarLinhaDoStatus(linhas))
      if (lido.fonte !== 'ausente') return lido
    }
    return AUSENTE
  }

  /** M9: entradas descartadas no `claude doctor` impedem; tempo estourado ou saída ilegível ficam só no log. */
  async function motivoDoDoctor(): Promise<string | null> {
    const claude = deps.ferramentas.retrato().ferramentas?.find((f) => f.id === 'claude')?.caminho ?? null
    if (!claude) {
      deps.log('trava: sem o caminho do claude, o doctor não rodou')
      return null
    }
    const r = await deps.comando(claude, ['doctor'], { tempoMs: ESPERA_DO_DOCTOR_MS })
    if (r.estourou) {
      deps.log('trava: o claude doctor não terminou a tempo; sigo sem ele')
      return null
    }
    const descartes = descartesDoDoctor(`${r.saida}\n${r.erro}`)
    if (!descartes.length) return null
    return `O Claude Code descartou entradas do arquivo da trava (claude doctor: ${descartes[0]}). Nada foi marcado.`
  }

  /** Depois do /status com drop-ins: doctor, o arquivo ainda igual, e só então marca. */
  async function concluir(conferenciasFeitas: ConferenciaAntes[]): Promise<ResultadoDoPreparo> {
    const doDoctor = await motivoDoDoctor()
    if (doDoctor) return falhar(doDoctor, conferenciasFeitas)
    const arquivo = arquivoNoDisco()
    if (!arquivo.igual) return falhar(`O arquivo da trava mudou durante a conferência (${arquivo.problema}): nada foi marcado.`, conferenciasFeitas)
    return marcar()
  }

  /** M9: abre o `claude` na pasta da pessoa e lê o /status; sem leitura, espera a confirmação da pessoa. */
  async function conferirStatus(pasta: string, conferenciasFeitas: ConferenciaAntes[]): Promise<ResultadoDoPreparo> {
    etapa('conferindo-status')
    try {
      terminal = deps.ferramentas.abrirConferencia(pasta).terminal?.id ?? null
    } catch (erro) {
      return falhar(
        `O arquivo da trava está gravado, mas não consegui abrir o Claude Code na sua pasta para conferir (${(erro as Error).message}). Clique em "Preparar este PC" de novo: a janela do Windows não aparece outra vez.`,
        conferenciasFeitas
      )
    }
    if (!terminal) return falhar('Não consegui abrir o terminal da conferência do /status: nada foi marcado.', conferenciasFeitas)
    deps.aoMudar()
    const lido = teste.statusManual ? AUSENTE : await lerStatusAutomatico(terminal)
    deps.log(`trava: /status ${lido.fonte}${lido.linha ? ` (${lido.linha.trim()})` : ''}`)
    if (lido.fonte === 'drop-ins') {
      encerrarConferencia()
      return concluir(conferenciasFeitas)
    }
    if (lido.fonte === 'remote' || lido.fonte === 'hklm') return falhar(MOTIVOS.outraFonte(lido.fonte === 'remote' ? 'remote' : 'HKLM'), conferenciasFeitas)
    // Sem a linha, ou com uma fonte que a leitura não reconhece: a pessoa olha o terminal e diz o que viu.
    etapa('confirmar-status')
    return { ok: false, motivo: null, etapa: 'confirmar-status', conferencias: conferenciasFeitas }
  }

  async function prepararAgora(mesmoComAviso: boolean): Promise<ResultadoDoPreparo> {
    encerrarConferencia()
    const pasta = pastaDaPessoa()
    if (!pasta) return falhar(MOTIVOS.semPessoa)
    etapa('conferindo')
    const feitas = await conferencias()
    const impedimento = feitas.find((c) => c.impede)
    // Impedimento: para antes do UAC (M6).
    if (impedimento) return falhar(impedimento.motivo ?? 'Uma conferência impediu o preparo.', feitas)
    if (feitas.some((c) => !c.ok) && !mesmoComAviso) {
      etapa('parado')
      return { ok: false, motivo: null, etapa: 'parado', conferencias: feitas }
    }
    // Decisão 141: o arquivo já é o do modelo (outra conta do Windows, ou as preferências perdidas): sem UAC.
    const antes = arquivoNoDisco()
    if (antes.igual && !teste.jsonInvalido) {
      deps.log('trava: o arquivo já está igual ao modelo; pulo a janela do Windows')
    } else {
      etapa('esperando-uac')
      const fim = await elevarEGravar(teste.jsonInvalido ? JSON_INVALIDO_DE_TESTE : MODELO_DE_TRAVA.texto, deps.rodarPowershell)
      deps.log(`trava: elevação ${fim.tipo}${fim.tipo === 'falhou' ? ` (código ${fim.codigo})` : ''}`)
      if (fim.tipo === 'cancelada') return falhar(MOTIVOS.cancelada, feitas)
      if (fim.tipo === 'falhou') return falhar(fim.motivo, feitas)
      const depois = arquivoNoDisco()
      if (!depois.igual) return falhar(fim.tipo === 'sem-codigo' ? MOTIVOS.semCodigo : `O arquivo gravado não é igual ao modelo (${depois.problema}): nada foi marcado.`, feitas)
    }
    return conferirStatus(pasta, feitas)
  }

  /** Um por vez: quem pede durante outro recebe o mesmo resultado. Erro inesperado vira motivo, nunca sucesso. */
  function umPorVez(fn: () => Promise<ResultadoDoPreparo>): Promise<ResultadoDoPreparo> {
    if (emCurso) return emCurso
    emCurso = fn()
      .catch((erro: unknown) => falhar(`O preparo parou com um erro (${(erro as Error)?.message ?? String(erro)}): nada foi marcado.`))
      .finally(() => {
        emCurso = null
      })
    return emCurso
  }

  return {
    /** O retrato da trava (Decisão 140): `pcPreparado` comparado com o modelo e com a última leitura do disco (U4). */
    estado(): EstadoDaTrava {
      const e = deps.escritorio()
      return {
        situacao: situacao(),
        versaoDoModelo: MODELO_DE_TRAVA.versao,
        versaoPreparada: e.pcPreparado?.versao ?? null,
        caminho: CAMINHO_DA_TRAVA,
        texto: MODELO_DE_TRAVA.texto,
        limite: TEXTO_DO_LIMITE,
        motivo,
        avisoDaConfiguracao,
        preparo,
        terminalDaConferencia: terminal
      }
    },

    /** As conferências de M6, para a tela mostrar antes do botão. Não muda a etapa nem eleva. */
    async conferirAntes(): Promise<ResultadoDoPreparo> {
      if (!ligado()) return desligado()
      const feitas = await conferencias()
      deps.aoMudar()
      const impedimento = feitas.find((c) => c.impede)
      return { ok: !impedimento, motivo: impedimento?.motivo ?? null, etapa: preparo, conferencias: feitas }
    },

    /**
     * M6 → M8 → M9 → M11. Impedimento: para antes do UAC. Aviso sem `mesmoComAviso`: devolve as conferências.
     * Arquivo já igual ao modelo: pula o UAC (Decisão 141). Cancelada ou código ≠ 0: motivo, nada marcado.
     */
    preparar(mesmoComAviso: boolean): Promise<ResultadoDoPreparo> {
      if (!ligado()) return Promise.resolve(desligado())
      return umPorVez(() => prepararAgora(mesmoComAviso === true))
    },

    /** Etapa confirmar-status: só 'drop-ins' segue (doctor e marca); os outros dois dão o motivo e encerram o terminal. */
    confirmarStatus(viu: ViuNoStatus): Promise<ResultadoDoPreparo> {
      if (!ligado()) return Promise.resolve(desligado())
      if (emCurso || preparo !== 'confirmar-status') return Promise.resolve({ ok: false, motivo: MOTIVOS.semEspera, etapa: preparo, conferencias: [] })
      if (viu === 'drop-ins') {
        return umPorVez(async () => {
          deps.log('trava: a pessoa confirmou o /status com drop-ins')
          etapa('conferindo-status')
          encerrarConferencia()
          return concluir([])
        })
      }
      return Promise.resolve(falhar(viu === 'outra-fonte' ? MOTIVOS.outraFonte('remote ou HKLM') : MOTIVOS.semConfirmacao))
    },

    /**
     * U4 (M16, M17, S3, Decisão 145): lê o arquivo da trava e a configuração da pessoa e refaz a situação; ao abrir e a
     * cada 60 s. Só lê, e só avisa a tela quando algo mudou. Desligado ou sem `pcPreparado`: não lê nada.
     */
    conferirAgora(): void {
      if (!ligado() || !deps.escritorio().pcPreparado) return
      const antes = `${situacao()}|${avisoDaConfiguracao}`
      arquivoNoDisco()
      conferirAPessoa()
      const depois = situacao()
      if (`${depois}|${avisoDaConfiguracao}` === antes) return
      deps.log(`trava: conferência ao abrir ou do minuto: ${depois}${avisoDaConfiguracao ? ' (com aviso da configuração da pessoa)' : ''}`)
      deps.aoMudar()
    }
  }
}

export type Trava = ReturnType<typeof criarTrava>
