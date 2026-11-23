// Casca provisória para verificar o motor. As telas de verdade substituem este arquivo.
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Estado } from '@shared/protocolo'

function Provisorio() {
  const [estado, setEstado] = useState<Estado | null>(null)
  useEffect(() => {
    void window.orq.estado().then(setEstado)
    return window.orq.aoMudar(setEstado)
  }, [])
  if (!estado) return <p>Carregando…</p>
  return (
    <main style={{ fontFamily: 'system-ui', padding: 16 }}>
      <p>Orca: {estado.orca.aberto ? `aberto ${estado.orca.versao ?? ''}` : estado.orca.motivo}</p>
      <p>
        {estado.projetos.length} projetos · {estado.sessoes.length} sessões · {estado.tasks.length} tasks · skill {estado.skill.estado}
      </p>
      <ul>
        {estado.sessoes.map((s) => (
          <li key={s.id}>
            [{s.marca ?? '-'}] {s.projeto} · {s.titulo} · {s.estado} · {s.vinculo?.papel ?? 'avulsa'} · {s.terminal ? 'terminal' : 'adormecida'}
          </li>
        ))}
      </ul>
    </main>
  )
}

createRoot(document.getElementById('raiz') as HTMLElement).render(
  <StrictMode>
    <Provisorio />
  </StrictMode>
)
