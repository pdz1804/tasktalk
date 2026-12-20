import type { Page } from '@playwright/test'
import { addDays } from '../src/shared/dates.ts'
import { createAccount, expect, PASSWORD, test, today } from './support/fixtures.ts'
import { checkbox, entry, main, row, rows, sidebar, tabTo } from './support/ui.ts'

test('a project and a task from start to end with the keyboard only', async ({ page }) => {
  const email = await createAccount()
  const { keyboard } = page

  await page.goto('/sign-in')
  await tabTo(page, page.getByLabel('Email'))
  await keyboard.type(email)
  await tabTo(page, page.getByLabel('Password'))
  await keyboard.type(PASSWORD)
  await keyboard.press('Enter')
  await expect(main(page).getByRole('heading', { name: 'Your Inbox is empty' })).toBeVisible()

  await tabTo(page, sidebar(page).getByRole('button', { name: 'New project' }))
  await keyboard.press('Enter')
  const projectDialog = page.getByRole('dialog', { name: 'New project' })
  await expect(projectDialog.getByLabel('Name')).toBeFocused()
  await keyboard.type('Allotment')
  await keyboard.press('Enter')
  await expect(projectDialog).toHaveCount(0)
  await tabTo(page, entry(page, 'Allotment', 0))
  await keyboard.press('Enter')
  await expect(main(page).getByRole('heading', { name: 'Allotment', level: 1 })).toBeVisible()

  await tabTo(page, main(page).getByRole('button', { name: 'Add task' }).first())
  await keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await expect(dialog.getByLabel('Title')).toBeFocused()
  await keyboard.type('Order seeds')
  const due = dialog.getByLabel('Due date', { exact: true })
  await tabTo(page, due)
  // The month, day and year boxes of an en-US date input, filled left to right.
  const [year, month, day] = today().split('-')
  await keyboard.type(`${month}${day}${year}`)
  await expect(due).toHaveValue(today())
  const priority = dialog.getByRole('combobox', { name: 'Priority' })
  await tabTo(page, priority)
  await keyboard.press('Enter')
  await expect(page.getByRole('option', { name: 'Medium' })).toBeFocused()
  await keyboard.press('ArrowDown')
  await expect(page.getByRole('option', { name: 'High' })).toBeFocused()
  await keyboard.press('Enter')
  await expect(priority).toHaveText('High')
  await tabTo(page, dialog.getByRole('textbox', { name: 'Labels' }))
  await keyboard.type('garden')
  await keyboard.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Remove label garden' })).toBeVisible()
  await tabTo(page, dialog.getByRole('button', { name: 'Add task' }))
  await keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(row(page, 'Order seeds')).toContainText('garden')

  await tabTo(page, entry(page, 'Today', 1))
  await keyboard.press('Enter')
  await expect(row(page, 'Order seeds')).toContainText('Allotment')
  await tabTo(page, entry(page, 'garden', 1))
  await keyboard.press('Enter')
  await expect(main(page).getByRole('heading', { name: 'Label: garden' })).toBeVisible()
  await tabTo(page, checkbox(page, 'Complete', 'Order seeds'))
  await keyboard.press('Space')
  await expect(rows(page)).toHaveCount(0)
  await expect(entry(page, 'Allotment', 0)).toBeVisible()

  const status = main(page).getByRole('combobox', { name: 'Status' })
  await tabTo(page, status)
  await keyboard.press('Enter')
  await expect(page.getByRole('option', { name: 'Open' })).toBeFocused()
  await keyboard.press('ArrowDown')
  await expect(page.getByRole('option', { name: 'Completed' })).toBeFocused()
  await keyboard.press('Enter')
  await expect(status).toHaveText('Completed')
  await tabTo(page, checkbox(page, 'Reopen', 'Order seeds'))
  await keyboard.press('Space')
  await expect(rows(page)).toHaveCount(0)
  await tabTo(page, status)
  await keyboard.press('Enter')
  await expect(page.getByRole('option', { name: 'Completed' })).toBeFocused()
  await keyboard.press('ArrowUp')
  await expect(page.getByRole('option', { name: 'Open' })).toBeFocused()
  await keyboard.press('Enter')
  await expect(checkbox(page, 'Complete', 'Order seeds')).toBeVisible()
  await expect(entry(page, 'Allotment', 1)).toBeVisible()
})

/** The focused control of a row and what covers it, or nothing when focus has left the rows. */
function focusedInList(page: Page): Promise<{ name: string; hiddenBy: string[] } | null> {
  return page.evaluate(() => {
    const control = document.activeElement!
    if (!control.closest('#main li[data-task]')) return null
    const box = control.getBoundingClientRect()
    const view = document.getElementById('main')!.getBoundingClientRect()
    const hiddenBy = [...document.querySelectorAll('#main *')]
      .filter((element) => getComputedStyle(element).position === 'sticky')
      .filter((heading) => {
        const over = heading.getBoundingClientRect()
        return over.bottom > box.top + 0.5 && over.top < box.bottom - 0.5
      })
      .map((heading) => `the heading ${heading.textContent}`)
    if (box.top < view.top - 0.5 || box.bottom > view.bottom + 0.5) hiddenBy.push('the edge')
    const name = control.getAttribute('aria-label') ?? control.textContent ?? ''
    return { name, hiddenBy }
  })
}

for (const [width, height] of [
  [1280, 500],
  [390, 640],
] as const) {
  test(`Shift+Tab up a scrolled list keeps the focused control in sight at ${width} px`, async ({
    page,
    account,
  }) => {
    await page.setViewportSize({ width, height })
    // Several groups, each with its own heading that stays on top.
    const dates = [addDays(today(), -1), today(), addDays(today(), 30), undefined]
    for (const [group, dueDate] of dates.entries()) {
      for (let number = 1; number <= 5; number++) {
        await account.api.addTask({
          title: `Task ${group}-${number}`,
          ...(dueDate ? { dueDate } : {}),
        })
      }
    }
    await page.goto('/inbox')
    await expect(rows(page)).toHaveCount(20)
    const stickyHeadings = await main(page)
      .getByRole('heading', { level: 2 })
      .evaluateAll((headings) =>
        headings
          .filter((heading) => getComputedStyle(heading.parentElement!).position === 'sticky')
          .map((heading) => heading.textContent),
      )
    expect(stickyHeadings).toEqual(['Overdue', 'Today', 'Later', 'No date'])
    await rows(page)
      .last()
      .getByRole('button', { name: /^Edit details of / })
      .focus()
    const scrolled = await page.locator('#main').evaluate((element) => element.scrollTop)
    expect(scrolled).toBeGreaterThan(height)

    const hidden: string[] = []
    let controls = 0
    for (let spot = await focusedInList(page); spot; spot = await focusedInList(page)) {
      controls++
      if (spot.hiddenBy.length > 0) hidden.push(`${spot.name} under ${spot.hiddenBy.join(', ')}`)
      await page.keyboard.press('Shift+Tab')
    }
    // The drag handle, checkbox, title, due date, priority, move and edit button of every row.
    expect(controls).toBe(20 * 7)
    expect(hidden).toEqual([])
  })
}
