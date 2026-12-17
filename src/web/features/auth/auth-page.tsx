import { ListChecks } from 'lucide-react'
import { Link } from 'react-router'
import { AuthForm } from './auth-form.tsx'
import { screens } from './screens.ts'
import type { AuthMode } from './screens.ts'

/** The frame shared by sign-in and sign-up: brand, heading, form and the way to the other screen. */
export function AuthPage({ mode }: { mode: AuthMode }) {
  const screen = screens[mode]
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="mb-6 flex items-center justify-center gap-2.5 font-display text-2xl font-semibold">
          <span
            aria-hidden
            className="flex size-8 items-center justify-center rounded-full border-[1.5px] border-accent text-accent"
          >
            <ListChecks className="size-4" />
          </span>
          TaskTalk
        </p>
        <div className="animate-lay rounded-panel border border-fg bg-raised p-5 shadow-sheet sm:p-7">
          <h1 className="font-display text-3xl leading-tight font-medium tracking-tight">
            {screen.heading}
          </h1>
          <p className="mt-2 border-b border-fg pb-4 text-fg-muted">{screen.intro}</p>
          <AuthForm mode={mode} />
        </div>
        <p className="mt-6 flex flex-wrap items-center justify-center gap-x-1 text-fg-muted">
          {screen.switchPrompt}
          <Link
            to={screen.switchTo}
            className="inline-flex min-h-10 items-center rounded-control px-1 font-medium text-accent underline underline-offset-4"
          >
            {screen.switchLabel}
          </Link>
        </p>
      </div>
    </main>
  )
}
