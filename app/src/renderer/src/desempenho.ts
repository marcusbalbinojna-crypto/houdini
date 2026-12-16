// Contadores de desempenho da tela (mapa dos travamentos, seção 3.2): as tarefas longas do renderer (mais de 50 ms
// sem devolver o controle ao navegador), somadas a cada 10 s e mandadas ao main, que grava na linha dele em
// `desempenho.jsonl`. Os eventos `estado` e `conversa` e o tempo até o quadro são contados no preload, onde chegam uma
// vez só (contar aqui pediria outra cópia do estado pela ponte). Ligado por um import no ponto de entrada da tela.
import type { DesempenhoDaTela } from '@shared/protocolo'

const INTERVALO_MS = 10_000

function iniciarDesempenho(): void {
  if (typeof window === 'undefined' || !window.orq?.relatarDesempenho) return
  const soma: DesempenhoDaTela = { longtasks: 0, msLongtasks: 0, maiorLongtask: 0 }
  try {
    new PerformanceObserver((lista) => {
      for (const tarefa of lista.getEntries()) {
        soma.longtasks += 1
        soma.msLongtasks += tarefa.duration
        soma.maiorLongtask = Math.max(soma.maiorLongtask, tarefa.duration)
      }
    }).observe({ type: 'longtask', buffered: true })
  } catch {
    // Sem `longtask` neste navegador: vão só os eventos contados no preload.
  }
  setInterval(() => {
    window.orq.relatarDesempenho({ ...soma })
    soma.longtasks = 0
    soma.msLongtasks = 0
    soma.maiorLongtask = 0
  }, INTERVALO_MS)
}

iniciarDesempenho()
