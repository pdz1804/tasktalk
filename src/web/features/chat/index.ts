import { lazy } from 'react'
import { loadPart, prefetchWhenIdle } from '../../lib/api.ts'
import type { Feature } from '../../registry.ts'

const load = () => import('./chat-panel.tsx')
prefetchWhenIdle(load)

export const chatPanel: Feature['chatPanel'] = lazy(() =>
  loadPart(load()).then((m) => ({ default: m.ChatPanel })),
)
