import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { addDays } from '../src/shared/dates.ts'
import { expect, signInNewAccount, test, today } from './support/fixtures.ts'
import { NO_MODEL_SERVER } from './support/servers.ts'
import { holdAnswerAfterFirstWord, holdChatRequest } from './support/chat-gate.ts'
import { answered, chat, main, rows, say, sidebar } from './support/ui.ts'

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
  test.describe(`axe in the ${theme} theme`, () => {
    // Without motion no colour is measured half way through a transition.
    test.use({ colorScheme: theme, contextOptions: { reducedMotion: 'reduce' } })

    const isThemed = async (page: Page) =>
      expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(
        theme === 'dark',
      )

    test('sign-in, sign-up, the views and the dialogs', async ({ page, context }) => {
      await page.goto('/sign-in')
      await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
      await isThemed(page)
      await expectClean(page, 'sign-in')
      await page.goto('/sign-up')
      await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
      await expectClean(page, 'sign-up')

      const { api, email } = await signInNewAccount(context)
      await page.goto('/inbox')
      await expect(main(page).getByRole('heading', { name: 'Your Inbox is empty' })).toBeVisible()
      await expectClean(page, 'empty view')

      const project = await api.addProject('Allotment')
      await api.addTask({ title: 'Pay the water bill', dueDate: addDays(today(), -1) })
      await api.addTask({
        title: 'Feed the cat',
        dueDate: today(),
        priority: 'urgent',
        labels: ['home'],
      })
      await page.reload()
      await expect(rows(page)).toHaveCount(2)
      await expectClean(page, 'list')

      await main(page).getByRole('button', { name: 'Select', exact: true }).click()
      const bulk = page.getByRole('toolbar', { name: 'Bulk actions' })
      await expect(bulk).toBeVisible()
      await main(page).getByRole('checkbox', { name: 'Select Feed the cat' }).click()
      await expect(bulk).toContainText('1 selected')
      await expectClean(page, 'bulk bar')
      await main(page).getByRole('button', { name: 'Done selecting' }).click()
      await expect(bulk).toHaveCount(0)

      await page.keyboard.press('ControlOrMeta+k')
      const palette = page.getByRole('dialog', { name: 'Command palette' })
      await expect(palette).toBeVisible()
      await expect(
        palette.getByRole('combobox', { name: 'Search commands and tasks' }),
      ).toBeFocused()
      await expectClean(page, 'command palette')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)

      await main(page).getByRole('button', { name: 'Edit details of Feed the cat' }).click()
      const dialog = page.getByRole('dialog', { name: 'Edit task' })
      await expect(dialog.getByLabel('Title')).toBeVisible()
      await expect(dialog.getByText('0 of 20 items')).toBeVisible()
      await dialog.getByRole('textbox', { name: 'New checklist item' }).fill('Buy cat food')
      await dialog.getByRole('button', { name: 'Add item' }).click()
      await expect(dialog.getByRole('checkbox', { name: 'Buy cat food' })).toBeVisible()
      await expectClean(page, 'task dialog')
      await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
      await expect(page.getByRole('dialog', { name: /^Delete/ })).toBeVisible()
      await expectClean(page, 'delete question')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)

      await sidebar(page).getByRole('button', { name: 'New project' }).click()
      const projectDialog = page.getByRole('dialog', { name: 'New project' })
      await projectDialog.getByRole('button', { name: 'Create' }).click()
      await expect(projectDialog.getByRole('alert')).toBeVisible()
      await expectClean(page, 'project dialog with a field error')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)

      await page.getByRole('button', { name: email }).click()
      await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible()
      await expectClean(page, 'account menu')
      await page.keyboard.press('Escape')

      await page.goto(`/projects/${project.id}`)
      await expect(
        main(page).getByRole('heading', { name: 'No tasks in this project' }),
      ).toBeVisible()
      await expectClean(page, 'empty project')
      await page.goto('/projects/00000000-0000-4000-8000-000000000000')
      await expect(main(page).getByRole('heading', { name: 'Project not found' })).toBeVisible()
      await expectClean(page, 'project not found')
    })

    test('the chat: ready, thinking, streaming, receipts, a question and an error', async ({
      page,
      context,
    }) => {
      const release = await holdAnswerAfterFirstWord(page)
      await signInNewAccount(context)
      await page.goto('/inbox')
      await expect(chat(page).getByRole('button', { name: /^Add / })).toBeVisible()
      await isThemed(page)
      await expectClean(page, 'chat with suggestions')

      const send = await holdChatRequest(page)
      await say(page, 'greeting')
      await expect(chat(page).getByText('Thinking…')).toBeVisible()
      await expectClean(page, 'chat thinking')
      await send()
      await expect(chat(page).locator('[data-caret]')).toBeVisible()
      await expect(chat(page).getByRole('button', { name: 'Stop' })).toBeVisible()
      await expectClean(page, 'chat streaming')
      await release()
      await answered(page)

      await say(page, 'create-two-complete-one')
      await answered(page)
      await say(page, 'delete')
      await expect(chat(page).getByRole('button', { name: 'Keep' })).toBeVisible()
      await expectClean(page, 'chat with receipts and a question')
      await chat(page).getByRole('button', { name: 'Keep' }).click()
      await answered(page)

      console.log('expected, a test causes this on purpose: the server logs one MODEL_ERROR line')
      await say(page, 'model-error')
      await expect(chat(page).getByRole('alert')).toBeVisible()
      await expectClean(page, 'chat with a model error')
    })

    test('the phone menu, the phone chat and the chat with no model', async ({ page, context }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      const { api } = await signInNewAccount(context)
      await api.addTask({ title: 'Feed the cat', labels: ['home'] })
      await page.goto('/inbox')
      await expect(rows(page)).toHaveCount(1)
      await isThemed(page)
      await expectClean(page, 'phone list')
      await page.getByRole('button', { name: 'Menu' }).click()
      await expect(sidebar(page).getByRole('link', { name: /^home/ })).toBeVisible()
      await expectClean(page, 'phone menu')
      await page.keyboard.press('Escape')
      await page
        .getByRole('navigation', { name: 'Panels' })
        .getByRole('button', { name: 'Chat' })
        .click()
      await expect(chat(page).getByRole('button', { name: /^Add / })).toBeVisible()
      await expectClean(page, 'phone chat')

      await page.setViewportSize({ width: 1280, height: 800 })
      await context.clearCookies()
      await signInNewAccount(context, NO_MODEL_SERVER)
      await page.goto(`${NO_MODEL_SERVER.url}/inbox`)
      await expect(chat(page)).toContainText('No AI model configured')
      await expectClean(page, 'chat with no model')
    })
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
