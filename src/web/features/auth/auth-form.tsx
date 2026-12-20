import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '../../components/ui/button.tsx'
import { ApiError, apiFetch } from '../../lib/api.ts'
import { invalidateMe } from '../../lib/query.ts'
import { FormField } from './form-field.tsx'
import { inputFailure, requestFailure } from './failures.ts'
import type { Failure, FieldName } from './failures.ts'
import { screens } from './screens.ts'
import type { AuthMode } from './screens.ts'

const noFailure: Failure = { fields: {} }
const UNKNOWN = 'The request took too long. We do not know whether it worked.'

export function AuthForm({ mode }: { mode: AuthMode }) {
  const screen = screens[mode]
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [values, setValues] = useState({ email: '', password: '' })
  const [failure, setFailure] = useState<Failure>(noFailure)
  const [sending, setSending] = useState(false)
  const [unknownOutcome, setUnknownOutcome] = useState(false)
  const [checking, setChecking] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  // Puts the cursor where the person has to act. A message about the whole form goes to the
  // password, which is what gets retyped. Typing only removes messages, so it never moves focus.
  const [refused, setRefused] = useState<Failure | null>(null)
  useEffect(() => {
    if (!refused) return
    const target = refused.fields.email ? emailRef : passwordRef
    target.current?.focus()
  }, [refused])

  function refuse(next: Failure) {
    setFailure(next)
    setRefused(next)
  }

  function change(name: FieldName, value: string) {
    setValues((current) => ({ ...current, [name]: value }))
    setFailure((current) => ({ ...current, fields: { ...current.fields, [name]: undefined } }))
  }

  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending || unknownOutcome || checking) return
    // Set before the schema arrives, so a second press cannot send the form twice.
    setSending(true)
    let schema
    try {
      schema = await screen.loadSchema()
    } catch (error) {
      setSending(false)
      return refuse(requestFailure(error))
    }
    // The person may have left while the schema was loading: then nothing is sent.
    if (!mounted.current) return
    const parsed = schema.safeParse(values)
    if (!parsed.success) {
      setSending(false)
      return refuse(inputFailure(parsed.error))
    }

    setFailure(noFailure)
    try {
      await apiFetch(screen.endpoint, { method: 'POST', json: parsed.data })
    } catch (error) {
      setSending(false)
      if (error instanceof ApiError && error.code === 'TIMEOUT') {
        setUnknownOutcome(true)
        return refuse({
          fields: {},
          form: `${UNKNOWN} Try again to check before submitting the form again.`,
        })
      }
      return refuse(requestFailure(error))
    }
    // The guard on `/` must see the new session, not the cached "not signed in" answer.
    await invalidateMe(queryClient)
    await navigate('/', { replace: true })
  }

  async function checkAccount() {
    if (checking) return
    setChecking(true)
    try {
      await apiFetch('/me')
    } catch (error) {
      setChecking(false)
      if (error instanceof ApiError && error.status === 401) {
        setUnknownOutcome(false)
        setFailure({
          fields: {},
          form: 'You are not signed in yet. Submit the form again to retry.',
        })
        return
      }
      setFailure((current) => ({
        ...current,
        form: `${UNKNOWN} Could not check your account. Try again.`,
      }))
      return
    }
    setChecking(false)
    await invalidateMe(queryClient)
    await navigate('/', { replace: true })
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="mt-6 flex flex-col gap-4">
      {failure.form && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-control border border-danger bg-danger-soft px-3 py-2 text-danger"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {failure.form}
        </p>
      )}
      {unknownOutcome && (
        <Button
          type="button"
          variant="secondary"
          disabled={checking}
          className="w-full"
          onClick={() => void checkAccount()}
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
        error={failure.fields.email}
        onChange={(event) => change('email', event.target.value)}
      />
      <FormField
        ref={passwordRef}
        label="Password"
        type="password"
        name="password"
        autoComplete={screen.passwordAutoComplete}
        hint={screen.passwordHint}
        value={values.password}
        error={failure.fields.password}
        onChange={(event) => change('password', event.target.value)}
      />
      <Button
        type="submit"
        variant="primary"
        disabled={sending || unknownOutcome || checking}
        className="mt-1 w-full"
      >
        {sending ? screen.submitting : screen.submit}
      </Button>
    </form>
  )
}
