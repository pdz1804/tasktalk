import { useId } from 'react'
import { recurrenceRuleSchema } from '../../../shared/recurrence.ts'
import type { RecurrenceRule } from '../../../shared/recurrence.ts'
import { Checkbox } from '../../components/ui/checkbox.tsx'
import { Input } from '../../components/ui/input.tsx'
import { Select } from '../../components/ui/select.tsx'
import { Field } from './field.tsx'

export const weekdayNames = [
  { value: 1, name: 'Monday' },
  { value: 2, name: 'Tuesday' },
  { value: 3, name: 'Wednesday' },
  { value: 4, name: 'Thursday' },
  { value: 5, name: 'Friday' },
  { value: 6, name: 'Saturday' },
  { value: 7, name: 'Sunday' },
] as const

export type RepeatKind = 'none' | RecurrenceRule['kind']

export interface RepeatState {
  kind: RepeatKind
  weekdays: number[]
  day: string
  days: string
}

export const repeatOptions = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'interval', label: 'Every N days' },
] as const

export function initialRepeat(rule: RecurrenceRule | null): RepeatState {
  if (!rule) return { kind: 'none', weekdays: [], day: '', days: '' }
  switch (rule.kind) {
    case 'daily':
    case 'weekdays':
      return { kind: rule.kind, weekdays: [], day: '', days: '' }
    case 'weekly':
      return { kind: 'weekly', weekdays: [...rule.weekdays], day: '', days: '' }
    case 'monthly':
      return { kind: 'monthly', weekdays: [], day: String(rule.day), days: '' }
    case 'interval':
      return { kind: 'interval', weekdays: [], day: '', days: String(rule.days) }
  }
}

export const sameRule = (left: RecurrenceRule | null, right: RecurrenceRule | null): boolean => {
  if (left === null || right === null) return left === right
  if (left.kind !== right.kind) return false
  if (left.kind === 'weekly' && right.kind === 'weekly') {
    return left.weekdays.join(',') === right.weekdays.join(',')
  }
  if (left.kind === 'monthly' && right.kind === 'monthly') return left.day === right.day
  if (left.kind === 'interval' && right.kind === 'interval') return left.days === right.days
  return true
}

/** Turns the controls into a shared recurrence rule, or says what to fix first. */
export function buildRule(state: RepeatState): { rule: RecurrenceRule | null } | { error: string } {
  if (state.kind === 'none') return { rule: null }
  if (state.kind === 'weekly' && state.weekdays.length === 0) {
    return { error: 'Choose at least one weekday.' }
  }
  let candidate: unknown
  if (state.kind === 'weekly') {
    candidate = { kind: 'weekly', weekdays: state.weekdays }
  } else if (state.kind === 'monthly') {
    if (!/^\d+$/.test(state.day.trim())) return { error: 'Choose a day from 1 to 31.' }
    const day = Number(state.day)
    if (day < 1 || day > 31) return { error: 'Choose a day from 1 to 31.' }
    candidate = { kind: 'monthly', day }
  } else if (state.kind === 'interval') {
    if (!/^\d+$/.test(state.days.trim())) return { error: 'Choose from 1 to 365 days.' }
    const days = Number(state.days)
    if (days < 1 || days > 365) return { error: 'Choose from 1 to 365 days.' }
    candidate = { kind: 'interval', days }
  } else {
    candidate = { kind: state.kind }
  }
  const parsed = recurrenceRuleSchema.safeParse(candidate)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Choose a valid repeat rule.' }
  }
  return { rule: parsed.data }
}

interface RepeatFieldProps {
  state: RepeatState
  onChange: (next: RepeatState) => void
  hasDueDate: boolean
  disabled: boolean
  error: string | undefined
}

export function RepeatField({ state, onChange, hasDueDate, disabled, error }: RepeatFieldProps) {
  const baseId = useId()
  const off = disabled || !hasDueDate
  const weekly = state.kind === 'weekly'
  const monthly = state.kind === 'monthly'
  const interval = state.kind === 'interval'
  const dayErrorId = `${baseId}-day-error`
  const daysErrorId = `${baseId}-days-error`

  return (
    <Field label="Repeat" error={monthly || interval ? undefined : error}>
      {(control) => (
        <div className="flex min-w-0 flex-col gap-2">
          <Select
            {...control}
            disabled={off}
            options={repeatOptions}
            value={state.kind}
            onValueChange={(value) => onChange({ ...state, kind: value as RepeatKind })}
          />
          {!hasDueDate && (
            <p className="text-xs text-fg-muted">
              Add a due date to set a repeat rule. Clearing the due date removes the repeat rule.
            </p>
          )}
          {hasDueDate && (
            <p className="text-xs text-fg-muted">Clearing the due date removes the repeat rule.</p>
          )}
          {weekly && (
            <fieldset disabled={off} className="flex min-w-0 flex-col gap-1">
              <legend className="text-xs text-fg-muted">Repeat on</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {weekdayNames.map((day) => {
                  const id = `${baseId}-${day.value}`
                  const selected = state.weekdays.includes(day.value)
                  return (
                    <span key={day.value} className="flex items-center gap-1.5">
                      <Checkbox
                        id={id}
                        checked={selected}
                        disabled={off}
                        onCheckedChange={(checked) => {
                          const next = checked
                            ? [...state.weekdays, day.value]
                            : state.weekdays.filter((value) => value !== day.value)
                          onChange({
                            ...state,
                            weekdays: next.toSorted((left, right) => left - right),
                          })
                        }}
                      />
                      <label htmlFor={id} className="text-sm">
                        {day.name}
                      </label>
                    </span>
                  )
                })}
              </div>
            </fieldset>
          )}
          {monthly && (
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${baseId}-day`} className="text-xs text-fg-muted">
                Day of month
              </label>
              <Input
                id={`${baseId}-day`}
                type="number"
                min={1}
                max={31}
                inputMode="numeric"
                disabled={off}
                value={state.day}
                aria-invalid={error !== undefined}
                aria-describedby={error === undefined ? undefined : dayErrorId}
                onChange={(event) => onChange({ ...state, day: event.target.value })}
              />
              {error !== undefined && (
                <p id={dayErrorId} role="alert" className="text-danger">
                  {error}
                </p>
              )}
              <p className="text-xs text-fg-muted">
                Days past the end of a month use that month&apos;s last day.
              </p>
            </div>
          )}
          {interval && (
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${baseId}-days`} className="text-xs text-fg-muted">
                Number of days
              </label>
              <Input
                id={`${baseId}-days`}
                type="number"
                min={1}
                max={365}
                inputMode="numeric"
                disabled={off}
                value={state.days}
                aria-invalid={error !== undefined}
                aria-describedby={error === undefined ? undefined : daysErrorId}
                onChange={(event) => onChange({ ...state, days: event.target.value })}
              />
              {error !== undefined && (
                <p id={daysErrorId} role="alert" className="text-danger">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Field>
  )
}
