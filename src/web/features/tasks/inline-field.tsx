import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Input } from '../../components/ui/input.tsx'
import { cn } from '../../lib/cn.ts'

interface InlineFieldProps {
  type: 'text' | 'date'
  /** The stored value; an empty string for none. */
  value: string
  /** Names the input while it is open. */
  label: string
  /** Names the button that opens it; keep the visible text in it. */
  buttonLabel: string
  children: ReactNode
  className?: string
  maxLength?: number
  /** A message when the text cannot be sent at all. */
  check: (draft: string) => string | undefined
  /** Sends the change; resolves with the message when it was refused. */
  save: (draft: string) => Promise<string | undefined>
}

/**
 * A value that turns into an input when picked. Enter or leaving the field saves, Escape cancels.
 * A refused save leaves the field open with what was typed; the stored value does not change.
 */
export function InlineField({
  type,
  value,
  label,
  buttonLabel,
  children,
  className,
  maxLength,
  check,
  save,
}: InlineFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const busy = useRef(false)
  // What the input started from. The stored value can change while it is open.
  const opened = useRef(value)
  const giveFocusBack = useRef(false)
  const errorId = useId()
  const editing = draft !== null

  useEffect(() => {
    if (editing) input.current?.focus()
    else if (giveFocusBack.current) {
      giveFocusBack.current = false
      button.current?.focus()
    }
  }, [editing])

  const close = () => {
    setDraft(null)
    setError(undefined)
  }

  const commit = async (byKeyboard: boolean) => {
    if (draft === null || busy.current) return
    // A date typed only in part reads as empty, which must not clear the stored date.
    const problem = input.current?.validity.badInput ? 'Enter a complete date.' : check(draft)
    if (problem) return setError(problem)
    if (draft !== opened.current) {
      busy.current = true
      setSaving(true)
      const refused = await save(draft)
      busy.current = false
      setSaving(false)
      if (refused) return setError(refused)
    }
    giveFocusBack.current = byKeyboard && document.activeElement === input.current
    close()
  }

  if (draft === null) {
    return (
      <button
        ref={button}
        type="button"
        aria-label={buttonLabel}
        onClick={() => {
          opened.current = value
          setDraft(value)
        }}
        className={cn(
          'min-h-10 min-w-10 rounded-sm px-1 text-left hover:bg-hover md:min-h-8',
          className,
        )}
      >
        {children}
      </button>
    )
  }

  return (
    <span className={cn('flex min-w-0 flex-col', type === 'text' && 'w-full')}>
      <Input
        ref={input}
        type={type}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        readOnly={saving}
        maxLength={maxLength}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value)
          setError(undefined)
        }}
        onBlur={() => void commit(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit(true)
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            giveFocusBack.current = true
            close()
          }
        }}
      />
      {error && (
        <span id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  )
}
