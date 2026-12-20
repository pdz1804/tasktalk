import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'

export const TIMEOUT_UNKNOWN = 'The request took too long. The outcome is unknown.'
export const NOT_APPLIED = 'The change was not saved.'
export const CHECK_FAILED = 'Could not check the server. Try again.'

export type RecoveryPhase = 'unknown' | 'checking' | 'check-failed' | 'not-applied' | 'applied'

export interface RecoveryUi {
  phase: RecoveryPhase
  appliedMessage?: string
  resubmitLabel?: string
}

interface RecoveryNoticeProps {
  state: RecoveryUi
  onTryAgain?: () => void
  onResubmit?: () => void
  onDismiss?: () => void
  className?: string
}

/**
 * The one way an ambiguous write is resolved: say the outcome is unknown, check the server first,
 * and only offer another send once the check says the change never landed.
 */
export function RecoveryNotice({
  state,
  onTryAgain,
  onResubmit,
  onDismiss,
  className,
}: RecoveryNoticeProps) {
  if (state.phase === 'applied') {
    return (
      <p role="status" className={cn('text-sm text-fg-muted', className)}>
        {state.appliedMessage ?? 'The change was saved.'}
      </p>
    )
  }
  if (state.phase === 'checking') {
    return (
      <div className={cn('flex flex-wrap items-center gap-2 text-sm', className)}>
        <p role="status">Checking the server…</p>
        <Button size="md" disabled>
          Try again
        </Button>
      </div>
    )
  }
  if (state.phase === 'not-applied') {
    return (
      <div className={cn('flex flex-wrap items-center gap-2 text-sm', className)}>
        <p role="alert">{NOT_APPLIED}</p>
        <Button size="md" onClick={onResubmit}>
          {state.resubmitLabel ?? 'Resubmit'}
        </Button>
        {onDismiss && (
          <Button size="md" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className={cn('flex flex-wrap items-center gap-2 text-sm', className)}>
      <p role="alert">{state.phase === 'check-failed' ? CHECK_FAILED : TIMEOUT_UNKNOWN}</p>
      <Button size="md" onClick={onTryAgain}>
        Try again
      </Button>
    </div>
  )
}
