import { addDays } from '../src/shared/dates.ts'
import { expect, test, today } from './support/fixtures.ts'
import { checkbox, choose, entry, main, row, rows, sidebar } from './support/ui.ts'

test('create a project and a task, complete it and reopen it', async ({ page, account }) => {
  await page.goto('/inbox')

  await sidebar(page).getByRole('button', { name: 'New project' }).click()
  const projectDialog = page.getByRole('dialog', { name: 'New project' })
  await projectDialog.getByLabel('Name').fill('Allotment')
  await projectDialog.getByRole('button', { name: 'Create' }).click()
  await entry(page, 'Allotment', 0).click()
  await expect(main(page).getByRole('heading', { name: 'Allotment', level: 1 })).toBeVisible()

  await main(page).getByRole('button', { name: 'Add task' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await dialog.getByLabel('Title').fill('Order seeds')
  await dialog.getByLabel('Due date', { exact: true }).fill(today())
  await choose(page, dialog.getByRole('combobox', { name: 'Priority' }), 'High')
  await dialog.getByRole('textbox', { name: 'Labels' }).fill('garden')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await dialog.getByRole('button', { name: 'Add task' }).click()

  await expect(row(page, 'Order seeds')).toContainText('garden')
  await expect(entry(page, 'Allotment', 1)).toBeVisible()
  await expect(entry(page, 'Today', 1)).toBeVisible()
  await expect(entry(page, 'Inbox', 0)).toBeVisible()
  await entry(page, 'Today', 1).click()
  await expect(row(page, 'Order seeds')).toContainText('Allotment')
  await expect(main(page).getByRole('combobox', { name: 'Priority of Order seeds' })).toHaveText(
    'High',
  )
  await entry(page, 'garden', 1).click()
  await expect(main(page).getByRole('heading', { name: 'Label: garden' })).toBeVisible()
  await expect(row(page, 'Order seeds')).toBeVisible()

  await checkbox(page, 'Complete', 'Order seeds').click()
  await expect(rows(page)).toHaveCount(0)
  await expect(entry(page, 'Allotment', 0)).toBeVisible()
  await expect(entry(page, 'Today', 0)).toBeVisible()

  const status = main(page).getByRole('combobox', { name: 'Status' })
  await choose(page, status, 'Completed')
  await checkbox(page, 'Reopen', 'Order seeds').click()
  await expect(rows(page)).toHaveCount(0)
  await choose(page, status, 'Open')
  await expect(checkbox(page, 'Complete', 'Order seeds')).toBeVisible()
  await expect(entry(page, 'Allotment', 1)).toBeVisible()
  expect(await account.api.listTasks({ view: 'today' })).toHaveLength(1)
})

test('edit inline and in the dialog, delete, search and filter', async ({ page, account }) => {
  await account.api.addTask({ title: 'Paint the fence', priority: 'low' })
  await account.api.addTask({ title: 'Paint the gate', priority: 'urgent' })
  await account.api.addTask({ title: 'Oil the hinge', notes: 'Use the light oil.' })
  await page.goto('/inbox')
  await expect(rows(page)).toHaveCount(3)
  const editDialog = page.getByRole('dialog', { name: 'Edit task' })

  await test.step('inline: an empty title is refused and the old one stays', async () => {
    await main(page).getByRole('button', { name: 'Edit title: Paint the fence' }).click()
    const field = main(page).getByRole('textbox', { name: 'Title of Paint the fence' })
    await field.fill('')
    await field.press('Enter')
    await expect(main(page).getByRole('alert')).toBeVisible()
    await field.press('Escape')
    await expect(row(page, 'Paint the fence')).toBeVisible()

    await main(page).getByRole('button', { name: 'Edit title: Paint the fence' }).click()
    await field.fill('Paint the shed')
    await field.press('Enter')
    await expect(row(page, 'Paint the shed')).toBeVisible()

    await main(page).getByRole('button', { name: 'Due date of Paint the shed: No date' }).click()
    const date = main(page).getByLabel('Due date of Paint the shed', { exact: true })
    await date.fill(addDays(today(), 1))
    await date.press('Enter')
    await expect(
      main(page).getByRole('button', { name: /^Due date of Paint the shed: (?!No date)/ }),
    ).toBeVisible()

    await choose(
      page,
      main(page).getByRole('combobox', { name: 'Priority of Paint the shed' }),
      'Medium',
    )
    await expect
      .poll(async () => (await account.api.listTasks()).map((task) => [task.title, task.priority]))
      .toContainEqual(['Paint the shed', 'medium'])
  })

  await test.step('dialog: a refused save keeps the old values', async () => {
    const open = main(page).getByRole('button', { name: 'Edit details of Oil the hinge' })
    await open.click()
    await editDialog.getByLabel('Title').fill('')
    await editDialog.getByRole('button', { name: 'Save' }).click()
    await expect(editDialog.getByRole('alert')).toBeVisible()
    await editDialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(row(page, 'Oil the hinge')).toBeVisible()

    await open.click()
    await editDialog.getByLabel('Title').fill('Oil the lock')
    await editDialog.getByLabel('Notes').fill('The front door.')
    await editDialog.getByRole('button', { name: 'Save' }).click()
    await expect(editDialog).toHaveCount(0)
    await expect(row(page, 'Oil the lock')).toBeVisible()
    await expect
      .poll(async () => (await account.api.listTasks()).map((task) => task.notes))
      .toContain('The front door.')
  })

  await test.step('search and filter show how many match', async () => {
    const found = main(page).getByRole('status').filter({ hasText: 'matching' })
    const search = main(page).getByRole('searchbox', { name: 'Search tasks' })
    await search.fill('paint')
    await expect(found).toHaveText('2 matching tasks')
    await choose(
      page,
      main(page).getByRole('combobox', { name: 'Priority', exact: true }),
      'Urgent',
    )
    await expect(found).toHaveText('1 matching task')
    await expect(row(page, 'Paint the gate')).toBeVisible()
    await search.fill('no such words')
    await expect(main(page).getByRole('heading', { name: 'No tasks match' })).toBeVisible()
    await main(page).getByRole('button', { name: 'Clear filters' }).click()
    await expect(rows(page)).toHaveCount(3)
  })

  await test.step('delete asks first', async () => {
    await main(page).getByRole('button', { name: 'Edit details of Paint the gate' }).click()
    await editDialog.getByRole('button', { name: 'Delete', exact: true }).click()
    const question = page.getByRole('dialog', { name: 'Delete "Paint the gate"?' })
    await question.getByRole('button', { name: 'Cancel' }).click()
    await expect(question).toHaveCount(0)
    expect(await account.api.listTasks()).toHaveLength(3)

    await editDialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await question.getByRole('button', { name: 'Delete task' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(row(page, 'Paint the gate')).toHaveCount(0)
    expect(await account.api.listTasks()).toHaveLength(2)
  })
})
