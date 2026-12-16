import { lazy } from 'react'
import { Navigate, useParams } from 'react-router'
import { loadPart } from '../../lib/api.ts'
import type { FeatureRoute } from '../../registry.ts'
import { viewPaths } from './views.ts'

const TaskPage = lazy(() =>
  loadPart(import('./task-page.tsx')).then((m) => ({ default: m.TaskPage })),
)

// Each view is keyed, so filters and an open editor never carry over to another one.
function ProjectPage() {
  const { projectId = '' } = useParams()
  return <TaskPage key={`project-${projectId}`} spec={{ view: 'project', projectId }} />
}

function LabelPage() {
  const { labelId = '' } = useParams()
  return <TaskPage key={`label-${labelId}`} spec={{ view: 'label', labelId }} />
}

export const routes: FeatureRoute[] = [
  { path: '/', element: <Navigate to={viewPaths.inbox} replace /> },
  { path: viewPaths.inbox, element: <TaskPage key="inbox" spec={{ view: 'inbox' }} /> },
  { path: viewPaths.today, element: <TaskPage key="today" spec={{ view: 'today' }} /> },
  { path: viewPaths.upcoming, element: <TaskPage key="upcoming" spec={{ view: 'upcoming' }} /> },
  { path: '/projects/:projectId', element: <ProjectPage /> },
  { path: '/labels/:labelId', element: <LabelPage /> },
]
