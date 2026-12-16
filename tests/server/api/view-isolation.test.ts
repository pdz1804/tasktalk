import { expect, it } from 'vitest'
import { closeDatabase } from '../../helpers/db.ts'
import { TODAY, setup, signUp } from './helpers.ts'

const LATER = '2026-12-20'

it('shows each of two people only their own tasks in Inbox, Today and Upcoming', async () => {
  const { app, database, logged } = setup()
  const people = [
    { name: 'Ann', account: await signUp(app, 'ann@example.com') },
    { name: 'Bob', account: await signUp(app, 'bob@example.com') },
  ]
  // Both have a task in every view, so no view is empty for want of data.
  for (const { name, account } of people) {
    const { id: projectId } = await account.createProject('Plans')
    await account.createTask({ title: `${name} undated` })
    await account.createTask({ title: `${name} due today`, dueDate: TODAY, projectId })
    await account.createTask({ title: `${name} due later`, dueDate: LATER, projectId })
  }

  for (const { name, account } of people) {
    expect(await account.titles('&view=inbox')).toEqual([`${name} undated`])
    expect(await account.titles('&view=today')).toEqual([`${name} due today`])
    expect(await account.titles('&view=upcoming')).toEqual([`${name} due later`])
  }
  expect(logged).toEqual([])
  closeDatabase(database)
})
