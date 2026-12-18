import { createStore } from './external-store.ts'

const openChatStore = createStore<(() => void) | null>(null)

export function registerOpenChat(action: () => void): () => void {
  openChatStore.set(action)
  return () => {
    if (openChatStore.get() === action) openChatStore.set(null)
  }
}

export function requestOpenChat(): void {
  openChatStore.get()?.()
}
