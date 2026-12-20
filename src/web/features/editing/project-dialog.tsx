import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useMatch, useNavigate } from 'react-router'
import { createProjectInputSchema } from '../../../shared/projects.ts'
import type { Project } from '../../../shared/projects.ts'
import { ErrorState } from '../../components/empty-state.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Dialog, DialogContent } from '../../components/ui/dialog.tsx'
import { Input } from '../../components/ui/input.tsx'
import { api, unwrap } from '../../lib/api.ts'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { closeRequest, isNotFound, useGone, useSaved } from './close.ts'
import { ConfirmDialog } from './confirm-dialog.tsx'
import { useProjects } from './data.ts'
import { Field, FormError } from './field.tsx'
import { schemaErrors, serverErrors } from './form-errors.ts'
import type { FormErrors } from './form-errors.ts'
import { sameName } from './labels.ts'
import { LoadingFields } from './loading.tsx'
import { TimeoutNotice, useTimeoutRetry } from './retry.tsx'
import type { CheckOutcome } from './retry.tsx'
import { useSubmit } from './use-submit.ts'
import type { Submit } from './use-submit.ts'

type ProjectRequest = Extract<DialogRequest, { kind: 'project' }>
type ExistingRequest = Extract<ProjectRequest, { mode: 'rename' | 'delete' }>

const titles = { create: 'New project', rename: 'Rename project', delete: 'Delete project' }

async function readProjects(): Promise<Project[]> {
  return unwrap(await api.api.projects.$get())
}

