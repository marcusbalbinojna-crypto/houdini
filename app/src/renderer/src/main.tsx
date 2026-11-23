import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ProvedorDeEstado } from './estado'
import './estilo.css'

createRoot(document.getElementById('raiz') as HTMLElement).render(
  <StrictMode>
    <ProvedorDeEstado>
      <App />
    </ProvedorDeEstado>
  </StrictMode>
)
