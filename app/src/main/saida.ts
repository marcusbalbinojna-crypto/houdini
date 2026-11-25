// Único caminho de saída do app (Decisão 96, M9), com dois modos:
// - manter: os terminais do serviço seguem vivos (reiniciar, atualizar, Windows desligando, o app morto por fora);
// - encerrar: os terminais do serviço são encerrados antes de sair ("Sair" da bandeja).
// Nos dois, as sessões vivas ficam marcadas no catálogo antes de o app sair. Os terminais de dentro do app (modo
// "app") morrem com ele em qualquer modo e voltam por --resume, como antes.
//
// CONTRATO PARA A U3 (P13): o clique de atualizar chama `prepararSaida('manter')` e só depois dispara o instalador.
// A U3 nunca chama `encerrarTodos`, e a conferência dela não pode supor que os terminais voltam por --resume.

export type ModoDeSaida = 'manter' | 'encerrar'

export type DepsDaSaida = {
  /** As sessões do app (nulo antes de abrirem ou se não abriram). */
  terminais(): { prepararSaida(): void; encerrarOsDoApp(): void } | null
  /** O cliente do serviço de terminais (nulo sem serviço). */
  servico(): { encerrarTodos(): Promise<number> } | null
  /** `app.quit()`. */
  sairDoApp(): void
  /** `app.relaunch()`: o app reabre depois de sair, com os mesmos argumentos. */
  relancar(): void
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
     * Prepara, encerra os terminais se o modo pede (esperando o serviço confirmar, até 3 s; sem resposta, sai assim
     * mesmo: as sessões ficam marcadas e, se seguirem vivas, são reanexadas na próxima abertura) e sai. `reabrir`
     * relança o app depois de sair.
     */
    async sair(modo: ModoDeSaida, depois?: 'reabrir'): Promise<void> {
      if (saindo) return
      saindo = true
      prepararSaida(modo)
      if (modo === 'encerrar') {
        try {
          const n = await deps.servico()?.encerrarTodos()
          if (n !== undefined) deps.log?.(`saída: ${n} terminal(is) do serviço encerrado(s)`)
        } catch (erro) {
          deps.log?.(`saída: o serviço de terminais não confirmou o encerramento (${(erro as Error).message})`)
        }
      }
      deps.terminais()?.encerrarOsDoApp()
      if (depois === 'reabrir') deps.relancar()
      deps.sairDoApp()
    },
    /** O modo com que a saída foi preparada; nulo enquanto ninguém pediu para sair. */
    preparada: (): ModoDeSaida | null => preparada
  }
}

export type Saida = ReturnType<typeof criarSaida>
