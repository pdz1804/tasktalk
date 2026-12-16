import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { addDays } from '../src/shared/dates.ts'
import { expect, signInNewAccount, test, today } from './support/fixtures.ts'
import { answered, chat, main, row, rows, say } from './support/ui.ts'

/** What axe calls serious or critical on the page as it is now. */
async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`)
}

const expectClean = async (page: Page, screen: string) =>
  expect.soft(await seriousViolations(page), screen).toEqual([])

for (const theme of ['light', 'dark'] as const) {
  test(`axe finds nothing serious in the ${theme} theme`, async ({ page, context }) => {
    // Without motion no colour is measured half way through a transition.
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })

    await page.goto('/sign-in')
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(
      theme === 'dark',
    )
    await expectClean(page, 'sign-in')
    await page.goto('/sign-up')
    await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
    await expectClean(page, 'sign-up')

    const { api } = await signInNewAccount(context)
    await api.addTask({ title: 'Pay the water bill', dueDate: addDays(today(), -1) })
    await api.addTask({ title: 'Feed the cat', priority: 'urgent', labels: ['home'] })
    await page.goto('/inbox')
    await expect(rows(page)).toHaveCount(2)
    await expectClean(page, 'list')

    await main(page).getByRole('button', { name: 'Edit details of Feed the cat' }).click()
    await expect(page.getByRole('dialog').getByLabel('Title')).toBeVisible()
    await expectClean(page, 'task dialog')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await say(page, 'create-two-complete-one')
    await answered(page)
    await say(page, 'delete')
    await expect(chat(page).getByRole('button', { name: 'Keep' })).toBeVisible()
    await expectClean(page, 'chat with receipts and a question')
  })
}

test('the chosen theme stays after a reload', async ({ page, account }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/inbox')
  await page.getByRole('button', { name: account.email }).click()
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  await page.reload()
  await expect(main(page)).toBeVisible()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
})

/** The longest transition or animation of any element, in seconds. */
function longestMotion(page: Page): Promise<number> {
  return page.evaluate(() =>
    Math.max(
      ...[...document.querySelectorAll('*')].flatMap((element) => {
        const style = getComputedStyle(element)
        const seconds = `${style.transitionDuration}, ${style.animationDuration}`
        return seconds.split(',').map((value) => parseFloat(value) || 0)
      }),
    ),
  )
}

test('with reduced motion the highlight and the transitions do not animate', async ({
  page,
  account,
}) => {
  await account.api.addTask({ title: 'Feed the cat' })
  await page.goto('/inbox')
  await expect(rows(page)).toHaveCount(1)
  // Without the wish for less motion the app does move, so the check below can fail.
  expect(await longestMotion(page)).toBeGreaterThan(0.1)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  // A scroll started by a script has no CSS duration to read, so note how a row asks to be scrolled.
  await page.evaluate(() => {
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (options) {
      if (this.matches('[data-task]')) {
        document.body.dataset.scroll = (options as ScrollIntoViewOptions).behavior
      }
      original.call(this, options)
    }
  })
  await say(page, 'create-two-complete-one')
  await answered(page)
  // The last receipt flashed a task that has left the list; ask for one that is still there.
  await chat(page)
    .getByRole('button', { name: /^Created 'Call the dentist'/ })
    .click()
  await expect(row(page, 'Call the dentist')).toHaveAttribute('data-highlighted', 'true')
  expect(await longestMotion(page)).toBeLessThan(0.001)
  await expect(page.locator('body')).toHaveAttribute('data-scroll', 'auto')
})
