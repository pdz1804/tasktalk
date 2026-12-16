import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from '../../components/ui/toast.tsx'
import { api, unwrap } from '../../lib/api.ts'
import { queryKeys } from '../../lib/query.ts'
import { isNotFound, reportNotFound } from './mutations.ts'
import { onShowTask } from './reveal.ts'
import { viewPaths } from './views.ts'

const onPage = (taskId: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-task]')].some(
    (row) => row.dataset.task === taskId,
  )

/** Opens the task's project, or the Inbox, when the page being looked at does not show it. */
export function RevealTask() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  useEffect(
    () =>
      onShowTask(async (taskId) => {
        if (onPage(taskId)) return
        try {
          const task = await unwrap(await api.api.tasks[':id'].$get({ param: { id: taskId } }))
          const projects = await client.fetchQuery({
            queryKey: queryKeys.projects.all,
            queryFn: async () => unwrap(await api.api.projects.$get()),
          })
          const inbox = projects.some((project) => project.id === task.projectId && project.isInbox)
          const path = inbox ? viewPaths.inbox : viewPaths.project(task.projectId)
          await navigate(path, {
            replace: path === pathname,
            state: { reveal: { taskId, status: task.status === 'done' ? 'all' : 'open' } },
          })
        } catch (error) {
          if (isNotFound(error)) reportNotFound(client)
          else toast({ title: 'Could not show the task', variant: 'error' })
        }
      }),
    [client, navigate, pathname],
  )
  return null
}
