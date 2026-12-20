import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type {
  Active,
  Announcements,
  CollisionDetection,
  DragEndEvent,
  DragStartEvent,
  Over,
} from '@dnd-kit/core'
import { CircleCheck, ListChecks, Menu, MessageSquare, X } from 'lucide-react'
import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { ReactNode, RefObject } from 'react'
import { flushSync } from 'react-dom'
import { Outlet, useLocation, useNavigate } from 'react-router'
import { useMediaQuery } from '../../lib/use-media-query.ts'
import { registerOpenChat } from '../../lib/shell-actions.ts'
import { dialogBus } from '../../lib/dialog-bus.ts'
import { cn } from '../../lib/cn.ts'
import { useRegistry } from '../../registry.ts'
import { LoadingPage, PartBoundary } from '../../router.tsx'
import { Button } from '../ui/button.tsx'
import { AccountMenu } from './account-menu.tsx'
import { skipCrossFade } from './view-cross-fade.ts'

/**
 * While `open`: moves focus into the panel once it can take it, closes on Escape and, when the
 * panel closes, gives focus back to whatever opened it. The panel is hidden with `visibility` while
 * closed (out of the tab order, still mounted so a chat keeps its conversation), so focusing is
 * retried for a few frames in case the browser has not made it visible yet.
 */
function useSlideOver(open: boolean, onClose: () => void, panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement
    let frame = 0
    const focusPanel = (attempt: number) => {
      panel.current?.focus()
      if (document.activeElement !== panel.current && attempt < 10) {
        frame = requestAnimationFrame(() => focusPanel(attempt + 1))
      }
    }
    focusPanel(0)
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !dialogBus.get() &&
        !document.querySelector('[role="dialog"][aria-modal="true"]')
      )
        onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKey)
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [open, onClose, panel])
}

const LeaveMenu = createContext<() => void>(() => {})

/**
 * Closes the phone menu at once and puts focus back on its button. The sidebar calls it before it
 * opens a dialog, so the dialog returns focus to something still on the page.
 */
export function useLeaveMenu(): () => void {
  return useContext(LeaveMenu)
}

const LeaveChat = createContext<() => void>(() => {})

/** Puts the chat slide-over away, for a chat that sends the person to something behind it. */
export function useLeaveChat(): () => void {
  return useContext(LeaveChat)
}

export { useDraggable, useDroppable }

export type TaskDropTarget = { kind: 'today' } | { kind: 'project'; projectId: string }

export type TaskDropSurface = 'sidebar' | 'list'

const TODAY_DROP_ID = 'drop:today'
const PROJECT_DROP_PREFIX = 'drop:project:'
// dnd-kit keys droppables by id, so the sidebar and the in-list overlay need one id per surface.
const LIST_DROP_PREFIX = 'list:'

export function taskDropTargetId(
  target: TaskDropTarget,
  surface: TaskDropSurface = 'sidebar',
): string {
  const base = target.kind === 'today' ? TODAY_DROP_ID : `${PROJECT_DROP_PREFIX}${target.projectId}`
  return surface === 'list' ? `${LIST_DROP_PREFIX}${base}` : base
}

export function parseTaskDropTarget(id: string | number | null | undefined): TaskDropTarget | null {
  if (typeof id !== 'string') return null
  const bare = id.startsWith(LIST_DROP_PREFIX) ? id.slice(LIST_DROP_PREFIX.length) : id
  if (bare === TODAY_DROP_ID) return { kind: 'today' }
  if (!bare.startsWith(PROJECT_DROP_PREFIX)) return null
  const projectId = bare.slice(PROJECT_DROP_PREFIX.length)
  return projectId ? { kind: 'project', projectId } : null
}

export interface TaskDragState {
  activeTaskId: string | null
}

const TaskDragContext = createContext<TaskDragState>({ activeTaskId: null })

export function useTaskDrag(): TaskDragState {
  return useContext(TaskDragContext)
}

type TaskDropHandler = (taskId: string, target: TaskDropTarget) => void

const TaskDropHandlerContext = createContext<(handler: TaskDropHandler) => () => void>(
  () => () => {},
)

