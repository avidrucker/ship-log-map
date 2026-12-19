// src/main.jsx

/**
 * App Entry Point (Vite/React)
 *
 * Responsibilities
 * - Mounts <App/> into #root.
 * - Global styles import and error boundaries (if applicable).
 *
 * Notes
 * - Keep this file minimal—composition lives in App.jsx.
 */

import 'tachyons/css/tachyons.min.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './ui/App.jsx'
import ErrorBoundary from './ui/components/ErrorBoundary.jsx'
import { SearchUIProvider } from './ui/search/SearchUIContext'
import { registerSW } from './adapters/browser/serviceWorker.js';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <SearchUIProvider>
        <App />
      </SearchUIProvider>
    </ErrorBoundary>
  </StrictMode>
)

registerSW();