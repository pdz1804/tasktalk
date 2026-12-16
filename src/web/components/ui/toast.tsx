import { X } from 'lucide-react'
import { Toast as ToastPrimitive } from 'radix-ui'
import { useSyncExternalStore } from 'react'
import { createStore } from '../../lib/external-store.ts'
import { cn } from '../../lib/cn.ts'

export interface ToastMessage {
  title: string
  description?: string
  variant?: 'default' | 'error'
}

interface ToastEntry extends ToastMessage {
  id: number
}

const store = createStore<readonly ToastEntry[]>([])
let nextId = 1

/** Shows a short message that goes away by itself. Callable from anywhere, inside React or not. */
export function toast(message: ToastMessage): void {
  store.set([...store.get(), { ...message, id: nextId++ }])
}

function dismiss(id: number): void {
  store.set(store.get().filter((entry) => entry.id !== id))
}

/** Renders the toasts; mount once near the root. Radix announces each one politely. */
export function Toaster() {
  const entries = useSyncExternalStore(store.subscribe, store.get, () => [])
  return (
    <ToastPrimitive.Provider label="Notifications" duration={5000}>
      {entries.map((entry) => (
        <ToastPrimitive.Root
          key={entry.id}
          type={entry.variant === 'error' ? 'foreground' : 'background'}
          onOpenChange={(open) => {
            if (!open) dismiss(entry.id)
          }}
          className={cn(
            'relative animate-rise rounded-panel border bg-raised p-3 pr-11 text-fg shadow-sheet',
            entry.variant === 'error' ? 'border-danger' : 'border-control',
          )}
        >
          <ToastPrimitive.Title className="font-medium">{entry.title}</ToastPrimitive.Title>
          {entry.description && (
            <ToastPrimitive.Description className="mt-0.5 text-fg-muted">
              {entry.description}
            </ToastPrimitive.Description>
          )}
          <ToastPrimitive.Close
            aria-label="Dismiss"
            className="absolute top-1.5 right-1.5 inline-flex size-10 items-center justify-center rounded-control hover:bg-hover md:size-8"
          >
            <X className="size-4" aria-hidden />
          </ToastPrimitive.Close>
        </ToastPrimitive.Root>
      ))}
      <ToastPrimitive.Viewport className="fixed right-0 bottom-0 z-[60] m-0 flex w-full max-w-sm list-none flex-col gap-2 p-4 max-md:bottom-14" />
    </ToastPrimitive.Provider>
  )
}
