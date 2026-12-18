import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '../../components/ui/button.tsx'
import { dialogBus, useDialogRequestOf } from '../../lib/dialog-bus.ts'

function typingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  )
}

function CommandOverlay() {
  const request = useDialogRequestOf('command')
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!request) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dialogBus.close()
    }
    window.addEventListener('keydown', onKey)
    if (request.mode === 'task-search') {
      const search = document.querySelector<HTMLInputElement>(
        'input[type="search"], input[aria-label*="Search"]',
      )
      if (search) {
        search.focus()
        dialogBus.close()
        window.removeEventListener('keydown', onKey)
        return
      }
    }
    input.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [request])
  if (!request) return null
  const close = () => dialogBus.close()
  const go = (path: string) => {
    close()
    void navigate(path)
  }
  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-start bg-scrim p-4 pt-[15vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-title"
        className="mx-auto w-full max-w-lg rounded-panel border border-line bg-raised p-4 shadow-paper"
      >
        <h2 id="command-title" className="font-display text-xl">
          {request.mode === 'task-search' ? 'Search tasks' : 'Command palette'}
        </h2>
        <input
          ref={input}
          aria-label="Search commands and tasks"
          placeholder="Search tasks and commands"
          className="mt-3 w-full rounded-control border border-line bg-canvas px-3 py-2"
          onChange={(event) => {
            if (request.mode === 'task-search')
              void navigate(`/inbox?q=${encodeURIComponent(event.target.value)}`)
          }}
        />
        <div className="mt-3 grid gap-1">
          <Button
            variant="ghost"
            className="justify-start"
            onClick={() => {
              close()
              dialogBus.open({ kind: 'task', mode: 'create' })
            }}
          >
            New task
          </Button>
          <Button variant="ghost" className="justify-start" onClick={() => go('/inbox')}>
            Inbox
          </Button>
          <Button variant="ghost" className="justify-start" onClick={() => go('/today')}>
            Today
          </Button>
          <Button variant="ghost" className="justify-start" onClick={() => go('/upcoming')}>
            Upcoming
          </Button>
          <Button
            variant="ghost"
            className="justify-start"
            onClick={() => {
              close()
              document.documentElement.classList.toggle('dark')
            }}
          >
            Toggle theme
          </Button>
          <Button
            variant="ghost"
            className="justify-start"
            onClick={() => dialogBus.open({ kind: 'open-chat' })}
          >
            Open chat
          </Button>
          <Button variant="ghost" className="justify-start" onClick={() => go('/settings')}>
            Settings
          </Button>
        </div>
      </section>
    </div>
  )
}

function ShortcutHelp() {
  const request = useDialogRequestOf('shortcut-help')
  if (!request) return null
  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center bg-scrim p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dialogBus.close()
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-title"
        className="w-full max-w-md rounded-panel border border-line bg-raised p-5 shadow-paper"
      >
        <h2 id="shortcut-title" className="font-display text-xl">
          Keyboard shortcuts
        </h2>
        <ul className="mt-3 space-y-2">
          <li>Ctrl/Cmd+K — command palette</li>
          <li>n — new task</li>
          <li>/ — search tasks</li>
          <li>g then i, t or u — Inbox, Today or Upcoming</li>
          <li>? — shortcut help</li>
        </ul>
        <Button className="mt-4" onClick={() => dialogBus.close()}>
          Close
        </Button>
      </section>
    </div>
  )
}

function Shortcuts() {
  const navigate = useNavigate()
  useEffect(() => {
    let goPending = false
    let timer: ReturnType<typeof setTimeout>
    const onKey = (event: KeyboardEvent) => {
      if (dialogBus.get() || typingTarget(event.target)) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        dialogBus.open({ kind: 'command' })
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (goPending) {
        clearTimeout(timer)
        goPending = false
        const paths: Record<string, string> = { i: '/inbox', t: '/today', u: '/upcoming' }
        const path = paths[event.key]
        if (path) {
          event.preventDefault()
          void navigate(path)
        }
        return
      }
      if (event.key.toLowerCase() === 'g') {
        goPending = true
        timer = setTimeout(() => {
          goPending = false
        }, 1000)
        return
      }
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        dialogBus.open({ kind: 'task', mode: 'create' })
      }
      if (event.key === '/') {
        event.preventDefault()
        const search = document.querySelector<HTMLInputElement>(
          'input[type="search"], input[aria-label*="Search"]',
        )
        if (search) search.focus()
        else dialogBus.open({ kind: 'command', mode: 'task-search' })
      }
      if (event.key === '?') {
        event.preventDefault()
        dialogBus.open({ kind: 'shortcut-help' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimeout(timer)
    }
  }, [navigate])
  return null
}

export function CommandFeature() {
  return (
    <>
      <Shortcuts />
      <CommandOverlay />
      <ShortcutHelp />
    </>
  )
}
