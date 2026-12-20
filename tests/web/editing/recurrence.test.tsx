import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { RecurrenceRule } from '../../../src/shared/recurrence.ts'
import { expectPieceAccessible, stubMatchMedia } from '../foundation/helpers.tsx'
import { setUp, setUpBrowser, subtask, task } from './helpers.tsx'

setUpBrowser()

type Setup = ReturnType<typeof setUp>

const create = { kind: 'task', mode: 'create' } as const
const edit = { kind: 'task', mode: 'edit', taskId: 't1' } as const
const created = () => Response.json(task, { status: 201 })
const repeat = () => screen.getByRole('combobox', { name: 'Repeat' })
const box = (name: string) => screen.getByRole('textbox', { name })
const button = (name: string) => screen.getByRole('button', { name })
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

async function chooseRepeat(t: Setup, option: string) {
  await t.user.click(repeat())
  await t.user.click(await screen.findByRole('option', { name: option }))
}

async function openEditWith(rule: RecurrenceRule | null) {
  const current = { ...task, recurrence: rule }
  const t = setUp({
    'GET /api/tasks/t1': () => Response.json(current),
    'PATCH /api/tasks/t1': () => Response.json({ ...current, dueDate: null, recurrence: null }),
  })
  await t.open(edit)
  await screen.findByRole('textbox', { name: 'Title' })
  return t
}

