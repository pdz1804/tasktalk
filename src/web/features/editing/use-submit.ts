import { useEffect, useRef, useState } from 'react'

/** Runs one request at a time: a second press while the first is out does nothing. */
export function useSubmit() {
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const asker = useRef<Element | null>(null)

  // A control that is switched off while the request is out loses focus: give it back.
  useEffect(() => {
    if (pending) return
    const control = asker.current
    asker.current = null
    if (control instanceof HTMLElement && control.isConnected) control.focus()
  }, [pending])

  async function run(task: () => Promise<void>): Promise<void> {
    if (busy.current) return
    busy.current = true
    asker.current = document.activeElement
    // Switching off the focused control drops focus to the page body: the dialog holds it instead.
    asker.current?.closest<HTMLElement>('[role="dialog"]')?.focus()
    setPending(true)
    try {
      await task()
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return { pending, run }
}

/** Held by whoever owns a dialog, which must stay open while its request is out. */
export type Submit = ReturnType<typeof useSubmit>
