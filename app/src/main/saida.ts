// Único caminho de saída do app (Decisão 96, M9), com dois modos:
// - manter: os terminais do serviço seguem vivos (reiniciar, atualizar, Windows desligando, o app morto por fora);
// - encerrar: os terminais do serviço são encerrados antes de sair ("Sair" da bandeja).
// Nos dois, as sessões vivas ficam marcadas no catálogo antes de o app sair. Os terminais de dentro do app (modo
// "app") morrem com ele em qualquer modo e voltam por --resume, como antes.
//
// CONTRATO PARA A U3 (P13): o clique de atualizar chama `prepararSaida('manter')` e só depois dispara o instalador.
// A U3 nunca chama `encerrarTodos`, e a conferência dela não pode supor que os terminais voltam por --resume.
//
// U3 (Decisão 110): o clique de "Reiniciar para atualizar" sai por aqui, no modo `manter`, com o desfecho
// `instalar`: espera os comandos com efeito, prepara a saída e dispara o instalador, que fecha o app. Os terminais de
// dentro do app morrem no `before-quit`, depois do disparo. Se o instalador não dispara, a saída é desfeita.

export type ModoDeSaida = 'manter' | 'encerrar'

/** O que acontece depois de preparar a saída: relançar o app ("Reiniciar o Houdini") ou disparar o instalador. */
export type DepoisDeSair = 'reabrir' | 'instalar'

/** Sair mantendo os terminais espera até isto os comandos com efeito em curso (abrir, enviar, encerrar, mover). */
export const ESPERA_DOS_COMANDOS_MS = 10_000

export type DepsDaSaida = {
  /**
   * As sessões do app (nulo antes de abrirem ou se não abriram). `esperarComandosComEfeito` (onda 2): os comandos do
   * orquestrador que mexem em alguma coisa terminam antes de o app sair, até o limite, e não voltam "o app reiniciou".
   */
  terminais(): {
    prepararSaida(): void
    encerrarOsDoApp(): void
    esperarComandosComEfeito?(ms: number): Promise<boolean>
    /** O instalador não disparou e o app segue aberto: os avisos de worker parado voltam a sair (U3). */
    desfazerSaida?(): void
  } | null
  /** O cliente do serviço de terminais (nulo sem serviço). */
  servico(): { encerrarTodos(): Promise<number> } | null
  /** `app.quit()`. */
  sairDoApp(): void
  /** `app.relaunch()`: o app reabre depois de sair, com os mesmos argumentos. */
  relancar(): void
  /**
   * U3: `quitAndInstall(true, true)`: dispara o instalador em silêncio, que fecha o app e o reabre na versão nova.
   * Falso: o instalador não disparou e o app não sai.
   */
  instalar?(): boolean
  /**
   * Há um serviço de terminais com o qual o app não fala (inalcançável, ou de outra versão sem conexão): o motivo. Nulo
   * quando o app fala com o serviço, ou não há serviço. Os agentes de lá não serão encerrados pelo "Sair".
   */
  semContato?(): string | null
  /** Pergunta ao Marcus (caixa nativa): verdadeiro para seguir. */
  confirmar?(mensagem: string, detalhe: string): Promise<boolean>
  /** Avisa o Marcus (caixa nativa) e espera ele fechar. */
  avisar?(mensagem: string, detalhe: string): Promise<void>
  /**
   * U4 (revisão final, A4): a troca de serviço em curso termina antes de o "Sair" decidir o que encerrar; depois dela, o
   * serviço de agora (o desta versão, ou o anterior que ficou) é o que o "Sair" encerra, com a pergunta de sempre.
   */
  esperarTroca?(): Promise<void>
  log?(mensagem: string): void
}

