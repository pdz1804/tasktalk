import { X } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'
import { dialogBus } from '../../lib/dialog-bus.ts'
import { Button } from './button.tsx'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

interface DialogContentProps extends Omit<ComponentProps<typeof DialogPrimitive.Content>, 'title'> {
  /** Every dialog has a name; it is also what a screen reader announces on open. */
  title: ReactNode
  description?: ReactNode
}

/** A centred modal that traps focus, closes with Escape and gives focus back to what opened it. */
export function DialogContent(props: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlayAndContent {...props} />
    </DialogPrimitive.Portal>
  )
}

// Mounts only while the dialog is open, which is when the bus's opener is the right thing to keep.
function DialogOverlayAndContent({
  title,
  description,
  className,
  children,
  onCloseAutoFocus,
  ...props
}: DialogContentProps) {
  // A dialog opened through the dialog bus has no trigger for Radix to give focus back to, so the
  // bus's opener (what had focus at the request) is remembered when the dialog mounts.
  const [opener] = useState(() => dialogBus.opener())
  return (
    <>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim" />
      <DialogPrimitive.Content
        className={cn(
          'fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-panel border border-fg bg-raised p-5 text-fg shadow-sheet',
          // Scaling the dialog would shrink its 40 px touch targets as it opens.
          'motion-safe:animate-rise motion-safe:md:animate-lay',
          className,
        )}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          if (dialogBus.consumeSkipFocusReturn()) {
            event.preventDefault()
            return
          }
          if (!event.defaultPrevented && opener instanceof HTMLElement && opener.isConnected) {
            event.preventDefault()
            opener.focus()
          }
        }}
        {...(description === undefined ? { 'aria-describedby': undefined } : {})}
        {...props}
      >
        <DialogPrimitive.Title className="pr-10 font-display text-[1.35rem] leading-tight font-medium italic">
          {title}
        </DialogPrimitive.Title>
        {description !== undefined && (
          <DialogPrimitive.Description className="mt-1 text-fg-muted">
            {description}
          </DialogPrimitive.Description>
        )}
        <div className="mt-4">{children}</div>
        <DialogPrimitive.Close asChild>
          <Button variant="ghost" size="icon" aria-label="Close" className="absolute top-3 right-3">
            <X className="size-4" aria-hidden />
          </Button>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </>
  )
}
