import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { signInInputSchema, signUpInputSchema } from '../../src/shared/auth.ts'
import {
  completeTaskToolInputSchema,
  deleteTaskToolInputSchema,
  listProjectsToolInputSchema,
  createTaskToolInputSchema,
  listTasksToolInputSchema,
  updateTaskToolInputSchema,
} from '../../src/shared/chat-tools.ts'
import { createLabelInputSchema } from '../../src/shared/labels.ts'
import { createProjectInputSchema } from '../../src/shared/projects.ts'
import {
  createTaskInputSchema,
  dateSchema,
  listTasksQuerySchema,
  priorities,
  priorityRank,
  taskCountsQuerySchema,
  updateTaskInputSchema,
} from '../../src/shared/tasks.ts'

const fieldOf = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'))

describe('sign-up and sign-in input', () => {
  const valid = { email: 'Pat@Example.com ', password: 'long enough' }

  it('lower-cases and trims the address', () => {
    expect(signUpInputSchema.parse(valid)).toEqual({
      email: 'pat@example.com',
      password: 'long enough',
    })
  })

  it.each([
    ['not an address', { ...valid, email: 'not-an-address' }, 'email'],
    ['an empty address', { ...valid, email: '' }, 'email'],
    [
      'an address of 255 characters',
      { ...valid, email: `${'a'.repeat(246)}@example.com` },
      'email',
    ],
    ['a password of 7 characters', { ...valid, password: '1234567' }, 'password'],
    ['a password of 129 characters', { ...valid, password: 'x'.repeat(129) }, 'password'],
  ])('refuses %s and names the field', (_name, input, field) => {
    const result = signUpInputSchema.safeParse(input)
    expect(result.success).toBe(false)
    expect(fieldOf(result)).toContain(field)
  })

  it('takes a password of exactly 8 and of exactly 128 characters', () => {
    expect(signUpInputSchema.safeParse({ ...valid, password: '12345678' }).success).toBe(true)
    expect(signUpInputSchema.safeParse({ ...valid, password: 'x'.repeat(128) }).success).toBe(true)
  })

  it('does not apply the length rule of a new password when signing in', () => {
    expect(signInInputSchema.safeParse({ email: 'pat@example.com', password: 'x' }).success).toBe(
      true,
    )
    expect(signInInputSchema.safeParse({ email: 'pat@example.com', password: '' }).success).toBe(
      false,
    )
  })
})

describe('project and label names', () => {
  it.each(['', '   ', 'x'.repeat(61)])('refuses the project name %j', (name) => {
    expect(createProjectInputSchema.safeParse({ name }).success).toBe(false)
  })

  it('trims a project name and accepts 60 characters', () => {
    expect(createProjectInputSchema.parse({ name: ' Home ' }).name).toBe('Home')
    expect(createProjectInputSchema.safeParse({ name: 'x'.repeat(60) }).success).toBe(true)
  })

  it.each(['', '  ', 'x'.repeat(31)])('refuses the label name %j', (name) => {
    expect(createLabelInputSchema.safeParse({ name }).success).toBe(false)
  })
})

describe('dates and priorities', () => {
  it.each([
    '2026-02-30',
    'tomorrow',
    '2026-1-1',
    '',
    '2026-13-01',
    '0000-01-01',
    '1899-12-31',
    '2101-01-01',
  ])('refuses the date %j', (day) => {
    expect(dateSchema.safeParse(day).success).toBe(false)
  })

  it('accepts the first and last years allowed', () => {
    expect(dateSchema.safeParse('1900-01-01').success).toBe(true)
    expect(dateSchema.safeParse('2100-12-31').success).toBe(true)
  })

  it('accepts a real day, a leap day included', () => {
    expect(dateSchema.safeParse('2028-02-29').success).toBe(true)
  })

  it('ranks priorities from low to urgent', () => {
    expect(priorities.map(priorityRank)).toEqual([0, 1, 2, 3])
  })
})