export function criarSaida(deps: DepsDaSaida) {
  let preparada: ModoDeSaida | null = null
  let saindo = false

  /**
   * Síncrono: marca `viviaAoSair`/`estadoAoSair` de quem está vivo, liga `saindo` (cala os avisos de worker parado) e
   * grava o catálogo. Não mata ninguém. A primeira chamada vale: o `before-quit` que vem depois de um `sair` não muda nada.
   */
  function prepararSaida(modo: ModoDeSaida): void {
    if (preparada) return
    preparada = modo
    deps.terminais()?.prepararSaida()
  }

  return {
    prepararSaida,
    /**
     * Prepara, encerra os terminais se o modo pede (esperando o serviço confirmar, até 3 s; sem resposta, avisa e sai:
     * as sessões ficam marcadas e, se seguirem vivas, são reanexadas na próxima abertura) e sai. `reabrir` relança o
     * app depois de sair; `instalar` dispara o instalador no lugar de encerrar e sair (sempre com `manter`). Encerrar com
     * o serviço sem contato pergunta antes: os agentes de lá não serão encerrados. Devolve falso quando o Marcus
     * desistiu, ou quando o instalador não disparou (o app não sai).
     */
    async sair(modo: ModoDeSaida, depois?: DepoisDeSair): Promise<boolean> {
      // Outra saída já em curso: ela segue. O instalador não é disparado por esta chamada (revisão da U3, achado 3).
      if (saindo) return depois !== 'instalar'
      if (modo === 'encerrar' && deps.esperarTroca) {
        saindo = true
        try {
          await deps.esperarTroca()
        } finally {
          saindo = false
        }
      }
      const servico = modo === 'encerrar' ? deps.servico() : null
      const semContato = modo === 'encerrar' && !servico ? (deps.semContato?.() ?? null) : null
      if (semContato) {
        const seguir = deps.confirmar
          ? await deps.confirmar(
              'Os agentes que rodam no serviço de terminais não serão encerrados.',
              `${semContato}\n\nSaindo agora, eles seguem vivos lá, e o app os reanexa quando voltar a falar com o serviço. Para encerrá-los, resolva o serviço antes (caixa do serviço de terminais).`
            )
          : true
        if (!seguir) return false
      }
      saindo = true
      // Sair mantendo (reiniciar): o que o orquestrador pediu e já está sendo feito termina antes (Decisão 99). Sem
      // terminar no limite, o serviço responde a ele "o app reiniciou enquanto atendia este comando".
      const esperar = modo === 'manter' ? deps.terminais()?.esperarComandosComEfeito : undefined
      if (esperar && !(await esperar(ESPERA_DOS_COMANDOS_MS))) deps.log?.('saída: comandos de worker com efeito ainda em curso depois de 10 s; saindo assim mesmo')
      prepararSaida(modo)
      if (depois === 'instalar') {
        // O updater chama app.quit() logo depois do disparo; o before-quit acha a saída já preparada.
        if (deps.instalar?.()) return true
        preparada = null
        saindo = false
        deps.terminais()?.desfazerSaida?.()
        deps.log?.('saída: o instalador não iniciou; a saída foi desfeita e o app segue aberto')
        return false
      }
      if (servico) {
        try {
          const n = await servico.encerrarTodos()
          deps.log?.(`saída: ${n} terminal(is) do serviço encerrado(s)`)
        } catch (erro) {
          deps.log?.(`saída: o serviço de terminais não confirmou o encerramento (${(erro as Error).message})`)
          await deps.avisar?.('O serviço de terminais não confirmou o encerramento dos agentes.', `Alguns podem seguir vivos nele; o app os reanexa na próxima abertura. (${(erro as Error).message})`)
        }
      }
      deps.terminais()?.encerrarOsDoApp()
      if (depois === 'reabrir') deps.relancar()
      deps.sairDoApp()
      return true
    },
    /** O modo com que a saída foi preparada; nulo enquanto ninguém pediu para sair. */
    preparada: (): ModoDeSaida | null => preparada,
    /** Há uma saída em curso (pedida e ainda esperando os comandos, ou já preparada). */
    emCurso: (): boolean => saindo || preparada !== null
  }
}

export type Saida = ReturnType<typeof criarSaida>
