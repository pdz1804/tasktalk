import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '../../components/ui/button.tsx'
import { Dialog, DialogContent } from '../../components/ui/dialog.tsx'
import { toast } from '../../components/ui/toast.tsx'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { invalidateAll } from '../../lib/query.ts'
import { closeRequest, isNotFound } from './close.ts'
import { FormError } from './field.tsx'
import { messageOf } from './form-errors.ts'
import { TimeoutNotice, useTimeoutRetry } from './retry.tsx'
import type { CheckOutcome } from './retry.tsx'
import { useSubmit } from './use-submit.ts'

interface ConfirmDialogBaseProps {
  title: string
  description?: string | undefined
  confirmLabel: string
  destructive?: boolean | undefined
  /** A rejection keeps the question open with its message; on success the caller closes. */
  onConfirm: () => void | Promise<void>
  onCancel: () => void
  /**
   * For a question asked from inside another dialog: give focus back to the control that asked,
   * not to what opened the outer dialog.
   */
  nested?: boolean
  /** Where focus goes on closing, when what opened the dialog is about to leave the page. */
  returnTo?: () => HTMLElement | null
}

type ConfirmDialogProps = ConfirmDialogBaseProps &
  (
    | { check?: undefined; onApplied?: undefined }
    | {
        /**
         * Reads server state after a timed-out write, so Try again can tell whether the action
         * already took effect before offering to send it again.
         */
        check: () => Promise<CheckOutcome>
        /** Finishes the dialog when a timed-out action is found to have been applied after all. */
        onApplied: () => void | Promise<void>
      }
  )

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  destructive,
  onConfirm,
  onCancel,
  check,
  onApplied,
  nested,
  returnTo,
}: ConfirmDialogProps) {
  const { pending, run } = useSubmit()
  const recovery = useTimeoutRetry()
  const [error, setError] = useState<string>()
  const [asker] = useState(() => (nested ? document.activeElement : null))
  const busy = pending || recovery.busy
  const disabled = busy || recovery.active

  const confirm = () =>
    run(async () => {
      setError(undefined)
      try {
        await onConfirm()
      } catch (failure) {
        const plan = {
          check,
          applied: onApplied ?? onCancel,
          resubmit: async () => {
            await onConfirm()
          },
          failed: (failure: unknown) => setError(messageOf(failure)),
        }
        if (recovery.catchWrite(failure, plan)) return
        setError(messageOf(failure))
      }
    })

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent
        title={title}
        // A rule in danger ink marks a question whose answer removes something.
        className={destructive ? 'border-t-4 border-t-danger break-words' : 'break-words'}

        {...(description === undefined ? {} : { description })}
        onCloseAutoFocus={(event) => {
          const target = returnTo?.() ?? asker
          if (target instanceof HTMLElement && target.isConnected) {
            event.preventDefault()
            target.focus()
          }
        }}
      >
        <FormError message={error} />
        <TimeoutNotice
          recovery={recovery}
          resubmitLabel={`${confirmLabel} again`}
          what={destructive ? 'deleted' : 'completed'}
        />
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <Button disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'danger' : 'primary'}
            disabled={disabled}
            onClick={() => void confirm()}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The question another feature asks through the dialog bus, such as deleting a label. */
export function BusConfirmDialog({
  request,
}: {
  request: Extract<DialogRequest, { kind: 'confirm' }>
}) {
  const client = useQueryClient()

  async function confirm() {
    try {
      await request.onConfirm()
    } catch (error) {
      if (!isNotFound(error)) throw error
      // Already gone: asking again would only fail again.
      toast({ title: messageOf(error), variant: 'error' })
    }
    closeRequest(request)
    void invalidateAll(client)
  }

  const shared = {
    title: request.title,
    description: request.description,
    confirmLabel: request.confirmLabel,
    destructive: request.destructive,
    onConfirm: confirm,
    onCancel: () => closeRequest(request),
  }
  const check = request.check
  if (check === undefined) return <ConfirmDialog {...shared} />
  return (
    <ConfirmDialog
      {...shared}
      check={check}
      onApplied={async () => {
        await request.onApplied?.()
        closeRequest(request)
        void invalidateAll(client)
      }}
    />
  )
}
