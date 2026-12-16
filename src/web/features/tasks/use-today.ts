import { useSyncExternalStore } from 'react'
import { localDate } from '../../../shared/dates.ts'

const CHECK_EVERY_MS = 60_000

function subscribe(notify: () => void): () => void {
  const timer = setInterval(notify, CHECK_EVERY_MS)
  document.addEventListener('visibilitychange', notify)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', notify)
  }
}

/** The device's calendar day, moved on when a page is left open past midnight. */
export function useToday(): string {
  return useSyncExternalStore(subscribe, () => localDate())
}
