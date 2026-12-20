import { useSyncExternalStore } from 'react'
import { localDate } from '../../../shared/dates.ts'

const CHECK_EVERY_MS = 60_000

function subscribe(notify: () => void): () => void {
  const timer = setInterval(notify, CHECK_EVERY_MS)
  document.addEventListener('visibilitychange', notify)
  window.addEventListener('focus', notify)
  window.addEventListener('timezonechange', notify)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', notify)
    window.removeEventListener('focus', notify)
    window.removeEventListener('timezonechange', notify)
  }
}

/** The device's calendar day, moved on when a page is left open past midnight. */
export function useToday(): string {
  return useSyncExternalStore(subscribe, () => localDate())
}

/** The browser's IANA time zone; counts use it so a day is measured where the person is. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** The device's time zone, read again when the page wakes or the zone changes. */
export function useTimeZone(): string {
  return useSyncExternalStore(subscribe, browserTimeZone)
}
