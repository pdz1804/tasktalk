import { useSyncExternalStore } from 'react'
import { createStore } from './external-store.ts'

export const HIGHLIGHT_MS = 2000

/** The task row to flash: set by a chat receipt, cleared by itself after two seconds. */
export function createHighlightStore(duration = HIGHLIGHT_MS) {
  const store = createStore<string | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined

  return {
    get: store.get,
    subscribe: store.subscribe,
    /** Highlights a task; a second call restarts the two seconds with the new id. */
    highlight(taskId: string) {
      clearTimeout(timer)
      store.set(taskId)
      timer = setTimeout(() => store.set(null), duration)
    },
    clear() {
      clearTimeout(timer)
      store.set(null)
    },
  }
}

export const highlightStore = createHighlightStore()

/** The id of the task being highlighted, or null. */
export function useHighlightedTaskId(): string | null {
  return useSyncExternalStore(highlightStore.subscribe, highlightStore.get, () => null)
}
