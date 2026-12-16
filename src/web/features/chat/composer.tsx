import { ArrowUp, Square } from 'lucide-react'
import type { KeyboardEvent, RefObject } from 'react'
import { Button } from '../../components/ui/button.tsx'

interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  /** An answer is being received: the button stops it. */
  busy: boolean
  disabled: boolean
  placeholder: string
  inputRef: RefObject<HTMLTextAreaElement | null>
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  busy,
  disabled,
  placeholder,
  inputRef,
}: ComposerProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While an input method is composing (Vietnamese, Japanese), Enter belongs to it.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    onSend()
  }

  return (
    <form
      className="flex shrink-0 items-end gap-2 border-t border-line p-3"
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      <textarea
        ref={inputRef}
        aria-label="Message"
        rows={2}
        maxLength={4000}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="max-h-40 min-w-0 flex-1 resize-none rounded-control border border-control bg-raised px-3 py-2 text-base text-fg disabled:bg-hover disabled:opacity-60 md:text-sm"
      />
      {busy ? (
        // The keys keep React from turning Stop into Send during the click, which would submit.
        <Button key="stop" variant="secondary" size="icon" aria-label="Stop" onClick={onStop}>
          <Square className="size-4" aria-hidden />
        </Button>
      ) : (
        <Button
          key="send"
          type="submit"
          variant="primary"
          size="icon"
          aria-label="Send"
          disabled={disabled || value.trim() === ''}
        >
          <ArrowUp className="size-4" aria-hidden />
        </Button>
      )}
    </form>
  )
}
