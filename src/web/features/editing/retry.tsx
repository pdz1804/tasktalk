import { useRef, useState } from 'react'
import { Button } from '../../components/ui/button.tsx'
import { ApiError } from '../../lib/api.ts'
import { messageOf } from './form-errors.ts'

export const isTimeout = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'TIMEOUT'

/** What a recheck of the server found after a write timed out. */
export type CheckOutcome =
  /** The server has the change already, so the dialog can finish as a success. */
  | 'applied'
  /** The server does not have the change yet; the person may choose to send it again. */
  | 'not-applied'
  /** The check itself finished the dialog, such as closing it because the thing is gone. */
  | 'handled'

export interface TimeoutPlan {
  /** Reads the relevant server state to see whether the lost write took effect; none if impossible. */
  check?: (() => Promise<CheckOutcome>) | undefined
  /** Finishes the dialog as a success when the check found the write applied. */
  applied: () => void | Promise<void>
  /** Sends the same write again, only after the person chooses to. */
  resubmit: () => Promise<void>
  /** Shows a refusal that is not a timeout. */
  failed: (error: unknown) => void | Promise<void>
}

type Phase = 'idle' | 'unknown' | 'checking' | 'ready' | 'check-failed' | 'unchecked'

interface RecoveryState {
  phase: Phase
  message?: string
}

const IDLE: RecoveryState = { phase: 'idle' }

/**
 * Keeps a timed-out write's values and state until the person decides what to do. A write that
 * times out is never sent again by itself: Try again first reads server state, and only a
 * separate choice repeats the write.
 */
export function useTimeoutRetry() {
  const [state, setState] = useState<RecoveryState>(IDLE)
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const plan = useRef<TimeoutPlan | null>(null)

  async function runStep(step: () => Promise<void>): Promise<void> {
    if (working.current) return
    working.current = true
    setBusy(true)
    try {
      await step()
    } catch (error) {
      // A handler that rejects still leaves the person with a way out instead of a stuck dialog.
      setState({ phase: 'check-failed', message: messageOf(error) })
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  function catchWrite(error: unknown, next: TimeoutPlan): boolean {
    if (!isTimeout(error)) return false
    plan.current = next
    setState({ phase: 'unknown' })
    return true
  }

  function tryAgain(): void {
    const current = plan.current
    if (!current || working.current) return
    setState({ phase: 'checking' })
    void runStep(async () => {
      try {
        if (!current.check) {
          setState({ phase: 'unchecked' })
          return
        }
        const outcome = await current.check()
        if (outcome === 'applied') {
          await current.applied()
          plan.current = null
          setState(IDLE)
        } else if (outcome === 'handled') {
          plan.current = null
          setState(IDLE)
        } else {
          setState({ phase: 'ready' })
        }
      } catch (error) {
        setState({ phase: 'check-failed', message: messageOf(error) })
      }
    })
  }

  function resubmit(): void {
    const current = plan.current
    if (!current || working.current) return
    void runStep(async () => {
      try {
        await current.resubmit()
        plan.current = null
        setState(IDLE)
      } catch (error) {
        if (isTimeout(error)) {
          setState({ phase: 'unknown' })
          return
        }
        try {
          await current.failed(error)
          plan.current = null
          setState(IDLE)
        } catch (refusalError) {
          // Keep the plan so Try again still has something to recover from.
          setState({ phase: 'check-failed', message: messageOf(refusalError) })
        }
      }
    })
  }

  return {
    phase: state.phase,
    message: state.message,
    busy,
    active: state.phase !== 'idle',
    catchWrite,
    tryAgain,
    resubmit,
  }
}

export type TimeoutRecovery = ReturnType<typeof useTimeoutRetry>

/** The notice and controls for a timed-out write. Says the outcome is unknown before any retry. */
export function TimeoutNotice({
  recovery,
  resubmitLabel,
  what = 'saved',
}: {
  recovery: TimeoutRecovery
  resubmitLabel: string
  /** What the write was trying to do, for the plain-language message. */
  what?: string
}) {
  if (recovery.phase === 'idle') return null
  if (recovery.phase === 'checking') {
    return (
      <p role="status" className="text-fg-muted">
        Checking what the server has...
      </p>
    )
  }
  if (recovery.phase === 'check-failed') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-danger">Could not check the server. {recovery.message}</p>
        <Button variant="secondary" disabled={recovery.busy} onClick={() => recovery.tryAgain()}>
          Try again
        </Button>
      </div>
    )
  }
  if (recovery.phase === 'unchecked') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-danger">
          Could not check the server, so your change may or may not have been {what}. Your entries
          have been kept. You can send it again if you want to.
        </p>
        <Button variant="secondary" disabled={recovery.busy} onClick={() => recovery.resubmit()}>
          {resubmitLabel}
        </Button>
      </div>
    )
  }
  if (recovery.phase === 'ready') {
    return (
      <div role="status" className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1">
          The server does not have this change yet. You can send it again.
        </p>
        <Button variant="secondary" disabled={recovery.busy} onClick={() => recovery.resubmit()}>
          {resubmitLabel}
        </Button>
      </div>
    )
  }
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <p className="min-w-0 flex-1 text-danger">
        The outcome is unknown: the request took too long, so your change may or may not have been{' '}
        {what}. Your entries have been kept.
      </p>
      <Button variant="secondary" disabled={recovery.busy} onClick={() => recovery.tryAgain()}>
        Try again
      </Button>
    </div>
  )
}
