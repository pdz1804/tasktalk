import { describe, expect, it } from 'vitest'
import {
  changePasswordInputSchema,
  deleteAccountInputSchema,
  sessionSchema,
} from '../../src/shared/auth.ts'
import {
  createSubtaskInputSchema,
  subtaskSchema,
  updateSubtaskInputSchema,
} from '../../src/shared/subtasks.ts'
import { bulkTaskInputSchema } from '../../src/shared/tasks.ts'

describe('subtask payloads', () => {
  it('trims titles and accepts the length boundaries', () => {
    expect(createSubtaskInputSchema.parse({ title: ' A ' })).toEqual({ title: 'A' })
    expect(createSubtaskInputSchema.safeParse({ title: 'a'.repeat(200) }).success).toBe(true)
  })

  it.each([{ title: ' ' }, { title: 'a'.repeat(201) }, { title: 'One', done: true }])(
    'rejects create %j',
    (payload) => {
      expect(createSubtaskInputSchema.safeParse(payload).success).toBe(false)
    },
  )

  it.each([{ title: 'One' }, { done: false }, { title: 'One', done: true }])(
    'accepts patch %j',
    (payload) => {
      expect(updateSubtaskInputSchema.parse(payload)).toEqual(payload)
    },
  )

  it.each([{}, { title: undefined }, { done: 'true' }, { done: false, position: 1 }])(
    'rejects patch %j',
    (payload) => {
      expect(updateSubtaskInputSchema.safeParse(payload).success).toBe(false)
    },
  )

  it('requires a UUID and positive position on the returned item', () => {
    const item = {
      id: '12341234-1234-4234-8234-123412341234',
      title: 'One',
      done: false,
      position: 1,
    }
    expect(subtaskSchema.parse(item)).toEqual(item)
    expect(subtaskSchema.safeParse({ ...item, position: 0 }).success).toBe(false)
    expect(subtaskSchema.safeParse({ ...item, id: 'wrong' }).success).toBe(false)
  })
})

describe('bulk task payloads', () => {
  const taskIds = ['task-a', 'task-b']

  it.each([
    { action: 'complete', taskIds },
    { action: 'reopen', taskIds },
    { action: 'move', taskIds, projectId: 'project-a' },
    { action: 'setPriority', taskIds, priority: 'urgent' },
    { action: 'setDueDate', taskIds, dueDate: '2028-02-29' },
    { action: 'setDueDate', taskIds, dueDate: null },
    { action: 'delete', taskIds: Array.from({ length: 100 }, (_, index) => `task-${index}`) },
  ])('accepts $action', (payload) => {
    expect(bulkTaskInputSchema.parse(payload)).toEqual(payload)
  })

  it.each([
    { action: 'complete', taskIds: [] },
    { action: 'complete', taskIds: [''] },
    { action: 'complete', taskIds: ['task-a', 'task-a'] },
    { action: 'complete', taskIds: Array.from({ length: 101 }, (_, index) => `task-${index}`) },
    { action: 'complete', taskIds, dueDate: null },
    { action: 'reopen', taskIds, priority: 'low' },
    { action: 'move', taskIds },
    { action: 'move', taskIds, projectId: '' },
    { action: 'setPriority', taskIds, priority: 'critical' },
    { action: 'setDueDate', taskIds, dueDate: '2026-02-29' },
    { action: 'setDueDate', taskIds },
    { action: 'delete', taskIds, userId: 'other' },
    { action: 'reschedule', taskIds },
  ])('rejects %j', (payload) => {
    expect(bulkTaskInputSchema.safeParse(payload).success).toBe(false)
  })
})

describe('account payloads', () => {
  it('reuses password length limits and allows existing passwords without trimming', () => {
    const payload = { currentPassword: ' x ', newPassword: 'password' }
    expect(changePasswordInputSchema.parse(payload)).toEqual(payload)
    expect(changePasswordInputSchema.safeParse({ ...payload, currentPassword: '' }).success).toBe(
      false,
    )
    expect(
      changePasswordInputSchema.safeParse({ ...payload, currentPassword: 'a'.repeat(129) }).success,
    ).toBe(false)
    expect(
      changePasswordInputSchema.safeParse({ ...payload, newPassword: 'a'.repeat(7) }).success,
    ).toBe(false)
    expect(
      changePasswordInputSchema.safeParse({ ...payload, newPassword: 'a'.repeat(129) }).success,
    ).toBe(false)
    expect(changePasswordInputSchema.safeParse({ ...payload, userId: 'other' }).success).toBe(false)
  })

  it('requires a normalized email and current password for deletion', () => {
    const payload = { email: ' Pat@Example.com ', currentPassword: 'password' }
    expect(deleteAccountInputSchema.parse(payload)).toEqual({
      ...payload,
      email: 'pat@example.com',
    })
    expect(deleteAccountInputSchema.safeParse({ ...payload, email: 'Pat' }).success).toBe(false)
    expect(deleteAccountInputSchema.safeParse({ email: payload.email }).success).toBe(false)
    expect(deleteAccountInputSchema.safeParse({ ...payload, confirm: true }).success).toBe(false)
  })

  it('exposes only the public session fields', () => {
    const session = {
      id: 'opaque-id',
      createdAt: '2026-12-17T08:56:00.000Z',
      renewedAt: '2026-12-17T08:56:01.000Z',
      current: true,
    }
    expect(sessionSchema.parse(session)).toEqual(session)
    expect(sessionSchema.safeParse({ ...session, tokenHash: 'hidden' }).success).toBe(false)
  })
})