describe('task repeat rules', () => {
  it('keeps the repeat list off until there is a due date', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)

    expect(repeat()).toBeDisabled()
    expect(repeat()).toHaveTextContent('Does not repeat')
    expect(screen.getByText(/Clearing the due date removes the repeat rule/)).toBeInTheDocument()

    await t.user.type(box('Title'), 'Water plants')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-07')

    expect(repeat()).toBeEnabled()
  })

  it('sends a daily rule', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Water plants')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-07')
    await chooseRepeat(t, 'Daily')
    await t.user.click(button('Add task'))

    await closed()
    expect(t.sent('POST')[0]?.body).toMatchObject({
      dueDate: '2026-03-07',
      recurrence: { kind: 'daily' },
    })
  })

  it('sends a weekdays rule', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Stand up')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-09')
    await chooseRepeat(t, 'Weekdays')
    await t.user.click(button('Add task'))

    await closed()
    expect(t.sent('POST')[0]?.body).toMatchObject({
      recurrence: { kind: 'weekdays' },
    })
  })

  it('sends a weekly rule on the chosen days in weekday order', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Take out bins')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-09')
    await chooseRepeat(t, 'Weekly')

    const weekdays = screen.getByRole('group', { name: 'Repeat on' })
    expect(weekdays).toBeInTheDocument()
    await t.user.click(screen.getByRole('checkbox', { name: 'Wednesday' }))
    await t.user.click(screen.getByRole('checkbox', { name: 'Monday' }))
    await t.user.click(button('Add task'))

    await closed()
    expect(t.sent('POST')[0]?.body).toMatchObject({
      recurrence: { kind: 'weekly', weekdays: [1, 3] },
    })
  })

  it('sends a monthly rule on day 31 and says months use their last day', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Pay rent')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-31')
    await chooseRepeat(t, 'Monthly')
    await t.user.type(screen.getByLabelText('Day of month'), '31')

    expect(
      screen.getByText("Days past the end of a month use that month's last day."),
    ).toBeInTheDocument()
    await t.user.click(button('Add task'))

    await closed()
    expect(t.sent('POST')[0]?.body).toMatchObject({
      recurrence: { kind: 'monthly', day: 31 },
    })
  })

  it('sends an every-N-days rule', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Water plants')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-07')
    await chooseRepeat(t, 'Every N days')
    await t.user.type(screen.getByLabelText('Number of days'), '10')
    await t.user.click(button('Add task'))

    await closed()
    expect(t.sent('POST')[0]?.body).toMatchObject({
      recurrence: { kind: 'interval', days: 10 },
    })
  })

  it('clears the rule when the due date is cleared, and says so', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Water plants')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-07')
    await chooseRepeat(t, 'Daily')

    await t.user.click(button('Clear due date'))

    expect(repeat()).toBeDisabled()
    expect(repeat()).toHaveTextContent('Does not repeat')
    expect(screen.getByText(/Clearing the due date removes the repeat rule/)).toBeInTheDocument()

    // Choosing a new due date later does not bring the removed rule back.
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-08')
    expect(repeat()).toBeEnabled()
    expect(repeat()).toHaveTextContent('Does not repeat')
    await t.user.click(button('Add task'))

    await closed()
    const body = t.sent('POST')[0]?.body as Record<string, unknown>
    expect(body.dueDate).toBe('2026-03-08')
    expect(body).not.toHaveProperty('recurrence')
  })

  it('also clears an existing rule when the due date is cleared in edit', async () => {
    const t = await openEditWith({ kind: 'daily' })

    expect(repeat()).toHaveTextContent('Daily')
    await t.user.click(button('Clear due date'))
    expect(repeat()).toBeDisabled()
    expect(repeat()).toHaveTextContent('Does not repeat')
    await t.user.click(button('Save'))

    await closed()
    expect(t.sent('PATCH')[0]?.body).toEqual({ dueDate: null, recurrence: null })
  })

  it('stops repeating while keeping the due date', async () => {
    const t = await openEditWith({ kind: 'daily' })

    await chooseRepeat(t, 'Does not repeat')
    await t.user.click(button('Save'))

    await closed()
    expect(t.sent('PATCH')[0]?.body).toEqual({ recurrence: null })
  })

  it('shows an existing weekly rule with its days chosen', async () => {
    await openEditWith({ kind: 'weekly', weekdays: [1, 5] })

    expect(repeat()).toHaveTextContent('Weekly')
    expect(screen.getByRole('checkbox', { name: 'Monday' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Friday' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Tuesday' })).not.toBeChecked()
  })

  it('shows an existing monthly rule and its day', async () => {
    await openEditWith({ kind: 'monthly', day: 15 })

    expect(repeat()).toHaveTextContent('Monthly')
    expect(screen.getByLabelText('Day of month')).toHaveValue(15)
  })

  it('shows an existing interval rule and its days', async () => {
    await openEditWith({ kind: 'interval', days: 35 })

    expect(repeat()).toHaveTextContent('Every N days')
    expect(screen.getByLabelText('Number of days')).toHaveValue(35)
  })

  it('keeps typed values when a repeat rule is invalid and sends nothing', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Water plants')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-07')

    await chooseRepeat(t, 'Weekly')
    await t.user.click(button('Add task'))

    expect(repeat()).toHaveAccessibleDescription('Choose at least one weekday.')
    expect(box('Title')).toHaveValue('Water plants')
    expect(t.sent('POST')).toEqual([])

    await chooseRepeat(t, 'Monthly')
    const day = screen.getByLabelText('Day of month')
    await t.user.type(day, '32')
    await t.user.click(button('Add task'))

    expect(day).toHaveAttribute('aria-invalid', 'true')
    expect(day).toHaveAccessibleDescription('Choose a day from 1 to 31.')
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a day from 1 to 31.')
    expect(t.sent('POST')).toEqual([])
  })

  it('clears a repeat error when the repeat kind changes', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Water plants')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-07')
    await chooseRepeat(t, 'Weekly')
    await t.user.click(button('Add task'))

    expect(repeat()).toHaveAccessibleDescription('Choose at least one weekday.')

    await chooseRepeat(t, 'Daily')

    expect(repeat()).not.toHaveAccessibleDescription('Choose at least one weekday.')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('refuses an interval outside 1 to 365 days', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open(create)
    await t.user.type(box('Title'), 'Water plants')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-07')
    await chooseRepeat(t, 'Every N days')
    const days = screen.getByLabelText('Number of days')
    await t.user.type(days, '366')
    await t.user.click(button('Add task'))

    expect(days).toHaveAttribute('aria-invalid', 'true')
    expect(days).toHaveAccessibleDescription('Choose from 1 to 365 days.')
    expect(screen.getByRole('alert')).toHaveTextContent('Choose from 1 to 365 days.')
    expect(t.sent('POST')).toEqual([])
  })

  it.each([false, true])(
    'has no accessibility violations with repeat controls and checklist items (dark: %s)',
    async (dark) => {
      stubMatchMedia({ width: 1280, dark })
      const current = { ...task, recurrence: { kind: 'weekly' as const, weekdays: [1, 3, 5] } }
      const t = setUp({
        'GET /api/tasks/t1': () => Response.json(current),
        'GET /api/tasks/t1/subtasks': () =>
          Response.json([subtask({ id: 's1', title: 'Buy stamps' })]),
      })
      const dialog = await t.open(edit)
      await screen.findByRole('checkbox', { name: 'Buy stamps' })

      await expectPieceAccessible(dialog)
    },
  )
})
