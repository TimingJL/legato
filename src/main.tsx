import './i18n'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installTooltips } from './legato/tooltip'
import { connectLibraryStorage } from './stores/library'

installTooltips()
connectLibraryStorage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
