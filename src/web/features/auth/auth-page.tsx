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
        <p className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
          <span
            aria-hidden
            className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-fg"
          >
            <ListChecks className="size-5" />
          </span>
          TaskTalk
        </p>
        <div className="rounded-xl border border-line bg-raised p-5 shadow-sm sm:p-7">
          <h1 className="text-xl font-semibold tracking-tight">{screen.heading}</h1>
          <p className="mt-1 text-fg-muted">{screen.intro}</p>
          <AuthForm mode={mode} />
        </div>
        <p className="mt-4 flex flex-wrap items-center justify-center gap-x-1 text-fg-muted">
          {screen.switchPrompt}
          <Link
            to={screen.switchTo}
            className="inline-flex min-h-10 items-center rounded-md px-1 font-medium text-accent underline underline-offset-4"
          >
            {screen.switchLabel}
          </Link>
        </p>
      </div>
    </main>
  )
}
