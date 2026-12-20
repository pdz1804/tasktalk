import { useSyncExternalStore } from 'react'
import { createStore } from './external-store.ts'

/** Every dialog a feature can ask for. The dialog's feature listens and renders it. */
export type DialogRequest =
  | { kind: 'task'; mode: 'create'; projectId?: string }
  | { kind: 'task'; mode: 'edit'; taskId: string }
  | { kind: 'project'; mode: 'create' }
  | { kind: 'project'; mode: 'rename' | 'delete'; projectId: string }
  | { kind: 'command'; mode?: 'all' | 'task-search' }
  | { kind: 'shortcut-help' }
  | {
      kind: 'confirm'
      title: string
      description?: string
      confirmLabel: string
      /** Styles the confirm button as a destructive action. */
      destructive?: boolean
      onConfirm: () => void | Promise<void>
      /**
       * Reads server state after a timed-out action, so Try again can tell whether it already took
       * effect before offering to run it again. Without one, the dialog says it could not check.
       */
      check?: () => Promise<'applied' | 'not-applied' | 'handled'>
      /** Finishes the dialog when a timed-out action was found to have been applied after all. */
      onApplied?: () => void | Promise<void>
    }

export type DialogKind = DialogRequest['kind']

/**
 * What should get focus back. A menu item is unmounted by the time the dialog closes, so for one
 * the menu's trigger (the element the menu is labelled by) stands in.
 */
function focusReturnTarget(active: Element | null): Element | null {
  const labelledBy = active?.closest('[role="menu"]')?.getAttribute('aria-labelledby')
  return (labelledBy ? document.getElementById(labelledBy) : null) ?? active
}

/** One dialog at a time: a new request replaces the one open. */
export function createDialogBus() {
  const store = createStore<DialogRequest | null>(null)
  let opener: Element | null = null
  return {
    get: store.get,
    subscribe: store.subscribe,
    /** Remembers what had focus so the dialog can give it back when it closes. */
    open(request: DialogRequest) {
      if (store.get() === null) opener = focusReturnTarget(document.activeElement)
      store.set(request)
    },
    close() {
      opener = null
      store.set(null)
    },
    /** What had focus when the open dialog was requested; null when none is open. */
    opener: () => opener,
  }
}

export const dialogBus = createDialogBus()

/** The request being shown, or null. */
export function useDialogRequest(): DialogRequest | null {
  return useSyncExternalStore(dialogBus.subscribe, dialogBus.get, () => null)
}

/** The request being shown when it is of `kind`, else null: what a dialog component renders from. */
export function useDialogRequestOf<K extends DialogKind>(
  kind: K,
): Extract<DialogRequest, { kind: K }> | null {
  const request = useDialogRequest()
  return request?.kind === kind ? (request as Extract<DialogRequest, { kind: K }>) : null
}
