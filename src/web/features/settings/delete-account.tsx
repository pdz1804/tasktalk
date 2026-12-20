import { CircleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { deleteAccountInputSchema } from '../../../shared/auth.ts'
import { Button } from '../../components/ui/button.tsx'
import { ApiError, apiFetch } from '../../lib/api.ts'
import { isTimeout, messageOf } from './errors.ts'
import { FormField } from './field.tsx'
import { SettingsSection } from './section.tsx'
import { useAccountExit } from './use-account.ts'

type Field = 'email' | 'currentPassword'

const UNKNOWN = 'The request took too long. We do not know whether your account was deleted.'

export function DeleteAccountSection() {
  const { leave, checkSession } = useAccountExit()
  const [values, setValues] = useState({ email: '', currentPassword: '' })
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [formError, setFormError] = useState<string | undefined>()
  const [notice, setNotice] = useState<string | undefined>()
  const [unknownOutcome, setUnknownOutcome] = useState(false)
  const [sending, setSending] = useState(false)
  const [checking, setChecking] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  // Puts the cursor on the first field that needs fixing. Typing only removes messages, so it
  // never moves focus.
  const [refused, setRefused] = useState<Partial<Record<Field, string>> | null>(null)
  useEffect(() => {
    if (!refused) return
    const target = refused.email ? emailRef : passwordRef
    target.current?.focus()
  }, [refused])

  function refuse(next: Partial<Record<Field, string>>) {
    setErrors(next)
    setRefused(next)
  }

  function change(name: Field, value: string) {
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
    setNotice(undefined)
    if (!unknownOutcome) setFormError(undefined)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending || unknownOutcome) return
    setNotice(undefined)
    const parsed = deleteAccountInputSchema.safeParse(values)
    if (!parsed.success) {
      const next: Partial<Record<Field, string>> = {}
      for (const issue of parsed.error.issues) {
        const name = issue.path[0]
        if (name === 'email' || name === 'currentPassword') next[name] ??= issue.message
      }
      refuse(next)
      setFormError(undefined)
      return
    }
    setErrors({})
    setFormError(undefined)
    setSending(true)
    try {
      await apiFetch('/auth/account/delete', { method: 'POST', json: parsed.data })
    } catch (error) {
      setSending(false)
      if (isTimeout(error)) {
        setUnknownOutcome(true)
        setFormError(`${UNKNOWN} Try again to check your session first.`)
        return
      }
      if (error instanceof ApiError && error.fields) {
        const next: Partial<Record<Field, string>> = {}
        for (const [name, message] of Object.entries(error.fields)) {
          if (name === 'email' || name === 'currentPassword') next[name] = message
        }
        if (Object.keys(next).length > 0) {
          refuse(next)
          return
        }
      }
      setFormError(messageOf(error))
      return
    }
    await leave()
  }

  async function retry() {
    if (checking) return
    setChecking(true)
    try {
      let alive: boolean
      try {
        alive = await checkSession()
      } catch {
        setFormError(`${UNKNOWN} Could not check your session. Try again.`)
        return
      }
      if (!alive) return
      setUnknownOutcome(false)
      setFormError(undefined)
      setNotice('Your account still exists. Submit again if you still want to delete it.')
    } finally {
      setChecking(false)
    }
  }

  return (
    <SettingsSection
      id="delete-account-heading"
      title="Delete account"
      description="Type your account email and current password to permanently remove your account and all of your tasks, projects and labels."
    >
      <form
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex max-w-md flex-col gap-4"
      >
        {formError && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-control border border-danger bg-danger-soft px-3 py-2 text-danger"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {formError}
          </p>
        )}
        {unknownOutcome && (
          <Button
            type="button"
            variant="secondary"
            disabled={checking}
            className="self-start"
            onClick={() => void retry()}
          >
            {checking ? 'Checking…' : 'Try again'}
          </Button>
        )}
        <FormField
          ref={emailRef}
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          value={values.email}
          error={errors.email}
          onChange={(event) => change('email', event.target.value)}
        />
        <FormField
          ref={passwordRef}
          label="Current password"
          type="password"
          name="currentPassword"
          autoComplete="current-password"
          value={values.currentPassword}
          error={errors.currentPassword}
          onChange={(event) => change('currentPassword', event.target.value)}
        />
        <Button
          type="submit"
          variant="danger"
          disabled={sending || unknownOutcome || checking}
          className="self-start"
        >
          {sending ? 'Deleting account…' : 'Delete account'}
        </Button>
        {notice && (
          <p role="status" className="text-fg-muted">
            {notice}
          </p>
        )}
      </form>
    </SettingsSection>
  )
}