describe('task input', () => {
  it('defaults the priority to medium and strips unknown fields such as a user id', () => {
    const parsed = createTaskInputSchema.parse({ title: ' Pay rent ', userId: 'someone-else' })
    expect(parsed).toEqual({ title: 'Pay rent', priority: 'medium' })
  })

  it.each([
    ['an empty title', { title: '' }, 'title'],
    ['a blank title', { title: '   ' }, 'title'],
    ['a title of 201 characters', { title: 'x'.repeat(201) }, 'title'],
    ['notes of 2001 characters', { title: 'a', notes: 'x'.repeat(2001) }, 'notes'],
    ['a priority of critical', { title: 'a', priority: 'critical' }, 'priority'],
    ['a date of 2026-02-30', { title: 'a', dueDate: '2026-02-30' }, 'dueDate'],
    ['a date of tomorrow', { title: 'a', dueDate: 'tomorrow' }, 'dueDate'],
    ['a date of 2026-1-1', { title: 'a', dueDate: '2026-1-1' }, 'dueDate'],
    ['six labels', { title: 'a', labels: ['a', 'b', 'c', 'd', 'e', 'f'] }, 'labels'],
    ['a label of 31 characters', { title: 'a', labels: ['x'.repeat(31)] }, 'labels.0'],
  ])('refuses %s and names the field', (_name, input, field) => {
    const result = createTaskInputSchema.safeParse(input)
    expect(result.success).toBe(false)
    expect(fieldOf(result)).toContain(field)
  })

  it('takes the limits themselves: 200, 2000, five labels of 30', () => {
    const result = createTaskInputSchema.safeParse({
      title: 'x'.repeat(200),
      notes: 'x'.repeat(2000),
      labels: Array.from({ length: 5 }, (_, index) => String(index).repeat(30)),
    })
    expect(result.success).toBe(true)
  })

  it('refuses an update that changes nothing, and lets null clear a field', () => {
    expect(updateTaskInputSchema.safeParse({}).success).toBe(false)
    expect(updateTaskInputSchema.safeParse({ title: undefined }).success).toBe(false)
    expect(updateTaskInputSchema.parse({ dueDate: null, notes: null })).toEqual({
      dueDate: null,
      notes: null,
    })
  })
})

describe('list query', () => {
  const today = '2026-12-16'

  it('defaults the status to open', () => {
    expect(listTasksQuerySchema.parse({ today }).status).toBe('open')
  })

  it.each([
    ['an unknown view', { today, view: 'someday' }, 'view'],
    ['a project view with no project', { today, view: 'project' }, 'projectId'],
    ['a label view with no label', { today, view: 'label' }, 'label'],
    ['a status of maybe', { today, status: 'maybe' }, 'status'],
    ['a search over 100 characters', { today, q: 'x'.repeat(101) }, 'q'],
    ['no today', {}, 'today'],
    ['a malformed today', { today: '16/12/2026' }, 'today'],
    ['a limit of 0', { today, limit: '0' }, 'limit'],
  ])('refuses %s and names the field', (_name, input, field) => {
    const result = listTasksQuerySchema.safeParse(input)
    expect(result.success).toBe(false)
    expect(fieldOf(result)).toContain(field)
  })

  it('turns a limit written in a query string into a number', () => {
    expect(listTasksQuerySchema.parse({ today, limit: '25' }).limit).toBe(25)
  })

  it('needs a valid today for the counts too', () => {
    expect(taskCountsQuerySchema.safeParse({}).success).toBe(false)
    expect(taskCountsQuerySchema.safeParse({ today: 'soon' }).success).toBe(false)
    expect(taskCountsQuerySchema.safeParse({ today }).success).toBe(true)
  })
})

describe('chat tool inputs', () => {
  it('has no place for a user id: it is dropped', () => {
    const parsed = createTaskToolInputSchema.parse({ title: 'a', userId: 'x' })
    expect(parsed).not.toHaveProperty('userId')
    expect(completeTaskToolInputSchema.parse({ id: 't1', userId: 'x' })).toEqual({
      id: 't1',
      done: true,
    })
  })

  it('refuses an update with an id only, and an invalid priority', () => {
    expect(updateTaskToolInputSchema.safeParse({ id: 't1' }).success).toBe(false)
    expect(updateTaskToolInputSchema.safeParse({ id: 't1', priority: 'asap' }).success).toBe(false)
    expect(updateTaskToolInputSchema.safeParse({ id: 't1', title: 'New' }).success).toBe(true)
  })

  it('defaults the list to open tasks, 20 of them, and caps the limit at 50', () => {
    const parsed = listTasksToolInputSchema.parse({})
    expect(parsed).toMatchObject({ status: 'open', limit: 20 })
    expect(listTasksToolInputSchema.safeParse({ limit: 51 }).success).toBe(false)
    expect(listTasksToolInputSchema.safeParse({ search: 'x'.repeat(101) }).success).toBe(false)
  })
})

describe('chat tool inputs as JSON Schema', () => {
  // The AI SDK turns each input schema into JSON Schema for the model; a shape that cannot be
  // written that way would fail only when the chat starts.
  it.each([
    ['listProjects', listProjectsToolInputSchema],
    ['listTasks', listTasksToolInputSchema],
    ['createTask', createTaskToolInputSchema],
    ['updateTask', updateTaskToolInputSchema],
    ['completeTask', completeTaskToolInputSchema],
    ['deleteTask', deleteTaskToolInputSchema],
  ])('%s converts', (_name, schema) => {
    const json = z.toJSONSchema(schema, { io: 'input' })
    expect(json.type).toBe('object')
  })
})
