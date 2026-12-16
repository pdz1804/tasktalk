import { expect, newEmail, PASSWORD, signInNewAccount, test } from './support/fixtures.ts'
import { NO_MODEL_SERVER } from './support/servers.ts'
import { chat, checkbox, main, messageBox, row } from './support/ui.ts'

test('sign up, land on the empty Inbox, reload, sign out and sign in again', async ({ page }) => {
  const email = newEmail()
  const emptyInbox = main(page).getByRole('heading', { name: 'Your Inbox is empty' })
  const fill = async () => {
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(PASSWORD)
  }

  await page.goto('/')
  await expect(page).toHaveURL('/sign-in')
  await page.getByRole('link', { name: 'Create an account' }).click()
  // Both screens have the same two boxes: typing before the new one is there is lost.
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await fill()
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(emptyInbox).toBeVisible()

  await page.reload()
  await expect(emptyInbox).toBeVisible()
  await expect(page).toHaveURL('/inbox')

  await page.getByRole('button', { name: email }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/sign-in')
  await page.goto('/inbox')
  await expect(page).toHaveURL('/sign-in')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

  await fill()
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(emptyInbox).toBeVisible()
})

test.describe('with no model configured', () => {
  test.use({ baseURL: NO_MODEL_SERVER.url })

  test('the chat says so and the task list still works', async ({ page, context }) => {
    const { api } = await signInNewAccount(context, NO_MODEL_SERVER)
    await page.goto('/inbox')
    await expect(chat(page)).toContainText('No AI model configured - set AI_API_KEY in .env')
    await expect(messageBox(page)).toBeDisabled()

    await main(page).getByRole('button', { name: 'Add task' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'New task' })
    await dialog.getByLabel('Title').fill('Buy stamps')
    await dialog.getByRole('button', { name: 'Add task' }).click()
    await expect(row(page, 'Buy stamps')).toBeVisible()
    await checkbox(page, 'Complete', 'Buy stamps').click()
    await expect(row(page, 'Buy stamps')).toHaveCount(0)

    const refused = await context.request.post(`${api.origin}/api/chat`, {
      headers: { Origin: api.origin },
      data: { messages: [], today: '2026-01-01' },
    })
    expect(refused.status()).toBe(503)
    expect(await refused.json()).toMatchObject({ error: { code: 'MODEL_NOT_CONFIGURED' } })
  })
})
