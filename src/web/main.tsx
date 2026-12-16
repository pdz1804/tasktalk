import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { App } from './app.tsx'
import { registry } from './registry.ts'
import { buildRoutes } from './router.tsx'
import './styles/index.css'

const router = createBrowserRouter(buildRoutes(registry))
const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App router={router} />
    </StrictMode>,
  )
}
