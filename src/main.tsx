import './i18n'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installTooltips } from './legato/tooltip'
import { connectLibraryStorage } from './stores/library'
import { connectEditorToLibrary } from './stores/editor'
import { connectSystemTheme } from './stores/ui'
import { connectScore } from './stores/score'
import { connectPartsToLibrary } from './stores/parts'
import { connectDragAndDrop, resumePendingRecognition, seedModulesFromLibrary } from './stores/importer'

installTooltips()
connectLibraryStorage()
connectEditorToLibrary()
connectScore()
connectPartsToLibrary()
seedModulesFromLibrary()
connectDragAndDrop()
resumePendingRecognition()
connectSystemTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
