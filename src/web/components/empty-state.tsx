import type { ReactNode } from 'react'
import { Button } from './ui/button.tsx'

interface MessageProps {
  title: string
  description?: string
  /** The next step, such as a button. */
  action?: ReactNode
}

function Message({
  title,
  description,
  action,
  heading: Heading = 'h2',
}: MessageProps & { heading?: 'h1' | 'h2' }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <Heading className="text-lg font-semibold">{title}</Heading>
      {description && <p className="max-w-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

/** Nothing here yet, with a next step when there is one. */
export function EmptyState(props: MessageProps & { heading?: 'h1' | 'h2' }) {
  return <Message {...props} />
}

/** A failed load: says so plainly and offers to try again. */
export function ErrorState({
  title = 'Something went wrong',
  description,
  onRetry,
}: {
  title?: string
  description?: string
  onRetry: () => void
}) {
  return (
    <div role="alert">
      <Message
        title={title}
        {...(description ? { description } : {})}
        action={
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        }
      />
    </div>
  )
}
