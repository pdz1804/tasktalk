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
  drawing,
}: MessageProps & { heading?: 'h1' | 'h2'; drawing?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      {drawing}
      <Heading className="font-display text-xl font-medium">{title}</Heading>
      {description && <p className="max-w-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

/** A sheet of paper with a tick on it. Decoration only: the words say what is going on. */
function Drawing() {
  return (
    <svg className="mb-2 h-[110px] w-40" viewBox="0 0 160 110" aria-hidden focusable="false">
      <ellipse className="fill-hover" cx="80" cy="98" rx="58" ry="7" />
      <rect
        className="fill-raised stroke-control stroke-2"
        x="42"
        y="14"
        width="76"
        height="82"
        rx="3"
      />
      <path
        className="fill-none stroke-control stroke-[3]"
        strokeLinecap="round"
        d="M56 36h48M56 52h48M56 68h28"
      />
      <circle className="fill-accent" cx="112" cy="76" r="18" />
      <path
        className="fill-none stroke-accent-fg stroke-4"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M104 76l6 6 11-12"
      />
    </svg>
  )
}

/** Nothing here yet, with a next step when there is one. */
export function EmptyState(props: MessageProps & { heading?: 'h1' | 'h2' }) {
  return <Message {...props} drawing={<Drawing />} />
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
