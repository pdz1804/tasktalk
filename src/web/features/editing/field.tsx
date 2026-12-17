import { useId } from 'react'
import type { ReactNode } from 'react'

interface ControlProps {
  id: string
  'aria-invalid': boolean
  'aria-describedby': string | undefined
}

/** A labelled control with its error right under it. */
export function Field({
  label,
  error,
  children,
}: {
  label: string
  error: string | undefined
  children: (control: ControlProps) => ReactNode
}) {
  const id = useId()
  const errorId = `${id}-error`
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="font-display text-[0.95rem] text-fg-muted italic">
        {label}
      </label>
      {children({
        id,
        'aria-invalid': error !== undefined,
        'aria-describedby': error === undefined ? undefined : errorId,
      })}
      {error !== undefined && (
        <p id={errorId} role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export function FormError({ message }: { message: string | undefined }) {
  return message === undefined ? null : (
    <p role="alert" className="text-danger">
      {message}
    </p>
  )
}
