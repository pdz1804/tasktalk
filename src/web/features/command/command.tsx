import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Dialog, DialogContent } from '../../components/ui/dialog.tsx'
import { Button } from '../../components/ui/button.tsx'
import { api, unwrap } from '../../lib/api.ts'
import { dialogBus, useDialogRequestOf } from '../../lib/dialog-bus.ts'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { requestOpenChat } from '../../lib/shell-actions.ts'
import { useTheme } from '../../theme/theme-provider.tsx'
import { useLabels, useProjects } from '../tasks/queries.ts'
import { viewPaths } from '../tasks/views.ts'
import { showTask } from '../tasks/reveal.ts'
import { useRegistry } from '../../registry.ts'
import { limits } from '../../../shared/limits.ts'

function visibleListSearch(): HTMLInputElement | null {
  return (
    [
      ...document.querySelectorAll<HTMLInputElement>(
        'input[type="search"][aria-label="Search tasks"]',
      ),
    ].find((input) => !input.closest('[inert]') && input.getClientRects().length > 0) ?? null
  )
}

function localToday(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

type Option = { id: string; label: string; detail: string; action: () => void }

function CommandContent({ request }: { request: Extract<DialogRequest, { kind: 'command' }> }) {
  const navigate = useNavigate()
  const { resolved, setChoice } = useTheme()
  const projectsQuery = useProjects()
  const labelsQuery = useLabels()
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
  const labels = useMemo(() => labelsQuery.data ?? [], [labelsQuery.data])
  const [query, setQuery] = useState('')
  const [taskResults, setTaskResults] = useState<{ query: string; options: Option[] }>({
    query: '',
    options: [],
  })
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [afterClose, setAfterClose] = useState<(() => void) | null>(null)
  const close = useCallback(() => dialogBus.close(), [])
  const input = useRef<HTMLInputElement>(null)
  const { routes } = useRegistry()
  const settingsAvailable = routes.some((route) => route.path === '/settings')
  useEffect(() => {
    if (!request) return
    if (request.mode === 'task-search') {
      const search = visibleListSearch()
      if (search) {
        search.focus()
        dialogBus.close()
        return
      }
    }
    input.current?.focus()
  }, [request])
  useEffect(() => {
    if (query.trim().length < 1) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const rows = await unwrap(
          await api.api.tasks.$get({
            query: {
              q: query.trim().slice(0, limits.searchText),
              status: 'all',
              today: localToday(),
            },
          }),
        )
        if (!cancelled)
          setTaskResults({
            query: query.trim(),
            options: rows.map((task) => ({
              id: task.id,
              label: task.title,
              detail: task.status === 'done' ? 'Completed task' : 'Open task',
              action: () => {
                setAfterClose(() => () => showTask(task.id))
                close()
              },
            })),
          })
      } catch {
        if (!cancelled) setTaskResults({ query: query.trim(), options: [] })
      }
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [close, query])
  const taskOptions = useMemo(
    () => (taskResults.query === query.trim() ? taskResults.options : []),
    [query, taskResults],
  )
  const options = useMemo<Option[]>(() => {
    const text = query.trim().toLowerCase()
    const commands: Option[] = [
      {
        id: 'new',
        label: 'New task',
        detail: 'Action',
        action: () => {
          dialogBus.open({ kind: 'task', mode: 'create' })
        },
      },
      {
        id: 'inbox',
        label: 'Inbox',
        detail: 'View',
        action: () => {
          close()
          void navigate(viewPaths.inbox)
        },
      },
      {
        id: 'today',
        label: 'Today',
        detail: 'View',
        action: () => {
          close()
          void navigate(viewPaths.today)
        },
      },
      {
        id: 'upcoming',
        label: 'Upcoming',
        detail: 'View',
        action: () => {
          close()
          void navigate(viewPaths.upcoming)
        },
      },
      {
        id: 'theme',
        label: 'Toggle theme',
        detail: 'Action',
        action: () => {
          setChoice(resolved === 'dark' ? 'light' : 'dark')
          close()
        },
      },
      {
        id: 'chat',
        label: 'Open chat',
        detail: 'Action',
        action: () => {
          setAfterClose(() => requestOpenChat)
          close()
        },
      },
      ...(settingsAvailable
        ? [
            {
              id: 'settings',
              label: 'Settings',
              detail: 'View',
              action: () => {
                close()
                void navigate('/settings')
              },
            },
          ]
        : []),
    ]
    const matches = (label: string) => !text || label.toLowerCase().includes(text)
    if (request.mode === 'task-search') return taskOptions
    return [
      ...commands.filter((option) => matches(option.label)),
      ...projects
        .filter((project) => matches(project.name))
        .map((project) => ({
          id: `project:${project.id}`,
          label: project.name,
          detail: 'Project',
          action: () => {
            close()
            void navigate(viewPaths.project(project.id))
          },
        })),
      ...labels
        .filter((label) => matches(label.name))
        .map((label) => ({
          id: `label:${label.id}`,
          label: label.name,
          detail: 'Label',
          action: () => {
            close()
            void navigate(viewPaths.label(label.id))
          },
        })),
      ...taskOptions,
    ]
  }, [
    close,
    labels,
    navigate,
    projects,
    query,
    request.mode,
    resolved,
    setChoice,
    settingsAvailable,
    taskOptions,
  ])
  const move = (delta: number) => {
    if (options.length === 0) return
    setSelectedIndex((index) => {
      const next = (index + delta + options.length) % options.length
      queueMicrotask(() =>
        document.getElementById(`command-option-${next}`)?.scrollIntoView({ block: 'nearest' }),
      )
      return next
    })
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        title={request.mode === 'task-search' ? 'Search tasks' : 'Command palette'}
        className="max-w-lg"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          input.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (afterClose) {
            event.preventDefault()
            const action = afterClose
            setAfterClose(null)
            action()
          }
        }}
      >
        <input
          ref={input}
          role="combobox"
          aria-label={request.mode === 'task-search' ? 'Search tasks' : 'Search commands and tasks'}
          aria-controls="command-options"
          aria-expanded={options.length > 0}
          aria-autocomplete="list"
          aria-activedescendant={
            options[selectedIndex] ? `command-option-${selectedIndex}` : undefined
          }
          maxLength={limits.searchText}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setSelectedIndex(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              move(1)
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              move(-1)
            }
            const selected = options[selectedIndex]
            if (event.key === 'Enter' && selected) {
              event.preventDefault()
              selected.action()
            }
          }}
          className="h-10 w-full rounded-control border border-control bg-raised px-3"
          placeholder={
            request.mode === 'task-search'
              ? 'Search open and completed tasks'
              : 'Search commands, projects, labels, tasks'
          }
        />
        <p role="status" aria-live="polite" className="sr-only">
          {options.length ? `${options.length} results` : 'No results'}
        </p>
        <ul
          id="command-options"
          role="listbox"
          aria-label="Command results"
          className="mt-3 max-h-72 overflow-y-auto"
        >
          {options.map((option, index) => (
            <li key={option.id} role="none">
              <button
                id={`command-option-${index}`}
                role="option"
                tabIndex={-1}
                aria-label={`${option.label} ${option.detail}`}
                aria-selected={index === selectedIndex}
                type="button"
                className={`flex w-full items-center justify-between rounded-control px-3 py-2 text-left hover:bg-hover ${index === selectedIndex ? 'bg-hover' : ''}`}
                onMouseEnter={() => {
                  setSelectedIndex(index)
                  document
                    .getElementById(`command-option-${index}`)
                    ?.scrollIntoView({ block: 'nearest' })
                }}
                onClick={option.action}
              >
                <span>{option.label}</span>
                <span className="text-xs text-fg-muted">{option.detail}</span>
              </button>
            </li>
          ))}
        </ul>
        {options.length === 0 && (
          <p className="p-3 text-fg-muted">
            {request.mode === 'task-search'
              ? query.trim()
                ? 'No matching tasks.'
                : 'Type to search tasks.'
              : 'No matching commands.'}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

function CommandOverlay() {
  const request = useDialogRequestOf('command')
  return request ? <CommandContent key={request.mode ?? 'all'} request={request} /> : null
}

function ShortcutHelp() {
  const request = useDialogRequestOf('shortcut-help')
  return (
    <Dialog
      open={Boolean(request)}
      onOpenChange={(open) => {
        if (!open) dialogBus.close()
      }}
    >
      {request && (
        <DialogContent
          title="Keyboard shortcuts"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            document.getElementById('shortcut-close')?.focus()
          }}
        >
          <ul className="space-y-2">
            <li>Ctrl/Cmd+K — command palette</li>
            <li>n — new task</li>
            <li>/ — search tasks</li>
            <li>g then i, t or u — Inbox, Today or Upcoming</li>
            <li>? — shortcut help</li>
          </ul>
          <Button id="shortcut-close" className="mt-4" onClick={() => dialogBus.close()}>
            Close
          </Button>
        </DialogContent>
      )}
    </Dialog>
  )
}

export function CommandFeature() {
  return (
    <>
      <CommandOverlay />
      <ShortcutHelp />
    </>
  )
}
