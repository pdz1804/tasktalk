import { lazy } from 'react'
import { loadPart } from '../../lib/api.ts'

export const overlays = lazy(() =>
  loadPart(import('./reveal-task.tsx')).then((m) => ({ default: m.RevealTask })),
)
export { routes } from './routes.tsx'
export const sidebar = lazy(() =>
  loadPart(import('./sidebar.tsx')).then((m) => ({ default: m.TaskSidebar })),
)
