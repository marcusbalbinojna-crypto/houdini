/**
 * Junta chamadas seguidas numa só, `ms` depois da última (P5 do mapa dos travamentos: arrastar ou redimensionar a
 * janela dispara dezenas de eventos por segundo, e cada um gravava o `orquestrador.json` de forma síncrona).
 * `agora` chama na hora e descarta a pendente; `cancelar` só descarta.
 */
export function adiar(fn: () => void, ms: number): { chamar(): void; agora(): void; cancelar(): void } {
  let espera: ReturnType<typeof setTimeout> | null = null
  const cancelar = (): void => {
    if (espera) clearTimeout(espera)
    espera = null
  }
  return {
    chamar(): void {
      cancelar()
      espera = setTimeout(() => {
        espera = null
        fn()
      }, ms)
      espera.unref?.()
    },
    agora(): void {
      cancelar()
      fn()
    },
    cancelar
  }
}
