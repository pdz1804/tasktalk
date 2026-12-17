import { Plus, X } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '../../components/ui/button.tsx'
import { Input } from '../../components/ui/input.tsx'
import { Field } from './field.tsx'
import { sameName } from './labels.ts'

interface LabelFieldProps {
  chosen: readonly string[]
  /** The person's labels, offered so a name is not typed twice. */
  existing: readonly string[]
  draft: string
  error: string | undefined
  onDraftChange: (draft: string) => void
  onAdd: (name: string) => void
  onRemove: (name: string) => void
}

export function LabelField({
  chosen,
  existing,
  draft,
  error,
  onDraftChange,
  onAdd,
  onRemove,
}: LabelFieldProps) {
  // A pressed label button disappears, so focus goes to the box instead of getting lost.
  const input = useRef<HTMLInputElement>(null)
  const offered = existing.filter((name) => !chosen.some((taken) => sameName(taken, name)))

  return (
    <Field label="Labels" error={error}>
      {(control) => (
        <>
          {chosen.length > 0 && (
            <ul aria-label="Labels on this task" className="flex flex-wrap gap-1">
              {chosen.map((name) => (
                <li key={name} className="max-w-full min-w-0">
                  <Button
                    aria-label={`Remove label ${name}`}
                    className="max-w-full bg-accent-soft"
                    onClick={() => {
                      onRemove(name)
                      input.current?.focus()
                    }}
                  >
                    <span className="truncate">{name}</span>
                    <X className="size-3.5" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input
              {...control}
              ref={input}
              value={draft}
              autoComplete="off"
              placeholder="New label"
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                onAdd(draft)
              }}
            />
            <Button onClick={() => onAdd(draft)}>Add</Button>
          </div>
          {offered.length > 0 && (
            <ul
              aria-label="Your other labels"
              className="flex max-h-24 flex-wrap gap-1 overflow-y-auto p-1"
            >
              {offered.map((name) => (
                <li key={name} className="max-w-full min-w-0">
                  <Button
                    variant="ghost"
                    className="max-w-full border border-line"
                    aria-label={`Add label ${name}`}
                    onClick={() => {
                      onAdd(name)
                      input.current?.focus()
                    }}
                  >
                    <Plus className="size-3.5" aria-hidden />
                    <span className="truncate">{name}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Field>
  )
}
