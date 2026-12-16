import { lazy } from 'react'
import { loadPart } from '../../lib/api.ts'
import type { Feature } from '../../registry.ts'

export const overlays: Feature['overlays'] = lazy(() =>
  loadPart(import('./editing-dialogs.tsx')).then((m) => ({ default: m.EditingDialogs })),
)