/** Registers what the active task list does when a row lands on a drop target. */
export function useTaskDropHandler(handler: TaskDropHandler): void {
  const register = useContext(TaskDropHandlerContext)
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  }, [handler])
  useEffect(() => register((taskId, target) => latest.current(taskId, target)), [register])
}

// A pointer has coordinates to test against; a keyboard move has none, so its over target is the
// one the moved row overlaps.
const dragCollision: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args)

function draggedTitle(active: Active): string {
  const title = active.data.current?.title
  return typeof title === 'string' ? title : String(active.id)
}

function dropLabel(over: Over | null): string | undefined {
  const label = over?.data.current?.label
  return typeof label === 'string' ? label : undefined
}

/** Spoken feedback for a keyboard drag, naming the task and the target instead of their ids. */
const taskDragAnnouncements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${draggedTitle(active)}.`,
  onDragOver: ({ active, over }) => {
    const title = draggedTitle(active)
    const label = dropLabel(over)
    return label ? `${title} moved over ${label}.` : `${title} is not over a drop target.`
  },
  onDragEnd: ({ active, over }) => {
    const title = draggedTitle(active)
    const label = dropLabel(over)
    return label ? `${title} dropped on ${label}.` : `${title} was not moved.`
  },
  onDragCancel: ({ active }) => `Moving ${draggedTitle(active)} was cancelled.`,
}

const taskDragAccessibility = { announcements: taskDragAnnouncements }

/** A tab of the bottom bar; the current one is underlined in ink. */
const tabStyles = (current: boolean) =>
  cn(
    'flex flex-col items-center justify-center gap-0.5 text-xs',
    current ? 'font-semibold text-fg shadow-[inset_0_2px_0_var(--accent)]' : 'text-fg-muted',
  )

function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-display text-[1.375rem] font-semibold', className)}>TaskTalk</span>
  )
}

function Slot({ children, empty }: { children: ReactNode; empty?: string }) {
  return children ?? (empty ? <p className="p-4 text-fg-muted">{empty}</p> : null)
}

/**
 * The page around every signed-in screen. Three panes from 1024 px; from 768 px the chat slides
 * over; below that one pane at a time, a bottom bar for Tasks and Chat and a menu for the sidebar.
 * Each region is mounted once and moved with CSS, so a chat is never torn down by a resize.
 */
export function AppShell() {
  const { sidebar, chatPanel, overlays } = useRegistry()
  const [menuOpen, setMenuOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const menuPanel = useRef<HTMLElement>(null)
  const chatRef = useRef<HTMLElement>(null)
  const ChatPanel = chatPanel
  const navigate = useNavigate()
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  const dropHandler = useRef<TaskDropHandler | null>(null)
  const registerDropHandler = useCallback((handler: TaskDropHandler) => {
    dropHandler.current = handler
    return () => {
      if (dropHandler.current === handler) dropHandler.current = null
    }
  }, [])
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor),
  )
  const clearDrag = () => {
    setActiveTaskId(null)
  }
  const onDragStart = (event: DragStartEvent) => {
    setActiveTaskId(String(event.active.id))
  }
  const onDragEnd = (event: DragEndEvent) => {
    const taskId = String(event.active.id)
    const target = parseTaskDropTarget(event.over?.id)
    clearDrag()
    if (target) dropHandler.current?.(taskId, target)
  }

  // Going somewhere else puts the slide-overs away, or they would stay over the page just asked for.
  // Adjusted during the render, so the new page is never painted behind an open panel.
  // The key changes on every navigation, to the page already shown too.
  const { key } = useLocation()
  const [shownKey, setShownKey] = useState(key)
  if (key !== shownKey) {
    setShownKey(key)
    setMenuOpen(false)
    setChatOpen(false)
  }

  // A panel only slides over the page below the width where it has a pane of its own. Everything
  // behind an open panel is inert, so Tab cannot leave it and a click on it does nothing.
  const wide = useMediaQuery('(min-width: 48rem)')
  const desktop = useMediaQuery('(min-width: 64rem)')
  const menuCovers = menuOpen && !wide
  const chatCovers = chatOpen && !desktop
  const inertMain = menuCovers || chatCovers
  const inertSidebar = chatOpen && wide && !desktop
  const inertChat = menuCovers

  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const closeChat = useCallback(() => setChatOpen(false), [])
  useEffect(() => {
    return registerOpenChat(() => {
      if (desktop) {
        const message = chatRef.current?.querySelector<HTMLElement>('[data-question]')
        if (message) message.focus()
        else chatRef.current?.focus()
        return
      }
      if (!wide && menuOpen) flushSync(closeMenu)
      setChatOpen(true)
    })
  }, [closeMenu, desktop, menuOpen, wide])
  useEffect(() => {
    let goPending = false
    let timer: ReturnType<typeof setTimeout>
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        dialogBus.get() ||
        document.querySelector('[role="dialog"][aria-modal="true"]')
      )
        return
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        dialogBus.open({ kind: 'command' })
        return
      }
      if (
        (event.shiftKey && event.key !== '?') ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable ||
            /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)))
      )
        return
      if (event.ctrlKey || event.metaKey) return
      if (goPending) {
        clearTimeout(timer)
        goPending = false
        const paths: Record<string, string> = { i: '/inbox', t: '/today', u: '/upcoming' }
        const path = paths[event.key.toLowerCase()]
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
        return
      }
      if (event.key === '/') {
        event.preventDefault()
        const search = [
          ...document.querySelectorAll<HTMLInputElement>(
            'input[type="search"][aria-label="Search tasks"]',
          ),
        ].find((input) => !input.closest('[inert]') && input.getClientRects().length > 0)
        if (search) search.focus()
        else dialogBus.open({ kind: 'command', mode: 'task-search' })
        return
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
  useSlideOver(menuOpen, closeMenu, menuPanel)
  useSlideOver(chatOpen, closeChat, chatRef)
  const leaveMenu = useCallback(() => flushSync(closeMenu), [closeMenu])
  useLayoutEffect(() => {
    if (menuOpen || chatOpen) skipCrossFade()
  }, [menuOpen, chatOpen])

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={dragCollision}
      accessibility={taskDragAccessibility}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={clearDrag}
    >
      <TaskDragContext value={{ activeTaskId }}>
        <TaskDropHandlerContext value={registerDropHandler}>
          <div className="flex h-dvh w-full overflow-hidden">
            <a
              inert={inertMain || inertSidebar}
              href="#main"
              className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[70] focus:rounded-control focus:bg-raised focus:px-3 focus:py-2"
            >
              Skip to content
            </a>

            <aside
              ref={menuPanel}
              id="sidebar"
              aria-label="Sidebar"
              tabIndex={-1}
              data-open={menuOpen}
              inert={inertSidebar}
              className={cn(
                'flex w-72 max-w-[85vw] shrink-0 flex-col border-r border-line bg-panel outline-none transition-[translate,visibility] duration-(--dur-med) ease-(--ease-settle)',
                'max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:-translate-x-full max-md:invisible max-md:data-[open=true]:visible max-md:data-[open=true]:translate-x-0 max-md:data-[open=true]:shadow-sheet',
                'max-md:pb-[env(safe-area-inset-bottom)]',
                'md:w-60',
              )}
            >
              <div className="flex h-12 shrink-0 items-center gap-2 px-4 md:h-14">
                <span
                  aria-hidden
                  className="flex size-7 shrink-0 items-center justify-center rounded-full border-[1.5px] border-accent text-accent"
                >
                  <CircleCheck className="size-4" />
                </span>
                <Wordmark />
              </div>
              <nav aria-label="Views" className="min-h-0 flex-1 overflow-y-auto px-2">
                <LeaveMenu value={leaveMenu}>
                  {sidebar.map((Item, index) => (
                    <PartBoundary key={index}>
                      <Suspense fallback={null}>
                        <Item />
                      </Suspense>
                    </PartBoundary>
                  ))}
                </LeaveMenu>
              </nav>
              <div className="shrink-0 border-t border-line p-2">
                <AccountMenu />
              </div>
            </aside>

            {/* Dims the page behind a slide-over: the sidebar below 768 px, the chat from 768 to 1023 px. */}
            <button
              type="button"
              aria-label="Close panel"
              tabIndex={-1}
              data-menu={menuOpen}
              data-chat={chatOpen}
              onClick={() => {
                closeMenu()
                closeChat()
              }}
              className={cn(
                'fixed inset-0 z-30 hidden bg-scrim',
                'max-md:data-[menu=true]:block md:max-lg:data-[chat=true]:block',
              )}
            />

            <div className="flex min-w-0 flex-1 flex-col">
              <header
                inert={inertMain}
                className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-canvas px-2 lg:hidden"
              >
                <Button
                  variant="ghost"
                  size="icon"
                  className="md:hidden"
                  aria-label="Menu"
                  aria-controls="sidebar"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((open) => !open)}
                >
                  <Menu className="size-5" aria-hidden />
                </Button>
                <Wordmark className="md:hidden" />
                <Button
                  variant="ghost"
                  className="ml-auto max-md:hidden"
                  aria-controls="chat"
                  aria-expanded={chatOpen}
                  onClick={() => setChatOpen((open) => !open)}
                >
                  <MessageSquare className="size-4" aria-hidden />
                  Chat
                </Button>
              </header>
              <main
                id="main"
                tabIndex={-1}
                inert={inertMain}
                className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto outline-none"
              >
                <PartBoundary>
                  <Suspense fallback={<LoadingPage />}>
                    <Outlet />
                  </Suspense>
                </PartBoundary>
              </main>
              {/* The inset is 0 unless the viewport covers the whole screen; until then the browser
            itself keeps the page clear of the gesture area. */}
              <nav
                aria-label="Panels"
                inert={menuCovers}
                className="grid h-[calc(3.5rem+env(safe-area-inset-bottom))] shrink-0 grid-cols-2 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden"
              >
                <button
                  type="button"
                  aria-current={chatOpen ? undefined : 'page'}
                  onClick={closeChat}
                  className={tabStyles(!chatOpen)}
                >
                  <ListChecks className="size-5" aria-hidden />
                  Tasks
                </button>
                <button
                  type="button"
                  aria-controls="chat"
                  aria-current={chatOpen ? 'page' : undefined}
                  onClick={() => setChatOpen(true)}
                  className={tabStyles(chatOpen)}
                >
                  <MessageSquare className="size-5" aria-hidden />
                  Chat
                </button>
              </nav>
            </div>

            <aside
              ref={chatRef}
              id="chat"
              aria-label="Chat"
              tabIndex={-1}
              data-open={chatOpen}
              inert={inertChat}
              className={cn(
                'flex min-h-0 flex-col bg-panel outline-none transition-[translate,visibility] duration-(--dur-med) ease-(--ease-settle)',
                // Phone: fills the page above the bottom bar.
                'max-lg:invisible max-lg:fixed max-lg:inset-x-0 max-lg:top-0 max-lg:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-lg:z-30 max-lg:data-[open=true]:visible',
                // Tablet: a 380 px panel from the right edge.
                'md:max-lg:inset-x-auto md:max-lg:right-0 md:max-lg:bottom-0 md:max-lg:z-40 md:max-lg:w-[380px] md:max-lg:max-w-full md:max-lg:translate-x-full md:max-lg:border-l md:max-lg:border-control md:max-lg:data-[open=true]:translate-x-0 md:max-lg:data-[open=true]:shadow-sheet',
                // Desktop: the third pane.
                'lg:w-[380px] lg:shrink-0 lg:border-l lg:border-line',
              )}
            >
              <div className="hidden h-12 shrink-0 items-center justify-end border-b border-line px-2 md:max-lg:flex">
                <Button variant="ghost" size="icon" aria-label="Close chat" onClick={closeChat}>
                  <X className="size-5" aria-hidden />
                </Button>
              </div>
              <Slot empty="Chat is not installed in this build.">
                {ChatPanel ? (
                  <LeaveChat value={closeChat}>
                    <PartBoundary>
                      <Suspense fallback={null}>
                        <ChatPanel />
                      </Suspense>
                    </PartBoundary>
                  </LeaveChat>
                ) : undefined}
              </Slot>
            </aside>

            {overlays.map((Overlay, index) => (
              <PartBoundary
                key={index}
                className="fixed inset-x-0 top-0 z-[70] border-b border-control bg-raised shadow-paper"
              >
                <Suspense fallback={null}>
                  <Overlay />
                </Suspense>
              </PartBoundary>
            ))}
          </div>
        </TaskDropHandlerContext>
      </TaskDragContext>
    </DndContext>
  )
}
