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
import { useSubmit } from './use-submit.ts'

interface ConfirmDialogProps {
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
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  destructive,
  onConfirm,
  onCancel,
  nested,
}: ConfirmDialogProps) {
  const { pending, run } = useSubmit()
  const [error, setError] = useState<string>()
  const [asker] = useState(() => (nested ? document.activeElement : null))

  const confirm = () =>
    run(async () => {
      setError(undefined)
      try {
        await onConfirm()
      } catch (failure) {
        setError(messageOf(failure))
      }
    })

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onCancel()}>
      <DialogContent
        title={title}
        className="break-words"

        {...(description === undefined ? {} : { description })}
        onCloseAutoFocus={(event) => {
          if (asker instanceof HTMLElement && asker.isConnected) {
            event.preventDefault()
            asker.focus()
          }
        }}
      >
        <FormError message={error} />
        <div className="mt-3 flex justify-end gap-2">
          <Button disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'danger' : 'primary'}
            disabled={pending}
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

  return (
    <ConfirmDialog
      title={request.title}
      description={request.description}
      confirmLabel={request.confirmLabel}
      destructive={request.destructive}
      onConfirm={confirm}
      onCancel={() => closeRequest(request)}
    />
  )
}
