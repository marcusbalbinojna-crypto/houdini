// Tipo de window.orq para as telas.
import type { PonteOrq } from '../shared/protocolo'

declare global {
  interface Window {
    orq: PonteOrq
  }
}

export {}
