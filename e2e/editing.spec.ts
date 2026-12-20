import type { Page } from '@playwright/test'
import { addDays } from '../src/shared/dates.ts'
import { expect, test, today } from './support/fixtures.ts'
import { answered, chat, checkbox, choose, entry, main, row, rows, say } from './support/ui.ts'

test('checklist, a repeat rule, the next occurrence and a chat completion', async ({
  page,
  account,
}) => {
  await page.goto('/inbox')

  await test.step('a new task gets a due date and a daily repeat rule', async () => {
    await main(page).getByRole('button', { name: 'Add task' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'New task' })
    await dialog.getByLabel('Title').fill('Plan the garden')
    await dialog.getByLabel('Due date', { exact: true }).fill(today())
    await choose(page, dialog.getByRole('combobox', { name: 'Repeat' }), 'Daily')
    await dialog.getByRole('button', { name: 'Add task' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(row(page, 'Plan the garden')).toContainText('Repeats')
  })

  await test.step('checklist items are added, ticked and counted on the row', async () => {
    await main(page).getByRole('button', { name: 'Edit details of Plan the garden' }).click()
    const dialog = page.getByRole('dialog', { name: 'Edit task' })
    await expect(dialog.getByRole('heading', { name: 'Checklist' })).toBeVisible()
    await expect(dialog.getByText('0 of 20 items')).toBeVisible()
    const newItem = dialog.getByRole('textbox', { name: 'New checklist item' })

    await newItem.fill('Buy seeds')
    await newItem.press('Enter')
    await expect(dialog.getByRole('checkbox', { name: 'Buy seeds' })).toBeVisible()
    await newItem.fill('Dig beds')
    await dialog.getByRole('button', { name: 'Add item' }).click()
    await expect(dialog.getByRole('checkbox', { name: 'Dig beds' })).toBeVisible()
    await expect(dialog.getByText('2 of 20 items')).toBeVisible()

    await dialog.getByRole('checkbox', { name: 'Buy seeds' }).click()
    await expect(dialog.getByRole('checkbox', { name: 'Buy seeds' })).toBeChecked()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(row(page, 'Plan the garden').locator('[data-badge="checklist"]')).toContainText(
      '1/2',
    )
  })

  await test.step('completing the task creates the next open occurrence with a fresh checklist', async () => {
    await checkbox(page, 'Complete', 'Plan the garden').click()
    await expect(row(page, 'Plan the garden').locator('[data-badge="checklist"]')).toContainText(
      '0/2',
    )
    await expect(checkbox(page, 'Complete', 'Plan the garden')).toBeVisible()
    await expect
      .poll(
        async () =>
          (await account.api.listTasks({ status: 'all' })).filter(
            (task) => task.title === 'Plan the garden',
          ).length,
      )
      .toBe(2)

    const occurrences = (await account.api.listTasks({ status: 'all' })).filter(
      (task) => task.title === 'Plan the garden',
    )
    const done = occurrences.find((task) => task.status === 'done')
    const next = occurrences.find((task) => task.status === 'open')
    expect(done).toMatchObject({
      dueDate: today(),
      subtaskCount: 2,
      doneSubtaskCount: 1,
    })
    expect(next).toMatchObject({
      dueDate: addDays(today(), 1),
      recurrence: { kind: 'daily' },
      subtaskCount: 2,
      doneSubtaskCount: 0,
    })
  })

  await test.step('the scripted model completes a task and the list follows', async () => {
    await say(page, 'create-two-complete-one')
    await answered(page)
    const conversation = chat(page).getByRole('list', { name: 'Conversation' })
    await expect(conversation).toContainText("Done. I added 2 tasks and completed 'Buy milk'.")
    await expect(chat(page).getByRole('button', { name: /^Completed 'Buy milk'/ })).toBeVisible()
    await expect(row(page, 'Call the dentist')).toBeVisible()
    await expect(row(page, 'Buy milk')).toHaveCount(0)
    await expect
      .poll(async () =>
        (await account.api.listTasks({ status: 'all' }))
          .filter((task) => task.title === 'Buy milk')
          .map((task) => task.status),
      )
      .toEqual(['done'])
  })
})

function announced(page: Page, text: string, timeout: number): Promise<boolean> {
  return page
    .waitForFunction(
      (expected) =>
        [...document.querySelectorAll('[aria-live="assertive"]')].some((element) =>
          element.textContent?.includes(expected),
        ),
      text,
      { timeout },
    )
    .then(
      () => true,
      () => false,
    )
}

/** Moves a row onto a sidebar drop target with the keyboard, waiting on the spoken announcement. */
async function keyboardMove(page: Page, title: string, targetLabel: string): Promise<void> {
  const handle = main(page).getByRole('button', { name: `Drag ${title}` })
  await handle.focus()
  await page.keyboard.press('Space')
  const live = page.locator('[aria-live="assertive"]')
  await expect(live).toContainText(`Picked up ${title}.`)

  // The sidebar is to the left of the list; move the row across before lining it up with the target.
  for (let step = 0; step < 12; step++) await page.keyboard.press('ArrowLeft')
  const overText = `${title} moved over ${targetLabel}.`
  let over = await announced(page, overText, 200)
  for (let step = 0; step < 30 && !over; step++) {
    await page.keyboard.press('ArrowUp')
    over = await announced(page, overText, 400)
  }
  expect(over, `${title} over ${targetLabel}`).toBe(true)
  await page.keyboard.press('Space')
  await expect(live).toContainText(`${title} dropped on ${targetLabel}.`)
}

test('quick add, bulk complete and a keyboard drag to a project', async ({ page, account }) => {
  const project = await account.api.addProject('Garden')
  await account.api.addTask({ title: 'Weed the beds' })
  await account.api.addTask({ title: 'Water the seedlings' })
  await page.goto('/inbox')
  await expect(rows(page)).toHaveCount(2)
  await expect(entry(page, 'Garden', 0)).toBeVisible()

  await test.step('quick add creates a task from the list', async () => {
    const quick = main(page).getByRole('textbox', { name: 'Quick add title' })
    await quick.fill('Buy compost')
    await main(page).getByRole('button', { name: 'Quick add' }).click()
    await expect(row(page, 'Buy compost')).toBeVisible()
    await expect(quick).toHaveValue('')
    await expect(main(page).getByText('The task was added.')).toBeVisible()
    await expect(rows(page)).toHaveCount(3)
  })

  await test.step('two selected tasks are completed together', async () => {
    await main(page).getByRole('button', { name: 'Select', exact: true }).click()
    const bulk = page.getByRole('toolbar', { name: 'Bulk actions' })
    await expect(bulk).toBeVisible()
    await main(page).getByRole('checkbox', { name: 'Select Weed the beds' }).click()
    await main(page).getByRole('checkbox', { name: 'Select Water the seedlings' }).click()
    await expect(bulk).toContainText('2 selected')
    await bulk.getByRole('button', { name: 'Complete', exact: true }).click()
    await expect(row(page, 'Weed the beds')).toHaveCount(0)
    await expect(row(page, 'Water the seedlings')).toHaveCount(0)
    await expect(row(page, 'Buy compost')).toBeVisible()
    await expect
      .poll(async () =>
        (await account.api.listTasks({ status: 'all' }))
          .map((task) => `${task.title}: ${task.status}`)
          .sort(),
      )
      .toEqual(['Buy compost: open', 'Water the seedlings: done', 'Weed the beds: done'])
    await main(page).getByRole('button', { name: 'Done selecting' }).click()
    await expect(bulk).toHaveCount(0)
  })

  await test.step('a row dragged to a project with the keyboard moves there', async () => {
    await keyboardMove(page, 'Buy compost', 'Garden')
    await expect
      .poll(async () =>
        (await account.api.listTasks({ status: 'all' }))
          .filter((task) => task.title === 'Buy compost')
          .map((task) => task.projectId),
      )
      .toEqual([project.id])
    await expect(entry(page, 'Inbox', 0)).toBeVisible()
    await expect(entry(page, 'Garden', 1)).toBeVisible()
  })
})

test('the command palette opens from the list and from settings, runs actions and closes on Escape', async ({
  page,
  account,
}) => {
  await account.api.addTask({ title: 'Pay the rent' })
  await page.goto('/inbox')
  await expect(row(page, 'Pay the rent')).toBeVisible()
  const palette = page.getByRole('dialog', { name: 'Command palette' })
  const search = palette.getByRole('combobox', { name: 'Search commands and tasks' })

  await test.step('on the task list', async () => {
    await page.keyboard.press('ControlOrMeta+k')
    await expect(palette).toBeVisible()
    await expect(search).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.keyboard.press('ControlOrMeta+k')
    await expect(palette).toBeVisible()
    await search.fill('Pay the rent')
    await expect(palette.getByRole('option', { name: 'Pay the rent Open task' })).toBeVisible()
    await search.fill('Today')
    await palette.getByRole('option', { name: 'Today View' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/today$/)
    await expect(main(page).getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  })

  await test.step('off the task list, in settings', async () => {
    await page.goto('/settings')
    await expect(main(page).getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
    await page.keyboard.press('ControlOrMeta+k')
    await expect(palette).toBeVisible()
    await expect(search).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    const html = page.locator('html')
    const wasDark = await html.evaluate((element) => element.classList.contains('dark'))
    await page.keyboard.press('ControlOrMeta+k')
    await expect(palette).toBeVisible()
    await search.fill('Toggle theme')
    await palette.getByRole('option', { name: 'Toggle theme Action' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect
      .poll(async () => html.evaluate((element) => element.classList.contains('dark')))
      .toBe(!wasDark)
  })
})
