import { useId } from 'react'
import type { ComponentProps } from 'react'
import { Input } from '../../components/ui/input.tsx'

interface FormFieldProps extends ComponentProps<'input'> {
  label: string
  hint?: string | undefined
  error?: string | undefined
}

/** A labelled input whose hint and error are read out with it. */
export function FormField({ label, hint, error, ...props }: FormFieldProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(' ')
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-display text-base font-medium">
        {label}
      </label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...props}
      />
      {/* Always on the page, so a screen reader announces the message when it appears. The empty
          paragraph takes its own gap back. */}
      <p id={errorId} aria-live="polite" className="text-danger empty:-mt-1.5">
        {error}
      </p>
      {hint && (
        <p id={hintId} className="text-fg-muted">
          {hint}
        </p>
      )}
    </div>
  )
}
