import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Bundled rather than fetched from a font CDN so the app looks the same offline.
import '@fontsource-variable/fraunces'
import '@fontsource-variable/frank-ruhl-libre'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/heebo'
import { MotionConfig } from 'framer-motion'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
      <App />
    </MotionConfig>
  </StrictMode>,
)
