import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Bundled rather than fetched from a font CDN so the app looks the same offline.
import '@fontsource-variable/fraunces'
import '@fontsource-variable/frank-ruhl-libre'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/heebo'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
