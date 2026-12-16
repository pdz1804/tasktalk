import { useRef, useState } from 'react'

/** Runs one request at a time: a second press while the first is out does nothing. */
export function useSubmit() {
  const busy = useRef(false)
  const [pending, setPending] = useState(false)

  async function run(task: () => Promise<void>): Promise<void> {
    if (busy.current) return
    busy.current = true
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
