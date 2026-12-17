import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { FalhaDaTela } from './componentes/FalhaDaTela'
import { ProvedorDeEstado } from './estado'
import './estilo.css'
import './desempenho'

createRoot(document.getElementById('raiz') as HTMLElement).render(
  <StrictMode>
    <FalhaDaTela>
      <ProvedorDeEstado>
        <App />
      </ProvedorDeEstado>
    </FalhaDaTela>
  </StrictMode>
)