function NameForm({
  request,
  project,
  submit: { pending, run },
}: {
  request: ProjectRequest
  submit: Submit
  /** The project being renamed; none when creating one. */
  project?: Project
}) {
  const saved = useSaved(request)
  const gone = useGone(request)
  const recovery = useTimeoutRetry()
  const [initialName] = useState(project?.name ?? '')
  const [name, setName] = useState(initialName)
  const [errors, setErrors] = useState<FormErrors>({})
  const disabled = pending || recovery.active || recovery.busy

  function save(event: FormEvent) {
    event.preventDefault()
    if (recovery.active || recovery.busy) return
    const parsed = createProjectInputSchema.safeParse({ name })
    if (!parsed.success) return setErrors(schemaErrors(parsed.error, ['name']))
    if (project && parsed.data.name === initialName) return closeRequest(request)
    const send = async () => {
      await unwrap(
        project
          ? await api.api.projects[':id'].$patch({
              param: { id: project.id },
              json: parsed.data,
            })
          : await api.api.projects.$post({ json: parsed.data }),
      )
      saved()
    }
    const fail = (error: unknown) => {
      if (project && isNotFound(error)) return gone('Project')
      setErrors(serverErrors(error, ['name']))
    }
    void run(async () => {
      setErrors({})
      let beforeIds: Set<string> | null = null
      if (!project) {
        try {
          const list = await readProjects()
          beforeIds = new Set(
            list.filter((item) => sameName(item.name, parsed.data.name)).map((item) => item.id),
          )
        } catch {
          // Without the list read before saving, a later check cannot tell a new project from an old one.
        }
      }
      try {
        await send()
      } catch (error) {
        const seen = beforeIds
        const renaming = project
        let check: (() => Promise<CheckOutcome>) | undefined
        if (renaming) {
          check = async () => {
            const list = await readProjects()
            const current = list.find((item) => item.id === renaming.id)
            if (!current) {
              gone('Project')
              return 'handled'
            }
            return current.name === parsed.data.name ? 'applied' : 'not-applied'
          }
        } else if (seen !== null) {
          const seenIds = seen
          check = async () => {
            const list = await readProjects()
            return list.some(
              (item) => sameName(item.name, parsed.data.name) && !seenIds.has(item.id),
            )
              ? 'applied'
              : 'not-applied'
          }
        }
        const plan = {
          ...(check === undefined ? {} : { check }),
          applied: () => saved(),
          resubmit: send,
          failed: fail,
        }
        if (recovery.catchWrite(error, plan)) return
        fail(error)
      }
    })
  }

  return (
    <form noValidate onSubmit={save}>
      <fieldset disabled={pending || recovery.active} className="flex min-w-0 flex-col gap-3">
        <Field label="Name" error={errors.name}>
          {(control) => (
            <Input
              {...control}
              value={name}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
      </fieldset>
      <TimeoutNotice
        recovery={recovery}
        resubmitLabel={project ? 'Save again' : 'Create again'}
        what="saved"
      />
      <FormError message={errors.form} />
      <div className="mt-1 flex flex-wrap justify-end gap-2">
        <Button disabled={pending || recovery.busy} onClick={() => closeRequest(request)}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={disabled}>
          {project ? 'Save' : 'Create'}
        </Button>
      </div>
    </form>
  )
}

/** Renaming and deleting start by finding the project, which may be the Inbox or already gone. */
function ExistingProject({ request }: { request: ExistingRequest }) {
  const projects = useProjects()
  const saved = useSaved(request)
  const gone = useGone(request)
  const submit = useSubmit()
  const navigate = useNavigate()
  const shown = useMatch('/projects/:projectId')?.params.projectId
  const project = projects.data?.find((item) => item.id === request.projectId)
  const missing = !project && projects.isSuccess && !projects.isFetching
  const close = () => closeRequest(request)
  // Where focus goes once the project's row, which asked, has left the page.
  const after = useRef<'page' | 'inbox'>(undefined)

  useEffect(() => {
    if (missing) gone('Project')
  }, [missing, gone])

  if (project && !project.isInbox && request.mode === 'delete') {
    const finishDelete = async () => {
      after.current = 'page'
      // The page of a deleted project has nothing to show. It has to be off the screen before
      // the refresh, or its list is asked for again: without `flushSync` the new page is drawn
      // later than `navigate` resolves.
      if (shown === project.id) {
        await navigate('/inbox', { replace: true, flushSync: true })
        after.current = 'inbox'
      }
      saved()
    }
    const confirmDelete = async () => {
      try {
        await unwrap(await api.api.projects[':id'].$delete({ param: { id: project.id } }))
      } catch (error) {
        if (!isNotFound(error)) throw error
        after.current = 'page'
        return gone('Project')
      }
      await finishDelete()
    }
    return (
      <ConfirmDialog
        title={`Delete "${project.name}"?`}
        description="Its tasks move to the Inbox. No task is deleted."
        confirmLabel="Delete project"
        destructive
        onCancel={close}
        // The button that asked is in the project's row, which is about to go.
        returnTo={() =>
          after.current === undefined
            ? null
            : ((after.current === 'inbox'
                ? document.querySelector<HTMLElement>('#main h1')
                : null) ?? document.getElementById('main'))
        }
        onConfirm={confirmDelete}
        check={async () => {
          const list = await readProjects()
          return list.some((item) => item.id === project.id) ? 'not-applied' : 'applied'
        }}
        onApplied={finishDelete}
      />
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !submit.pending && close()}>
      <DialogContent title={titles[request.mode]}>
        {project?.isInbox ? (
          <>
            <p className="font-display text-lg">
              The Inbox cannot be {request.mode === 'rename' ? 'renamed' : 'deleted'}.
            </p>
            <div className="mt-3 flex justify-end">
              <Button onClick={close}>OK</Button>
            </div>
          </>
        ) : project ? (
          <NameForm request={request} project={project} submit={submit} />
        ) : projects.isError ? (
          <ErrorState
            title="Could not load the project"
            description={projects.error.message}
            onRetry={() => void projects.refetch()}
          />
        ) : (
          <LoadingFields />
        )}
      </DialogContent>
    </Dialog>
  )
}

function NewProject({ request }: { request: ProjectRequest }) {
  const submit = useSubmit()
  return (
    <Dialog open onOpenChange={(open) => !open && !submit.pending && closeRequest(request)}>
      <DialogContent title={titles.create}>
        <NameForm request={request} submit={submit} />
      </DialogContent>
    </Dialog>
  )
}

export function ProjectDialog({ request }: { request: ProjectRequest }) {
  return request.mode === 'create' ? (
    <NewProject request={request} />
  ) : (
    <ExistingProject request={request} />
  )
}
