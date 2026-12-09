import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/base.css'
import LandingPage from './features/landing/LandingPage.jsx'

const pages = {
  '/login': lazy(() => import('../Authentication_Screen.jsx')),
  '/workspace': lazy(() => import('./features/workspace/Workspace.jsx')),
}
const Screen = pages[window.location.pathname.replace(/\/$/, '')] || LandingPage

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={<main className="page-loading" role="status"><span className="spinner" aria-hidden="true" />Loading Stockroom…</main>}><Screen /></Suspense>
  </StrictMode>,
)
