import { lazy } from 'react'
import { loadPart } from '../../lib/api.ts'
import type { FeatureRoute } from '../../registry.ts'

const SettingsPage = lazy(() =>
  loadPart(import('./settings-page.tsx')).then((m) => ({ default: m.SettingsPage })),
)

export const routes: FeatureRoute[] = [{ path: '/settings', element: <SettingsPage /> }]
